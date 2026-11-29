import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Grid3X3,
  Printer,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { extractDisplayError } from '../../lib/firestoreRepo';
import { upsertWaliKelasSingleton } from '../../lib/waliKelasRepo';
import { AuthUser, BaseRecord, WaliKelasRecord } from '../../types/administrasi';
import { escapeHtml, OfficialDocMeta } from '../../utils/exportUtils';
import { PrintPreviewModal } from '../PrintPreviewModal';

interface DenahTempatDudukPanelProps {
  user: AuthUser;
  kelas: string;
  tahunPelajaran: string;
  semester: string;
  docMeta: OfficialDocMeta;
  students: BaseRecord[];
  existingRecord: WaliKelasRecord | null;
  onSaved: (record: WaliKelasRecord) => void;
  onDocMetaChanged?: () => void;
}

export const DenahTempatDudukPanel: React.FC<DenahTempatDudukPanelProps> = ({
  user,
  kelas,
  tahunPelajaran,
  semester,
  docMeta,
  students,
  existingRecord,
  onSaved,
  onDocMetaChanged,
}) => {
  const [rows, setRows] = useState<number>(5);
  const [cols, setCols] = useState<number>(6);
  const [modeMeja, setModeMeja] = useState<'Berpasangan' | 'Tunggal'>('Berpasangan');
  const [catatanDenah, setCatatanDenah] = useState<string>('');
  const [seats, setSeats] = useState<Record<string, string>>({});
  const [selectedCell, setSelectedCell] = useState<string | null>(null);
  const [customInput, setCustomInput] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => {
    const d = existingRecord?.data || {};
    const nextRows = Math.max(2, Math.min(8, Number(d.jumlah_baris) || 5));
    const nextCols = Math.max(2, Math.min(8, Number(d.jumlah_kolom) || 6));
    setRows(nextRows);
    setCols(nextCols);
    setModeMeja(d.mode_meja === 'Tunggal' ? 'Tunggal' : 'Berpasangan');
    setCatatanDenah(String(d.catatan_denah || ''));
    const rawSeats = d.seats && typeof d.seats === 'object' && !Array.isArray(d.seats) ? d.seats : {};
    const cleanSeats: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawSeats)) {
      if (typeof v === 'string' && v.trim()) {
        cleanSeats[k] = v.trim();
      }
    }
    setSeats(cleanSeats);
    setSelectedCell(null);
    setFeedback(null);
  }, [existingRecord, kelas, tahunPelajaran, semester]);

  const assignedNames = useMemo(() => new Set(Object.values(seats).map((v) => v.toLowerCase())), [seats]);

  const sortedStudents = useMemo(
    () =>
      [...students].sort((a, b) =>
        String(a.nama_siswa || '').localeCompare(String(b.nama_siswa || ''), 'id-ID')
      ),
    [students]
  );

  const filteredPickerStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return sortedStudents;
    return sortedStudents.filter(
      (s) =>
        String(s.nama_siswa || '').toLowerCase().includes(q) ||
        String(s.nis_nisn || '').toLowerCase().includes(q)
    );
  }, [sortedStudents, studentSearch]);

  const occupiedCount = useMemo(() => {
    let total = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (seats[`${r}-${c}`]) total++;
      }
    }
    return total;
  }, [seats, rows, cols]);

  function handleAutoFill(shuffle = false) {
    if (sortedStudents.length === 0) {
      setFeedback({ type: 'err', text: 'Belum ada data siswa di kelas ini untuk diisikan ke denah.' });
      return;
    }
    const list = sortedStudents.map((s) => String(s.nama_siswa || '').trim()).filter(Boolean);
    if (shuffle) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    const nextSeats: Record<string, string> = {};
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (idx < list.length) {
          nextSeats[`${r}-${c}`] = list[idx];
          idx++;
        }
      }
    }
    setSeats(nextSeats);
    setFeedback({
      type: 'ok',
      text: shuffle
        ? `${idx} siswa diacak ke posisi bangku. Klik Simpan Denah untuk menyimpan.`
        : `${idx} siswa diisikan urut abjad ke denah. Klik Simpan Denah untuk menyimpan.`,
    });
  }

  function handleClearAll() {
    setSeats({});
    setSelectedCell(null);
    setFeedback({ type: 'ok', text: 'Denah dikosongkan. Klik Simpan Denah untuk menyimpan perubahan.' });
  }

  function assignSeat(cellKey: string, studentName: string) {
    const clean = studentName.trim();
    setSeats((prev) => {
      const next = { ...prev };
      if (!clean) {
        delete next[cellKey];
      } else {
        next[cellKey] = clean;
      }
      return next;
    });
    setSelectedCell(null);
    setCustomInput('');
    setStudentSearch('');
  }

  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      const trimmedSeats: Record<string, string> = {};
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const key = `${r}-${c}`;
          if (seats[key]) trimmedSeats[key] = seats[key];
        }
      }
      const saved = await upsertWaliKelasSingleton(user, existingRecord, {
        kelas,
        tahun_pelajaran: tahunPelajaran,
        semester,
        modul: 'DENAH_DUDUK',
        data: {
          jumlah_baris: rows,
          jumlah_kolom: cols,
          mode_meja: modeMeja,
          catatan_denah: catatanDenah.trim(),
          seats: trimmedSeats,
        },
      });
      onSaved(saved);
      setFeedback({ type: 'ok', text: `Denah tempat duduk kelas ${kelas} berhasil disimpan ke Firestore.` });
    } catch (err) {
      setFeedback({ type: 'err', text: extractDisplayError(err, 'Gagal menyimpan denah tempat duduk.') });
    } finally {
      setSaving(false);
    }
  }

  function buildDenahPrintHtml(): string {
    const colWidth = Math.floor(100 / cols);
    const tableRows = Array.from({ length: rows }, (_, r) => {
      const tds = Array.from({ length: cols }, (_, c) => {
        const name = seats[`${r}-${c}`] || '';
        const borderRight =
          modeMeja === 'Berpasangan' && c % 2 === 1 && c < cols - 1
            ? 'border-right: 12px solid #ffffff;'
            : '';
        return `<td style="width:${colWidth}%; border:1px solid #334155; padding:8px 6px; text-align:center; vertical-align:middle; background:${
          name ? '#f8fafc' : '#ffffff'
        }; ${borderRight}">
          <div style="font-size:8pt; color:#64748b;">B${r + 1}-K${c + 1}</div>
          <div style="font-size:9.5pt; font-weight:${name ? '700' : '400'}; color:${
          name ? '#0f172a' : '#94a3b8'
        }; margin-top:2px;">${escapeHtml(name || 'Kosong')}</div>
        </td>`;
      }).join('');
      return `<tr>${tds}</tr>`;
    }).join('');

    return `
      <div style="margin-top:8px;">
        <div style="margin-bottom:10px; font-size:10pt;">
          <strong>Kelas:</strong> ${escapeHtml(kelas)} &nbsp;|&nbsp;
          <strong>Kapasitas Grid:</strong> ${rows} Baris × ${cols} Kolom (${rows * cols} kursi) &nbsp;|&nbsp;
          <strong>Terisi:</strong> ${occupiedCount} siswa
        </div>
        <table style="width:100%; border-collapse:collapse; margin-bottom:12px;">
          <tr>
            <td style="width:65%; border:2px solid #0f294a; background:#e2e8f0; padding:8px; text-align:center; font-weight:700; font-size:10pt;">
              PAPAN TULIS / LAYAR PROYEKTOR (DEPAN KELAS)
            </td>
            <td style="width:5%;"></td>
            <td style="width:30%; border:2px solid #0f294a; background:#f8fafc; padding:8px; text-align:center; font-weight:700; font-size:10pt;">
              MEJA GURU
            </td>
          </tr>
        </table>
        <table style="width:100%; border-collapse:collapse;">
          <tbody>${tableRows}</tbody>
        </table>
        ${
          catatanDenah
            ? `<div style="margin-top:10px; font-size:9.5pt; color:#334155;"><strong>Catatan Pengaturan:</strong> ${escapeHtml(
                catatanDenah
              )}</div>`
            : ''
        }
      </div>
    `;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DCEEE0]">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <Grid3X3 className="h-4 w-4 text-[#16A34A]" />
              Denah Tempat Duduk — {kelas}
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Klik kotak bangku untuk menempatkan siswa dari daftar kelas, atau gunakan pengisian otomatis.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleAutoFill(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
            >
              <Users className="h-3.5 w-3.5" />
              Isi Urut Absen
            </button>
            <button
              type="button"
              onClick={() => handleAutoFill(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Acak Posisi
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Kosongkan
            </button>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Denah
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Denah'}
            </button>
          </div>
        </div>

        {/* Grid Configuration Controls */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Jumlah Baris (Ke Belakang)</label>
            <select
              value={rows}
              onChange={(e) => setRows(Number(e.target.value))}
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417]"
            >
              {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n} Baris
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Jumlah Kolom (Menyamping)</label>
            <select
              value={cols}
              onChange={(e) => setCols(Number(e.target.value))}
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417]"
            >
              {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n} Kolom
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Formasi Meja</label>
            <select
              value={modeMeja}
              onChange={(e) => setModeMeja(e.target.value === 'Tunggal' ? 'Tunggal' : 'Berpasangan')}
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417]"
            >
              <option value="Berpasangan">Berpasangan (Lorong tiap 2 kolom)</option>
              <option value="Tunggal">Tunggal (Berjarak per meja)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Catatan Tata Letak</label>
            <input
              type="text"
              value={catatanDenah}
              onChange={(e) => setCatatanDenah(e.target.value)}
              placeholder="Contoh: Rotasi tempat duduk setiap awal bulan"
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417]"
            />
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Classroom Visual Floor Plan */}
        <div className="mt-5 rounded-xl border border-[#DCEEE0] bg-[#F7FBF8] p-4 overflow-x-auto">
          <div className="min-w-[640px]">
            {/* Front of Classroom */}
            <div className="grid grid-cols-12 gap-3 mb-5">
              <div className="col-span-8 rounded-lg border-2 border-[#14532D] bg-[#14532D] text-white py-2.5 px-4 text-center text-xs font-bold tracking-wide">
                PAPAN TULIS / AREA PRESENTASI (DEPAN KELAS)
              </div>
              <div className="col-span-4 rounded-lg border border-[#14532D]/40 bg-white py-2.5 px-4 text-center text-xs font-semibold text-[#14532D]">
                MEJA GURU ({occupiedCount}/{rows * cols} Kursi Terisi)
              </div>
            </div>

            {/* Desk Matrix */}
            <div className="space-y-3">
              {Array.from({ length: rows }, (_, rIdx) => (
                <div key={rIdx} className="flex items-stretch gap-2">
                  {Array.from({ length: cols }, (_, cIdx) => {
                    const key = `${rIdx}-${cIdx}`;
                    const occupant = seats[key] || '';
                    const isSelected = selectedCell === key;
                    const aisleSpacer = modeMeja === 'Berpasangan' && cIdx % 2 === 1 && cIdx < cols - 1;
                    return (
                      <React.Fragment key={key}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCell(key);
                            setCustomInput(occupant);
                            setStudentSearch('');
                          }}
                          className={`flex-1 min-h-[68px] rounded-lg border p-2 text-left transition-colors flex flex-col justify-between ${
                            isSelected
                              ? 'border-[#16A34A] ring-2 ring-[#16A34A]/25 bg-emerald-50'
                              : occupant
                              ? 'border-[#9AC9A6] bg-white hover:border-[#16A34A]'
                              : 'border-dashed border-[#CBE3D0] bg-white/70 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[10px] font-mono-num text-[#4A6B56]">
                            <span>
                              B{rIdx + 1}·K{cIdx + 1}
                            </span>
                            {occupant ? (
                              <Check className="h-3 w-3 text-[#16A34A]" />
                            ) : (
                              <UserPlus className="h-3 w-3 text-[#8AA895]" />
                            )}
                          </div>
                          <div
                            className={`text-xs leading-snug break-words ${
                              occupant ? 'font-semibold text-[#0F2417]' : 'text-[#7B9985] italic'
                            }`}
                          >
                            {occupant || 'Bangku Kosong'}
                          </div>
                        </button>
                        {aisleSpacer && <div className="w-5 shrink-0" aria-hidden="true" />}
                      </React.Fragment>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Seat Assignment Modal */}
      {selectedCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#CBE3D0] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#DCEEE0] pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#14532D]">
                  Atur Penghuni Bangku ({selectedCell.replace('-', ' · Kolom ').replace(/^/, 'Baris ')})
                </h4>
                <p className="text-xs text-[#4A6B56]">Pilih siswa dari kelas {kelas} atau ketik nama manual.</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="rounded-lg p-1.5 text-[#4A6B56] hover:bg-[#EAF5EC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#14532D]">Input / Ubah Nama Manual</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="Nama siswa di bangku ini..."
                  className="flex-1 rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417]"
                />
                <button
                  type="button"
                  onClick={() => assignSeat(selectedCell, customInput)}
                  className="rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#15803D]"
                >
                  Tetapkan
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#14532D]">
                  Pilih dari Daftar Siswa ({sortedStudents.length})
                </label>
                {seats[selectedCell] && (
                  <button
                    type="button"
                    onClick={() => assignSeat(selectedCell, '')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    Kosongkan Bangku
                  </button>
                )}
              </div>
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Cari nama atau NIS..."
                className="w-full rounded-lg border border-[#CBE3D0] px-3 py-1.5 text-xs text-[#0F2417]"
              />
              <div className="max-h-56 overflow-y-auto divide-y divide-[#EAF5EC] rounded-lg border border-[#DCEEE0]">
                {filteredPickerStudents.length === 0 ? (
                  <p className="p-3 text-xs text-[#4A6B56] text-center">
                    Tidak ada siswa yang cocok di kelas {kelas}.
                  </p>
                ) : (
                  filteredPickerStudents.map((s) => {
                    const name = String(s.nama_siswa || '');
                    const alreadyPlaced = assignedNames.has(name.toLowerCase());
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => assignSeat(selectedCell, name)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[#EAF5EC]"
                      >
                        <div>
                          <div className="font-semibold text-[#0F2417]">{name}</div>
                          <div className="text-[11px] font-mono-num text-[#4A6B56]">
                            NIS {s.nis_nisn || '-'}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-medium ${
                            alreadyPlaced ? 'text-amber-700' : 'text-[#16A34A]'
                          }`}
                        >
                          {alreadyPlaced ? 'Sudah di denah' : 'Pilih'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <PrintPreviewModal
        open={printOpen}
        title={`Denah Tempat Duduk Kelas ${kelas}`}
        filename={`Denah_Tempat_Duduk_${kelas.replace(/\s+/g, '_')}.docx`}
        bodyHtml={buildDenahPrintHtml()}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
