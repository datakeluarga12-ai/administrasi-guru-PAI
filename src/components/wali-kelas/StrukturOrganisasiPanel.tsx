import React, { useMemo, useState } from 'react';
import {
  Edit3,
  FileSpreadsheet,
  Network,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { JABATAN_ORGANISASI_OPTIONS } from '../../data/waliKelasSchemas';
import { extractDisplayError } from '../../lib/firestoreRepo';
import {
  bulkCreateWaliKelasItems,
  createWaliKelasItem,
  deleteWaliKelasItem,
  updateWaliKelasItem,
} from '../../lib/waliKelasRepo';
import { AuthUser, BaseRecord, FieldDef, WaliKelasRecord } from '../../types/administrasi';
import {
  buildTableHtmlForRecords,
  escapeHtml,
  exportRowsToExcel,
  OfficialDocMeta,
} from '../../utils/exportUtils';
import { PrintPreviewModal } from '../PrintPreviewModal';

interface StrukturOrganisasiPanelProps {
  user: AuthUser;
  kelas: string;
  tahunPelajaran: string;
  semester: string;
  waliKelasName: string;
  docMeta: OfficialDocMeta;
  records: WaliKelasRecord[];
  students: BaseRecord[];
  onRecordsChanged: () => Promise<void> | void;
  onDocMetaChanged?: () => void;
}

const ORG_FIELDS: FieldDef[] = [
  { key: 'urutan', label: 'Urutan', type: 'number', required: true, numeric: true },
  { key: 'jabatan', label: 'Jabatan', type: 'text', required: true },
  { key: 'nama_siswa', label: 'Nama Pengurus', type: 'text', required: true },
  { key: 'nis_nisn', label: 'NIS / NISN', type: 'text', numeric: true },
  { key: 'periode', label: 'Periode', type: 'text' },
  { key: 'tugas_pokok', label: 'Tugas Pokok', type: 'textarea' },
];

export const StrukturOrganisasiPanel: React.FC<StrukturOrganisasiPanelProps> = ({
  user,
  kelas,
  tahunPelajaran,
  semester,
  waliKelasName,
  docMeta,
  records,
  students,
  onRecordsChanged,
  onDocMetaChanged,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WaliKelasRecord | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<WaliKelasRecord | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const sorted = useMemo(
    () =>
      [...records].sort(
        (a, b) => (Number(a.urutan) || 99) - (Number(b.urutan) || 99)
      ),
    [records]
  );

  const tierKetua = sorted.filter((r) => /ketua/i.test(String(r.jabatan || '')));
  const tierInti = sorted.filter(
    (r) => /sekretaris|bendahara/i.test(String(r.jabatan || ''))
  );
  const tierSeksi = sorted.filter(
    (r) =>
      !/ketua|sekretaris|bendahara/i.test(String(r.jabatan || ''))
  );

  function openCreate() {
    setEditing(null);
    setForm({
      urutan: sorted.length + 1,
      jabatan: JABATAN_ORGANISASI_OPTIONS[0],
      nama_siswa: '',
      nis_nisn: '',
      periode: `TP ${tahunPelajaran}`,
      tugas_pokok: '',
    });
    setErrorMsg('');
    setModalOpen(true);
  }

  function openEdit(rec: WaliKelasRecord) {
    setEditing(rec);
    setForm({
      urutan: Number(rec.urutan) || 1,
      jabatan: String(rec.jabatan || ''),
      nama_siswa: String(rec.nama_siswa || ''),
      nis_nisn: String(rec.nis_nisn || ''),
      periode: String(rec.periode || `TP ${tahunPelajaran}`),
      tugas_pokok: String(rec.tugas_pokok || ''),
    });
    setErrorMsg('');
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!String(form.jabatan || '').trim() || !String(form.nama_siswa || '').trim()) {
      setErrorMsg('Jabatan dan nama pengurus wajib diisi.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const data = {
        urutan: Number(form.urutan) || 1,
        jabatan: String(form.jabatan || '').trim(),
        nama_siswa: String(form.nama_siswa || '').trim(),
        nis_nisn: String(form.nis_nisn || '').trim(),
        periode: String(form.periode || `TP ${tahunPelajaran}`).trim(),
        tugas_pokok: String(form.tugas_pokok || '').trim(),
      };
      if (editing) {
        await updateWaliKelasItem(
          editing.id,
          user,
          { kelas, tahun_pelajaran: tahunPelajaran, semester, modul: 'STRUKTUR_ORGANISASI', data },
          editing.owner_id,
          editing.created_at
        );
      } else {
        await createWaliKelasItem(user, {
          kelas,
          tahun_pelajaran: tahunPelajaran,
          semester,
          modul: 'STRUKTUR_ORGANISASI',
          data,
        });
      }
      await onRecordsChanged();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menyimpan pengurus kelas.'));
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
      setErrorMsg(extractDisplayError(err, 'Gagal menghapus pengurus kelas.'));
    } finally {
      setSaving(false);
    }
  }

  async function handlePopulateTemplate() {
    setSeeding(true);
    setErrorMsg('');
    try {
      const defaults = [
        { urutan: 1, jabatan: 'Ketua Kelas', tugas_pokok: 'Memimpin koordinasi kelas, apel pagi, dan penghubung siswa dengan wali kelas.' },
        { urutan: 2, jabatan: 'Wakil Ketua Kelas', tugas_pokok: 'Membantu ketua kelas dan menggantikan koordinasi bila ketua berhalangan.' },
        { urutan: 3, jabatan: 'Sekretaris I', tugas_pokok: 'Mencatat presensi harian kelas, agenda kelas, dan pengumuman.' },
        { urutan: 4, jabatan: 'Bendahara I', tugas_pokok: 'Mengelola iuran kas kelas secara transparan dan tertib administrasi.' },
        { urutan: 5, jabatan: 'Seksi Kebersihan & 7K', tugas_pokok: 'Mengawasi pelaksanaan piket harian, kebersihan, dan kerapihan ruang kelas.' },
        { urutan: 6, jabatan: 'Seksi Kerohanian / Keagamaan', tugas_pokok: 'Memandu tadarus pagi, doa belajar, dan koordinasi salat berjamaah.' },
        { urutan: 7, jabatan: 'Seksi Keamanan & Ketertiban', tugas_pokok: 'Menjaga ketertiban selama jam pelajaran dan kelengkapan seragam.' },
      ];
      const existingRoles = new Set(sorted.map((r) => String(r.jabatan || '').toLowerCase()));
      const itemsToCreate = defaults
        .filter((d) => !existingRoles.has(d.jabatan.toLowerCase()))
        .map((d, idx) => {
          const picked = students[idx];
          return {
            kelas,
            tahun_pelajaran: tahunPelajaran,
            semester,
            modul: 'STRUKTUR_ORGANISASI' as const,
            data: {
              urutan: d.urutan,
              jabatan: d.jabatan,
              nama_siswa: picked ? String(picked.nama_siswa || `Calon ${d.jabatan}`) : `Belum Ditentukan`,
              nis_nisn: picked ? String(picked.nis_nisn || '') : '',
              periode: `TP ${tahunPelajaran}`,
              tugas_pokok: d.tugas_pokok,
            },
          };
        });
      if (itemsToCreate.length > 0) {
        await bulkCreateWaliKelasItems(user, itemsToCreate);
        await onRecordsChanged();
      }
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal mengisi template struktur organisasi.'));
    } finally {
      setSeeding(false);
    }
  }

  function buildOrgPrintHtml(): string {
    const ketuaHtml = tierKetua
      .map(
        (k) => `<td style="border:1px solid #0f294a; padding:8px; text-align:center; background:#f8fafc;">
          <div style="font-size:8.5pt; color:#475569;">${escapeHtml(k.jabatan)}</div>
          <div style="font-size:10.5pt; font-weight:700;">${escapeHtml(k.nama_siswa)}</div>
        </td>`
      )
      .join('');
    const intiHtml = tierInti
      .map(
        (k) => `<td style="border:1px solid #475569; padding:8px; text-align:center;">
          <div style="font-size:8.5pt; color:#475569;">${escapeHtml(k.jabatan)}</div>
          <div style="font-size:10pt; font-weight:700;">${escapeHtml(k.nama_siswa)}</div>
        </td>`
      )
      .join('');

    return `
      <div style="margin-top:8px;">
        <div style="text-align:center; margin-bottom:14px;">
          <div style="display:inline-block; border:2px solid #0f294a; padding:8px 20px; background:#e2e8f0;">
            <div style="font-size:8.5pt; color:#334155;">WALI KELAS ${escapeHtml(kelas)}</div>
            <div style="font-size:11pt; font-weight:700;">${escapeHtml(waliKelasName || user.nama_lengkap)}</div>
          </div>
        </div>
        ${
          ketuaHtml
            ? `<table style="width:100%; border-collapse:collapse; margin-bottom:10px;"><tr>${ketuaHtml}</tr></table>`
            : ''
        }
        ${
          intiHtml
            ? `<table style="width:100%; border-collapse:collapse; margin-bottom:12px;"><tr>${intiHtml}</tr></table>`
            : ''
        }
        <div style="font-weight:700; margin:12px 0 6px; font-size:10.5pt;">Daftar Lengkap Pengurus & Seksi Kelas ${escapeHtml(kelas)}</div>
        ${buildTableHtmlForRecords(ORG_FIELDS, sorted)}
      </div>
    `;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <Network className="h-4 w-4 text-[#16A34A]" />
              Struktur Organisasi Kelas — {kelas}
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Bagan kepengurusan kelas binaan beserta daftar tugas pokok tiap pengurus.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={seeding}
              onClick={handlePopulateTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-60 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#16A34A]" />
              {seeding ? 'Mengisi...' : 'Isi Template Pengurus'}
            </button>
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  `Struktur_Organisasi_${kelas.replace(/\s+/g, '_')}.xlsx`,
                  `Struktur Organisasi Kelas ${kelas}`,
                  ORG_FIELDS,
                  sorted,
                  docMeta
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              Excel
            </button>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Bagan
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Pengurus
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Visual Hierarchy Diagram */}
        <div className="rounded-xl border border-[#DCEEE0] bg-[#F7FBF8] p-4 space-y-4">
          <div className="flex flex-col items-center">
            <div className="rounded-xl border-2 border-[#14532D] bg-[#14532D] px-5 py-2.5 text-center text-white min-w-[240px]">
              <div className="text-[11px] font-medium text-green-200">Wali Kelas {kelas}</div>
              <div className="text-sm font-bold">{waliKelasName || user.nama_lengkap}</div>
            </div>
            <div className="h-4 w-px bg-[#9AC9A6]" />
          </div>

          {tierKetua.length > 0 && (
            <div className="flex flex-wrap justify-center gap-3">
              {tierKetua.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-[#9AC9A6] bg-white px-4 py-2.5 text-center min-w-[190px]"
                >
                  <div className="text-[11px] font-semibold text-[#16A34A]">{item.jabatan}</div>
                  <div className="text-xs font-bold text-[#0F2417] mt-0.5">{item.nama_siswa}</div>
                </div>
              ))}
            </div>
          )}

          {tierInti.length > 0 && (
            <div className="flex flex-wrap justify-center gap-3 pt-1">
              {tierInti.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-4 py-2 text-center min-w-[175px]"
                >
                  <div className="text-[11px] font-semibold text-[#4A6B56]">{item.jabatan}</div>
                  <div className="text-xs font-bold text-[#0F2417] mt-0.5">{item.nama_siswa}</div>
                </div>
              ))}
            </div>
          )}

          {tierSeksi.length > 0 && (
            <div className="pt-2 border-t border-[#DCEEE0]">
              <p className="text-[11px] font-semibold text-[#4A6B56] text-center mb-2.5">
                Koordinator Seksi Bidang
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {tierSeksi.map((item) => (
                  <div key={item.id} className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2">
                    <div className="text-[11px] font-semibold text-[#14532D]">{item.jabatan}</div>
                    <div className="text-xs font-bold text-[#0F2417] mt-0.5">{item.nama_siswa}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {sorted.length === 0 && (
            <p className="text-center text-xs text-[#4A6B56] py-3">
              Belum ada pengurus terdaftar. Klik &ldquo;Isi Template Pengurus&rdquo; atau &ldquo;Tambah Pengurus&rdquo;.
            </p>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#EAF5EC] text-[#14532D]">
              <tr>
                <th className="px-3 py-2.5 font-semibold w-14 text-center">Urutan</th>
                <th className="px-3 py-2.5 font-semibold">Jabatan</th>
                <th className="px-3 py-2.5 font-semibold">Nama Pengurus</th>
                <th className="px-3 py-2.5 font-semibold">NIS</th>
                <th className="px-3 py-2.5 font-semibold">Tugas Pokok</th>
                <th className="px-3 py-2.5 font-semibold text-right w-24">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCEEE0] bg-white">
              {sorted.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-[#4A6B56]">
                    Belum ada data struktur organisasi kelas.
                  </td>
                </tr>
              ) : (
                sorted.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F7FBF8]">
                    <td className="px-3 py-2.5 text-center font-mono-num">{r.urutan || '-'}</td>
                    <td className="px-3 py-2.5 font-semibold text-[#14532D]">{r.jabatan}</td>
                    <td className="px-3 py-2.5 font-medium text-[#0F2417]">{r.nama_siswa}</td>
                    <td className="px-3 py-2.5 font-mono-num text-[#4A6B56]">{r.nis_nisn || '-'}</td>
                    <td className="px-3 py-2.5 text-[#4A6B56]">{r.tugas_pokok || '-'}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="rounded p-1.5 text-[#14532D] hover:bg-[#EAF5EC]"
                          title="Edit"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(r)}
                          className="rounded p-1.5 text-red-600 hover:bg-red-50"
                          title="Hapus"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-xl border border-[#CBE3D0] bg-white p-5 shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#DCEEE0] pb-3">
              <h4 className="text-sm font-bold text-[#14532D]">
                {editing ? 'Edit Pengurus Kelas' : 'Tambah Pengurus Kelas'}
              </h4>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1 text-[#4A6B56]">
                <X className="h-4 w-4" />
              </button>
            </div>

            {students.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">
                  Pilih Cepat dari Daftar Siswa Kelas {kelas}
                </label>
                <select
                  value=""
                  onChange={(e) => {
                    const s = students.find((st) => st.id === e.target.value);
                    if (s) {
                      setForm((prev) => ({
                        ...prev,
                        nama_siswa: String(s.nama_siswa || ''),
                        nis_nisn: String(s.nis_nisn || ''),
                      }));
                    }
                  }}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417]"
                >
                  <option value="">-- Pilih siswa untuk mengisi otomatis --</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nama_siswa} ({s.nis_nisn || '-'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Urutan Tampil</label>
                <input
                  type="number"
                  min={1}
                  value={form.urutan ?? 1}
                  onChange={(e) => setForm({ ...form, urutan: e.target.value })}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Jabatan</label>
                <input
                  list="jabatan-org-list"
                  value={form.jabatan || ''}
                  onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                  required
                />
                <datalist id="jabatan-org-list">
                  {JABATAN_ORGANISASI_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Nama Pengurus</label>
                <input
                  type="text"
                  value={form.nama_siswa || ''}
                  onChange={(e) => setForm({ ...form, nama_siswa: e.target.value })}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">NIS / NISN</label>
                <input
                  type="text"
                  value={form.nis_nisn || ''}
                  onChange={(e) => setForm({ ...form, nis_nisn: e.target.value })}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#14532D] mb-1">Tugas Pokok</label>
                <textarea
                  rows={2}
                  value={form.tugas_pokok || ''}
                  onChange={(e) => setForm({ ...form, tugas_pokok: e.target.value })}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs"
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
            <h4 className="text-sm font-bold text-[#14532D]">Hapus Pengurus Kelas?</h4>
            <p className="text-xs text-[#4A6B56]">
              Hapus jabatan <strong>{confirmDelete.jabatan}</strong> ({confirmDelete.nama_siswa}) dari struktur kelas?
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
        title={`Struktur Organisasi Kelas ${kelas}`}
        filename={`Struktur_Organisasi_${kelas.replace(/\s+/g, '_')}.docx`}
        bodyHtml={buildOrgPrintHtml()}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
