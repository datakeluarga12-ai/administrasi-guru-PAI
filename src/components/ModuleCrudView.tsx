import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ChevronDown,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FASE_OPTIONS,
  KELAS_OPTIONS,
  MODULE_CONFIGS,
  SEMESTER_OPTIONS,
  TAHUN_PELAJARAN_OPTIONS,
} from '../data/moduleSchemas';
import {
  bulkCreateSheetRecords,
  createSheetRecord,
  deleteSheetRecord,
  extractDisplayError,
  listSheetRows,
  saveSignatories,
  updateSheetRecord,
} from '../lib/firestoreRepo';
import {
  getCachedSupabaseSheetRows,
  subscribeSupabaseWorkspaceChanges,
} from '../lib/supabaseRepo';
import { AuthUser, BaseRecord, SheetName } from '../types/administrasi';
import { apiFetch } from '../utils/api';
import {
  buildDetailHtmlForRecord,
  buildTableHtmlForRecords,
  downloadStudentImportTemplate,
  downloadWordFile,
  ensureSchoolLogoPreloaded,
  exportRowsToCsv,
  exportRowsToExcel,
  OfficialDocMeta,
  parseStudentExcel,
  printOfficialDocument,
} from '../utils/exportUtils';
import {
  fetchFieldRecommendations,
  FieldAiRecommendButton,
  FieldAiSuggestionsPanel,
} from './FieldAiRecommender';
import { AnalisisButirSoalCbtPanel } from './AnalisisButirSoalCbtPanel';
import { AnalisisKetuntasanKkmPanel } from './AnalisisKetuntasanKkmPanel';
import { AnalisisPerbandinganNilaiPanel } from './AnalisisPerbandinganNilaiPanel';
import { KalenderGoogleSyncPanel } from './KalenderGoogleSyncPanel';
import { PenilaianSikapPanel } from './PenilaianSikapPanel';
import { PresensiQrPanel } from './PresensiQrPanel';
import { PrintPreviewModal } from './PrintPreviewModal';
import { RekapNilaiUjianView } from './RekapNilaiUjianView';

const NON_AI_FIELD_KEYS = new Set([
  'nip_nuptk',
  'nip_kepala_sekolah',
  'nis_nisn',
  'npsn',
  'foto_data_url',
  'tautan_drive',
]);

interface ModuleCrudViewProps {
  sheet: SheetName;
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onOpenAiAssistant?: (taskType: string) => void;
  onDataChanged?: () => void;
  onNavigate?: (menuId: string) => void;
}

