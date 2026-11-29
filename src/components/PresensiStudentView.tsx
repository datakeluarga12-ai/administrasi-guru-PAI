import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  QrCode,
  Search,
  UserCheck,
} from 'lucide-react';
import { lookupStudentByNis } from '../lib/cbtRepo';
import {
  getPublicPresensiQrSession,
  getStudentExistingQrCheckin,
  submitStudentQrCheckin,
} from '../lib/communityPresensiRepo';
import { extractDisplayError } from '../lib/firestoreRepo';
import { PresensiQrCheckin, PresensiQrSession, PresensiQrStatus } from '../types/administrasi';

interface PresensiStudentViewProps {
  sessionId: string;
}

export const PresensiStudentView: React.FC<PresensiStudentViewProps> = ({ sessionId }) => {
  const [session, setSession] = useState<PresensiQrSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [nisInput, setNisInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [namaSiswa, setNamaSiswa] = useState('');
  const [kelas, setKelas] = useState('');
  const [status, setStatus] = useState<PresensiQrStatus>('Hadir');
  const [keterangan, setKeterangan] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState<PresensiQrCheckin | null>(null);
  const [lookupHint, setLookupHint] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    getPublicPresensiQrSession(sessionId)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setError('Sesi presensi QR tidak ditemukan atau sudah ditutup oleh guru.');
        } else {
          setSession(res);
          setKelas(res.kelas);
        }
      })
      .catch((err) => {
        if (active) {
          setError(extractDisplayError(err, 'Sesi presensi sudah ditutup atau tidak valid.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  async function handleLookupNis() {
    const clean = nisInput.trim();
    if (!clean) return;
    setLookingUp(true);
    setLookupHint('');
    try {
      const existing = await getStudentExistingQrCheckin(sessionId, clean);
      if (existing) {
        setSubmittedRecord(existing);
        return;
      }
      const student = await lookupStudentByNis(clean);
      if (student) {
        setNamaSiswa(student.nama_siswa);
        setKelas(student.kelas || session?.kelas || '');
        setLookupHint(`Data ditemukan: ${student.nama_siswa} (${student.kelas})`);
      } else {
        setLookupHint('NIS belum ada di database lookup. Silakan ketik nama lengkap Anda di bawah.');
      }
    } catch {
      setLookupHint('Silakan lengkapi nama lengkap Anda secara manual.');
    } finally {
      setLookingUp(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    if (!nisInput.trim() || !namaSiswa.trim() || !kelas.trim()) {
      setError('NIS/NISN, nama lengkap, dan kelas wajib diisi.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const saved = await submitStudentQrCheckin({
        session,
        nis_nisn: nisInput.trim(),
        nama_siswa: namaSiswa.trim(),
        kelas: kelas.trim(),
        status,
        keterangan: keterangan.trim(),
      });
      setSubmittedRecord(saved);
    } catch (err) {
      setError(extractDisplayError(err, 'Gagal mengirim presensi. Pastikan sesi masih aktif.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#EAF5EC] px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-md space-y-5">
        <div className="rounded-2xl border border-[#CBE3D0] bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E2F0E5] pb-4">
            <img
              src="/assets/school/logo_smk.jpg"
              alt="Logo SMK Negeri Karangpucung"
              className="h-11 w-11 rounded-xl border border-[#CBE3D0] bg-white object-contain p-0.5 shrink-0"
            />
            <div>
              <p className="text-[11px] font-semibold text-[#15803D]">SMK Negeri Karangpucung</p>
              <h1 className="text-base font-bold text-[#0F2417]">Presensi Siswa PAI Real-Time</h1>
            </div>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-[#4A6B56]">Memuat sesi presensi QR...</div>
          ) : !session || !session.aktif ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center space-y-2">
              <AlertTriangle className="h-7 w-7 text-amber-600 mx-auto" />
              <p className="text-sm font-bold text-amber-950">Sesi Presensi Tidak Aktif</p>
              <p className="text-xs text-amber-900">
                {error || 'Guru PAI telah menutup sesi absensi QR untuk pertemuan ini.'}
              </p>
            </div>
          ) : submittedRecord ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
              <CheckCircle2 className="h-10 w-10 text-[#15803D] mx-auto" />
              <h2 className="text-base font-bold text-[#14532D]">Presensi Berhasil Tercatat!</h2>
              <div className="rounded-lg border border-emerald-200 bg-white p-3.5 text-left text-xs space-y-1.5">
                <p>
                  <span className="text-[#4A6B56]">Nama:</span>{' '}
                  <strong className="text-[#0F2417]">{submittedRecord.nama_siswa}</strong>
                </p>
                <p>
                  <span className="text-[#4A6B56]">NIS/NISN:</span>{' '}
                  <strong className="font-mono-num text-[#0F2417]">{submittedRecord.nis_nisn}</strong>
                </p>
                <p>
                  <span className="text-[#4A6B56]">Kelas:</span>{' '}
                  <strong className="text-[#0F2417]">{submittedRecord.kelas}</strong>
                </p>
                <p>
                  <span className="text-[#4A6B56]">Status:</span>{' '}
                  <strong className="text-[#15803D]">{submittedRecord.status}</strong>
                </p>
                <p className="flex items-center gap-1 text-[11px] text-[#4A6B56]">
                  <Clock3 className="h-3.5 w-3.5" />
                  <span>
                    Tercatat pada{' '}
                    {new Date(submittedRecord.waktu_absen).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    WIB
                  </span>
                </p>
              </div>
              <p className="text-[11px] text-[#4A6B56]">
                Anda dapat menutup halaman ini sekarang.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-bold text-[#14532D]">
                    <QrCode className="h-3.5 w-3.5" />
                    Kelas {session.kelas}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono-num text-[#4A6B56]">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {session.tanggal}
                  </span>
                </div>
                <p className="text-[#1E462B] font-medium">{session.materi}</p>
                <p className="text-[11px] text-[#4A6B56]">Guru Pengampu: {session.ownerName}</p>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  NIS / NISN <span className="text-red-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={nisInput}
                    onChange={(e) => setNisInput(e.target.value)}
                    placeholder="Masukkan NIS/NISN Anda"
                    className="flex-1 rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={lookingUp || !nisInput.trim()}
                    onClick={handleLookupNis}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {lookingUp ? 'Cek...' : 'Cek NIS'}
                  </button>
                </div>
                {lookupHint && <p className="mt-1 text-[11px] text-[#15803D]">{lookupHint}</p>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  Nama Lengkap Siswa <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={namaSiswa}
                  onChange={(e) => setNamaSiswa(e.target.value)}
                  placeholder="Nama lengkap sesuai absen"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  Kelas <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={kelas}
                  onChange={(e) => setKelas(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Status Kehadiran</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Hadir', 'Izin', 'Sakit'] as PresensiQrStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatus(st)}
                      className={`rounded-lg py-2 text-xs font-bold border transition-colors ${
                        status === st
                          ? 'border-[#15803D] bg-[#15803D] text-white'
                          : 'border-[#CBE3D0] bg-white text-[#14532D] hover:bg-[#F3FAF4]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {status !== 'Hadir' && (
                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">Keterangan</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={keterangan}
                    onChange={(e) => setKeterangan(e.target.value)}
                    placeholder="Contoh: Sakit demam / Izin lomba"
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-3 text-xs font-bold text-white hover:bg-[#166534] disabled:opacity-60"
              >
                <UserCheck className="h-4 w-4" />
                {submitting ? 'Mengirim Presensi...' : 'Kirim Presensi Sekarang'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
