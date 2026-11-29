import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  MonitorCheck,
  Printer,
  QrCode,
  Search,
  Settings2,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { listTeacherCbtExams } from '../lib/cbtRepo';
import { extractDisplayError, listSheetRows } from '../lib/firestoreRepo';
import { AuthUser, BaseRecord, CbtExam } from '../types/administrasi';
import {
  ExamCardData,
  exportExamCardsToPdf,
  OfficialDocMeta,
  printExamCards,
} from '../utils/exportUtils';

interface KartuUjianViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  initialCbtExamId?: string;
}

const EXAM_PRESETS = [
  {
    label: 'ASAS',
    nama: 'Asesmen Sumatif Akhir Semester (ASAS) PAI',
    prefix: 'ASAS-PAI-',
    jadwal: 'Sesuai Jadwal Panitia Ujian Sekolah',
  },
  {
    label: 'ASTS',
    nama: 'Asesmen Sumatif Tengah Semester (ASTS) PAI',
    prefix: 'ASTS-PAI-',
    jadwal: 'Pekan Penilaian Tengah Semester',
  },
  {
    label: 'Ujian Sekolah',
    nama: 'Ujian Sekolah (US) PAI dan Budi Pekerti',
    prefix: 'US-PAI-',
    jadwal: 'Sesi Pagi (07.30 - 09.30 WIB)',
  },
  {
    label: 'Ujian Praktik',
    nama: 'Ujian Praktik Ibadah & Baca Tulis Al-Qur’an',
    prefix: 'PRK-PAI-',
    jadwal: 'Laboratorium Keagamaan / Masjid Sekolah',
  },
];

const DEFAULT_TATA_TERTIB =
  'Peserta wajib membawa kartu ujian, hadir 15 menit sebelum ujian dimulai, dan menjaga ketertiban selama ujian berlangsung.';

function formatCbtSchedule(jamMulai?: string, jamTutup?: string): string {
  if (!jamMulai && !jamTutup) return 'Sesuai Jadwal Ujian Online CBT';
  const formatPart = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };
  const start = formatPart(jamMulai);
  const end = formatPart(jamTutup);
  if (start && end) return `${start} - ${end}`;
  return start || end;
}

