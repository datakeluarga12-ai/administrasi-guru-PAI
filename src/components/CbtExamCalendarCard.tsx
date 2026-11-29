import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Link2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
} from 'lucide-react';
import { listTeacherCbtExams, subscribeTeacherCbtExams } from '../lib/cbtRepo';
import { AuthUser, CbtExam } from '../types/administrasi';

interface CbtExamCalendarCardProps {
  user: AuthUser;
  onNavigateCbt: (examId?: string) => void;
}

type ExamScheduleStatus = 'berlangsung' | 'terjadwal' | 'selesai' | 'nonaktif';
type StatusFilter = 'all' | ExamScheduleStatus;
type DetailScope = 'day' | 'month';

const MONTH_NAMES = [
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

const WEEKDAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateTimeLocal(raw: string): Date | null {
  if (!raw) return null;
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function formatTimeShort(raw: string): string {
  const dt = parseDateTimeLocal(raw);
  if (!dt) return '--:--';
  return dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTimeRange(startRaw: string, endRaw: string): string {
  const start = parseDateTimeLocal(startRaw);
  const end = parseDateTimeLocal(endRaw);
  if (!start && !end) return '-';
  if (start && end) {
    const sameDay = toDateKey(start) === toDateKey(end);
    const startDate = start.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const startTime = formatTimeShort(startRaw);
    const endTime = formatTimeShort(endRaw);
    if (sameDay) {
      return `${startDate} · ${startTime}–${endTime} WIB`;
    }
    const endDate = end.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return `${startDate} ${startTime} – ${endDate} ${endTime} WIB`;
  }
  return start ? start.toLocaleString('id-ID') : end!.toLocaleString('id-ID');
}

function formatLongDateFromKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return key;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function getExamStatus(exam: CbtExam, nowMs: number): ExamScheduleStatus {
  if (!exam.aktif) return 'nonaktif';
  const start = parseDateTimeLocal(exam.jam_mulai)?.getTime() ?? NaN;
  const end = parseDateTimeLocal(exam.jam_tutup)?.getTime() ?? NaN;
  if (Number.isFinite(start) && nowMs < start) return 'terjadwal';
  if (Number.isFinite(end) && nowMs > end) return 'selesai';
  return 'berlangsung';
}

function statusDisplayMeta(status: ExamScheduleStatus): {
  label: string;
  cellClass: string;
  textClass: string;
  cardBorderClass: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  switch (status) {
    case 'berlangsung':
      return {
        label: 'Sedang Berlangsung',
        cellClass: 'bg-[#15803D] text-white',
        textClass: 'text-[#15803D]',
        cardBorderClass: 'border-[#86EFAC] bg-[#F3FAF4]',
        icon: PlayCircle,
      };
    case 'terjadwal':
      return {
        label: 'Terjadwal',
        cellClass: 'bg-[#DCFCE7] text-[#14532D] border border-[#86EFAC]',
        textClass: 'text-[#166534]',
        cardBorderClass: 'border-[#CBE3D0] bg-white',
        icon: Clock,
      };
    case 'selesai':
      return {
        label: 'Selesai',
        cellClass: 'bg-slate-100 text-slate-700 border border-slate-200',
        textClass: 'text-slate-600',
        cardBorderClass: 'border-slate-200 bg-slate-50/60',
        icon: CheckCircle2,
      };
    case 'nonaktif':
      return {
        label: 'Nonaktif',
        cellClass: 'bg-amber-50 text-amber-800 border border-amber-200',
        textClass: 'text-amber-700',
        cardBorderClass: 'border-amber-200 bg-amber-50/40',
        icon: PauseCircle,
      };
  }
}

export const CbtExamCalendarCard: React.FC<CbtExamCalendarCardProps> = ({
  user,
  onNavigateCbt,
}) => {
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => toDateKey(today), [today]);

  const [exams, setExams] = useState<CbtExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  const [viewYear, setViewYear] = useState<number>(today.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(today.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [detailScope, setDetailScope] = useState<DetailScope>('day');
  const [copiedExamId, setCopiedExamId] = useState<string>('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const unsub = subscribeTeacherCbtExams(
      user.id,
      (rows) => {
        setExams(rows);
        setLoading(false);
        setError('');
        setLastSyncedAt(
          new Date().toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
      },
      (msg) => {
        setError(msg);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [user.id]);

  async function handleManualSync() {
    setSyncing(true);
    setError('');
    try {
      const rows = await listTeacherCbtExams(user);
      const sorted = [...rows].sort((a, b) => {
        const aStart = new Date(a.jam_mulai).getTime() || 0;
        const bStart = new Date(b.jam_mulai).getTime() || 0;
        return aStart - bStart;
      });
      setExams(sorted);
      setLastSyncedAt(
        new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    } catch (err: any) {
      setError(err?.message || 'Gagal menyinkronkan jadwal ujian CBT.');
    } finally {
      setSyncing(false);
    }
  }

  const nowMs = Date.now();

  const filteredExams = useMemo(() => {
    if (statusFilter === 'all') return exams;
    return exams.filter((ex) => getExamStatus(ex, nowMs) === statusFilter);
  }, [exams, statusFilter, nowMs]);

  // Build map from YYYY-MM-DD -> CbtExam[] for all days covered by each exam
  const examsByDateKey = useMemo(() => {
    const map = new Map<string, CbtExam[]>();
    for (const exam of filteredExams) {
      const startDt = parseDateTimeLocal(exam.jam_mulai);
      const endDt = parseDateTimeLocal(exam.jam_tutup) || startDt;
      if (!startDt || !endDt) continue;

      const cur = startOfLocalDay(startDt);
      const last = startOfLocalDay(endDt);
      // Cap span iteration to 90 days as a safety bound
      let guard = 0;
      while (cur.getTime() <= last.getTime() && guard < 90) {
        const key = toDateKey(cur);
        const existing = map.get(key) || [];
        existing.push(exam);
        map.set(key, existing);
        cur.setDate(cur.getDate() + 1);
        guard++;
      }
    }
    return map;
  }, [filteredExams]);

  // Calendar grid days (Monday-first, 5 or 6 weeks)
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const lastOfMonth = new Date(viewYear, viewMonth + 1, 0);
    // JS getDay(): 0=Sun..6=Sat -> convert to 0=Mon..6=Sun
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const totalCells = startOffset + lastOfMonth.getDate() > 35 ? 42 : 35;

    const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);
    const cells: Array<{
      date: Date;
      dateKey: string;
      dayNumber: number;
      inCurrentMonth: boolean;
      isToday: boolean;
      weekIndex: number;
    }> = [];

    for (let i = 0; i < totalCells; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const key = toDateKey(d);
      cells.push({
        date: d,
        dateKey: key,
        dayNumber: d.getDate(),
        inCurrentMonth: d.getMonth() === viewMonth && d.getFullYear() === viewYear,
        isToday: key === todayKey,
        weekIndex: Math.floor(i / 7),
      });
    }
    return cells;
  }, [viewYear, viewMonth, todayKey]);

  // Monthly exams & stats (for the viewed month across all statuses or active filter)
  const monthExamsAllStatuses = useMemo(() => {
    const seen = new Set<string>();
    const list: CbtExam[] = [];
    const monthStart = new Date(viewYear, viewMonth, 1, 0, 0, 0, 0).getTime();
    const monthEnd = new Date(viewYear, viewMonth + 1, 0, 23, 59, 59, 999).getTime();

    for (const exam of exams) {
      const start = parseDateTimeLocal(exam.jam_mulai)?.getTime();
      const end = parseDateTimeLocal(exam.jam_tutup)?.getTime() ?? start;
      if (start === undefined || end === undefined) continue;
      if (end >= monthStart && start <= monthEnd && !seen.has(exam.id)) {
        seen.add(exam.id);
        list.push(exam);
      }
    }
    return list;
  }, [exams, viewYear, viewMonth]);

  const monthFilteredExams = useMemo(() => {
    if (statusFilter === 'all') return monthExamsAllStatuses;
    return monthExamsAllStatuses.filter((ex) => getExamStatus(ex, nowMs) === statusFilter);
  }, [monthExamsAllStatuses, statusFilter, nowMs]);

  const monthStats = useMemo(() => {
    let berlangsung = 0;
    let terjadwal = 0;
    let selesai = 0;
    let nonaktif = 0;
    for (const exam of monthExamsAllStatuses) {
      const st = getExamStatus(exam, nowMs);
      if (st === 'berlangsung') berlangsung++;
      else if (st === 'terjadwal') terjadwal++;
      else if (st === 'selesai') selesai++;
      else nonaktif++;
    }
    return {
      total: monthExamsAllStatuses.length,
      berlangsung,
      terjadwal,
      selesai,
      nonaktif,
    };
  }, [monthExamsAllStatuses, nowMs]);

  // Weekly distribution breakdown for the viewed month
  const weeklyDistribution = useMemo(() => {
    const weeksMap = new Map<number, { weekLabel: string; count: number; activeDays: number }>();
    const totalWeeks = calendarDays.length / 7;
    for (let w = 0; w < totalWeeks; w++) {
      const slice = calendarDays.slice(w * 7, w * 7 + 7);
      const uniqueIds = new Set<string>();
      let activeDays = 0;
      for (const cell of slice) {
        if (!cell.inCurrentMonth) continue;
        const list = examsByDateKey.get(cell.dateKey) || [];
        if (list.length > 0) activeDays++;
        list.forEach((ex) => uniqueIds.add(ex.id));
      }
      const inMonthDays = slice.filter((c) => c.inCurrentMonth);
      const rangeStr =
        inMonthDays.length > 0
          ? `${inMonthDays[0].dayNumber}–${inMonthDays[inMonthDays.length - 1].dayNumber}`
          : '';
      weeksMap.set(w, {
        weekLabel: `Mg ${w + 1} (${rangeStr})`,
        count: uniqueIds.size,
        activeDays,
      });
    }
    return Array.from(weeksMap.values());
  }, [calendarDays, examsByDateKey]);

  const selectedDayExams = useMemo(
    () => examsByDateKey.get(selectedDateKey) || [],
    [examsByDateKey, selectedDateKey]
  );

  // Nearest exam month helper if current month is empty
  const nearestExamMonth = useMemo(() => {
    if (monthExamsAllStatuses.length > 0 || exams.length === 0) return null;
    const upcoming = exams.find((ex) => {
      const s = parseDateTimeLocal(ex.jam_mulai)?.getTime();
      return s !== undefined && s >= nowMs;
    });
    const target = upcoming || exams[exams.length - 1];
    const dt = parseDateTimeLocal(target.jam_mulai);
    if (!dt) return null;
    return {
      year: dt.getFullYear(),
      month: dt.getMonth(),
      dateKey: toDateKey(dt),
      label: `${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`,
    };
  }, [monthExamsAllStatuses.length, exams, nowMs]);

  function goToMonth(nextYear: number, nextMonth: number, preferDateKey?: string) {
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    if (preferDateKey) {
      setSelectedDateKey(preferDateKey);
      return;
    }
    const targetPrefix = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}`;
    if (todayKey.startsWith(targetPrefix)) {
      setSelectedDateKey(todayKey);
    } else {
      setSelectedDateKey(`${targetPrefix}-01`);
    }
  }

  function handlePrevMonth() {
    if (viewMonth === 0) goToMonth(viewYear - 1, 11);
    else goToMonth(viewYear, viewMonth - 1);
  }

  function handleNextMonth() {
    if (viewMonth === 11) goToMonth(viewYear + 1, 0);
    else goToMonth(viewYear, viewMonth + 1);
  }

  function handleCopyStudentLink(examId: string) {
    const url = `${window.location.origin}/?cbt=${examId}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedExamId(examId);
    setTimeout(() => setCopiedExamId((prev) => (prev === examId ? '' : prev)), 2000);
  }

  const displayedDetailExams = detailScope === 'day' ? selectedDayExams : monthFilteredExams;

  if (loading) {
    return (
      <section
        aria-label="Kalender Jadwal Ujian CBT"
        className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4"
      >
        <div className="h-12 w-full animate-pulse rounded-lg bg-[#EAF5EC]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-80 animate-pulse rounded-xl bg-[#F3FAF4]" />
          <div className="lg:col-span-4 h-80 animate-pulse rounded-xl bg-[#F3FAF4]" />
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Kalender Jadwal Ujian CBT"
      className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-5"
    >
      {/* Header & Sync Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2F0E5] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-[#15803D]" />
            <h3 className="text-base font-bold text-[#0F2417]">
              Kalender Ujian CBT Bulanan
            </h3>
          </div>
          <p className="text-xs text-[#4A6B56]">
            Tersinkronisasi otomatis dengan jadwal pelaksanaan ujian CBT yang dibuat guru
            {lastSyncedAt && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono-num">Pembaruan terakhir {lastSyncedAt}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3.5 py-2 text-xs">
            <span className="text-[#4A6B56]">Jadwal Bulan Ini: </span>
            <strong className="font-mono-num text-[#14532D]">{monthStats.total}</strong>
            <span className="mx-2 text-[#B8D8BF]">|</span>
            <span className="text-[#4A6B56]">Berlangsung: </span>
            <strong className="font-mono-num text-[#15803D]">{monthStats.berlangsung}</strong>
            <span className="mx-2 text-[#B8D8BF]">|</span>
            <span className="text-[#4A6B56]">Terjadwal: </span>
            <strong className="font-mono-num text-[#166534]">{monthStats.terjadwal}</strong>
            <span className="mx-2 text-[#B8D8BF]">|</span>
            <span className="text-[#4A6B56]">Selesai: </span>
            <strong className="font-mono-num text-slate-700">{monthStats.selesai}</strong>
          </div>

          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Menyinkronkan...' : 'Sinkronkan'}
          </button>

          <button
            type="button"
            onClick={() => onNavigateCbt()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap"
          >
            Kelola Ujian CBT
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={handleManualSync}
            className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Month Navigator & Status Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-[#CBE3D0] bg-white">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Bulan sebelumnya"
              className="p-2 text-[#14532D] hover:bg-[#EAF5EC] rounded-l-lg transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-3.5 py-1.5 text-sm font-bold text-[#0F2417] min-w-[154px] text-center whitespace-nowrap">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Bulan berikutnya"
              className="p-2 text-[#14532D] hover:bg-[#EAF5EC] rounded-r-lg transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => goToMonth(today.getFullYear(), today.getMonth(), todayKey)}
            className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#E2F2E5] transition-colors whitespace-nowrap"
          >
            Bulan Ini
          </button>

          {nearestExamMonth && (
            <button
              type="button"
              onClick={() =>
                goToMonth(nearestExamMonth.year, nearestExamMonth.month, nearestExamMonth.dateKey)
              }
              className="rounded-lg border border-[#86EFAC] bg-[#DCFCE7] px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#BBF7D0] transition-colors whitespace-nowrap"
            >
              Lihat Jadwal di {nearestExamMonth.label}
            </button>
          )}
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#EBF5ED] p-1 self-start md:self-auto">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'berlangsung', label: 'Berlangsung' },
              { id: 'terjadwal', label: 'Terjadwal' },
              { id: 'selesai', label: 'Selesai' },
              { id: 'nonaktif', label: 'Nonaktif' },
            ] as Array<{ id: StatusFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white text-[#14532D] shadow-xs'
                  : 'text-[#3B5946] hover:text-[#0F2417]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: 8-Col Monthly Calendar Grid + 4-Col Selected Day & Monthly Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Calendar Grid */}
        <div className="lg:col-span-8 space-y-3">
          <div className="overflow-hidden rounded-xl border border-[#CBE3D0]">
            {/* Weekday Header */}
            <div className="grid grid-cols-7 border-b border-[#CBE3D0] bg-[#F3FAF4]">
              {WEEKDAY_LABELS.map((dayName, idx) => (
                <div
                  key={dayName}
                  className={`py-2 text-center text-[11px] font-bold ${
                    idx === 6 ? 'text-amber-800' : 'text-[#1E462B]'
                  }`}
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 divide-x divide-y divide-[#E2F0E5] bg-white">
              {calendarDays.map((cell) => {
                const dayExams = examsByDateKey.get(cell.dateKey) || [];
                const isSelected = cell.dateKey === selectedDateKey;
                const hasExams = dayExams.length > 0;

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => {
                      setSelectedDateKey(cell.dateKey);
                      setDetailScope('day');
                      if (!cell.inCurrentMonth) {
                        setViewYear(cell.date.getFullYear());
                        setViewMonth(cell.date.getMonth());
                      }
                    }}
                    className={`min-h-[76px] sm:min-h-[96px] p-1.5 sm:p-2 text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#15803D] ${
                      isSelected
                        ? 'bg-[#EAF5EC] ring-2 ring-inset ring-[#15803D]'
                        : cell.inCurrentMonth
                        ? 'bg-white hover:bg-[#F7FCF8]'
                        : 'bg-slate-50/60 text-slate-400 hover:bg-slate-100/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-mono-num font-bold ${
                          cell.isToday
                            ? 'bg-[#15803D] text-white'
                            : cell.inCurrentMonth
                            ? 'text-[#0F2417]'
                            : 'text-slate-400'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>

                      {hasExams && (
                        <span className="text-[10px] font-mono-num font-semibold text-[#15803D] whitespace-nowrap">
                          <span className="hidden sm:inline">{dayExams.length} ujian</span>
                          <span className="sm:hidden">{dayExams.length}</span>
                        </span>
                      )}
                    </div>

                    {/* Desktop exam labels */}
                    <div className="mt-1.5 hidden sm:flex flex-col gap-1 w-full">
                      {dayExams.slice(0, 2).map((exam) => {
                        const st = getExamStatus(exam, nowMs);
                        const meta = statusDisplayMeta(st);
                        return (
                          <div
                            key={`${cell.dateKey}-${exam.id}`}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium truncate ${meta.cellClass}`}
                            title={`${exam.nama_ujian} (${formatDateTimeRange(exam.jam_mulai, exam.jam_tutup)})`}
                          >
                            <span className="font-mono-num">{formatTimeShort(exam.jam_mulai)}</span>{' '}
                            {exam.nama_ujian}
                          </div>
                        );
                      })}
                      {dayExams.length > 2 && (
                        <span className="text-[10px] font-semibold text-[#15803D] px-1">
                          +{dayExams.length - 2} lainnya
                        </span>
                      )}
                    </div>

                    {/* Mobile compact density bar */}
                    {hasExams && (
                      <div className="mt-1 flex sm:hidden items-center gap-0.5 w-full">
                        {dayExams.slice(0, 4).map((exam) => {
                          const st = getExamStatus(exam, nowMs);
                          const barColor =
                            st === 'berlangsung'
                              ? 'bg-[#15803D]'
                              : st === 'terjadwal'
                              ? 'bg-[#22C55E]'
                              : st === 'nonaktif'
                              ? 'bg-amber-500'
                              : 'bg-slate-400';
                          return (
                            <span
                              key={`m-${cell.dateKey}-${exam.id}`}
                              className={`h-1.5 flex-1 rounded-sm ${barColor}`}
                            />
                          );
                        })}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Legend & Weekly Distribution */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#E2F0E5] bg-[#F7FCF8] px-4 py-3 text-[11px] text-[#365441]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#15803D]" />
                Sedang Berlangsung
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#22C55E]" />
                Terjadwal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-400" />
                Selesai
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-500" />
                Nonaktif
              </span>
            </div>
            <span className="text-[#4A6B56]">Klik tanggal untuk melihat detail ujian</span>
          </div>
        </div>

        {/* Right Detail Panel: Selected Day + Monthly Weekly Distribution */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#DCEBE0] pb-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#15803D]">
                  {detailScope === 'day' ? 'Jadwal Tanggal Terpilih' : `Semua Jadwal ${MONTH_NAMES[viewMonth]}`}
                </p>
                <h4 className="text-sm font-bold text-[#0F2417] truncate">
                  {detailScope === 'day'
                    ? formatLongDateFromKey(selectedDateKey)
                    : `${MONTH_NAMES[viewMonth]} ${viewYear} (${displayedDetailExams.length} ujian)`}
                </h4>
              </div>
              <div className="inline-flex items-center rounded-md bg-[#E2F2E5] p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDetailScope('day')}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    detailScope === 'day' ? 'bg-white text-[#14532D]' : 'text-[#3B5946]'
                  }`}
                >
                  Tanggal
                </button>
                <button
                  type="button"
                  onClick={() => setDetailScope('month')}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    detailScope === 'month' ? 'bg-white text-[#14532D]' : 'text-[#3B5946]'
                  }`}
                >
                  Bulan Ini
                </button>
              </div>
            </div>

            {exams.length === 0 ? (
              <div className="rounded-lg border border-[#CBE3D0] bg-white p-4 text-center space-y-2.5">
                <p className="text-xs font-semibold text-[#0F2417]">
                  Belum ada jadwal ujian CBT yang dibuat.
                </p>
                <p className="text-[11px] text-[#4A6B56]">
                  Buat ujian baru pada menu Ujian Online (CBT) agar jadwal otomatis tersinkronisasi ke kalender ini.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateCbt()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] transition-colors"
                >
                  Buat Jadwal Ujian CBT
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : displayedDetailExams.length === 0 ? (
              <div className="rounded-lg border border-[#DCEBE0] bg-white p-4 text-center space-y-2">
                <p className="text-xs font-semibold text-[#0F2417]">
                  {detailScope === 'day'
                    ? 'Tidak ada ujian CBT pada tanggal ini.'
                    : `Tidak ada ujian CBT pada ${MONTH_NAMES[viewMonth]} ${viewYear}.`}
                </p>
                <p className="text-[11px] text-[#4A6B56]">
                  {detailScope === 'day' && monthFilteredExams.length > 0
                    ? `Terdapat ${monthFilteredExams.length} jadwal ujian di bulan ${MONTH_NAMES[viewMonth]}.`
                    : 'Gunakan navigasi bulan atau klik tombol Kelola Ujian CBT untuk menjadwalkan ujian.'}
                </p>
                {detailScope === 'day' && monthFilteredExams.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDetailScope('month')}
                    className="text-xs font-semibold text-[#15803D] hover:underline"
                  >
                    Tampilkan semua jadwal {MONTH_NAMES[viewMonth]}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-0.5">
                {displayedDetailExams.map((exam) => {
                  const st = getExamStatus(exam, nowMs);
                  const meta = statusDisplayMeta(st);
                  const StatusIcon = meta.icon;
                  const copied = copiedExamId === exam.id;

                  return (
                    <div
                      key={exam.id}
                      className={`rounded-lg border p-3.5 space-y-2 ${meta.cardBorderClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className={`inline-flex items-center gap-1 text-[11px] font-semibold ${meta.textClass}`}>
                            <StatusIcon className="h-3.5 w-3.5 shrink-0" />
                            <span>{meta.label}</span>
                          </div>
                          <h5 className="mt-0.5 text-xs font-bold text-[#0F2417] leading-snug">
                            {exam.nama_ujian}
                          </h5>
                        </div>
                      </div>

                      <div className="text-[11px] text-[#365441] space-y-1">
                        <p className="font-mono-num">
                          {formatDateTimeRange(exam.jam_mulai, exam.jam_tutup)}
                        </p>
                        <p className="text-[#4A6B56]">
                          <span className="font-mono-num font-semibold text-[#14532D]">
                            {exam.questions.length} butir soal
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{exam.soal_acak ? 'Soal Acak' : 'Soal Urut'}</span>
                          <span aria-hidden="true"> · </span>
                          <span>
                            {exam.anti_curang ? `Anti-Curang (maks ${exam.max_pelanggaran}x)` : 'Mode Standar'}
                          </span>
                        </p>
                      </div>

                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigateCbt(exam.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#15803D] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap"
                        >
                          Buka / Monitor
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyStudentLink(exam.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#14532D] hover:bg-[#EAF5EC] transition-colors whitespace-nowrap"
                        >
                          {copied ? <Check className="h-3 w-3 text-[#15803D]" /> : <Link2 className="h-3 w-3" />}
                          {copied ? 'Link Tersalin' : 'Salin Link Siswa'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Weekly Distribution Mini-Overview */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-[#0F2417]">
                Distribusi Mingguan ({MONTH_NAMES[viewMonth]})
              </h4>
              <span className="text-[11px] font-mono-num text-[#4A6B56]">
                {monthStats.total} total ujian
              </span>
            </div>
            <div className="space-y-2">
              {weeklyDistribution.map((wk) => {
                const maxWeek = Math.max(1, ...weeklyDistribution.map((w) => w.count));
                const pct = wk.count > 0 ? Math.max(12, Math.round((wk.count / maxWeek) * 100)) : 0;
                return (
                  <div key={wk.weekLabel} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#2A4B35] font-mono-num">{wk.weekLabel}</span>
                      <span className="font-mono-num text-[#4A6B56]">
                        {wk.count} ujian · {wk.activeDays} hari aktif
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#EAF5EC]">
                      <div
                        className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
