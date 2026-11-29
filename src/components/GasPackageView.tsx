import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  GraduationCap,
  Search,
  Sparkles,
} from 'lucide-react';
import { GAS_FILES, GAS_GUIDES } from '../data/gasPackage';
import { downloadTextOrCodeFile } from '../utils/exportUtils';

interface TutorialStep {
  title: string;
  detail: string;
  tip?: string;
}

interface TutorialItem {
  id: string;
  kategori: 'Administrasi Inti' | 'Siswa & Kehadiran' | 'Asesmen & CBT' | 'Program Khusus & AI';
  judul: string;
  ringkasan: string;
  estimasi: string;
  steps: TutorialStep[];
}

const TUTORIAL_STORAGE_KEY = 'pai_tutorial_completed_steps_v1';

const TUTORIAL_ITEMS: TutorialItem[] = [
  {
    id: 'tut-identitas-perencanaan',
    kategori: 'Administrasi Inti',
    judul: '1. Melengkapi Identitas Guru & Perangkat Perencanaan (PROTA, PROMES, ATP, Modul Ajar)',
    ringkasan:
      'Langkah awal menyiapkan identitas sekolah, penandatangan dokumen resmi, hingga menyusun PROTA, PROMES, dan Modul Ajar Kurikulum Merdeka.',
    estimasi: '5 Menit',
    steps: [
      {
        title: 'Buka menu Identitas Guru',
        detail:
          'Isi Nama Guru, NIP/NUPTK, Kelas yang Diampu (pisahkan dengan koma, mis. X TKJ 1, X TKJ 2), serta Nama & NIP Kepala Sekolah agar kop surat dan blok tanda tangan di semua ekspor Word/Excel/PDF terisi otomatis.',
      },
      {
        title: 'Atur Kalender Pendidikan & Jadwal Piket Guru',
        detail:
          'Catat minggu efektif pada Kalender Pendidikan dan tambahkan jadwal piket mingguan di menu Jadwal Piket Guru. Sistem otomatis memunculkan pengingat di Dasbor ketika hari piket Anda tiba.',
      },
      {
        title: 'Susun PROTA, PROMES, TP/ATP & Modul Ajar',
        detail:
          'Gunakan tombol Tambah Data atau klik Susun dengan AI untuk merancang perangkat otomatis berbasis Kurikulum Merdeka. Anda dapat menyunting seluruh hasil sebelum menyimpan ke Firestore.',
        tip: 'Gunakan tombol Rekomendasi AI di samping kolom kosong pada form agar pengisian jauh lebih cepat.',
      },
    ],
  },
  {
    id: 'tut-data-siswa-presensi-qr',
    kategori: 'Siswa & Kehadiran',
    judul: '2. Mengelola Data Siswa & Presensi QR Code Real-Time',
    ringkasan:
      'Impor/ekspor data peserta didik per kelas lalu buat QR Code absensi yang langsung dipindai siswa dari ponsel.',
    estimasi: '4 Menit',
    steps: [
      {
        title: 'Impor atau Tambah Data Siswa',
        detail:
          'Buka menu Data Siswa, unduh Template Excel, lalu klik Impor Excel untuk memasukkan daftar siswa beserta NIS/NISN dan kelas secara massal. Gunakan filter kelas dan menu Ekspor Data (CSV/Excel) kapan saja.',
      },
      {
        title: 'Buat Sesi QR Code di Menu Presensi',
        detail:
          'Masuk ke menu Presensi, pilih Kelas, Tanggal, dan Materi pada panel Pembuat QR Code Otomatis, lalu klik Buat QR Presensi. QR Code dan tautan khusus siswa langsung muncul.',
      },
      {
        title: 'Siswa Scan QR & Sinkronkan ke Rekap',
        detail:
          'Siswa memindai QR Code lewat kamera ponsel, memasukkan NIS/NISN (nama & kelas terisi otomatis), memilih Hadir/Izin/Sakit, lalu mengirim. Daftar hadir tampil real-time dan siap disimpan ke tabel Presensi dengan 1 klik.',
        tip: 'Tutup sesi QR setelah jam pelajaran selesai agar siswa tidak melakukan absensi di luar waktu kelas.',
      },
    ],
  },
  {
    id: 'tut-asesmen-cbt-kkm',
    kategori: 'Asesmen & CBT',
    judul: '3. Pembuatan Soal AI, Ujian Online (CBT), Pesan Siaran & Analisis Ketuntasan KKM',
    ringkasan:
      'Alur lengkap dari membuat paket soal AI, menjalankan ujian CBT anti-curang, mengirim pengumuman ke siswa, hingga analisis KKM & remedial.',
    estimasi: '7 Menit',
    steps: [
      {
        title: 'Buat Soal PAI Otomatis & Simpan ke Bank Soal',
        detail:
          'Pada menu Pembuat Soal AI, pilih Fase/Kelas, topik materi PAI, jumlah soal PG/Uraian, dan tingkat kesulitan. Simpan butir soal ke Bank Soal & Kartu Soal.',
      },
      {
        title: 'Publikasikan Ujian CBT & Kirim Pesan Siaran',
        detail:
          'Buka Ujian Online (CBT) untuk memilih soal, mengaktifkan acak soal/opsi, serta mengatur token dan mode anti-curang. Dari Dasbor Guru, gunakan panel Pesan Siaran untuk mengirim pengumuman ujian langsung ke dasbor siswa.',
      },
      {
        title: 'Rekap Nilai, Analisis Ketuntasan KKM & Remedial Otomatis',
        detail:
          'Tarik nilai CBT di Pengolahan Nilai, lalu pantau grafik Analisis Ketuntasan KKM per kelas. Untuk siswa yang belum mencapai KKM, klik tombol Buat Program Remedial Otomatis agar langsung tercatat di modul Remedial.',
      },
    ],
  },
  {
    id: 'tut-program-khusus-sertifikat-diskusi',
    kategori: 'Program Khusus & AI',
    judul: '4. Program Khusus PAI, Ruang Diskusi Sejawat & Generator Sertifikat Digital',
    ringkasan:
      'Kolaborasi guru PAI di Ruang Diskusi real-time serta pencetakan sertifikat digital otomatis untuk lulusan program tahfidz & keagamaan.',
    estimasi: '4 Menit',
    steps: [
      {
        title: 'Catat Program Keagamaan Sekolah',
        detail:
          'Kelola Tadarus Al-Qur’an, Salat Berjamaah, Program Tahfiz, PHBI, dan Pesantren Ramadan di menu Program Keagamaan.',
      },
      {
        title: 'Berbagi Materi di Ruang Diskusi PAI',
        detail:
          'Masuk ke Ruang Diskusi PAI untuk membagikan modul, tips mengajar, atau tautan materi ajar kepada rekan guru PAI secara real-time, lengkap dengan kolom komentar dan suka.',
      },
      {
        title: 'Cetak Sertifikat Digital di Generator Sertifikat',
        detail:
          'Buka Generator Sertifikat, pilih satu atau beberapa siswa sekaligus dari Data Siswa, pilih nama program (misal Tahfidz Al-Qur’an Juz 30), cek pratinjau langsung, lalu klik Unduh Sertifikat (PDF) atau Cetak.',
        tip: 'Nomor sertifikat otomatis diurutkan saat Anda memilih mode cetak massal untuk beberapa siswa.',
      },
    ],
  },
  {
    id: 'tut-pemantauan-dashboard',
    kategori: 'Administrasi Inti',
    judul: '5. Memantau Log Aktivitas & Peringatan Berkas Kedaluwarsa di Dasbor',
    ringkasan:
      'Cara membaca panel Log Aktivitas terbaru dan menindaklanjuti notifikasi peringatan berkas administrasi yang belum diperbarui dalam 30 hari.',
    estimasi: '2 Menit',
    steps: [
      {
        title: 'Cek Log Aktivitas Terkini',
        detail:
          'Pada Dasbor Guru, lihat panel Log Aktivitas untuk memantau riwayat pembuatan dan pembaruan terakhir di setiap modul administrasi lengkap dengan waktu dan filter modul.',
      },
      {
        title: 'Tindak Lanjuti Toast Peringatan 30 Hari',
        detail:
          'Jika muncul notifikasi peringatan di kanan bawah (misal Modul Ajar belum diperbarui dalam 30 hari terakhir), klik tombol Perbarui untuk langsung membuka modul terkait.',
      },
    ],
  },
];

