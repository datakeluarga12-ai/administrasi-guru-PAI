import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Edit3,
  FileSpreadsheet,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { HARI_AKTIF_OPTIONS } from '../../data/waliKelasSchemas';
import { extractDisplayError } from '../../lib/firestoreRepo';
import {
  createWaliKelasItem,
  deleteWaliKelasItem,
  updateWaliKelasItem,
} from '../../lib/waliKelasRepo';
import { AuthUser, BaseRecord, FieldDef, WaliKelasRecord } from '../../types/administrasi';
import {
  buildTableHtmlForRecords,
  exportRowsToCsv,
  exportRowsToExcel,
  OfficialDocMeta,
} from '../../utils/exportUtils';
import { PrintPreviewModal } from '../PrintPreviewModal';

function getTodayIndonesianDay(): string {
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return days[new Date().getDay()] || 'Senin';
}

// ---------------------------------------------------------------------------
// 1. JADWAL PIKET KELAS
// ---------------------------------------------------------------------------

interface JadwalPiketKelasPanelProps {
  user: AuthUser;
  kelas: string;
  tahunPelajaran: string;
  semester: string;
  docMeta: OfficialDocMeta;
  records: WaliKelasRecord[];
  students: BaseRecord[];
  onRecordsChanged: () => Promise<void> | void;
  onDocMetaChanged?: () => void;
}

const PIKET_FIELDS: FieldDef[] = [
  { key: 'hari', label: 'Hari', type: 'text' },
  { key: 'koordinator', label: 'Koordinator', type: 'text' },
  { key: 'daftar_petugas', label: 'Petugas Piket', type: 'textarea' },
  { key: 'area_tugas', label: 'Area Tugas', type: 'text' },
  { key: 'catatan', label: 'Catatan', type: 'text' },
];

