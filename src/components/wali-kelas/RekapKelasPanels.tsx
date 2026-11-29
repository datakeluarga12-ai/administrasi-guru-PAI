import React, { useMemo, useState } from 'react';
import { Award, FileDown, FileSpreadsheet, Printer, Search, UserCheck } from 'lucide-react';
import { AuthUser, BaseRecord, FieldDef } from '../../types/administrasi';
import {
  buildTableHtmlForRecords,
  exportRowsToCsv,
  exportRowsToExcel,
  exportWaliKelasMonthlyPdf,
  OfficialDocMeta,
} from '../../utils/exportUtils';
import { PrintPreviewModal } from '../PrintPreviewModal';

function makeStudentKey(nis: unknown, nama: unknown): string {
  const cleanNis = String(nis || '').trim();
  if (cleanNis && cleanNis !== '-') return `nis:${cleanNis.toLowerCase()}`;
  return `nama:${String(nama || '').trim().toLowerCase()}`;
}

// ---------------------------------------------------------------------------
// 1. REKAP PRESENSI KELAS
// ---------------------------------------------------------------------------

interface RekapPresensiKelasPanelProps {
  user: AuthUser;
  kelas: string;
  semester: string;
  tahunPelajaran: string;
  docMeta: OfficialDocMeta;
  students: BaseRecord[];
  presensiRows: BaseRecord[];
  onDocMetaChanged?: () => void;
}

const PRESENSI_REKAP_FIELDS: FieldDef[] = [
  { key: 'nis_nisn', label: 'NIS / NISN', type: 'text', numeric: true },
  { key: 'nama_siswa', label: 'Nama Siswa', type: 'text' },
  { key: 'hadir', label: 'Hadir', type: 'number', numeric: true },
  { key: 'sakit', label: 'Sakit', type: 'number', numeric: true },
  { key: 'izin', label: 'Izin', type: 'number', numeric: true },
  { key: 'alpa', label: 'Alpa', type: 'number', numeric: true },
  { key: 'total', label: 'Total Pertemuan', type: 'number', numeric: true },
  { key: 'persentase_teks', label: '% Kehadiran', type: 'text', numeric: true },
  { key: 'status_kehadiran', label: 'Status', type: 'text' },
];

