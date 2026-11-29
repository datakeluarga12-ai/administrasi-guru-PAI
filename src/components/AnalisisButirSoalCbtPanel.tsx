import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  analyzeCbtExamItems,
  listAllAttemptsForTeacher,
  listTeacherCbtExams,
} from '../lib/cbtRepo';
import { createSheetRecord, extractDisplayError } from '../lib/firestoreRepo';
import {
  AuthUser,
  CbtAttempt,
  CbtExam,
  CbtExamAnalysisSummary,
} from '../types/administrasi';
import {
  exportAnalisisButirToExcel,
  exportAnalisisButirToPdf,
  OfficialDocMeta,
} from '../utils/exportUtils';

interface AnalisisButirSoalCbtPanelProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onAnalysisSaved?: () => void;
}

export const AnalisisButirSoalCbtPanel: React.FC<AnalisisButirSoalCbtPanelProps> = ({
  user,
  docMeta,
  onAnalysisSaved,
}) => {
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [exams, setExams] = useState<CbtExam[]>([]);
  const [attempts, setAttempts] = useState<CbtAttempt[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [kelasFilter, setKelasFilter] = useState<string>('ALL');
  const [itemFilter, setItemFilter] = useState<string>('ALL');
  const [itemSearch, setItemSearch] = useState<string>('');
  const [analysis, setAnalysis] = useState<CbtExamAnalysisSummary | null>(null);
  const [savingToAnalisis, setSavingToAnalisis] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  async function loadCbtData(preferExamId?: string) {
    setLoading(true);
    setError('');
    try {
      const [loadedExams, loadedAttempts] = await Promise.all([
        listTeacherCbtExams(user),
        listAllAttemptsForTeacher(user.id),
      ]);
      setExams(loadedExams);
      setAttempts(loadedAttempts);

      // Prefer exam that already has finished attempts
      const examWithFinished = loadedExams.find((ex) =>
        loadedAttempts.some((a) => a.examId === ex.id && a.status === 'selesai')
      );
      const nextId =
        preferExamId && loadedExams.some((e) => e.id === preferExamId)
          ? preferExamId
          : examWithFinished?.id || loadedExams[0]?.id || '';
      setSelectedExamId(nextId);
    } catch (err: any) {
      setError(extractDisplayError(err, 'Gagal memuat data ujian CBT untuk analisis butir soal.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCbtData();
  }, [user.id]);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  const examKelasOptions = useMemo(() => {
    if (!selectedExamId) return [];
    const set = new Set<string>();
    for (const a of attempts) {
      if (a.examId === selectedExamId && a.status === 'selesai' && a.kelas) {
        set.add(a.kelas);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [attempts, selectedExamId]);

  useEffect(() => {
    setKelasFilter('ALL');
  }, [selectedExamId]);

  const scopedAttempts = useMemo(() => {
    if (kelasFilter === 'ALL') return attempts;
    return attempts.filter((a) => a.kelas === kelasFilter);
  }, [attempts, kelasFilter]);

  useEffect(() => {
    let active = true;
    if (!selectedExam) {
      setAnalysis(null);
      return;
    }
    setAnalyzing(true);
    analyzeCbtExamItems(selectedExam, scopedAttempts)
      .then((res) => {
        if (active) setAnalysis(res);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Gagal menghitung analisis butir soal.');
      })
      .finally(() => {
        if (active) setAnalyzing(false);
      });
    return () => {
      active = false;
    };
  }, [selectedExam, scopedAttempts]);

  const chartData = useMemo(() => {
    if (!analysis) return [];
    return analysis.items.map((it) => ({
      soal: `No.${it.nomorSoal}`,
      kesulitan: it.tingkatKesulitan,
      dayaPembeda: it.dayaPembeda,
      kategoriP: it.kategoriKesulitan,
      kategoriD: it.kategoriDayaPembeda,
      rekomendasi: it.rekomendasi,
    }));
  }, [analysis]);

  const filteredItems = useMemo(() => {
    if (!analysis) return [];
    const q = itemSearch.trim().toLowerCase();
    return analysis.items.filter((it) => {
      if (itemFilter === 'baik' && it.rekomendasi !== 'Soal Baik (Pertahankan)') return false;
      if (itemFilter === 'revisi' && it.rekomendasi === 'Soal Baik (Pertahankan)') return false;
      if (itemFilter === 'mudah' && it.kategoriKesulitan !== 'Mudah') return false;
      if (itemFilter === 'sedang' && it.kategoriKesulitan !== 'Sedang') return false;
      if (itemFilter === 'sukar' && it.kategoriKesulitan !== 'Sukar') return false;
      if (q) {
        const match =
          String(it.nomorSoal).includes(q) ||
          it.pertanyaan.toLowerCase().includes(q) ||
          it.rekomendasi.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [analysis, itemFilter, itemSearch]);

  async function handleSaveSummaryToAnalisis() {
    if (!analysis || !selectedExam) return;
    setSavingToAnalisis(true);
    setError('');
    setNotice('');
    try {
      const finishedAttempts = scopedAttempts.filter(
        (a) => a.examId === selectedExam.id && a.status === 'selesai'
      );
      const kkm = 75;
      const tuntas = finishedAttempts.filter((a) => Number(a.nilai_skor || 0) >= kkm).length;
      const jumlahSiswa = finishedAttempts.length;
      const belumTuntas = Math.max(0, jumlahSiswa - tuntas);
      const pct = jumlahSiswa > 0 ? Math.round((tuntas / jumlahSiswa) * 100) : 0;

      const revisiNums = analysis.items
        .filter((it) => it.rekomendasi !== 'Soal Baik (Pertahankan)')
        .map((it) => `#${it.nomorSoal}`)
        .join(', ');

      const kelasSet = Array.from(new Set(finishedAttempts.map((a) => a.kelas).filter(Boolean)));
      const kelasLabel = kelasSet.length > 0 ? kelasSet.join(', ') : 'Semua Kelas CBT';

      await createSheetRecord('ANALISIS', user, {
        kelas: kelasLabel.slice(0, 60),
        materi_asesmen: `CBT: ${selectedExam.nama_ujian}`,
        tujuan_pembelajaran: `Analisis hasil ujian CBT (${analysis.items.length} butir soal, rata-rata nilai ${analysis.rataRataNilai}, P=${analysis.rataRataKesulitan.toFixed(2)}, D=${analysis.rataRataDayaPembeda.toFixed(2)}).`,
        jumlah_siswa: jumlahSiswa,
        tuntas,
        belum_tuntas: belumTuntas,
        persentase_ketercapaian: pct,
        semester: docMeta.semester,
        tahun_pelajaran: docMeta.tahunPelajaran,
        rekomendasi_tindak_lanjut:
          revisiNums.length > 0
            ? `${analysis.jumlahBaik} butir soal kategori baik dipertahankan. Perlu revisi/telaah pada soal nomor ${revisiNums}. ${belumTuntas > 0 ? `${belumTuntas} siswa dijadwalkan program remedial.` : ''}`
            : `Seluruh ${analysis.jumlahBaik} butir soal berkualitas baik. ${belumTuntas > 0 ? `${belumTuntas} siswa mengikuti remedial dan ${tuntas} siswa mengikuti pengayaan.` : 'Seluruh peserta telah mencapai ketuntasan.'}`,
      });

      setNotice('Ringkasan analisis hasil CBT & tindak lanjut berhasil disimpan ke tabel Analisis Asesmen.');
      onAnalysisSaved?.();
    } catch (err: any) {
      setError(extractDisplayError(err, 'Gagal menyimpan ringkasan ke Analisis Asesmen.'));
    } finally {
      setSavingToAnalisis(false);
    }
  }

  async function handleExportPdf() {
    if (!analysis) return;
    setExportingPdf(true);
    try {
      await exportAnalisisButirToPdf(analysis, docMeta);
      setNotice('Laporan PDF Analisis Butir Soal berhasil diunduh.');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengekspor PDF Analisis Butir Soal.');
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleExportExcel() {
    if (!analysis) return;
    setExportingExcel(true);
    try {
      await exportAnalisisButirToExcel(analysis, docMeta);
      setNotice('File Excel Analisis Butir Soal berhasil diunduh.');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengekspor Excel Analisis Butir Soal.');
    } finally {
      setExportingExcel(false);
    }
  }

  return (
    <section className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-5">
      {/* Header & Exam Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D] mb-1">
            <BarChart3 className="h-4 w-4" />
            <span>Analisis Psikometrik Otomatis · Data Nilai CBT</span>
          </div>
          <h3 className="text-base font-bold text-[#0F2417]">
            Analisis Butir Soal (Tingkat Kesulitan &amp; Daya Pembeda)
          </h3>
          <p className="mt-0.5 text-xs text-[#4A6B56]">
            Menghitung otomatis Indeks Kesulitan (P), Daya Pembeda (D) kelompok atas vs bawah, serta distribusi pengecoh A–E dari jawaban siswa pada Ujian Online (CBT).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {exams.length > 0 && (
            <>
              <select
                aria-label="Pilih Ujian CBT untuk Dianalisis"
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#0F2417] max-w-[260px] focus:border-[#15803D] focus:outline-none"
              >
                {exams.map((ex) => {
                  const doneCount = attempts.filter((a) => a.examId === ex.id && a.status === 'selesai').length;
                  return (
                    <option key={ex.id} value={ex.id}>
                      {ex.nama_ujian} ({doneCount} selesai)
                    </option>
                  );
                })}
              </select>
              {examKelasOptions.length > 1 && (
                <select
                  aria-label="Filter Kelas Peserta"
                  value={kelasFilter}
                  onChange={(e) => setKelasFilter(e.target.value)}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] focus:border-[#15803D] focus:outline-none"
                >
                  <option value="ALL">Semua Kelas ({examKelasOptions.length})</option>
                  {examKelasOptions.map((k) => (
                    <option key={k} value={k}>
                      Kelas {k}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => loadCbtData(selectedExamId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          {analysis && (
            <button
              type="button"
              disabled={analyzing || analysis.items.length === 0 || exportingPdf}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {exportingPdf ? 'Menyiapkan PDF...' : 'Download Laporan Analisis'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-[#86EFAC] bg-[#F3FAF4] px-4 py-3 text-xs font-medium text-[#14532D]">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs text-[#4A6B56]">
          Menghitung indeks kesulitan &amp; daya pembeda dari data CBT...
        </div>
      ) : exams.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F7FCF8] p-6 text-center text-xs text-[#365441]">
          Belum ada Ujian Online (CBT) yang dibuat. Buat ujian pada menu <strong>Ujian Online (CBT)</strong> terlebih dahulu agar hasil jawaban siswa dapat dianalisis per butir soal.
        </div>
      ) : !analysis ? null : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <p className="text-[11px] font-medium text-[#4A6B56]">Peserta Selesai Dianalisis</p>
              <p className="mt-1 text-xl font-bold text-[#0F2417] font-mono-num">
                {analysis.totalPesertaSelesai} Siswa
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5 font-mono-num">
                Kelompok Atas/Bawah: {analysis.groupSize} / {analysis.groupSize} siswa
              </p>
            </div>
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <p className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Kesulitan (P)</p>
              <p className="mt-1 text-xl font-bold text-[#14532D] font-mono-num">
                {analysis.rataRataKesulitan.toFixed(2)}
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5">Ideal: 0.30 s.d. 0.70 (Sedang)</p>
            </div>
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <p className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Daya Pembeda (D)</p>
              <p className="mt-1 text-xl font-bold text-[#15803D] font-mono-num">
                {analysis.rataRataDayaPembeda.toFixed(2)}
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5">Baik jika D &ge; 0.20</p>
            </div>
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <p className="text-[11px] font-medium text-[#4A6B56]">Kualitas Butir Soal</p>
              <p className="mt-1 text-xl font-bold text-[#15803D] font-mono-num">
                {analysis.jumlahBaik} Baik
                <span className="text-xs font-semibold text-amber-700 ml-2">
                  · {analysis.jumlahPerluRevisi} Revisi
                </span>
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5 font-mono-num">Dari {analysis.items.length} butir soal</p>
            </div>
          </div>

          {analysis.totalPesertaSelesai < 2 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2">
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
              <span>
                Saat ini terdapat <strong>{analysis.totalPesertaSelesai} peserta</strong> yang menyelesaikan ujian ini. Minimal diperlukan <strong>2 peserta selesai</strong> untuk menghitung Daya Pembeda (D) kelompok atas dan kelompok bawah secara akurat.
              </span>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-[#4A6B56]">
              Keterangan: <strong>P &gt; 0.70</strong> Mudah · <strong>0.30–0.70</strong> Sedang · <strong>P &lt; 0.30</strong> Sukar |{' '}
              <strong>D &ge; 0.40</strong> Sangat Baik · <strong>0.20–0.39</strong> Baik · <strong>&lt; 0.20</strong> Revisi
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={analyzing || analysis.items.length === 0 || exportingPdf}
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {exportingPdf ? 'Menyiapkan PDF...' : 'Download Laporan Analisis (PDF)'}
              </button>
              <button
                type="button"
                disabled={analyzing || analysis.items.length === 0 || exportingExcel}
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#E2F2E5] disabled:opacity-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
                {exportingExcel ? 'Membuat Excel...' : 'Unduh Excel (.xlsx)'}
              </button>
              <button
                type="button"
                disabled={analyzing || analysis.totalPesertaSelesai === 0 || savingToAnalisis}
                onClick={handleSaveSummaryToAnalisis}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" />
                {savingToAnalisis ? 'Menyimpan...' : 'Simpan Ringkasan ke Tabel Analisis'}
              </button>
            </div>
          </div>

          {/* Recharts BarChart comparing Difficulty (P) and Discrimination (D) */}
          {chartData.length > 0 && analysis.totalPesertaSelesai > 0 && (
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-4">
              <p className="text-xs font-bold text-[#0F2417] mb-2">
                Grafik Indeks Kesulitan (P) &amp; Daya Pembeda (D) per Butir Soal
              </p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart data={chartData} margin={{ top: 8, right: 16, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#DCEBE0" />
                    <XAxis dataKey="soal" tick={{ fill: '#365441', fontSize: 11 }} />
                    <YAxis domain={[-0.5, 1]} tick={{ fill: '#4A6B56', fontSize: 11 }} />
                    <ReferenceLine y={0.2} stroke="#15803D" strokeDasharray="3 3" />
                    <ReferenceLine y={0} stroke="#94a3b8" />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0].payload;
                        return (
                          <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 shadow-sm text-xs space-y-0.5">
                            <p className="font-bold text-[#0F2417]">Soal {row.soal}</p>
                            <p className="text-[#1E462B] font-mono-num">
                              Tingkat Kesulitan (P): <strong>{row.kesulitan}</strong> ({row.kategoriP})
                            </p>
                            <p className="text-[#15803D] font-mono-num">
                              Daya Pembeda (D): <strong>{row.dayaPembeda}</strong> ({row.kategoriD})
                            </p>
                            <p className="text-[11px] text-[#4A6B56]">{row.rekomendasi}</p>
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="kesulitan" name="Tingkat Kesulitan (P)" fill="#14532D" radius={[4, 4, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="dayaPembeda" name="Daya Pembeda (D)" fill="#22C55E" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Filter & Search Bar for Item Table */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#4A6B56] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Cari nomor atau isi soal..."
                  className="rounded-lg border border-[#CBE3D0] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
              <select
                aria-label="Filter kategori butir soal"
                value={itemFilter}
                onChange={(e) => setItemFilter(e.target.value)}
                className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs text-[#14532D] focus:border-[#15803D] focus:outline-none"
              >
                <option value="ALL">Semua Butir ({analysis.items.length})</option>
                <option value="baik">Soal Baik ({analysis.jumlahBaik})</option>
                <option value="revisi">Perlu Revisi ({analysis.jumlahPerluRevisi})</option>
                <option value="mudah">Mudah (P &gt; 0.70)</option>
                <option value="sedang">Sedang (0.30–0.70)</option>
                <option value="sukar">Sukar (P &lt; 0.30)</option>
              </select>
            </div>
            <span className="text-[11px] text-[#4A6B56] font-mono-num">
              Menampilkan {filteredItems.length} dari {analysis.items.length} soal
            </span>
          </div>

          {/* Detailed Item Analysis Table */}
          <div className="overflow-x-auto rounded-lg border border-[#CBE3D0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#14532D] text-white">
                <tr>
                  <th className="px-3 py-2.5 font-semibold text-center">No</th>
                  <th className="px-3 py-2.5 font-semibold min-w-[220px]">Butir Pertanyaan</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Kunci</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Benar / N</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Tingkat Kesulitan (P)</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Daya Pembeda (D)</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Sebaran Pilihan A–E</th>
                  <th className="px-3 py-2.5 font-semibold">Rekomendasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-xs text-[#4A6B56]">
                      Tidak ada butir soal yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                  const isGood = item.rekomendasi === 'Soal Baik (Pertahankan)';
                  const isCritical = item.rekomendasi === 'Ganti / Periksa Kunci Jawaban';
                  return (
                    <tr key={item.questionId} className="hover:bg-slate-50 align-top">
                      <td className="px-3 py-2.5 text-center font-bold text-slate-700 font-mono-num">
                        {item.nomorSoal}
                      </td>
                      <td className="px-3 py-2.5 text-slate-800">
                        <p className="line-clamp-2">{item.pertanyaan}</p>
                        <span className="text-[10px] text-slate-400">{item.bentukSoal}</span>
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-bold text-[#0F294A]">
                        {item.kunciJawaban}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono-num text-slate-700">
                        {item.jumlahBenar} / {item.totalPeserta}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="font-mono-num font-bold text-slate-900">
                          {item.tingkatKesulitan.toFixed(2)}
                        </span>
                        <span
                          className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.kategoriKesulitan === 'Sedang'
                              ? 'bg-emerald-50 text-emerald-800'
                              : item.kategoriKesulitan === 'Mudah'
                              ? 'bg-sky-50 text-sky-800'
                              : item.kategoriKesulitan === 'Sukar'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.kategoriKesulitan}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="font-mono-num font-bold text-slate-900">
                          {item.dayaPembeda.toFixed(2)}
                        </span>
                        <span
                          className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.kategoriDayaPembeda === 'Sangat Baik' || item.kategoriDayaPembeda === 'Baik'
                              ? 'bg-emerald-50 text-emerald-800'
                              : item.kategoriDayaPembeda === 'Jelek'
                              ? 'bg-amber-50 text-amber-800'
                              : item.kategoriDayaPembeda === 'Sangat Jelek'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.kategoriDayaPembeda}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-[11px] text-slate-600">
                        {item.bentukSoal === 'Pilihan Ganda' ? (
                          <div className="inline-flex flex-wrap justify-center gap-1">
                            {(['A', 'B', 'C', 'D', 'E'] as const).map((opt) => (
                              <span
                                key={opt}
                                className={`rounded px-1.5 py-0.5 ${
                                  item.kunciJawaban === opt
                                    ? 'bg-emerald-100 text-emerald-900 font-bold'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {opt}:{item.optionCounts[opt]}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span>Uraian</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            isGood
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : isCritical
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {isGood ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                          ) : (
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                          )}
                          {item.rekomendasi}
                        </span>
                      </td>
                    </tr>
                  );
                })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};