const TUTORIAL_CATEGORIES: Array<'Semua' | TutorialItem['kategori']> = [
  'Semua',
  'Administrasi Inti',
  'Siswa & Kehadiran',
  'Asesmen & CBT',
  'Program Khusus & AI',
];

export const GasPackageView: React.FC = () => {
  const [mainTab, setMainTab] = useState<'TUTORIAL' | 'GAS_CODE'>('TUTORIAL');
  const [activeFileId, setActiveFileId] = useState(GAS_FILES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [tutorialCategory, setTutorialCategory] = useState<'Semua' | TutorialItem['kategori']>('Semua');
  const [tutorialSearch, setTutorialSearch] = useState('');
  const [openGuideId, setOpenGuideId] = useState<string>(TUTORIAL_ITEMS[0].id);
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(TUTORIAL_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify(completedSteps));
    } catch {
      // Ignore storage quota errors
    }
  }, [completedSteps]);

  const selectedFile = GAS_FILES.find((f) => f.id === activeFileId) || GAS_FILES[0];

  function handleCopy(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  function toggleStepDone(tutorialId: string, stepIndex: number) {
    const key = `${tutorialId}:${stepIndex}`;
    setCompletedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const filteredTutorials = useMemo(() => {
    return TUTORIAL_ITEMS.filter((item) => {
      if (tutorialCategory !== 'Semua' && item.kategori !== tutorialCategory) return false;
      if (tutorialSearch.trim()) {
        const q = tutorialSearch.trim().toLowerCase();
        const inTitle = item.judul.toLowerCase().includes(q) || item.ringkasan.toLowerCase().includes(q);
        const inSteps = item.steps.some(
          (s) => s.title.toLowerCase().includes(q) || s.detail.toLowerCase().includes(q)
        );
        return inTitle || inSteps;
      }
      return true;
    });
  }, [tutorialCategory, tutorialSearch]);

  const totalStepCount = TUTORIAL_ITEMS.reduce((sum, t) => sum + t.steps.length, 0);
  const doneStepCount = TUTORIAL_ITEMS.reduce(
    (sum, t) => sum + t.steps.filter((_, idx) => completedSteps[`${t.id}:${idx}`]).length,
    0
  );
  const progressPercent = totalStepCount > 0 ? Math.round((doneStepCount / totalStepCount) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header & Top Mode Switcher */}
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#0F2417]">Paket GAS &amp; Panduan Penggunaan</h2>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Pelajari panduan langkah demi langkah seluruh modul administrasi PAI atau salin berkas kode Google Apps Script sekolah.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-1 self-start lg:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setMainTab('TUTORIAL')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mainTab === 'TUTORIAL'
                  ? 'bg-[#15803D] text-white shadow-sm'
                  : 'text-[#14532D] hover:bg-[#EAF5EC]'
              }`}
            >
              <GraduationCap className="h-3.5 w-3.5" />
              Tutorial Penggunaan
            </button>
            <button
              type="button"
              onClick={() => setMainTab('GAS_CODE')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mainTab === 'GAS_CODE'
                  ? 'bg-[#15803D] text-white shadow-sm'
                  : 'text-[#14532D] hover:bg-[#EAF5EC]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Paket Kode GAS
            </button>
          </div>
        </div>

        {mainTab === 'TUTORIAL' ? (
          <div className="mt-5 space-y-5">
            {/* Progress & Filter Bar */}
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#14532D]">
                    Progres Panduan Langkah demi Langkah
                  </span>
                  <span className="font-mono-num font-bold text-[#15803D]">
                    {doneStepCount}/{totalStepCount} Langkah ({progressPercent}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white border border-[#CBE3D0]">
                  <div
                    className="h-full bg-[#15803D] transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              <div className="relative w-full md:w-72 shrink-0">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#4A6B56]" />
                <input
                  type="text"
                  value={tutorialSearch}
                  onChange={(e) => setTutorialSearch(e.target.value)}
                  placeholder="Cari panduan fitur (mis. QR, CBT, KKM)..."
                  className="w-full rounded-lg border border-[#CBE3D0] bg-white pl-9 pr-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
            </div>

            {/* Category Filter Buttons */}
            <div className="flex flex-wrap gap-2">
              {TUTORIAL_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTutorialCategory(cat)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    tutorialCategory === cat
                      ? 'bg-[#14532D] text-white'
                      : 'border border-[#CBE3D0] bg-white text-[#1E462B] hover:bg-[#F3FAF4]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Interactive Step-by-Step Accordion Guides */}
            <div className="space-y-3">
              {filteredTutorials.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F3FAF4] p-8 text-center text-xs text-[#4A6B56]">
                  Tidak ada panduan yang cocok dengan pencarian Anda.
                </div>
              ) : (
                filteredTutorials.map((guide) => {
                  const isOpen = openGuideId === guide.id;
                  const guideDoneCount = guide.steps.filter(
                    (_, idx) => completedSteps[`${guide.id}:${idx}`]
                  ).length;
                  const allDone = guideDoneCount === guide.steps.length;

                  return (
                    <div
                      key={guide.id}
                      className={`rounded-xl border transition-colors ${
                        isOpen ? 'border-[#15803D] bg-white' : 'border-[#CBE3D0] bg-white hover:border-[#86EFAC]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenGuideId(isOpen ? '' : guide.id)}
                        className="w-full flex items-start justify-between gap-4 p-4 text-left"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-[#EAF5EC] px-2 py-0.5 text-[11px] font-semibold text-[#14532D]">
                              {guide.kategori}
                            </span>
                            <span className="text-[11px] text-[#4A6B56] font-mono-num">
                              Estimasi {guide.estimasi}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                                allDone
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {guideDoneCount}/{guide.steps.length} Selesai
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-[#0F2417]">{guide.judul}</h3>
                          <p className="text-xs text-[#4A6B56]">{guide.ringkasan}</p>
                        </div>
                        <span className="mt-1 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] p-1.5 text-[#14532D] shrink-0">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-[#E2F0E5] bg-[#F8FCF9] p-4 space-y-3">
                          {guide.steps.map((step, idx) => {
                            const done = Boolean(completedSteps[`${guide.id}:${idx}`]);
                            return (
                              <div
                                key={idx}
                                className={`rounded-xl border p-3.5 transition-colors ${
                                  done
                                    ? 'border-emerald-300 bg-emerald-50/70'
                                    : 'border-[#CBE3D0] bg-white'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="flex items-start gap-3 min-w-0">
                                    <span
                                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold font-mono-num ${
                                        done
                                          ? 'bg-[#15803D] text-white'
                                          : 'bg-[#EAF5EC] text-[#14532D]'
                                      }`}
                                    >
                                      {done ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                                    </span>
                                    <div className="space-y-1">
                                      <h4
                                        className={`text-xs font-bold ${
                                          done ? 'text-[#14532D]' : 'text-[#0F2417]'
                                        }`}
                                      >
                                        {step.title}
                                      </h4>
                                      <p className="text-xs leading-relaxed text-slate-700">
                                        {step.detail}
                                      </p>
                                      {step.tip && (
                                        <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-[#EAF5EC] px-2.5 py-1.5 text-[11px] text-[#14532D]">
                                          <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#15803D]" />
                                          <span>
                                            <strong>Tips:</strong> {step.tip}
                                          </span>
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => toggleStepDone(guide.id, idx)}
                                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                      done
                                        ? 'border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50'
                                        : 'bg-[#15803D] text-white hover:bg-[#166534]'
                                    }`}
                                  >
                                    <Check className="h-3 w-3" />
                                    {done ? 'Selesai' : 'Tandai Selesai'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {GAS_FILES.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => setActiveFileId(file.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      activeFileId === file.id
                        ? 'bg-[#14532D] text-white'
                        : 'border border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D] hover:bg-[#EAF5EC]'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    {file.filename}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  const bundle = GAS_GUIDES.map((g) => `# ${g.title}\n${g.subtitle}\n\n${g.content}`).join(
                    '\n\n---\n\n'
                  );
                  downloadTextOrCodeFile(
                    'PANDUAN_DEPLOY_PAI_SMKN_KARANGPUCUNG.md',
                    bundle,
                    'text/markdown;charset=utf-8'
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Semua Panduan (.md)
              </button>
            </div>

            {/* Selected Source Viewer */}
            <div className="rounded-xl border border-slate-200 bg-slate-950 text-slate-100 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-3">
                <div>
                  <p className="text-xs font-bold text-white">{selectedFile.label}</p>
                  <p className="text-xs text-slate-400">{selectedFile.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedFile.id, selectedFile.content)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    {copiedId === selectedFile.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === selectedFile.id ? 'Tersalin' : 'Salin Kode'}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextOrCodeFile(selectedFile.filename, selectedFile.content)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Unduh {selectedFile.filename}
                  </button>
                </div>
              </div>
              <pre className="max-h-[420px] overflow-auto p-4 text-xs leading-relaxed font-mono-num text-emerald-100">
                <code>{selectedFile.content}</code>
              </pre>
            </div>

            {/* 4 Indonesian Setup Guides */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {GAS_GUIDES.map((guide) => (
                <div key={guide.id} className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <BookOpen className="h-4 w-4 text-[#15803D] mt-0.5 shrink-0" />
                    <div>
                      <h3 className="text-sm font-bold text-[#0F2417]">{guide.title}</h3>
                      <p className="text-xs text-[#4A6B56]">{guide.subtitle}</p>
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-lg bg-[#F3FAF4] border border-[#CBE3D0] p-3.5 text-xs leading-relaxed text-slate-700 font-sans">
                    {guide.content}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
