import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CalendarDays,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Edit3,
  FileDown,
  FileSpreadsheet,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  bulkCreateSheetRecords,
  createSheetRecord,
  deleteSheetRecord,
  extractDisplayError,
  updateSheetRecord,
} from '../../lib/firestoreRepo';
import { AuthUser, BaseRecord, FieldDef } from '../../types/administrasi';
import {
  buildTableHtmlForRecords,
  exportRowsToCsv,
  exportRowsToExcel,
  exportWaliKelasMonthlyPdf,
  OfficialDocMeta,
} from '../../utils/exportUtils';
import { PrintPreviewModal } from '../PrintPreviewModal';

type AttendanceStatus = 'Hadir' | 'Sakit' | 'Izin' | 'Alpa';

interface AbsensiBerkalaPanelProps {
  user: AuthUser;
  kelas: string;
  semester: string;
  tahunPelajaran: string;
  docMeta: OfficialDocMeta;
  students: BaseRecord[];
  presensiRows: BaseRecord[];
  onPresensiChanged: () => Promise<void> | void;
  onDocMetaChanged?: () => void;
}

const ATTENDANCE_STATUSES: AttendanceStatus[] = ['Hadir', 'Sakit', 'Izin', 'Alpa'];

const BULAN_INDO = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const MONTHLY_RECAP_EXPORT_FIELDS: FieldDef[] = [
  { key: 'nis_nisn', label: 'NIS / NISN', type: 'text', numeric: true },
  { key: 'nama_siswa', label: 'Nama Siswa', type: 'text' },
  { key: 'hadir', label: 'Hadir', type: 'number', numeric: true },
  { key: 'sakit', label: 'Sakit', type: 'number', numeric: true },
  { key: 'izin', label: 'Izin', type: 'number', numeric: true },
  { key: 'alpa', label: 'Alpa', type: 'number', numeric: true },
  { key: 'total', label: 'Total Pertemuan', type: 'number', numeric: true },
  { key: 'persentase_teks', label: '% Kehadiran', type: 'text', numeric: true },
  { key: 'status_kehadiran', label: 'Status Kehadiran', type: 'text' },
];

const DAILY_LOG_EXPORT_FIELDS: FieldDef[] = [
  { key: 'tanggal', label: 'Tanggal', type: 'date', numeric: true },
  { key: 'nis_nisn', label: 'NIS / NISN', type: 'text', numeric: true },
  { key: 'nama_siswa', label: 'Nama Siswa', type: 'text' },
  { key: 'status', label: 'Status', type: 'text' },
  { key: 'keterangan', label: 'Keterangan', type: 'text' },
];

function makeStudentKey(nis: unknown, nama: unknown): string {
  const cleanNis = String(nis || '').trim();
  if (cleanNis && cleanNis !== '-') return `nis:${cleanNis.toLowerCase()}`;
  return `nama:${String(nama || '').trim().toLowerCase()}`;
}

