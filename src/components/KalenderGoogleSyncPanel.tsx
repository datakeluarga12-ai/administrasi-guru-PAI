import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import {
  CalendarReminderPreset,
  connectGoogleCalendar,
  deleteSyncedCalendarEvents,
  disconnectCalendarSession,
  getCalendarAccessToken,
  getCalendarAccountEmail,
  initCalendarAuth,
  isValidIsoDate,
  listSyncedCalendarEvents,
  SyncedCalendarEvent,
  syncKalenderRecordsToGoogle,
} from '../lib/googleCalendar';
import { BaseRecord } from '../types/administrasi';
import { OfficialDocMeta } from '../utils/exportUtils';

interface KalenderGoogleSyncPanelProps {
  rows: BaseRecord[];
  allRows: BaseRecord[];
  docMeta: OfficialDocMeta;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type ConfirmModalMode = 'sync' | 'delete';

interface ConfirmItemPreview {
  id: string;
  eventId?: string;
  label: string;
  jenis: string;
  dateRange: string;
  actionTag: 'Tambah Baru' | 'Perbarui' | 'Hapus';
}

function formatIsoRange(start: string, end?: string): string {
  if (!start) return '-';
  const cleanEnd = end && end >= start ? end : start;
  return cleanEnd === start ? start : `${start} s.d. ${cleanEnd}`;
}

export const KalenderGoogleSyncPanel: React.FC<KalenderGoogleSyncPanelProps> = ({
  rows,
  allRows,
  docMeta,
  onToast,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [connected, setConnected] = useState<boolean>(() => Boolean(getCalendarAccessToken()));
  const [accountEmail, setAccountEmail] = useState<string | null>(() => getCalendarAccountEmail());
  const [connecting, setConnecting] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const [syncedMap, setSyncedMap] = useState<Map<string, SyncedCalendarEvent>>(() => new Map());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [reminderPreset, setReminderPreset] = useState<CalendarReminderPreset>('h_minus_1');
  const [confirmMode, setConfirmMode] = useState<ConfirmModalMode | null>(null);

  const validRows = useMemo(
    () => rows.filter((r) => isValidIsoDate(r.tanggal_mulai)),
    [rows]
  );

  // Keep selectedIds synced with visible valid rows when rows change
  useEffect(() => {
    setSelectedIds((prev) => {
      const next = new Set<string>();
      const validIdSet = new Set(validRows.map((r) => String(r.id)));
      for (const id of prev) {
        if (validIdSet.has(id)) next.add(id);
      }
      if (next.size === 0 && validRows.length > 0) {
        for (const r of validRows) {
          next.add(String(r.id));
        }
      }
      return next;
    });
  }, [validRows]);

  useEffect(() => {
    const unsub = initCalendarAuth((state) => {
      setConnected(state.connected);
      setAccountEmail(state.email);
      if (!state.connected) {
        setSyncedMap(new Map());
      }
    });
    return () => unsub();
  }, []);

  async function refreshSyncedStatus(tokenOverride?: string) {
    const token = tokenOverride || getCalendarAccessToken();
    if (!token) {
      setConnected(false);
      setAccountEmail(null);
      return;
    }

    setLoadingStatus(true);
    setInlineError(null);
    try {
      const map = await listSyncedCalendarEvents(token);
      setSyncedMap(map);
    } catch (err: any) {
      const message = err?.message || 'Gagal memeriksa status agenda di Google Calendar.';
      setInlineError(message);
      if (!getCalendarAccessToken()) {
        setConnected(false);
        setAccountEmail(null);
      }
    } finally {
      setLoadingStatus(false);
    }
  }

  async function handleConnectGoogle() {
    setConnecting(true);
    setInlineError(null);
    try {
      const res = await connectGoogleCalendar();
      setConnected(true);
      setAccountEmail(res.email);
      onToast('success', `Google Calendar terhubung (${res.email}).`);
      await refreshSyncedStatus(res.accessToken);
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghubungkan akun Google Calendar.';
      setInlineError(msg);
      onToast('error', msg);
    } finally {
      setConnecting(false);
    }
  }

  function handleDisconnectSession() {
    disconnectCalendarSession();
    setConnected(false);
    setAccountEmail(null);
    setSyncedMap(new Map());
    setConfirmMode(null);
    setInlineError(null);
    onToast('success', 'Sesi sinkronisasi Google Calendar diputuskan.');
  }

  function toggleRowSelection(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedIds(new Set(validRows.map((r) => String(r.id))));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  const selectedRecords = useMemo(
    () => validRows.filter((r) => selectedIds.has(String(r.id))),
    [validRows, selectedIds]
  );

  const syncedInSelection = useMemo(
    () => selectedRecords.filter((r) => syncedMap.has(String(r.id))),
    [selectedRecords, syncedMap]
  );

  const syncedVisibleCount = useMemo(
    () => validRows.filter((r) => syncedMap.has(String(r.id))).length,
    [validRows, syncedMap]
  );

  const totalSyncedOnCalendar = useMemo(() => {
    const knownIds = new Set(allRows.map((r) => String(r.id)));
    let count = 0;
    for (const key of syncedMap.keys()) {
      if (knownIds.has(key)) count++;
    }
    return count;
  }, [allRows, syncedMap]);

  const confirmPreviewItems = useMemo<ConfirmItemPreview[]>(() => {
    if (!confirmMode) return [];
    if (confirmMode === 'sync') {
      return selectedRecords.map((r) => {
        const isUpdate = syncedMap.has(String(r.id));
        return {
          id: String(r.id),
          label: String(r.keterangan || 'Agenda Pendidikan'),
          jenis: String(r.jenis || 'Agenda'),
          dateRange: formatIsoRange(String(r.tanggal_mulai || ''), String(r.tanggal_selesai || '')),
          actionTag: isUpdate ? 'Perbarui' : 'Tambah Baru',
        };
      });
    }
    return syncedInSelection.map((r) => {
      const existing = syncedMap.get(String(r.id))!;
      return {
        id: String(r.id),
        eventId: existing.eventId,
        label: String(r.keterangan || existing.summary || 'Agenda Pendidikan'),
        jenis: String(r.jenis || 'Agenda'),
        dateRange: formatIsoRange(String(r.tanggal_mulai || ''), String(r.tanggal_selesai || '')),
        actionTag: 'Hapus',
      };
    });
  }, [confirmMode, selectedRecords, syncedInSelection, syncedMap]);

  const confirmStats = useMemo(() => {
    const createCount = confirmPreviewItems.filter((i) => i.actionTag === 'Tambah Baru').length;
    const updateCount = confirmPreviewItems.filter((i) => i.actionTag === 'Perbarui').length;
    const deleteCount = confirmPreviewItems.filter((i) => i.actionTag === 'Hapus').length;
    return { createCount, updateCount, deleteCount };
  }, [confirmPreviewItems]);

  async function handleConfirmedExecute() {
    const token = getCalendarAccessToken();
    if (!token) {
      setConfirmMode(null);
      setConnected(false);
      setInlineError('Sesi akses Google Calendar telah berakhir. Silakan hubungkan kembali.');
      return;
    }

    setExecuting(true);
    setInlineError(null);

    try {
      if (confirmMode === 'sync') {
        const res = await syncKalenderRecordsToGoogle(
          token,
          selectedRecords,
          syncedMap,
          docMeta,
          reminderPreset
        );
        setConfirmMode(null);

        if (res.failed > 0 && res.created === 0 && res.updated === 0) {
          const errMsg = res.errors[0] || 'Gagal menyinkronkan agenda ke Google Calendar.';
          setInlineError(errMsg);
          onToast('error', errMsg);
        } else {
          const parts: string[] = [];
          if (res.created > 0) parts.push(`${res.created} agenda ditambahkan`);
          if (res.updated > 0) parts.push(`${res.updated} agenda diperbarui`);
          if (res.failed > 0) parts.push(`${res.failed} gagal`);
          onToast('success', `Sinkronisasi Google Calendar selesai: ${parts.join(', ')}.`);
        }

        if (getCalendarAccessToken()) {
          await refreshSyncedStatus(token);
        } else {
          setConnected(false);
          setAccountEmail(null);
        }
      } else if (confirmMode === 'delete') {
        const itemsToDelete = confirmPreviewItems
          .filter((item) => Boolean(item.eventId))
          .map((item) => ({ eventId: item.eventId!, label: item.label }));
        const res = await deleteSyncedCalendarEvents(token, itemsToDelete);
        setConfirmMode(null);

        if (res.failed > 0 && res.deleted === 0) {
          const errMsg = res.errors[0] || 'Gagal menghapus agenda dari Google Calendar.';
          setInlineError(errMsg);
          onToast('error', errMsg);
        } else {
          const msg =
            res.failed > 0
              ? `${res.deleted} agenda dihapus dari Google Calendar, ${res.failed} gagal.`
              : `${res.deleted} agenda berhasil dihapus dari Google Calendar Anda.`;
          onToast('success', msg);
        }

        if (getCalendarAccessToken()) {
          await refreshSyncedStatus(token);
        } else {
          setConnected(false);
          setAccountEmail(null);
        }
      }
    } finally {
      setExecuting(false);
    }
  }

  return (
    <>
      <section
        aria-label="Integrasi Sinkronisasi Google Calendar"
        className="rounded-xl border border-[#CBE3D0] bg-white overflow-hidden"
      >
        {/* Top Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 px-5 py-4 bg-[#F6FBF7] border-b border-[#DCEBE0]">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-[#E4F3E8] border border-[#CBE3D0] flex items-center justify-center shrink-0 text-[#15803D]">
              <CalendarCheck2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#0F2417]">
                  Sinkronisasi Google Calendar Pribadi
                </h3>
                {connected ? (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3 w-3" />
                    Terhubung ({accountEmail || 'Akun Google'})
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    Belum Terhubung
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[#4A6B56]">
                Kirim jadwal hari efektif, minggu efektif, ujian, dan hari libur dari Kalender Pendidikan langsung ke aplikasi Google Calendar di ponsel Anda.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!connected ? (
              <button
                type="button"
                disabled={connecting}
                onClick={handleConnectGoogle}
                className="inline-flex items-center gap-2.5 rounded-md border border-[#747775] bg-white px-4 py-2 text-xs font-medium text-[#1F1F1F] shadow-xs transition-colors hover:bg-[#F8FAFC] hover:border-[#4285F4] disabled:opacity-60"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{connecting ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={loadingStatus}
                  onClick={() => refreshSyncedStatus()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
                  Perbarui Status
                </button>
                <button
                  type="button"
                  disabled={connecting}
                  onClick={handleConnectGoogle}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Ganti Akun
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectSession}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-red-50 hover:border-red-200 hover:text-red-700"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Putuskan
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {expanded ? (
                <>
                  Sembunyikan <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Atur Sinkronisasi <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Body */}
        {expanded && (
          <div className="p-5 space-y-4">
            {inlineError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 flex items-start justify-between gap-3"
              >
                <span>{inlineError}</span>
                <button
                  type="button"
                  onClick={() => setInlineError(null)}
                  className="text-red-500 hover:text-red-700 shrink-0"
                  aria-label="Tutup pesan error"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {!connected ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="font-semibold text-slate-900">1. Otorisasi Aman per Pengguna</p>
                  <p className="mt-1 text-slate-600 leading-relaxed">
                    Klik <strong>Sign in with Google</strong> di atas untuk memberi izin akses kalender ke akun Google pribadi Anda.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="font-semibold text-slate-900">2. Pilih Agenda &amp; Pengingat</p>
                  <p className="mt-1 text-slate-600 leading-relaxed">
                    Saat ini terdapat <strong className="font-mono-num">{validRows.length} agenda</strong> siap disinkronkan sebagai acara seharian penuh dengan warna kategori.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="font-semibold text-slate-900">3. Bebas Duplikasi</p>
                  <p className="mt-1 text-slate-600 leading-relaxed">
                    Sinkronisasi ulang akan memperbarui jadwal yang sudah ada di Google Calendar tanpa membuat acara ganda.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Sync Toolbar */}
                <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Pengingat Notifikasi Ponsel
                      </label>
                      <select
                        value={reminderPreset}
                        onChange={(e) => setReminderPreset(e.target.value as CalendarReminderPreset)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-[#15803D] focus:outline-none"
                      >
                        <option value="h_minus_1">1 Hari Sebelumnya (07.00 WIB)</option>
                        <option value="h_minus_2">2 Hari Sebelumnya (07.00 WIB)</option>
                        <option value="default">Default Pengaturan Google Calendar</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-slate-600 py-1.5">
                      <span>
                        Dipilih:{' '}
                        <strong className="font-mono-num text-slate-900">{selectedRecords.length}</strong>/{validRows.length}
                      </span>
                      <span className="text-slate-300">|</span>
                      <span>
                        Tersinkron:{' '}
                        <strong className="font-mono-num text-[#15803D]">{syncedVisibleCount}</strong>
                        {totalSyncedOnCalendar > syncedVisibleCount && (
                          <span className="text-slate-500"> ({totalSyncedOnCalendar} total)</span>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={selectAllVisible}
                      disabled={validRows.length === 0}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={clearSelection}
                      disabled={selectedRecords.length === 0}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Kosongkan
                    </button>

                    {syncedInSelection.length > 0 && (
                      <button
                        type="button"
                        disabled={executing || loadingStatus}
                        onClick={() => setConfirmMode('delete')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus dari Google Calendar ({syncedInSelection.length})
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={selectedRecords.length === 0 || executing || loadingStatus}
                      onClick={() => setConfirmMode('sync')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      Sinkronkan ke Google Calendar ({selectedRecords.length})
                    </button>

                    <a
                      href="https://calendar.google.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0F294A] hover:bg-slate-50"
                    >
                      Buka Google Calendar
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                {/* Agenda Selection List */}
                {validRows.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                    Tidak ada agenda Kalender Pendidikan pada filter saat ini untuk disinkronkan.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {validRows.map((row) => {
                      const id = String(row.id);
                      const checked = selectedIds.has(id);
                      const syncedInfo = syncedMap.get(id);
                      return (
                        <label
                          key={id}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                            checked ? 'bg-[#F7FCF8]' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRowSelection(id)}
                              className="h-4 w-4 rounded border-slate-300 text-[#15803D] focus:ring-[#15803D]"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">
                                {row.keterangan || '-'}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono-num">
                                {formatIsoRange(String(row.tanggal_mulai || ''), String(row.tanggal_selesai || ''))} ·{' '}
                                <span className="font-sans font-medium text-slate-700">{row.jenis}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {syncedInfo ? (
                              <>
                                <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Tersinkron
                                </span>
                                <a
                                  href={syncedInfo.htmlLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:underline"
                                  title="Lihat acara ini di Google Calendar"
                                >
                                  Lihat
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </>
                            ) : (
                              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-500">
                                Belum Sinkron
                              </span>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Mandatory Explicit Confirmation Modal before mutating or deleting Google Calendar events */}
      {confirmMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gcal-confirm-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="flex items-start gap-3">
                <div
                  className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
                    confirmMode === 'delete'
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                  }`}
                >
                  {confirmMode === 'delete' ? (
                    <AlertTriangle className="h-5 w-5" />
                  ) : (
                    <CalendarCheck2 className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h4 id="gcal-confirm-title" className="text-sm font-bold text-slate-900">
                    {confirmMode === 'delete'
                      ? `Hapus ${confirmStats.deleteCount} Agenda dari Google Calendar?`
                      : `Sinkronkan ${confirmPreviewItems.length} Agenda ke Google Calendar?`}
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Akun tujuan: <strong>{accountEmail || 'Google Calendar Utama'}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={executing}
                onClick={() => setConfirmMode(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup dialog konfirmasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              {confirmMode === 'sync' ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-slate-800 space-y-1">
                  <p>
                    Perubahan berikut akan diterapkan ke Google Calendar utama Anda:
                  </p>
                  <p className="font-semibold">
                    • {confirmStats.createCount} agenda baru akan ditambahkan
                    {confirmStats.updateCount > 0 && (
                      <span> · {confirmStats.updateCount} agenda tersinkron akan diperbarui</span>
                    )}
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs text-red-900">
                  Sebanyak <strong>{confirmStats.deleteCount} acara</strong> yang sebelumnya disinkronkan akan dihapus dari Google Calendar Anda. Data Kalender Pendidikan di sistem sekolah tetap aman dan tidak terhapus.
                </div>
              )}

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Daftar Agenda yang Diproses ({confirmPreviewItems.length})
                </p>
                <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                  {confirmPreviewItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{item.label}</p>
                        <p className="text-[11px] text-slate-500 font-mono-num">
                          {item.dateRange} · {item.jenis}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                          item.actionTag === 'Hapus'
                            ? 'bg-red-100 text-red-800'
                            : item.actionTag === 'Perbarui'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {item.actionTag}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                disabled={executing}
                onClick={() => setConfirmMode(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={executing || confirmPreviewItems.length === 0}
                onClick={handleConfirmedExecute}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 ${
                  confirmMode === 'delete'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-[#15803D] hover:bg-[#166534]'
                }`}
              >
                {executing && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                {executing
                  ? 'Memproses...'
                  : confirmMode === 'delete'
                  ? 'Ya, Hapus dari Google Calendar'
                  : 'Konfirmasi & Sinkronkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
