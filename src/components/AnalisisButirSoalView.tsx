import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Info,
  ListChecks,
  Plus,
  Save,
  Trash2,
  Upload,
  Users,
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
import { KELAS_OPTIONS } from '../data/moduleSchemas';
import { createSheetRecord, extractDisplayError, listSheetRows } from '../lib/firestoreRepo';
import {
  AuthUser,
  BaseRecord,
  CbtExamAnalysisSummary,
  CbtItemAnalysisRow,
} from '../types/administrasi';
import {
  exportAnalisisButirToExcel,
  exportAnalisisButirToPdf,
  OfficialDocMeta,
} from '../utils/exportUtils';
import { AnalisisButirSoalCbtPanel } from './AnalisisButirSoalCbtPanel';

interface AnalisisButirSoalViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onDocMetaChanged?: () => void;
}

type AnalysisSourceTab = 'cbt' | 'manual';

interface ManualStudentRow {
  id: string;
  nama: string;
  answersRaw: string; // e.g. "A B C D A" or "1 0 1 1 0" or "ABCDA"
}

function parseAnswerTokens(raw: string, count: number): string[] {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned) return Array(count).fill('');
  // If separated by comma, space, semicolon, tab, or newline
  if (/[\s,;|\t]/.test(cleaned)) {
    const tokens = cleaned
      .split(/[\s,;|\t]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    return Array.from({ length: count }, (_, i) => tokens[i] || '');
  }
  // Compact string e.g. "ABCDE" or "10110"
  const chars = cleaned.split('');
  return Array.from({ length: count }, (_, i) => chars[i] || '');
}

function isTokenCorrect(token: string, keyToken: string): boolean {
  const t = token.trim().toUpperCase();
  if (!t || t === '-' || t === '0' || t === 'SALAH' || t === 'S') return false;
  if (keyToken === '' || keyToken === '1') {
    return t === '1' || t === 'B' || t === 'BENAR' || t === 'V' || t === 'Y';
  }
  return t === keyToken.trim().toUpperCase();
}

