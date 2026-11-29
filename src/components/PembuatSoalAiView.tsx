import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  Printer,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { bulkCreateSheetRecords, extractDisplayError, saveSignatories } from '../lib/firestoreRepo';
import { AuthUser, GeneratedSoalItem } from '../types/administrasi';
import { apiFetch, apiFetchSseStream } from '../utils/api';
import {
  downloadWordFile,
  ensureSchoolLogoPreloaded,
  escapeHtml,
  exportSoalToExcel,
  OfficialDocMeta,
} from '../utils/exportUtils';
import {
  fetchFieldRecommendations,
  FieldAiRecommendButton,
  FieldAiSuggestionsPanel,
} from './FieldAiRecommender';
import { PrintPreviewModal } from './PrintPreviewModal';

interface PembuatSoalAiViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onDocMetaChanged?: () => void;
}

export const PembuatSoalAiView: React.FC<PembuatSoalAiViewProps> = ({ user, docMeta, onDocMetaChanged }) => {
  const [judulMateri, setJudulMateri] = useState('Kompetisi dalam Kebaikan dan Etos Kerja (QS. Al-Maidah: 48 & At-Taubah: 105)');
  const [kelas, setKelas] = useState('X TKJ 1');
  const [jumlahSoal, setJumlahSoal] = useState(10);
  const [bentukSoal, setBentukSoal] = useState<'Pilihan Ganda' | 'Uraian'>('Pilihan Ganda');
  const [tingkatKesulitan, setTingkatKesulitan] = useState('Proporsional (Mudah, Sedang, Sulit)');

  const [questions, setQuestions] = useState<GeneratedSoalItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [kepalaSekolah, setKepalaSekolah] = useState(docMeta.kepalaSekolah || '');
  const [nipKepalaSekolah, setNipKepalaSekolah] = useState(docMeta.nipKepalaSekolah || '');
  const [savingSign, setSavingSign] = useState(false);
  const [activeRecField, setActiveRecField] = useState<'judulMateri' | 'kelas' | null>(null);
  const [recLoading, setRecLoading] = useState(false);
  const [recOptions, setRecOptions] = useState<string[]>([]);
  const [recError, setRecError] = useState<string | null>(null);
  const [progressInfo, setProgressInfo] = useState<{ completed: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setKepalaSekolah(docMeta.kepalaSekolah || '');
    setNipKepalaSekolah(docMeta.nipKepalaSekolah || '');
  }, [docMeta.kepalaSekolah, docMeta.nipKepalaSekolah]);

  useEffect(() => {
    ensureSchoolLogoPreloaded();
  }, []);

  const effectiveDocMeta = useMemo<OfficialDocMeta>(
    () => ({
      ...docMeta,
      kepalaSekolah: kepalaSekolah || docMeta.kepalaSekolah,
      nipKepalaSekolah: nipKepalaSekolah || docMeta.nipKepalaSekolah,
    }),
    [docMeta, kepalaSekolah, nipKepalaSekolah]
  );

  async function handleSaveSignatories() {
    setSavingSign(true);
    setMessage(null);
    try {
      await saveSignatories(user, {
        kepala_sekolah: kepalaSekolah.trim(),
        nip_kepala_sekolah: nipKepalaSekolah.trim() || '-',
      });
      onDocMetaChanged?.();
      setMessage({ type: 'success', text: 'Nama & NIP Kepala Sekolah berhasil disimpan.' });
    } catch (err: any) {
      setMessage({ type: 'error', text: extractDisplayError(err, 'Gagal menyimpan Kepala Sekolah & NIP.') });
    } finally {
      setSavingSign(false);
    }
  }

  async function handleRequestAiRec(target: 'judulMateri' | 'kelas') {
    setActiveRecField(target);
    setRecLoading(true);
    setRecError(null);
    setRecOptions([]);
    try {
      const recs = await fetchFieldRecommendations({
        moduleTitle: 'Pembuat Soal AI PAI SMK',
        fieldKey: target === 'judulMateri' ? 'judul_materi' : 'kelas',
        fieldLabel: target === 'judulMateri' ? 'Judul Materi Pembelajaran' : 'Kelas SMK',
        fieldType: 'text',
        currentValues: {
          judul_materi: judulMateri,
          kelas,
          bentuk_soal: bentukSoal,
          tingkat_kesulitan: tingkatKesulitan,
        },
      });
      setRecOptions(recs);
    } catch (err: any) {
      setRecError(err?.message || 'Gagal mengambil rekomendasi AI.');
    } finally {
      setRecLoading(false);
    }
  }

  const keyDistribution = useMemo(() => {
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
    for (const q of questions) {
      const k = String(q.kunci_jawaban || '').trim().toUpperCase();
      if (k in counts) counts[k]++;
    }
    return counts;
  }, [questions]);

  async function triggerGenerate() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setMessage(null);
    setLoading(true);
    setProgressInfo({ completed: 0, total: jumlahSoal });

    let finalQuestions: GeneratedSoalItem[] = [];
    let collectedBatches: GeneratedSoalItem[] = [];
    let streamError: string | null = null;

    try {
      const payload = JSON.stringify({
        judul_materi: judulMateri,
        kelas,
        jumlah_soal: jumlahSoal,
        bentuk_soal: bentukSoal,
        tingkat_kesulitan: tingkatKesulitan,
      });

      await apiFetchSseStream(
        '/api/ai/soal/stream',
        {
          method: 'POST',
          body: payload,
          signal: controller.signal,
        },
        ({ event, data }) => {
          if (event === 'progress') {
            const batchItems = Array.isArray(data?.batch) ? (data.batch as GeneratedSoalItem[]) : [];
            if (batchItems.length > 0) {
              collectedBatches = [...collectedBatches, ...batchItems]
                .sort((a, b) => (a.nomor_soal || 0) - (b.nomor_soal || 0))
                .map((item, idx) => ({ ...item, nomor_soal: idx + 1 }));
              setQuestions(collectedBatches);
            }
            setProgressInfo({
              completed: Number(data?.completed) || collectedBatches.length,
              total: Number(data?.total) || jumlahSoal,
            });
          } else if (event === 'done' && Array.isArray(data?.data)) {
            finalQuestions = data.data;
            setQuestions(finalQuestions);
          } else if (event === 'error') {
            streamError = String(data?.error || 'Gagal menghasilkan soal.');
          }
        }
      );

      if (streamError) {
        throw new Error(streamError);
      }

      if (finalQuestions.length === 0 && collectedBatches.length === 0) {
        const res = await apiFetch<{ data: GeneratedSoalItem[] }>('/api/ai/soal', {
          method: 'POST',
          body: payload,
          signal: controller.signal,
        });
        finalQuestions = res.data || [];
        setQuestions(finalQuestions);
      }

      const resultCount = finalQuestions.length || collectedBatches.length;
      setMessage({
        type: 'success',
        text: `Berhasil menyusun ${resultCount} butir soal kontekstual SMK. Periksa atau edit soal sebelum menyimpan atau mengunduh.`,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setMessage({ type: 'error', text: 'Pembuatan soal dihentikan oleh pengguna.' });
      } else {
        setMessage({
          type: 'error',
          text:
            collectedBatches.length > 0
              ? `${err?.message || 'Sebagian batch gagal.'} (${collectedBatches.length} soal yang sudah berhasil tetap ditampilkan di bawah.)`
              : err?.message || 'Gagal menghasilkan soal.',
        });
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
      setProgressInfo(null);
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    await triggerGenerate();
  }

  function updateQuestion(index: number, patch: Partial<GeneratedSoalItem>) {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  function removeQuestion(index: number) {
    setQuestions((prev) =>
      prev
        .filter((_, i) => i !== index)
        .map((q, i) => ({ ...q, nomor_soal: i + 1 }))
    );
  }

  async function handleSaveToBankSoal() {
    if (questions.length === 0) return;
    setSaving(true);
    setMessage(null);
    try {
      const items = questions.map((q) => ({
        judul_paket: `Paket AI - ${judulMateri}`,
        kelas,
        materi: judulMateri,
        bentuk_soal: bentukSoal,
        tingkat_kesulitan: q.tingkat_kesulitan || tingkatKesulitan,
        nomor_soal: q.nomor_soal,
        pertanyaan: q.pertanyaan,
        opsi_a: q.opsi_a || '',
        opsi_b: q.opsi_b || '',
        opsi_c: q.opsi_c || '',
        opsi_d: q.opsi_d || '',
        opsi_e: q.opsi_e || '',
        kunci_jawaban: q.kunci_jawaban,
        dalil_relevan: q.dalil_relevan || '',
        pembahasan: q.pembahasan || '',
        skor: q.skor || (bentukSoal === 'Uraian' ? 10 : 2),
      }));
      const created = await bulkCreateSheetRecords('BANK_SOAL', user, items);
      setMessage({
        type: 'success',
        text: `${created.length} butir soal berhasil disimpan ke database Bank Soal Firestore.`,
      });
    } catch (err: any) {
      setMessage({ type: 'error', text: extractDisplayError(err, 'Gagal menyimpan ke Bank Soal.') });
    } finally {
      setSaving(false);
    }
  }

  async function handleExportExcel() {
    if (questions.length === 0) return;
    await exportSoalToExcel(
      `Soal_PAI_${kelas.replace(/\s+/g, '_')}.xlsx`,
      `NASKAH SOAL PAI & BUDI PEKERTI - ${judulMateri.toUpperCase()}`,
      `Sekolah: ${docMeta.namaSekolah} | Kelas: ${kelas} | Bentuk: ${bentukSoal}`,
      [
        'No',
        'Pertanyaan',
        'Opsi A',
        'Opsi B',
        'Opsi C',
        'Opsi D',
        'Opsi E',
        'Kunci Jawaban',
        'Kesulitan',
        "Dalil Al-Qur'an/Hadis",
        'Pembahasan',
        'Skor',
      ],
      questions.map((q) => [
        q.nomor_soal,
        q.pertanyaan,
        q.opsi_a || '',
        q.opsi_b || '',
        q.opsi_c || '',
        q.opsi_d || '',
        q.opsi_e || '',
        q.kunci_jawaban,
        q.tingkat_kesulitan,
        q.dalil_relevan,
        q.pembahasan,
        q.skor,
      ]),
      effectiveDocMeta
    );
  }

  function buildSoalHtml(): string {
    const soalBlocks = questions
      .map((q) => {
        const optionsHtml =
          bentukSoal === 'Pilihan Ganda'
            ? `<div style="margin-left: 18px; margin-top: 4px; font-size: 10pt;">
                <div>A. ${escapeHtml(q.opsi_a)}</div>
                <div>B. ${escapeHtml(q.opsi_b)}</div>
                <div>C. ${escapeHtml(q.opsi_c)}</div>
                <div>D. ${escapeHtml(q.opsi_d)}</div>
                <div>E. ${escapeHtml(q.opsi_e)}</div>
              </div>`
            : '';
        return `<div style="margin-bottom: 12px; page-break-inside: avoid;">
          <div style="font-size: 10.5pt;"><strong>${q.nomor_soal}.</strong> ${escapeHtml(q.pertanyaan)}</div>
          ${optionsHtml}
        </div>`;
      })
      .join('');

    const kunciRows = questions
      .map(
        (q) => `<tr>
          <td style="border:1px solid #475569; padding:5px 8px; text-align:center; font-size:9.5pt;">${q.nomor_soal}</td>
          <td style="border:1px solid #475569; padding:5px 8px; text-align:center; font-weight:700; font-size:9.5pt;">${escapeHtml(q.kunci_jawaban)}</td>
          <td style="border:1px solid #475569; padding:5px 8px; font-size:9.5pt;">${escapeHtml(q.dalil_relevan)}</td>
          <td style="border:1px solid #475569; padding:5px 8px; font-size:9.5pt;">${escapeHtml(q.pembahasan)}</td>
        </tr>`
      )
      .join('');

    return `
      <div style="margin-bottom: 14px; font-size: 10.5pt;">
        <strong>Materi:</strong> ${escapeHtml(judulMateri)} · <strong>Kelas:</strong> ${escapeHtml(kelas)} · <strong>Bentuk:</strong> ${escapeHtml(bentukSoal)}
      </div>
      ${soalBlocks}
      <div style="margin-top: 22px; border-top: 2px solid #0f294a; padding-top: 12px;">
        <div style="font-weight: 700; font-size: 11pt; margin-bottom: 8px;">KUNCI JAWABAN, DALIL RELEVAN &amp; PEMBAHASAN</div>
        <table style="width:100%; border-collapse:collapse;">
          <thead>
            <tr>
              <th style="border:1px solid #334155; background:#e2e8f0; padding:6px; width:40px; font-size:9.5pt;">No</th>
              <th style="border:1px solid #334155; background:#e2e8f0; padding:6px; width:90px; font-size:9.5pt;">Kunci</th>
              <th style="border:1px solid #334155; background:#e2e8f0; padding:6px; width:28%; font-size:9.5pt;">Dalil Al-Qur'an / Hadis</th>
              <th style="border:1px solid #334155; background:#e2e8f0; padding:6px; font-size:9.5pt;">Pembahasan</th>
            </tr>
          </thead>
          <tbody>${kunciRows}</tbody>
        </table>
      </div>
    `;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Pembuat Soal AI (Kurikulum Merdeka SMK)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Hasilkan hingga 50 soal Pilihan Ganda (opsi A–E proporsional) atau Uraian kontekstual kehidupan siswa SMK lengkap dengan dalil Al-Qur&apos;an/hadis dan pembahasan.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerate} className="mt-5 grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">Judul Materi Pembelajaran</label>
              <FieldAiRecommendButton
                visible={!judulMateri.trim()}
                loading={activeRecField === 'judulMateri' && recLoading}
                onRequest={() => handleRequestAiRec('judulMateri')}
              />
            </div>
            <input
              type="text"
              required
              value={judulMateri}
              onChange={(e) => setJudulMateri(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
            {!judulMateri.trim() && activeRecField === 'judulMateri' && (
              <FieldAiSuggestionsPanel
                fieldLabel="Judul Materi Pembelajaran"
                options={recOptions}
                loading={recLoading}
                error={recError}
                onSelect={(val) => {
                  setJudulMateri(val);
                  setActiveRecField(null);
                }}
                onReload={() => handleRequestAiRec('judulMateri')}
                onClose={() => setActiveRecField(null)}
              />
            )}
          </div>
          <div className="md:col-span-2">
            <div className="flex items-center justify-between gap-1 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">Kelas</label>
              <FieldAiRecommendButton
                visible={!kelas.trim()}
                loading={activeRecField === 'kelas' && recLoading}
                onRequest={() => handleRequestAiRec('kelas')}
              />
            </div>
            <input
              type="text"
              required
              value={kelas}
              onChange={(e) => setKelas(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
            {!kelas.trim() && activeRecField === 'kelas' && (
              <FieldAiSuggestionsPanel
                fieldLabel="Kelas"
                options={recOptions}
                loading={recLoading}
                error={recError}
                onSelect={(val) => {
                  setKelas(val);
                  setActiveRecField(null);
                }}
                onReload={() => handleRequestAiRec('kelas')}
                onClose={() => setActiveRecField(null)}
              />
            )}
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jumlah (1–50)</label>
            <input
              type="number"
              min={1}
              max={50}
              required
              value={jumlahSoal}
              onChange={(e) => setJumlahSoal(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Bentuk Soal</label>
            <select
              value={bentukSoal}
              onChange={(e) => setBentukSoal(e.target.value as 'Pilihan Ganda' | 'Uraian')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="Pilihan Ganda">Pilihan Ganda (A–E)</option>
              <option value="Uraian">Uraian</option>
            </select>
          </div>
          <div className="md:col-span-8">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tingkat Kesulitan</label>
            <select
              value={tingkatKesulitan}
              onChange={(e) => setTingkatKesulitan(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="Proporsional (Mudah, Sedang, Sulit)">Proporsional (Mudah, Sedang, Sulit)</option>
              <option value="Mudah">Mudah (Pemahaman Dasar)</option>
              <option value="Sedang">Sedang (Aplikasi Kontekstual)</option>
              <option value="Sulit">Sulit (HOTS / Penalaran)</option>
            </select>
          </div>
          <div className="md:col-span-4 flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {loading ? 'Menyusun Soal AI...' : `Buat ${jumlahSoal} Soal AI`}
            </button>
          </div>
          <div className="md:col-span-12 border-t border-slate-100 pt-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Kepala Sekolah (Pengesahan)</label>
              <input
                type="text"
                value={kepalaSekolah}
                onChange={(e) => setKepalaSekolah(e.target.value)}
                placeholder="Nama & Gelar Kepala Sekolah"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIP Kepala Sekolah</label>
              <input
                type="text"
                value={nipKepalaSekolah}
                onChange={(e) => setNipKepalaSekolah(e.target.value)}
                placeholder="NIP Kepala Sekolah"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="button"
                disabled={savingSign}
                onClick={handleSaveSignatories}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5 text-[#0F294A]" />
                {savingSign ? 'Menyimpan...' : 'Simpan Kepala Sekolah'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {message && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            message.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{message.text}</span>
          </div>
          {message.type === 'error' && (
            <button
              type="button"
              disabled={loading}
              onClick={triggerGenerate}
              className="rounded-lg border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60"
            >
              {loading ? 'Mencoba Ulang...' : 'Coba Lagi'}
            </button>
          )}
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-sky-200 bg-white p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#0F294A]">
              Sedang menyusun {jumlahSoal} butir soal {bentukSoal} dengan AI
              {progressInfo && progressInfo.completed > 0
                ? ` (${progressInfo.completed}/${progressInfo.total} butir selesai)...`
                : '...'}
            </p>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Hentikan
            </button>
          </div>
          {progressInfo && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-[#0F294A] transition-all duration-300"
                style={{
                  width: `${Math.max(8, Math.min(100, Math.round((progressInfo.completed / Math.max(1, progressInfo.total)) * 100)))}%`,
                }}
              />
            </div>
          )}
          <div className="space-y-2">
            <div className="h-14 w-full animate-pulse rounded-lg bg-slate-100" />
            <div className="h-14 w-full animate-pulse rounded-lg bg-slate-100" />
          </div>
        </div>
      )}

      {questions.length > 0 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="text-xs text-slate-600 space-y-1">
              <p className="font-bold text-slate-900">
                Total {questions.length} Butir Soal Dihasilkan · Dapat Diedit Langsung
              </p>
              {bentukSoal === 'Pilihan Ganda' && (
                <p className="font-mono-num text-slate-500">
                  Sebaran Kunci: A ({keyDistribution.A}) · B ({keyDistribution.B}) · C ({keyDistribution.C}) · D ({keyDistribution.D}) · E ({keyDistribution.E})
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                Unduh Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadWordFile(
                    `Soal_AI_${kelas.replace(/\s+/g, '_')}`,
                    `Naskah Soal ${judulMateri}`,
                    buildSoalHtml(),
                    effectiveDocMeta
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileText className="h-3.5 w-3.5 text-sky-700" />
                Unduh Word
              </button>
              <button
                type="button"
                onClick={() => setPrintOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak / PDF
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveToBankSoal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
              >
                <Database className="h-3.5 w-3.5" />
                {saving ? 'Menyimpan...' : 'Simpan ke Bank Soal'}
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {questions.map((q, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="text-xs font-bold text-[#0F294A] font-mono-num">
                    Soal #{q.nomor_soal} · Tingkat: {q.tingkat_kesulitan} · Skor: {q.skor}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeQuestion(idx)}
                    className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Hapus butir soal ini"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Pertanyaan</label>
                  <textarea
                    rows={2}
                    value={q.pertanyaan}
                    onChange={(e) => updateQuestion(idx, { pertanyaan: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>

                {bentukSoal === 'Pilihan Ganda' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {(['a', 'b', 'c', 'd', 'e'] as const).map((opt) => {
                      const field = `opsi_${opt}` as keyof GeneratedSoalItem;
                      return (
                        <div key={opt} className="flex items-center gap-2">
                          <span className="w-6 text-xs font-bold text-slate-700 uppercase">{opt}.</span>
                          <input
                            type="text"
                            value={String(q[field] || '')}
                            onChange={(e) => updateQuestion(idx, { [field]: e.target.value })}
                            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Kunci Jawaban</label>
                    {bentukSoal === 'Pilihan Ganda' ? (
                      <select
                        value={q.kunci_jawaban}
                        onChange={(e) => updateQuestion(idx, { kunci_jawaban: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                      >
                        {['A', 'B', 'C', 'D', 'E'].map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={q.kunci_jawaban}
                        onChange={(e) => updateQuestion(idx, { kunci_jawaban: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                      />
                    )}
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Dalil Al-Qur&apos;an / Hadis Relevan</label>
                    <input
                      type="text"
                      value={q.dalil_relevan}
                      onChange={(e) => updateQuestion(idx, { dalil_relevan: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Pembahasan</label>
                  <textarea
                    rows={2}
                    value={q.pembahasan}
                    onChange={(e) => updateQuestion(idx, { pembahasan: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <PrintPreviewModal
        open={printOpen}
        title={`Naskah Soal Asesmen - ${judulMateri}`}
        filename={`Soal_AI_${kelas.replace(/\s+/g, '_')}`}
        bodyHtml={buildSoalHtml()}
        meta={effectiveDocMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