export const ModuleCrudView: React.FC<ModuleCrudViewProps> = ({
  sheet,
  user,
  docMeta,
  onOpenAiAssistant,
  onDataChanged,
  onNavigate,
}) => {
  const config = MODULE_CONFIGS[sheet];
  const [rows, setRows] = useState<BaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterSemester, setFilterSemester] = useState('');
  const [filterTahun, setFilterTahun] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  const [aiGenerating, setAiGenerating] = useState(false);
  const [printState, setPrintState] = useState<{
    open: boolean;
    title: string;
    filename: string;
    bodyHtml: string;
  }>({ open: false, title: '', filename: '', bodyHtml: '' });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingStudents, setExportingStudents] = useState(false);
  const [quickKepsek, setQuickKepsek] = useState(docMeta.kepalaSekolah || '');
  const [quickNipKepsek, setQuickNipKepsek] = useState(docMeta.nipKepalaSekolah || '');
  const [savingQuickKepsek, setSavingQuickKepsek] = useState(false);

  const [activeAiFieldKey, setActiveAiFieldKey] = useState<string | null>(null);
  const [fieldRecLoading, setFieldRecLoading] = useState(false);
  const [fieldRecOptions, setFieldRecOptions] = useState<string[]>([]);
  const [fieldRecError, setFieldRecError] = useState<string | null>(null);
  const [fillingEmptyAll, setFillingEmptyAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    ensureSchoolLogoPreloaded();
  }, []);

  useEffect(() => {
    setQuickKepsek(docMeta.kepalaSekolah || '');
    setQuickNipKepsek(docMeta.nipKepalaSekolah || '');
  }, [docMeta.kepalaSekolah, docMeta.nipKepalaSekolah]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setExportMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [exportMenuOpen]);

  function showToast(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  }

  async function loadRows(silent = false) {
    const cached =
      !silent && user.authSource === 'supabase'
        ? getCachedSupabaseSheetRows(sheet, user.id, 'all')
        : null;
    if (cached) {
      setRows(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const data = await listSheetRows(sheet, user);
      setRows(data);
    } catch (err: any) {
      if (!silent && !cached) {
        showToast('error', extractDisplayError(err, 'Gagal memuat data dari database.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    setSearch('');
    setFilterSemester('');
    setFilterTahun('');
    setFilterKelas('');
    setExportMenuOpen(false);
    setFormOpen(false);
    setEditingId(null);
    void loadRows(false);

    if (user.authSource === 'supabase') {
      return subscribeSupabaseWorkspaceChanges(
        user.id,
        ['administrasi_items'],
        () => {
          void loadRows(true);
        },
        sheet
      );
    }
    return undefined;
  }, [sheet, user.id, user.authSource]);

  const studentKelasOptions = useMemo(() => {
    if (sheet !== 'DATA_SISWA') return [];
    const unique = new Set<string>(KELAS_OPTIONS);
    for (const r of rows) {
      const k = String(r.kelas || '').trim();
      if (k) unique.add(k);
    }
    return Array.from(unique);
  }, [sheet, rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (filterSemester && r.semester && String(r.semester) !== filterSemester) return false;
      if (filterTahun && r.tahun_pelajaran && String(r.tahun_pelajaran) !== filterTahun) return false;
      if (sheet === 'DATA_SISWA' && filterKelas && String(r.kelas || '').trim() !== filterKelas) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match = Object.values(r).some(
          (val) => typeof val !== 'object' && !String(val).startsWith('data:image') && String(val).toLowerCase().includes(q)
        );
        if (!match) return false;
      }
      return true;
    });
  }, [rows, filterSemester, filterTahun, filterKelas, sheet, search]);

  const presensiSummary = useMemo(() => {
    if (sheet !== 'PRESENSI') return [];
    const map = new Map<string, { nis: string; nama: string; kelas: string; hadir: number; sakit: number; izin: number; alpa: number }>();
    for (const r of filteredRows) {
      const key = `${r.nis_nisn || r.nama_siswa}-${r.kelas || ''}`;
      if (!map.has(key)) {
        map.set(key, {
          nis: r.nis_nisn || '-',
          nama: r.nama_siswa || '-',
          kelas: r.kelas || '-',
          hadir: 0,
          sakit: 0,
          izin: 0,
          alpa: 0,
        });
      }
      const entry = map.get(key)!;
      if (r.status === 'Hadir') entry.hadir++;
      else if (r.status === 'Sakit') entry.sakit++;
      else if (r.status === 'Izin') entry.izin++;
      else if (r.status === 'Alpa') entry.alpa++;
    }
    return Array.from(map.values()).map((item) => {
      const total = item.hadir + item.sakit + item.izin + item.alpa;
      return {
        ...item,
        total,
        persen: total > 0 ? Math.round((item.hadir / total) * 100) : 0,
      };
    });
  }, [sheet, filteredRows]);

  const kalenderSummary = useMemo(() => {
    if (sheet !== 'KALENDER') return null;
    const totalHari = filteredRows.reduce((s, r) => s + (Number(r.jumlah_hari_efektif) || 0), 0);
    const totalMinggu = filteredRows.reduce((s, r) => s + (Number(r.minggu_efektif) || 0), 0);
    const liburCount = filteredRows.filter((r) => r.jenis === 'Hari Libur').length;
    return { totalHari, totalMinggu, liburCount };
  }, [sheet, filteredRows]);

  const piketWeekly = useMemo(() => {
    if (sheet !== 'JADWAL_PIKET') return null;
    const days = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const todayName = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][new Date().getDay()];
    const todayActive = filteredRows.filter(
      (r) =>
        String(r.hari || '').trim().toLowerCase() === todayName.toLowerCase() &&
        String(r.status_aktif || 'Aktif').trim() === 'Aktif'
    );
    const byDay = days.map((day) => ({
      day,
      isToday: day.toLowerCase() === todayName.toLowerCase(),
      items: filteredRows.filter((r) => String(r.hari || '').trim().toLowerCase() === day.toLowerCase()),
    }));
    return { todayName, todayActive, byDay };
  }, [sheet, filteredRows]);

  if (!config) {
    return <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Konfigurasi modul tidak ditemukan.</div>;
  }

  function openCreate() {
    const initial: Record<string, any> = {};
    for (const f of config.fields) {
      if (f.key === 'tahun_pelajaran') initial[f.key] = docMeta.tahunPelajaran || '2026/2027';
      else if (f.key === 'semester') initial[f.key] = docMeta.semester || 'Ganjil';
      else if (f.key === 'penyusun') initial[f.key] = user.nama_lengkap;
      else if (f.key === 'nama_guru') initial[f.key] = docMeta.namaGuru || user.nama_lengkap;
      else if (f.key === 'nip_nuptk') initial[f.key] = docMeta.nipGuru !== '-' ? docMeta.nipGuru : user.nip || '';
      else if (f.key === 'kepala_sekolah') initial[f.key] = docMeta.kepalaSekolah || '';
      else if (f.key === 'nip_kepala_sekolah') initial[f.key] = docMeta.nipKepalaSekolah !== '-' ? docMeta.nipKepalaSekolah : '';
      else if (f.key === 'alamat_sekolah') initial[f.key] = docMeta.alamatSekolah || '';
      else if (f.key === 'guru_disupervisi') initial[f.key] = user.nama_lengkap;
      else if (f.key === 'penanggung_jawab') initial[f.key] = user.nama_lengkap;
      else if (f.key === 'nama_sekolah') initial[f.key] = docMeta.namaSekolah;
      else if (f.key === 'npsn') initial[f.key] = docMeta.npsn;
      else if (f.key === 'mata_pelajaran') initial[f.key] = 'Pendidikan Agama Islam dan Budi Pekerti';
      else if (f.type === 'select' && f.options?.length) initial[f.key] = f.options[0];
      else initial[f.key] = '';
    }
    setEditingId(null);
    setFormData(initial);
    setActiveAiFieldKey(null);
    setFieldRecOptions([]);
    setFieldRecError(null);
    setFormOpen(true);
  }

  function openEdit(row: BaseRecord) {
    setEditingId(row.id);
    setFormData({ ...row });
    setActiveAiFieldKey(null);
    setFieldRecOptions([]);
    setFieldRecError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        const updated = await updateSheetRecord(sheet, editingId, user, formData);
        setRows((prev) => prev.map((r) => (r.id === editingId ? updated : r)));
        showToast('success', 'Perubahan data berhasil disimpan ke database.');
      } else {
        const created = await createSheetRecord(sheet, user, formData);
        setRows((prev) => [created, ...prev]);
        showToast('success', 'Data baru berhasil ditambahkan dan tersimpan otomatis.');
      }
      setFormOpen(false);
      if (sheet === 'IDENTITAS_GURU' || sheet === 'KALENDER') {
        onDataChanged?.();
      }
    } catch (err: any) {
      showToast('error', extractDisplayError(err, 'Gagal menyimpan data.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickSaveKepsek(e: React.FormEvent) {
    e.preventDefault();
    if (!quickKepsek.trim()) {
      showToast('error', 'Nama Kepala Sekolah tidak boleh kosong.');
      return;
    }
    setSavingQuickKepsek(true);
    try {
      await saveSignatories(user, {
        kepala_sekolah: quickKepsek.trim(),
        nip_kepala_sekolah: quickNipKepsek.trim() || '-',
      });
      await loadRows();
      onDataChanged?.();
      showToast('success', 'Nama & NIP Kepala Sekolah berhasil disimpan dan otomatis diterapkan ke semua dokumen cetak/Word.');
    } catch (err: any) {
      showToast('error', extractDisplayError(err, 'Gagal menyimpan Nama & NIP Kepala Sekolah.'));
    } finally {
      setSavingQuickKepsek(false);
    }
  }

  async function handleDelete(row: BaseRecord) {
    try {
      await deleteSheetRecord(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setConfirmDeleteId(null);
      showToast('success', 'Data berhasil dihapus.');
      if (sheet === 'IDENTITAS_GURU' || sheet === 'KALENDER') {
        onDataChanged?.();
      }
    } catch (err: any) {
      showToast('error', extractDisplayError(err, 'Gagal menghapus data.'));
    }
  }

  async function handleGenerateModulAi() {
    if (!formData.judul_modul) {
      showToast('error', 'Isi Judul Modul / Materi Pokok terlebih dahulu sebelum membuat draf AI.');
      return;
    }
    setAiGenerating(true);
    try {
      const res = await apiFetch<{ data: Record<string, string> }>('/api/ai/modul-ajar', {
        method: 'POST',
        body: JSON.stringify({
          judul_modul: formData.judul_modul,
          kelas: formData.kelas || 'X TKJ 1',
          fase: formData.fase || FASE_OPTIONS[0],
          alokasi_waktu: formData.alokasi_waktu || '3 x 45 Menit',
          semester: formData.semester || 'Ganjil',
        }),
      });
      setFormData((prev) => ({ ...prev, ...res.data }));
      showToast('success', 'Draf Modul Ajar AI berhasil disusun. Silakan periksa dan sunting sebelum menyimpan.');
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal menyusun Modul Ajar melalui AI.');
    } finally {
      setAiGenerating(false);
    }
  }

  async function handleExcelImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseStudentExcel(file);
      if (parsed.length === 0) {
        showToast('error', 'File Excel kosong atau kolom Nama Siswa tidak ditemukan.');
        return;
      }
      const created = await bulkCreateSheetRecords(sheet, user, parsed);
      setRows((prev) => [...created, ...prev]);
      showToast('success', `Berhasil mengimpor ${created.length} data siswa dari Excel ke database.`);
    } catch (err: any) {
      showToast('error', extractDisplayError(err, 'Gagal membaca atau mengimpor file Excel.'));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleExportStudentData(format: 'csv' | 'excel') {
    setExportMenuOpen(false);
    if (filteredRows.length === 0) {
      showToast('error', 'Belum ada data siswa yang sesuai filter untuk diekspor.');
      return;
    }

    const tahunSuffix = (filterTahun || docMeta.tahunPelajaran || '2026-2027').replace(/\//g, '-');
    const kelasSuffix = filterKelas ? `_${filterKelas.replace(/\s+/g, '_')}` : '';
    const filename = `Data_Siswa_${tahunSuffix}${kelasSuffix}`;

    if (format === 'csv') {
      try {
        exportRowsToCsv(filename, config.fields, filteredRows);
        showToast('success', `${filteredRows.length} data siswa berhasil diekspor ke format CSV.`);
      } catch (err: any) {
        showToast('error', extractDisplayError(err, 'Gagal mengekspor data siswa ke format CSV.'));
      }
      return;
    }

    setExportingStudents(true);
    try {
      await exportRowsToExcel(filename, config.title, config.fields, filteredRows, docMeta);
      showToast('success', `${filteredRows.length} data siswa berhasil diekspor ke format Excel (.xlsx).`);
    } catch (err: any) {
      showToast('error', extractDisplayError(err, 'Gagal mengekspor data siswa ke format Excel.'));
    } finally {
      setExportingStudents(false);
    }
  }

  function handleImageUpload(fieldKey: string, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showToast('error', 'Ukuran gambar maksimal 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      if (rawUrl.length <= 350000) {
        setFormData((prev) => ({ ...prev, [fieldKey]: rawUrl }));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL('image/jpeg', 0.72);
          setFormData((prev) => ({ ...prev, [fieldKey]: compressed }));
        } else {
          setFormData((prev) => ({ ...prev, [fieldKey]: rawUrl.slice(0, 420000) }));
        }
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  }

  function isAiRecommendableField(field: (typeof config.fields)[number]) {
    return field.type !== 'select' && field.type !== 'image' && !NON_AI_FIELD_KEYS.has(field.key);
  }

  const emptyRecommendableFields = config.fields.filter(
    (f) => isAiRecommendableField(f) && !String(formData[f.key] ?? '').trim()
  );

  async function handleRequestFieldRecommendation(field: (typeof config.fields)[number]) {
    setActiveAiFieldKey(field.key);
    setFieldRecLoading(true);
    setFieldRecError(null);
    setFieldRecOptions([]);
    try {
      const recs = await fetchFieldRecommendations({
        moduleTitle: config.title,
        fieldKey: field.key,
        fieldLabel: field.label,
        fieldType: field.type,
        fieldPlaceholder: field.placeholder,
        currentValues: formData,
      });
      setFieldRecOptions(recs);
    } catch (err: any) {
      setFieldRecError(err?.message || 'Gagal mengambil pilihan rekomendasi AI.');
    } finally {
      setFieldRecLoading(false);
    }
  }

  async function handleFillAllEmptyFieldsWithAi() {
    if (emptyRecommendableFields.length === 0) return;
    setFillingEmptyAll(true);
    try {
      const res = await apiFetch<{ values: Record<string, string> }>('/api/ai/lengkapi-kolom', {
        method: 'POST',
        body: JSON.stringify({
          moduleTitle: config.title,
          emptyFields: emptyRecommendableFields.map((f) => ({
            key: f.key,
            label: f.label,
            type: f.type,
            placeholder: f.placeholder,
          })),
          currentValues: formData,
        }),
      });
      const filled = res.values || {};
      setFormData((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(filled)) {
          if (!String(next[k] ?? '').trim() && v) {
            next[k] = v;
          }
        }
        return next;
      });
      setActiveAiFieldKey(null);
      showToast('success', 'Kolom yang masih kosong berhasil dilengkapi dengan rekomendasi AI. Silakan periksa sebelum menyimpan.');
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal melengkapi kolom kosong dengan AI.');
    } finally {
      setFillingEmptyAll(false);
    }
  }

  const visibleColumns = config.fields
    .filter((f) => f.tableVisible)
    .slice(0, sheet === 'IDENTITAS_GURU' ? 8 : sheet === 'NILAI' ? 11 : sheet === 'PENILAIAN_SIKAP' ? 8 : 6);
  const hasSemesterField = config.fields.some((f) => f.key === 'semester');
  const hasTahunField = config.fields.some((f) => f.key === 'tahun_pelajaran');

  // Auto-computed live previews in form
  const liveNilaiAkhir = (() => {
    if (sheet !== 'NILAI') return null;
    const f = Number(formData.nilai_formatif) || 0;
    const s = Number(formData.nilai_sumatif) || 0;
    const p = Number(formData.nilai_praktik) || 0;
    const pr = Number(formData.nilai_proyek) || 0;
    const akademik = (f + s + p + pr) / 4;
    const hasSikap =
      formData.nilai_sikap !== undefined &&
      formData.nilai_sikap !== '' &&
      formData.nilai_sikap !== null &&
      Number.isFinite(Number(formData.nilai_sikap));
    if (!hasSikap) return Math.round(akademik);
    const sikap = Math.max(0, Math.min(100, Number(formData.nilai_sikap)));
    const bobotRaw = Number(formData.bobot_sikap);
    const bobot = Number.isFinite(bobotRaw) && bobotRaw >= 0 && bobotRaw <= 50 ? Math.round(bobotRaw) : 20;
    if (f === 0 && s === 0 && p === 0 && pr === 0 && sikap > 0) return Math.round(sikap);
    return Math.round((akademik * (100 - bobot) + sikap * bobot) / 100);
  })();

  const liveAnalisisPersen =
    sheet === 'ANALISIS' && Number(formData.jumlah_siswa) > 0
      ? Math.round(((Number(formData.tuntas) || 0) / Number(formData.jumlah_siswa)) * 100)
      : null;

  return (
    <div className="space-y-5">
      {toast && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-1 hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Header & Action Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{config.title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{config.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {config.supportsAiDraft && onOpenAiAssistant && (
              <button
                type="button"
                onClick={() => onOpenAiAssistant(config.aiTaskType || config.shortTitle)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Susun dengan AI
              </button>
            )}
            {config.supportsExcelImport && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelImport}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={downloadStudentImportTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Template Excel
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5 text-emerald-700" />
                  Impor Excel
                </button>
              </>
            )}
            {sheet === 'DATA_SISWA' ? (
              <div ref={exportMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  disabled={exportingStudents}
                  aria-haspopup="menu"
                  aria-expanded={exportMenuOpen}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-[#15803D]" />
                  {exportingStudents ? 'Mengekspor...' : 'Ekspor Data'}
                  <ChevronDown className={`h-3.5 w-3.5 text-[#15803D] transition-transform ${exportMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {exportMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Pilih format ekspor data siswa"
                    className="absolute right-0 z-30 mt-1.5 w-64 rounded-xl border border-[#CBE3D0] bg-white p-1.5 shadow-lg"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleExportStudentData('excel')}
                      className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-[#F3FAF4]"
                    >
                      <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                      <div>
                        <p className="text-xs font-semibold text-slate-800">Ekspor ke Excel (.xlsx)</p>
                        <p className="text-[11px] text-slate-500">Arsip fisik &amp; dokumen sekolah</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleExportStudentData('csv')}
                      className="mt-0.5 flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-[#F3FAF4]"
                    >
                      <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                      <div>
                        <p className="text-xs font-semibold text-slate-800">Ekspor ke CSV (.csv)</p>
                        <p className="text-[11px] text-slate-500">Integrasi aplikasi pihak ketiga</p>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToExcel(
                      `${sheet}_${docMeta.tahunPelajaran.replace('/', '-')}`,
                      config.title,
                      config.fields,
                      filteredRows,
                      docMeta
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                  Unduh Excel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(
                      `${sheet}_${docMeta.tahunPelajaran.replace('/', '-')}`,
                      config.fields,
                      filteredRows
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-700" />
                  Unduh CSV
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() =>
                downloadWordFile(
                  `${sheet}_${docMeta.tahunPelajaran.replace('/', '-')}`,
                  config.title,
                  buildTableHtmlForRecords(config.fields, filteredRows),
                  docMeta
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5 text-sky-700" />
              Unduh Word
            </button>
            <button
              type="button"
              onClick={() =>
                setPrintState({
                  open: true,
                  title: config.title,
                  filename: sheet,
                  bodyHtml: buildTableHtmlForRecords(config.fields, filteredRows),
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Eye className="h-3.5 w-3.5 text-slate-700" />
              Pratinjau
            </button>
            <button
              type="button"
              onClick={() =>
                printOfficialDocument(
                  config.title,
                  buildTableHtmlForRecords(config.fields, filteredRows),
                  docMeta
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-[#0F294A] hover:bg-sky-100 whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5 text-[#0F294A]" />
              Cetak (Print)
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163864] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Data
            </button>
          </div>
        </div>

        {/* Search and Filters */}
        <div className="mt-4 flex flex-col sm:flex-row gap-3 border-t border-slate-100 pt-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Cari pada ${config.shortTitle}...`}
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          {hasSemesterField && (
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700 bg-white focus:border-sky-600 focus:outline-none"
            >
              <option value="">Semua Semester</option>
              {SEMESTER_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  Semester {s}
                </option>
              ))}
            </select>
          )}
          {sheet === 'DATA_SISWA' && (
            <select
              value={filterKelas}
              onChange={(e) => setFilterKelas(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700 bg-white focus:border-sky-600 focus:outline-none"
            >
              <option value="">Semua Kelas</option>
              {studentKelasOptions.map((k) => (
                <option key={k} value={k}>
                  Kelas {k}
                </option>
              ))}
            </select>
          )}
          {hasTahunField && (
            <select
              value={filterTahun}
              onChange={(e) => setFilterTahun(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700 bg-white focus:border-sky-600 focus:outline-none"
            >
              <option value="">Semua Tahun Pelajaran</option>
              {TAHUN_PELAJARAN_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  TP {t}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Quick Kepala Sekolah & NIP Editor on IDENTITAS_GURU */}
      {sheet === 'IDENTITAS_GURU' && (
        <form
          onSubmit={handleQuickSaveKepsek}
          className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Kepala Sekolah (Pengesahan Dokumen)
            </label>
            <input
              type="text"
              required
              value={quickKepsek}
              onChange={(e) => setQuickKepsek(e.target.value)}
              placeholder="Contoh: Drs. H. Sulistyo Hadi, M.Pd."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">NIP Kepala Sekolah</label>
            <input
              type="text"
              value={quickNipKepsek}
              onChange={(e) => setQuickNipKepsek(e.target.value)}
              placeholder="Contoh: 196804121994031008"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={savingQuickKepsek}
              className="w-full rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
            >
              {savingQuickKepsek ? 'Menyimpan...' : 'Simpan Kepala Sekolah & NIP'}
            </button>
          </div>
        </form>
      )}

      {/* Special Summary Strip for KALENDER */}
      {kalenderSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Total Hari Efektif Tercatat</p>
            <p className="mt-1 text-2xl font-bold text-[#0F294A] font-mono-num">{kalenderSummary.totalHari} Hari</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Analisis Minggu Efektif</p>
            <p className="mt-1 text-2xl font-bold text-sky-700 font-mono-num">{kalenderSummary.totalMinggu} Minggu</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Agenda Hari Libur Tercatat</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">{kalenderSummary.liburCount} Agenda</p>
          </div>
        </div>
      )}

      {/* Google Calendar Sync Integration for KALENDER */}
      {sheet === 'KALENDER' && (
        <KalenderGoogleSyncPanel
          rows={filteredRows}
          allRows={rows}
          docMeta={docMeta}
          onToast={showToast}
        />
      )}

      {/* Weekly Picket Grid & Today's Reminder for JADWAL_PIKET */}
      {piketWeekly && (
        <div className="space-y-4">
          {piketWeekly.todayActive.length > 0 && (
            <div
              role="status"
              className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3"
            >
              <div className="rounded-lg bg-amber-200/80 p-2 text-amber-900 shrink-0">
                <BellRing className="h-4 w-4" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-amber-950">
                  Pengingat Piket Hari Ini ({piketWeekly.todayName})
                </p>
                {piketWeekly.todayActive.map((item) => (
                  <p key={item.id} className="text-xs text-amber-900">
                    <strong>{item.nama_guru}</strong> · {item.waktu_piket} · Pos: {item.lokasi_pos} —{' '}
                    {item.tugas_piket}
                  </p>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5">
            <h3 className="text-sm font-bold text-[#0F2417] mb-3">
              Jadwal Piket Mingguan (Senin–Sabtu)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {piketWeekly.byDay.map((slot) => (
                <div
                  key={slot.day}
                  className={`rounded-xl border p-3.5 space-y-2 ${
                    slot.isToday
                      ? 'border-amber-400 bg-amber-50/70'
                      : 'border-[#CBE3D0] bg-[#F8FCF9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#E2F0E5] pb-2">
                    <span className="text-xs font-bold text-[#14532D]">{slot.day}</span>
                    {slot.isToday && (
                      <span className="rounded bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                        Hari Ini
                      </span>
                    )}
                  </div>
                  {slot.items.length === 0 ? (
                    <p className="text-[11px] text-[#4A6B56]">Belum ada petugas piket terjadwal.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {slot.items.map((p) => (
                        <div key={p.id} className="rounded-lg border border-[#CBE3D0] bg-white p-2 text-[11px]">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-[#0F2417] truncate">{p.nama_guru}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                p.status_aktif === 'Aktif'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {p.status_aktif || 'Aktif'}
                            </span>
                          </div>
                          <p className="text-[#4A6B56] mt-0.5">
                            {p.waktu_piket} · {p.lokasi_pos}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Real-time QR Attendance Panel for PRESENSI */}
      {sheet === 'PRESENSI' && (
        <PresensiQrPanel
          user={user}
          docMeta={docMeta}
          onToast={showToast}
          onSynced={() => {
            loadRows();
            onDataChanged?.();
          }}
        />
      )}

      {/* Automatic Attendance Summary for PRESENSI */}
      {sheet === 'PRESENSI' && presensiSummary.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Rekap Kehadiran Otomatis per Peserta Didik</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3 py-2 font-semibold">NIS/NISN</th>
                  <th className="px-3 py-2 font-semibold">Nama Siswa</th>
                  <th className="px-3 py-2 font-semibold">Kelas</th>
                  <th className="px-3 py-2 font-semibold text-right">Hadir</th>
                  <th className="px-3 py-2 font-semibold text-right">Sakit</th>
                  <th className="px-3 py-2 font-semibold text-right">Izin</th>
                  <th className="px-3 py-2 font-semibold text-right">Alpa</th>
                  <th className="px-3 py-2 font-semibold text-right">Persentase Hadir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {presensiSummary.map((p, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num text-slate-600">{p.nis}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{p.nama}</td>
                    <td className="px-3 py-2 text-slate-600">{p.kelas}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-emerald-700 font-semibold">{p.hadir}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-amber-700">{p.sakit}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-sky-700">{p.izin}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-red-700">{p.alpa}</td>
                    <td className="px-3 py-2 text-right font-mono-num font-bold text-[#0F294A]">{p.persen}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Automatic CBT Item Analysis Panel for ANALISIS */}
      {sheet === 'ANALISIS' && (
        <AnalisisButirSoalCbtPanel
          user={user}
          docMeta={docMeta}
          onAnalysisSaved={() => {
            loadRows();
            onDataChanged?.();
          }}
        />
      )}

      {/* Automatic CBT Student Exam Score Recap Panel & KKM Mastery Analysis for NILAI */}
      {sheet === 'NILAI' && (
        <>
          <RekapNilaiUjianView
            user={user}
            docMeta={docMeta}
            compact
            onSynced={() => {
              loadRows();
              onDataChanged?.();
            }}
            onDocMetaChanged={onDataChanged}
          />
          <AnalisisKetuntasanKkmPanel
            rows={filteredRows}
            user={user}
            docMeta={docMeta}
            onToast={showToast}
            onRemedialSynced={() => onDataChanged?.()}
          />
          <AnalisisPerbandinganNilaiPanel
            rows={rows}
            user={user}
            docMeta={docMeta}
          />
        </>
      )}

      {/* Daily Attitude Observation & Final Grade Integration for PENILAIAN_SIKAP */}
      {sheet === 'PENILAIAN_SIKAP' && (
        <PenilaianSikapPanel
          rows={rows}
          user={user}
          docMeta={docMeta}
          onToast={showToast}
          onRecordsChanged={() => {
            loadRows();
            onDataChanged?.();
          }}
          onOpenNilaiModule={onNavigate ? () => onNavigate('NILAI') : undefined}
        />
      )}

      {/* Data Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-800">Belum ada data pada {config.shortTitle}</p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan data baru secara manual{config.supportsExcelImport ? ' atau impor dari file Excel' : ''}.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163864]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Data Pertama
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3 font-semibold w-12">No</th>
                  {sheet === 'DOKUMENTASI' && <th className="px-4 py-3 font-semibold">Foto</th>}
                  {visibleColumns.map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-3 font-semibold ${col.numeric ? 'text-right' : 'text-left'}`}
                    >
                      {col.label}
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row, idx) => {
                  const canModify = user.role === 'admin' || row.owner_id === user.id;
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono-num text-slate-500">{idx + 1}</td>
                      {sheet === 'DOKUMENTASI' && (
                        <td className="px-4 py-3">
                          {row.foto_data_url ? (
                            <img
                              src={row.foto_data_url}
                              alt={row.judul || 'Dokumentasi'}
                              className="h-10 w-14 rounded object-cover border border-slate-200"
                            />
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      )}
                      {visibleColumns.map((col) => (
                        <td
                          key={col.key}
                          className={`px-4 py-3 text-slate-700 max-w-[260px] truncate ${
                            col.numeric ? 'text-right font-mono-num' : ''
                          }`}
                          title={String(row[col.key] ?? '')}
                        >
                          {row[col.key] !== undefined && row[col.key] !== '' ? String(row[col.key]) : '-'}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setPrintState({
                                open: true,
                                title: config.title,
                                filename: `${sheet}_${row.id}`,
                                bodyHtml: buildDetailHtmlForRecord(config.shortTitle, config.fields, row),
                              })
                            }
                            title="Pratinjau Detail & Word"
                            className="rounded p-1.5 text-slate-600 hover:bg-sky-50 hover:text-sky-700"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              printOfficialDocument(
                                config.title,
                                buildDetailHtmlForRecord(config.shortTitle, config.fields, row),
                                docMeta
                              )
                            }
                            title="Cetak Langsung (Print)"
                            className="rounded p-1.5 text-slate-600 hover:bg-sky-50 hover:text-[#0F294A]"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          {canModify && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(row)}
                                title="Edit"
                                className="rounded p-1.5 text-slate-600 hover:bg-sky-50 hover:text-sky-700"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              {confirmDeleteId === row.id ? (
                                <span className="inline-flex items-center gap-1 ml-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(row)}
                                    className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                                  >
                                    Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                                  >
                                    Batal
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(row.id)}
                                  title="Hapus"
                                  className="rounded p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingId ? `Edit ${config.shortTitle}` : `Tambah ${config.shortTitle}`}
                </h3>
                <p className="text-xs text-slate-500">Data tersimpan otomatis ke database sekolah</p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="overflow-y-auto p-6 space-y-4">
              {/* Integrated AI Generator inside MODUL_AJAR form */}
              {sheet === 'MODUL_AJAR' && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#0F294A]">Generator Modul Ajar Otomatis (AI)</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Isi Judul Modul, Fase, Kelas, dan Alokasi Waktu di bawah, lalu klik tombol untuk mengisi draf 19 komponen secara otomatis. Anda tetap dapat mengedit seluruh isinya sebelum menyimpan.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiGenerating}
                    onClick={handleGenerateModulAi}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {aiGenerating ? 'Menyusun Modul...' : 'Buat Draf dengan AI'}
                  </button>
                </div>
              )}

              {/* Contextual AI Helper for Empty Columns */}
              {emptyRecommendableFields.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-xs text-slate-700">
                    <span className="font-semibold text-[#0F294A]">
                      {emptyRecommendableFields.length} kolom belum diisi.
                    </span>{' '}
                    Klik tombol <span className="font-semibold text-sky-800">Rekomendasi AI</span> pada masing-masing kolom kosong untuk memilih saran, atau lengkapi sekaligus.
                  </div>
                  <button
                    type="button"
                    disabled={fillingEmptyAll}
                    onClick={handleFillAllEmptyFieldsWithAi}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {fillingEmptyAll ? 'Melengkapi...' : 'Lengkapi Kolom Kosong (AI)'}
                  </button>
                </div>
              )}

              {/* Live computation feedback for NILAI & ANALISIS */}
              {sheet === 'NILAI' && liveNilaiAkhir !== null && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 flex items-center justify-between">
                  <span>
                    Pratinjau Nilai Akhir Otomatis{' '}
                    {formData.nilai_sikap !== undefined && formData.nilai_sikap !== ''
                      ? `(Akademik + Sikap bobot ${Number(formData.bobot_sikap) || 20}%)`
                      : '(Rata-rata 4 komponen)'}
                    :
                  </span>
                  <span className="font-mono-num font-bold text-[#0F294A] text-sm">{liveNilaiAkhir}</span>
                </div>
              )}
              {sheet === 'ANALISIS' && liveAnalisisPersen !== null && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 flex items-center justify-between">
                  <span>Persentase Ketercapaian Otomatis:</span>
                  <span className="font-mono-num font-bold text-[#0F294A] text-sm">{liveAnalisisPersen}%</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {config.fields.map((field) => {
                  const spanClass = field.colSpan === 2 ? 'sm:col-span-2' : '';
                  const value = formData[field.key] ?? '';
                  const isEmpty = String(value).trim() === '';
                  const showAiButton = isEmpty && isAiRecommendableField(field);
                  const isActiveAiPanel = isEmpty && activeAiFieldKey === field.key;

                  return (
                    <div key={field.key} className={spanClass}>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-semibold text-slate-700">
                          {field.label}
                          {field.required && <span className="text-red-600 ml-0.5">*</span>}
                        </label>
                        <FieldAiRecommendButton
                          visible={showAiButton}
                          loading={isActiveAiPanel && fieldRecLoading}
                          onRequest={() => handleRequestFieldRecommendation(field)}
                        />
                      </div>

                      {field.type === 'textarea' ? (
                        <textarea
                          rows={3}
                          required={field.required}
                          value={value}
                          onChange={(e) => setFormData((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          placeholder={field.placeholder}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                        />
                      ) : field.type === 'select' ? (
                        <select
                          required={field.required}
                          value={value}
                          onChange={(e) => setFormData((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                        >
                          <option value="">-- Pilih --</option>
                          {field.options?.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'image' ? (
                        <div className="space-y-2">
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleImageUpload(field.key, e)}
                            className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-sky-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-sky-800 hover:file:bg-sky-100"
                          />
                          {value && (
                            <img
                              src={value}
                              alt="Pratinjau foto"
                              className="h-36 rounded-lg border border-slate-200 object-cover"
                            />
                          )}
                        </div>
                      ) : (
                        <input
                          type={field.type}
                          required={field.required}
                          value={value}
                          onChange={(e) => setFormData((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          placeholder={field.placeholder}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                        />
                      )}

                      {isActiveAiPanel && (
                        <FieldAiSuggestionsPanel
                          fieldLabel={field.label}
                          options={fieldRecOptions}
                          loading={fieldRecLoading}
                          error={fieldRecError}
                          onSelect={(chosen) => {
                            setFormData((prev) => ({ ...prev, [field.key]: chosen }));
                            setActiveAiFieldKey(null);
                          }}
                          onReload={() => handleRequestFieldRecommendation(field)}
                          onClose={() => setActiveAiFieldKey(null)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Simpan Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PrintPreviewModal
        open={printState.open}
        title={printState.title}
        filename={printState.filename}
        bodyHtml={printState.bodyHtml}
        meta={docMeta}
        user={user}
        onClose={() => setPrintState((prev) => ({ ...prev, open: false }))}
        onMetaSaved={onDataChanged}
      />
    </div>
  );
};
