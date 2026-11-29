import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Minus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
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
import { listAllAttemptsForTeacher, listTeacherCbtExams } from '../lib/cbtRepo';
import { extractDisplayError, getSchoolSettings } from '../lib/firestoreRepo';
import { AuthUser, BaseRecord, CbtAttempt, CbtExam } from '../types/administrasi';
import { OfficialDocMeta } from '../utils/exportUtils';

interface AnalisisPerbandinganNilaiPanelProps {
  rows: BaseRecord[];
  user: AuthUser;
  docMeta: OfficialDocMeta;
}

type DataSourceMode = 'nilai' | 'cbt';
type NilaiGroupingMode = 'materi' | 'semester';
type ScoreAspect = 'nilai_akhir' | 'nilai_formatif' | 'nilai_sumatif' | 'nilai_praktik' | 'nilai_proyek';
type ChartViewBy = 'kelas' | 'siswa';

interface PeriodScoreEntry {
  studentKey: string;
  studentName: string;
  kelas: string;
  score: number;
}

interface PeriodBucket {
  id: string;
  label: string;
  subLabel: string;
  sortKey: string;
  entries: PeriodScoreEntry[];
}

interface ComparisonRow {
  key: string;
  label: string;
  subLabel: string;
  avg1: number | null;
  avg2: number | null;
  count1: number;
  count2: number;
  diff: number | null;
  status: 'naik' | 'turun' | 'tetap' | 'sebagian';
}

const ASPECT_LABELS: Record<ScoreAspect, string> = {
  nilai_akhir: 'Nilai Akhir',
  nilai_formatif: 'Nilai Formatif',
  nilai_sumatif: 'Nilai Sumatif',
  nilai_praktik: 'Nilai Praktik',
  nilai_proyek: 'Nilai Proyek',
};

function roundOne(val: number): number {
  return Math.round(val * 10) / 10;
}

function getEffectiveAspectScore(row: BaseRecord, aspect: ScoreAspect): number | null {
  if (aspect !== 'nilai_akhir') {
    const raw = Number(row[aspect]);
    return Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : null;
  }
  const rawFinal = Number(row.nilai_akhir);
  if (Number.isFinite(rawFinal) && (rawFinal > 0 || row.nilai_akhir === 0 || row.nilai_akhir === '0')) {
    return Math.max(0, Math.min(100, rawFinal));
  }
  const parts = [
    Number(row.nilai_formatif),
    Number(row.nilai_sumatif),
    Number(row.nilai_praktik),
    Number(row.nilai_proyek),
  ].filter((n) => Number.isFinite(n));
  if (parts.length === 0) return null;
  return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
}

function makeStudentKey(nis: unknown, nama: unknown, kelas: unknown): string {
  const cleanNis = String(nis || '').trim();
  if (cleanNis && cleanNis !== '-') {
    return `nis:${cleanNis.toLowerCase()}`;
  }
  return `name:${String(nama || '').trim().toLowerCase()}::${String(kelas || '').trim().toLowerCase()}`;
}

