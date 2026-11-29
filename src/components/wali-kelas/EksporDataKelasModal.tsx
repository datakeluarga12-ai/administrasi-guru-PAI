import React, { useMemo, useState } from 'react';
import { Check, FileDown, X } from 'lucide-react';
import { BaseRecord, WaliKelasRecord } from '../../types/administrasi';
import {
  exportWaliKelasMonthlyPdf,
  OfficialDocMeta,
  WaliKelasMonthlyNilaiRow,
  WaliKelasMonthlyPresensiRow,
} from '../../utils/exportUtils';

interface EksporDataKelasModalProps {
  open: boolean;
  onClose: () => void;
  kelas: string;
  semester: string;
  tahunPelajaran: string;
  kkmDefault: number;
  docMeta: OfficialDocMeta;
  dataKelasForm: Record<string, any>;
  students: BaseRecord[];
  presensiRows: BaseRecord[];
  nilaiRows: BaseRecord[];
  sikapRows: BaseRecord[];
  waliItems: WaliKelasRecord[];
  onExportSuccess?: (message: string) => void;
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function makeStudentKey(nis: unknown, nama: unknown): string {
  const cleanNis = String(nis || '').trim();
  if (cleanNis && cleanNis !== '-') return `nis:${cleanNis.toLowerCase()}`;
  return `nama:${String(nama || '').trim().toLowerCase()}`;
}

function formatMonthLabel(monthValue: string): string {
  const match = monthValue.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthValue || 'Bulan Berjalan';
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  return `${MONTH_NAMES_ID[monthIdx]} ${year}`;
}

function matchesMonthPrefix(dateValue: unknown, monthYm: string): boolean {
  const s = String(dateValue || '').trim();
  if (!s) return false;
  return s.startsWith(monthYm);
}

export const EksporDataKelasModal: React.FC<EksporDataKelasModalProps> = ({
  open,
  onClose,
  kelas,
  semester,
  tahunPelajaran,
  kkmDefault,
  docMeta,
  dataKelasForm,
  students,
  presensiRows,
  nilaiRows,
  sikapRows,
  waliItems,
  onExportSuccess,
}) => {
  const now = new Date();
  const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const defaultToday = now.toISOString().slice(0, 10);

  const [periodMode, setPeriodMode] = useState<'monthly' | 'semester'>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultYm);
  const [tanggalLaporan, setTanggalLaporan] = useState<string>(defaultToday);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [sections, setSections] = useState({
    identitasKelas: true,
    rekapPresensi: true,
    rekapNilai: true,
    pembinaanBulanan: true,
    catatanWali: false,
  });
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const periodLabel = useMemo(
    () => (periodMode === 'monthly' ? formatMonthLabel(selectedMonth) : `Semester ${semester} (${tahunPelajaran})`),
    [periodMode, selectedMonth, semester, tahunPelajaran]
  );

  const periodSlug = useMemo(
    () => (periodMode === 'monthly' ? selectedMonth : `Semester_${semester}_${tahunPelajaran}`),
    [periodMode, selectedMonth, semester, tahunPelajaran]
  );

