import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Printer,
  RefreshCw,
  Save,
  Search,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  listAllAttemptsForTeacher,
  listTeacherCbtExams,
  syncAttemptsListToNilai,
  updateAttemptByTeacher,
} from '../lib/cbtRepo';
import { extractDisplayError } from '../lib/firestoreRepo';
import { AuthUser, CbtAttempt, CbtExam, FieldDef } from '../types/administrasi';
import {
  buildCbtRekapHtml,
  CbtRekapExportOptions,
  CbtRekapExportRow,
  downloadWordFile,
  exportCbtRekapToExcel,
  exportCbtRekapToPdf,
  exportRowsToCsv,
  OfficialDocMeta,
} from '../utils/exportUtils';
import { PrintPreviewModal } from './PrintPreviewModal';

interface RekapNilaiUjianViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  compact?: boolean;
  onSynced?: () => void;
  onDocMetaChanged?: () => void;
}

function getPredikatCode(score: number): 'A' | 'B' | 'C' | 'D' {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 75) return 'C';
  return 'D';
}

function getPredikatLabel(score: number): string {
  if (score >= 90) return 'A (Sangat Baik)';
  if (score >= 80) return 'B (Baik)';
  if (score >= 75) return 'C (Cukup)';
  return 'D (Perlu Bimbingan)';
}

function getStatusLabel(status: CbtAttempt['status']): string {
  if (status === 'selesai') return 'Selesai';
  if (status === 'terkunci') return 'Terkunci (Anti-Curang)';
  return 'Sedang Mengerjakan';
}

const CSV_FIELDS_SINGLE: FieldDef[] = [
  { key: 'nama_siswa', label: 'Nama Siswa', type: 'text' },
  { key: 'kelas', label: 'Kelas', type: 'text' },
  { key: 'benar_total', label: 'Benar / Total PG', type: 'text' },
  { key: 'nilai_skor', label: 'Nilai', type: 'number', numeric: true },
  { key: 'predikat', label: 'Predikat', type: 'text' },
  { key: 'ketuntasan', label: 'Ketuntasan', type: 'text' },
  { key: 'pelanggaran_count', label: 'Pelanggaran', type: 'number', numeric: true },
  { key: 'status_label', label: 'Status', type: 'text' },
  { key: 'selesai_label', label: 'Waktu Selesai', type: 'text' },
];

const CSV_FIELDS_MULTI: FieldDef[] = [
  { key: 'nama_siswa', label: 'Nama Siswa', type: 'text' },
  { key: 'kelas', label: 'Kelas', type: 'text' },
  { key: 'nama_ujian', label: 'Ujian CBT', type: 'text' },
  { key: 'benar_total', label: 'Benar / Total PG', type: 'text' },
  { key: 'nilai_skor', label: 'Nilai', type: 'number', numeric: true },
  { key: 'predikat', label: 'Predikat', type: 'text' },
  { key: 'ketuntasan', label: 'Ketuntasan', type: 'text' },
  { key: 'pelanggaran_count', label: 'Pelanggaran', type: 'number', numeric: true },
  { key: 'status_label', label: 'Status', type: 'text' },
  { key: 'selesai_label', label: 'Waktu Selesai', type: 'text' },
];

