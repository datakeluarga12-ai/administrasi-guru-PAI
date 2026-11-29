import React from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../utils/api';

interface FieldAiRecommenderButtonProps {
  visible: boolean;
  loading: boolean;
  onRequest: () => void;
}

export const FieldAiRecommendButton: React.FC<FieldAiRecommenderButtonProps> = ({
  visible,
  loading,
  onRequest,
}) => {
  if (!visible) return null;
  return (
    <button
      type="button"
      disabled={loading}
      onClick={onRequest}
      className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-60 whitespace-nowrap"
      title="Lihat pilihan rekomendasi AI untuk kolom yang belum diisi"
    >
      <Sparkles className="h-3 w-3" />
      {loading ? 'Memuat AI...' : 'Rekomendasi AI'}
    </button>
  );
};

interface FieldAiSuggestionsPanelProps {
  fieldLabel: string;
  options: string[];
  loading: boolean;
  error?: string | null;
  onSelect: (value: string) => void;
  onReload: () => void;
  onClose: () => void;
}

export const FieldAiSuggestionsPanel: React.FC<FieldAiSuggestionsPanelProps> = ({
  fieldLabel,
  options,
  loading,
  error,
  onSelect,
  onReload,
  onClose,
}) => {
  return (
    <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50/60 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-[#0F294A] flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-sky-700" />
          Pilihan Rekomendasi AI: {fieldLabel}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={loading}
            onClick={onReload}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-50"
            title="Buat ulang pilihan"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Acak Ulang
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-200"
            title="Tutup"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-1.5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-8 animate-pulse rounded-md bg-white/80 border border-sky-100" />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1 rounded bg-white border border-red-300 px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100 shrink-0"
          >
            <RefreshCw className="h-3 w-3" />
            Coba Lagi
          </button>
        </div>
      ) : options.length === 0 ? (
        <p className="text-[11px] text-slate-600">Tidak ada rekomendasi tersedia. Silakan coba acak ulang.</p>
      ) : (
        <div className="space-y-1.5">
          {options.map((opt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onSelect(opt)}
              className="w-full text-left rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 hover:border-sky-500 hover:bg-sky-50/40 transition-colors flex items-start justify-between gap-2"
            >
              <span className="leading-relaxed">{opt}</span>
              <span className="shrink-0 rounded bg-[#0F294A] px-2 py-0.5 text-[10px] font-semibold text-white mt-0.5">
                Pilih
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export async function fetchFieldRecommendations(params: {
  moduleTitle: string;
  fieldKey: string;
  fieldLabel: string;
  fieldType: string;
  fieldPlaceholder?: string;
  currentValues: Record<string, unknown>;
}): Promise<string[]> {
  const res = await apiFetch<{ recommendations: string[] }>('/api/ai/rekomendasi-kolom', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.recommendations || [];
}