  // Compute attendance rows matching period
  const presensiResult = useMemo(() => {
    const map = new Map<
      string,
      { nis_nisn: string; nama_siswa: string; hadir: number; sakit: number; izin: number; alpa: number }
    >();

    for (const st of students) {
      const key = makeStudentKey(st.nis_nisn, st.nama_siswa);
      if (!key || key === 'nama:') continue;
      map.set(key, {
        nis_nisn: String(st.nis_nisn || '-'),
        nama_siswa: String(st.nama_siswa || '-'),
        hadir: 0,
        sakit: 0,
        izin: 0,
        alpa: 0,
      });
    }

    const filteredLogs = presensiRows.filter((p) => {
      if (periodMode === 'monthly') {
        return matchesMonthPrefix(p.tanggal, selectedMonth);
      }
      return !p.semester || String(p.semester).toLowerCase() === semester.toLowerCase();
    });

    for (const p of filteredLogs) {
      const key = makeStudentKey(p.nis_nisn, p.nama_siswa);
      if (!key || key === 'nama:') continue;
      if (!map.has(key)) {
        map.set(key, {
          nis_nisn: String(p.nis_nisn || '-'),
          nama_siswa: String(p.nama_siswa || '-'),
          hadir: 0,
          sakit: 0,
          izin: 0,
          alpa: 0,
        });
      }
      const entry = map.get(key)!;
      const st = String(p.status || 'Hadir');
      if (st === 'Hadir') entry.hadir += 1;
      else if (st === 'Sakit') entry.sakit += 1;
      else if (st === 'Izin') entry.izin += 1;
      else if (st === 'Alpa') entry.alpa += 1;
    }

    const rows: WaliKelasMonthlyPresensiRow[] = Array.from(map.values())
      .map((item) => {
        const total = item.hadir + item.sakit + item.izin + item.alpa;
        const pct = total > 0 ? Math.round((item.hadir / total) * 100) : 0;
        const status_kehadiran =
          total === 0
            ? 'Belum Ada Log'
            : pct >= 90
            ? 'Sangat Baik'
            : pct >= 75
            ? 'Perlu Perhatian'
            : 'Pembinaan Khusus';
        return {
          ...item,
          total,
          persentase_teks: total > 0 ? `${pct}%` : '-',
          status_kehadiran,
        };
      })
      .sort((a, b) => a.nama_siswa.localeCompare(b.nama_siswa, 'id-ID'));

    const hadir = rows.reduce((a, r) => a + r.hadir, 0);
    const sakit = rows.reduce((a, r) => a + r.sakit, 0);
    const izin = rows.reduce((a, r) => a + r.izin, 0);
    const alpa = rows.reduce((a, r) => a + r.alpa, 0);
    const total = hadir + sakit + izin + alpa;
    const avgPct = total > 0 ? Math.round((hadir / total) * 100) : 0;

    return {
      logCount: filteredLogs.length,
      rows,
      totals: { hadir, sakit, izin, alpa, total, avgPct },
    };
  }, [students, presensiRows, periodMode, selectedMonth, semester]);

  // Compute grade rows for active semester
  const nilaiResult = useMemo(() => {
    const map = new Map<
      string,
      {
        nis_nisn: string;
        nama_siswa: string;
        formatifList: number[];
        sumatifList: number[];
        praktikList: number[];
        proyekList: number[];
        akhirList: number[];
        sikapList: number[];
      }
    >();

    const ensure = (nis: unknown, nama: unknown) => {
      const key = makeStudentKey(nis, nama);
      if (!key || key === 'nama:') return null;
      if (!map.has(key)) {
        map.set(key, {
          nis_nisn: String(nis || '-'),
          nama_siswa: String(nama || '-'),
          formatifList: [],
          sumatifList: [],
          praktikList: [],
          proyekList: [],
          akhirList: [],
          sikapList: [],
        });
      }
      return map.get(key)!;
    };

    for (const st of students) ensure(st.nis_nisn, st.nama_siswa);

    const semNilai = nilaiRows.filter(
      (n) => !n.semester || String(n.semester).toLowerCase() === semester.toLowerCase()
    );
    const semSikap = sikapRows.filter(
      (s) => !s.semester || String(s.semester).toLowerCase() === semester.toLowerCase()
    );

    for (const n of semNilai) {
      const entry = ensure(n.nis_nisn, n.nama_siswa);
      if (!entry) continue;
      if (Number.isFinite(Number(n.nilai_formatif))) entry.formatifList.push(Number(n.nilai_formatif));
      if (Number.isFinite(Number(n.nilai_sumatif))) entry.sumatifList.push(Number(n.nilai_sumatif));
      if (Number.isFinite(Number(n.nilai_praktik))) entry.praktikList.push(Number(n.nilai_praktik));
      if (Number.isFinite(Number(n.nilai_proyek))) entry.proyekList.push(Number(n.nilai_proyek));
      if (Number.isFinite(Number(n.nilai_akhir))) entry.akhirList.push(Number(n.nilai_akhir));
      if (n.nilai_sikap !== undefined && n.nilai_sikap !== '' && Number.isFinite(Number(n.nilai_sikap))) {
        entry.sikapList.push(Number(n.nilai_sikap));
      }
    }

    for (const s of semSikap) {
      const entry = ensure(s.nis_nisn, s.nama_siswa);
      if (!entry) continue;
      if (Number.isFinite(Number(s.skor_sikap))) entry.sikapList.push(Number(s.skor_sikap));
    }

    const avg = (arr: number[]) =>
      arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null;

    const computed = Array.from(map.values()).map((e) => {
      const avgAkhir = avg(e.akhirList);
      const predikat =
        avgAkhir === null
          ? '-'
          : avgAkhir >= 90
          ? 'A (Sangat Baik)'
          : avgAkhir >= 75
          ? 'B (Baik)'
          : avgAkhir >= 61
          ? 'C (Cukup)'
          : 'D (Perlu Bimbingan)';
      const statusKkm =
        avgAkhir === null ? 'Belum Ada Nilai' : avgAkhir >= kkmDefault ? 'Tuntas' : 'Belum Tuntas';
      return {
        nis_nisn: e.nis_nisn,
        nama_siswa: e.nama_siswa,
        avg_formatif: avg(e.formatifList) ?? '-',
        avg_sumatif: avg(e.sumatifList) ?? '-',
        avg_praktik: avg(e.praktikList) ?? '-',
        avg_proyek: avg(e.proyekList) ?? '-',
        avg_sikap: avg(e.sikapList) ?? '-',
        rata_nilai_akhir_num: avgAkhir,
        rata_nilai_akhir: avgAkhir ?? '-',
        predikat,
        status_kkm: statusKkm,
      };
    });

    computed.sort((a, b) => {
      const va = a.rata_nilai_akhir_num ?? -1;
      const vb = b.rata_nilai_akhir_num ?? -1;
      if (vb !== va) return vb - va;
      return a.nama_siswa.localeCompare(b.nama_siswa, 'id-ID');
    });

    const rows: WaliKelasMonthlyNilaiRow[] = computed.map((r, idx) => ({
      peringkat: r.rata_nilai_akhir_num !== null ? idx + 1 : '-',
      nis_nisn: r.nis_nisn,
      nama_siswa: r.nama_siswa,
      avg_formatif: r.avg_formatif,
      avg_sumatif: r.avg_sumatif,
      avg_praktik: r.avg_praktik,
      avg_proyek: r.avg_proyek,
      avg_sikap: r.avg_sikap,
      rata_nilai_akhir: r.rata_nilai_akhir,
      predikat: r.predikat,
      status_kkm: r.status_kkm,
    }));

    const scored = computed.filter((r) => r.rata_nilai_akhir_num !== null);
    const classAvg =
      scored.length > 0
        ? Math.round(
            (scored.reduce((acc, r) => acc + (r.rata_nilai_akhir_num || 0), 0) / scored.length) * 10
          ) / 10
        : 0;
    const tuntasCount = scored.filter((r) => (r.rata_nilai_akhir_num || 0) >= kkmDefault).length;

    return {
      entryCount: semNilai.length,
      rows,
      summary: { classAvg, tuntasCount, scoredCount: scored.length },
    };
  }, [students, nilaiRows, sikapRows, semester, kkmDefault]);

