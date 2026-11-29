import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  LifeBuoy,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  bulkCreateSheetRecords,
  extractDisplayError,
  getSchoolSettings,
  listSheetRows,
} from '../lib/firestoreRepo';
import { AuthUser, BaseRecord } from '../types/administrasi';
import { OfficialDocMeta } from '../utils/exportUtils';

interface AnalisisKetuntasanKkmPanelProps {
  rows: BaseRecord[];
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onToast?: (type: 'success' | 'error', text: string) => void;
  onRemedialSynced?: () => void;
}

interface RemedialCandidate {
  recordId: string;
  nis_nisn: string;
  nama_siswa: string;
  kelas: string;
  materi_tp: string;
  nilaiAkhir: number;
  selisihKkm: number;
  weakestAspect: string;
  weakestScore: number;
  recommendedActivity: string;
  remedialKey: string;
  alreadyScheduled: boolean;
}

interface ClassMasteryStats {
  kelas: string;
  totalData: number;
  tuntasCount: number;
  belumTuntasCount: number;
  persenTuntas: number;
  rataRata: number;
  nilaiMin: number;
  nilaiMax: number;
  urgensi: 'optimal' | 'ringan' | 'sedang' | 'tinggi';
  strategiJudul: string;
  strategiDeskripsi: string;
  remedialCandidates: RemedialCandidate[];
  unscheduledCount: number;
}

function makeRemedialKey(namaSiswa: unknown, kelas: unknown, materiTp: unknown): string {
  const n = String(namaSiswa || '').trim().toLowerCase();
  const k = String(kelas || '').trim().toLowerCase();
  const m = String(materiTp || '').trim().toLowerCase();
  return `${n}::${k}::${m}`;
}

function computeEffectiveNilai(row: BaseRecord): number {
  const rawFinal = Number(row.nilai_akhir);
  if (Number.isFinite(rawFinal) && (rawFinal > 0 || row.nilai_akhir === 0 || row.nilai_akhir === '0')) {
    return Math.round(rawFinal);
  }
  const f = Number(row.nilai_formatif) || 0;
  const s = Number(row.nilai_sumatif) || 0;
  const p = Number(row.nilai_praktik) || 0;
  const pr = Number(row.nilai_proyek) || 0;
  return Math.round((f + s + p + pr) / 4);
}

function analyzeWeakestAspect(row: BaseRecord, finalScore: number, kkm: number): {
  aspect: string;
  score: number;
  activity: string;
} {
  const aspects = [
    { key: 'nilai_formatif', label: 'Formatif', score: Number(row.nilai_formatif) },
    { key: 'nilai_sumatif', label: 'Sumatif', score: Number(row.nilai_sumatif) },
    { key: 'nilai_praktik', label: 'Praktik', score: Number(row.nilai_praktik) },
    { key: 'nilai_proyek', label: 'Proyek', score: Number(row.nilai_proyek) },
  ].filter((a) => Number.isFinite(a.score) && a.score >= 0);

  const materi = String(row.materi_tp || 'materi PAI').trim();
  const gap = Math.max(1, kkm - finalScore);

  if (aspects.length === 0) {
    return {
      aspect: 'Nilai Akhir',
      score: finalScore,
      activity: `Bimbingan penguatan konsep materi "${materi}" dan tes ulang terstruktur (selisih ${gap} poin dari KKM ${kkm}).`,
    };
  }

  const lowest = aspects.reduce((min, cur) => (cur.score < min.score ? cur : min), aspects[0]);

  if (lowest.key === 'nilai_praktik') {
    return {
      aspect: lowest.label,
      score: lowest.score,
      activity: `Latihan praktik terbimbing & demonstrasi ulang pada materi "${materi}" dengan pendampingan tutor sebaya.`,
    };
  }
  if (lowest.key === 'nilai_proyek') {
    return {
      aspect: lowest.label,
      score: lowest.score,
      activity: `Pendampingan penyusunan tugas proyek bertahap dan perbaikan rubrik karya pada materi "${materi}".`,
    };
  }
  if (lowest.key === 'nilai_sumatif') {
    return {
      aspect: lowest.label,
      score: lowest.score,
      activity: `Klinik pembahasan soal & latihan penguasaan konsep esensial "${materi}", dilanjutkan tes sumatif ulang.`,
    };
  }
  return {
    aspect: lowest.label,
    score: lowest.score,
    activity: `Pembelajaran ulang materi inti "${materi}" melalui LKPD terstruktur dan evaluasi formatif ulang.`,
  };
}