export const RekapPresensiKelasPanel: React.FC<RekapPresensiKelasPanelProps> = ({
  user,
  kelas,
  semester,
  tahunPelajaran,
  docMeta,
  students,
  presensiRows,
  onDocMetaChanged,
}) => {
  const [search, setSearch] = useState('');
  const [filterSemester, setFilterSemester] = useState<'active' | 'all'>('active');
  const [printOpen, setPrintOpen] = useState(false);

  const aggregated = useMemo(() => {
    const map = new Map<
      string,
      {
        nis_nisn: string;
        nama_siswa: string;
        hadir: number;
        sakit: number;
        izin: number;
        alpa: number;
      }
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
      if (filterSemester === 'active') {
        if (p.semester && String(p.semester).toLowerCase() !== semester.toLowerCase()) return false;
      }
      return true;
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

    return Array.from(map.values())
      .map((item) => {
        const total = item.hadir + item.sakit + item.izin + item.alpa;
        const pct = total > 0 ? Math.round((item.hadir / total) * 100) : 100;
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
          persentase: total > 0 ? pct : null,
          persentase_teks: total > 0 ? `${pct}%` : '-',
          status_kehadiran,
        };
      })
      .sort((a, b) => a.nama_siswa.localeCompare(b.nama_siswa, 'id-ID'));
  }, [students, presensiRows, filterSemester, semester]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return aggregated;
    return aggregated.filter(
      (r) => r.nama_siswa.toLowerCase().includes(q) || r.nis_nisn.toLowerCase().includes(q)
    );
  }, [aggregated, search]);

  const classTotals = useMemo(() => {
    const hadir = aggregated.reduce((acc, r) => acc + r.hadir, 0);
    const sakit = aggregated.reduce((acc, r) => acc + r.sakit, 0);
    const izin = aggregated.reduce((acc, r) => acc + r.izin, 0);
    const alpa = aggregated.reduce((acc, r) => acc + r.alpa, 0);
    const total = hadir + sakit + izin + alpa;
    const avgPct = total > 0 ? Math.round((hadir / total) * 100) : 0;
    return { hadir, sakit, izin, alpa, total, avgPct };
  }, [aggregated]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#16A34A]" />
              Rekapitulasi Presensi Kelas — {kelas}
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Dihitung otomatis dari catatan Presensi siswa kelas {kelas} ({semester} {tahunPelajaran}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value === 'all' ? 'all' : 'active')}
              className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs text-[#0F2417]"
            >
              <option value="active">Semester {semester}</option>
              <option value="all">Semua Semester</option>
            </select>
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  `Rekap_Presensi_${kelas.replace(/\s+/g, '_')}.xlsx`,
                  `Rekap Presensi Kelas ${kelas}`,
                  PRESENSI_REKAP_FIELDS,
                  visibleRows,
                  docMeta
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              Excel
            </button>
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(`Rekap_Presensi_${kelas.replace(/\s+/g, '_')}.csv`, PRESENSI_REKAP_FIELDS, visibleRows)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() =>
                void exportWaliKelasMonthlyPdf(
                  {
                    kelas,
                    bulanLabel: filterSemester === 'all' ? 'Semua Semester' : `Semester ${semester}`,
                    bulanSlug: `Rekap_Presensi_${filterSemester === 'all' ? 'Semua' : semester}`,
                    tahunPelajaran,
                    semester,
                    kkmDefault: 75,
                    tanggalLaporan: new Date().toISOString().slice(0, 10),
                    waliKelasNama: docMeta.namaGuru,
                    waliKelasNip: docMeta.nipGuru,
                    orientation: 'portrait',
                    sections: {
                      identitasKelas: false,
                      rekapPresensi: true,
                      rekapNilai: false,
                      pembinaanBulanan: false,
                      catatanWali: false,
                    },
                    dataKelasInfo: {
                      kompetensiKeahlian: '',
                      ruangKelas: '',
                      ketuaKelas: '',
                      jumlahLaki: 0,
                      jumlahPerempuan: 0,
                      totalSiswa: students.length,
                      targetKehadiran: 95,
                      mottoKelas: '',
                    },
                    presensiRows: visibleRows,
                    presensiTotals: classTotals,
                    nilaiRows: [],
                    nilaiSummary: { classAvg: 0, tuntasCount: 0, scoredCount: 0 },
                    prestasiRows: [],
                    pelanggaranRows: [],
                    kasusRows: [],
                    mutasiRows: [],
                    catatanWaliRows: [],
                  },
                  docMeta
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              <FileDown className="h-3.5 w-3.5 text-[#14532D]" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D]"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Rekap
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Hadir</div>
            <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
              {classTotals.total > 0 ? `${classTotals.avgPct}%` : '-'}
            </div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Hadir</div>
            <div className="text-lg font-bold font-mono-num text-emerald-700 mt-0.5">{classTotals.hadir}</div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Sakit</div>
            <div className="text-lg font-bold font-mono-num text-amber-700 mt-0.5">{classTotals.sakit}</div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Izin</div>
            <div className="text-lg font-bold font-mono-num text-sky-700 mt-0.5">{classTotals.izin}</div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Alpa</div>
            <div className="text-lg font-bold font-mono-num text-red-600 mt-0.5">{classTotals.alpa}</div>
          </div>
        </div>

        <div className="relative max-w-xs">
          <Search className="h-3.5 w-3.5 text-[#4A6B56] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau NIS siswa..."
            className="w-full rounded-lg border border-[#CBE3D0] pl-8 pr-3 py-1.5 text-xs text-[#0F2417]"
          />
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#EAF5EC] text-[#14532D]">
              <tr>
                <th className="px-3 py-2.5 font-semibold w-10 text-center">No</th>
                <th className="px-3 py-2.5 font-semibold">NIS / NISN</th>
                <th className="px-3 py-2.5 font-semibold">Nama Siswa</th>
                <th className="px-3 py-2.5 font-semibold text-center">Hadir</th>
                <th className="px-3 py-2.5 font-semibold text-center">Sakit</th>
                <th className="px-3 py-2.5 font-semibold text-center">Izin</th>
                <th className="px-3 py-2.5 font-semibold text-center">Alpa</th>
                <th className="px-3 py-2.5 font-semibold text-center">Total</th>
                <th className="px-3 py-2.5 font-semibold text-center">% Hadir</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCEEE0] bg-white">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-[#4A6B56]">
                    Belum ada data siswa atau presensi untuk kelas {kelas}.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r, idx) => (
                  <tr key={`${r.nis_nisn}_${r.nama_siswa}_${idx}`} className="hover:bg-[#F7FBF8]">
                    <td className="px-3 py-2.5 text-center font-mono-num">{idx + 1}</td>
                    <td className="px-3 py-2.5 font-mono-num text-[#4A6B56]">{r.nis_nisn}</td>
                    <td className="px-3 py-2.5 font-semibold text-[#0F2417]">{r.nama_siswa}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num text-emerald-700 font-semibold">{r.hadir}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num text-amber-700">{r.sakit}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num text-sky-700">{r.izin}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num text-red-600 font-semibold">{r.alpa}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num">{r.total}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num font-bold text-[#14532D]">
                      {r.persentase_teks}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`text-xs font-semibold ${
                          r.status_kehadiran === 'Sangat Baik'
                            ? 'text-emerald-700'
                            : r.status_kehadiran === 'Perlu Perhatian'
                            ? 'text-amber-700'
                            : r.status_kehadiran === 'Pembinaan Khusus'
                            ? 'text-red-600'
                            : 'text-[#4A6B56]'
                        }`}
                      >
                        {r.status_kehadiran}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PrintPreviewModal
        open={printOpen}
        title={`Rekapitulasi Presensi Kelas ${kelas}`}
        filename={`Rekap_Presensi_${kelas.replace(/\s+/g, '_')}.docx`}
        bodyHtml={buildTableHtmlForRecords(PRESENSI_REKAP_FIELDS, visibleRows)}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. REKAP NILAI KELAS
