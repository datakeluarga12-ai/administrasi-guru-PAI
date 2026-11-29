import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  CheckSquare,
  Clock3,
  ListChecks,
  Square,
} from 'lucide-react';
import { DashboardSummary } from '../types/administrasi';

interface AdministrasiChecklistCardProps {
  summary: DashboardSummary;
  onNavigate: (menuId: string) => void;
}

type ChecklistFilter = 'unfilled' | 'incomplete' | 'all';

export const AdministrasiChecklistCard: React.FC<AdministrasiChecklistCardProps> = ({
  summary,
  onNavigate,
}) => {
  const [filterMode, setFilterMode] = useState<ChecklistFilter>('unfilled');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  const allDocs = summary.kelengkapanDokumen || [];
  const totalCount = allDocs.length;
  const unfilledDocs = useMemo(() => allDocs.filter((d) => d.terisi === 0), [allDocs]);
  const incompleteDocs = useMemo(() => allDocs.filter((d) => d.persen < 100), [allDocs]);
  const filledDocsCount = totalCount - unfilledDocs.length;
  const completeDocsCount = totalCount - incompleteDocs.length;
  const checklistPercent = totalCount > 0 ? Math.round((filledDocsCount / totalCount) * 100) : 0;

  const categories = useMemo(() => {
    const set = new Set<string>();
    allDocs.forEach((d) => {
      if (d.kategori) set.add(d.kategori);
    });
    return Array.from(set);
  }, [allDocs]);

  const visibleDocs = useMemo(() => {
    const base =
      filterMode === 'unfilled'
        ? unfilledDocs
        : filterMode === 'incomplete'
        ? incompleteDocs
        : allDocs;
    if (categoryFilter === 'ALL') return base;
    return base.filter((d) => d.kategori === categoryFilter);
  }, [filterMode, categoryFilter, unfilledDocs, incompleteDocs, allDocs]);

  return (
    <section
      aria-label="Checklist Kelengkapan Administrasi Guru"
      className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4"
    >
      {/* Header & Summary Counter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ListChecks className="h-5 w-5 text-[#15803D]" />
            <h3 className="text-base font-bold text-[#0F2417]">
              Checklist Berkas Administrasi yang Belum Diisi
            </h3>
          </div>
          <p className="text-xs text-[#4A6B56]">
            Pantau berkas administrasi yang masih kosong agar guru dapat segera melengkapi seluruh perangkat pembelajaran.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3.5 py-2 text-xs">
            <span className="text-[#4A6B56]">Belum Diisi: </span>
            <strong className="font-mono-num text-amber-700">{unfilledDocs.length}</strong>
            <span className="mx-2 text-[#B8D8BF]">|</span>
            <span className="text-[#4A6B56]">Terisi: </span>
            <strong className="font-mono-num text-[#15803D]">
              {filledDocsCount}/{totalCount}
            </strong>
            <span className="mx-2 text-[#B8D8BF]">|</span>
            <span className="text-[#4A6B56]">Lengkap 100%: </span>
            <strong className="font-mono-num text-[#14532D]">{completeDocsCount}</strong>
          </div>

          {unfilledDocs.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate(unfilledDocs[0].sheet)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap"
            >
              Isi Berkas Berikutnya
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#2A4B35]">
            Progres Keterisian Jenis Dokumen ({filledDocsCount} dari {totalCount} modul terisi)
          </span>
          <span className="font-mono-num font-bold text-[#14532D]">{checklistPercent}%</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E2F2E5]">
          <div
            className="h-full rounded-full bg-[#15803D] transition-all duration-300"
            style={{ width: `${checklistPercent}%` }}
          />
        </div>
      </div>

      {/* Filter Tabs & Category Dropdown */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#EBF5ED] p-1 self-start">
          <button
            type="button"
            onClick={() => setFilterMode('unfilled')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filterMode === 'unfilled'
                ? 'bg-white text-[#14532D] shadow-xs'
                : 'text-[#3B5946] hover:text-[#0F2417]'
            }`}
          >
            Belum Diisi ({unfilledDocs.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('incomplete')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filterMode === 'incomplete'
                ? 'bg-white text-[#14532D] shadow-xs'
                : 'text-[#3B5946] hover:text-[#0F2417]'
            }`}
          >
            Perlu Dilengkapi ({incompleteDocs.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filterMode === 'all'
                ? 'bg-white text-[#14532D] shadow-xs'
                : 'text-[#3B5946] hover:text-[#0F2417]'
            }`}
          >
            Semua Berkas ({totalCount})
          </button>
        </div>

        <select
          aria-label="Filter kategori checklist administrasi"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E462B] focus:border-[#15803D] focus:outline-none"
        >
          <option value="ALL">Semua Kategori ({totalCount})</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Checklist Items Grid */}
      {visibleDocs.length === 0 ? (
        <div className="rounded-xl border border-green-200 bg-green-50/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-[#15803D] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[#14532D]">
                {filterMode === 'unfilled'
                  ? 'Semua Item Administrasi Sudah Terisi!'
                  : filterMode === 'incomplete'
                  ? 'Seluruh Berkas Administrasi Sudah Mencapai Target 100%!'
                  : 'Tidak ada item pada kategori ini.'}
              </p>
              <p className="mt-0.5 text-xs text-[#166534]">
                Anda dapat melihat status seluruh {totalCount} berkas pada tab Semua Berkas atau memeriksa rincian target di tab Perlu Dilengkapi.
              </p>
            </div>
          </div>
          {filterMode !== 'all' && (
            <button
              type="button"
              onClick={() => {
                setFilterMode('all');
                setCategoryFilter('ALL');
              }}
              className="rounded-lg border border-green-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-green-50 whitespace-nowrap self-start sm:self-center"
            >
              Tampilkan Semua Berkas
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
          {visibleDocs.map((item) => {
            const isEmpty = item.terisi === 0;
            const isComplete = item.persen >= 100;
            return (
              <button
                key={item.sheet}
                type="button"
                onClick={() => onNavigate(item.sheet)}
                className={`group flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  isEmpty
                    ? 'border-amber-200 bg-amber-50/45 hover:border-amber-400 hover:bg-amber-50/85'
                    : isComplete
                    ? 'border-green-200 bg-green-50/50 hover:border-green-400'
                    : 'border-lime-300/80 bg-lime-50/45 hover:border-lime-500'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {isEmpty ? (
                    <Square className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : isComplete ? (
                    <CheckSquare className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                  ) : (
                    <Clock3 className="h-4 w-4 text-lime-700 shrink-0 mt-0.5" />
                  )}

                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F2417] truncate">{item.nama}</p>
                    <p className="text-[11px] text-[#4A6B56] truncate mt-0.5">{item.kategori}</p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                      {isEmpty ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                          <AlertCircle className="h-3 w-3" />
                          Belum diisi (0/{item.target})
                        </span>
                      ) : isComplete ? (
                        <span className="font-semibold text-[#15803D] font-mono-num">
                          Lengkap ({item.terisi}/{item.target} · 100%)
                        </span>
                      ) : (
                        <span className="font-semibold text-lime-800 font-mono-num">
                          Sebagian ({item.terisi}/{item.target} · {item.persen}%)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 rounded-md border border-[#CBE3D0] bg-white px-2 py-1 text-[11px] font-semibold text-[#14532D] group-hover:bg-[#15803D] group-hover:text-white group-hover:border-[#15803D] transition-colors shrink-0">
                  {isEmpty ? 'Isi' : 'Buka'}
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
