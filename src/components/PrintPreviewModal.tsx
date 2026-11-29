import React, { useEffect, useState } from 'react';
import { Check, FileText, PenLine, Printer, Save, X } from 'lucide-react';
import { saveSignatories } from '../lib/firestoreRepo';
import { AuthUser } from '../types/administrasi';
import {
  buildOfficialHtmlDocument,
  downloadWordFile,
  ensureSchoolLogoPreloaded,
  OfficialDocMeta,
  printOfficialDocument,
} from '../utils/exportUtils';

interface PrintPreviewModalProps {
  open: boolean;
  title: string;
  filename: string;
  bodyHtml: string;
  meta: OfficialDocMeta;
  user?: AuthUser;
  onClose: () => void;
  onMetaSaved?: () => void;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  open,
  title,
  filename,
  bodyHtml,
  meta,
  user,
  onClose,
  onMetaSaved,
}) => {
  const [, setLogoLoaded] = useState(false);
  const [showSignEditor, setShowSignEditor] = useState(false);
  const [localMeta, setLocalMeta] = useState<OfficialDocMeta>(meta);
  const [savingSign, setSavingSign] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setLocalMeta(meta);
  }, [meta, open]);

  useEffect(() => {
    if (open) {
      ensureSchoolLogoPreloaded().then(() => setLogoLoaded(true));
    }
  }, [open]);

  if (!open) return null;

  async function handleSaveSignatories() {
    if (!user) return;
    setSavingSign(true);
    setSavedFlag(false);
    try {
      await saveSignatories(user, {
        kepala_sekolah: localMeta.kepalaSekolah,
        nip_kepala_sekolah: localMeta.nipKepalaSekolah,
        nama_guru: localMeta.namaGuru,
        nip_nuptk: localMeta.nipGuru,
      });
      setSavedFlag(true);
      onMetaSaved?.();
      window.setTimeout(() => setSavedFlag(false), 2500);
    } catch {
      // Keep local override active even if save fails
    } finally {
      setSavingSign(false);
    }
  }

  const fullDocumentHtml = buildOfficialHtmlDocument(title, bodyHtml, localMeta);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:bg-white print:p-0">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl print:max-h-none print:border-0 print:shadow-none">
        <div className="no-print border-b border-slate-200 bg-slate-50 px-5 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Pratinjau Dokumen Resmi &amp; Cetak PDF</h3>
              <p className="text-xs text-slate-500">
                Format A4 · {localMeta.namaSekolah} · TP {localMeta.tahunPelajaran}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSignEditor((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 ${
                  showSignEditor
                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <PenLine className="h-3.5 w-3.5" />
                Kepala Sekolah &amp; NIP
              </button>
              <button
                type="button"
                onClick={() => downloadWordFile(filename, title, bodyHtml, localMeta)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5 text-sky-700" />
                Unduh Word (.docx)
              </button>
              <button
                type="button"
                onClick={() => printOfficialDocument(title, bodyHtml, localMeta)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163864] whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak / Simpan PDF
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup pratinjau"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {showSignEditor && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Kepala Sekolah</label>
                <input
                  type="text"
                  value={localMeta.kepalaSekolah}
                  onChange={(e) => setLocalMeta({ ...localMeta, kepalaSekolah: e.target.value })}
                  placeholder="Nama & Gelar Kepala Sekolah"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIP Kepala Sekolah</label>
                <input
                  type="text"
                  value={localMeta.nipKepalaSekolah}
                  onChange={(e) => setLocalMeta({ ...localMeta, nipKepalaSekolah: e.target.value })}
                  placeholder="NIP Kepala Sekolah"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Guru PAI</label>
                <input
                  type="text"
                  value={localMeta.namaGuru}
                  onChange={(e) => setLocalMeta({ ...localMeta, namaGuru: e.target.value })}
                  placeholder="Nama & Gelar Guru"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIP / NUPTK Guru</label>
                <input
                  type="text"
                  value={localMeta.nipGuru}
                  onChange={(e) => setLocalMeta({ ...localMeta, nipGuru: e.target.value })}
                  placeholder="NIP/NUPTK Guru"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num text-slate-900"
                />
              </div>
              <div>
                <button
                  type="button"
                  disabled={savingSign}
                  onClick={handleSaveSignatories}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0F294A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
                >
                  {savedFlag ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                  {savedFlag ? 'Tersimpan' : savingSign ? 'Menyimpan...' : 'Simpan Permanen'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="overflow-y-auto bg-slate-100 p-6 print:overflow-visible print:bg-white print:p-0">
          <div
            className="mx-auto max-w-[210mm] rounded border border-slate-200 bg-white p-8 shadow-sm print:max-w-none print:border-0 print:p-0 print:shadow-none"
            dangerouslySetInnerHTML={{ __html: fullDocumentHtml }}
          />
        </div>
      </div>
    </div>
  );
};
