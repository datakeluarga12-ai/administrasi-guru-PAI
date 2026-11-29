import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Copy, Edit3, Eye, FileText, Printer, Save, Sparkles } from 'lucide-react';
import { FASE_OPTIONS, SEMESTER_OPTIONS } from '../data/moduleSchemas';
import { createSheetRecord, extractDisplayError, saveSignatories } from '../lib/firestoreRepo';
import { AuthUser } from '../types/administrasi';
import { apiFetch, apiFetchSseStream } from '../utils/api';
import {
  buildOfficialHtmlDocument,
  downloadWordFile,
  ensureSchoolLogoPreloaded,
  OfficialDocMeta,
} from '../utils/exportUtils';
import { markdownToOfficialHtml } from '../utils/markdownToHtml';
import {
  fetchFieldRecommendations,
  FieldAiRecommendButton,
  FieldAiSuggestionsPanel,
} from './FieldAiRecommender';
import { PrintPreviewModal } from './PrintPreviewModal';

const AI_TASK_OPTIONS = [
  'Menyusun Program Tahunan (Prota)',
  'Menyusun Program Semester (Promes)',
  'Membuat Alur Tujuan Pembelajaran (ATP)',
  'Menyusun Modul Ajar Kurikulum Merdeka',
  'Membuat Lembar Kerja Peserta Didik (LKPD)',
  'Membuat Bahan Ajar & Ringkasan Materi',
  'Membuat Kisi-Kisi Soal Asesmen',
  'Membuat Soal dan Kunci Jawaban',
  'Membuat Rubrik Penilaian (Sikap, Pengetahuan, Praktik)',
  'Menganalisis Hasil Asesmen & Tindak Lanjut',
  'Membuat Program Remedial dan Pengayaan',
  'Membuat Laporan Pelaksanaan Pembelajaran',
];

interface AiAsistenViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  initialTask?: string;
  onDocMetaChanged?: () => void;
}