function buildClassRemedialStrategy(persenTuntas: number, belumCount: number): {
  urgensi: 'optimal' | 'ringan' | 'sedang' | 'tinggi';
  judul: string;
  deskripsi: string;
} {
  if (belumCount === 0 || persenTuntas >= 100) {
    return {
      urgensi: 'optimal',
      judul: 'Tuntas Klasikal (100%)',
      deskripsi: 'Seluruh peserta didik mencapai KKM. Lanjutkan dengan program pengayaan dan pendalaman materi.',
    };
  }
  if (persenTuntas >= 85) {
    return {
      urgensi: 'ringan',
      judul: 'Bimbingan Individual / Tutor Sebaya',
      deskripsi: 'Kurang dari 15% siswa belum tuntas. Berikan bimbingan personal dan penugasan terfokus pada indikator yang tertinggal.',
    };
  }
  if (persenTuntas >= 50) {
    return {
      urgensi: 'sedang',
      judul: 'Pembelajaran Kelompok Kecil',
      deskripsi: '15%–50% siswa belum tuntas. Bentuk kelompok belajar terbimbing bersama tutor sebaya diikuti tes ulang terfokus.',
    };
  }
  return {
    urgensi: 'tinggi',
    judul: 'Pembelajaran Klasikal Ulang',
    deskripsi: 'Lebih dari 50% siswa belum mencapai KKM. Lakukan pengajaran ulang dengan penyederhanaan metode dan media ajar.',
  };
}