export const AnalisisPerbandinganNilaiPanel: React.FC<AnalisisPerbandinganNilaiPanelProps> = ({
  rows,
  user,
  docMeta,
}) => {
  const [sourceMode, setSourceMode] = useState<DataSourceMode>('nilai');
  const [nilaiGrouping, setNilaiGrouping] = useState<NilaiGroupingMode>('materi');
  const [scoreAspect, setScoreAspect] = useState<ScoreAspect>('nilai_akhir');
  const [viewBy, setViewBy] = useState<ChartViewBy>('kelas');
  const [kelasFilter, setKelasFilter] = useState<string>('ALL');
  const [kkm, setKkm] = useState<number>(75);

  const [period1Id, setPeriod1Id] = useState<string>('');
  const [period2Id, setPeriod2Id] = useState<string>('');

  const [cbtExams, setCbtExams] = useState<CbtExam[]>([]);
  const [cbtAttempts, setCbtAttempts] = useState<CbtAttempt[]>([]);
  const [loadingCbt, setLoadingCbt] = useState<boolean>(true);
  const [cbtError, setCbtError] = useState<string>('');
  const [autoSourceApplied, setAutoSourceApplied] = useState<boolean>(false);

  async function loadCbtHistory() {
    setLoadingCbt(true);
    setCbtError('');
    try {
      const [exams, attempts] = await Promise.all([
        listTeacherCbtExams(user),
        listAllAttemptsForTeacher(user.id),
      ]);
      setCbtExams(exams);
      setCbtAttempts(attempts);
    } catch (err: any) {
      setCbtError(extractDisplayError(err, 'Gagal memuat riwayat ujian CBT untuk perbandingan.'));
    } finally {
      setLoadingCbt(false);
    }
  }

  useEffect(() => {
    let active = true;
    getSchoolSettings()
      .then((settings) => {
        if (!active) return;
        const val = Number(settings?.kkm_default);
        if (Number.isFinite(val) && val >= 50 && val <= 100) {
          setKkm(val);
        }
      })
      .catch(() => {});
    loadCbtHistory();
    return () => {
      active = false;
    };
  }, [user.id]);

  // Build periods from NILAI records
  const nilaiMateriPeriods = useMemo<PeriodBucket[]>(() => {
    const map = new Map<string, PeriodBucket>();
    for (const r of rows) {
      const score = getEffectiveAspectScore(r, scoreAspect);
      if (score === null) continue;
      const materi = String(r.materi_tp || '').trim() || 'Penilaian Umum';
      const semester = String(r.semester || docMeta.semester || 'Ganjil').trim();
      const tahun = String(r.tahun_pelajaran || docMeta.tahunPelajaran || '').trim();
      const id = `materi::${materi}::${semester}::${tahun}`;
      const existing = map.get(id);
      const entry: PeriodScoreEntry = {
        studentKey: makeStudentKey(r.nis_nisn, r.nama_siswa, r.kelas),
        studentName: String(r.nama_siswa || 'Peserta Didik').trim(),
        kelas: String(r.kelas || 'Tanpa Kelas').trim() || 'Tanpa Kelas',
        score,
      };
      if (existing) {
        existing.entries.push(entry);
        const ts = String(r.created_at || r.updated_at || '');
        if (ts && ts < existing.sortKey) existing.sortKey = ts;
      } else {
        map.set(id, {
          id,
          label: materi,
          subLabel: `${tahun ? `TP ${tahun} · ` : ''}Semester ${semester}`,
          sortKey: String(r.created_at || r.updated_at || materi),
          entries: [entry],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'id'));
  }, [rows, scoreAspect, docMeta.semester, docMeta.tahunPelajaran]);

  const nilaiSemesterPeriods = useMemo<PeriodBucket[]>(() => {
    const map = new Map<string, PeriodBucket>();
    for (const r of rows) {
      const score = getEffectiveAspectScore(r, scoreAspect);
      if (score === null) continue;
      const semester = String(r.semester || docMeta.semester || 'Ganjil').trim();
      const tahun = String(r.tahun_pelajaran || docMeta.tahunPelajaran || '2026/2027').trim();
      const id = `sem::${tahun}::${semester}`;
      const semOrder = semester.toLowerCase() === 'ganjil' ? '1' : '2';
      const existing = map.get(id);
      const entry: PeriodScoreEntry = {
        studentKey: makeStudentKey(r.nis_nisn, r.nama_siswa, r.kelas),
        studentName: String(r.nama_siswa || 'Peserta Didik').trim(),
        kelas: String(r.kelas || 'Tanpa Kelas').trim() || 'Tanpa Kelas',
        score,
      };
      if (existing) {
        existing.entries.push(entry);
      } else {
        map.set(id, {
          id,
          label: `Semester ${semester} (${tahun})`,
          subLabel: `Pengolahan Nilai · TP ${tahun}`,
          sortKey: `${tahun}-${semOrder}`,
          entries: [entry],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'id'));
  }, [rows, scoreAspect, docMeta.semester, docMeta.tahunPelajaran]);

  // Build periods from CBT exams + finished attempts
  const cbtPeriods = useMemo<PeriodBucket[]>(() => {
    const attemptsByExam = new Map<string, CbtAttempt[]>();
    for (const a of cbtAttempts) {
      if (a.status !== 'selesai') continue;
      const list = attemptsByExam.get(a.examId) || [];
      list.push(a);
      attemptsByExam.set(a.examId, list);
    }

    return cbtExams
      .map((ex) => {
        const finished = attemptsByExam.get(ex.id) || [];
        const entries: PeriodScoreEntry[] = finished.map((a) => ({
          studentKey: makeStudentKey(a.nis, a.nama_siswa, a.kelas),
          studentName: a.nama_siswa || 'Peserta Didik',
          kelas: String(a.kelas || 'Tanpa Kelas').trim() || 'Tanpa Kelas',
          score: Math.max(0, Math.min(100, Number(a.nilai_skor || 0))),
        }));
        const dateLabel = ex.jam_mulai
          ? new Date(ex.jam_mulai).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })
          : 'Jadwal CBT';
        const kelasList = Array.from(new Set(finished.map((a) => a.kelas).filter(Boolean)));
        return {
          id: `cbt::${ex.id}`,
          label: ex.nama_ujian,
          subLabel: `${kelasList.length > 0 ? kelasList.join(', ') : 'Semua Kelas'} · ${dateLabel}`,
          sortKey: ex.jam_mulai || ex.created_at || ex.nama_ujian,
          entries,
        };
      })
      .filter((p) => p.entries.length > 0)
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'id'));
  }, [cbtExams, cbtAttempts]);

  // Auto-select the richest source on first load if NILAI has <2 periods while CBT has >=2
  useEffect(() => {
    if (autoSourceApplied || loadingCbt) return;
    if (nilaiMateriPeriods.length >= 2) {
      setSourceMode('nilai');
      setNilaiGrouping('materi');
      setAutoSourceApplied(true);
      return;
    }
    if (nilaiSemesterPeriods.length >= 2) {
      setSourceMode('nilai');
      setNilaiGrouping('semester');
      setAutoSourceApplied(true);
      return;
    }
    if (cbtPeriods.length >= 2) {
      setSourceMode('cbt');
      setAutoSourceApplied(true);
      return;
    }
    setAutoSourceApplied(true);
  }, [
    autoSourceApplied,
    loadingCbt,
    nilaiMateriPeriods.length,
    nilaiSemesterPeriods.length,
    cbtPeriods.length,
  ]);

  const activePeriods = useMemo(() => {
    if (sourceMode === 'cbt') return cbtPeriods;
    return nilaiGrouping === 'semester' ? nilaiSemesterPeriods : nilaiMateriPeriods;
  }, [sourceMode, nilaiGrouping, cbtPeriods, nilaiSemesterPeriods, nilaiMateriPeriods]);

  // Ensure selected period IDs remain valid and default to first vs latest
  useEffect(() => {
    if (activePeriods.length === 0) {
      setPeriod1Id('');
      setPeriod2Id('');
      return;
    }
    if (activePeriods.length === 1) {
      setPeriod1Id(activePeriods[0].id);
      setPeriod2Id(activePeriods[0].id);
      return;
    }
    const hasP1 = activePeriods.some((p) => p.id === period1Id);
    const hasP2 = activePeriods.some((p) => p.id === period2Id);
    if (!hasP1 || !hasP2 || period1Id === period2Id) {
      setPeriod1Id(activePeriods[0].id);
      setPeriod2Id(activePeriods[activePeriods.length - 1].id);
    }
  }, [activePeriods, period1Id, period2Id]);

  const period1 = useMemo(
    () => activePeriods.find((p) => p.id === period1Id) || null,
    [activePeriods, period1Id]
  );
  const period2 = useMemo(
    () => activePeriods.find((p) => p.id === period2Id) || null,
    [activePeriods, period2Id]
  );

  const kelasOptions = useMemo(() => {
    const set = new Set<string>();
    [period1, period2].forEach((p) => {
      p?.entries.forEach((e) => {
        if (e.kelas) set.add(e.kelas);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [period1, period2]);

  useEffect(() => {
    if (kelasFilter !== 'ALL' && !kelasOptions.includes(kelasFilter)) {
      setKelasFilter('ALL');
    }
  }, [kelasFilter, kelasOptions]);

  // Compute comparison rows (by Kelas or by Siswa)
  const comparisonRows = useMemo<ComparisonRow[]>(() => {
    if (!period1 || !period2 || period1.id === period2.id) return [];

    const filterByKelas = (entries: PeriodScoreEntry[]) =>
      kelasFilter === 'ALL' ? entries : entries.filter((e) => e.kelas === kelasFilter);

    const e1 = filterByKelas(period1.entries);
    const e2 = filterByKelas(period2.entries);

    const bucket1 = new Map<string, { label: string; subLabel: string; scores: number[] }>();
    const bucket2 = new Map<string, { label: string; subLabel: string; scores: number[] }>();

    const addEntry = (
      target: Map<string, { label: string; subLabel: string; scores: number[] }>,
      entry: PeriodScoreEntry
    ) => {
      const key = viewBy === 'kelas' ? entry.kelas : entry.studentKey;
      const label = viewBy === 'kelas' ? entry.kelas : entry.studentName;
      const subLabel = viewBy === 'kelas' ? 'Rata-rata kelas' : entry.kelas;
      const cur = target.get(key);
      if (cur) {
        cur.scores.push(entry.score);
      } else {
        target.set(key, { label, subLabel, scores: [entry.score] });
      }
    };

    e1.forEach((entry) => addEntry(bucket1, entry));
    e2.forEach((entry) => addEntry(bucket2, entry));

    const allKeys = Array.from(new Set([...bucket1.keys(), ...bucket2.keys()]));

    const rowsOut: ComparisonRow[] = allKeys.map((key) => {
      const b1 = bucket1.get(key);
      const b2 = bucket2.get(key);
      const avg1 = b1 && b1.scores.length > 0
        ? roundOne(b1.scores.reduce((s, n) => s + n, 0) / b1.scores.length)
        : null;
      const avg2 = b2 && b2.scores.length > 0
        ? roundOne(b2.scores.reduce((s, n) => s + n, 0) / b2.scores.length)
        : null;
      const diff = avg1 !== null && avg2 !== null ? roundOne(avg2 - avg1) : null;
      let status: ComparisonRow['status'] = 'sebagian';
      if (diff !== null) {
        status = diff > 0.05 ? 'naik' : diff < -0.05 ? 'turun' : 'tetap';
      }
      return {
        key,
        label: b2?.label || b1?.label || key,
        subLabel: b2?.subLabel || b1?.subLabel || '',
        avg1,
        avg2,
        count1: b1?.scores.length || 0,
        count2: b2?.scores.length || 0,
        diff,
        status,
      };
    });

    return rowsOut.sort((a, b) => a.label.localeCompare(b.label, 'id'));
  }, [period1, period2, kelasFilter, viewBy]);

  const summary = useMemo(() => {
    if (!period1 || !period2 || period1.id === period2.id) {
      return {
        avg1: 0,
        avg2: 0,
        count1: 0,
        count2: 0,
        diff: 0,
        matchedCount: 0,
        improvedCount: 0,
        improvedPct: 0,
        declinedCount: 0,
      };
    }

    const filterByKelas = (entries: PeriodScoreEntry[]) =>
      kelasFilter === 'ALL' ? entries : entries.filter((e) => e.kelas === kelasFilter);

    const e1 = filterByKelas(period1.entries);
    const e2 = filterByKelas(period2.entries);

    const avg1 = e1.length > 0 ? roundOne(e1.reduce((s, x) => s + x.score, 0) / e1.length) : 0;
    const avg2 = e2.length > 0 ? roundOne(e2.reduce((s, x) => s + x.score, 0) / e2.length) : 0;
    const diff = e1.length > 0 && e2.length > 0 ? roundOne(avg2 - avg1) : 0;

    const matched = comparisonRows.filter((r) => r.diff !== null);
    const improvedCount = matched.filter((r) => (r.diff ?? 0) > 0.05).length;
    const declinedCount = matched.filter((r) => (r.diff ?? 0) < -0.05).length;
    const improvedPct = matched.length > 0 ? Math.round((improvedCount / matched.length) * 100) : 0;

    return {
      avg1,
      avg2,
      count1: e1.length,
      count2: e2.length,
      diff,
      matchedCount: matched.length,
      improvedCount,
      improvedPct,
      declinedCount,
    };
  }, [period1, period2, kelasFilter, comparisonRows]);

  const chartData = useMemo(() => {
    return comparisonRows.slice(0, 24).map((r) => ({
      name: r.label.length > 16 ? `${r.label.slice(0, 15)}…` : r.label,
      fullName: r.label,
      subLabel: r.subLabel,
      periode1: r.avg1 ?? 0,
      periode2: r.avg2 ?? 0,
      has1: r.avg1 !== null,
      has2: r.avg2 !== null,
      count1: r.count1,
      count2: r.count2,
      diff: r.diff,
    }));
  }, [comparisonRows]);

  const hasTwoDistinctPeriods = activePeriods.length >= 2 && period1 && period2 && period1.id !== period2.id;

  const shortP1 = period1
    ? period1.label.length > 26
      ? `${period1.label.slice(0, 25)}…`
      : period1.label
    : 'Periode 1';
  const shortP2 = period2
    ? period2.label.length > 26
      ? `${period2.label.slice(0, 25)}…`
      : period2.label
    : 'Periode 2';

  const alternateReadySource = useMemo<{ label: string; apply: () => void } | null>(() => {
    if (sourceMode !== 'cbt' && cbtPeriods.length >= 2) {
      return {
        label: `Buka Perbandingan Ujian CBT (${cbtPeriods.length} ujian)`,
        apply: () => setSourceMode('cbt'),
      };
    }
    if (sourceMode === 'cbt' && nilaiMateriPeriods.length >= 2) {
      return {
        label: `Buka Perbandingan Materi Nilai (${nilaiMateriPeriods.length} materi)`,
        apply: () => {
          setSourceMode('nilai');
          setNilaiGrouping('materi');
        },
      };
    }
    if (sourceMode === 'nilai' && nilaiGrouping === 'materi' && nilaiSemesterPeriods.length >= 2) {
      return {
        label: `Bandingkan Antar Semester (${nilaiSemesterPeriods.length} semester)`,
        apply: () => setNilaiGrouping('semester'),
      };
    }
    if (sourceMode === 'nilai' && nilaiGrouping === 'semester' && nilaiMateriPeriods.length >= 2) {
      return {
        label: `Bandingkan Antar Materi / Ujian (${nilaiMateriPeriods.length} materi)`,
        apply: () => setNilaiGrouping('materi'),
      };
    }
    return null;
  }, [sourceMode, nilaiGrouping, cbtPeriods.length, nilaiMateriPeriods.length, nilaiSemesterPeriods.length]);

  return (
    <section
      aria-label="Analisis Perbandingan Nilai Antar Dua Periode Ujian"
      className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-5"
    >
      {/* Header & Source Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[#15803D]" />
            <h3 className="text-base font-bold text-[#0F2417]">
              Analisis Perbandingan Nilai Dua Periode Ujian
            </h3>
          </div>
          <p className="text-xs text-[#4A6B56]">
            Bandingkan rata-rata nilai peserta didik antar dua periode ujian atau semester ({docMeta.tahunPelajaran}) untuk memantau perkembangan hasil belajar PAI.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] p-1">
            <button
              type="button"
              onClick={() => setSourceMode('nilai')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                sourceMode === 'nilai'
                  ? 'bg-white text-[#14532D] shadow-sm'
                  : 'text-[#4A6B56] hover:text-[#0F2417]'
              }`}
            >
              Data Pengolahan Nilai
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('cbt')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                sourceMode === 'cbt'
                  ? 'bg-white text-[#14532D] shadow-sm'
                  : 'text-[#4A6B56] hover:text-[#0F2417]'
              }`}
            >
              Ujian Online CBT ({cbtPeriods.length})
            </button>
          </div>

          <button
            type="button"
            onClick={loadCbtHistory}
            disabled={loadingCbt}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingCbt ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {cbtError && sourceMode === 'cbt' && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {cbtError}
        </div>
      )}

      {/* Filter & Period Selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        {sourceMode === 'nilai' && (
          <>
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-[#1E462B] mb-1">
                Dasar Periode
              </label>
              <select
                aria-label="Dasar pengelompokan periode"
                value={nilaiGrouping}
                onChange={(e) => setNilaiGrouping(e.target.value as NilaiGroupingMode)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="materi">Materi / Nama Ujian</option>
                <option value="semester">Semester &amp; TP</option>
              </select>
            </div>
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-[#1E462B] mb-1">
                Komponen Nilai
              </label>
              <select
                aria-label="Komponen nilai yang dibandingkan"
                value={scoreAspect}
                onChange={(e) => setScoreAspect(e.target.value as ScoreAspect)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                {(Object.keys(ASPECT_LABELS) as ScoreAspect[]).map((key) => (
                  <option key={key} value={key}>
                    {ASPECT_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        <div className={sourceMode === 'nilai' ? 'lg:col-span-3' : 'lg:col-span-4'}>
          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
            Periode 1 (Ujian Awal / Pembanding)
          </label>
          <select
            aria-label="Pilih Periode Ujian Pertama"
            value={period1Id}
            disabled={activePeriods.length === 0}
            onChange={(e) => setPeriod1Id(e.target.value)}
            className="w-full rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none disabled:opacity-60"
          >
            {activePeriods.length === 0 ? (
              <option value="">Belum ada periode tersedia</option>
            ) : (
              activePeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.entries.length} data)
                </option>
              ))
            )}
          </select>
        </div>

        <div className={sourceMode === 'nilai' ? 'lg:col-span-3' : 'lg:col-span-4'}>
          <label className="block text-[11px] font-semibold text-[#14532D] mb-1">
            Periode 2 (Ujian Terbaru / Target)
          </label>
          <select
            aria-label="Pilih Periode Ujian Kedua"
            value={period2Id}
            disabled={activePeriods.length === 0}
            onChange={(e) => setPeriod2Id(e.target.value)}
            className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-2.5 py-2 text-xs font-semibold text-[#14532D] focus:border-[#15803D] focus:outline-none disabled:opacity-60"
          >
            {activePeriods.length === 0 ? (
              <option value="">Belum ada periode tersedia</option>
            ) : (
              activePeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.entries.length} data)
                </option>
              ))
            )}
          </select>
        </div>

        <div className={sourceMode === 'nilai' ? 'lg:col-span-2' : 'lg:col-span-4 flex flex-col sm:flex-row gap-2'}>
          <div className="flex-1">
            <label className="block text-[11px] font-semibold text-[#1E462B] mb-1">
              Kelas &amp; Tampilan
            </label>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Filter kelas perbandingan"
                value={kelasFilter}
                onChange={(e) => setKelasFilter(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-[#CBE3D0] bg-white px-2 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="ALL">Semua Kelas</option>
                {kelasOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <select
                aria-label="Kelompokkan grafik berdasarkan"
                value={viewBy}
                onChange={(e) => setViewBy(e.target.value as ChartViewBy)}
                className="rounded-lg border border-[#CBE3D0] bg-white px-2 py-2 text-xs font-medium text-[#14532D] focus:border-[#15803D] focus:outline-none"
              >
                <option value="kelas">Per Kelas</option>
                <option value="siswa">Per Siswa</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Empty / Single-Period State */}
      {!hasTwoDistinctPeriods ? (
        <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F7FCF8] p-6 text-center space-y-3">
          <p className="text-sm font-bold text-[#14532D]">
            {activePeriods.length === 0
              ? 'Belum Ada Data Nilai pada Sumber Ini'
              : activePeriods.length === 1
              ? 'Baru Tersedia 1 Periode Penilaian'
              : 'Pilih Dua Periode Ujian yang Berbeda'}
          </p>
          <p className="text-xs text-[#4A6B56] max-w-xl mx-auto leading-relaxed">
            {activePeriods.length <= 1
              ? sourceMode === 'cbt'
                ? 'Grafik perbandingan membutuhkan minimal 2 ujian CBT yang telah memiliki peserta berstatus Selesai.'
                : 'Grafik perbandingan membutuhkan minimal 2 periode penilaian berbeda (misalnya 2 Materi/Lingkup TP atau 2 Semester berbeda) pada data Pengolahan Nilai.'
              : 'Periode 1 dan Periode 2 masih menunjuk pada ujian yang sama. Pilih dua periode berbeda pada dropdown di atas untuk melihat perkembangan rata-rata nilai.'}
          </p>
          {alternateReadySource && (
            <button
              type="button"
              onClick={alternateReadySource.apply}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              {alternateReadySource.label}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 4 Summary KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <p className="text-[11px] font-semibold text-slate-600 truncate" title={period1.label}>
                Rata-Rata Periode 1
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-slate-800">
                {summary.avg1}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                {shortP1} · {summary.count1} data
              </p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5">
              <p className="text-[11px] font-semibold text-[#14532D] truncate" title={period2.label}>
                Rata-Rata Periode 2
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#15803D]">
                {summary.avg2}
              </p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56] truncate">
                {shortP2} · {summary.count2} data
              </p>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                summary.diff > 0.05
                  ? 'border-[#CBE3D0] bg-[#EAF5EC]'
                  : summary.diff < -0.05
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Perkembangan Rata-Rata</span>
                {summary.diff > 0.05 ? (
                  <TrendingUp className="h-4 w-4 text-[#15803D]" />
                ) : summary.diff < -0.05 ? (
                  <TrendingDown className="h-4 w-4 text-amber-700" />
                ) : (
                  <Minus className="h-4 w-4 text-slate-600" />
                )}
              </div>
              <p
                className={`mt-1.5 text-2xl font-bold font-mono-num ${
                  summary.diff > 0.05
                    ? 'text-[#15803D]'
                    : summary.diff < -0.05
                    ? 'text-amber-800'
                    : 'text-slate-700'
                }`}
              >
                {summary.diff > 0 ? `+${summary.diff}` : summary.diff}
              </p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">
                {summary.diff > 0.05
                  ? 'Meningkat dibanding periode 1'
                  : summary.diff < -0.05
                  ? 'Menurun dibanding periode 1'
                  : 'Rata-rata hasil belajar stabil'}
              </p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <p className="text-[11px] font-semibold text-[#1E462B]">
                {viewBy === 'kelas' ? 'Kelas Mengalami Kenaikan' : 'Siswa Mengalami Kenaikan'}
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#14532D]">
                {summary.matchedCount > 0 ? `${summary.improvedPct}%` : '-'}
              </p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">
                {summary.matchedCount > 0
                  ? `${summary.improvedCount} dari ${summary.matchedCount} ${
                      viewBy === 'kelas' ? 'kelas' : 'siswa'
                    } meningkat`
                  : 'Belum ada entitas cocok di dua periode'}
              </p>
            </div>
          </div>

          {/* Grouped Bar Chart */}
          <div className="rounded-xl border border-[#E2F0E5] bg-[#FAFCFA] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-[#0F2417]">
                  Grafik Batang Perbandingan Rata-Rata Nilai ({viewBy === 'kelas' ? 'Per Kelas' : 'Per Siswa'})
                </h4>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#4A6B56]">
                  <span className="font-medium text-slate-700">{shortP1}</span>
                  <ArrowRight className="h-3 w-3 text-[#5D8269]" />
                  <span className="font-semibold text-[#14532D]">{shortP2}</span>
                  <span aria-hidden="true">·</span>
                  <span>Garis putus-putus = KKM {kkm}</span>
                </div>
              </div>
              {comparisonRows.length > 24 && (
                <span className="text-[11px] text-[#4A6B56]">
                  Menampilkan 24 {viewBy === 'kelas' ? 'kelas' : 'siswa'} pertama (gunakan filter kelas untuk fokus)
                </span>
              )}
            </div>

            {chartData.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-[#4A6B56]">
                Tidak ada data nilai untuk kombinasi filter kelas dan periode yang dipilih.
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 14, right: 16, left: -10, bottom: viewBy === 'siswa' ? 28 : 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2F0E5" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#1E462B' }}
                      axisLine={{ stroke: '#CBE3D0' }}
                      tickLine={false}
                      interval={0}
                      angle={chartData.length > 7 || viewBy === 'siswa' ? -18 : 0}
                      textAnchor={chartData.length > 7 || viewBy === 'siswa' ? 'end' : 'middle'}
                      height={chartData.length > 7 || viewBy === 'siswa' ? 56 : 30}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#4A6B56' }}
                      axisLine={{ stroke: '#CBE3D0' }}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F3FAF4' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0].payload;
                        return (
                          <div className="rounded-lg border border-[#CBE3D0] bg-white px-3.5 py-2.5 shadow-sm text-xs space-y-1">
                            <p className="font-bold text-[#0F2417]">{row.fullName}</p>
                            {row.subLabel && <p className="text-[11px] text-[#4A6B56]">{row.subLabel}</p>}
                            <div className="pt-1 border-t border-[#E2F0E5] space-y-0.5 font-mono-num">
                              <p className="text-slate-700">
                                {shortP1}:{' '}
                                <strong>{row.has1 ? `${row.periode1} (${row.count1} data)` : 'Tidak ada data'}</strong>
                              </p>
                              <p className="text-[#14532D]">
                                {shortP2}:{' '}
                                <strong>{row.has2 ? `${row.periode2} (${row.count2} data)` : 'Tidak ada data'}</strong>
                              </p>
                              {row.diff !== null && (
                                <p
                                  className={`font-semibold ${
                                    row.diff > 0.05
                                      ? 'text-[#15803D]'
                                      : row.diff < -0.05
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  Selisih: {row.diff > 0 ? `+${row.diff}` : row.diff} poin
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }}
                    />
                    <ReferenceLine y={kkm} stroke="#14532D" strokeDasharray="4 4" />
                    <Bar
                      dataKey="periode1"
                      name={`Periode 1: ${shortP1}`}
                      fill="#64748B"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      dataKey="periode2"
                      name={`Periode 2: ${shortP2}`}
                      fill="#15803D"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Detail Comparison Table */}
          {comparisonRows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-[#CBE3D0]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D]">
                    <th className="px-4 py-3 font-semibold">
                      {viewBy === 'kelas' ? 'Kelas' : 'Nama Siswa'}
                    </th>
                    {viewBy === 'siswa' && <th className="px-3 py-3 font-semibold">Kelas</th>}
                    <th className="px-3 py-3 font-semibold text-right">Periode 1 ({shortP1})</th>
                    <th className="px-3 py-3 font-semibold text-right">Periode 2 ({shortP2})</th>
                    <th className="px-3 py-3 font-semibold text-right">Selisih</th>
                    <th className="px-4 py-3 font-semibold text-right">Perkembangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2F0E5]">
                  {comparisonRows.map((row) => (
                    <tr key={row.key} className="hover:bg-[#F7FCF8]">
                      <td className="px-4 py-2.5 font-semibold text-[#0F2417]">{row.label}</td>
                      {viewBy === 'siswa' && (
                        <td className="px-3 py-2.5 text-[#4A6B56] whitespace-nowrap">{row.subLabel}</td>
                      )}
                      <td className="px-3 py-2.5 text-right font-mono-num text-slate-700">
                        {row.avg1 !== null ? row.avg1 : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#14532D]">
                        {row.avg2 !== null ? row.avg2 : '-'}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono-num font-semibold ${
                          row.status === 'naik'
                            ? 'text-[#15803D]'
                            : row.status === 'turun'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {row.diff === null ? '-' : row.diff > 0 ? `+${row.diff}` : row.diff}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {row.status === 'naik' && (
                          <span className="inline-flex items-center gap-1 rounded border border-[#CBE3D0] bg-[#EAF5EC] px-2 py-0.5 text-[11px] font-semibold text-[#14532D]">
                            <TrendingUp className="h-3 w-3" />
                            Meningkat
                          </span>
                        )}
                        {row.status === 'turun' && (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            <TrendingDown className="h-3 w-3" />
                            Perlu Penguatan
                          </span>
                        )}
                        {row.status === 'tetap' && (
                          <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            <Minus className="h-3 w-3" />
                            Stabil
                          </span>
                        )}
                        {row.status === 'sebagian' && (
                          <span className="text-[11px] text-slate-500">Data 1 periode</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
};
