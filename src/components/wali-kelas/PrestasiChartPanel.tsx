import React, { useMemo, useState } from 'react';
import { Award, BarChart3, Plus, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { WaliKelasRecord } from '../../types/administrasi';

interface PrestasiChartPanelProps {
  kelas: string;
  records: WaliKelasRecord[];
  onAddFirst?: () => void;
}

type ChartMode = 'bulanan' | 'tingkat' | 'bidang' | 'siswa';

const TINGKAT_ORDER = [
  'Sekolah',
  'Kecamatan',
  'Kabupaten / Kota',
  'Provinsi',
  'Nasional',
  'Internasional',
];

const BIDANG_ORDER = [
  'Keagamaan / PAI',
  'Akademik',
  'Kejuruan / LKS',
  'Olahraga',
  'Seni & Budaya',
  'Organisasi / Pramuka',
];

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const BAR_PALETTE = ['#14532D', '#16A34A', '#22C55E', '#0284C7', '#D97706', '#0D9488'];

function isRegionalOrHigher(tingkat: unknown): boolean {
  const t = String(tingkat || '').toLowerCase();
  return (
    t.includes('kabupaten') ||
    t.includes('kota') ||
    t.includes('provinsi') ||
    t.includes('nasional') ||
    t.includes('internasional')
  );
}

function formatMonthBucket(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${MONTH_SHORT_ID[idx]} ${m[1]}`;
}

export const PrestasiChartPanel: React.FC<PrestasiChartPanelProps> = ({
  kelas,
  records,
  onAddFirst,
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('bulanan');

  const summary = useMemo(() => {
    const total = records.length;
    const uniqueStudents = new Set(
      records.map((r) => String(r.nama_siswa || '').trim().toLowerCase()).filter(Boolean)
    ).size;
    const regionalPlus = records.filter((r) => isRegionalOrHigher(r.tingkat)).length;

    const bidangCounts = new Map<string, number>();
    const studentCounts = new Map<string, { nama: string; count: number }>();

    for (const r of records) {
      const bidang = String(r.bidang || 'Lainnya').trim() || 'Lainnya';
      bidangCounts.set(bidang, (bidangCounts.get(bidang) || 0) + 1);

      const nama = String(r.nama_siswa || '').trim();
      if (nama) {
        const key = nama.toLowerCase();
        const cur = studentCounts.get(key) || { nama, count: 0 };
        cur.count += 1;
        studentCounts.set(key, cur);
      }
    }

    const topBidang = Array.from(bidangCounts.entries()).sort((a, b) => b[1] - a[1])[0] || null;
    const topStudent = Array.from(studentCounts.values()).sort((a, b) => b.count - a.count)[0] || null;

    return {
      total,
      uniqueStudents,
      regionalPlus,
      topBidang: topBidang ? { label: topBidang[0], count: topBidang[1] } : null,
      topStudent,
    };
  }, [records]);

  const monthlyData = useMemo(() => {
    const map = new Map<string, { ym: string; label: string; lokal: number; regional: number; total: number }>();
    for (const r of records) {
      const rawDate = String(r.tanggal || '').trim();
      const ymMatch = rawDate.match(/^(\d{4}-\d{2})/);
      const ym = ymMatch ? ymMatch[1] : 'Tanpa Tanggal';
      const cur = map.get(ym) || {
        ym,
        label: ym === 'Tanpa Tanggal' ? 'Tanpa Tgl' : formatMonthBucket(ym),
        lokal: 0,
        regional: 0,
        total: 0,
      };
      if (isRegionalOrHigher(r.tingkat)) {
        cur.regional += 1;
      } else {
        cur.lokal += 1;
      }
      cur.total += 1;
      map.set(ym, cur);
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.ym === 'Tanpa Tanggal') return 1;
      if (b.ym === 'Tanpa Tanggal') return -1;
      return a.ym.localeCompare(b.ym);
    });
  }, [records]);

  const tingkatData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of TINGKAT_ORDER) counts.set(t, 0);
    for (const r of records) {
      const t = String(r.tingkat || 'Sekolah').trim() || 'Sekolah';
      counts.set(t, (counts.get(t) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, jumlah], idx) => ({
      name: name === 'Kabupaten / Kota' ? 'Kab / Kota' : name,
      fullName: name,
      jumlah,
      color: BAR_PALETTE[idx % BAR_PALETTE.length],
    }));
  }, [records]);

  const bidangData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of BIDANG_ORDER) counts.set(b, 0);
    for (const r of records) {
      const b = String(r.bidang || 'Lainnya').trim() || 'Lainnya';
      counts.set(b, (counts.get(b) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, jumlah], idx) => ({
        name: name.replace('Organisasi / Pramuka', 'Organisasi').replace('Keagamaan / PAI', 'Keagamaan'),
        fullName: name,
        jumlah,
        color: BAR_PALETTE[idx % BAR_PALETTE.length],
      }))
      .sort((a, b) => b.jumlah - a.jumlah);
  }, [records]);

  const studentData = useMemo(() => {
    const map = new Map<string, { name: string; fullName: string; jumlah: number; regional: number }>();
    for (const r of records) {
      const nama = String(r.nama_siswa || '').trim();
      if (!nama) continue;
      const key = nama.toLowerCase();
      const cur = map.get(key) || {
        name: nama.length > 18 ? `${nama.slice(0, 16)}…` : nama,
        fullName: nama,
        jumlah: 0,
        regional: 0,
      };
      cur.jumlah += 1;
      if (isRegionalOrHigher(r.tingkat)) cur.regional += 1;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.jumlah - a.jumlah || b.regional - a.regional)
      .slice(0, 10);
  }, [records]);

  return (
    <section
      aria-label="Visualisasi Perkembangan Data Prestasi Siswa"
      className="rounded-xl border border-[#CBE3D0] bg-white p-4 md:p-5 space-y-4"
    >
      {/* Header & Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
        <div>
          <h4 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#16A34A]" />
            Grafik Perkembangan Prestasi Siswa — {kelas}
          </h4>
          <p className="text-xs text-[#4A6B56] mt-0.5">
            Distribusi capaian prestasi kelas berdasarkan bulan pencapaian, tingkat kejuaraan, bidang lomba, dan siswa berprestasi.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Mode tampilan grafik prestasi"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#EAF5EC] p-1 self-start lg:self-auto"
        >
          {(
            [
              { id: 'bulanan', label: 'Tren Bulanan' },
              { id: 'tingkat', label: 'Per Tingkat' },
              { id: 'bidang', label: 'Per Bidang' },
              { id: 'siswa', label: 'Per Siswa' },
            ] as const
          ).map((tab) => {
            const active = chartMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setChartMode(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#14532D] shadow-xs'
                    : 'text-[#4A6B56] hover:text-[#14532D]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 Compact Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#4A6B56]">Total Prestasi Kelas</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono-num text-[#14532D]">{summary.total}</span>
            <span className="text-[11px] text-[#4A6B56] font-mono-num">
              {summary.uniqueStudents} siswa
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#4A6B56]">Tingkat Kab/Kota – Internasional</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono-num text-[#16A34A]">{summary.regionalPlus}</span>
            <span className="text-[11px] text-[#4A6B56] font-mono-num">
              {summary.total > 0 ? `${Math.round((summary.regionalPlus / summary.total) * 100)}%` : '0%'}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#4A6B56]">Bidang Prestasi Dominan</div>
          <div className="mt-1 text-xs font-bold text-[#0F2417] truncate">
            {summary.topBidang ? summary.topBidang.label : '-'}
          </div>
          <div className="text-[11px] text-[#4A6B56] font-mono-num">
            {summary.topBidang ? `${summary.topBidang.count} capaian` : 'Belum ada data'}
          </div>
        </div>

        <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#4A6B56]">Siswa Paling Berprestasi</div>
          <div className="mt-1 text-xs font-bold text-[#0F2417] truncate">
            {summary.topStudent ? summary.topStudent.nama : '-'}
          </div>
          <div className="text-[11px] text-[#4A6B56] font-mono-num">
            {summary.topStudent ? `${summary.topStudent.count} prestasi` : 'Belum ada data'}
          </div>
        </div>
      </div>

      {/* Bar Chart Body */}
      {records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F7FBF8] py-10 px-4 text-center space-y-3">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-[#EAF5EC] text-[#16A34A]">
            <Award className="h-5 w-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-xs font-bold text-[#14532D]">
              Belum Ada Data Prestasi di Kelas {kelas}
            </p>
            <p className="text-xs text-[#4A6B56]">
              Grafik batang perkembangan prestasi bulanan, tingkat lomba, dan bidang kejuaraan akan otomatis terbentuk setelah Anda mencatat prestasi pertama siswa.
            </p>
          </div>
          {onAddFirst && (
            <button
              type="button"
              onClick={onAddFirst}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D]"
            >
              <Plus className="h-3.5 w-3.5" />
              Catat Prestasi Pertama
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4A6B56]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#14532D]">
              <TrendingUp className="h-3.5 w-3.5 text-[#16A34A]" />
              {chartMode === 'bulanan' && 'Perkembangan jumlah prestasi per bulan (Sekolah/Kecamatan vs Kab/Kota ke atas)'}
              {chartMode === 'tingkat' && 'Sebaran prestasi berdasarkan jenjang/tingkat kejuaraan'}
              {chartMode === 'bidang' && 'Sebaran prestasi berdasarkan bidang lomba & penghargaan'}
              {chartMode === 'siswa' && '10 siswa dengan catatan prestasi terbanyak di kelas'}
            </span>
            <span className="font-mono-num">
              Kelas {kelas} · {records.length} catatan
            </span>
          </div>

          <div className="h-[270px] w-full pt-2">
            {chartMode === 'bulanan' && (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={monthlyData} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2F0E5" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#365441' }}
                    axisLine={{ stroke: '#CBE3D0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#4A6B56' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F3FAF4' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const row = payload[0].payload as (typeof monthlyData)[number];
                      return (
                        <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs shadow-sm space-y-1">
                          <div className="font-bold text-[#14532D]">{row.label}</div>
                          <div className="text-[#4A6B56] font-mono-num">
                            Sekolah / Kec: <strong className="text-[#16A34A]">{row.lokal}</strong>
                          </div>
                          <div className="text-[#4A6B56] font-mono-num">
                            Kab / Kota – Internasional: <strong className="text-[#14532D]">{row.regional}</strong>
                          </div>
                          <div className="border-t border-[#E2F0E5] pt-1 font-semibold text-[#0F2417] font-mono-num">
                            Total Prestasi: {row.total}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="lokal"
                    name="Sekolah / Kecamatan"
                    stackId="prestasi"
                    fill="#22C55E"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={44}
                  />
                  <Bar
                    dataKey="regional"
                    name="Kabupaten s.d. Internasional"
                    stackId="prestasi"
                    fill="#14532D"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}

            {chartMode === 'tingkat' && (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={tingkatData} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2F0E5" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#365441' }}
                    axisLine={{ stroke: '#CBE3D0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#4A6B56' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F3FAF4' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const row = payload[0].payload as (typeof tingkatData)[number];
                      return (
                        <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs shadow-sm space-y-0.5">
                          <div className="font-bold text-[#14532D]">Tingkat {row.fullName}</div>
                          <div className="text-[#0F2417] font-mono-num">
                            Jumlah Prestasi: <strong>{row.jumlah}</strong>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="jumlah" name="Jumlah Prestasi" radius={[4, 4, 0, 0]} maxBarSize={48}>
                    {tingkatData.map((entry) => (
                      <Cell key={entry.fullName} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}

            {chartMode === 'bidang' && (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={bidangData} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2F0E5" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#365441' }}
                    axisLine={{ stroke: '#CBE3D0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#4A6B56' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F3FAF4' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const row = payload[0].payload as (typeof bidangData)[number];
                      return (
                        <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs shadow-sm space-y-0.5">
                          <div className="font-bold text-[#14532D]">{row.fullName}</div>
                          <div className="text-[#0F2417] font-mono-num">
                            Jumlah Prestasi: <strong>{row.jumlah}</strong>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="jumlah" name="Jumlah Prestasi" radius={[4, 4, 0, 0]} maxBarSize={48}>
                    {bidangData.map((entry) => (
                      <Cell key={entry.fullName} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}

            {chartMode === 'siswa' && (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={studentData}
                  layout="vertical"
                  margin={{ top: 6, right: 20, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2F0E5" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#4A6B56' }}
                    axisLine={{ stroke: '#CBE3D0' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={125}
                    tick={{ fontSize: 11, fill: '#0F2417' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F3FAF4' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const row = payload[0].payload as (typeof studentData)[number];
                      return (
                        <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs shadow-sm space-y-0.5">
                          <div className="font-bold text-[#14532D]">{row.fullName}</div>
                          <div className="text-[#0F2417] font-mono-num">
                            Total Prestasi: <strong>{row.jumlah}</strong>
                          </div>
                          <div className="text-[#4A6B56] font-mono-num">
                            Kab/Kota – Internasional: <strong>{row.regional}</strong>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="jumlah"
                    name="Jumlah Prestasi"
                    fill="#16A34A"
                    radius={[0, 4, 4, 0]}
                    maxBarSize={24}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