export const AnalisisKetuntasanKkmPanel: React.FC<AnalisisKetuntasanKkmPanelProps> = ({
  rows,
  user,
  docMeta,
  onToast,
  onRemedialSynced,
}) => {
  const [kkm, setKkm] = useState<number>(75);
  const [materiFilter, setMateriFilter] = useState<string>('ALL');
  const [kelasFocus, setKelasFocus] = useState<string>('ALL');
  const [showStudents, setShowStudents] = useState<boolean>(true);
  const [existingRemedialKeys, setExistingRemedialKeys] = useState<Set<string>>(new Set());
  const [savingScope, setSavingScope] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      getSchoolSettings().catch(() => null),
      listSheetRows('REMEDIAL', user).catch(() => []),
    ]).then(([settings, remedialRows]) => {
      if (!active) return;
      const defaultKkm = Number(settings?.kkm_default);
      if (Number.isFinite(defaultKkm) && defaultKkm >= 50 && defaultKkm <= 100) {
        setKkm(defaultKkm);
      }
      const keySet = new Set<string>();
      for (const r of remedialRows) {
        keySet.add(makeRemedialKey(r.nama_siswa, r.kelas, r.tujuan_pembelajaran));
      }
      setExistingRemedialKeys(keySet);
    });
    return () => {
      active = false;
    };
  }, [user.id]);

  const materiOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      const m = String(r.materi_tp || '').trim();
      if (m) set.add(m);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [rows]);

  const scopedRows = useMemo(() => {
    if (materiFilter === 'ALL') return rows;
    return rows.filter((r) => String(r.materi_tp || '').trim() === materiFilter);
  }, [rows, materiFilter]);

  const classStats = useMemo<ClassMasteryStats[]>(() => {
    const groups = new Map<string, BaseRecord[]>();
    for (const r of scopedRows) {
      const kelas = String(r.kelas || 'Tanpa Kelas').trim() || 'Tanpa Kelas';
      const list = groups.get(kelas) || [];
      list.push(r);
      groups.set(kelas, list);
    }

    const result: ClassMasteryStats[] = [];
    for (const [kelas, list] of groups.entries()) {
      let tuntasCount = 0;
      let sumNilai = 0;
      let nilaiMin = 100;
      let nilaiMax = 0;
      const remedialCandidates: RemedialCandidate[] = [];

      for (const row of list) {
        const nilaiAkhir = computeEffectiveNilai(row);
        sumNilai += nilaiAkhir;
        if (nilaiAkhir < nilaiMin) nilaiMin = nilaiAkhir;
        if (nilaiAkhir > nilaiMax) nilaiMax = nilaiAkhir;

        if (nilaiAkhir >= kkm) {
          tuntasCount++;
        } else {
          const materiTp = String(row.materi_tp || 'Lingkup Materi PAI').trim();
          const weakest = analyzeWeakestAspect(row, nilaiAkhir, kkm);
          const remedialKey = makeRemedialKey(row.nama_siswa, kelas, materiTp);
          remedialCandidates.push({
            recordId: row.id,
            nis_nisn: String(row.nis_nisn || '-'),
            nama_siswa: String(row.nama_siswa || 'Peserta Didik'),
            kelas,
            materi_tp: materiTp,
            nilaiAkhir,
            selisihKkm: Math.max(1, kkm - nilaiAkhir),
            weakestAspect: weakest.aspect,
            weakestScore: weakest.score,
            recommendedActivity: weakest.activity,
            remedialKey,
            alreadyScheduled: existingRemedialKeys.has(remedialKey),
          });
        }
      }

      remedialCandidates.sort((a, b) => a.nilaiAkhir - b.nilaiAkhir);
      const totalData = list.length;
      const belumTuntasCount = totalData - tuntasCount;
      const persenTuntas = totalData > 0 ? Math.round((tuntasCount / totalData) * 100) : 0;
      const rataRata = totalData > 0 ? Math.round((sumNilai / totalData) * 10) / 10 : 0;
      const strategy = buildClassRemedialStrategy(persenTuntas, belumTuntasCount);
      const unscheduledCount = remedialCandidates.filter((c) => !c.alreadyScheduled).length;

      result.push({
        kelas,
        totalData,
        tuntasCount,
        belumTuntasCount,
        persenTuntas,
        rataRata,
        nilaiMin: totalData > 0 ? nilaiMin : 0,
        nilaiMax: totalData > 0 ? nilaiMax : 0,
        urgensi: strategy.urgensi,
        strategiJudul: strategy.judul,
        strategiDeskripsi: strategy.deskripsi,
        remedialCandidates,
        unscheduledCount,
      });
    }

    return result.sort((a, b) => a.kelas.localeCompare(b.kelas, 'id'));
  }, [scopedRows, kkm, existingRemedialKeys]);

  const overallSummary = useMemo(() => {
    const total = classStats.reduce((acc, c) => acc + c.totalData, 0);
    const tuntas = classStats.reduce((acc, c) => acc + c.tuntasCount, 0);
    const belum = total - tuntas;
    const persen = total > 0 ? Math.round((tuntas / total) * 100) : 0;
    const unscheduled = classStats.reduce((acc, c) => acc + c.unscheduledCount, 0);
    return { total, tuntas, belum, persen, unscheduled };
  }, [classStats]);

  const allCandidates = useMemo(() => {
    const list = classStats.flatMap((c) => c.remedialCandidates);
    if (kelasFocus === 'ALL') return list;
    return list.filter((c) => c.kelas === kelasFocus);
  }, [classStats, kelasFocus]);

  async function handleCreateRemedialBatch(candidates: RemedialCandidate[], scopeId: string) {
    const pending = candidates.filter((c) => !c.alreadyScheduled);
    if (pending.length === 0) {
      onToast?.('success', 'Seluruh siswa belum tuntas pada cakupan ini sudah terdaftar di Program Remedial.');
      return;
    }

    setSavingScope(scopeId);
    const today = new Date().toISOString().slice(0, 10);
    try {
      const payloads = pending.map((c) => ({
        tanggal: today,
        nama_siswa: c.nama_siswa,
        kelas: c.kelas,
        nilai_sebelum: c.nilaiAkhir,
        nilai_sesudah: c.nilaiAkhir,
        tujuan_pembelajaran: c.materi_tp,
        bentuk_kegiatan: c.recommendedActivity,
        hasil_tindak_lanjut: `Terjadwal Remedial (KKM ${kkm} · Target +${c.selisihKkm} poin)`,
      }));

      await bulkCreateSheetRecords('REMEDIAL', user, payloads);
      setExistingRemedialKeys((prev) => {
        const next = new Set(prev);
        pending.forEach((c) => next.add(c.remedialKey));
        return next;
      });
      onToast?.(
        'success',
        `${pending.length} rekomendasi Program Remedial otomatis berhasil disimpan ke modul Program Remedial.`
      );
      onRemedialSynced?.();
    } catch (err: any) {
      onToast?.('error', extractDisplayError(err, 'Gagal menyimpan rekomendasi program remedial ke Firestore.'));
    } finally {
      setSavingScope(null);
    }
  }

  return (
    <section
      aria-label="Analisis Ketuntasan KKM dan Rekomendasi Program Remedial"
      className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-5"
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Target className="h-5 w-5 text-[#15803D]" />
            <h3 className="text-base font-bold text-[#0F2417]">
              Analisis Ketuntasan KKM per Kelas &amp; Rekomendasi Remedial
            </h3>
          </div>
          <p className="text-xs text-[#4A6B56]">
            Pantau persentase peserta didik yang mencapai KKM di setiap kelas ({docMeta.tahunPelajaran} · Semester {docMeta.semester}) dan hasilkan program remedial otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {materiOptions.length > 0 && (
            <select
              aria-label="Filter Materi atau TP untuk Analisis KKM"
              value={materiFilter}
              onChange={(e) => setMateriFilter(e.target.value)}
              className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#1E462B] focus:border-[#15803D] focus:outline-none max-w-[230px]"
            >
              <option value="ALL">Semua Materi / Lingkup TP</option>
              {materiOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}

          <label className="inline-flex items-center gap-2 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D]">
            <span>KKM:</span>
            <input
              type="number"
              min={0}
              max={100}
              value={kkm}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (Number.isFinite(val)) {
                  setKkm(Math.max(0, Math.min(100, val)));
                }
              }}
              aria-label="Nilai batas KKM"
              className="w-14 rounded border border-[#CBE3D0] bg-white px-2 py-0.5 text-center font-mono-num text-xs font-bold text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </label>

          {overallSummary.belum > 0 && (
            <button
              type="button"
              disabled={savingScope !== null || overallSummary.unscheduled === 0}
              onClick={() =>
                handleCreateRemedialBatch(
                  classStats.flatMap((c) => c.remedialCandidates),
                  'ALL'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <LifeBuoy className="h-3.5 w-3.5" />
              {savingScope === 'ALL'
                ? 'Menyimpan...'
                : overallSummary.unscheduled > 0
                ? `Buat Program Remedial Otomatis (${overallSummary.unscheduled})`
                : 'Semua Siswa Sudah di Remedial'}
            </button>
          )}
        </div>
      </div>

      {scopedRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F3FAF4] p-6 text-center">
          <p className="text-sm font-semibold text-[#14532D]">Belum Ada Data Nilai untuk Dianalisis</p>
          <p className="mt-1 text-xs text-[#4A6B56]">
            Tambahkan data nilai siswa pada tabel di bawah atau sinkronkan hasil Ujian CBT untuk melihat persentase ketuntasan KKM per kelas.
          </p>
        </div>
      ) : (
        <>
          {/* 4 Summary KPI Tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5">
              <div className="flex items-center justify-between text-xs text-[#4A6B56]">
                <span>Total Dinilai</span>
                <Users className="h-4 w-4 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-[#0F2417] font-mono-num">
                {overallSummary.total}
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5">
                Tersebar di {classStats.length} kelas
              </p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5">
              <div className="flex items-center justify-between text-xs text-[#4A6B56]">
                <span>Mencapai KKM (≥ {kkm})</span>
                <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-[#15803D] font-mono-num">
                {overallSummary.tuntas}
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5">Peserta didik tuntas</p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5">
              <div className="flex items-center justify-between text-xs text-[#4A6B56]">
                <span>Ketuntasan Klasikal</span>
                <BookCheck className="h-4 w-4 text-[#15803D]" />
              </div>
              <p
                className={`mt-1.5 text-2xl font-bold font-mono-num ${
                  overallSummary.persen >= 75
                    ? 'text-[#15803D]'
                    : overallSummary.persen >= 50
                    ? 'text-amber-700'
                    : 'text-red-700'
                }`}
              >
                {overallSummary.persen}%
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5">Target klasikal minimal 75%</p>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                overallSummary.belum > 0
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-[#CBE3D0] bg-[#F3FAF4]'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[#4A6B56]">
                <span>Perlu Remedial (&lt; {kkm})</span>
                <AlertCircle
                  className={`h-4 w-4 ${
                    overallSummary.belum > 0 ? 'text-amber-700' : 'text-[#15803D]'
                  }`}
                />
              </div>
              <p
                className={`mt-1.5 text-2xl font-bold font-mono-num ${
                  overallSummary.belum > 0 ? 'text-amber-800' : 'text-[#15803D]'
                }`}
              >
                {overallSummary.belum}
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5">
                {overallSummary.belum === 0
                  ? 'Semua siswa tuntas KKM'
                  : `${overallSummary.unscheduled} belum terjadwal remedial`}
              </p>
            </div>
          </div>

          {/* Bar Chart: Persentase Ketuntasan KKM per Kelas */}
          <div className="rounded-xl border border-[#E2F0E5] bg-[#FAFCFA] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h4 className="text-xs font-bold text-[#0F2417]">
                  Grafik Persentase Ketuntasan KKM per Kelas (%)
                </h4>
                <p className="text-[11px] text-[#4A6B56]">
                  Garis putus-putus menandakan acuan ketuntasan klasikal ideal 75%
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#4A6B56]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#15803D]" />
                  ≥ 75% (Baik)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#D97706]" />
                  50%–74% (Perlu Penguatan)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#DC2626]" />
                  &lt; 50% (Klasikal Ulang)
                </span>
              </div>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={classStats} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2F0E5" vertical={false} />
                  <XAxis
                    dataKey="kelas"
                    tick={{ fontSize: 11, fill: '#365441' }}
                    axisLine={{ stroke: '#CBE3D0' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    unit="%"
                    tick={{ fontSize: 11, fill: '#365441' }}
                    axisLine={{ stroke: '#CBE3D0' }}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: any, _name: any, item: any) => [
                      `${value}% (${item?.payload?.tuntasCount ?? 0}/${item?.payload?.totalData ?? 0} siswa)`,
                      'Ketuntasan KKM',
                    ]}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      borderColor: '#CBE3D0',
                    }}
                  />
                  <ReferenceLine y={75} stroke="#14532D" strokeDasharray="4 4" />
                  <Bar dataKey="persenTuntas" radius={[6, 6, 0, 0]} maxBarSize={48}>
                    {classStats.map((entry) => (
                      <Cell
                        key={entry.kelas}
                        fill={
                          entry.persenTuntas >= 75
                            ? '#15803D'
                            : entry.persenTuntas >= 50
                            ? '#D97706'
                            : '#DC2626'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Per-Class KKM Mastery Table & Automatic Pedagogical Strategy */}
          <div className="overflow-x-auto rounded-xl border border-[#CBE3D0]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D]">
                  <th className="px-4 py-3 font-semibold">Kelas</th>
                  <th className="px-3 py-3 font-semibold text-right">Siswa</th>
                  <th className="px-3 py-3 font-semibold text-right">Tuntas</th>
                  <th className="px-3 py-3 font-semibold text-right">Belum</th>
                  <th className="px-3 py-3 font-semibold text-right">Rata-Rata</th>
                  <th className="px-4 py-3 font-semibold min-w-[165px]">Ketuntasan KKM</th>
                  <th className="px-4 py-3 font-semibold min-w-[260px]">
                    Rekomendasi Program Remedial Otomatis
                  </th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2F0E5]">
                {classStats.map((cls) => (
                  <tr key={cls.kelas} className="hover:bg-[#F3FAF4]/60 align-top">
                    <td className="px-4 py-3 font-bold text-[#0F2417] whitespace-nowrap">
                      {cls.kelas}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                      {cls.totalData}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num font-semibold text-[#15803D]">
                      {cls.tuntasCount}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono-num font-semibold ${
                        cls.belumTuntasCount > 0 ? 'text-amber-700' : 'text-slate-500'
                      }`}
                    >
                      {cls.belumTuntasCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                      {cls.rataRata}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span
                          className={`font-mono-num font-bold ${
                            cls.persenTuntas >= 75
                              ? 'text-[#15803D]'
                              : cls.persenTuntas >= 50
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }`}
                        >
                          {cls.persenTuntas}%
                        </span>
                        <span className="text-[10px] text-[#4A6B56] font-mono-num">
                          Min {cls.nilaiMin} · Maks {cls.nilaiMax}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full ${
                            cls.persenTuntas >= 75
                              ? 'bg-[#15803D]'
                              : cls.persenTuntas >= 50
                              ? 'bg-amber-500'
                              : 'bg-red-600'
                          }`}
                          style={{ width: `${cls.persenTuntas}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p
                        className={`font-semibold ${
                          cls.urgensi === 'optimal'
                            ? 'text-[#15803D]'
                            : cls.urgensi === 'ringan'
                            ? 'text-amber-800'
                            : cls.urgensi === 'sedang'
                            ? 'text-orange-800'
                            : 'text-red-800'
                        }`}
                      >
                        {cls.strategiJudul}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600 leading-relaxed">
                        {cls.strategiDeskripsi}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {cls.belumTuntasCount === 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-green-50 border border-green-200 px-2.5 py-1 text-[11px] font-semibold text-[#15803D]">
                          <CheckCircle2 className="h-3 w-3" />
                          Tuntas
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={savingScope !== null || cls.unscheduledCount === 0}
                          onClick={() =>
                            handleCreateRemedialBatch(cls.remedialCandidates, cls.kelas)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1.5 text-[11px] font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-60"
                        >
                          <Sparkles className="h-3 w-3 text-[#15803D]" />
                          {savingScope === cls.kelas
                            ? 'Menyimpan...'
                            : cls.unscheduledCount > 0
                            ? `Buat Remedial (${cls.unscheduledCount})`
                            : 'Sudah Terjadwal'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Individual Remedial Recommendations */}
          {overallSummary.belum > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setShowStudents((prev) => !prev)}
                  className="flex items-center gap-2 text-left"
                >
                  <ClipboardCheck className="h-4 w-4 text-amber-800 shrink-0" />
                  <span className="text-xs font-bold text-amber-950">
                    Rincian Rekomendasi Program Remedial Peserta Didik ({overallSummary.belum} Data &lt; KKM {kkm})
                  </span>
                  {showStudents ? (
                    <ChevronUp className="h-4 w-4 text-amber-800" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-amber-800" />
                  )}
                </button>

                <select
                  aria-label="Filter kelas pada daftar siswa remedial"
                  value={kelasFocus}
                  onChange={(e) => setKelasFocus(e.target.value)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-[#15803D] focus:outline-none self-start sm:self-auto"
                >
                  <option value="ALL">Semua Kelas ({overallSummary.belum})</option>
                  {classStats
                    .filter((c) => c.belumTuntasCount > 0)
                    .map((c) => (
                      <option key={c.kelas} value={c.kelas}>
                        {c.kelas} ({c.belumTuntasCount})
                      </option>
                    ))}
                </select>
              </div>

              {showStudents && (
                <div className="overflow-x-auto bg-white">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-4 py-2.5 font-semibold">Nama Siswa</th>
                        <th className="px-3 py-2.5 font-semibold">Kelas</th>
                        <th className="px-3 py-2.5 font-semibold">Materi / TP</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Nilai</th>
                        <th className="px-3 py-2.5 font-semibold">Aspek Terlemah</th>
                        <th className="px-4 py-2.5 font-semibold">Rekomendasi Kegiatan Remedial</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allCandidates.map((item) => (
                        <tr key={item.recordId} className="hover:bg-amber-50/30 align-top">
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-slate-900">{item.nama_siswa}</p>
                            <p className="text-[11px] font-mono-num text-slate-500">
                              NIS: {item.nis_nisn}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                            {item.kelas}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700 max-w-[200px]">
                            {item.materi_tp}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <span className="font-mono-num font-bold text-red-700">
                              {item.nilaiAkhir}
                            </span>
                            <p className="text-[10px] font-mono-num text-amber-700">
                              -{item.selisihKkm} KKM
                            </p>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="inline-block rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              {item.weakestAspect} ({item.weakestScore})
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-[11px] text-slate-700 leading-relaxed max-w-sm">
                            {item.recommendedActivity}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {item.alreadyScheduled ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-green-200 bg-green-50 px-2 py-1 text-[11px] font-semibold text-[#15803D]">
                                <CheckCircle2 className="h-3 w-3" />
                                Terjadwal
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={savingScope !== null}
                                onClick={() =>
                                  handleCreateRemedialBatch([item], item.recordId)
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-[#15803D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                              >
                                {savingScope === item.recordId ? 'Menyimpan...' : 'Simpan ke Remedial'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