export const RekapNilaiUjianView: React.FC<RekapNilaiUjianViewProps> = ({
  user,
  docMeta,
  compact = false,
  onSynced,
  onDocMetaChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [exams, setExams] = useState<CbtExam[]>([]);
  const [attempts, setAttempts] = useState<CbtAttempt[]>([]);

  const [examFilter, setExamFilter] = useState<string>('ALL');
  const [kelasFilter, setKelasFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [ketuntasanFilter, setKetuntasanFilter] = useState<string>('ALL');
  const [kkm, setKkm] = useState<number>(75);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [editingAttemptId, setEditingAttemptId] = useState<string | null>(null);
  const [editScoreValue, setEditScoreValue] = useState<string>('');
  const [savingScore, setSavingScore] = useState(false);

  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [syncingNilai, setSyncingNilai] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [loadedExams, loadedAttempts] = await Promise.all([
        listTeacherCbtExams(user),
        listAllAttemptsForTeacher(user.id),
      ]);
      setExams(loadedExams);
      setAttempts(loadedAttempts);
    } catch (err: any) {
      setError(extractDisplayError(err, 'Gagal memuat rekap nilai ujian CBT siswa.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [user.id]);

  const examMap = useMemo(() => {
    const map = new Map<string, CbtExam>();
    exams.forEach((ex) => map.set(ex.id, ex));
    return map;
  }, [exams]);

  const kelasOptions = useMemo(() => {
    const set = new Set<string>();
    attempts.forEach((a) => {
      if (a.kelas) set.add(a.kelas);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [attempts]);

  const selectedExam = useMemo(
    () => (examFilter === 'ALL' ? null : examMap.get(examFilter) || null),
    [examFilter, examMap]
  );

  const filteredAttempts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attempts
      .filter((a) => {
        if (examFilter !== 'ALL' && a.examId !== examFilter) return false;
        if (kelasFilter !== 'ALL' && a.kelas !== kelasFilter) return false;
        if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
        if (ketuntasanFilter !== 'ALL') {
          if (a.status !== 'selesai') return false;
          const score = Number(a.nilai_skor || 0);
          const isTuntas = score >= kkm;
          if (ketuntasanFilter === 'tuntas' && !isTuntas) return false;
          if (ketuntasanFilter === 'remedial' && isTuntas) return false;
        }
        if (q) {
          const examName = examMap.get(a.examId)?.nama_ujian || a.judul_ujian || '';
          const match =
            a.nama_siswa.toLowerCase().includes(q) ||
            (a.nis || '').toLowerCase().includes(q) ||
            a.kelas.toLowerCase().includes(q) ||
            examName.toLowerCase().includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (b.nilai_skor !== a.nilai_skor) return b.nilai_skor - a.nilai_skor;
        return a.nama_siswa.localeCompare(b.nama_siswa, 'id');
      });
  }, [attempts, examFilter, kelasFilter, statusFilter, ketuntasanFilter, kkm, searchQuery, examMap]);

  const stats = useMemo(() => {
    const finished = filteredAttempts.filter((a) => a.status === 'selesai');
    const scores = finished.map((a) => Number(a.nilai_skor || 0));
    const avg = scores.length > 0 ? Math.round(scores.reduce((acc, s) => acc + s, 0) / scores.length) : 0;
    const max = scores.length > 0 ? Math.max(...scores) : 0;
    const min = scores.length > 0 ? Math.min(...scores) : 0;
    const tuntasCount = scores.filter((s) => s >= kkm).length;
    const remedialCount = Math.max(0, finished.length - tuntasCount);
    const tuntasPct = finished.length > 0 ? Math.round((tuntasCount / finished.length) * 100) : 0;
    return {
      total: filteredAttempts.length,
      finished: finished.length,
      avg,
      max,
      min,
      tuntasCount,
      remedialCount,
      tuntasPct,
    };
  }, [filteredAttempts, kkm]);

  const distributionData = useMemo(() => {
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    filteredAttempts
      .filter((a) => a.status === 'selesai')
      .forEach((a) => {
        const code = getPredikatCode(Number(a.nilai_skor || 0));
        counts[code]++;
      });
    return [
      { label: 'A (90–100)', jumlah: counts.A, color: '#15803D' },
      { label: 'B (80–89)', jumlah: counts.B, color: '#22C55E' },
      { label: 'C (75–79)', jumlah: counts.C, color: '#84CC16' },
      { label: 'D (<75)', jumlah: counts.D, color: '#EA580C' },
    ];
  }, [filteredAttempts]);

  const exportRows = useMemo<CbtRekapExportRow[]>(() => {
    return filteredAttempts.map((a) => {
      const score = Number(a.nilai_skor || 0);
      const isFinished = a.status === 'selesai';
      const examTitle = examMap.get(a.examId)?.nama_ujian || a.judul_ujian || 'Ujian CBT PAI';
      return {
        nama_siswa: a.nama_siswa,
        kelas: a.kelas,
        nama_ujian: examTitle,
        benar_total: `${a.benar_count} / ${a.total_pg}`,
        nilai_skor: isFinished ? score : '-',
        predikat: isFinished ? getPredikatLabel(score) : '-',
        ketuntasan: isFinished ? (score >= kkm ? 'Tuntas' : 'Remedial') : 'Belum Selesai',
        pelanggaran_count: a.pelanggaran_count,
        status_label: getStatusLabel(a.status),
        selesai_label: a.selesai_at ? new Date(a.selesai_at).toLocaleString('id-ID') : '-',
      };
    });
  }, [filteredAttempts, examMap, kkm]);

  const showExamColumn = examFilter === 'ALL';
  const rekapTitle = selectedExam
    ? `Rekap Nilai Ujian Siswa - ${selectedExam.nama_ujian}`
    : 'Rekap Nilai Ujian Siswa (Semua Ujian CBT)';
  const rekapFilename = selectedExam
    ? `Rekap_Nilai_Siswa_${selectedExam.nama_ujian.replace(/[^a-zA-Z0-9]+/g, '_')}${
        kelasFilter !== 'ALL' ? `_${kelasFilter.replace(/[^a-zA-Z0-9]+/g, '_')}` : ''
      }`
    : `Rekap_Nilai_Ujian_Siswa_CBT${
        kelasFilter !== 'ALL' ? `_${kelasFilter.replace(/[^a-zA-Z0-9]+/g, '_')}` : ''
      }`;

  const exportOptions = useMemo<CbtRekapExportOptions>(() => {
    const scheduleLabel = selectedExam
      ? `${new Date(selectedExam.jam_mulai).toLocaleString('id-ID')} s.d. ${new Date(
          selectedExam.jam_tutup
        ).toLocaleString('id-ID')}`
      : `${exams.length} Ujian CBT Aktif/Tersimpan`;
    return {
      filename: rekapFilename,
      examTitle: selectedExam ? selectedExam.nama_ujian : 'Semua Ujian Online (CBT) PAI',
      scheduleLabel,
      kelasLabel: kelasFilter === 'ALL' ? 'Semua Kelas' : kelasFilter,
      totalPeserta: stats.total,
      selesaiCount: stats.finished,
      rataRata: stats.avg,
      nilaiTertinggi: stats.max,
      nilaiTerendah: stats.min,
      kkm,
      tuntasCount: stats.tuntasCount,
      showExamColumn,
      rows: exportRows,
      meta: docMeta,
    };
  }, [
    selectedExam,
    exams.length,
    rekapFilename,
    kelasFilter,
    stats,
    kkm,
    showExamColumn,
    exportRows,
    docMeta,
  ]);

  const rekapHtmlBody = useMemo(() => buildCbtRekapHtml(exportOptions), [exportOptions]);

  function startEditScore(attempt: CbtAttempt) {
    setEditingAttemptId(attempt.id);
    setEditScoreValue(String(attempt.nilai_skor ?? 0));
    setError('');
    setNotice('');
  }

  async function saveEditedScore(attempt: CbtAttempt) {
    const parsed = Math.max(0, Math.min(100, Math.round(Number(editScoreValue))));
    if (!Number.isFinite(parsed)) {
      setError('Nilai harus berupa angka antara 0 sampai 100.');
      return;
    }
    setSavingScore(true);
    setError('');
    setNotice('');
    try {
      const selesaiAt = attempt.selesai_at || new Date().toISOString();
      await updateAttemptByTeacher(attempt.id, {
        nilai_skor: parsed,
        status: 'selesai',
        selesai_at: selesaiAt,
      });
      setAttempts((prev) =>
        prev.map((a) =>
          a.id === attempt.id
            ? { ...a, nilai_skor: parsed, status: 'selesai', selesai_at: selesaiAt }
            : a
        )
      );
      setEditingAttemptId(null);
      setNotice(`Nilai ${attempt.nama_siswa} berhasil diperbarui menjadi ${parsed}.`);
    } catch (err: any) {
      setError(extractDisplayError(err, 'Gagal memperbarui nilai siswa.'));
    } finally {
      setSavingScore(false);
    }
  }

  async function handleExportPdf() {
    if (exportRows.length === 0) return;
    setExportingPdf(true);
    setError('');
    try {
      await exportCbtRekapToPdf(exportOptions);
      setNotice('File PDF Rekap Nilai Ujian Siswa berhasil diunduh.');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengekspor rekap nilai ke PDF.');
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleExportExcel() {
    if (exportRows.length === 0) return;
    setExportingExcel(true);
    setError('');
    try {
      await exportCbtRekapToExcel(exportOptions);
      setNotice('File Excel (.xlsx) Rekap Nilai Ujian Siswa berhasil diunduh.');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengekspor rekap nilai ke Excel.');
    } finally {
      setExportingExcel(false);
    }
  }

  async function handleSyncToNilai() {
    if (stats.finished === 0) return;
    setSyncingNilai(true);
    setError('');
    setNotice('');
    try {
      const count = await syncAttemptsListToNilai(
        filteredAttempts,
        examMap,
        user,
        docMeta.tahunPelajaran,
        docMeta.semester
      );
      if (count === 0) {
        setNotice('Belum ada nilai siswa berstatus Selesai pada filter aktif untuk disimpan.');
      } else {
        setNotice(`${count} nilai ujian siswa berhasil disimpan ke modul Pengolahan Nilai.`);
        onSynced?.();
      }
    } catch (err: any) {
      setError(extractDisplayError(err, 'Gagal menyalin rekap nilai ke Pengolahan Nilai.'));
    } finally {
      setSyncingNilai(false);
    }
  }

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4">
        {/* Header & Primary Action Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D] mb-1">
              <ClipboardList className="h-4 w-4" />
              <span>Rekapitulasi Hasil Asesmen CBT · Guru PAI</span>
            </div>
            <h2 className={compact ? 'text-base font-bold text-[#0F2417]' : 'text-lg font-bold text-[#0F2417]'}>
              Rekap Nilai Ujian Siswa
            </h2>
            <p className="mt-0.5 text-xs text-[#4A6B56]">
              Pantau rekapitulasi skor CBT lintas ujian &amp; kelas, cek ketuntasan KKM, edit nilai uraian/akhir secara langsung, dan ekspor laporan resmi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={loadData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
            <button
              type="button"
              disabled={exportRows.length === 0 || exportingPdf}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              {exportingPdf ? 'Membuat PDF...' : 'Unduh PDF'}
            </button>
            <button
              type="button"
              disabled={exportRows.length === 0 || exportingExcel}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#DCFCE7] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
              {exportingExcel ? 'Membuat Excel...' : 'Unduh Excel (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={exportRows.length === 0}
              onClick={() =>
                exportRowsToCsv(
                  rekapFilename,
                  showExamColumn ? CSV_FIELDS_MULTI : CSV_FIELDS_SINGLE,
                  exportRows
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#1E462B] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-[#15803D]" />
              CSV
            </button>
            <button
              type="button"
              disabled={exportRows.length === 0}
              onClick={() => downloadWordFile(rekapFilename, rekapTitle, rekapHtmlBody, docMeta)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#1E462B] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5 text-[#15803D]" />
              Word
            </button>
            <button
              type="button"
              disabled={exportRows.length === 0}
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#1E462B] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5 text-[#14532D]" />
              Cetak
            </button>
            <button
              type="button"
              disabled={stats.finished === 0 || syncingNilai}
              onClick={handleSyncToNilai}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5" />
              {syncingNilai ? 'Menyimpan...' : 'Simpan ke Pengolahan Nilai'}
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="h-3.5 w-3.5 text-[#5D8269] absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa, kelas, atau ujian..."
              className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] pl-8 pr-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter ujian CBT"
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
          >
            <option value="ALL">Semua Ujian CBT ({exams.length})</option>
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.nama_ujian}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter kelas siswa"
            value={kelasFilter}
            onChange={(e) => setKelasFilter(e.target.value)}
            className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
          >
            <option value="ALL">Semua Kelas</option>
            {kelasOptions.map((k) => (
              <option key={k} value={k}>
                Kelas {k}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter status pengerjaan"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
          >
            <option value="ALL">Semua Status</option>
            <option value="selesai">Selesai</option>
            <option value="sedang_mengerjakan">Sedang Mengerjakan</option>
            <option value="terkunci">Terkunci</option>
          </select>

          <div className="flex items-center gap-2">
            <select
              aria-label="Filter ketuntasan KKM"
              value={ketuntasanFilter}
              onChange={(e) => setKetuntasanFilter(e.target.value)}
              className="flex-1 min-w-0 rounded-lg border border-[#CBE3D0] bg-white px-2 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            >
              <option value="ALL">Semua Ketuntasan</option>
              <option value="tuntas">Tuntas (&ge; KKM)</option>
              <option value="remedial">Remedial (&lt; KKM)</option>
            </select>
            <div className="flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2 py-1.5 shrink-0">
              <span className="text-[11px] font-semibold text-[#1E462B]">KKM</span>
              <input
                type="number"
                min={0}
                max={100}
                aria-label="Batas KKM"
                value={kkm}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setKkm(Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 75);
                }}
                className="w-11 bg-white rounded border border-[#CBE3D0] px-1 py-0.5 text-center text-xs font-mono-num font-bold text-[#14532D] focus:border-[#15803D] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-4 py-3 text-xs font-medium text-[#14532D]">
            {notice}
          </div>
        )}

        {/* KPI Cards & Predicate Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Total Peserta</span>
                <Users className="h-3.5 w-3.5 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#0F2417]">{stats.total}</p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">{stats.finished} selesai ujian</p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Rata-Rata Nilai</span>
                <TrendingUp className="h-3.5 w-3.5 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#14532D]">{stats.avg}</p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">Predikat: {stats.finished > 0 ? getPredikatCode(stats.avg) : '-'}</p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Tertinggi / Terendah</span>
                <Award className="h-3.5 w-3.5 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#0F2417]">
                {stats.max}
                <span className="text-sm font-normal text-[#5D8269]"> / {stats.min}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">Rentang nilai selesai</p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#EAF5EC] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#14532D]">
                <span>Ketuntasan KKM {kkm}</span>
                <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#14532D]">{stats.tuntasPct}%</p>
              <p className="mt-0.5 text-[11px] text-[#1E462B]">
                {stats.tuntasCount} Tuntas · {stats.remedialCount} Remedial
              </p>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <p className="text-xs font-bold text-[#14532D]">Sebaran Predikat Nilai Siswa</p>
              <span className="text-[11px] text-[#4A6B56]">{stats.finished} peserta selesai</span>
            </div>
            {stats.finished === 0 ? (
              <div className="h-[100px] flex items-center justify-center text-xs text-[#5D8269]">
                Grafik sebaran muncul setelah ada siswa yang menyelesaikan ujian CBT.
              </div>
            ) : (
              <div className="h-[115px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={distributionData} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DDEEE0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#1E462B' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#4A6B56' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(value: any) => [`${value} siswa`, 'Jumlah']}
                      contentStyle={{
                        fontSize: '11px',
                        borderRadius: '8px',
                        border: '1px solid #CBE3D0',
                      }}
                    />
                    <Bar dataKey="jumlah" radius={[4, 4, 0, 0]}>
                      {distributionData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        {/* Scores Table */}
        {loading ? (
          <div className="space-y-2.5 py-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 animate-pulse rounded-lg bg-[#EAF5EC]" />
            ))}
          </div>
        ) : filteredAttempts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F7FCF8] p-10 text-center text-xs text-[#4A6B56]">
            {attempts.length === 0
              ? 'Belum ada data peserta Ujian Online (CBT). Nilai siswa akan tampil otomatis setelah siswa mengikuti ujian CBT.'
              : 'Tidak ada data nilai ujian siswa yang cocok dengan filter pencarian Anda.'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#CBE3D0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#14532D] text-white">
                <tr>
                  <th className="px-3 py-2.5 font-semibold w-10 text-center">No</th>
                  <th className="px-3.5 py-2.5 font-semibold">Nama Siswa</th>
                  <th className="px-3 py-2.5 font-semibold">Kelas</th>
                  {showExamColumn && <th className="px-3.5 py-2.5 font-semibold">Ujian CBT</th>}
                  <th className="px-3 py-2.5 font-semibold text-center">Benar / PG</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Nilai</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Predikat</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Ketuntasan</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Pelanggaran</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Waktu Selesai</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2F0E5] bg-white">
                {filteredAttempts.map((a, idx) => {
                  const isFinished = a.status === 'selesai';
                  const score = Number(a.nilai_skor || 0);
                  const isTuntas = isFinished && score >= kkm;
                  const examTitle = examMap.get(a.examId)?.nama_ujian || a.judul_ujian || 'Ujian CBT PAI';
                  const isEditing = editingAttemptId === a.id;

                  return (
                    <tr key={a.id} className="hover:bg-[#F7FCF8]">
                      <td className="px-3 py-2.5 text-center font-mono-num text-[#5D8269]">{idx + 1}</td>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-[#0F2417]">{a.nama_siswa}</p>
                        {a.nis && <p className="text-[11px] font-mono-num text-[#5D8269]">NIS: {a.nis}</p>}
                      </td>
                      <td className="px-3 py-2.5 text-[#1E462B] whitespace-nowrap">{a.kelas}</td>
                      {showExamColumn && (
                        <td className="px-3.5 py-2.5 text-[#365441] max-w-[220px] truncate" title={examTitle}>
                          {examTitle}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-center font-mono-num text-[#1E462B]">
                        {a.benar_count} / {a.total_pg}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {isEditing ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            aria-label={`Edit nilai ${a.nama_siswa}`}
                            value={editScoreValue}
                            onChange={(e) => setEditScoreValue(e.target.value)}
                            className="w-16 rounded border border-[#15803D] bg-white px-2 py-1 text-center text-xs font-mono-num font-bold text-[#14532D] focus:outline-none"
                          />
                        ) : (
                          <span className="font-mono-num font-bold text-[#14532D]">
                            {isFinished ? score : '-'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center text-[#1E462B] whitespace-nowrap">
                        {isFinished ? getPredikatLabel(score) : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {!isFinished ? (
                          <span className="text-[#5D8269]">-</span>
                        ) : isTuntas ? (
                          <span className="inline-flex items-center rounded border border-[#CBE3D0] bg-[#EAF5EC] px-2 py-0.5 text-[11px] font-semibold text-[#14532D]">
                            Tuntas
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            Remedial
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono-num text-[#4A6B56]">
                        {a.pelanggaran_count}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {a.status === 'selesai' ? (
                          <span className="text-[#15803D] font-medium">Selesai</span>
                        ) : a.status === 'terkunci' ? (
                          <span className="text-red-700 font-medium">Terkunci</span>
                        ) : (
                          <span className="text-amber-700 font-medium">Mengerjakan</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[#4A6B56] whitespace-nowrap">
                        {a.selesai_at ? new Date(a.selesai_at).toLocaleString('id-ID') : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={savingScore}
                              onClick={() => saveEditedScore(a)}
                              title="Simpan Nilai"
                              className="inline-flex items-center gap-1 rounded bg-[#15803D] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
                            >
                              <Check className="h-3 w-3" />
                              Simpan
                            </button>
                            <button
                              type="button"
                              disabled={savingScore}
                              onClick={() => setEditingAttemptId(null)}
                              title="Batal"
                              className="rounded border border-[#CBE3D0] bg-white p-1 text-[#4A6B56] hover:bg-[#EAF5EC]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditScore(a)}
                            className="inline-flex items-center gap-1 rounded border border-[#CBE3D0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#14532D] hover:bg-[#EAF5EC]"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit Nilai
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PrintPreviewModal
        open={printOpen}
        title={rekapTitle}
        filename={rekapFilename}
        bodyHtml={rekapHtmlBody}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </section>
  );
};