export const KartuUjianView: React.FC<KartuUjianViewProps> = ({
  user,
  docMeta,
  initialCbtExamId,
}) => {
  const [students, setStudents] = useState<BaseRecord[]>([]);
  const [cbtExams, setCbtExams] = useState<CbtExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Source & Student Selection
  const [mode, setMode] = useState<'BATCH' | 'MANUAL'>('BATCH');
  const [selectedKelas, setSelectedKelas] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const [manualNama, setManualNama] = useState('');
  const [manualNis, setManualNis] = useState('');
  const [manualKelas, setManualKelas] = useState('X TKJ 1');

  // Exam & CBT Link Config
  const [selectedCbtId, setSelectedCbtId] = useState<string>(initialCbtExamId || '');
  const [namaUjian, setNamaUjian] = useState(EXAM_PRESETS[0].nama);
  const [jadwalUjian, setJadwalUjian] = useState(EXAM_PRESETS[0].jadwal);
  const [tahunPelajaran, setTahunPelajaran] = useState(docMeta.tahunPelajaran || '2026/2027');
  const [semester, setSemester] = useState(docMeta.semester || 'Ganjil');
  const [tanggalTerbit, setTanggalTerbit] = useState(new Date().toISOString().slice(0, 10));

  // Numbering, Room & Layout Config
  const [nomorPrefix, setNomorPrefix] = useState(`${new Date().getFullYear()}-PAI-`);
  const [nomorAwal, setNomorAwal] = useState(1);
  const [roomMode, setRoomMode] = useState<'SINGLE' | 'AUTO_SPLIT'>('SINGLE');
  const [ruangUjian, setRuangUjian] = useState('Ruang 01');
  const [roomPrefix, setRoomPrefix] = useState('Ruang');
  const [kapasitasPerRuang, setKapasitasPerRuang] = useState(20);
  const [cardsPerPage, setCardsPerPage] = useState<4 | 6>(4);

  // Visual Options
  const [includePhotoBox, setIncludePhotoBox] = useState(true);
  const [includeQrCbt, setIncludeQrCbt] = useState(true);
  const [includeCbtToken, setIncludeCbtToken] = useState(false);
  const [includeTataTertib, setIncludeTataTertib] = useState(true);
  const [catatanTataTertib, setCatatanTataTertib] = useState(DEFAULT_TATA_TERTIB);

  // Signatory
  const [signatoryRole, setSignatoryRole] = useState<'GURU' | 'PANITIA' | 'KEPSEK'>('GURU');
  const [customJabatan, setCustomJabatan] = useState('Guru PAI dan Budi Pekerti');
  const [customNamaSign, setCustomNamaSign] = useState(docMeta.namaGuru);
  const [customNipSign, setCustomNipSign] = useState(docMeta.nipGuru);

  // QR Data URL + Preview Pagination
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [previewPage, setPreviewPage] = useState(0);

  useEffect(() => {
    setTahunPelajaran(docMeta.tahunPelajaran || '2026/2027');
    setSemester(docMeta.semester || 'Ganjil');
    if (signatoryRole === 'GURU') {
      setCustomJabatan('Guru PAI dan Budi Pekerti');
      setCustomNamaSign(docMeta.namaGuru);
      setCustomNipSign(docMeta.nipGuru);
    } else if (signatoryRole === 'KEPSEK') {
      setCustomJabatan(`Kepala ${docMeta.namaSekolah}`);
      setCustomNamaSign(docMeta.kepalaSekolah);
      setCustomNipSign(docMeta.nipKepalaSekolah);
    }
  }, [docMeta, signatoryRole]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      listSheetRows('DATA_SISWA', user).catch(() => []),
      listTeacherCbtExams(user).catch(() => []),
    ])
      .then(([siswaRows, examRows]) => {
        if (!active) return;
        setStudents(siswaRows);
        setCbtExams(examRows);

        if (siswaRows.length > 0) {
          setSelectedStudentIds(siswaRows.slice(0, Math.min(4, siswaRows.length)).map((s) => s.id));
        } else {
          setMode('MANUAL');
        }

        if (initialCbtExamId) {
          const found = examRows.find((ex) => ex.id === initialCbtExamId);
          if (found) {
            setSelectedCbtId(found.id);
            setNamaUjian(found.nama_ujian);
            setJadwalUjian(formatCbtSchedule(found.jam_mulai, found.jam_tutup));
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user.id, initialCbtExamId]);

  const selectedCbt = useMemo(
    () => cbtExams.find((ex) => ex.id === selectedCbtId) || null,
    [cbtExams, selectedCbtId]
  );

  useEffect(() => {
    let active = true;
    if (!selectedCbt || !includeQrCbt || typeof window === 'undefined') {
      setQrDataUrl('');
      return;
    }
    const url = `${window.location.origin}/?cbt=${encodeURIComponent(selectedCbt.id)}`;
    QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
      color: { dark: '#14532D', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [selectedCbt?.id, includeQrCbt]);

  function notify(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  }

  function handleSelectCbt(examId: string) {
    setSelectedCbtId(examId);
    const exam = cbtExams.find((e) => e.id === examId);
    if (exam) {
      setNamaUjian(exam.nama_ujian);
      setJadwalUjian(formatCbtSchedule(exam.jam_mulai, exam.jam_tutup));
      setIncludeQrCbt(true);
    }
  }

  function handleSelectSignatoryRole(role: 'GURU' | 'PANITIA' | 'KEPSEK') {
    setSignatoryRole(role);
    if (role === 'GURU') {
      setCustomJabatan('Guru PAI dan Budi Pekerti');
      setCustomNamaSign(docMeta.namaGuru);
      setCustomNipSign(docMeta.nipGuru);
    } else if (role === 'KEPSEK') {
      setCustomJabatan(`Kepala ${docMeta.namaSekolah}`);
      setCustomNamaSign(docMeta.kepalaSekolah);
      setCustomNipSign(docMeta.nipKepalaSekolah);
    } else {
      setCustomJabatan('Ketua Panitia Ujian');
      setCustomNamaSign(docMeta.namaGuru);
      setCustomNipSign(docMeta.nipGuru);
    }
  }

  const kelasList = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.kelas) set.add(String(s.kelas).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  const visibleStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (selectedKelas !== 'ALL' && String(s.kelas || '').trim() !== selectedKelas) return false;
      if (q) {
        const nama = String(s.nama_siswa || '').toLowerCase();
        const nis = String(s.nis_nisn || '').toLowerCase();
        const kelas = String(s.kelas || '').toLowerCase();
        if (!nama.includes(q) && !nis.includes(q) && !kelas.includes(q)) return false;
      }
      return true;
    });
  }, [students, selectedKelas, searchQuery]);

  function toggleStudent(id: string) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function selectAllVisible() {
    const visibleIds = visibleStudents.map((s) => s.id);
    setSelectedStudentIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  }

  const cardsToGenerate = useMemo<ExamCardData[]>(() => {
    const tokenValue =
      selectedCbt && includeCbtToken && selectedCbt.token ? selectedCbt.token : undefined;
    const activeQr = selectedCbt && includeQrCbt && qrDataUrl ? qrDataUrl : undefined;
    const activeRules = includeTataTertib ? catatanTataTertib.trim() : undefined;

    const buildCard = (
      idx: number,
      namaSiswa: string,
      nisNisn: string,
      kelas: string
    ): ExamCardData => {
      const seq = String(Math.max(1, nomorAwal + idx)).padStart(3, '0');
      const roomNum = Math.floor(idx / Math.max(1, kapasitasPerRuang)) + 1;
      const computedRoom =
        roomMode === 'AUTO_SPLIT'
          ? `${roomPrefix.trim() || 'Ruang'} ${String(roomNum).padStart(2, '0')}`
          : ruangUjian.trim() || 'Ruang 01';

      return {
        nomorPeserta: `${nomorPrefix}${seq}`,
        namaSiswa,
        nisNisn,
        kelas,
        ruangUjian: computedRoom,
        namaUjian: namaUjian.trim() || 'Ujian Pendidikan Agama Islam',
        jadwalUjian: jadwalUjian.trim(),
        tahunPelajaran: tahunPelajaran.trim() || docMeta.tahunPelajaran,
        semester: semester.trim() || docMeta.semester,
        qrDataUrl: activeQr,
        cbtToken: tokenValue,
        includePhotoBox,
        catatanTataTertib: activeRules,
        tanggalTerbit,
        penandatanganJabatan: customJabatan.trim() || 'Guru PAI dan Budi Pekerti',
        penandatanganNama: customNamaSign.trim() || docMeta.namaGuru,
        penandatanganNip: customNipSign.trim() || docMeta.nipGuru,
      };
    };

    if (mode === 'MANUAL') {
      if (!manualNama.trim()) return [];
      return [
        buildCard(0, manualNama.trim(), manualNis.trim() || '-', manualKelas.trim() || '-'),
      ];
    }

    const picked = students.filter((s) => selectedStudentIds.includes(s.id));
    return picked.map((s, idx) =>
      buildCard(
        idx,
        String(s.nama_siswa || 'Peserta Didik'),
        String(s.nis_nisn || '-'),
        String(s.kelas || '-')
      )
    );
  }, [
    mode,
    manualNama,
    manualNis,
    manualKelas,
    students,
    selectedStudentIds,
    selectedCbt,
    includeCbtToken,
    includeQrCbt,
    qrDataUrl,
    includeTataTertib,
    catatanTataTertib,
    includePhotoBox,
    nomorPrefix,
    nomorAwal,
    roomMode,
    ruangUjian,
    roomPrefix,
    kapasitasPerRuang,
    namaUjian,
    jadwalUjian,
    tahunPelajaran,
    semester,
    tanggalTerbit,
    customJabatan,
    customNamaSign,
    customNipSign,
    docMeta,
  ]);

  const totalPreviewPages = Math.max(1, Math.ceil(cardsToGenerate.length / cardsPerPage));
  const safePreviewPage = Math.min(previewPage, totalPreviewPages - 1);

  useEffect(() => {
    setPreviewPage(0);
  }, [cardsToGenerate.length, cardsPerPage]);

  const previewCards = useMemo(() => {
    if (cardsToGenerate.length === 0) {
      return [
        {
          nomorPeserta: `${nomorPrefix}${String(Math.max(1, nomorAwal)).padStart(3, '0')}`,
          namaSiswa: 'Ahmad Rifai',
          nisNisn: '20261001',
          kelas: 'X TKJ 1',
          ruangUjian: roomMode === 'AUTO_SPLIT' ? `${roomPrefix} 01` : ruangUjian || 'Ruang 01',
          namaUjian: namaUjian || EXAM_PRESETS[0].nama,
          jadwalUjian,
          tahunPelajaran,
          semester,
          qrDataUrl: selectedCbt && includeQrCbt && qrDataUrl ? qrDataUrl : undefined,
          cbtToken: selectedCbt && includeCbtToken ? selectedCbt.token : undefined,
          includePhotoBox,
          catatanTataTertib: includeTataTertib ? catatanTataTertib : undefined,
          tanggalTerbit,
          penandatanganJabatan: customJabatan,
          penandatanganNama: customNamaSign,
          penandatanganNip: customNipSign,
        } satisfies ExamCardData,
      ];
    }
    const start = safePreviewPage * cardsPerPage;
    return cardsToGenerate.slice(start, start + cardsPerPage);
  }, [
    cardsToGenerate,
    safePreviewPage,
    cardsPerPage,
    nomorPrefix,
    nomorAwal,
    roomMode,
    roomPrefix,
    ruangUjian,
    namaUjian,
    jadwalUjian,
    tahunPelajaran,
    semester,
    selectedCbt,
    includeQrCbt,
    qrDataUrl,
    includeCbtToken,
    includePhotoBox,
    includeTataTertib,
    catatanTataTertib,
    tanggalTerbit,
    customJabatan,
    customNamaSign,
    customNipSign,
  ]);

  async function handleDownloadPdf() {
    if (cardsToGenerate.length === 0) {
      notify('error', 'Pilih minimal satu peserta didik atau isi nama peserta terlebih dahulu.');
      return;
    }
    setExporting(true);
    try {
      await exportExamCardsToPdf(cardsToGenerate, docMeta, cardsPerPage);
      notify(
        'success',
        `${cardsToGenerate.length} kartu peserta ujian berhasil diunduh sebagai PDF (${cardsPerPage} kartu/halaman).`
      );
    } catch (err) {
      notify('error', extractDisplayError(err, 'Gagal mengekspor kartu ujian ke PDF.'));
    } finally {
      setExporting(false);
    }
  }

  async function handlePrint() {
    if (cardsToGenerate.length === 0) {
      notify('error', 'Pilih minimal satu peserta didik atau isi nama peserta terlebih dahulu.');
      return;
    }
    setPrinting(true);
    try {
      await printExamCards(cardsToGenerate, docMeta, cardsPerPage);
    } catch (err) {
      notify('error', extractDisplayError(err, 'Gagal menyiapkan halaman cetak kartu ujian.'));
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="space-y-6">
      {toast && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-0.5 hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Ticket className="h-5 w-5 text-[#15803D]" />
              <h2 className="text-lg font-bold text-[#0F2417]">
                Generator Kartu Peserta Ujian
              </h2>
            </div>
            <p className="text-xs text-[#4A6B56]">
              Terbitkan kartu peserta ujian resmi dari Data Siswa dan jadwal Ujian Online (CBT) siap cetak A4 ({cardsPerPage} kartu per lembar).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              disabled={printing || cardsToGenerate.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3.5 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              {printing ? 'Menyiapkan...' : `Cetak Kartu (${cardsToGenerate.length})`}
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exporting || cardsToGenerate.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? 'Menyusun PDF...' : `Unduh PDF (${cardsToGenerate.length})`}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Configuration Column */}
        <div className="xl:col-span-5 space-y-5">
          {/* 1. Exam Info & CBT Link */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-[#0F2417] border-b border-[#E2F0E5] pb-2 flex items-center gap-1.5">
              <MonitorCheck className="h-4 w-4 text-[#15803D]" />
              1. Identitas Ujian &amp; Tautan CBT
            </h3>

            {cbtExams.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  Hubungkan ke Ujian Online (CBT)
                </label>
                <select
                  value={selectedCbtId}
                  onChange={(e) => handleSelectCbt(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                >
                  <option value="">-- Ujian Reguler / Tanpa Tautan CBT --</option>
                  {cbtExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.nama_ujian} ({ex.questions.length} Soal)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <p className="text-[11px] font-semibold text-[#4A6B56] mb-1.5">
                Preset Cepat Jenis Ujian:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {EXAM_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setSelectedCbtId('');
                      setNamaUjian(preset.nama);
                      setJadwalUjian(preset.jadwal);
                      setNomorPrefix(`${new Date().getFullYear()}-${preset.prefix}`);
                    }}
                    className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1 text-[11px] font-medium text-[#14532D] hover:bg-[#EAF5EC]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Judul / Nama Ujian</label>
              <input
                type="text"
                value={namaUjian}
                onChange={(e) => setNamaUjian(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Jadwal / Sesi Ujian</label>
              <input
                type="text"
                value={jadwalUjian}
                onChange={(e) => setJadwalUjian(e.target.value)}
                placeholder="Contoh: Senin, 08 Des 2026 · 07.30 WIB"
                className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Tahun Pelajaran</label>
                <input
                  type="text"
                  value={tahunPelajaran}
                  onChange={(e) => setTahunPelajaran(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Semester</label>
                <select
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Tanggal Cetak</label>
                <input
                  type="date"
                  value={tanggalTerbit}
                  onChange={(e) => setTanggalTerbit(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
            </div>

            {selectedCbt && (
              <div className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14532D]">
                  <QrCode className="h-3.5 w-3.5" />
                  Integrasi Kartu Portal CBT Aktif
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-[#1E462B]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeQrCbt}
                      onChange={(e) => setIncludeQrCbt(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#15803D]"
                    />
                    Sertakan QR Portal CBT
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCbtToken}
                      onChange={(e) => setIncludeCbtToken(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#15803D]"
                    />
                    Cantumkan Token ({selectedCbt.token || '-'})
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* 2. Numbering, Room & Print Layout */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-[#0F2417] border-b border-[#E2F0E5] pb-2 flex items-center gap-1.5">
              <Settings2 className="h-4 w-4 text-[#15803D]" />
              2. Nomor Peserta, Ruang &amp; Tata Letak
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Prefix Nomor Peserta</label>
                <input
                  type="text"
                  value={nomorPrefix}
                  onChange={(e) => setNomorPrefix(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nomor Urut Awal</label>
                <input
                  type="number"
                  min={1}
                  value={nomorAwal}
                  onChange={(e) => setNomorAwal(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#1E462B]">Pengaturan Ruang Ujian</label>
                <div className="inline-flex rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setRoomMode('SINGLE')}
                    className={`rounded-md px-2 py-0.5 font-semibold ${
                      roomMode === 'SINGLE' ? 'bg-[#15803D] text-white' : 'text-[#14532D]'
                    }`}
                  >
                    Satu Ruang
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoomMode('AUTO_SPLIT')}
                    className={`rounded-md px-2 py-0.5 font-semibold ${
                      roomMode === 'AUTO_SPLIT' ? 'bg-[#15803D] text-white' : 'text-[#14532D]'
                    }`}
                  >
                    Bagi Otomatis
                  </button>
                </div>
              </div>

              {roomMode === 'SINGLE' ? (
                <input
                  type="text"
                  value={ruangUjian}
                  onChange={(e) => setRuangUjian(e.target.value)}
                  placeholder="Contoh: Ruang 01 / Lab Komputer"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#4A6B56] mb-1">Nama Awal Ruang</label>
                    <input
                      type="text"
                      value={roomPrefix}
                      onChange={(e) => setRoomPrefix(e.target.value)}
                      className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#4A6B56] mb-1">Maks. Siswa / Ruang</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={kapasitasPerRuang}
                      onChange={(e) => setKapasitasPerRuang(Math.max(1, Number(e.target.value) || 20))}
                      className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCardsPerPage(4)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold text-left ${
                  cardsPerPage === 4
                    ? 'border-[#15803D] bg-[#F3FAF4] text-[#14532D]'
                    : 'border-[#CBE3D0] bg-white text-[#4A6B56]'
                }`}
              >
                4 Kartu / Lembar A4
                <span className="block text-[10px] font-normal text-[#4A6B56]">
                  Grid 2×2 lengkap dengan tata tertib
                </span>
              </button>
              <button
                type="button"
                onClick={() => setCardsPerPage(6)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold text-left ${
                  cardsPerPage === 6
                    ? 'border-[#15803D] bg-[#F3FAF4] text-[#14532D]'
                    : 'border-[#CBE3D0] bg-white text-[#4A6B56]'
                }`}
              >
                6 Kartu / Lembar A4
                <span className="block text-[10px] font-normal text-[#4A6B56]">
                  Grid 2×3 ringkas hemat kertas
                </span>
              </button>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-[#1E462B]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePhotoBox}
                  onChange={(e) => setIncludePhotoBox(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#15803D]"
                />
                Kotak Pas Foto 3×4
              </label>
              {cardsPerPage === 4 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeTataTertib}
                    onChange={(e) => setIncludeTataTertib(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#15803D]"
                  />
                  Catatan Tata Tertib
                </label>
              )}
            </div>

            {cardsPerPage === 4 && includeTataTertib && (
              <div>
                <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">
                  Teks Tata Tertib Singkat
                </label>
                <textarea
                  rows={2}
                  value={catatanTataTertib}
                  onChange={(e) => setCatatanTataTertib(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
            )}

            <div className="border-t border-[#E2F0E5] pt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#1E462B]">Penandatangan Kartu</label>
                <select
                  value={signatoryRole}
                  onChange={(e) =>
                    handleSelectSignatoryRole(e.target.value as 'GURU' | 'PANITIA' | 'KEPSEK')
                  }
                  className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1 text-[11px] text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                >
                  <option value="GURU">Guru PAI</option>
                  <option value="PANITIA">Ketua Panitia</option>
                  <option value="KEPSEK">Kepala Sekolah</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={customNamaSign}
                  onChange={(e) => setCustomNamaSign(e.target.value)}
                  placeholder="Nama penandatangan"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-1.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
                <input
                  type="text"
                  value={customNipSign}
                  onChange={(e) => setCustomNipSign(e.target.value)}
                  placeholder="NIP / NUPTK"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-1.5 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* 3. Student Selection */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2F0E5] pb-2">
              <h3 className="text-sm font-bold text-[#0F2417] flex items-center gap-1.5">
                <Users className="h-4 w-4 text-[#15803D]" />
                3. Pilih Peserta Ujian ({mode === 'BATCH' ? selectedStudentIds.length : manualNama.trim() ? 1 : 0})
              </h3>
              <div className="inline-flex rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('BATCH')}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    mode === 'BATCH' ? 'bg-[#15803D] text-white' : 'text-[#14532D]'
                  }`}
                >
                  Dari Data Siswa
                </button>
                <button
                  type="button"
                  onClick={() => setMode('MANUAL')}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    mode === 'MANUAL' ? 'bg-[#15803D] text-white' : 'text-[#14532D]'
                  }`}
                >
                  Input Manual
                </button>
              </div>
            </div>

            {mode === 'MANUAL' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nama Lengkap Peserta</label>
                  <input
                    type="text"
                    value={manualNama}
                    onChange={(e) => setManualNama(e.target.value)}
                    placeholder="Contoh: Siti Nurhaliza"
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIS / NISN</label>
                    <input
                      type="text"
                      value={manualNis}
                      onChange={(e) => setManualNis(e.target.value)}
                      placeholder="20261002"
                      className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kelas</label>
                    <input
                      type="text"
                      value={manualKelas}
                      onChange={(e) => setManualKelas(e.target.value)}
                      placeholder="X TKJ 1"
                      className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ) : loading ? (
              <div className="space-y-2">
                <div className="h-9 animate-pulse rounded-lg bg-[#F3FAF4]" />
                <div className="h-32 animate-pulse rounded-lg bg-[#F3FAF4]" />
              </div>
            ) : students.length === 0 ? (
              <div className="rounded-lg border border-[#E2F0E5] bg-[#F8FCF9] p-4 text-xs text-[#4A6B56] space-y-2">
                <p>
                  Belum ada data pada modul <strong>Data Siswa</strong>. Anda tetap bisa mencetak kartu ujian menggunakan mode <strong>Input Manual</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setMode('MANUAL')}
                  className="rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  Buka Input Manual
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedKelas}
                    onChange={(e) => setSelectedKelas(e.target.value)}
                    className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                  >
                    <option value="ALL">Semua Kelas ({students.length})</option>
                    {kelasList.map((k) => (
                      <option key={k} value={k}>
                        Kelas {k}
                      </option>
                    ))}
                  </select>
                  <div className="relative flex-1 min-w-[140px]">
                    <Search className="h-3.5 w-3.5 text-[#4A6B56] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama / NIS..."
                      className="w-full rounded-lg border border-[#CBE3D0] pl-8 pr-2.5 py-1.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#4A6B56]">
                  <span>
                    Menampilkan <strong className="font-mono-num">{visibleStudents.length}</strong> siswa
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectAllVisible}
                      className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds([])}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                <div className="max-h-60 overflow-y-auto divide-y divide-[#E2F0E5] rounded-lg border border-[#CBE3D0]">
                  {visibleStudents.length === 0 ? (
                    <div className="p-4 text-center text-xs text-[#4A6B56]">
                      Tidak ada siswa yang sesuai pencarian.
                    </div>
                  ) : (
                    visibleStudents.map((s) => {
                      const checked = selectedStudentIds.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-[#F8FCF9] ${
                            checked ? 'bg-[#F3FAF4]' : 'bg-white'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStudent(s.id)}
                              className="h-3.5 w-3.5 accent-[#15803D]"
                            />
                            <span className="font-semibold text-[#0F2417] truncate">{s.nama_siswa}</span>
                          </span>
                          <span className="text-[11px] text-[#4A6B56] shrink-0">
                            {s.kelas} · <span className="font-mono-num">{s.nis_nisn}</span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live A4 Sheet Preview */}
        <div className="xl:col-span-7 rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2F0E5] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F2417]">Pratinjau Lembar Kartu Ujian (A4)</h3>
              <p className="text-[11px] text-[#4A6B56]">
                {cardsToGenerate.length > 0
                  ? `${cardsToGenerate.length} kartu siap cetak · ${totalPreviewPages} halaman A4 (${cardsPerPage} kartu/halaman)`
                  : 'Menampilkan contoh tata letak kartu peserta ujian resmi.'}
              </p>
            </div>

            {totalPreviewPages > 1 && (
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  disabled={safePreviewPage === 0}
                  onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
                  className="rounded-lg border border-[#CBE3D0] p-1.5 text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-40"
                  aria-label="Halaman sebelumnya"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono-num text-[11px] font-semibold text-[#0F2417] px-1">
                  Hal {safePreviewPage + 1} / {totalPreviewPages}
                </span>
                <button
                  type="button"
                  disabled={safePreviewPage >= totalPreviewPages - 1}
                  onClick={() => setPreviewPage((p) => Math.min(totalPreviewPages - 1, p + 1))}
                  className="rounded-lg border border-[#CBE3D0] p-1.5 text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-40"
                  aria-label="Halaman berikutnya"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E2F0E5] bg-[#F8FCF9] p-3 sm:p-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {previewCards.map((card, idx) => {
                const formattedDate = new Date(card.tanggalTerbit || Date.now()).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                });
                const isCompact = cardsPerPage === 6;

                return (
                  <div
                    key={`${card.nomorPeserta}-${idx}`}
                    className="border border-dashed border-slate-400 p-1 bg-white"
                  >
                    <div
                      className={`border-[1.5px] border-[#14532D] bg-white flex flex-col justify-between ${
                        isCompact ? 'p-2.5 min-h-[245px]' : 'p-3 min-h-[305px]'
                      }`}
                    >
                      {/* Kop */}
                      <div className="flex items-center gap-2 border-b-2 border-[#14532D] pb-1.5 mb-2">
                        <img
                          src="/assets/school/logo_smk.jpg"
                          alt="Logo Sekolah"
                          className={`${isCompact ? 'h-7 w-7' : 'h-8 w-8'} object-contain shrink-0`}
                        />
                        <div className="flex-1 text-center min-w-0">
                          <p className="text-[9px] font-bold text-[#14532D] uppercase truncate">
                            {docMeta.namaSekolah}
                          </p>
                          <p className="text-[11px] font-extrabold text-[#0F2417] tracking-wide leading-tight">
                            KARTU PESERTA UJIAN
                          </p>
                          <p className="text-[8.5px] text-[#4A6B56] truncate">
                            {card.namaUjian} · TP {card.tahunPelajaran} ({card.semester})
                          </p>
                        </div>
                      </div>

                      {/* Nomor Peserta & Ruang */}
                      <div className="flex items-center justify-between gap-2 rounded border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1.5 mb-2">
                        <div>
                          <p className="text-[7px] font-semibold text-[#4A6B56] uppercase">Nomor Peserta</p>
                          <p className="text-xs font-bold font-mono-num text-[#14532D]">
                            {card.nomorPeserta}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[7px] font-semibold text-[#4A6B56] uppercase">Ruang Ujian</p>
                          <p className="text-[11px] font-bold text-[#0F2417]">{card.ruangUjian}</p>
                        </div>
                      </div>

                      {/* Detail & Media */}
                      <div className="flex items-start justify-between gap-2 flex-1">
                        <table className="w-full text-[10px] leading-snug border-collapse">
                          <tbody>
                            <tr>
                              <td className="w-14 text-slate-500 py-0.5 align-top">Nama</td>
                              <td className="w-2 text-slate-500 py-0.5 align-top">:</td>
                              <td className="font-bold text-[#0F2417] py-0.5">{card.namaSiswa}</td>
                            </tr>
                            <tr>
                              <td className="text-slate-500 py-0.5 align-top">NIS/NISN</td>
                              <td className="text-slate-500 py-0.5 align-top">:</td>
                              <td className="font-mono-num text-[#0F2417] py-0.5">{card.nisNisn}</td>
                            </tr>
                            <tr>
                              <td className="text-slate-500 py-0.5 align-top">Kelas</td>
                              <td className="text-slate-500 py-0.5 align-top">:</td>
                              <td className="font-bold text-[#0F2417] py-0.5">{card.kelas}</td>
                            </tr>
                            {card.jadwalUjian && (
                              <tr>
                                <td className="text-slate-500 py-0.5 align-top">Jadwal</td>
                                <td className="text-slate-500 py-0.5 align-top">:</td>
                                <td className="text-slate-700 py-0.5">{card.jadwalUjian}</td>
                              </tr>
                            )}
                            {card.cbtToken && (
                              <tr>
                                <td className="text-slate-500 py-0.5 align-top">Token CBT</td>
                                <td className="text-slate-500 py-0.5 align-top">:</td>
                                <td className="font-mono-num font-bold text-[#14532D] py-0.5">
                                  {card.cbtToken}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>

                        {(card.includePhotoBox !== false || (card.qrDataUrl && !isCompact)) && (
                          <div className="flex flex-col items-center gap-1.5 shrink-0">
                            {card.includePhotoBox !== false && (
                              <div
                                className={`${
                                  isCompact ? 'w-11 h-14 text-[8px]' : 'w-13 h-17 text-[8.5px]'
                                } border border-slate-400 bg-slate-50 flex items-center justify-center text-center text-slate-500 leading-tight px-1`}
                              >
                                Pas Foto
                                <br />
                                3 × 4
                              </div>
                            )}
                            {card.qrDataUrl && !isCompact && (
                              <div className="flex flex-col items-center">
                                <img
                                  src={card.qrDataUrl}
                                  alt="QR Portal CBT"
                                  className="h-13 w-13 border border-[#CBE3D0]"
                                />
                                <span className="text-[7px] font-bold text-[#14532D] mt-0.5">
                                  SCAN CBT
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {card.catatanTataTertib && !isCompact && (
                        <div className="mt-2 rounded border border-[#E2F0E5] bg-[#F8FCF9] px-2 py-1 text-[8.5px] text-slate-600 leading-tight">
                          <strong className="text-[#14532D]">Tata Tertib:</strong> {card.catatanTataTertib}
                        </div>
                      )}

                      {/* Footer & Signatory */}
                      <div className="mt-2.5 pt-1 flex items-end justify-between gap-2">
                        {card.qrDataUrl && isCompact ? (
                          <div className="flex flex-col items-center shrink-0">
                            <img
                              src={card.qrDataUrl}
                              alt="QR Portal CBT"
                              className="h-11 w-11 border border-[#CBE3D0]"
                            />
                            <span className="text-[6.5px] font-bold text-[#14532D]">SCAN CBT</span>
                          </div>
                        ) : (
                          <div />
                        )}

                        <div className="text-[8.5px] text-slate-800 min-w-[135px]">
                          <p>Karangpucung, {formattedDate}</p>
                          <p>{card.penandatanganJabatan}</p>
                          <div className="h-6" />
                          <p className="font-bold text-[#0F2417] leading-tight">
                            {card.penandatanganNama}
                          </p>
                          <p className="text-[7.5px] text-slate-500 font-mono-num">
                            NIP/NUPTK. {card.penandatanganNip || '-'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