// ---------------------------------------------------------------------------

interface RekapNilaiKelasPanelProps {
  user: AuthUser;
  kelas: string;
  semester: string;
  tahunPelajaran: string;
  kkmDefault: number;
  docMeta: OfficialDocMeta;
  students: BaseRecord[];
  nilaiRows: BaseRecord[];
  sikapRows: BaseRecord[];
  onDocMetaChanged?: () => void;
}

const NILAI_REKAP_FIELDS: FieldDef[] = [
  { key: 'peringkat', label: 'Peringkat', type: 'number', numeric: true },
  { key: 'nis_nisn', label: 'NIS / NISN', type: 'text', numeric: true },
  { key: 'nama_siswa', label: 'Nama Siswa', type: 'text' },
  { key: 'avg_formatif', label: 'Formatif', type: 'text', numeric: true },
  { key: 'avg_sumatif', label: 'Sumatif', type: 'text', numeric: true },
  { key: 'avg_praktik', label: 'Praktik', type: 'text', numeric: true },
  { key: 'avg_proyek', label: 'Proyek', type: 'text', numeric: true },
  { key: 'avg_sikap', label: 'Sikap', type: 'text', numeric: true },
  { key: 'rata_nilai_akhir', label: 'Nilai Akhir', type: 'text', numeric: true },
  { key: 'predikat', label: 'Predikat', type: 'text' },
  { key: 'status_kkm', label: 'Ketuntasan', type: 'text' },
];