  // Pembinaan & Catatan Wali filtering
  const pembinaanData = useMemo(() => {
    const filterByPeriod = (items: WaliKelasRecord[]) =>
      periodMode === 'monthly' ? items.filter((r) => matchesMonthPrefix(r.tanggal, selectedMonth)) : items;

    const prestasiRows = filterByPeriod(waliItems.filter((w) => w.modul === 'DATA_PRESTASI')).map((r) => ({
      tanggal: String(r.tanggal || '-'),
      nama_siswa: String(r.nama_siswa || '-'),
      nama_prestasi: String(r.nama_prestasi || '-'),
      tingkat: String(r.tingkat || '-'),
      peringkat: String(r.peringkat || '-'),
    }));

    const pelanggaranRows = filterByPeriod(waliItems.filter((w) => w.modul === 'DATA_PELANGGARAN')).map((r) => ({
      tanggal: String(r.tanggal || '-'),
      nama_siswa: String(r.nama_siswa || '-'),
      jenis_pelanggaran: String(r.jenis_pelanggaran || '-'),
      kategori: String(r.kategori || '-'),
      poin: Number(r.poin) || 0,
      status_tindak_lanjut: String(r.status_tindak_lanjut || '-'),
    }));

    const kasusRows = filterByPeriod(waliItems.filter((w) => w.modul === 'BUKU_KASUS')).map((r) => ({
      tanggal: String(r.tanggal || '-'),
      nama_siswa: String(r.nama_siswa || '-'),
      kategori_kasus: String(r.kategori_kasus || '-'),
      status_penanganan: String(r.status_penanganan || '-'),
      uraian_kasus: String(r.uraian_kasus || '-'),
    }));

    const mutasiRows = filterByPeriod(waliItems.filter((w) => w.modul === 'BUKU_MUTASI')).map((r) => ({
      tanggal: String(r.tanggal || '-'),
      jenis_mutasi: String(r.jenis_mutasi || '-'),
      nama_siswa: String(r.nama_siswa || '-'),
      sekolah_asal_tujuan: String(r.sekolah_asal_tujuan || '-'),
      alasan: String(r.alasan || '-'),
    }));

    const catatanWaliRows = waliItems
      .filter((w) => w.modul === 'CATATAN_WALI_KELAS')
      .map((r) => ({
        nis_nisn: String(r.nis_nisn || '-'),
        nama_siswa: String(r.nama_siswa || '-'),
        status_kenaikan: String(r.status_kenaikan || '-'),
        catatan_wali: String(r.catatan_wali || '-'),
      }))
      .sort((a, b) => a.nama_siswa.localeCompare(b.nama_siswa, 'id-ID'));

    return {
      prestasiRows,
      pelanggaranRows,
      kasusRows,
      mutasiRows,
      catatanWaliRows,
      totalPembinaan: prestasiRows.length + pelanggaranRows.length + kasusRows.length + mutasiRows.length,
    };
  }, [waliItems, periodMode, selectedMonth]);

