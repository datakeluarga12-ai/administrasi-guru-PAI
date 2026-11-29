import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Megaphone,
  Radio,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { KELAS_OPTIONS } from '../data/moduleSchemas';
import {
  deleteCbtBroadcastMessage,
  getTeacherBroadcastMessages,
  listTeacherCbtExams,
  publishCbtBroadcastMessage,
  toggleCbtBroadcastActive,
} from '../lib/cbtRepo';
import { extractDisplayError } from '../lib/firestoreRepo';
import {
  AuthUser,
  BroadcastKategori,
  BroadcastPrioritas,
  CbtBroadcastMessage,
  CbtExam,
} from '../types/administrasi';

interface CbtBroadcastCardProps {
  user: AuthUser;
  kelasList?: string[];
}

const KATEGORI_OPTIONS: BroadcastKategori[] = [
  'Pemberitahuan Ujian',
  'Pengumuman Penting',
  'Jadwal & Tata Tertib',
];

const QUICK_TEMPLATES: Array<{
  label: string;
  judul: string;
  kategori: BroadcastKategori;
  prioritas: BroadcastPrioritas;
  isi: string;
}> = [
  {
    label: 'Ujian Segera Dimulai',
    judul: 'Ujian Online PAI Segera Dimulai',
    kategori: 'Pemberitahuan Ujian',
    prioritas: 'penting',
    isi: 'Silakan masuk menggunakan NIS masing-masing, periksa identitas Anda, dan kerjakan soal dengan jujur serta teliti sebelum batas waktu ditutup.',
  },
  {
    label: 'Tata Tertib Anti-Curang',
    judul: 'Perhatian Mode Anti-Curang CBT',
    kategori: 'Jadwal & Tata Tertib',
    prioritas: 'penting',
    isi: 'Selama ujian berlangsung dilarang berpindah tab browser, membuka aplikasi lain, atau menyalin teks soal. Pelanggaran berulang akan mengunci sesi otomatis.',
  },
  {
    label: 'Info Susulan & Remedial',
    judul: 'Informasi Ujian Susulan & Remedial PAI',
    kategori: 'Pengumuman Penting',
    prioritas: 'normal',
    isi: 'Bagi peserta didik yang berhalangan hadir atau nilai belum mencapai KKM, silakan menghubungi Guru PAI setelah sesi ujian berakhir untuk jadwal susulan/remedial.',
  },
];