export const RekapNilaiKelasPanel: React.FC<RekapNilaiKelasPanelProps> = ({
  user,
  kelas,
  semester,
  tahunPelajaran,
  kkmDefault,
  docMeta,
  students,
  nilaiRows,
  sikapRows,
  onDocMetaChanged,
}) => {
  const [search, setSearch] = useState('');
  const [filterSemester, setFilterSemester] = useState<'active' | 'all'>('active');
  const [printOpen, setPrintOpen] = useState(false);

  const aggregated = useMemo(() => {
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

    for (const st of students) {
      ensure(st.nis_nisn, st.nama_siswa);
    }

    const filteredNilai = nilaiRows.filter((n) =>
      filterSemester === 'active'
        ? !n.semester || String(n.semester).toLowerCase() === semester.toLowerCase()
        : true
    );
    const filteredSikap = sikapRows.filter((s) =>
      filterSemester === 'active'
        ? !s.semester || String(s.semester).toLowerCase() === semester.toLowerCase()
        : true
    );

    for (const n of filteredNilai) {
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

    for (const s of filteredSikap) {
      const entry = ensure(s.nis_nisn, s.nama_siswa);
      if (!entry) continue;
      if (Number.isFinite(Number(s.skor_sikap))) entry.sikapList.push(Number(s.skor_sikap));
    }

    const avg = (arr: number[]) =>
      arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null;

    const rawRows = Array.from(map.values()).map((e) => {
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
        avgAkhir === null
          ? 'Belum Ada Nilai'
          : avgAkhir >= kkmDefault
          ? 'Tuntas'
          : 'Belum Tuntas';
      return {
        nis_nisn: e.nis_nisn,
        nama_siswa: e.nama_siswa,
        jumlah_mapel_tp: e.akhirList.length,
        avg_formatif_num: avg(e.formatifList),
        avg_sumatif_num: avg(e.sumatifList),
        avg_praktik_num: avg(e.praktikList),
        avg_proyek_num: avg(e.proyekList),
        avg_sikap_num: avg(e.sikapList),
        rata_nilai_akhir_num: avgAkhir,
        avg_formatif: avg(e.formatifList) ?? '-',
        avg_sumatif: avg(e.sumatifList) ?? '-',
        avg_praktik: avg(e.praktikList) ?? '-',
        avg_proyek: avg(e.proyekList) ?? '-',
        avg_sikap: avg(e.sikapList) ?? '-',
        rata_nilai_akhir: avgAkhir ?? '-',
        predikat,
        status_kkm: statusKkm,
      };
    });

    rawRows.sort((a, b) => {
      const va = a.rata_nilai_akhir_num ?? -1;
      const vb = b.rata_nilai_akhir_num ?? -1;
      if (vb !== va) return vb - va;
      return a.nama_siswa.localeCompare(b.nama_siswa, 'id-ID');
    });

    return rawRows.map((r, idx) => ({
      ...r,
      peringkat: r.rata_nilai_akhir_num !== null ? idx + 1 : '-',
    }));
  }, [students, nilaiRows, sikapRows, filterSemester, semester, kkmDefault]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return aggregated;
    return aggregated.filter(
      (r) => r.nama_siswa.toLowerCase().includes(q) || r.nis_nisn.toLowerCase().includes(q)
    );
  }, [aggregated, search]);

  const summary = useMemo(() => {
    const scored = aggregated.filter((r) => r.rata_nilai_akhir_num !== null);
    const classAvg =
      scored.length > 0
        ? Math.round(
            (scored.reduce((acc, r) => acc + (r.rata_nilai_akhir_num || 0), 0) / scored.length) * 10
          ) / 10
        : 0;
    const tuntasCount = scored.filter((r) => (r.rata_nilai_akhir_num || 0) >= kkmDefault).length;
    const tertinggi = scored.length > 0 ? scored[0] : null;
    return { scoredCount: scored.length, classAvg, tuntasCount, tertinggi };
  }, [aggregated, kkmDefault]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <Award className="h-4 w-4 text-[#16A34A]" />
              Rekapitulasi Nilai &amp; Peringkat Kelas — {kelas}
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Terintegrasi otomatis dari Pengolahan Nilai &amp; Penilaian Sikap (KKM {kkmDefault} · {semester} {tahunPelajaran}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value === 'all' ? 'all' : 'active')}
              className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs text-[#0F2417]"
            >
              <option value="active">Semester {semester}</option>
              <option value="all">Semua Semester</option>
            </select>
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  `Rekap_Nilai_${kelas.replace(/\s+/g, '_')}.xlsx`,
                  `Rekap Nilai Kelas ${kelas}`,
                  NILAI_REKAP_FIELDS,
                  visibleRows,
                  docMeta
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              Excel
            </button>
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(`Rekap_Nilai_${kelas.replace(/\s+/g, '_')}.csv`, NILAI_REKAP_FIELDS, visibleRows)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() =>
                void exportWaliKelasMonthlyPdf(
                  {
                    kelas,
                    bulanLabel: filterSemester === 'all' ? 'Semua Semester' : `Semester ${semester}`,
                    bulanSlug: `Rekap_Nilai_${filterSemester === 'all' ? 'Semua' : semester}`,
                    tahunPelajaran,
                    semester,
                    kkmDefault,
                    tanggalLaporan: new Date().toISOString().slice(0, 10),
                    waliKelasNama: docMeta.namaGuru,
                    waliKelasNip: docMeta.nipGuru,
                    orientation: 'landscape',
                    sections: {
                      identitasKelas: false,
                      rekapPresensi: false,
                      rekapNilai: true,
                      pembinaanBulanan: false,
                      catatanWali: false,
                    },
                    dataKelasInfo: {
                      kompetensiKeahlian: '',
                      ruangKelas: '',
                      ketuaKelas: '',
                      jumlahLaki: 0,
                      jumlahPerempuan: 0,
                      totalSiswa: students.length,
                      targetKehadiran: 95,
                      mottoKelas: '',
                    },
                    presensiRows: [],
                    presensiTotals: { hadir: 0, sakit: 0, izin: 0, alpa: 0, total: 0, avgPct: 0 },
                    nilaiRows: visibleRows,
                    nilaiSummary: {
                      classAvg: summary.classAvg,
                      tuntasCount: summary.tuntasCount,
                      scoredCount: summary.scoredCount,
                    },
                    prestasiRows: [],
                    pelanggaranRows: [],
                    kasusRows: [],
                    mutasiRows: [],
                    catatanWaliRows: [],
                  },
                  docMeta
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              <FileDown className="h-3.5 w-3.5 text-[#14532D]" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D]"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Leger
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Kelas</div>
            <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
              {summary.scoredCount > 0 ? summary.classAvg : '-'}
            </div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Siswa Tuntas KKM</div>
            <div className="text-lg font-bold font-mono-num text-emerald-700 mt-0.5">
              {summary.tuntasCount} / {summary.scoredCount}
            </div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Peringkat 1 Sementara</div>
            <div className="text-sm font-bold text-[#0F2417] truncate mt-1">
              {summary.tertinggi ? summary.tertinggi.nama_siswa : '-'}
            </div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Nilai Tertinggi</div>
            <div className="text-lg font-bold font-mono-num text-[#16A34A] mt-0.5">
              {summary.tertinggi ? summary.tertinggi.rata_nilai_akhir : '-'}
            </div>
          </div>
        </div>

        <div className="relative max-w-xs">
          <Search className="h-3.5 w-3.5 text-[#4A6B56] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau NIS siswa..."
            className="w-full rounded-lg border border-[#CBE3D0] pl-8 pr-3 py-1.5 text-xs text-[#0F2417]"
          />
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#EAF5EC] text-[#14532D]">
              <tr>
                <th className="px-3 py-2.5 font-semibold text-center w-14">Rank</th>
                <th className="px-3 py-2.5 font-semibold">NIS</th>
                <th className="px-3 py-2.5 font-semibold">Nama Siswa</th>
                <th className="px-3 py-2.5 font-semibold text-center">Formatif</th>
                <th className="px-3 py-2.5 font-semibold text-center">Sumatif</th>
                <th className="px-3 py-2.5 font-semibold text-center">Praktik</th>
                <th className="px-3 py-2.5 font-semibold text-center">Proyek</th>
                <th className="px-3 py-2.5 font-semibold text-center">Sikap</th>
                <th className="px-3 py-2.5 font-semibold text-center">Nilai Akhir</th>
                <th className="px-3 py-2.5 font-semibold">Predikat</th>
                <th className="px-3 py-2.5 font-semibold">Ketuntasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCEEE0] bg-white">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-3 py-6 text-center text-[#4A6B56]">
                    Belum ada nilai atau siswa terdaftar untuk kelas {kelas}.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r, idx) => (
                  <tr key={`${r.nis_nisn}_${r.nama_siswa}_${idx}`} className="hover:bg-[#F7FBF8]">
                    <td className="px-3 py-2.5 text-center font-mono-num font-bold text-[#14532D]">
                      {r.peringkat}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num text-[#4A6B56]">{r.nis_nisn}</td>
                    <td className="px-3 py-2.5 font-semibold text-[#0F2417]">{r.nama_siswa}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num">{r.avg_formatif}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num">{r.avg_sumatif}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num">{r.avg_praktik}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num">{r.avg_proyek}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num text-[#166534]">{r.avg_sikap}</td>
                    <td className="px-3 py-2.5 text-center font-mono-num font-bold text-[#14532D]">
                      {r.rata_nilai_akhir}
                    </td>
                    <td className="px-3 py-2.5 text-[#0F2417]">{r.predikat}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`text-xs font-semibold ${
                          r.status_kkm === 'Tuntas'
                            ? 'text-emerald-700'
                            : r.status_kkm === 'Belum Tuntas'
                            ? 'text-red-600'
                            : 'text-[#4A6B56]'
                        }`}
                      >
                        {r.status_kkm}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PrintPreviewModal
        open={printOpen}
        title={`Rekapitulasi Nilai Kelas ${kelas}`}
        filename={`Rekap_Nilai_${kelas.replace(/\s+/g, '_')}.docx`}
        bodyHtml={buildTableHtmlForRecords(NILAI_REKAP_FIELDS, visibleRows)}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