export const AnalisisButirSoalView: React.FC<AnalisisButirSoalViewProps> = ({
  user,
  docMeta,
  onDocMetaChanged,
}) => {
  const [sourceTab, setSourceTab] = useState<AnalysisSourceTab>('cbt');

  // --- Manual / Offline Exam Analysis State ---
  const [examTitle, setExamTitle] = useState('Asesmen Sumatif PAI (Tertulis)');
  const [selectedKelas, setSelectedKelas] = useState<string>(KELAS_OPTIONS[0]);
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [answerKeyRaw, setAnswerKeyRaw] = useState<string>('A B C D A B C D A B');
  const [studentRows, setStudentRows] = useState<ManualStudentRow[]>([]);
  const [allStudents, setAllStudents] = useState<BaseRecord[]>([]);
  const [importingStudents, setImportingStudents] = useState(false);
  const [manualNotice, setManualNotice] = useState('');
  const [manualError, setManualError] = useState('');
  const [savingAnalisis, setSavingAnalisis] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    listSheetRows('DATA_SISWA', user)
      .then((rows) => {
        if (active) setAllStudents(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.id]);

  const classOptions = useMemo(() => {
    const set = new Set<string>(KELAS_OPTIONS);
    allStudents.forEach((s) => {
      const k = String(s.kelas || '').trim();
      if (k) set.add(k);
    });
    return Array.from(set);
  }, [allStudents]);

  const parsedKeys = useMemo(
    () => parseAnswerTokens(answerKeyRaw, questionCount),
    [answerKeyRaw, questionCount]
  );

  const scoredStudents = useMemo(() => {
    return studentRows
      .filter((r) => r.nama.trim().length > 0)
      .map((r) => {
        const tokens = parseAnswerTokens(r.answersRaw, questionCount);
        let benar = 0;
        for (let i = 0; i < questionCount; i++) {
          if (isTokenCorrect(tokens[i] || '', parsedKeys[i] || '')) {
            benar += 1;
          }
        }
        const skor = questionCount > 0 ? Math.round((benar / questionCount) * 100) : 0;
        return {
          ...r,
          tokens,
          benar,
          skor,
        };
      });
  }, [studentRows, questionCount, parsedKeys]);

  const manualAnalysis = useMemo<CbtExamAnalysisSummary | null>(() => {
    if (questionCount <= 0) return null;
    const sorted = [...scoredStudents].sort((a, b) => {
      if (b.skor !== a.skor) return b.skor - a.skor;
      return b.benar - a.benar;
    });

    const nTotal = sorted.length;
    const groupSize =
      nTotal >= 15 ? Math.max(1, Math.round(nTotal * 0.27)) : nTotal >= 2 ? Math.floor(nTotal / 2) : 0;
    const upperGroup = groupSize > 0 ? sorted.slice(0, groupSize) : [];
    const lowerGroup = groupSize > 0 ? sorted.slice(nTotal - groupSize) : [];

    const rataRataNilai =
      nTotal > 0
        ? Number((sorted.reduce((acc, s) => acc + s.skor, 0) / nTotal).toFixed(1))
        : 0;

    const items: CbtItemAnalysisRow[] = [];
    for (let i = 0; i < questionCount; i++) {
      const kunci = parsedKeys[i] || '-';
      const optionCounts: Record<'A' | 'B' | 'C' | 'D' | 'E' | 'kosong', number> = {
        A: 0,
        B: 0,
        C: 0,
        D: 0,
        E: 0,
        kosong: 0,
      };

      let totalCorrect = 0;
      for (const st of sorted) {
        const chosen = (st.tokens[i] || '').trim().toUpperCase();
        if (chosen === 'A' || chosen === 'B' || chosen === 'C' || chosen === 'D' || chosen === 'E') {
          optionCounts[chosen]++;
        } else if (!chosen) {
          optionCounts.kosong++;
        }
        if (isTokenCorrect(chosen, parsedKeys[i] || '')) totalCorrect++;
      }

      let upperCorrect = 0;
      for (const st of upperGroup) {
        if (isTokenCorrect(st.tokens[i] || '', parsedKeys[i] || '')) upperCorrect++;
      }
      let lowerCorrect = 0;
      for (const st of lowerGroup) {
        if (isTokenCorrect(st.tokens[i] || '', parsedKeys[i] || '')) lowerCorrect++;
      }

      const p = nTotal > 0 ? Number((totalCorrect / nTotal).toFixed(2)) : 0;
      const d =
        groupSize > 0 ? Number((upperCorrect / groupSize - lowerCorrect / groupSize).toFixed(2)) : 0;

      const kategoriKesulitan: CbtItemAnalysisRow['kategoriKesulitan'] =
        nTotal === 0 ? 'Belum Ada Data' : p > 0.7 ? 'Mudah' : p >= 0.3 ? 'Sedang' : 'Sukar';

      const kategoriDayaPembeda: CbtItemAnalysisRow['kategoriDayaPembeda'] =
        groupSize === 0
          ? 'Min. 2 Peserta'
          : d >= 0.4
          ? 'Sangat Baik'
          : d >= 0.2
          ? 'Baik'
          : d >= 0
          ? 'Jelek'
          : 'Sangat Jelek';

      let rekomendasi = 'Menunggu Data Peserta';
      if (nTotal === 0) {
        rekomendasi = 'Menunggu Data Peserta';
      } else if (groupSize === 0) {
        rekomendasi = 'Butuh Min. 2 Peserta Selesai';
      } else if (d < 0) {
        rekomendasi = 'Ganti / Periksa Kunci Jawaban';
      } else if (d < 0.2 || p === 0 || p === 1) {
        rekomendasi = 'Revisi Butir / Opsi Pengecoh';
      } else {
        rekomendasi = 'Soal Baik (Pertahankan)';
      }

      items.push({
        questionId: `manual_q_${i + 1}`,
        nomorSoal: i + 1,
        bentukSoal: 'Pilihan Ganda',
        pertanyaan: `Butir Soal Nomor ${i + 1}`,
        kunciJawaban: kunci,
        totalPeserta: nTotal,
        jumlahBenar: totalCorrect,
        jumlahSalah: Math.max(0, nTotal - totalCorrect),
        tingkatKesulitan: p,
        kategoriKesulitan,
        dayaPembeda: d,
        kategoriDayaPembeda,
        rekomendasi,
        optionCounts,
      });
    }

    const rataRataKesulitan =
      items.length > 0
        ? Number((items.reduce((acc, it) => acc + it.tingkatKesulitan, 0) / items.length).toFixed(2))
        : 0;
    const rataRataDayaPembeda =
      items.length > 0
        ? Number((items.reduce((acc, it) => acc + it.dayaPembeda, 0) / items.length).toFixed(2))
        : 0;
    const jumlahBaik = items.filter((it) => it.rekomendasi === 'Soal Baik (Pertahankan)').length;

    return {
      examId: 'manual_exam',
      namaUjian: `${examTitle.trim() || 'Ujian Tertulis'} (${selectedKelas})`,
      totalPesertaSelesai: nTotal,
      groupSize,
      rataRataNilai,
      rataRataKesulitan,
      rataRataDayaPembeda,
      jumlahBaik,
      jumlahPerluRevisi: items.length - jumlahBaik,
      items,
    };
  }, [scoredStudents, questionCount, parsedKeys, examTitle, selectedKelas]);

  const manualChartData = useMemo(() => {
    if (!manualAnalysis) return [];
    return manualAnalysis.items.map((it) => ({
      soal: `No.${it.nomorSoal}`,
      kesulitan: it.tingkatKesulitan,
      dayaPembeda: it.dayaPembeda,
      kategoriP: it.kategoriKesulitan,
      kategoriD: it.kategoriDayaPembeda,
      rekomendasi: it.rekomendasi,
    }));
  }, [manualAnalysis]);

  function handleAddStudentRow() {
    setStudentRows((prev) => [
      ...prev,
      {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        nama: `Siswa ${prev.length + 1}`,
        answersRaw: '',
      },
    ]);
  }

  function handleImportClassStudents() {
    setImportingStudents(true);
    setManualError('');
    setManualNotice('');
    try {
      const matched = allStudents
        .filter((s) => String(s.kelas || '').trim().toLowerCase() === selectedKelas.toLowerCase())
        .sort((a, b) => String(a.nama_siswa || '').localeCompare(String(b.nama_siswa || ''), 'id-ID'));

      if (matched.length === 0) {
        setManualError(`Belum ada data siswa di menu Data Siswa untuk kelas ${selectedKelas}.`);
        return;
      }

      const existingNames = new Set(studentRows.map((r) => r.nama.trim().toLowerCase()));
      const additions: ManualStudentRow[] = matched
        .filter((s) => {
          const nm = String(s.nama_siswa || '').trim();
          return nm && !existingNames.has(nm.toLowerCase());
        })
        .map((s, idx) => ({
          id: `imp_${s.id || idx}_${Date.now()}`,
          nama: String(s.nama_siswa || '').trim(),
          answersRaw: '',
        }));

      if (additions.length === 0) {
        setManualNotice(`Seluruh siswa kelas ${selectedKelas} sudah ada pada daftar input.`);
      } else {
        setStudentRows((prev) => [...prev, ...additions]);
        setManualNotice(`${additions.length} siswa kelas ${selectedKelas} berhasil dimuat.`);
      }
    } finally {
      setImportingStudents(false);
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setManualError('');
    setManualNotice('');

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length === 0) {
          setManualError('File CSV kosong.');
          return;
        }
        const parsedRows: ManualStudentRow[] = [];
        let detectedMaxQ = questionCount;
        lines.forEach((line, idx) => {
          const cols = line.split(/[;,]/).map((c) => c.trim().replace(/^["']|["']$/g, ''));
          if (cols.length < 2) return;
          // Skip header row if first column is "nama" / "nama siswa"
          if (idx === 0 && /^(nama|nama_siswa|siswa|no)$/i.test(cols[0])) {
            return;
          }
          const startIdx = /^\d+$/.test(cols[0]) && cols.length > 2 ? 1 : 0;
          const nama = cols[startIdx];
          const answersList = cols.slice(startIdx + 1);
          if (!nama) return;
          if (answersList.length === 1 && answersList[0].length > 1 && !/\s/.test(answersList[0])) {
            detectedMaxQ = Math.max(detectedMaxQ, Math.min(50, answersList[0].length));
            parsedRows.push({
              id: `csv_${idx}_${Date.now()}`,
              nama,
              answersRaw: answersList[0].split('').join(' '),
            });
          } else {
            detectedMaxQ = Math.max(detectedMaxQ, Math.min(50, answersList.length));
            parsedRows.push({
              id: `csv_${idx}_${Date.now()}`,
              nama,
              answersRaw: answersList.join(' '),
            });
          }
        });

        if (parsedRows.length === 0) {
          setManualError('Tidak ditemukan baris jawaban siswa yang valid pada file CSV.');
          return;
        }
        setQuestionCount(detectedMaxQ);
        setStudentRows(parsedRows);
        setManualNotice(`${parsedRows.length} baris jawaban siswa berhasil diimpor dari CSV.`);
      } catch {
        setManualError('Gagal membaca file CSV.');
      }
    };
    reader.readAsText(file);
  }

  async function handleSaveManualToAnalisis() {
    if (!manualAnalysis || manualAnalysis.totalPesertaSelesai === 0) return;
    setSavingAnalisis(true);
    setManualError('');
    setManualNotice('');
    try {
      const kkm = 75;
      const tuntas = scoredStudents.filter((s) => s.skor >= kkm).length;
      const jumlahSiswa = scoredStudents.length;
      const belumTuntas = Math.max(0, jumlahSiswa - tuntas);
      const pct = jumlahSiswa > 0 ? Math.round((tuntas / jumlahSiswa) * 100) : 0;

      const revisiNums = manualAnalysis.items
        .filter((it) => it.rekomendasi !== 'Soal Baik (Pertahankan)')
        .map((it) => `#${it.nomorSoal}`)
        .join(', ');

      await createSheetRecord('ANALISIS', user, {
        kelas: selectedKelas,
        materi_asesmen: examTitle.trim() || 'Analisis Butir Soal Ujian',
        tujuan_pembelajaran: `Analisis butir soal (${manualAnalysis.items.length} soal, rata-rata nilai ${manualAnalysis.rataRataNilai}, P=${manualAnalysis.rataRataKesulitan.toFixed(2)}, D=${manualAnalysis.rataRataDayaPembeda.toFixed(2)}).`,
        jumlah_siswa: jumlahSiswa,
        tuntas,
        belum_tuntas: belumTuntas,
        persentase_ketercapaian: pct,
        semester: docMeta.semester,
        tahun_pelajaran: docMeta.tahunPelajaran,
        rekomendasi_tindak_lanjut:
          revisiNums.length > 0
            ? `${manualAnalysis.jumlahBaik} butir soal kategori baik dipertahankan. Perlu revisi/telaah pada soal nomor ${revisiNums}. ${belumTuntas > 0 ? `${belumTuntas} siswa dijadwalkan program remedial.` : ''}`
            : `Seluruh ${manualAnalysis.jumlahBaik} butir soal berkualitas baik. ${belumTuntas > 0 ? `${belumTuntas} siswa mengikuti remedial.` : 'Seluruh peserta telah mencapai ketuntasan.'}`,
      });

      setManualNotice('Ringkasan Analisis Butir Soal berhasil disimpan ke modul Analisis Asesmen.');
      onDocMetaChanged?.();
    } catch (err: any) {
      setManualError(extractDisplayError(err, 'Gagal menyimpan ringkasan ke Analisis Asesmen.'));
    } finally {
      setSavingAnalisis(false);
    }
  }

  async function handleExportManualPdf() {
    if (!manualAnalysis) return;
    setExportingPdf(true);
    try {
      await exportAnalisisButirToPdf(manualAnalysis, docMeta);
      setManualNotice('Laporan PDF Analisis Butir Soal berhasil diunduh.');
    } catch (err: any) {
      setManualError(err?.message || 'Gagal mengekspor PDF Analisis Butir Soal.');
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleExportManualExcel() {
    if (!manualAnalysis) return;
    setExportingExcel(true);
    try {
      await exportAnalisisButirToExcel(manualAnalysis, docMeta);
      setManualNotice('File Excel Analisis Butir Soal berhasil diunduh.');
    } catch (err: any) {
      setManualError(err?.message || 'Gagal mengekspor Excel Analisis Butir Soal.');
    } finally {
      setExportingExcel(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Header & Source Switcher */}
      <section className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]">
              <ListChecks className="h-4 w-4" />
              <span>Asesmen &amp; Penilaian · Evaluasi Kualitas Instrumen</span>
            </div>
            <h2 className="text-base md:text-lg font-bold text-[#14532D]">
              Analisis Butir Soal (Tingkat Kesukaran &amp; Daya Pembeda)
            </h2>
            <p className="text-xs text-[#4A6B56]">
              Hitung indeks tingkat kesukaran (P), daya pembeda (D) kelompok atas vs bawah, sebaran opsi pengecoh, dan rekomendasi perbaikan soal dari hasil ujian yang telah dilaksanakan.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Sumber data analisis butir soal"
            className="inline-flex items-center gap-1 rounded-lg bg-[#EAF5EC] p-1 self-start lg:self-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'cbt'}
              onClick={() => setSourceTab('cbt')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                sourceTab === 'cbt'
                  ? 'bg-white text-[#14532D] shadow-xs'
                  : 'text-[#4A6B56] hover:text-[#14532D]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Hasil Ujian CBT
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'manual'}
              onClick={() => setSourceTab('manual')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                sourceTab === 'manual'
                  ? 'bg-white text-[#14532D] shadow-xs'
                  : 'text-[#4A6B56] hover:text-[#14532D]'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Ujian Tertulis / Input Manual
            </button>
          </div>
        </div>
      </section>

      {sourceTab === 'cbt' ? (
        <AnalisisButirSoalCbtPanel
          user={user}
          docMeta={docMeta}
          onAnalysisSaved={onDocMetaChanged}
        />
      ) : (
        <div className="space-y-5">
          {/* Manual Exam Configuration & Student Response Entry */}
          <section className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2F0E5] pb-3.5">
              <div>
                <h3 className="text-sm font-bold text-[#14532D]">
                  Input Jawaban Hasil Ujian Tertulis / Offline
                </h3>
                <p className="text-xs text-[#4A6B56] mt-0.5">
                  Masukkan kunci jawaban dan jawaban tiap siswa (huruf A–E atau skor 1 = Benar, 0 = Salah dipisahkan spasi/koma).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleCsvFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5 text-[#16A34A]" />
                  Impor CSV Jawaban
                </button>
                <button
                  type="button"
                  disabled={importingStudents}
                  onClick={handleImportClassStudents}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                >
                  <Users className="h-3.5 w-3.5 text-[#16A34A]" />
                  Impor Siswa Kelas
                </button>
                <button
                  type="button"
                  onClick={handleAddStudentRow}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Siswa
                </button>
              </div>
            </div>

            {manualError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
                {manualError}
              </div>
            )}
            {manualNotice && (
              <div className="rounded-lg border border-[#86EFAC] bg-[#F3FAF4] px-4 py-2.5 text-xs font-medium text-[#14532D]">
                {manualNotice}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Nama Ujian / Asesmen</label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="Contoh: ASTS Ganjil PAI"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Kelas</label>
                <select
                  value={selectedKelas}
                  onChange={(e) => setSelectedKelas(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417]"
                >
                  {classOptions.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Jumlah Butir Soal (1–50)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417]"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">
                  Kunci Jawaban ({questionCount} soal — contoh: A B C D A ... atau 1 1 1 ... untuk skor langsung 1/0)
                </label>
                <input
                  type="text"
                  value={answerKeyRaw}
                  onChange={(e) => setAnswerKeyRaw(e.target.value)}
                  placeholder="A B C D A B C D A B"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono text-[#0F2417]"
                />
              </div>
            </div>

            {/* Student Answer Input Table */}
            <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#EAF5EC] text-[#14532D]">
                  <tr>
                    <th className="px-3 py-2 font-semibold w-10 text-center">No</th>
                    <th className="px-3 py-2 font-semibold min-w-[180px]">Nama Peserta Didik</th>
                    <th className="px-3 py-2 font-semibold min-w-[300px]">
                      Jawaban Siswa ({questionCount} butir, mis. A B C D... atau 1 0 1 1...)
                    </th>
                    <th className="px-3 py-2 font-semibold text-center w-24">Benar</th>
                    <th className="px-3 py-2 font-semibold text-center w-20">Nilai</th>
                    <th className="px-3 py-2 font-semibold text-right w-14">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCEEE0] bg-white">
                  {studentRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-xs text-[#4A6B56]">
                        Belum ada baris peserta. Klik <strong>Impor Siswa Kelas</strong>, <strong>Impor CSV Jawaban</strong>, atau <strong>Tambah Siswa</strong> untuk mulai menghitung analisis butir soal.
                      </td>
                    </tr>
                  ) : (
                    studentRows.map((row, idx) => {
                      const tokens = parseAnswerTokens(row.answersRaw, questionCount);
                      let benar = 0;
                      for (let i = 0; i < questionCount; i++) {
                        if (isTokenCorrect(tokens[i] || '', parsedKeys[i] || '')) benar += 1;
                      }
                      const skor = questionCount > 0 ? Math.round((benar / questionCount) * 100) : 0;
                      return (
                        <tr key={row.id} className="hover:bg-[#F7FBF8]">
                          <td className="px-3 py-2 text-center font-mono-num text-[#4A6B56]">{idx + 1}</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={row.nama}
                              onChange={(e) =>
                                setStudentRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, nama: e.target.value } : r))
                                )
                              }
                              className="w-full rounded border border-[#CBE3D0] px-2.5 py-1 text-xs text-[#0F2417]"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={row.answersRaw}
                              onChange={(e) =>
                                setStudentRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, answersRaw: e.target.value } : r
                                  )
                                )
                              }
                              placeholder={`Isi ${questionCount} jawaban dipisah spasi/koma`}
                              className="w-full rounded border border-[#CBE3D0] px-2.5 py-1 text-xs font-mono uppercase text-[#0F2417]"
                            />
                          </td>
                          <td className="px-3 py-2 text-center font-mono-num text-[#14532D] font-semibold">
                            {benar} / {questionCount}
                          </td>
                          <td className="px-3 py-2 text-center font-mono-num font-bold text-[#0F2417]">
                            {skor}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setStudentRows((prev) => prev.filter((r) => r.id !== row.id))
                              }
                              aria-label={`Hapus ${row.nama}`}
                              className="rounded p-1 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Computed Results for Manual Exam */}
          {manualAnalysis && manualAnalysis.totalPesertaSelesai > 0 && (
            <section className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2F0E5] pb-3.5">
                <div>
                  <h3 className="text-sm font-bold text-[#14532D]">
                    Hasil Perhitungan Analisis Butir Soal — {manualAnalysis.namaUjian}
                  </h3>
                  <p className="text-xs text-[#4A6B56] mt-0.5">
                    Rumus: Tingkat Kesukaran P = B / N · Daya Pembeda D = P(Kelompok Atas) − P(Kelompok Bawah)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={handleExportManualPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exportingPdf ? 'Menyiapkan PDF...' : 'Download Laporan PDF'}
                  </button>
                  <button
                    type="button"
                    disabled={exportingExcel}
                    onClick={handleExportManualExcel}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#E2F2E5] disabled:opacity-50 whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
                    {exportingExcel ? 'Membuat Excel...' : 'Unduh Excel (.xlsx)'}
                  </button>
                  <button
                    type="button"
                    disabled={savingAnalisis}
                    onClick={handleSaveManualToAnalisis}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingAnalisis ? 'Menyimpan...' : 'Simpan ke Analisis Asesmen'}
                  </button>
                </div>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                  <p className="text-[11px] font-medium text-[#4A6B56]">Peserta Dianalisis</p>
                  <p className="mt-1 text-xl font-bold text-[#0F2417] font-mono-num">
                    {manualAnalysis.totalPesertaSelesai} Siswa
                  </p>
                  <p className="text-[11px] text-[#4A6B56] mt-0.5 font-mono-num">
                    Atas/Bawah: {manualAnalysis.groupSize} / {manualAnalysis.groupSize} siswa
                  </p>
                </div>
                <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                  <p className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Kesukaran (P)</p>
                  <p className="mt-1 text-xl font-bold text-[#14532D] font-mono-num">
                    {manualAnalysis.rataRataKesulitan.toFixed(2)}
                  </p>
                  <p className="text-[11px] text-[#4A6B56] mt-0.5">Ideal: 0.30 s.d. 0.70 (Sedang)</p>
                </div>
                <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                  <p className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Daya Pembeda (D)</p>
                  <p className="mt-1 text-xl font-bold text-[#15803D] font-mono-num">
                    {manualAnalysis.rataRataDayaPembeda.toFixed(2)}
                  </p>
                  <p className="text-[11px] text-[#4A6B56] mt-0.5">Baik jika D &ge; 0.20</p>
                </div>
                <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                  <p className="text-[11px] font-medium text-[#4A6B56]">Kualitas Butir Soal</p>
                  <p className="mt-1 text-xl font-bold text-[#15803D] font-mono-num">
                    {manualAnalysis.jumlahBaik} Baik
                    <span className="text-xs font-semibold text-amber-700 ml-2">
                      · {manualAnalysis.jumlahPerluRevisi} Revisi
                    </span>
                  </p>
                  <p className="text-[11px] text-[#4A6B56] mt-0.5 font-mono-num">
                    Dari {manualAnalysis.items.length} butir soal
                  </p>
                </div>
              </div>

              {manualAnalysis.totalPesertaSelesai < 2 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Minimal diperlukan <strong>2 peserta</strong> untuk membagi kelompok atas dan kelompok bawah dalam perhitungan Daya Pembeda (D).
                  </span>
                </div>
              )}

              {/* Recharts BarChart */}
              <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-4">
                <p className="text-xs font-bold text-[#0F2417] mb-2">
                  Grafik Tingkat Kesukaran (P) &amp; Daya Pembeda (D) per Butir Soal
                </p>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart data={manualChartData} margin={{ top: 8, right: 16, left: -16, bottom: 4 }}>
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
                                Tingkat Kesukaran (P): <strong>{row.kesulitan}</strong> ({row.kategoriP})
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
                      <Bar dataKey="kesulitan" name="Tingkat Kesukaran (P)" fill="#14532D" radius={[4, 4, 0, 0]} maxBarSize={26} />
                      <Bar dataKey="dayaPembeda" name="Daya Pembeda (D)" fill="#22C55E" radius={[4, 4, 0, 0]} maxBarSize={26} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Detail Table */}
              <div className="overflow-x-auto rounded-lg border border-[#CBE3D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#14532D] text-white">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold text-center">No</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Kunci</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Benar / N</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Tingkat Kesukaran (P)</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Daya Pembeda (D)</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Sebaran Opsi A–E</th>
                      <th className="px-3 py-2.5 font-semibold">Rekomendasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {manualAnalysis.items.map((item) => {
                      const isGood = item.rekomendasi === 'Soal Baik (Pertahankan)';
                      const isCritical = item.rekomendasi === 'Ganti / Periksa Kunci Jawaban';
                      return (
                        <tr key={item.questionId} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 text-center font-bold font-mono-num text-slate-700">
                            {item.nomorSoal}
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
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