export const CbtBroadcastCard: React.FC<CbtBroadcastCardProps> = ({ user, kelasList = [] }) => {
  const [exams, setExams] = useState<CbtExam[]>([]);
  const [messages, setMessages] = useState<CbtBroadcastMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [judul, setJudul] = useState('');
  const [isi, setIsi] = useState('');
  const [kategori, setKategori] = useState<BroadcastKategori>('Pemberitahuan Ujian');
  const [prioritas, setPrioritas] = useState<BroadcastPrioritas>('normal');
  const [targetExamId, setTargetExamId] = useState<string>('ALL');
  const [targetKelas, setTargetKelas] = useState<string>('ALL');

  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const availableKelas = useMemo(() => {
    const set = new Set<string>([...KELAS_OPTIONS, ...kelasList]);
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b, 'id'));
  }, [kelasList]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      listTeacherCbtExams(user).catch(() => []),
      getTeacherBroadcastMessages(user.id).catch(() => []),
    ])
      .then(([loadedExams, loadedMsgs]) => {
        if (!active) return;
        setExams(loadedExams);
        setMessages(loadedMsgs);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  function notify(type: 'success' | 'error', text: string) {
    setStatusMsg({ type, text });
    window.setTimeout(() => setStatusMsg(null), 5000);
  }

  function applyTemplate(tpl: (typeof QUICK_TEMPLATES)[number]) {
    setJudul(tpl.judul);
    setKategori(tpl.kategori);
    setPrioritas(tpl.prioritas);
    setIsi(tpl.isi);
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!judul.trim() || !isi.trim()) {
      notify('error', 'Judul dan isi pesan siaran wajib diisi.');
      return;
    }

    const selectedExam = exams.find((ex) => ex.id === targetExamId);
    const channelTeacherId = selectedExam ? selectedExam.ownerId : user.id;
    const channelOwnerName = selectedExam ? selectedExam.ownerName : user.nama_lengkap;

    setSubmitting(true);
    try {
      const updated = await publishCbtBroadcastMessage({
        teacherId: channelTeacherId,
        ownerName: channelOwnerName,
        judul: judul.trim(),
        isi: isi.trim(),
        kategori,
        prioritas,
        target_exam_id: selectedExam ? selectedExam.id : 'ALL',
        target_exam_name: selectedExam ? selectedExam.nama_ujian : 'Semua Ujian CBT',
        target_kelas: targetKelas,
        pengirim: user.nama_lengkap,
      });

      if (channelTeacherId === user.id) {
        setMessages(updated);
      }
      setJudul('');
      setIsi('');
      notify(
        'success',
        selectedExam
          ? `Pesan siaran berhasil dikirim ke dasbor siswa untuk ujian "${selectedExam.nama_ujian}".`
          : 'Pesan siaran berhasil dikirim dan langsung tampil di dasbor siswa.'
      );
    } catch (err: any) {
      notify('error', extractDisplayError(err, 'Gagal mengirim pesan siaran ke Firestore.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(msg: CbtBroadcastMessage) {
    setBusyId(msg.id);
    try {
      const updated = await toggleCbtBroadcastActive(
        user.id,
        user.nama_lengkap,
        msg.id,
        !msg.aktif
      );
      setMessages(updated);
      notify(
        'success',
        !msg.aktif
          ? 'Pesan siaran ditayangkan kembali di dasbor siswa.'
          : 'Pesan siaran diarsipkan dan disembunyikan dari dasbor siswa.'
      );
    } catch (err: any) {
      notify('error', extractDisplayError(err, 'Gagal mengubah status pesan siaran.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(msgId: string) {
    setBusyId(msgId);
    try {
      const updated = await deleteCbtBroadcastMessage(user.id, user.nama_lengkap, msgId);
      setMessages(updated);
      setConfirmDeleteId(null);
      notify('success', 'Pesan siaran berhasil dihapus.');
    } catch (err: any) {
      notify('error', extractDisplayError(err, 'Gagal menghapus pesan siaran.'));
    } finally {
      setBusyId(null);
    }
  }

  const activeCount = messages.filter((m) => m.aktif).length;

  return (
    <section
      aria-label="Pesan Siaran ke Dasbor Siswa"
      className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2F0E5] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-[#15803D]" />
            <h3 className="text-base font-bold text-[#0F2417]">
              Pesan Siaran ke Dasbor Siswa
            </h3>
          </div>
          <p className="text-xs text-[#4A6B56]">
            Kirimkan pemberitahuan ujian atau pengumuman penting secara real-time ke portal dasbor siswa melalui Firebase Firestore.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] shrink-0 self-start sm:self-auto">
          <Radio className="h-3.5 w-3.5 text-[#15803D]" />
          <span className="font-mono-num">{activeCount}</span>
          <span>Siaran Aktif</span>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium ${
            statusMsg.type === 'success'
              ? 'border-green-200 bg-green-50 text-[#14532D]'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="p-0.5 hover:opacity-75"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Composer Form */}
        <form onSubmit={handlePublish} className="lg:col-span-6 space-y-3.5">
          <div>
            <p className="text-[11px] font-semibold text-[#4A6B56] mb-1.5">Template Cepat:</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1 text-[11px] font-medium text-[#14532D] hover:bg-[#EAF5EC] transition-colors"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Judul Pengumuman / Pemberitahuan <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={judul}
              onChange={(e) => setJudul(e.target.value)}
              placeholder="Contoh: Pemberitahuan Pelaksanaan Ujian CBT PAI"
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kategori</label>
              <select
                value={kategori}
                onChange={(e) => setKategori(e.target.value as BroadcastKategori)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                {KATEGORI_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Prioritas</label>
              <select
                value={prioritas}
                onChange={(e) => setPrioritas(e.target.value as BroadcastPrioritas)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="normal">Normal (Informasi)</option>
                <option value="penting">Penting / Mendesak</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                Target Ujian CBT
              </label>
              <select
                value={targetExamId}
                onChange={(e) => setTargetExamId(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="ALL">Semua Ujian CBT</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.nama_ujian}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Target Kelas</label>
              <select
                value={targetKelas}
                onChange={(e) => setTargetKelas(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="ALL">Semua Kelas</option>
                {availableKelas.map((k) => (
                  <option key={k} value={k}>
                    Kelas {k}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-[#1E462B]">
                Isi Pesan Siaran <span className="text-red-500">*</span>
              </label>
              <span className="text-[11px] font-mono-num text-[#4A6B56]">{isi.length}/800</span>
            </div>
            <textarea
              required
              rows={4}
              maxLength={800}
              value={isi}
              onChange={(e) => setIsi(e.target.value)}
              placeholder="Tulis pengumuman atau instruksi ujian untuk siswa..."
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 transition-colors"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Mengirim Pesan Siaran...' : 'Kirim Pesan Siaran'}
          </button>
        </form>

        {/* Sent Broadcasts History */}
        <div className="lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#0F2417]">
              Riwayat Pesan Siaran Terkirim ({messages.length}/15)
            </h4>
            <span className="text-[11px] text-[#4A6B56]">Sinkron otomatis ke portal siswa</span>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              {[1, 2].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-[#F3FAF4]" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F3FAF4] p-6 text-center">
              <p className="text-xs font-semibold text-[#14532D]">Belum Ada Pesan Siaran</p>
              <p className="mt-1 text-[11px] text-[#4A6B56]">
                Kirim pesan pertama Anda di formulir sebelah kiri untuk menampilkan pengumuman langsung di dasbor siswa.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[370px] overflow-y-auto pr-1">
              {messages.map((msg) => {
                const isUrgent = msg.prioritas === 'penting';
                const formattedTime = new Date(msg.created_at).toLocaleString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      !msg.aktif
                        ? 'border-slate-200 bg-slate-50/70 opacity-75'
                        : isUrgent
                        ? 'border-amber-300 bg-amber-50/60'
                        : 'border-[#CBE3D0] bg-[#F3FAF4]/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              isUrgent
                                ? 'bg-amber-200 text-amber-950'
                                : 'bg-[#DCFCE7] text-[#14532D]'
                            }`}
                          >
                            {isUrgent ? 'PENTING' : msg.kategori}
                          </span>
                          <span className="text-[11px] text-[#4A6B56] font-mono-num">
                            {formattedTime}
                          </span>
                          {!msg.aktif && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              Diarsipkan
                            </span>
                          )}
                        </div>
                        <h5 className="mt-1 text-xs font-bold text-[#0F2417]">{msg.judul}</h5>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === msg.id}
                          onClick={() => handleToggleActive(msg)}
                          title={msg.aktif ? 'Sembunyikan dari siswa' : 'Tayangkan kembali'}
                          className="rounded-lg border border-[#CBE3D0] bg-white p-1.5 text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50"
                        >
                          {msg.aktif ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>

                        {confirmDeleteId === msg.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busyId === msg.id}
                              onClick={() => handleDelete(msg.id)}
                              className="rounded bg-red-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-700"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === msg.id}
                            onClick={() => setConfirmDeleteId(msg.id)}
                            title="Hapus pesan siaran"
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="mt-1.5 text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                      {msg.isi}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#4A6B56]">
                      <span>
                        Ujian: <strong className="text-[#14532D]">{msg.target_exam_name}</strong>
                      </span>
                      <span>
                        Kelas:{' '}
                        <strong className="text-[#14532D]">
                          {msg.target_kelas === 'ALL' ? 'Semua Kelas' : msg.target_kelas}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
