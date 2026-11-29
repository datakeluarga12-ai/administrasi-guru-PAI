import React, { useMemo, useState } from 'react';
import { ArrowUpRight, CheckCircle2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardSummary, SheetName } from '../types/administrasi';

interface AdministrasiCompletionChartsProps {
  summary: DashboardSummary;
  semesterAktif: string;
  onNavigate: (menuId: string) => void;
}

interface CategoryChartDatum {
  key: string;
  label: string;
  fullLabel: string;
  terisi: number;
  target: number;
  persen: number;
  targetMenu: SheetName;
  isFocus: boolean;
}

const CATEGORY_SHORT_MAP: Record<string, { label: string; menu: SheetName; isFocus: boolean }> = {
  'Perencanaan (Prota/Promes/ATP/KKTP)': { label: 'Perencanaan', menu: 'PROTA', isFocus: false },
  'Modul Ajar Kurikulum Merdeka': { label: 'Modul Ajar', menu: 'MODUL_AJAR', isFocus: true },
  'Jurnal, Data Siswa & Presensi': { label: 'Jurnal & Siswa', menu: 'JURNAL', isFocus: false },
  'Asesmen, Soal & Pengolahan Nilai': { label: 'Asesmen', menu: 'KISI_KISI', isFocus: true },
  'Program Khusus Keagamaan PAI': { label: 'Program PAI', menu: 'PROGRAM_KEAGAMAAN', isFocus: false },
  'Pengembangan Profesi & Supervisi': { label: 'Profesi & Supervisi', menu: 'SUPERVISI', isFocus: false },
};