  if (!open) return null;

  const selectedCount = Object.values(sections).filter(Boolean).length;

  async function handleExportPdf() {
    if (selectedCount === 0) {
      setErrorMsg('Pilih minimal satu bagian laporan untuk diekspor ke PDF.');
      return;
    }
    setExporting(true);
    setErrorMsg('');
    try {
      const maleCount =
        Number(dataKelasForm.jumlah_laki) ||
        students.filter((s) => String(s.jenis_kelamin || '').toLowerCase().startsWith('l')).length;
      const femaleCount =
        Number(dataKelasForm.jumlah_perempuan) ||
        students.filter((s) => String(s.jenis_kelamin || '').toLowerCase().startsWith('p')).length;

      await exportWaliKelasMonthlyPdf(
        {
          kelas,
          bulanLabel: periodLabel,
          bulanSlug: periodSlug,
          tahunPelajaran,
          semester,
          kkmDefault,
          tanggalLaporan,
          waliKelasNama: String(dataKelasForm.nama_wali_kelas || docMeta.namaGuru || ''),
          waliKelasNip: String(dataKelasForm.nip_wali_kelas || docMeta.nipGuru || '-'),
          orientation,
          sections,
          dataKelasInfo: {
            kompetensiKeahlian: String(dataKelasForm.kompetensi_keahlian || ''),
            ruangKelas: String(dataKelasForm.ruang_kelas || ''),
            ketuaKelas: String(dataKelasForm.ketua_kelas || ''),
            jumlahLaki: maleCount,
            jumlahPerempuan: femaleCount,
            totalSiswa: students.length || maleCount + femaleCount,
            targetKehadiran: Number(dataKelasForm.target_kehadiran) || 95,
            mottoKelas: String(dataKelasForm.motto_kelas || ''),
          },
          presensiRows: presensiResult.rows,
          presensiTotals: presensiResult.totals,
          nilaiRows: nilaiResult.rows,
          nilaiSummary: nilaiResult.summary,
          prestasiRows: pembinaanData.prestasiRows,
          pelanggaranRows: pembinaanData.pelanggaranRows,
          kasusRows: pembinaanData.kasusRows,
          mutasiRows: pembinaanData.mutasiRows,
          catatanWaliRows: pembinaanData.catatanWaliRows,
        },
        docMeta
      );

      onExportSuccess?.(`Laporan PDF kelas ${kelas} (${periodLabel}) berhasil diunduh.`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF laporan kelas.');
    } finally {
      setExporting(false);
    }
  }

  function toggleSection(key: keyof typeof sections) {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#CBE3D0] bg-white shadow-xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#DCEEE0] bg-[#F7FBF8] px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <FileDown className="h-4 w-4 text-[#16A34A]" />
              Ekspor Data Kelas (Laporan Bulanan PDF)
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Kelas {kelas} · Semester {semester} · Tahun Pelajaran {tahunPelajaran}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog ekspor"
            className="rounded-lg p-1.5 text-[#4A6B56] hover:bg-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="overflow-y-auto p-5 space-y-5">
          {/* Periode & Orientasi */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#14532D]">Cakupan Periode Laporan</label>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#EAF5EC] p-1">
                <button
                  type="button"
                  onClick={() => setPeriodMode('monthly')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    periodMode === 'monthly'
                      ? 'bg-white text-[#14532D] shadow-xs'
                      : 'text-[#4A6B56] hover:text-[#14532D]'
                  }`}
                >
                  Per Bulan
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodMode('semester')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    periodMode === 'semester'
                      ? 'bg-white text-[#14532D] shadow-xs'
                      : 'text-[#4A6B56] hover:text-[#14532D]'
                  }`}
                >
                  Satu Semester
                </button>
              </div>
              {periodMode === 'monthly' && (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-mono-num text-[#0F2417]"
                />
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#14532D]">Tanggal Pengesahan &amp; Tata Letak</label>
              <input
                type="date"
                value={tanggalLaporan}
                onChange={(e) => setTanggalLaporan(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-mono-num text-[#0F2417]"
              />
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#EAF5EC] p-1">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    orientation === 'portrait'
                      ? 'bg-white text-[#14532D] shadow-xs'
                      : 'text-[#4A6B56] hover:text-[#14532D]'
                  }`}
                >
                  Portrait (A4)
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    orientation === 'landscape'
                      ? 'bg-white text-[#14532D] shadow-xs'
                      : 'text-[#4A6B56] hover:text-[#14532D]'
                  }`}
                >
                  Landscape (A4)
                </button>
              </div>
            </div>
          </div>

          {/* Live Data Preview Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3 py-2.5">
              <div className="text-[11px] text-[#4A6B56]">Siswa Kelas</div>
              <div className="text-base font-bold font-mono-num text-[#14532D] mt-0.5">{students.length}</div>
            </div>
            <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3 py-2.5">
              <div className="text-[11px] text-[#4A6B56]">Log Presensi</div>
              <div className="text-base font-bold font-mono-num text-[#16A34A] mt-0.5">
                {presensiResult.logCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3 py-2.5">
              <div className="text-[11px] text-[#4A6B56]">Entri Nilai</div>
              <div className="text-base font-bold font-mono-num text-[#14532D] mt-0.5">
                {nilaiResult.entryCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3 py-2.5">
              <div className="text-[11px] text-[#4A6B56]">Catatan Pembinaan</div>
              <div className="text-base font-bold font-mono-num text-amber-700 mt-0.5">
                {pembinaanData.totalPembinaan}
              </div>
            </div>
          </div>

          {/* Sections Checklist */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#14532D]">
              Komponen Dokumen yang Disertakan ({selectedCount} dipilih)
            </label>
            <div className="divide-y divide-[#DCEEE0] rounded-xl border border-[#CBE3D0] bg-white">
              {[
                {
                  key: 'identitasKelas' as const,
                  title: 'Identitas & Ringkasan Kelas',
                  desc: `Profil wali kelas ${kelas}, komposisi siswa L/P, dan statistik kehadiran serta nilai.`,
                },
                {
                  key: 'rekapPresensi' as const,
                  title: 'Rekapitulasi Presensi Kelas',
                  desc: `${presensiResult.rows.length} siswa · ${presensiResult.logCount} catatan kehadiran (${periodLabel}).`,
                },
                {
                  key: 'rekapNilai' as const,
                  title: 'Rekapitulasi Nilai & Ketuntasan KKM',
                  desc: `Nilai Formatif, Sumatif, Praktik, Proyek, Sikap, Nilai Akhir, dan peringkat (KKM ${kkmDefault}).`,
                },
                {
                  key: 'pembinaanBulanan' as const,
                  title: 'Laporan Prestasi, Pelanggaran, Buku Kasus & Mutasi',
                  desc: `${pembinaanData.prestasiRows.length} prestasi · ${pembinaanData.pelanggaranRows.length} pelanggaran · ${pembinaanData.kasusRows.length} kasus · ${pembinaanData.mutasiRows.length} mutasi (${periodLabel}).`,
                },
                {
                  key: 'catatanWali' as const,
                  title: 'Catatan Wali Kelas (Rapor)',
                  desc: `${pembinaanData.catatanWaliRows.length} catatan deskriptif siswa untuk laporan akhir semester.`,
                },
              ].map((item) => {
                const checked = sections[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleSection(item.key)}
                    className="w-full flex items-start gap-3 px-3.5 py-3 text-left hover:bg-[#F7FBF8] transition-colors"
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? 'border-[#16A34A] bg-[#16A34A] text-white'
                          : 'border-[#9AC9A6] bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F2417]">{item.title}</div>
                      <div className="text-[11px] text-[#4A6B56] mt-0.5">{item.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCEEE0] bg-[#F7FBF8] px-5 py-3">
          <div className="text-[11px] text-[#4A6B56]">
            Format A4 {orientation === 'landscape' ? 'Landscape' : 'Portrait'} · Kop Sekolah &amp; Tanda Tangan Resmi
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#CBE3D0] bg-white px-4 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={exporting || selectedCount === 0}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              {exporting ? 'Menyusun PDF...' : 'Unduh Laporan PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