export const JadwalPiketKelasPanel: React.FC<JadwalPiketKelasPanelProps> = ({
  user,
  kelas,
  tahunPelajaran,
  semester,
  docMeta,
  records,
  students,
  onRecordsChanged,
  onDocMetaChanged,
}) => {
  const todayName = getTodayIndonesianDay();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WaliKelasRecord | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<WaliKelasRecord | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const sorted = useMemo(
    () =>
      [...records].sort(
        (a, b) =>
          HARI_AKTIF_OPTIONS.indexOf(String(a.hari || '')) -
          HARI_AKTIF_OPTIONS.indexOf(String(b.hari || ''))
      ),
    [records]
  );

  function openCreate(defaultDay = HARI_AKTIF_OPTIONS[0]) {
    setEditing(null);
    setForm({
      hari: defaultDay,
      koordinator: '',
      daftar_petugas: '',
      area_tugas: 'Sapu lantai, bersihkan papan tulis, rapikan meja, dan buang sampah',
      catatan: '',
    });
    setErrorMsg('');
    setModalOpen(true);
  }

  function openEdit(rec: WaliKelasRecord) {
    setEditing(rec);
    setForm({
      hari: String(rec.hari || 'Senin'),
      koordinator: String(rec.koordinator || ''),
      daftar_petugas: String(rec.daftar_petugas || ''),
      area_tugas: String(rec.area_tugas || ''),
      catatan: String(rec.catatan || ''),
    });
    setErrorMsg('');
    setModalOpen(true);
  }

  function appendStudentToForm(name: string) {
    const clean = name.trim();
    if (!clean) return;
    const current = String(form.daftar_petugas || '').trim();
    const list = current
      ? current
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
    if (!list.includes(clean)) {
      list.push(clean);
    }
    setForm({
      ...form,
      koordinator: form.koordinator || clean,
      daftar_petugas: list.join(', '),
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!String(form.hari || '').trim() || !String(form.daftar_petugas || '').trim()) {
      setErrorMsg('Hari dan daftar petugas piket wajib diisi.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const data = {
        hari: String(form.hari || 'Senin').trim(),
        koordinator: String(form.koordinator || '').trim() || '-',
        daftar_petugas: String(form.daftar_petugas || '').trim(),
        area_tugas: String(form.area_tugas || '').trim(),
        catatan: String(form.catatan || '').trim(),
      };
      if (editing) {
        await updateWaliKelasItem(
          editing.id,
          user,
          { kelas, tahun_pelajaran: tahunPelajaran, semester, modul: 'JADWAL_PIKET_KELAS', data },
          editing.owner_id,
          editing.created_at
        );
      } else {
        await createWaliKelasItem(user, {
          kelas,
          tahun_pelajaran: tahunPelajaran,
          semester,
          modul: 'JADWAL_PIKET_KELAS',
          data,
        });
      }
      await onRecordsChanged();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menyimpan jadwal piket kelas.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(rec: WaliKelasRecord) {
    setSaving(true);
    try {
      await deleteWaliKelasItem(rec.id);
      setConfirmDelete(null);
      await onRecordsChanged();
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menghapus jadwal piket kelas.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#16A34A]" />
              Jadwal Piket Kebersihan Kelas — {kelas}
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Pembagian tim piket Senin s.d. Sabtu. Hari ini: <strong className="text-[#14532D]">{todayName}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  `Jadwal_Piket_${kelas.replace(/\s+/g, '_')}.xlsx`,
                  `Jadwal Piket Kelas ${kelas}`,
                  PIKET_FIELDS,
                  sorted,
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
                exportRowsToCsv(`Jadwal_Piket_${kelas.replace(/\s+/g, '_')}.csv`, PIKET_FIELDS, sorted)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak
            </button>
            <button
              type="button"
              onClick={() => openCreate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Hari Piket
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Weekly Monday-Saturday Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {HARI_AKTIF_OPTIONS.map((day) => {
            const dayRows = sorted.filter((r) => String(r.hari || '').toLowerCase() === day.toLowerCase());
            const isToday = day.toLowerCase() === todayName.toLowerCase();
            return (
              <div
                key={day}
                className={`rounded-xl border p-3.5 flex flex-col justify-between ${
                  isToday
                    ? 'border-[#16A34A] bg-emerald-50/40'
                    : 'border-[#DCEEE0] bg-[#F7FBF8]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between border-b border-[#DCEEE0] pb-2">
                    <span className="text-xs font-bold text-[#14532D]">{day}</span>
                    <div className="flex items-center gap-2">
                      {isToday && (
                        <span className="text-[11px] font-semibold text-[#15803D]">Hari Ini</span>
                      )}
                      <button
                        type="button"
                        onClick={() => openCreate(day)}
                        className="rounded p-1 text-[#16A34A] hover:bg-white"
                        title={`Tambah piket ${day}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {dayRows.length === 0 ? (
                    <p className="text-xs text-[#4A6B56] py-3">Belum ada petugas piket hari {day}.</p>
                  ) : (
                    dayRows.map((item) => (
                      <div key={item.id} className="rounded-lg border border-[#CBE3D0] bg-white p-2.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[11px] font-semibold text-[#14532D]">
                            Koordinator: {item.koordinator || '-'}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className="rounded p-1 text-[#14532D] hover:bg-[#EAF5EC]"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(item)}
                              className="rounded p-1 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-[#0F2417] leading-relaxed whitespace-pre-line">
                          {item.daftar_petugas}
                        </p>
                        {item.area_tugas && (
                          <p className="text-[11px] text-[#4A6B56]">Tugas: {item.area_tugas}</p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-xl border border-[#CBE3D0] bg-white p-5 shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#DCEEE0] pb-3">
              <h4 className="text-sm font-bold text-[#14532D]">
                {editing ? 'Edit Jadwal Piket Kelas' : 'Tambah Jadwal Piket Kelas'}
              </h4>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1 text-[#4A6B56]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Hari Piket</label>
                <select
                  value={form.hari || 'Senin'}
                  onChange={(e) => setForm({ ...form, hari: e.target.value })}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                >
                  {HARI_AKTIF_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Koordinator Piket</label>
                <input
                  type="text"
                  value={form.koordinator || ''}
                  onChange={(e) => setForm({ ...form, koordinator: e.target.value })}
                  placeholder="Nama siswa koordinator"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                />
              </div>
            </div>

            {students.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">
                  Klik Siswa untuk Menambahkan ke Daftar Petugas:
                </label>
                <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5 rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-2">
                  {students.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => appendStudentToForm(String(s.nama_siswa || ''))}
                      className="rounded border border-[#CBE3D0] bg-white px-2 py-1 text-[11px] font-medium text-[#14532D] hover:bg-[#EAF5EC]"
                    >
                      + {s.nama_siswa}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#14532D] mb-1">Daftar Petugas Piket</label>
              <textarea
                rows={3}
                value={form.daftar_petugas || ''}
                onChange={(e) => setForm({ ...form, daftar_petugas: e.target.value })}
                placeholder="Ahmad Rifai, Siti Nurhaliza, ..."
                className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#14532D] mb-1">Area & Fokus Kebersihan</label>
              <input
                type="text"
                value={form.area_tugas || ''}
                onChange={(e) => setForm({ ...form, area_tugas: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
              />
            </div>

            {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[#CBE3D0] px-3.5 py-2 text-xs font-semibold text-[#14532D]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#CBE3D0] bg-white p-5 shadow-xl space-y-4">
            <h4 className="text-sm font-bold text-[#14532D]">Hapus Jadwal Piket?</h4>
            <p className="text-xs text-[#4A6B56]">
              Hapus jadwal piket hari <strong>{confirmDelete.hari}</strong> untuk kelas {kelas}?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-[#CBE3D0] px-3 py-1.5 text-xs font-semibold text-[#14532D]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleDelete(confirmDelete)}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      <PrintPreviewModal
        open={printOpen}
        title={`Jadwal Piket Kelas ${kelas}`}
        filename={`Jadwal_Piket_${kelas.replace(/\s+/g, '_')}.docx`}
        bodyHtml={buildTableHtmlForRecords(PIKET_FIELDS, sorted)}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. JADWAL PELAJARAN KELAS
// ---------------------------------------------------------------------------

interface JadwalPelajaranPanelProps {
  user: AuthUser;
  kelas: string;
  tahunPelajaran: string;
  semester: string;
  docMeta: OfficialDocMeta;
  records: WaliKelasRecord[];
  onRecordsChanged: () => Promise<void> | void;
  onDocMetaChanged?: () => void;
}

const PELAJARAN_FIELDS: FieldDef[] = [
  { key: 'hari', label: 'Hari', type: 'text' },
  { key: 'jam_ke', label: 'Jam Ke', type: 'text', numeric: true },
  { key: 'waktu', label: 'Waktu', type: 'text', numeric: true },
  { key: 'mata_pelajaran', label: 'Mata Pelajaran', type: 'text' },
  { key: 'guru_pengampu', label: 'Guru Pengampu', type: 'text' },
  { key: 'ruang', label: 'Ruang', type: 'text' },
];

export const JadwalPelajaranPanel: React.FC<JadwalPelajaranPanelProps> = ({
  user,
  kelas,
  tahunPelajaran,
  semester,
  docMeta,
  records,
  onRecordsChanged,
  onDocMetaChanged,
}) => {
  const todayName = getTodayIndonesianDay();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WaliKelasRecord | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<WaliKelasRecord | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const sorted = useMemo(
    () =>
      [...records].sort((a, b) => {
        const dayDiff =
          HARI_AKTIF_OPTIONS.indexOf(String(a.hari || '')) -
          HARI_AKTIF_OPTIONS.indexOf(String(b.hari || ''));
        if (dayDiff !== 0) return dayDiff;
        const ja = parseInt(String(a.jam_ke || '99'), 10) || 99;
        const jb = parseInt(String(b.jam_ke || '99'), 10) || 99;
        return ja - jb;
      }),
    [records]
  );

  function openCreate(defaultDay = HARI_AKTIF_OPTIONS[0]) {
    setEditing(null);
    setForm({
      hari: defaultDay,
      jam_ke: '1 - 2',
      waktu: '07.00 - 08.30',
      mata_pelajaran: '',
      guru_pengampu: '',
      ruang: 'R. Teori',
    });
    setErrorMsg('');
    setModalOpen(true);
  }

  function openEdit(rec: WaliKelasRecord) {
    setEditing(rec);
    setForm({
      hari: String(rec.hari || 'Senin'),
      jam_ke: String(rec.jam_ke || ''),
      waktu: String(rec.waktu || ''),
      mata_pelajaran: String(rec.mata_pelajaran || ''),
      guru_pengampu: String(rec.guru_pengampu || ''),
      ruang: String(rec.ruang || ''),
    });
    setErrorMsg('');
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!String(form.mata_pelajaran || '').trim() || !String(form.guru_pengampu || '').trim()) {
      setErrorMsg('Mata pelajaran dan nama guru pengampu wajib diisi.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const data = {
        hari: String(form.hari || 'Senin').trim(),
        jam_ke: String(form.jam_ke || '').trim(),
        waktu: String(form.waktu || '').trim(),
        mata_pelajaran: String(form.mata_pelajaran || '').trim(),
        guru_pengampu: String(form.guru_pengampu || '').trim(),
        ruang: String(form.ruang || '').trim(),
      };
      if (editing) {
        await updateWaliKelasItem(
          editing.id,
          user,
          { kelas, tahun_pelajaran: tahunPelajaran, semester, modul: 'JADWAL_PELAJARAN', data },
          editing.owner_id,
          editing.created_at
        );
      } else {
        await createWaliKelasItem(user, {
          kelas,
          tahun_pelajaran: tahunPelajaran,
          semester,
          modul: 'JADWAL_PELAJARAN',
          data,
        });
      }
      await onRecordsChanged();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menyimpan jadwal pelajaran kelas.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(rec: WaliKelasRecord) {
    setSaving(true);
    try {
      await deleteWaliKelasItem(rec.id);
      setConfirmDelete(null);
      await onRecordsChanged();
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menghapus jam pelajaran.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#16A34A]" />
              Jadwal Pelajaran Kelas — {kelas}
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Matriks jadwal KBM mingguan Senin s.d. Sabtu kelas {kelas} ({semester} {tahunPelajaran}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  `Jadwal_Pelajaran_${kelas.replace(/\s+/g, '_')}.xlsx`,
                  `Jadwal Pelajaran Kelas ${kelas}`,
                  PELAJARAN_FIELDS,
                  sorted,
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
                exportRowsToCsv(`Jadwal_Pelajaran_${kelas.replace(/\s+/g, '_')}.csv`, PELAJARAN_FIELDS, sorted)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak
            </button>
            <button
              type="button"
              onClick={() => openCreate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Mata Pelajaran
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {HARI_AKTIF_OPTIONS.map((day) => {
            const dayItems = sorted.filter((r) => String(r.hari || '').toLowerCase() === day.toLowerCase());
            const isToday = day.toLowerCase() === todayName.toLowerCase();
            return (
              <div
                key={day}
                className={`rounded-xl border p-3.5 ${
                  isToday ? 'border-[#16A34A] bg-emerald-50/40' : 'border-[#DCEEE0] bg-[#F7FBF8]'
                }`}
              >
                <div className="flex items-center justify-between border-b border-[#DCEEE0] pb-2 mb-2.5">
                  <span className="text-xs font-bold text-[#14532D]">{day}</span>
                  <div className="flex items-center gap-2">
                    {isToday && <span className="text-[11px] font-semibold text-[#15803D]">Hari Ini</span>}
                    <button
                      type="button"
                      onClick={() => openCreate(day)}
                      className="rounded p-1 text-[#16A34A] hover:bg-white"
                      title={`Tambah mapel ${day}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {dayItems.length === 0 ? (
                  <p className="text-xs text-[#4A6B56] py-3">Belum ada jadwal pelajaran.</p>
                ) : (
                  <div className="space-y-2">
                    {dayItems.map((item) => (
                      <div key={item.id} className="rounded-lg border border-[#CBE3D0] bg-white p-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[11px] font-mono-num text-[#4A6B56]">
                            Jam {item.jam_ke || '-'} · {item.waktu || '-'}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className="rounded p-1 text-[#14532D] hover:bg-[#EAF5EC]"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(item)}
                              className="rounded p-1 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="text-xs font-bold text-[#0F2417] mt-0.5">{item.mata_pelajaran}</div>
                        <div className="text-[11px] text-[#4A6B56] mt-0.5">
                          {item.guru_pengampu} {item.ruang ? `· ${item.ruang}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-xl border border-[#CBE3D0] bg-white p-5 shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#DCEEE0] pb-3">
              <h4 className="text-sm font-bold text-[#14532D]">
                {editing ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
              </h4>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1 text-[#4A6B56]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Hari</label>
                <select
                  value={form.hari || 'Senin'}
                  onChange={(e) => setForm({ ...form, hari: e.target.value })}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                >
                  {HARI_AKTIF_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Jam Ke-</label>
                <input
                  type="text"
                  value={form.jam_ke || ''}
                  onChange={(e) => setForm({ ...form, jam_ke: e.target.value })}
                  placeholder="1 - 3"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Rentang Waktu</label>
                <input
                  type="text"
                  value={form.waktu || ''}
                  onChange={(e) => setForm({ ...form, waktu: e.target.value })}
                  placeholder="07.00 - 09.15"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Ruang / Lab</label>
                <input
                  type="text"
                  value={form.ruang || ''}
                  onChange={(e) => setForm({ ...form, ruang: e.target.value })}
                  placeholder="R. Teori 04"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Mata Pelajaran</label>
                <input
                  type="text"
                  value={form.mata_pelajaran || ''}
                  onChange={(e) => setForm({ ...form, mata_pelajaran: e.target.value })}
                  placeholder="Pendidikan Agama Islam dan Budi Pekerti"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Guru Pengampu</label>
                <input
                  type="text"
                  value={form.guru_pengampu || ''}
                  onChange={(e) => setForm({ ...form, guru_pengampu: e.target.value })}
                  placeholder="Nama & Gelar Guru"
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                  required
                />
              </div>
            </div>

            {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[#CBE3D0] px-3.5 py-2 text-xs font-semibold text-[#14532D]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#CBE3D0] bg-white p-5 shadow-xl space-y-4">
            <h4 className="text-sm font-bold text-[#14532D]">Hapus Mata Pelajaran?</h4>
            <p className="text-xs text-[#4A6B56]">
              Hapus jadwal <strong>{confirmDelete.mata_pelajaran}</strong> hari {confirmDelete.hari}?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-[#CBE3D0] px-3 py-1.5 text-xs font-semibold text-[#14532D]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleDelete(confirmDelete)}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      <PrintPreviewModal
        open={printOpen}
        title={`Jadwal Pelajaran Kelas ${kelas}`}
        filename={`Jadwal_Pelajaran_${kelas.replace(/\s+/g, '_')}.docx`}
        bodyHtml={buildTableHtmlForRecords(PELAJARAN_FIELDS, sorted)}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
