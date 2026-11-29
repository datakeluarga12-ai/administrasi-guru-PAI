import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  HeartHandshake,
  Link2,
  Plus,
  RefreshCw,
  Users,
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
import { KELAS_OPTIONS, SEMESTER_OPTIONS, TAHUN_PELAJARAN_OPTIONS } from '../data/moduleSchemas';
import {
  createSheetRecord,
  extractDisplayError,
  listSheetRows,
  updateSheetRecord,
} from '../lib/firestoreRepo';
import { AuthUser, BaseRecord } from '../types/administrasi';
import { OfficialDocMeta } from '../utils/exportUtils';

interface PenilaianSikapPanelProps {
  rows: BaseRecord[];
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onToast?: (type: 'success' | 'error', text: string) => void;
  onRecordsChanged?: () => void;
  onOpenNilaiModule?: () => void;
}

interface StudentAttitudeAggregate {
  key: string;
  nis_nisn: string;
  nama_siswa: string;
  kelas: string;
  totalObservasi: number;
  positifCount: number;
  pembinaanCount: number;
  rataSkor: number;
  predikatSikap: string;
  dimensiDominan: string;
  latestDate: string;
  latestNote: string;
  matchedNilaiRows: BaseRecord[];
}

const DIMENSI_OPTIONS = [
  'Beriman, Bertakwa & Berakhlak Mulia',
  'Kejujuran & Amanah',
  'Disiplin & Tanggung Jawab',
  'Toleransi & Kerja Sama',
  'Kesantunan & Adab Belajar',
  'Kemandirian & Etos Kerja',
];

const QUICK_PRESETS = [
  {
    label: 'Sholat & Doa Khusyuk (+95)',
    dimensi: 'Beriman, Bertakwa & Berakhlak Mulia',
    kategori: 'Perilaku Positif (+)',
    skor: 95,
    catatan: 'Melaksanakan ibadah sholat berjamaah dan memimpin doa dengan khusyuk serta tertib.',
    tindakLanjut: 'Apresiasi teladan & poin akhlak mulia',
  },
  {
    label: 'Jujur & Amanah (+92)',
    dimensi: 'Kejujuran & Amanah',
    kategori: 'Perilaku Positif (+)',
    skor: 92,
    catatan: 'Bersikap jujur dalam mengerjakan tugas dan mengemban amanah kelompok dengan baik.',
    tindakLanjut: 'Penguatan karakter amanah',
  },
  {
    label: 'Disiplin & Tepat Waktu (+88)',
    dimensi: 'Disiplin & Tanggung Jawab',
    kategori: 'Konsisten Baik',
    skor: 88,
    catatan: 'Hadir tepat waktu, berpakaian rapi, dan menyelesaikan tugas PAI sesuai jadwal.',
    tindakLanjut: 'Pertahankan kedisiplinan belajar',
  },
  {
    label: 'Gotong Royong & Santun (+90)',
    dimensi: 'Toleransi & Kerja Sama',
    kategori: 'Perilaku Positif (+)',
    skor: 90,
    catatan: 'Aktif membantu teman dalam diskusi kelompok serta bertutur kata santun kepada guru.',
    tindakLanjut: 'Apresiasi kolaborasi positif',
  },
  {
    label: 'Perlu Pembinaan Adab (65)',
    dimensi: 'Kesantunan & Adab Belajar',
    kategori: 'Perlu Pembinaan (-)',
    skor: 65,
    catatan: 'Kurang fokus dan mengganggu ketertiban saat pembelajaran berlangsung.',
    tindakLanjut: 'Konseling individu & refleksi adab belajar',
  },
];

function getAttitudePredikat(score: number): string {
  if (score >= 90) return 'SB (Sangat Baik)';
  if (score >= 75) return 'B (Baik)';
  if (score >= 61) return 'C (Cukup)';
  return 'K (Perlu Pembinaan)';
}

function makeStudentIdentityKey(nis: unknown, nama: unknown, kelas: unknown): string {
  const cleanNis = String(nis || '').trim();
  if (cleanNis && cleanNis !== '-') {
    return `nis:${cleanNis.toLowerCase()}`;
  }
  return `name:${String(nama || '').trim().toLowerCase()}::${String(kelas || '').trim().toLowerCase()}`;
}

