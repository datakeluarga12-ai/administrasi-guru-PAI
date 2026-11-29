import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock, Download, HardDriveDownload, RefreshCw } from 'lucide-react';
import { AuthUser, DashboardSummary } from '../types/administrasi';
import { exportBackupData, extractDisplayError } from '../lib/firestoreRepo';
import { listWaliKelasItems } from '../lib/waliKelasRepo';
import { exportBackupJsonFile } from '../utils/exportUtils';

interface AutoBackupWidgetProps {
  user: AuthUser;
  summary: DashboardSummary;
}

type BackupIntervalDays = 1 | 3 | 7;

interface BackupHistoryEntry {
  id: string;
  exportedAt: string;
  filename: string;
  moduleCount: number;
  recordCount: number;
  mode: 'otomatis' | 'manual';
}

interface StoredAutoBackupState {
  enabled: boolean;
  intervalDays: BackupIntervalDays;
  lastBackupAt: string | null;
  history: BackupHistoryEntry[];
}

const DEFAULT_STATE: StoredAutoBackupState = {
  enabled: false,
  intervalDays: 7,
  lastBackupAt: null,
  history: [],
};

function getStorageKey(userId: string): string {
  return `pai_auto_backup_cfg_${userId}`;
}

function readAutoBackupState(userId: string): StoredAutoBackupState {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw);
    const interval = parsed.intervalDays === 1 || parsed.intervalDays === 3 || parsed.intervalDays === 7
      ? parsed.intervalDays
      : 7;
    const history = Array.isArray(parsed.history) ? parsed.history.slice(0, 5) : [];
    return {
      enabled: Boolean(parsed.enabled),
      intervalDays: interval,
      lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
      history,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function writeAutoBackupState(userId: string, state: StoredAutoBackupState): void {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function sanitizeFilenameSegment(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 36) || 'Guru_PAI';
}

function formatDateTimeId(iso: string | null): string {
  if (!iso) return 'Belum pernah dicadangkan';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Belum pernah dicadangkan';
  return new Date(ms).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AutoBackupWidget: React.FC<AutoBackupWidgetProps> = ({ user, summary }) => {
  const [config, setConfig] = useState<StoredAutoBackupState>(() => readAutoBackupState(user.id));
  const [downloading, setDownloading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const autoTriggerLockRef = useRef(false);

  useEffect(() => {
    setConfig(readAutoBackupState(user.id));
    setStatusMessage(null);
    autoTriggerLockRef.current = false;
  }, [user.id]);

  const updateConfig = useCallback(
    (updater: (prev: StoredAutoBackupState) => StoredAutoBackupState) => {
      setConfig((prev) => {
        const next = updater(prev);
        writeAutoBackupState(user.id, next);
        return next;
      });
    },
    [user.id]
  );

  const performBackupDownload = useCallback(
    async (mode: 'otomatis' | 'manual') => {
      if (downloading) return;
      setDownloading(true);
      if (mode === 'manual') {
        setStatusMessage(null);
      }

      try {
        const [backupData, waliKelasRows] = await Promise.all([
          exportBackupData(user),
          listWaliKelasItems(user, { scope: 'mine' }).catch(() => []),
        ]);

        const sheets = backupData.sheets || {};
        const sheetEntries = Object.entries(sheets).filter(
          ([, rows]) => Array.isArray(rows) && rows.length > 0
        );
        const sheetRecordCount = sheetEntries.reduce((sum, [, rows]) => sum + rows.length, 0);
        const totalRecordCount = sheetRecordCount + waliKelasRows.length;
        const moduleCount = sheetEntries.length + (waliKelasRows.length > 0 ? 1 : 0);

        const exportedAt = backupData.exportedAt || new Date().toISOString();
        const dateStamp = exportedAt.slice(0, 10);
        const safeName = sanitizeFilenameSegment(user.nama_lengkap || user.username);
        const filename = `Backup_Administrasi_PAI_${safeName}_${dateStamp}.json`;

        exportBackupJsonFile(
          {
            exportedAt,
            app: backupData.app || 'Sistem Administrasi Guru PAI SMK Negeri Karangpucung',
            backupScope:
              user.role === 'admin'
                ? 'Cadangan Lokal Administrasi Guru & Sekolah'
                : `Cadangan Lokal Administrasi Guru (${user.nama_lengkap})`,
            totalRecords: totalRecordCount,
            owner: {
              id: user.id,
              nama: user.nama_lengkap,
              email: user.email,
              role: user.role,
            },
            waliKelas: waliKelasRows,
            sheets,
          },
          filename
        );

        const newEntry: BackupHistoryEntry = {
          id: `${Date.now()}`,
          exportedAt,
          filename,
          moduleCount,
          recordCount: totalRecordCount,
          mode,
        };

        updateConfig((prev) => ({
          ...prev,
          lastBackupAt: exportedAt,
          history: [newEntry, ...prev.history].slice(0, 5),
        }));

        setStatusMessage({
          type: 'success',
          text:
            mode === 'otomatis'
              ? `Backup otomatis selesai mengunduh ${filename} (${totalRecordCount} baris data dari ${moduleCount} modul).`
              : `File cadangan ${filename} berhasil diunduh (${totalRecordCount} baris data dari ${moduleCount} modul).`,
        });
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text: extractDisplayError(err, 'Gagal menyiapkan file cadangan JSON.'),
        });
      } finally {
        setDownloading(false);
      }
    },
    [downloading, updateConfig, user]
  );

  // Trigger automatic local backup download when enabled and interval has elapsed
  useEffect(() => {
    if (!config.enabled || autoTriggerLockRef.current || downloading) return;

    const intervalMs = config.intervalDays * 24 * 60 * 60 * 1000;
    const lastMs = config.lastBackupAt ? Date.parse(config.lastBackupAt) : 0;
    const isDue = !lastMs || !Number.isFinite(lastMs) || Date.now() - lastMs >= intervalMs;

    if (!isDue) return;

    autoTriggerLockRef.current = true;
    const timer = window.setTimeout(() => {
      void performBackupDownload('otomatis');
    }, 600);

    return () => window.clearTimeout(timer);
  }, [config.enabled, config.intervalDays, config.lastBackupAt, downloading, performBackupDownload]);

  const nextScheduleLabel = useMemo(() => {
    if (!config.enabled) return 'Jadwal otomatis nonaktif';
    if (!config.lastBackupAt) return 'Menunggu eksekusi otomatis';
    const lastMs = Date.parse(config.lastBackupAt);
    if (!Number.isFinite(lastMs)) return 'Jatuh tempo hari ini';
    const nextMs = lastMs + config.intervalDays * 24 * 60 * 60 * 1000;
    if (Date.now() >= nextMs) return 'Jatuh tempo sekarang';
    return new Date(nextMs).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [config.enabled, config.intervalDays, config.lastBackupAt]);

  function handleToggleAutoBackup() {
    const nextEnabled = !config.enabled;
    autoTriggerLockRef.current = false;
    updateConfig((prev) => ({
      ...prev,
      enabled: nextEnabled,
    }));
    if (nextEnabled) {
      setStatusMessage({
        type: 'info',
        text: `Backup otomatis diaktifkan setiap ${config.intervalDays} hari saat Anda membuka Dashboard.`,
      });
    } else {
      setStatusMessage({
        type: 'info',
        text: 'Backup otomatis dijeda. Anda tetap dapat mengunduh cadangan JSON kapan saja.',
      });
    }
  }

  function handleIntervalChange(days: BackupIntervalDays) {
    autoTriggerLockRef.current = false;
    updateConfig((prev) => ({
      ...prev,
      intervalDays: days,
    }));
  }

  return (
    <section
      aria-label="Backup Data Otomatis"
      className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-[#EAF5EC] p-2.5 text-[#15803D] shrink-0">
            <HardDriveDownload className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[#0F2417]">Backup Data Otomatis</h3>
            <p className="text-xs text-[#4A6B56]">
              Unduh seluruh data administrasi Anda ke format JSON sebagai cadangan lokal atau aktifkan pengunduhan terjadwal otomatis.
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs text-[#365441]">
              <span className="font-semibold text-[#15803D]">
                {config.enabled ? `Otomatis Aktif (Setiap ${config.intervalDays} Hari)` : 'Mode Manual'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Terakhir: <span className="font-mono-num">{formatDateTimeId(config.lastBackupAt)}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Berikutnya: <span className="font-mono-num">{nextScheduleLabel}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Interval backup otomatis"
            value={config.intervalDays}
            onChange={(e) => handleIntervalChange(Number(e.target.value) as BackupIntervalDays)}
            className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-2 text-xs font-medium text-[#14532D] focus:border-[#15803D] focus:outline-none"
          >
            <option value={1}>Setiap 1 Hari</option>
            <option value={3}>Setiap 3 Hari</option>
            <option value={7}>Setiap 7 Hari</option>
          </select>

          <button
            type="button"
            onClick={handleToggleAutoBackup}
            aria-pressed={config.enabled}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] ${
              config.enabled
                ? 'border-[#15803D] bg-[#EAF5EC] text-[#14532D] hover:bg-[#DCFCE7]'
                : 'border-[#CBE3D0] bg-white text-[#365441] hover:bg-[#F3FAF4]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            {config.enabled ? 'Matikan Otomatis' : 'Aktifkan Otomatis'}
          </button>

          <button
            type="button"
            onClick={() => void performBackupDownload('manual')}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D]"
          >
            {downloading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {downloading ? 'Menyiapkan JSON...' : 'Unduh Backup JSON'}
          </button>
        </div>
      </div>

      {/* Status Notice */}
      {statusMessage && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
            statusMessage.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : statusMessage.type === 'success'
              ? 'border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D]'
              : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Coverage Metrics & Recent Local Backup Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold text-[#0F2417]">Cakupan Data dalam File Cadangan</h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#E2F0E5] pt-3">
            <div>
              <p className="text-[11px] text-[#4A6B56]">Administrasi</p>
              <p className="mt-0.5 text-lg font-bold text-[#0F2417] font-mono-num">
                {summary.administrasiCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#4A6B56]">Modul Ajar</p>
              <p className="mt-0.5 text-lg font-bold text-[#0F2417] font-mono-num">
                {summary.modulAjarCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#4A6B56]">Asesmen</p>
              <p className="mt-0.5 text-lg font-bold text-[#0F2417] font-mono-num">
                {summary.asesmenCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#4A6B56]">Data Siswa</p>
              <p className="mt-0.5 text-lg font-bold text-[#0F2417] font-mono-num">
                {summary.pesertaDidikCount}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-[#4A6B56]">
            Mencakup identitas guru, kalender, Prota, Promes, CP, TP/ATP, KKTP, modul ajar, jurnal, data siswa, presensi, bank soal, pengolahan nilai, program keagamaan, wali kelas, dan pengaturan sekolah.
          </p>
        </div>

        <div className="space-y-2.5 lg:border-l lg:border-[#E2F0E5] lg:pl-6">
          <h4 className="text-xs font-bold text-[#0F2417]">Riwayat Unduhan Cadangan Lokal</h4>
          <div className="border-t border-[#E2F0E5] pt-2">
            {config.history.length === 0 ? (
              <p className="py-2 text-xs text-[#4A6B56]">
                Belum ada riwayat cadangan pada perangkat ini. Klik <span className="font-semibold text-[#14532D]">Unduh Backup JSON</span> untuk membuat salinan pertama.
              </p>
            ) : (
              <ul className="divide-y divide-[#E2F0E5]">
                {config.history.map((entry) => (
                  <li
                    key={entry.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#0F2417] truncate font-mono-num">
                        {entry.filename}
                      </p>
                      <p className="text-[11px] text-[#4A6B56]">
                        {entry.mode === 'otomatis' ? 'Otomatis' : 'Manual'}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-num">{formatDateTimeId(entry.exportedAt)}</span>
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#15803D] font-mono-num whitespace-nowrap shrink-0">
                      {entry.recordCount} baris · {entry.moduleCount} modul
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