function formatMonthLabel(ym: string): string {
  const [yearStr, monthStr] = ym.split('-');
  const mIdx = Number(monthStr) - 1;
  if (!yearStr || !Number.isFinite(mIdx) || mIdx < 0 || mIdx > 11) return ym;
  return `${BULAN_INDO[mIdx]} ${yearStr}`;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) {
    return new Date().toISOString().slice(0, 7);
  }
  const d = new Date(y, m - 1 + delta, 1);
  const nextY = d.getFullYear();
  const nextM = String(d.getMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

function normalizeStatus(val: unknown): AttendanceStatus {
  const s = String(val || '').trim();
  if (s === 'Sakit' || s === 'Izin' || s === 'Alpa' || s === 'Hadir') return s;
  return 'Hadir';
}

function getStatusTextClass(status: string): string {
  switch (status) {
    case 'Hadir':
      return 'text-emerald-700 font-semibold';
    case 'Sakit':
      return 'text-amber-700 font-semibold';
    case 'Izin':
      return 'text-sky-700 font-semibold';
    case 'Alpa':
      return 'text-red-600 font-semibold';
    default:
      return 'text-[#0F2417]';
  }
}

export const AbsensiBerkalaPanel: React.FC<AbsensiBerkalaPanelProps> = ({
  user,
  kelas,
  semester,
  tahunPelajaran,
  docMeta,
  students,
  presensiRows,
  onPresensiChanged,
  onDocMetaChanged,
}) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => todayIso.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [subView, setSubView] = useState<'rekap' | 'batch'>('rekap');

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [recapStatusFilter, setRecapStatusFilter] = useState<'ALL' | 'BAIK' | 'PERHATIAN' | 'PEMBINAAN' | 'ABSEN'>('ALL');
  const [logFilterMode, setLogFilterMode] = useState<'ABSENT_ONLY' | 'ALL'>('ABSENT_ONLY');

  // Feedback
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Single Absence / Attendance Modal State
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<BaseRecord | null>(null);
  const [entryForm, setEntryForm] = useState<{
    tanggal: string;
    studentKey: string;
    nis_nisn: string;
    nama_siswa: string;
    status: AttendanceStatus;
    keterangan: string;
  }>({
    tanggal: todayIso,
    studentKey: '',
    nis_nisn: '',
    nama_siswa: '',
    status: 'Sakit',
    keterangan: '',
  });
  const [savingEntry, setSavingEntry] = useState(false);
  const [confirmDeleteLog, setConfirmDeleteLog] = useState<BaseRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Batch Roll-Call State (per selectedDate)
  const [batchEntries, setBatchEntries] = useState<
    Record<string, { status: AttendanceStatus; keterangan: string; existingId?: string }>
  >({});
  const [savingBatch, setSavingBatch] = useState(false);

  // Print Modal State
  const [printState, setPrintState] = useState<{
    open: boolean;
    title: string;
    filename: string;
    bodyHtml: string;
  }>({ open: false, title: '', filename: '', bodyHtml: '' });

  function showFeedback(text: string) {
    setFeedbackMsg(text);
    window.setTimeout(() => setFeedbackMsg((prev) => (prev === text ? '' : prev)), 4000);
  }

  // Keep selectedDate within selectedMonth when user switches month, or update month if user picks a date
  function handleMonthChange(nextMonth: string) {
    if (!nextMonth) return;
    setSelectedMonth(nextMonth);
    if (!selectedDate.startsWith(nextMonth)) {
      const targetDay = todayIso.startsWith(nextMonth) ? todayIso : `${nextMonth}-01`;
      setSelectedDate(targetDay);
    }
  }

  function handleDateChange(nextDate: string) {
    if (!nextDate) return;
    setSelectedDate(nextDate);
    const nextYm = nextDate.slice(0, 7);
    if (nextYm && nextYm !== selectedMonth) {
      setSelectedMonth(nextYm);
    }
  }

  // Records belonging to the selected month
  const monthlyLogs = useMemo(() => {
    return presensiRows
      .filter((p) => {
        const tgl = String(p.tanggal || '').trim();
        return tgl.startsWith(selectedMonth);
      })
      .sort((a, b) => {
        const cmpDate = String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
        if (cmpDate !== 0) return cmpDate;
        return String(a.nama_siswa || '').localeCompare(String(b.nama_siswa || ''), 'id-ID');
      });
  }, [presensiRows, selectedMonth]);

  // Existing logs on selectedDate indexed by student key
  const logsOnSelectedDateByKey = useMemo(() => {
    const map = new Map<string, BaseRecord>();
    for (const p of presensiRows) {
      if (String(p.tanggal || '').trim() !== selectedDate) continue;
      const key = makeStudentKey(p.nis_nisn, p.nama_siswa);
      if (key && key !== 'nama:') {
        map.set(key, p);
      }
    }
    return map;
  }, [presensiRows, selectedDate]);

  // Initialize batch roll-call entries whenever date, students, or presensiRows change
  useEffect(() => {
    const next: Record<string, { status: AttendanceStatus; keterangan: string; existingId?: string }> = {};
    for (const st of students) {
      const key = makeStudentKey(st.nis_nisn, st.nama_siswa);
      if (!key || key === 'nama:') continue;
      const existing = logsOnSelectedDateByKey.get(key);
      next[key] = {
        status: existing ? normalizeStatus(existing.status) : 'Hadir',
        keterangan: existing ? String(existing.keterangan || '') : '',
        existingId: existing?.id,
      };
    }
    setBatchEntries(next);
  }, [students, logsOnSelectedDateByKey]);

  // Distinct effective dates recorded in selectedMonth
  const effectiveDatesInMonth = useMemo(() => {
    const set = new Set<string>();
    for (const p of monthlyLogs) {
      const tgl = String(p.tanggal || '').trim();
      if (tgl) set.add(tgl);
    }
    return Array.from(set).sort();
  }, [monthlyLogs]);

  // Monthly attendance summary table per student
  const monthlyRecapRows = useMemo(() => {
    const map = new Map<
      string,
      {
        nis_nisn: string;
        nama_siswa: string;
        hadir: number;
        sakit: number;
        izin: number;
        alpa: number;
      }
    >();

    for (const st of students) {
      const key = makeStudentKey(st.nis_nisn, st.nama_siswa);
      if (!key || key === 'nama:') continue;
      map.set(key, {
        nis_nisn: String(st.nis_nisn || '-'),
        nama_siswa: String(st.nama_siswa || '-'),
        hadir: 0,
        sakit: 0,
        izin: 0,
        alpa: 0,
      });
    }

    for (const p of monthlyLogs) {
      const key = makeStudentKey(p.nis_nisn, p.nama_siswa);
      if (!key || key === 'nama:') continue;
      if (!map.has(key)) {
        map.set(key, {
          nis_nisn: String(p.nis_nisn || '-'),
          nama_siswa: String(p.nama_siswa || '-'),
          hadir: 0,
          sakit: 0,
          izin: 0,
          alpa: 0,
        });
      }
      const entry = map.get(key)!;
      const st = normalizeStatus(p.status);
      if (st === 'Hadir') entry.hadir += 1;
      else if (st === 'Sakit') entry.sakit += 1;
      else if (st === 'Izin') entry.izin += 1;
      else if (st === 'Alpa') entry.alpa += 1;
    }

    return Array.from(map.values())
      .map((item) => {
        const total = item.hadir + item.sakit + item.izin + item.alpa;
        const pct = total > 0 ? Math.round((item.hadir / total) * 100) : null;
        const status_kehadiran =
          pct === null
            ? 'Belum Ada Log'
            : pct >= 90
            ? 'Sangat Baik'
            : pct >= 75
            ? 'Perlu Perhatian'
            : 'Pembinaan Khusus';
        return {
          ...item,
          total,
          ketidakhadiran: item.sakit + item.izin + item.alpa,
          persentase: pct,
          persentase_teks: pct !== null ? `${pct}%` : '-',
          status_kehadiran,
        };
      })
      .sort((a, b) => a.nama_siswa.localeCompare(b.nama_siswa, 'id-ID'));
  }, [students, monthlyLogs]);

  const filteredRecapRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return monthlyRecapRows.filter((row) => {
      if (recapStatusFilter === 'BAIK' && (row.persentase === null || row.persentase < 90)) return false;
      if (recapStatusFilter === 'PERHATIAN' && (row.persentase === null || row.persentase < 75 || row.persentase >= 90))
        return false;
      if (recapStatusFilter === 'PEMBINAAN' && (row.persentase === null || row.persentase >= 75)) return false;
      if (recapStatusFilter === 'ABSEN' && row.ketidakhadiran === 0) return false;
      if (!q) return true;
      return row.nama_siswa.toLowerCase().includes(q) || row.nis_nisn.toLowerCase().includes(q);
    });
  }, [monthlyRecapRows, searchTerm, recapStatusFilter]);

  const monthlyTotals = useMemo(() => {
    const hadir = monthlyRecapRows.reduce((acc, r) => acc + r.hadir, 0);
    const sakit = monthlyRecapRows.reduce((acc, r) => acc + r.sakit, 0);
    const izin = monthlyRecapRows.reduce((acc, r) => acc + r.izin, 0);
    const alpa = monthlyRecapRows.reduce((acc, r) => acc + r.alpa, 0);
    const total = hadir + sakit + izin + alpa;
    const avgPct = total > 0 ? Math.round((hadir / total) * 100) : 0;
    return {
      hadir,
      sakit,
      izin,
      alpa,
      total,
      avgPct,
      totalKetidakhadiran: sakit + izin + alpa,
    };
  }, [monthlyRecapRows]);

  const visibleDailyLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return monthlyLogs.filter((p) => {
      const st = normalizeStatus(p.status);
      if (logFilterMode === 'ABSENT_ONLY' && st === 'Hadir') return false;
      if (!q) return true;
      return (
        String(p.nama_siswa || '').toLowerCase().includes(q) ||
        String(p.nis_nisn || '').toLowerCase().includes(q) ||
        String(p.keterangan || '').toLowerCase().includes(q) ||
        String(p.tanggal || '').toLowerCase().includes(q)
      );
    });
  }, [monthlyLogs, logFilterMode, searchTerm]);

  function openCreateEntryModal(defaultStatus: AttendanceStatus = 'Sakit') {
    const firstStudent = students[0];
    const firstKey = firstStudent ? makeStudentKey(firstStudent.nis_nisn, firstStudent.nama_siswa) : '';
    setEditingLog(null);
    setEntryForm({
      tanggal: selectedDate,
      studentKey: firstKey,
      nis_nisn: firstStudent ? String(firstStudent.nis_nisn || '') : '',
      nama_siswa: firstStudent ? String(firstStudent.nama_siswa || '') : '',
      status: defaultStatus,
      keterangan: '',
    });
    setErrorMsg('');
    setEntryModalOpen(true);
  }

  function openEditEntryModal(log: BaseRecord) {
    const key = makeStudentKey(log.nis_nisn, log.nama_siswa);
    setEditingLog(log);
    setEntryForm({
      tanggal: String(log.tanggal || selectedDate),
      studentKey: key,
      nis_nisn: String(log.nis_nisn || ''),
      nama_siswa: String(log.nama_siswa || ''),
      status: normalizeStatus(log.status),
      keterangan: String(log.keterangan || ''),
    });
    setErrorMsg('');
    setEntryModalOpen(true);
  }

  function handleSelectStudentInModal(nextKey: string) {
    if (nextKey === '__MANUAL__') {
      setEntryForm((prev) => ({ ...prev, studentKey: '__MANUAL__', nis_nisn: '', nama_siswa: '' }));
      return;
    }
    const found = students.find((s) => makeStudentKey(s.nis_nisn, s.nama_siswa) === nextKey);
    if (found) {
      setEntryForm((prev) => ({
        ...prev,
        studentKey: nextKey,
        nis_nisn: String(found.nis_nisn || ''),
        nama_siswa: String(found.nama_siswa || ''),
      }));
    }
  }

  async function handleSubmitEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!entryForm.tanggal.trim()) {
      setErrorMsg('Tanggal absensi wajib diisi.');
      return;
    }
    if (!entryForm.nama_siswa.trim()) {
      setErrorMsg('Nama siswa wajib diisi.');
      return;
    }
    if (!entryForm.nis_nisn.trim()) {
      setErrorMsg('NIS / NISN siswa wajib diisi.');
      return;
    }

    setSavingEntry(true);
    setErrorMsg('');
    try {
      const payload = {
        tanggal: entryForm.tanggal.trim(),
        kelas,
        nis_nisn: entryForm.nis_nisn.trim(),
        nama_siswa: entryForm.nama_siswa.trim(),
        status: entryForm.status,
        semester,
        keterangan: entryForm.keterangan.trim(),
        tahun_pelajaran: tahunPelajaran,
      };

      if (editingLog?.id) {
        await updateSheetRecord('PRESENSI', editingLog.id, user, {
          ...editingLog,
          ...payload,
        });
        showFeedback(`Catatan kehadiran ${payload.nama_siswa} (${payload.tanggal}) berhasil diperbarui.`);
      } else {
        // Check if this student already has a record on the exact same date to avoid duplicate counting
        const targetKey = makeStudentKey(payload.nis_nisn, payload.nama_siswa);
        const duplicateSameDate = presensiRows.find(
          (p) =>
            String(p.tanggal || '').trim() === payload.tanggal &&
            makeStudentKey(p.nis_nisn, p.nama_siswa) === targetKey
        );
        if (duplicateSameDate?.id) {
          await updateSheetRecord('PRESENSI', duplicateSameDate.id, user, {
            ...duplicateSameDate,
            ...payload,
          });
          showFeedback(
            `Status kehadiran ${payload.nama_siswa} tanggal ${payload.tanggal} diperbarui menjadi ${payload.status}.`
          );
        } else {
          await createSheetRecord('PRESENSI', user, payload);
          showFeedback(
            `Catatan ${payload.status} untuk ${payload.nama_siswa} tanggal ${payload.tanggal} berhasil disimpan.`
          );
        }
      }

      setEntryModalOpen(false);
      handleDateChange(payload.tanggal);
      await onPresensiChanged();
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menyimpan catatan ketidakhadiran siswa.'));
    } finally {
      setSavingEntry(false);
    }
  }

  async function handleDeleteEntry(log: BaseRecord) {
    setDeletingId(log.id);
    setErrorMsg('');
    try {
      await deleteSheetRecord(log.id);
      setConfirmDeleteLog(null);
      showFeedback(`Catatan absensi ${log.nama_siswa} (${log.tanggal}) berhasil dihapus.`);
      await onPresensiChanged();
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menghapus catatan absensi.'));
    } finally {
      setDeletingId(null);
    }
  }

  function handleMarkAllBatchHadir() {
    setBatchEntries((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        next[key] = { ...next[key], status: 'Hadir', keterangan: '' };
      }
      return next;
    });
  }

  async function handleSaveBatchAttendance() {
    if (students.length === 0) {
      setErrorMsg('Belum ada daftar siswa di kelas ini. Tambahkan siswa di menu Daftar Siswa terlebih dahulu.');
      return;
    }
    if (!selectedDate) {
      setErrorMsg('Pilih tanggal absensi terlebih dahulu.');
      return;
    }

    setSavingBatch(true);
    setErrorMsg('');
    try {
      const toCreate: Array<Record<string, any>> = [];
      const toUpdate: Array<{ existing: BaseRecord; payload: Record<string, any> }> = [];

      for (const st of students) {
        const key = makeStudentKey(st.nis_nisn, st.nama_siswa);
        if (!key || key === 'nama:') continue;
        const entry = batchEntries[key] || { status: 'Hadir' as AttendanceStatus, keterangan: '' };
        const existing = logsOnSelectedDateByKey.get(key);
        const payload = {
          tanggal: selectedDate,
          kelas,
          nis_nisn: String(st.nis_nisn || '-').trim() || '-',
          nama_siswa: String(st.nama_siswa || '').trim(),
          status: entry.status,
          semester,
          keterangan: entry.keterangan.trim(),
          tahun_pelajaran: tahunPelajaran,
        };

        if (existing?.id) {
          const sameStatus = normalizeStatus(existing.status) === entry.status;
          const sameKet = String(existing.keterangan || '').trim() === entry.keterangan.trim();
          if (!sameStatus || !sameKet) {
            toUpdate.push({ existing, payload });
          }
        } else {
          toCreate.push(payload);
        }
      }

      if (toCreate.length > 0) {
        await bulkCreateSheetRecords('PRESENSI', user, toCreate);
      }
      if (toUpdate.length > 0) {
        await Promise.all(
          toUpdate.map(({ existing, payload }) =>
            updateSheetRecord('PRESENSI', existing.id, user, { ...existing, ...payload })
          )
        );
      }

      if (toCreate.length === 0 && toUpdate.length === 0) {
        showFeedback(`Absensi kelas ${kelas} tanggal ${selectedDate} sudah sesuai (tidak ada perubahan).`);
      } else {
        showFeedback(
          `Absensi harian tanggal ${selectedDate} tersimpan (${toCreate.length} data baru, ${toUpdate.length} diperbarui).`
        );
      }
      await onPresensiChanged();
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menyimpan absensi harian kelas.'));
    } finally {
      setSavingBatch(false);
    }
  }

  const monthLabel = formatMonthLabel(selectedMonth);
  const batchStats = useMemo(() => {
    const vals = Object.values(batchEntries) as Array<{ status: AttendanceStatus }>;
    return {
      hadir: vals.filter((v) => v.status === 'Hadir').length,
      sakit: vals.filter((v) => v.status === 'Sakit').length,
      izin: vals.filter((v) => v.status === 'Izin').length,
      alpa: vals.filter((v) => v.status === 'Alpa').length,
    };
  }, [batchEntries]);

  return (
    <div className="space-y-4">
      {/* Top Toolbar Card */}
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#14532D] flex items-center gap-2">
              <CalendarCheck2 className="h-4 w-4 text-[#16A34A]" />
              Absensi Siswa Berkala — {kelas}
            </h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Catat ketidakhadiran harian siswa (Sakit, Izin, Alpa) atau input absensi harian kelas, lalu pantau rekapitulasi persentase kehadiran bulanan ({monthLabel}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openCreateEntryModal('Sakit')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Catat Ketidakhadiran Harian
            </button>
            <button
              type="button"
              onClick={() => setSubView((v) => (v === 'batch' ? 'rekap' : 'batch'))}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                subView === 'batch'
                  ? 'border-[#14532D] bg-[#14532D] text-white'
                  : 'border-[#CBE3D0] bg-white text-[#14532D] hover:bg-[#EAF5EC]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {subView === 'batch' ? 'Kembali ke Rekap Bulanan' : 'Input Absensi Harian Kelas'}
            </button>
          </div>
        </div>

        {/* Sub-Navigation & Period Selectors */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#CBE3D0] bg-[#F7FBF8] p-1 gap-1">
            <button
              type="button"
              onClick={() => setSubView('rekap')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                subView === 'rekap'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#14532D] hover:bg-[#EAF5EC]'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              Rekap Bulanan &amp; Log Harian
            </button>
            <button
              type="button"
              onClick={() => setSubView('batch')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                subView === 'batch'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#14532D] hover:bg-[#EAF5EC]'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Absensi Harian Satu Kelas
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-[#CBE3D0] bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => handleMonthChange(shiftMonth(selectedMonth, -1))}
                title="Bulan sebelumnya"
                className="px-2 py-1.5 text-[#14532D] hover:bg-[#EAF5EC] border-r border-[#DCEEE0]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <div className="flex items-center gap-1.5 px-2.5 py-1">
                <CalendarDays className="h-3.5 w-3.5 text-[#16A34A]" />
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                  className="text-xs font-semibold font-mono-num text-[#0F2417] bg-transparent focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => handleMonthChange(shiftMonth(selectedMonth, 1))}
                title="Bulan berikutnya"
                className="px-2 py-1.5 text-[#14532D] hover:bg-[#EAF5EC] border-l border-[#DCEEE0]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Feedback / Error Strip */}
        {feedbackMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
            {feedbackMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Monthly Summary KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Kehadiran ({monthLabel})</div>
            <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
              {monthlyTotals.total > 0 ? `${monthlyTotals.avgPct}%` : '-'}
            </div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Hari Tercatat</div>
            <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
              {effectiveDatesInMonth.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Hadir</div>
            <div className="text-lg font-bold font-mono-num text-emerald-700 mt-0.5">{monthlyTotals.hadir}</div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Sakit</div>
            <div className="text-lg font-bold font-mono-num text-amber-700 mt-0.5">{monthlyTotals.sakit}</div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Izin</div>
            <div className="text-lg font-bold font-mono-num text-sky-700 mt-0.5">{monthlyTotals.izin}</div>
          </div>
          <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3">
            <div className="text-[11px] font-medium text-[#4A6B56]">Total Alpa</div>
            <div className="text-lg font-bold font-mono-num text-red-600 mt-0.5">{monthlyTotals.alpa}</div>
          </div>
        </div>
      </div>

      {/* VIEW 1: MONTHLY RECAP TABLE & DAILY ABSENCE LOGS */}
      {subView === 'rekap' && (
        <>
          {/* Monthly Recap Table Card */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#14532D]">
                  Rekapitulasi Persentase Kehadiran Bulanan — {monthLabel}
                </h4>
                <p className="text-xs text-[#4A6B56] mt-0.5">
                  Persentase dihitung dari jumlah kehadiran terhadap total log absensi siswa pada bulan {monthLabel}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToExcel(
                      `Absensi_Bulanan_${kelas.replace(/\s+/g, '_')}_${selectedMonth}.xlsx`,
                      `Rekap Absensi ${monthLabel} - ${kelas}`,
                      MONTHLY_RECAP_EXPORT_FIELDS,
                      filteredRecapRows,
                      docMeta
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(
                      `Absensi_Bulanan_${kelas.replace(/\s+/g, '_')}_${selectedMonth}.csv`,
                      MONTHLY_RECAP_EXPORT_FIELDS,
                      filteredRecapRows
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap shrink-0"
                >
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void exportWaliKelasMonthlyPdf(
                      {
                        kelas,
                        bulanLabel: monthLabel,
                        bulanSlug: `Absensi_Bulanan_${selectedMonth}`,
                        tahunPelajaran,
                        semester,
                        kkmDefault: 75,
                        tanggalLaporan: todayIso,
                        waliKelasNama: docMeta.namaGuru,
                        waliKelasNip: docMeta.nipGuru,
                        orientation: 'portrait',
                        sections: {
                          identitasKelas: false,
                          rekapPresensi: true,
                          rekapNilai: false,
                          pembinaanBulanan: false,
                          catatanWali: false,
                        },
                        dataKelasInfo: {
                          kompetensiKeahlian: '',
                          ruangKelas: '',
                          ketuaKelas: '',
                          jumlahLaki: 0,
                          jumlahPerempuan: 0,
                          totalSiswa: students.length,
                          targetKehadiran: 95,
                          mottoKelas: '',
                        },
                        presensiRows: filteredRecapRows,
                        presensiTotals: monthlyTotals,
                        nilaiRows: [],
                        nilaiSummary: { classAvg: 0, tuntasCount: 0, scoredCount: 0 },
                        prestasiRows: [],
                        pelanggaranRows: [],
                        kasusRows: [],
                        mutasiRows: [],
                        catatanWaliRows: [],
                      },
                      docMeta
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap shrink-0"
                >
                  <FileDown className="h-3.5 w-3.5 text-[#14532D]" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPrintState({
                      open: true,
                      title: `Rekapitulasi Kehadiran Bulanan (${monthLabel}) — Kelas ${kelas}`,
                      filename: `Absensi_Bulanan_${kelas.replace(/\s+/g, '_')}_${selectedMonth}.docx`,
                      bodyHtml: buildTableHtmlForRecords(
                        MONTHLY_RECAP_EXPORT_FIELDS,
                        filteredRecapRows
                      ),
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap shrink-0"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Cetak Tabel
                </button>
              </div>
            </div>

            {/* Filter Strip */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="h-3.5 w-3.5 text-[#4A6B56] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama, NIS/NISN, atau keterangan..."
                  className="w-full rounded-lg border border-[#CBE3D0] pl-8 pr-3 py-1.5 text-xs text-[#0F2417]"
                />
              </div>
              <select
                value={recapStatusFilter}
                onChange={(e) => setRecapStatusFilter(e.target.value as any)}
                className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-medium text-[#0F2417]"
              >
                <option value="ALL">Semua Siswa ({monthlyRecapRows.length})</option>
                <option value="ABSEN">Memiliki Ketidakhadiran (S/I/A)</option>
                <option value="BAIK">Kehadiran Sangat Baik (≥ 90%)</option>
                <option value="PERHATIAN">Perlu Perhatian (75% – 89%)</option>
                <option value="PEMBINAAN">Pembinaan Khusus (&lt; 75%)</option>
              </select>
            </div>

            {/* Recap Table */}
            <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#EAF5EC] text-[#14532D]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold w-10 text-center">No</th>
                    <th className="px-3 py-2.5 font-semibold">NIS / NISN</th>
                    <th className="px-3 py-2.5 font-semibold">Nama Siswa</th>
                    <th className="px-3 py-2.5 font-semibold text-center">Hadir</th>
                    <th className="px-3 py-2.5 font-semibold text-center">Sakit</th>
                    <th className="px-3 py-2.5 font-semibold text-center">Izin</th>
                    <th className="px-3 py-2.5 font-semibold text-center">Alpa</th>
                    <th className="px-3 py-2.5 font-semibold text-center">Total Log</th>
                    <th className="px-3 py-2.5 font-semibold text-right w-36">% Kehadiran</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCEEE0] bg-white">
                  {filteredRecapRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-3 py-8 text-center text-[#4A6B56]">
                        Belum ada data siswa atau catatan kehadiran pada bulan {monthLabel} untuk kelas {kelas}.
                      </td>
                    </tr>
                  ) : (
                    filteredRecapRows.map((row, idx) => (
                      <tr key={`${row.nis_nisn}_${row.nama_siswa}_${idx}`} className="hover:bg-[#F7FBF8]">
                        <td className="px-3 py-2.5 text-center font-mono-num text-[#4A6B56]">{idx + 1}</td>
                        <td className="px-3 py-2.5 font-mono-num text-[#4A6B56]">{row.nis_nisn}</td>
                        <td className="px-3 py-2.5 font-semibold text-[#0F2417]">{row.nama_siswa}</td>
                        <td className="px-3 py-2.5 text-center font-mono-num font-semibold text-emerald-700">
                          {row.hadir}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono-num text-amber-700">{row.sakit}</td>
                        <td className="px-3 py-2.5 text-center font-mono-num text-sky-700">{row.izin}</td>
                        <td className="px-3 py-2.5 text-center font-mono-num font-semibold text-red-600">
                          {row.alpa}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono-num text-[#0F2417]">{row.total}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-end gap-2">
                            {row.persentase !== null && (
                              <div className="w-16 h-1.5 rounded-full bg-[#DCEEE0] overflow-hidden hidden sm:block">
                                <div
                                  className={`h-full rounded-full ${
                                    row.persentase >= 90
                                      ? 'bg-[#16A34A]'
                                      : row.persentase >= 75
                                      ? 'bg-amber-500'
                                      : 'bg-red-500'
                                  }`}
                                  style={{ width: `${Math.min(100, Math.max(0, row.persentase))}%` }}
                                />
                              </div>
                            )}
                            <span className="font-mono-num font-bold text-[#14532D] min-w-[36px] text-right">
                              {row.persentase_teks}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`text-xs font-semibold ${
                              row.status_kehadiran === 'Sangat Baik'
                                ? 'text-emerald-700'
                                : row.status_kehadiran === 'Perlu Perhatian'
                                ? 'text-amber-700'
                                : row.status_kehadiran === 'Pembinaan Khusus'
                                ? 'text-red-600'
                                : 'text-[#4A6B56]'
                            }`}
                          >
                            {row.status_kehadiran}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Daily Absence Log Table Card */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#14532D]">
                  Catatan Harian Ketidakhadiran &amp; Kehadiran — {monthLabel}
                </h4>
                <p className="text-xs text-[#4A6B56] mt-0.5">
                  Rincian catatan harian siswa pada bulan {monthLabel} ({visibleDailyLogs.length} entri ditampilkan).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={logFilterMode}
                  onChange={(e) => setLogFilterMode(e.target.value as 'ABSENT_ONLY' | 'ALL')}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F2417]"
                >
                  <option value="ABSENT_ONLY">Hanya Ketidakhadiran (S/I/A)</option>
                  <option value="ALL">Semua Catatan (H/S/I/A)</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(
                      `Log_Absensi_Harian_${kelas.replace(/\s+/g, '_')}_${selectedMonth}.csv`,
                      DAILY_LOG_EXPORT_FIELDS,
                      visibleDailyLogs
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap shrink-0"
                >
                  Ekspor Log CSV
                </button>
                <button
                  type="button"
                  onClick={() => openCreateEntryModal('Sakit')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Catatan
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#EAF5EC] text-[#14532D]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold w-10 text-center">No</th>
                    <th className="px-3 py-2.5 font-semibold">Tanggal</th>
                    <th className="px-3 py-2.5 font-semibold">NIS / NISN</th>
                    <th className="px-3 py-2.5 font-semibold">Nama Siswa</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Keterangan</th>
                    <th className="px-3 py-2.5 font-semibold text-right w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCEEE0] bg-white">
                  {visibleDailyLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-[#4A6B56]">
                        {logFilterMode === 'ABSENT_ONLY'
                          ? `Tidak ada catatan ketidakhadiran (Sakit, Izin, atau Alpa) pada bulan ${monthLabel}.`
                          : `Belum ada catatan absensi harian pada bulan ${monthLabel}.`}
                      </td>
                    </tr>
                  ) : (
                    visibleDailyLogs.map((log, idx) => (
                      <tr key={log.id} className="hover:bg-[#F7FBF8]">
                        <td className="px-3 py-2.5 text-center font-mono-num text-[#4A6B56]">{idx + 1}</td>
                        <td className="px-3 py-2.5 font-mono-num text-[#0F2417] whitespace-nowrap">
                          {String(log.tanggal || '-')}
                        </td>
                        <td className="px-3 py-2.5 font-mono-num text-[#4A6B56]">{String(log.nis_nisn || '-')}</td>
                        <td className="px-3 py-2.5 font-semibold text-[#0F2417]">{String(log.nama_siswa || '-')}</td>
                        <td className={`px-3 py-2.5 ${getStatusTextClass(String(log.status || ''))}`}>
                          {String(log.status || '-')}
                        </td>
                        <td className="px-3 py-2.5 text-[#4A6B56]">{String(log.keterangan || '-')}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditEntryModal(log)}
                              title="Edit catatan"
                              className="rounded p-1.5 text-[#14532D] hover:bg-[#EAF5EC]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteLog(log)}
                              title="Hapus catatan"
                              className="rounded p-1.5 text-red-600 hover:bg-red-50"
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
        </>
      )}

      {/* VIEW 2: BATCH DAILY ATTENDANCE FOR THE WHOLE CLASS */}
      {subView === 'batch' && (
        <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
            <div>
              <h4 className="text-sm font-bold text-[#14532D]">
                Input Absensi Harian Satu Kelas — {kelas}
              </h4>
              <p className="text-xs text-[#4A6B56] mt-0.5">
                Pilih tanggal pertemuan, tandai status kehadiran seluruh siswa secara serentak, lalu simpan untuk memperbarui rekap bulanan secara otomatis.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label className="text-xs font-semibold text-[#14532D]">Tanggal:</label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-semibold font-mono-num text-[#0F2417]"
                />
              </div>
              <button
                type="button"
                onClick={handleMarkAllBatchHadir}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap shrink-0"
              >
                <CheckCheck className="h-3.5 w-3.5 text-[#16A34A]" />
                Tandai Semua Hadir
              </button>
              <button
                type="button"
                onClick={handleSaveBatchAttendance}
                disabled={savingBatch || students.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Save className="h-3.5 w-3.5" />
                {savingBatch ? 'Menyimpan...' : 'Simpan Absensi Tanggal Ini'}
              </button>
            </div>
          </div>

          {/* Live Batch Preview Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3.5 py-2.5 text-xs">
            <span className="text-[#4A6B56]">
              Pratinjau tanggal <strong className="font-mono-num text-[#14532D]">{selectedDate}</strong> ({students.length} siswa):
            </span>
            <div className="flex flex-wrap items-center gap-4 font-mono-num font-semibold">
              <span className="text-emerald-700">Hadir: {batchStats.hadir}</span>
              <span className="text-amber-700">Sakit: {batchStats.sakit}</span>
              <span className="text-sky-700">Izin: {batchStats.izin}</span>
              <span className="text-red-600">Alpa: {batchStats.alpa}</span>
            </div>
          </div>

          {students.length === 0 ? (
            <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-6 text-center space-y-2">
              <p className="text-xs font-semibold text-[#14532D]">
                Belum ada data siswa terdaftar di kelas {kelas}.
              </p>
              <p className="text-xs text-[#4A6B56]">
                Tambahkan siswa terlebih dahulu pada tab <strong>Daftar Siswa</strong> atau gunakan tombol <strong>Catat Ketidakhadiran Harian</strong> untuk input satuan.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#EAF5EC] text-[#14532D]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold w-10 text-center">No</th>
                    <th className="px-3 py-2.5 font-semibold">NIS / NISN</th>
                    <th className="px-3 py-2.5 font-semibold">Nama Siswa</th>
                    <th className="px-3 py-2.5 font-semibold">Status Kehadiran</th>
                    <th className="px-3 py-2.5 font-semibold">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCEEE0] bg-white">
                  {students.map((st, idx) => {
                    const key = makeStudentKey(st.nis_nisn, st.nama_siswa);
                    const state = batchEntries[key] || { status: 'Hadir' as AttendanceStatus, keterangan: '' };
                    return (
                      <tr key={`${key}_${idx}`} className="hover:bg-[#F7FBF8]">
                        <td className="px-3 py-2 text-center font-mono-num text-[#4A6B56]">{idx + 1}</td>
                        <td className="px-3 py-2 font-mono-num text-[#4A6B56]">{String(st.nis_nisn || '-')}</td>
                        <td className="px-3 py-2 font-semibold text-[#0F2417]">{String(st.nama_siswa || '-')}</td>
                        <td className="px-3 py-2">
                          <div className="inline-flex items-center gap-1">
                            {ATTENDANCE_STATUSES.map((opt) => {
                              const active = state.status === opt;
                              let activeCls = 'bg-[#16A34A] text-white border-[#16A34A]';
                              if (opt === 'Sakit') activeCls = 'bg-amber-600 text-white border-amber-600';
                              if (opt === 'Izin') activeCls = 'bg-sky-600 text-white border-sky-600';
                              if (opt === 'Alpa') activeCls = 'bg-red-600 text-white border-red-600';
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setBatchEntries((prev) => ({
                                      ...prev,
                                      [key]: { ...state, status: opt },
                                    }))
                                  }
                                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                    active
                                      ? activeCls
                                      : 'border-[#DCEEE0] bg-white text-[#4A6B56] hover:bg-[#EAF5EC]'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={state.keterangan}
                            onChange={(e) =>
                              setBatchEntries((prev) => ({
                                ...prev,
                                [key]: { ...state, keterangan: e.target.value },
                              }))
                            }
                            placeholder={state.status === 'Hadir' ? 'Opsional' : 'Alasan / surat keterangan...'}
                            className="w-full min-w-[180px] rounded-md border border-[#CBE3D0] px-2.5 py-1 text-xs text-[#0F2417]"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Add / Edit Daily Attendance or Absence */}
      {entryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#CBE3D0] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#DCEEE0] bg-[#F7FBF8] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[#14532D]">
                {editingLog ? 'Edit Catatan Kehadiran Siswa' : 'Catat Ketidakhadiran Harian Siswa'}
              </h3>
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                className="rounded p-1 text-[#4A6B56] hover:bg-[#EAF5EC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitEntry} className="p-5 space-y-3.5">
              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#14532D] mb-1">
                    Tanggal <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={entryForm.tanggal}
                    onChange={(e) => setEntryForm({ ...entryForm, tanggal: e.target.value })}
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#14532D] mb-1">
                    Status Kehadiran <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={entryForm.status}
                    onChange={(e) => setEntryForm({ ...entryForm, status: e.target.value as AttendanceStatus })}
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-semibold text-[#0F2417]"
                  >
                    <option value="Sakit">Sakit</option>
                    <option value="Izin">Izin</option>
                    <option value="Alpa">Alpa (Tanpa Keterangan)</option>
                    <option value="Hadir">Hadir</option>
                  </select>
                </div>
              </div>

              {!editingLog && students.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#14532D] mb-1">
                    Pilih Siswa ({kelas})
                  </label>
                  <select
                    value={entryForm.studentKey}
                    onChange={(e) => handleSelectStudentInModal(e.target.value)}
                    className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FBF8] px-3 py-2 text-xs text-[#0F2417]"
                  >
                    {students.map((st, idx) => {
                      const key = makeStudentKey(st.nis_nisn, st.nama_siswa);
                      return (
                        <option key={`${key}_${idx}`} value={key}>
                          {String(st.nama_siswa)} ({String(st.nis_nisn || '-')})
                        </option>
                      );
                    })}
                    <option value="__MANUAL__">-- Input Manual Nama &amp; NIS Siswa --</option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#14532D] mb-1">
                    NIS / NISN <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={entryForm.nis_nisn}
                    onChange={(e) => setEntryForm({ ...entryForm, nis_nisn: e.target.value })}
                    placeholder="Contoh: 20261001"
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#14532D] mb-1">
                    Nama Siswa <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={entryForm.nama_siswa}
                    onChange={(e) => setEntryForm({ ...entryForm, nama_siswa: e.target.value })}
                    placeholder="Nama lengkap siswa"
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">
                  Keterangan
                </label>
                <textarea
                  rows={2}
                  value={entryForm.keterangan}
                  onChange={(e) => setEntryForm({ ...entryForm, keterangan: e.target.value })}
                  placeholder="Contoh: Demam (surat keterangan orang tua/dokter), izin acara keluarga, dll."
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCEEE0]">
                <button
                  type="button"
                  onClick={() => setEntryModalOpen(false)}
                  className="rounded-lg border border-[#CBE3D0] px-3.5 py-2 text-xs font-semibold text-[#4A6B56] hover:bg-[#EAF5EC]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEntry}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingEntry ? 'Menyimpan...' : editingLog ? 'Perbarui Catatan' : 'Simpan Catatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirm Delete Daily Log */}
      {confirmDeleteLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-[#14532D]">Hapus Catatan Absensi?</h3>
            <p className="text-xs text-[#4A6B56]">
              Catatan <strong>{String(confirmDeleteLog.status)}</strong> untuk{' '}
              <strong>{String(confirmDeleteLog.nama_siswa)}</strong> pada tanggal{' '}
              <span className="font-mono-num font-semibold">{String(confirmDeleteLog.tanggal)}</span> akan dihapus dari rekap kehadiran.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteLog(null)}
                className="rounded-lg border border-[#CBE3D0] px-3.5 py-1.5 text-xs font-semibold text-[#4A6B56] hover:bg-[#EAF5EC]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingId === confirmDeleteLog.id}
                onClick={() => void handleDeleteEntry(confirmDeleteLog)}
                className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingId === confirmDeleteLog.id ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print Preview Modal */}
      <PrintPreviewModal
        open={printState.open}
        onClose={() => setPrintState((prev) => ({ ...prev, open: false }))}
        title={printState.title}
        filename={printState.filename}
        bodyHtml={printState.bodyHtml}
        meta={{
          ...docMeta,
          tahunPelajaran,
          semester,
        }}
        user={user}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