export const PenilaianSikapPanel: React.FC<PenilaianSikapPanelProps> = ({
  rows,
  user,
  docMeta,
  onToast,
  onRecordsChanged,
  onOpenNilaiModule,
}) => {
  const [students, setStudents] = useState<BaseRecord[]>([]);
  const [nilaiRows, setNilaiRows] = useState<BaseRecord[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);

  // Daily observation quick form state
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedKelasForm, setSelectedKelasForm] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [manualNis, setManualNis] = useState('');
  const [manualNama, setManualNama] = useState('');
  const [manualKelas, setManualKelas] = useState(KELAS_OPTIONS[0]);
  const [dimensiSikap, setDimensiSikap] = useState(DIMENSI_OPTIONS[0]);
  const [kategoriObservasi, setKategoriObservasi] = useState('Perilaku Positif (+)');
  const [skorSikap, setSkorSikap] = useState<number>(90);
  const [catatanObservasi, setCatatanObservasi] = useState('');
  const [tindakLanjut, setTindakLanjut] = useState('');
  const [savingObs, setSavingObs] = useState(false);

  // Summary & Integration state
  const [scopeSemester, setScopeSemester] = useState<string>(docMeta.semester || 'Ganjil');
  const [scopeTahun, setScopeTahun] = useState<string>(docMeta.tahunPelajaran || '2026/2027');
  const [filterKelasRekap, setFilterKelasRekap] = useState<string>('ALL');
  const [bobotSikap, setBobotSikap] = useState<number>(20);
  const [createIfMissing, setCreateIfMissing] = useState<boolean>(true);
  const [integrating, setIntegrating] = useState<boolean>(false);

  async function loadReferenceData() {
    setLoadingRefs(true);
    try {
      const [loadedStudents, loadedNilai] = await Promise.all([
        listSheetRows('DATA_SISWA', user),
        listSheetRows('NILAI', user),
      ]);
      setStudents(loadedStudents);
      setNilaiRows(loadedNilai);
    } catch {
      // Non-fatal; manual entry still works
    } finally {
      setLoadingRefs(false);
    }
  }

  useEffect(() => {
    loadReferenceData();
  }, [user.id]);

  const kelasFormOptions = useMemo(() => {
    const set = new Set<string>(KELAS_OPTIONS);
    students.forEach((s) => {
      const k = String(s.kelas || '').trim();
      if (k) set.add(k);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  const filteredStudentsForForm = useMemo(() => {
    return students
      .filter((s) => !selectedKelasForm || String(s.kelas || '').trim() === selectedKelasForm)
      .sort((a, b) => String(a.nama_siswa || '').localeCompare(String(b.nama_siswa || ''), 'id'));
  }, [students, selectedKelasForm]);

  function handleSelectStudent(id: string) {
    setSelectedStudentId(id);
    if (!id) return;
    const found = students.find((s) => s.id === id);
    if (found) {
      setManualNis(String(found.nis_nisn || '-'));
      setManualNama(String(found.nama_siswa || ''));
      setManualKelas(String(found.kelas || selectedKelasForm || KELAS_OPTIONS[0]));
    }
  }

  function applyPreset(preset: (typeof QUICK_PRESETS)[number]) {
    setDimensiSikap(preset.dimensi);
    setKategoriObservasi(preset.kategori);
    setSkorSikap(preset.skor);
    setCatatanObservasi(preset.catatan);
    setTindakLanjut(preset.tindakLanjut);
  }

  async function handleSaveDailyObservation(e: React.FormEvent) {
    e.preventDefault();
    const cleanNama = manualNama.trim();
    const cleanKelas = manualKelas.trim();
    const cleanCatatan = catatanObservasi.trim();
    if (!cleanNama || !cleanKelas || !cleanCatatan) {
      onToast?.('error', 'Lengkapi Nama Siswa, Kelas, dan Catatan Observasi Harian terlebih dahulu.');
      return;
    }

    const clampedScore = Math.max(0, Math.min(100, Math.round(Number(skorSikap) || 0)));
    setSavingObs(true);
    try {
      await createSheetRecord('PENILAIAN_SIKAP', user, {
        tanggal,
        nis_nisn: manualNis.trim() || '-',
        nama_siswa: cleanNama,
        kelas: cleanKelas,
        dimensi_sikap: dimensiSikap,
        kategori_observasi: kategoriObservasi,
        skor_sikap: clampedScore,
        predikat_sikap: getAttitudePredikat(clampedScore),
        catatan_observasi: cleanCatatan,
        tindak_lanjut: tindakLanjut.trim() || '-',
        semester: scopeSemester === 'ALL' ? docMeta.semester : scopeSemester,
        tahun_pelajaran: scopeTahun === 'ALL' ? docMeta.tahunPelajaran : scopeTahun,
      });

      setCatatanObservasi('');
      setTindakLanjut('');
      onToast?.('success', `Observasi perilaku harian ${cleanNama} berhasil disimpan.`);
      onRecordsChanged?.();
    } catch (err: any) {
      onToast?.('error', extractDisplayError(err, 'Gagal menyimpan observasi sikap siswa.'));
    } finally {
      setSavingObs(false);
    }
  }

  const scopedObservations = useMemo(() => {
    return rows.filter((r) => {
      if (scopeSemester !== 'ALL' && r.semester && String(r.semester) !== scopeSemester) return false;
      if (scopeTahun !== 'ALL' && r.tahun_pelajaran && String(r.tahun_pelajaran) !== scopeTahun) return false;
      if (filterKelasRekap !== 'ALL' && String(r.kelas || '').trim() !== filterKelasRekap) return false;
      return true;
    });
  }, [rows, scopeSemester, scopeTahun, filterKelasRekap]);

  const studentAggregates = useMemo<StudentAttitudeAggregate[]>(() => {
    const nilaiIndex = new Map<string, BaseRecord[]>();
    for (const nr of nilaiRows) {
      if (scopeSemester !== 'ALL' && nr.semester && String(nr.semester) !== scopeSemester) continue;
      if (scopeTahun !== 'ALL' && nr.tahun_pelajaran && String(nr.tahun_pelajaran) !== scopeTahun) continue;
      const key = makeStudentIdentityKey(nr.nis_nisn, nr.nama_siswa, nr.kelas);
      const list = nilaiIndex.get(key) || [];
      list.push(nr);
      nilaiIndex.set(key, list);
    }

    const grouped = new Map<string, BaseRecord[]>();
    for (const obs of scopedObservations) {
      const key = makeStudentIdentityKey(obs.nis_nisn, obs.nama_siswa, obs.kelas);
      const list = grouped.get(key) || [];
      list.push(obs);
      grouped.set(key, list);
    }

    const listOut: StudentAttitudeAggregate[] = [];
    for (const [key, list] of grouped.entries()) {
      const sorted = [...list].sort((a, b) =>
        String(b.tanggal || b.created_at || '').localeCompare(String(a.tanggal || a.created_at || ''))
      );
      const latest = sorted[0];
      const scores = list.map((o) => Number(o.skor_sikap)).filter((n) => Number.isFinite(n));
      const rataSkor =
        scores.length > 0 ? Math.round(scores.reduce((acc, s) => acc + s, 0) / scores.length) : 80;
      const positifCount = list.filter((o) =>
        String(o.kategori_observasi || '').toLowerCase().includes('positif') ||
        String(o.kategori_observasi || '').toLowerCase().includes('baik')
      ).length;
      const pembinaanCount = list.filter((o) =>
        String(o.kategori_observasi || '').toLowerCase().includes('pembinaan')
      ).length;

      const dimCounts = new Map<string, number>();
      list.forEach((o) => {
        const d = String(o.dimensi_sikap || 'Berakhlak Mulia').trim();
        dimCounts.set(d, (dimCounts.get(d) || 0) + 1);
      });
      const dimensiDominan = Array.from(dimCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

      listOut.push({
        key,
        nis_nisn: String(latest.nis_nisn || '-'),
        nama_siswa: String(latest.nama_siswa || 'Peserta Didik'),
        kelas: String(latest.kelas || '-'),
        totalObservasi: list.length,
        positifCount,
        pembinaanCount,
        rataSkor,
        predikatSikap: getAttitudePredikat(rataSkor),
        dimensiDominan,
        latestDate: String(latest.tanggal || '-'),
        latestNote: String(latest.catatan_observasi || '-'),
        matchedNilaiRows: nilaiIndex.get(key) || [],
      });
    }

    return listOut.sort((a, b) => a.kelas.localeCompare(b.kelas, 'id') || a.nama_siswa.localeCompare(b.nama_siswa, 'id'));
  }, [scopedObservations, nilaiRows, scopeSemester, scopeTahun]);

  const kpiStats = useMemo(() => {
    const totalObs = scopedObservations.length;
    const totalStudents = studentAggregates.length;
    const avgScore =
      totalStudents > 0
        ? Math.round(studentAggregates.reduce((acc, s) => acc + s.rataSkor, 0) / totalStudents)
        : 0;
    const needGuidance = scopedObservations.filter((o) =>
      String(o.kategori_observasi || '').toLowerCase().includes('pembinaan')
    ).length;

    const matchedStudents = studentAggregates.filter((s) => s.matchedNilaiRows.length > 0).length;
    const unlinkedStudents = totalStudents - matchedStudents;

    return {
      totalObs,
      totalStudents,
      avgScore,
      needGuidance,
      matchedStudents,
      unlinkedStudents,
    };
  }, [scopedObservations, studentAggregates]);

  const distributionData = useMemo(() => {
    let sb = 0;
    let b = 0;
    let c = 0;
    let k = 0;
    for (const s of studentAggregates) {
      if (s.rataSkor >= 90) sb++;
      else if (s.rataSkor >= 75) b++;
      else if (s.rataSkor >= 61) c++;
      else k++;
    }
    return [
      { label: 'SB (90–100)', jumlah: sb, color: '#15803D' },
      { label: 'B (75–89)', jumlah: b, color: '#22C55E' },
      { label: 'C (61–74)', jumlah: c, color: '#84CC16' },
      { label: 'K (<61)', jumlah: k, color: '#D97706' },
    ];
  }, [studentAggregates]);

  const rekapKelasOptions = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      const k = String(r.kelas || '').trim();
      if (k) set.add(k);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [rows]);

  async function handleIntegrateToNilai() {
    if (studentAggregates.length === 0) {
      onToast?.('error', 'Belum ada data observasi sikap pada periode ini untuk diintegrasikan.');
      return;
    }

    const targetSemester = scopeSemester === 'ALL' ? docMeta.semester : scopeSemester;
    const targetTahun = scopeTahun === 'ALL' ? docMeta.tahunPelajaran : scopeTahun;

    setIntegrating(true);
    let updatedCount = 0;
    let createdCount = 0;

    try {
      for (const agg of studentAggregates) {
        if (agg.matchedNilaiRows.length > 0) {
          for (const target of agg.matchedNilaiRows) {
            await updateSheetRecord('NILAI', target.id, user, {
              ...target,
              nilai_sikap: agg.rataSkor,
              bobot_sikap: bobotSikap,
              predikat_sikap: agg.predikatSikap,
              deskripsi_capaian: '',
            });
            updatedCount++;
          }
        } else if (createIfMissing) {
          await createSheetRecord('NILAI', user, {
            nis_nisn: agg.nis_nisn,
            nama_siswa: agg.nama_siswa,
            kelas: agg.kelas,
            materi_tp: `Rekap Terpadu Sikap & Nilai PAI (${targetSemester})`,
            nilai_formatif: agg.rataSkor,
            nilai_sumatif: agg.rataSkor,
            nilai_praktik: agg.rataSkor,
            nilai_proyek: agg.rataSkor,
            nilai_sikap: agg.rataSkor,
            bobot_sikap: bobotSikap,
            predikat_sikap: agg.predikatSikap,
            semester: targetSemester,
            tahun_pelajaran: targetTahun,
          });
          createdCount++;
        }
      }

      await loadReferenceData();
      onRecordsChanged?.();

      if (updatedCount === 0 && createdCount === 0) {
        onToast?.(
          'error',
          'Tidak ada entri Pengolahan Nilai yang cocok. Centang opsi buat entri baru atau tambah nilai akademik terlebih dahulu.'
        );
      } else {
        const parts: string[] = [];
        if (updatedCount > 0) parts.push(`${updatedCount} data nilai akhir diperbarui`);
        if (createdCount > 0) parts.push(`${createdCount} data nilai baru ditambahkan`);
        onToast?.(
          'success',
          `Integrasi Penilaian Sikap selesai (bobot ${bobotSikap}%): ${parts.join(' dan ')} di Pengolahan Nilai.`
        );
      }
    } catch (err: any) {
      onToast?.('error', extractDisplayError(err, 'Gagal mengintegrasikan nilai sikap ke Pengolahan Nilai.'));
    } finally {
      setIntegrating(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Quick Daily Observation Form */}
      <form
        onSubmit={handleSaveDailyObservation}
        className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2F0E5] pb-3.5">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]">
              <HeartHandshake className="h-4 w-4" />
              <span>Jurnal Observasi Perilaku Harian PAI</span>
            </div>
            <h3 className="text-sm font-bold text-[#0F2417] mt-0.5">
              Catat Observasi Sikap Siswa Hari Ini
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-[#4A6B56]">Tanggal:</label>
            <input
              type="date"
              required
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-2.5 py-1.5 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>
        </div>

        {/* One-click Behavior Presets */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-[#4A6B56]">
            Template Observasi Cepat (Klik untuk mengisi otomatis):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  preset.kategori.includes('Pembinaan')
                    ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D] hover:bg-[#DCFCE7]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Pilih dari Data Siswa ({students.length})
            </label>
            <div className="flex gap-1.5">
              <select
                aria-label="Filter kelas siswa"
                value={selectedKelasForm}
                onChange={(e) => {
                  setSelectedKelasForm(e.target.value);
                  setSelectedStudentId('');
                  if (e.target.value) setManualKelas(e.target.value);
                }}
                className="w-28 rounded-lg border border-[#CBE3D0] bg-white px-2 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="">Semua</option>
                {kelasFormOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <select
                aria-label="Pilih siswa untuk dinilai sikapnya"
                value={selectedStudentId}
                onChange={(e) => handleSelectStudent(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-[#CBE3D0] bg-white px-2 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="">-- Input Manual --</option>
                {filteredStudentsForForm.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nama_siswa} ({s.kelas})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Nama Siswa <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={manualNama}
              onChange={(e) => setManualNama(e.target.value)}
              placeholder="Nama lengkap siswa"
              className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                Kelas <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={manualKelas}
                onChange={(e) => setManualKelas(e.target.value)}
                placeholder="X TKJ 1"
                className="w-full rounded-lg border border-[#CBE3D0] px-2.5 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIS / NISN</label>
              <input
                type="text"
                value={manualNis}
                onChange={(e) => setManualNis(e.target.value)}
                placeholder="20261001"
                className="w-full rounded-lg border border-[#CBE3D0] px-2.5 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kategori</label>
              <select
                value={kategoriObservasi}
                onChange={(e) => setKategoriObservasi(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-2 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                <option value="Perilaku Positif (+)">Positif (+)</option>
                <option value="Konsisten Baik">Konsisten Baik</option>
                <option value="Perlu Pembinaan (-)">Pembinaan (-)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Skor</label>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={skorSikap}
                onChange={(e) => setSkorSikap(Number(e.target.value))}
                className="w-full rounded-lg border border-[#CBE3D0] px-2 py-2 text-center text-xs font-mono-num font-bold text-[#14532D] focus:border-[#15803D] focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-4">
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">Dimensi Sikap PAI</label>
            <select
              value={dimensiSikap}
              onChange={(e) => setDimensiSikap(e.target.value)}
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            >
              {DIMENSI_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-4">
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Catatan Observasi Harian <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={catatanObservasi}
              onChange={(e) => setCatatanObservasi(e.target.value)}
              placeholder="Tuliskan perilaku konkret yang teramati hari ini..."
              className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">Tindak Lanjut</label>
            <input
              type="text"
              value={tindakLanjut}
              onChange={(e) => setTindakLanjut(e.target.value)}
              placeholder="Apresiasi / Pembinaan"
              className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>
          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={savingObs}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {savingObs ? 'Menyimpan...' : 'Simpan Observasi'}
            </button>
          </div>
        </div>
      </form>

      {/* Summary & Integration Section */}
      <section className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]">
              <ClipboardCheck className="h-4 w-4" />
              <span>Rekapitulasi &amp; Integrasi Nilai Akhir</span>
            </div>
            <h3 className="text-base font-bold text-[#0F2417] mt-0.5">
              Akumulasi Skor Sikap &amp; Sinkronisasi ke Pengolahan Nilai
            </h3>
            <p className="text-xs text-[#4A6B56]">
              Hitung rata-rata observasi perilaku harian per siswa dan integrasikan bobot sikap ke rekap nilai akhir semester.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Filter semester penilaian sikap"
              value={scopeSemester}
              onChange={(e) => setScopeSemester(e.target.value)}
              className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            >
              <option value="ALL">Semua Semester</option>
              {SEMESTER_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  Semester {s}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter tahun pelajaran penilaian sikap"
              value={scopeTahun}
              onChange={(e) => setScopeTahun(e.target.value)}
              className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            >
              <option value="ALL">Semua TP</option>
              {TAHUN_PELAJARAN_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  TP {t}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter kelas rekap sikap"
              value={filterKelasRekap}
              onChange={(e) => setFilterKelasRekap(e.target.value)}
              className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-2 text-xs font-medium text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            >
              <option value="ALL">Semua Kelas</option>
              {rekapKelasOptions.map((k) => (
                <option key={k} value={k}>
                  Kelas {k}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadReferenceData}
              disabled={loadingRefs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRefs ? 'animate-spin' : ''}`} />
              Segarkan
            </button>
          </div>
        </div>

        {/* 4 KPI Cards & Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Observasi Harian</span>
                <ClipboardCheck className="h-3.5 w-3.5 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#0F2417]">{kpiStats.totalObs}</p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">Catatan perilaku tercatat</p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Siswa Teramati</span>
                <Users className="h-3.5 w-3.5 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#14532D]">{kpiStats.totalStudents}</p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">
                {kpiStats.matchedStudents} cocok di Nilai
              </p>
            </div>

            <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Rata-Rata Sikap</span>
                <Award className="h-3.5 w-3.5 text-[#15803D]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold font-mono-num text-[#0F2417]">{kpiStats.avgScore}</p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">
                {kpiStats.totalStudents > 0 ? getAttitudePredikat(kpiStats.avgScore) : '-'}
              </p>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                kpiStats.needGuidance > 0
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-[#CBE3D0] bg-[#EAF5EC]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A6B56]">
                <span>Perlu Pembinaan</span>
                <AlertTriangle
                  className={`h-3.5 w-3.5 ${
                    kpiStats.needGuidance > 0 ? 'text-amber-700' : 'text-[#15803D]'
                  }`}
                />
              </div>
              <p
                className={`mt-1.5 text-2xl font-bold font-mono-num ${
                  kpiStats.needGuidance > 0 ? 'text-amber-800' : 'text-[#14532D]'
                }`}
              >
                {kpiStats.needGuidance}
              </p>
              <p className="mt-0.5 text-[11px] text-[#4A6B56]">Catatan pembinaan adab</p>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <p className="text-xs font-bold text-[#14532D]">Sebaran Predikat Sikap Siswa</p>
              <span className="text-[11px] text-[#4A6B56]">{kpiStats.totalStudents} siswa</span>
            </div>
            {kpiStats.totalStudents === 0 ? (
              <div className="h-[100px] flex items-center justify-center text-xs text-[#5D8269]">
                Grafik muncul setelah observasi perilaku siswa dicatat.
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

        {/* Integration Action Bar */}
        <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[#14532D]">
              <Link2 className="h-4 w-4 text-[#15803D]" />
              <span>Integrasi ke Rekap Nilai Akhir (Pengolahan Nilai)</span>
            </div>
            <p className="text-xs text-[#365441]">
              Rumus otomatis: <strong>Nilai Akhir = Akademik ({100 - bobotSikap}%) + Nilai Sikap ({bobotSikap}%)</strong>.{' '}
              {studentAggregates.length > 0 && (
                <span>
                  Saat ini {kpiStats.matchedStudents} siswa sudah memiliki data nilai akademik dan{' '}
                  {kpiStats.unlinkedStudents} siswa belum memiliki entri Pengolahan Nilai.
                </span>
              )}
            </p>
            <label className="inline-flex items-center gap-2 pt-1 text-[11px] font-medium text-[#1E462B] cursor-pointer">
              <input
                type="checkbox"
                checked={createIfMissing}
                onChange={(e) => setCreateIfMissing(e.target.checked)}
                className="rounded border-[#CBE3D0] text-[#15803D] focus:ring-[#15803D]"
              />
              Buat entri baru di Pengolahan Nilai bagi siswa yang belum memiliki data nilai semester ini
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs">
              <span className="font-semibold text-[#1E462B]">Bobot Sikap:</span>
              <select
                aria-label="Bobot nilai sikap dalam nilai akhir"
                value={bobotSikap}
                onChange={(e) => setBobotSikap(Number(e.target.value))}
                className="font-mono-num font-bold text-[#14532D] bg-transparent focus:outline-none"
              >
                {[10, 15, 20, 25, 30].map((b) => (
                  <option key={b} value={b}>
                    {b}%
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={studentAggregates.length === 0 || integrating}
              onClick={handleIntegrateToNilai}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {integrating ? 'Mengintegrasikan...' : 'Integrasikan ke Rekap Nilai Akhir'}
            </button>

            {onOpenNilaiModule && (
              <button
                type="button"
                onClick={onOpenNilaiModule}
                className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
              >
                Buka Pengolahan Nilai
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Aggregated Student Attitude Table */}
        {studentAggregates.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-[#CBE3D0]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D]">
                  <th className="px-4 py-3 font-semibold">Nama Siswa &amp; NIS</th>
                  <th className="px-3 py-3 font-semibold">Kelas</th>
                  <th className="px-3 py-3 font-semibold text-center">Observasi (+ / -)</th>
                  <th className="px-3 py-3 font-semibold">Dimensi Dominan</th>
                  <th className="px-3 py-3 font-semibold text-right">Rata-Rata Sikap</th>
                  <th className="px-3 py-3 font-semibold">Predikat</th>
                  <th className="px-4 py-3 font-semibold text-right">Integrasi Nilai Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2F0E5]">
                {studentAggregates.map((agg) => {
                  const syncedRow = agg.matchedNilaiRows.find(
                    (r) => r.nilai_sikap !== undefined && r.nilai_sikap !== ''
                  );
                  return (
                    <tr key={agg.key} className="hover:bg-[#F7FCF8] align-top">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-[#0F2417]">{agg.nama_siswa}</p>
                        <p className="text-[11px] font-mono-num text-[#4A6B56]">
                          NIS: {agg.nis_nisn} · Terbaru {agg.latestDate}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-[#1E462B] whitespace-nowrap">{agg.kelas}</td>
                      <td className="px-3 py-2.5 text-center font-mono-num whitespace-nowrap">
                        <span className="font-semibold text-[#15803D]">{agg.positifCount}+</span>
                        {' / '}
                        <span className={agg.pembinaanCount > 0 ? 'font-semibold text-amber-700' : 'text-slate-500'}>
                          {agg.pembinaanCount}-
                        </span>
                        <span className="block text-[10px] text-[#4A6B56]">({agg.totalObservasi} catatan)</span>
                      </td>
                      <td className="px-3 py-2.5 text-[#365441] max-w-[220px]">
                        <p className="font-medium truncate" title={agg.dimensiDominan}>
                          {agg.dimensiDominan}
                        </p>
                        <p className="text-[11px] text-[#4A6B56] truncate" title={agg.latestNote}>
                          {agg.latestNote}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#14532D]">
                        {agg.rataSkor}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${
                            agg.rataSkor >= 75
                              ? 'border-[#CBE3D0] bg-[#EAF5EC] text-[#14532D]'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {agg.predikatSikap}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {syncedRow ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Terintegrasi (Nilai Akhir: {syncedRow.nilai_akhir})
                          </span>
                        ) : agg.matchedNilaiRows.length > 0 ? (
                          <span className="text-[11px] font-medium text-amber-700">
                            Siap diperbarui ({agg.matchedNilaiRows.length} entri)
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">Belum ada di Pengolahan Nilai</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