export const AdministrasiCompletionCharts: React.FC<AdministrasiCompletionChartsProps> = ({
  summary,
  semesterAktif,
  onNavigate,
}) => {
  const [chartMode, setChartMode] = useState<'category' | 'documents' | 'focus'>('category');

  const docStats = summary.kelengkapanDokumen || [];
  const totalDocsCount = docStats.length || 22;
  const filledDocsCount = docStats.filter((d) => d.terisi > 0).length;
  const emptyDocs = docStats.filter((d) => d.terisi === 0);
  const completedTargetDocsCount = docStats.filter((d) => d.persen >= 100).length;

  const filledModulesPercent =
    totalDocsCount > 0 ? Math.round((filledDocsCount / totalDocsCount) * 100) : 0;

  const overallTargetPercent =
    summary.progresKelengkapan.length > 0
      ? Math.round(
          summary.progresKelengkapan.reduce((acc, item) => acc + item.persen, 0) /
            summary.progresKelengkapan.length
        )
      : 0;

  const modulAjarStat = summary.progresKelengkapan.find((p) =>
    p.kategori.toLowerCase().includes('modul ajar')
  );
  const asesmenStat = summary.progresKelengkapan.find((p) =>
    p.kategori.toLowerCase().includes('asesmen')
  );

  const categoryChartData = useMemo<CategoryChartDatum[]>(() => {
    const mapped = summary.progresKelengkapan.map((item) => {
      const meta = CATEGORY_SHORT_MAP[item.kategori] || {
        label: item.kategori.slice(0, 14),
        menu: 'PROTA' as SheetName,
        isFocus: false,
      };
      return {
        key: item.kategori,
        label: meta.label,
        fullLabel: item.kategori,
        terisi: item.terisi,
        target: item.target,
        persen: item.persen,
        targetMenu: meta.menu,
        isFocus: meta.isFocus,
      };
    });
    return chartMode === 'focus' ? mapped.filter((d) => d.isFocus) : mapped;
  }, [summary.progresKelengkapan, chartMode]);

  const donutData = useMemo(
    () => [
      {
        name: 'Lengkap (100%)',
        value: completedTargetDocsCount,
        color: '#14532D',
      },
      {
        name: 'Terisi Sebagian',
        value: Math.max(0, filledDocsCount - completedTargetDocsCount),
        color: '#22C55E',
      },
      {
        name: 'Belum Diisi',
        value: Math.max(0, totalDocsCount - filledDocsCount),
        color: '#D1E0D4',
      },
    ],
    [completedTargetDocsCount, filledDocsCount, totalDocsCount]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Left 7 Cols: Bar Chart (Category / 22 Documents / Modul & Asesmen) */}
      <div className="lg:col-span-7 rounded-xl border border-[#CBE3D0] bg-white p-6 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2F0E5] pb-4">
          <div>
            <h3 className="text-base font-bold text-[#0F2417]">
              Grafik Persentase Kelengkapan Administrasi Guru
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Capaian pengisian dokumen administrasi Semester {semesterAktif} berdasarkan target perangkat
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[#EBF5ED] p-1 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setChartMode('category')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                chartMode === 'category' ? 'bg-white text-[#14532D] shadow-sm' : 'text-[#3B5946] hover:text-[#0F2417]'
              }`}
            >
              Per Kategori
            </button>
            <button
              type="button"
              onClick={() => setChartMode('documents')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                chartMode === 'documents' ? 'bg-white text-[#14532D] shadow-sm' : 'text-[#3B5946] hover:text-[#0F2417]'
              }`}
            >
              Per Dokumen ({totalDocsCount})
            </button>
            <button
              type="button"
              onClick={() => setChartMode('focus')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                chartMode === 'focus' ? 'bg-white text-[#14532D] shadow-sm' : 'text-[#3B5946] hover:text-[#0F2417]'
              }`}
            >
              Modul &amp; Asesmen
            </button>
          </div>
        </div>

        {/* Key Metric Strip */}
        <div className="mt-4 grid grid-cols-3 gap-3 border-b border-[#E2F0E5] pb-4">
          <div>
            <p className="text-[11px] font-medium text-[#4A6B56]">Pengisian Modul Ajar</p>
            <p className="mt-0.5 text-xl font-bold text-[#14532D] font-mono-num">
              {modulAjarStat?.persen ?? 0}%
            </p>
            <p className="text-[11px] text-[#4A6B56] font-mono-num">
              {modulAjarStat?.terisi ?? 0}/{modulAjarStat?.target ?? 4} dokumen
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#4A6B56]">Pengisian Asesmen</p>
            <p className="mt-0.5 text-xl font-bold text-[#15803D] font-mono-num">
              {asesmenStat?.persen ?? 0}%
            </p>
            <p className="text-[11px] text-[#4A6B56] font-mono-num">
              {asesmenStat?.terisi ?? 0}/{asesmenStat?.target ?? 6} dokumen
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#4A6B56]">Rata-rata Kelengkapan</p>
            <p className="mt-0.5 text-xl font-bold text-[#0F2417] font-mono-num">{overallTargetPercent}%</p>
            <p className="text-[11px] text-[#4A6B56]">6 kategori wajib</p>
          </div>
        </div>

        {/* Recharts BarChart */}
        {chartMode === 'documents' ? (
          <div className="mt-4 flex-1 max-h-[340px] overflow-y-auto pr-1">
            <div style={{ height: Math.max(320, docStats.length * 28) }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={docStats}
                  layout="vertical"
                  margin={{ top: 6, right: 44, left: 10, bottom: 6 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#DCEBE0" />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tick={{ fill: '#4A6B56', fontSize: 10 }}
                    tickFormatter={(v) => `${v}%`}
                    axisLine={{ stroke: '#B8D8BF' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="nama"
                    width={132}
                    tick={{ fill: '#1E462B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F3FAF4' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const item = payload[0].payload;
                      return (
                        <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 shadow-sm text-xs">
                          <p className="font-bold text-[#0F2417]">{item.nama}</p>
                          <p className="text-[11px] text-[#4A6B56]">{item.kategori}</p>
                          <p className="mt-1 text-[#2A4B35] font-mono-num">
                            Terisi: <strong className="text-[#14532D]">{item.persen}%</strong> ({item.terisi}/{item.target} data)
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="persen"
                    radius={[0, 4, 4, 0]}
                    barSize={16}
                    cursor="pointer"
                    onClick={(entry: any) => {
                      if (entry?.sheet) onNavigate(entry.sheet);
                    }}
                  >
                    {docStats.map((entry) => (
                      <Cell
                        key={entry.sheet}
                        fill={
                          entry.persen >= 100
                            ? '#15803D'
                            : entry.persen > 0
                            ? '#65A30D'
                            : '#D1E0D4'
                        }
                      />
                    ))}
                    <LabelList
                      dataKey="persen"
                      position="right"
                      formatter={(v: any) => `${v}%`}
                      style={{ fill: '#0F2417', fontSize: 10, fontWeight: 600 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryChartData}
                margin={{ top: 18, right: 12, left: -16, bottom: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#DCEBE0" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#365441', fontSize: 11 }}
                  axisLine={{ stroke: '#B8D8BF' }}
                  tickLine={false}
                  interval={0}
                  angle={chartMode === 'category' ? -15 : 0}
                  textAnchor={chartMode === 'category' ? 'end' : 'middle'}
                  height={chartMode === 'category' ? 48 : 30}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fill: '#4A6B56', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val) => `${val}%`}
                />
                <Tooltip
                  cursor={{ fill: '#F3FAF4' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0].payload as CategoryChartDatum;
                    return (
                      <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 shadow-sm text-xs">
                        <p className="font-bold text-[#0F2417]">{item.fullLabel}</p>
                        <p className="mt-1 text-[#365441] font-mono-num">
                          Kelengkapan: <strong className="text-[#14532D]">{item.persen}%</strong> ({item.terisi}/{item.target} dokumen)
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="persen"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                  cursor="pointer"
                  onClick={(entry: any) => {
                    if (entry?.targetMenu) onNavigate(entry.targetMenu);
                  }}
                >
                  {categoryChartData.map((entry) => (
                    <Cell
                      key={entry.key}
                      fill={entry.isFocus ? '#22C55E' : '#14532D'}
                    />
                  ))}
                  <LabelList
                    dataKey="persen"
                    position="top"
                    formatter={(v: any) => `${v}%`}
                    style={{ fill: '#0F2417', fontSize: 11, fontWeight: 600 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="mt-auto pt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2F0E5] text-[11px] text-[#4A6B56]">
          {chartMode === 'documents' ? (
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#15803D]" />
                Lengkap (100%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#65A30D]" />
                Terisi Sebagian
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#D1E0D4]" />
                Belum Diisi (0%)
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#22C55E]" />
                Fokus: Modul Ajar &amp; Asesmen
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#14532D]" />
                Administrasi Pendukung
              </span>
            </div>
          )}
          <span>Klik batang grafik untuk membuka modul</span>
        </div>
      </div>

      {/* Right 5 Cols: Recharts Donut Chart of Overall Module Coverage & Missing Modules */}
      <div className="lg:col-span-5 rounded-xl border border-[#CBE3D0] bg-white p-6 flex flex-col">
        <div className="border-b border-[#E2F0E5] pb-4">
          <h3 className="text-base font-bold text-[#0F2417]">
            Status Keterisian Dokumen Guru
          </h3>
          <p className="text-xs text-[#4A6B56] mt-0.5">
            Proporsi dari {totalDocsCount} jenis dokumen administrasi PAI yang sudah memiliki isian data
          </p>
        </div>

        <div className="mt-4 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4">
          <div className="relative h-48 w-48 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={donutData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={80}
                  paddingAngle={2}
                  strokeWidth={0}
                >
                  {donutData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0].payload as { name: string; value: number };
                    const pct = totalDocsCount > 0 ? Math.round((item.value / totalDocsCount) * 100) : 0;
                    return (
                      <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 shadow-sm text-xs">
                        <p className="font-semibold text-[#0F2417]">{item.name}</p>
                        <p className="font-mono-num text-[#365441]">
                          {item.value} jenis ({pct}%)
                        </p>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-bold text-[#14532D] font-mono-num">
                {filledModulesPercent}%
              </span>
              <span className="text-[11px] font-medium text-[#4A6B56] font-mono-num">
                {filledDocsCount}/{totalDocsCount} modul
              </span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-lg bg-[#F3FAF4] px-3 py-2">
              <span className="inline-flex items-center gap-2 text-[#1E462B] font-medium">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#14532D]" />
                Lengkap (Target 100%)
              </span>
              <span className="font-mono-num font-bold text-[#14532D]">{completedTargetDocsCount} modul</span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-[#F3FAF4] px-3 py-2">
              <span className="inline-flex items-center gap-2 text-[#1E462B] font-medium">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#22C55E]" />
                Terisi Sebagian
              </span>
              <span className="font-mono-num font-bold text-[#15803D]">
                {Math.max(0, filledDocsCount - completedTargetDocsCount)} modul
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-[#F3FAF4] px-3 py-2">
              <span className="inline-flex items-center gap-2 text-[#1E462B] font-medium">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#D1E0D4]" />
                Belum Diisi
              </span>
              <span className="font-mono-num font-bold text-[#4A6B56]">{emptyDocs.length} modul</span>
            </div>
          </div>
        </div>

        <div className="mt-5 border-t border-[#E2F0E5] pt-4 flex-1 flex flex-col">
          <div className="flex items-center justify-between mb-2.5">
            <p className="text-xs font-bold text-[#1E462B]">
              {emptyDocs.length > 0
                ? 'Dokumen Belum Diisi (Klik untuk Melengkapi)'
                : 'Seluruh Jenis Dokumen Sudah Terisi'}
            </p>
            {emptyDocs.length > 0 && (
              <button
                type="button"
                onClick={() => setChartMode('documents')}
                className="text-[11px] font-semibold text-[#15803D] hover:underline"
              >
                Lihat Semua
              </button>
            )}
          </div>

          {emptyDocs.length === 0 ? (
            <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-[#14532D] flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Seluruh {totalDocsCount} jenis dokumen administrasi telah memiliki data terisi.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {emptyDocs.slice(0, 6).map((item) => (
                <button
                  key={item.sheet}
                  type="button"
                  onClick={() => onNavigate(item.sheet)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-left text-xs hover:border-[#15803D] hover:bg-[#F3FAF4] transition-colors"
                >
                  <span className="truncate font-medium text-[#0F2417]">{item.nama}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#6F8F79]" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
