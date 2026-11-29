import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  QrCode,
  Radio,
  Save,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { KELAS_OPTIONS } from '../data/moduleSchemas';
import {
  createPresensiQrSession,
  deletePresensiQrSession,
  subscribeTeacherPresensiCheckins,
  subscribeTeacherPresensiSessions,
  syncQrCheckinsToPresensiSheet,
  togglePresensiQrSessionActive,
} from '../lib/communityPresensiRepo';
import { extractDisplayError } from '../lib/firestoreRepo';
import { AuthUser, PresensiQrCheckin, PresensiQrSession } from '../types/administrasi';
import { OfficialDocMeta } from '../utils/exportUtils';

interface PresensiQrPanelProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onSynced?: () => void;
  onToast?: (type: 'success' | 'error', text: string) => void;
}

export const PresensiQrPanel: React.FC<PresensiQrPanelProps> = ({
  user,
  docMeta,
  onSynced,
  onToast,
}) => {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [sessions, setSessions] = useState<PresensiQrSession[]>([]);
  const [checkins, setCheckins] = useState<PresensiQrCheckin[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [kelas, setKelas] = useState<string>(KELAS_OPTIONS[0]);
  const [tanggal, setTanggal] = useState<string>(todayIso);
  const [materi, setMateri] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsubSessions = subscribeTeacherPresensiSessions(user.id, (list) => {
      setSessions(list);
      setSelectedSessionId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
    });
    const unsubCheckins = subscribeTeacherPresensiCheckins(user.id, (list) => {
      setCheckins(list);
    });
    return () => {
      unsubSessions();
      unsubCheckins();
    };
  }, [user.id]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null,
    [sessions, selectedSessionId]
  );

  const sessionLink = useMemo(() => {
    if (!activeSession || typeof window === 'undefined') return '';
    return `${window.location.origin}/?presensi=${encodeURIComponent(activeSession.id)}`;
  }, [activeSession]);

  useEffect(() => {
    if (!sessionLink) {
      setQrDataUrl('');
      return;
    }
    let mounted = true;
    QRCode.toDataURL(sessionLink, {
      width: 280,
      margin: 2,
      color: { dark: '#14532D', light: '#FFFFFF' },
    })
      .then((url) => {
        if (mounted) setQrDataUrl(url);
      })
      .catch(() => {
        if (mounted) setQrDataUrl('');
      });
    return () => {
      mounted = false;
    };
  }, [sessionLink]);

  const sessionCheckins = useMemo(() => {
    if (!activeSession) return [];
    return checkins.filter((c) => c.sessionId === activeSession.id);
  }, [checkins, activeSession]);

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await createPresensiQrSession(user, {
        kelas,
        tanggal,
        materi,
        semester: docMeta.semester || 'Ganjil',
        tahun_pelajaran: docMeta.tahunPelajaran || '2026/2027',
      });
      setSelectedSessionId(created.id);
      setMateri('');
      onToast?.('success', `QR Code Presensi kelas ${created.kelas} siap dipindai siswa secara real-time.`);
    } catch (err) {
      onToast?.('error', extractDisplayError(err, 'Gagal membuat sesi QR Presensi.'));
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(session: PresensiQrSession) {
    setBusyId(session.id);
    try {
      await togglePresensiQrSessionActive(session.id, !session.aktif);
      onToast?.(
        'success',
        !session.aktif
          ? 'Sesi QR Presensi dibuka kembali untuk siswa.'
          : 'Sesi QR Presensi ditutup. Siswa tidak dapat absen lagi pada sesi ini.'
      );
    } catch (err) {
      onToast?.('error', extractDisplayError(err, 'Gagal mengubah status sesi QR.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteSession(sessionId: string) {
    setBusyId(sessionId);
    try {
      await deletePresensiQrSession(sessionId);
      onToast?.('success', 'Sesi QR Presensi dihapus.');
    } catch (err) {
      onToast?.('error', extractDisplayError(err, 'Gagal menghapus sesi QR.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSyncToTable() {
    if (!activeSession || sessionCheckins.length === 0) return;
    setSyncing(true);
    try {
      const { added, skipped } = await syncQrCheckinsToPresensiSheet(user, activeSession, sessionCheckins);
      onToast?.(
        'success',
        added > 0
          ? `${added} presensi QR berhasil disimpan ke Rekap Presensi${skipped > 0 ? ` (${skipped} sudah tercatat)` : ''}.`
          : `Seluruh ${skipped} presensi siswa dari sesi ini sudah tersimpan di Rekap Presensi.`
      );
      if (added > 0) onSynced?.();
    } catch (err) {
      onToast?.('error', extractDisplayError(err, 'Gagal menyinkronkan presensi QR ke tabel.'));
    } finally {
      setSyncing(false);
    }
  }

  function handleCopyLink() {
    if (!sessionLink) return;
    navigator.clipboard.writeText(sessionLink);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  }

  function handleDownloadQr() {
    if (!qrDataUrl || !activeSession) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `QR_Presensi_${activeSession.kelas.replace(/\s+/g, '_')}_${activeSession.tanggal}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return (
    <section
      aria-label="Pembuat QR Code Presensi Real-Time"
      className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2F0E5] pb-3.5">
        <div className="flex items-start gap-2.5">
          <div className="rounded-lg bg-[#EAF5EC] p-2 text-[#15803D] shrink-0">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#0F2417]">
              QR Code Presensi Siswa Otomatis (Real-Time)
            </h3>
            <p className="text-xs text-[#4A6B56]">
              Buat QR Code absensi per pertemuan agar siswa dapat memindai lewat ponsel dan langsung masuk secara real-time.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] shrink-0 self-start sm:self-auto">
          <Radio className="h-3.5 w-3.5 text-[#15803D]" />
          <span>{sessions.filter((s) => s.aktif).length} Sesi Aktif</span>
        </div>
      </div>

      {/* Generator Bar */}
      <form
        onSubmit={handleCreateSession}
        className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end rounded-xl border border-[#E2F0E5] bg-[#F8FCF9] p-4"
      >
        <div className="sm:col-span-3">
          <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kelas</label>
          <select
            value={kelas}
            onChange={(e) => setKelas(e.target.value)}
            className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
          >
            {KELAS_OPTIONS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-3">
          <label className="block text-xs font-semibold text-[#1E462B] mb-1">Tanggal</label>
          <input
            type="date"
            required
            value={tanggal}
            onChange={(e) => setTanggal(e.target.value)}
            className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
          />
        </div>

        <div className="sm:col-span-4">
          <label className="block text-xs font-semibold text-[#1E462B] mb-1">
            Materi / Pertemuan (Opsional)
          </label>
          <input
            type="text"
            maxLength={300}
            value={materi}
            onChange={(e) => setMateri(e.target.value)}
            placeholder="Contoh: QS. Al-Maidah: 48 & Etos Kerja"
            className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
          />
        </div>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={creating}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
          >
            <QrCode className="h-3.5 w-3.5" />
            {creating ? 'Membuat...' : 'Buat QR'}
          </button>
        </div>
      </form>

      {/* Active QR & Live Check-in Split */}
      {sessions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F3FAF4] p-6 text-center text-xs text-[#4A6B56]">
          Belum ada sesi QR Presensi. Pilih kelas &amp; tanggal di atas lalu klik <strong>Buat QR</strong>.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: QR Display & Session Picker */}
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">
                Pilih Sesi QR Presensi ({sessions.length})
              </label>
              <select
                value={activeSession?.id || ''}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.kelas} · {s.tanggal} ({s.aktif ? 'Aktif' : 'Ditutup'})
                    {s.materi ? ` — ${s.materi}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {activeSession && (
              <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-4 flex flex-col items-center text-center space-y-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                      activeSession.aktif
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {activeSession.aktif ? 'QR Aktif — Siap Dipindai' : 'Sesi Ditutup'}
                  </span>
                  <span className="text-xs font-bold text-[#14532D]">{activeSession.kelas}</span>
                </div>

                {qrDataUrl ? (
                  <div className="rounded-xl border border-[#CBE3D0] bg-white p-3 shadow-sm">
                    <img
                      src={qrDataUrl}
                      alt={`QR Code Presensi ${activeSession.kelas}`}
                      className="h-48 w-48 object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-48 w-48 animate-pulse rounded-xl bg-white" />
                )}

                <div className="w-full text-left rounded-lg border border-[#CBE3D0] bg-white px-3 py-2">
                  <p className="text-[10px] font-semibold text-[#4A6B56]">Tautan Presensi Siswa:</p>
                  <p className="text-[11px] font-mono-num text-[#0F2417] truncate">{sessionLink}</p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLink ? 'Tersalin' : 'Salin Link'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Unduh PNG
                  </button>
                  <button
                    type="button"
                    disabled={busyId === activeSession.id}
                    onClick={() => handleToggleActive(activeSession)}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${
                      activeSession.aktif
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-[#15803D] hover:bg-[#166534]'
                    }`}
                  >
                    {activeSession.aktif ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                    {activeSession.aktif ? 'Tutup Sesi' : 'Buka Sesi'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === activeSession.id}
                    onClick={() => handleDeleteSession(activeSession.id)}
                    title="Hapus sesi QR"
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Live Check-ins Table */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#15803D]" />
                <h4 className="text-xs font-bold text-[#0F2417]">
                  Siswa Hadir Real-Time ({sessionCheckins.length})
                </h4>
              </div>
              {activeSession && (
                <button
                  type="button"
                  disabled={syncing || sessionCheckins.length === 0}
                  onClick={handleSyncToTable}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {syncing ? 'Menyimpan...' : 'Simpan ke Rekap Presensi'}
                </button>
              )}
            </div>

            {sessionCheckins.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F8FCF9] p-8 text-center">
                <p className="text-xs font-semibold text-[#14532D]">Menunggu Siswa Memindai QR Code</p>
                <p className="mt-1 text-[11px] text-[#4A6B56]">
                  Tampilkan QR Code di layar proyektor atau bagikan tautan. Nama siswa yang melakukan check-in akan otomatis muncul di sini.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#CBE3D0] overflow-hidden">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D]">
                        <th className="px-3 py-2 font-semibold">NIS</th>
                        <th className="px-3 py-2 font-semibold">Nama Siswa</th>
                        <th className="px-3 py-2 font-semibold">Kelas</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold text-right">Waktu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2F0E5]">
                      {sessionCheckins.map((c) => (
                        <tr key={c.id} className="hover:bg-[#F8FCF9]">
                          <td className="px-3 py-2 font-mono-num text-slate-600">{c.nis_nisn}</td>
                          <td className="px-3 py-2 font-semibold text-[#0F2417]">{c.nama_siswa}</td>
                          <td className="px-3 py-2 text-slate-600">{c.kelas}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${
                                c.status === 'Hadir'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : c.status === 'Izin'
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {c.status}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num text-slate-500">
                            {new Date(c.waktu_absen).toLocaleTimeString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