export const AiAsistenView: React.FC<AiAsistenViewProps> = ({ user, docMeta, initialTask, onDocMetaChanged }) => {
  const [jenisTugas, setJenisTugas] = useState(AI_TASK_OPTIONS[0]);
  const [fase, setFase] = useState(FASE_OPTIONS[0]);
  const [kelas, setKelas] = useState('X TKJ 1');
  const [semester, setSemester] = useState(docMeta.semester || SEMESTER_OPTIONS[0]);
  const [topik, setTopik] = useState('Kompetisi dalam Kebaikan dan Etos Kerja (QS. Al-Maidah: 48 & QS. At-Taubah: 105)');
  const [instruksi, setInstruksi] = useState('');

  const [signMeta, setSignMeta] = useState({
    kepalaSekolah: docMeta.kepalaSekolah || '',
    nipKepalaSekolah: docMeta.nipKepalaSekolah || '',
    namaGuru: docMeta.namaGuru || '',
    nipGuru: docMeta.nipGuru || '',
  });
  const [savingSign, setSavingSign] = useState(false);

  const [draftText, setDraftText] = useState('');
  const [viewMode, setViewMode] = useState<'preview' | 'edit'>('preview');
  const [logoReady, setLogoReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const [activeRecField, setActiveRecField] = useState<'topik' | 'instruksi' | null>(null);
  const [recLoading, setRecLoading] = useState(false);
  const [recOptions, setRecOptions] = useState<string[]>([]);
  const [recError, setRecError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setSignMeta({
      kepalaSekolah: docMeta.kepalaSekolah || '',
      nipKepalaSekolah: docMeta.nipKepalaSekolah || '',
      namaGuru: docMeta.namaGuru || '',
      nipGuru: docMeta.nipGuru || '',
    });
  }, [docMeta.kepalaSekolah, docMeta.nipKepalaSekolah, docMeta.namaGuru, docMeta.nipGuru]);

  useEffect(() => {
    ensureSchoolLogoPreloaded().then(() => setLogoReady(true));
  }, []);

  useEffect(() => {
    if (!initialTask) return;
    const found = AI_TASK_OPTIONS.find((opt) => opt.toLowerCase().includes(initialTask.toLowerCase()));
    if (found) setJenisTugas(found);
  }, [initialTask]);

  async function triggerGenerate() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setStatus(null);
    setViewMode('preview');

    let streamedText = '';
    let streamError: string | null = null;

    try {
      await ensureSchoolLogoPreloaded();
      const payload = JSON.stringify({
        jenis_tugas: jenisTugas,
        kelas,
        fase,
        semester,
        topik_atau_konteks: topik,
        instruksi_tambahan: instruksi,
      });

      await apiFetchSseStream(
        '/api/ai/asisten/stream',
        {
          method: 'POST',
          body: payload,
          signal: controller.signal,
        },
        ({ event, data }) => {
          if (event === 'chunk' && typeof data?.text === 'string') {
            streamedText += data.text;
            setDraftText(streamedText);
          } else if (event === 'done' && typeof data?.text === 'string') {
            streamedText = data.text;
            setDraftText(streamedText);
          } else if (event === 'error') {
            streamError = String(data?.error || 'Gagal memproses AI Asisten.');
          }
        }
      );

      if (streamError) {
        throw new Error(streamError);
      }

      if (!streamedText.trim()) {
        const fallbackRes = await apiFetch<{ text: string }>('/api/ai/asisten', {
          method: 'POST',
          body: payload,
          signal: controller.signal,
        });
        streamedText = fallbackRes.text || '';
        setDraftText(streamedText);
      }

      setStatus({
        type: 'success',
        text: 'Dokumen resmi telah disusun rapi lengkap dengan Kop Surat & Logo Sekolah. Anda dapat langsung mencetak, mengunduh Word, atau klik "Edit Teks" untuk menyunting.',
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setStatus({ type: 'error', text: 'Pembuatan dokumen dihentikan oleh pengguna.' });
      } else {
        setStatus({ type: 'error', text: err?.message || 'Gagal memproses AI Asisten.' });
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    await triggerGenerate();
  }

  async function handleSaveArchive() {
    if (!draftText.trim()) return;
    setSaving(true);
    setStatus(null);
    try {
      await createSheetRecord('DOKUMENTASI', user, {
        judul: `${jenisTugas} - ${topik}`,
        kategori: 'Pembelajaran Kelas',
        tanggal: new Date().toISOString().slice(0, 10),
        kelas_atau_sasaran: `${kelas} (${fase})`,
        tautan_drive: '',
        foto_data_url: '',
        deskripsi: draftText,
      });
      setStatus({
        type: 'success',
        text: 'Hasil suntingan berhasil disimpan ke Arsip Dokumentasi & Laporan di Firestore.',
      });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal menyimpan arsip.') });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSignatories() {
    setSavingSign(true);
    setStatus(null);
    try {
      await saveSignatories(user, {
        kepala_sekolah: signMeta.kepalaSekolah.trim(),
        nip_kepala_sekolah: signMeta.nipKepalaSekolah.trim() || '-',
        nama_guru: signMeta.namaGuru.trim(),
        nip_nuptk: signMeta.nipGuru.trim() || '-',
      });
      onDocMetaChanged?.();
      setStatus({
        type: 'success',
        text: 'Nama & NIP Kepala Sekolah serta Guru PAI berhasil disimpan permanen dan diterapkan pada dokumen.',
      });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal menyimpan data penanda tangan.') });
    } finally {
      setSavingSign(false);
    }
  }

  async function handleRequestAiRec(target: 'topik' | 'instruksi') {
    setActiveRecField(target);
    setRecLoading(true);
    setRecError(null);
    setRecOptions([]);
    try {
      const recs = await fetchFieldRecommendations({
        moduleTitle: `AI Asisten Guru PAI - ${jenisTugas}`,
        fieldKey: target === 'topik' ? 'topik_atau_konteks' : 'instruksi_tambahan',
        fieldLabel: target === 'topik' ? 'Materi Pokok / Topik / Data Konteks' : 'Instruksi Khusus Pembuatan Dokumen',
        fieldType: 'textarea',
        fieldPlaceholder:
          target === 'topik'
            ? 'Kompetisi dalam Kebaikan dan Etos Kerja (QS. Al-Maidah: 48 & At-Taubah: 105)'
            : 'Fokuskan pada studi kasus praktik kerja industri TKJ/TKR...',
        currentValues: {
          jenis_tugas: jenisTugas,
          fase,
          kelas,
          semester,
          topik,
          instruksi,
        },
      });
      setRecOptions(recs);
    } catch (err: any) {
      setRecError(err?.message || 'Gagal mengambil rekomendasi AI.');
    } finally {
      setRecLoading(false);
    }
  }

  const effectiveDocMeta = useMemo<OfficialDocMeta>(
    () => ({
      ...docMeta,
      kepalaSekolah: signMeta.kepalaSekolah || docMeta.kepalaSekolah,
      nipKepalaSekolah: signMeta.nipKepalaSekolah || docMeta.nipKepalaSekolah,
      namaGuru: signMeta.namaGuru || docMeta.namaGuru,
      nipGuru: signMeta.nipGuru || docMeta.nipGuru,
    }),
    [docMeta, signMeta]
  );

  const formattedBodyHtml = useMemo(() => markdownToOfficialHtml(draftText), [draftText]);
  const fullOfficialPreviewHtml = useMemo(
    () => buildOfficialHtmlDocument(`${jenisTugas} — ${topik}`, formattedBodyHtml, effectiveDocMeta),
    [jenisTugas, topik, formattedBodyHtml, effectiveDocMeta, logoReady]
  );

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="border-b border-slate-100 pb-4">
          <h2 className="text-lg font-bold text-slate-900">AI Asisten Guru PAI SMK Negeri Karangpucung</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Susun 12 jenis perangkat administrasi pembelajaran PAI dalam format dokumen resmi berlogo sekolah, lengkap dengan tabel terstruktur dan blok tanda tangan siap cetak.
          </p>
        </div>

        <form onSubmit={handleGenerate} className="mt-5 grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jenis Perangkat / Dokumen</label>
            <select
              value={jenisTugas}
              onChange={(e) => setJenisTugas(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              {AI_TASK_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Fase</label>
            <select
              value={fase}
              onChange={(e) => setFase(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              {FASE_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Kelas</label>
            <input
              type="text"
              required
              value={kelas}
              onChange={(e) => setKelas(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Semester</label>
            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              {SEMESTER_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-12">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Materi Pokok / Topik / Data Hasil Asesmen
              </label>
              <FieldAiRecommendButton
                visible={!topik.trim()}
                loading={activeRecField === 'topik' && recLoading}
                onRequest={() => handleRequestAiRec('topik')}
              />
            </div>
            <textarea
              rows={2}
              required
              value={topik}
              onChange={(e) => setTopik(e.target.value)}
              placeholder="Tuliskan materi, TP, atau ringkasan nilai siswa untuk dianalisis..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
            {!topik.trim() && activeRecField === 'topik' && (
              <FieldAiSuggestionsPanel
                fieldLabel="Materi Pokok / Topik"
                options={recOptions}
                loading={recLoading}
                error={recError}
                onSelect={(val) => {
                  setTopik(val);
                  setActiveRecField(null);
                }}
                onReload={() => handleRequestAiRec('topik')}
                onClose={() => setActiveRecField(null)}
              />
            )}
          </div>

          <div className="md:col-span-9">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">Instruksi Khusus (Opsional)</label>
              <FieldAiRecommendButton
                visible={!instruksi.trim()}
                loading={activeRecField === 'instruksi' && recLoading}
                onRequest={() => handleRequestAiRec('instruksi')}
              />
            </div>
            <input
              type="text"
              value={instruksi}
              onChange={(e) => setInstruksi(e.target.value)}
              placeholder="Contoh: Fokuskan pada studi kasus praktik kerja industri TKJ/TKR..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            {!instruksi.trim() && activeRecField === 'instruksi' && (
              <FieldAiSuggestionsPanel
                fieldLabel="Instruksi Khusus"
                options={recOptions}
                loading={recLoading}
                error={recError}
                onSelect={(val) => {
                  setInstruksi(val);
                  setActiveRecField(null);
                }}
                onReload={() => handleRequestAiRec('instruksi')}
                onClose={() => setActiveRecField(null)}
              />
            )}
          </div>
          <div className="md:col-span-3 flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {loading ? 'Menyusun...' : 'Buat Dokumen AI'}
            </button>
          </div>

          <div className="md:col-span-12 border-t border-slate-100 pt-4 mt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <p className="text-xs font-bold text-slate-800">
                Pengesahan Dokumen (Kepala Sekolah &amp; Guru PAI)
              </p>
              <button
                type="button"
                disabled={savingSign}
                onClick={handleSaveSignatories}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5 text-[#0F294A]" />
                {savingSign ? 'Menyimpan...' : 'Simpan ke Identitas'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Kepala Sekolah</label>
                <input
                  type="text"
                  value={signMeta.kepalaSekolah}
                  onChange={(e) => setSignMeta((prev) => ({ ...prev, kepalaSekolah: e.target.value }))}
                  placeholder="Nama & Gelar Kepala Sekolah"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIP Kepala Sekolah</label>
                <input
                  type="text"
                  value={signMeta.nipKepalaSekolah}
                  onChange={(e) => setSignMeta((prev) => ({ ...prev, nipKepalaSekolah: e.target.value }))}
                  placeholder="NIP Kepala Sekolah"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Guru PAI</label>
                <input
                  type="text"
                  value={signMeta.namaGuru}
                  onChange={(e) => setSignMeta((prev) => ({ ...prev, namaGuru: e.target.value }))}
                  placeholder="Nama & Gelar Guru PAI"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIP / NUPTK Guru</label>
                <input
                  type="text"
                  value={signMeta.nipGuru}
                  onChange={(e) => setSignMeta((prev) => ({ ...prev, nipGuru: e.target.value }))}
                  placeholder="NIP / NUPTK Guru"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </form>
      </div>

      {status && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            status.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{status.text}</span>
          </div>
          {status.type === 'error' && (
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
              Sedang menyusun dokumen resmi {jenisTugas} secara bertahap dengan AI...
            </p>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Hentikan
            </button>
          </div>
          {!draftText && (
            <div className="space-y-2">
              <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100" />
              <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
              <div className="h-24 w-full animate-pulse rounded bg-slate-100" />
            </div>
          )}
        </div>
      )}

      {draftText && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'preview' ? 'bg-white text-[#0F294A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Pratinjau Dokumen Resmi
              </button>
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'edit' ? 'bg-white text-[#0F294A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Teks
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(draftText);
                  setStatus({ type: 'success', text: 'Teks dokumen disalin ke papan klip.' });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Teks
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadWordFile(
                    `AI_${jenisTugas.slice(0, 20).replace(/\s+/g, '_')}`,
                    `${jenisTugas} — ${topik}`,
                    formattedBodyHtml,
                    effectiveDocMeta
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileText className="h-3.5 w-3.5 text-sky-700" />
                Unduh Word (.docx)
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
                onClick={handleSaveArchive}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Menyimpan...' : 'Simpan ke Arsip'}
              </button>
            </div>
          </div>

          {viewMode === 'preview' ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-4 md:p-6">
              <div
                className="mx-auto max-w-[210mm] rounded border border-slate-200 bg-white p-6 md:p-10 shadow-sm"
                dangerouslySetInnerHTML={{ __html: fullOfficialPreviewHtml }}
              />
            </div>
          ) : (
            <textarea
              rows={20}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-4 font-mono-num text-xs leading-relaxed text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          )}
        </div>
      )}

      <PrintPreviewModal
        open={printOpen}
        title={`${jenisTugas} — ${topik}`}
        filename={`Dokumen_AI_${kelas.replace(/\s+/g, '_')}`}
        bodyHtml={formattedBodyHtml}
        meta={effectiveDocMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
