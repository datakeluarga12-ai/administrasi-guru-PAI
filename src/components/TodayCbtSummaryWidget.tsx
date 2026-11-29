import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Lock,
  MonitorCheck,
  PlayCircle,
  RefreshCw,
  Users,
} from 'lucide-react';
import {
  listAllAttemptsForTeacher,
  listTeacherCbtExams,
  subscribeTeacherAllAttempts,
  subscribeTeacherCbtExams,
} from '../lib/cbtRepo';
import { AuthUser, CbtAttempt, CbtExam } from '../types/administrasi';

interface TodayCbtSummaryWidgetProps {
  user: AuthUser;
  totalStudentsCount: number;
  onOpenCbtExam: (examId?: string) => void;
}

type TodayExamWindowState = 'berlangsung' | 'menunggu' | 'selesai_hari_ini';

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseMs(raw: string): number {
  if (!raw) return NaN;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function formatHourShort(raw: string): string {
  const ms = parseMs(raw);
  if (!Number.isFinite(ms)) return '--:--';
  return new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function examOverlapsToday(exam: CbtExam, todayStartMs: number, todayEndMs: number, nowMs: number): boolean {
  const startMs = parseMs(exam.jam_mulai);
  const endMs = parseMs(exam.jam_tutup);
  if (!Number.isFinite(startMs) && !Number.isFinite(endMs)) {
    return exam.aktif;
  }
  const effectiveStart = Number.isFinite(startMs) ? startMs : endMs;
  const effectiveEnd = Number.isFinite(endMs) ? endMs : startMs;
  if (nowMs >= effectiveStart && nowMs <= effectiveEnd) {
    return true;
  }
  return effectiveStart <= todayEndMs && effectiveEnd >= todayStartMs;
}

function resolveExamWindowState(exam: CbtExam, nowMs: number): TodayExamWindowState {
  const startMs = parseMs(exam.jam_mulai);
  const endMs = parseMs(exam.jam_tutup);
  if (Number.isFinite(startMs) && nowMs < startMs) return 'menunggu';
  if (Number.isFinite(endMs) && nowMs > endMs) return 'selesai_hari_ini';
  return 'berlangsung';
}

function getStudentIdentityKey(attempt: CbtAttempt): string {
  const nis = String(attempt.nis || '').trim().toLowerCase();
  if (nis && nis !== '-') return `nis:${nis}`;
  const name = String(attempt.nama_siswa || '').trim().toLowerCase();
  const kelas = String(attempt.kelas || '').trim().toLowerCase();
  return `name:${name}|${kelas}` || attempt.id;
}

export const TodayCbtSummaryWidget: React.FC<TodayCbtSummaryWidgetProps> = ({
  user,
  totalStudentsCount,
  onOpenCbtExam,
}) => {
  const [exams, setExams] = useState<CbtExam[]>([]);
  const [attempts, setAttempts] = useState<CbtAttempt[]>([]);
  const [loadingExams, setLoadingExams] = useState(true);
  const [loadingAttempts, setLoadingAttempts] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const includeAll = user.role === 'admin' && user.authSource === 'supabase';

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setLoadingExams(true);
    setLoadingAttempts(true);
    setError('');

    const unsubExams = subscribeTeacherCbtExams(
      user.id,
      (rows) => {
        setExams(rows);
        setLoadingExams(false);
        setError('');
      },
      (msg) => {
        setError(msg);
        setLoadingExams(false);
      },
      { includeAll }
    );

    const unsubAttempts = subscribeTeacherAllAttempts(
      user.id,
      (rows) => {
        setAttempts(rows);
        setLoadingAttempts(false);
      },
      (msg) => {
        setError((prev) => prev || msg);
        setLoadingAttempts(false);
      },
      { includeAll }
    );

    return () => {
      unsubExams();
      unsubAttempts();
    };
  }, [user.id, includeAll]);

  async function handleRefresh() {
    setRefreshing(true);
    setError('');
    try {
      const [examRows, attemptRows] = await Promise.all([
        listTeacherCbtExams(user),
        listAllAttemptsForTeacher(user.id, { includeAll }),
      ]);
      setExams(examRows);
      setAttempts(attemptRows);
      setNowMs(Date.now());
    } catch (err: any) {
      setError(err?.message || 'Gagal memperbarui ringkasan ujian hari ini.');
    } finally {
      setRefreshing(false);
    }
  }

  const summaryData = useMemo(() => {
    const nowDate = new Date(nowMs);
    const todayKey = toLocalDateKey(nowDate);
    const todayStartMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0).getTime();
    const todayEndMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 23, 59, 59, 999).getTime();

    const activeTodayExams = exams.filter(
      (ex) => ex.aktif && examOverlapsToday(ex, todayStartMs, todayEndMs, nowMs)
    );

    const otherActiveCount = exams.filter(
      (ex) => ex.aktif && !examOverlapsToday(ex, todayStartMs, todayEndMs, nowMs)
    ).length;

    const attemptsByExam = new Map<string, CbtAttempt[]>();
    for (const att of attempts) {
      const list = attemptsByExam.get(att.examId) || [];
      list.push(att);
      attemptsByExam.set(att.examId, list);
    }

    const activeExamIds = new Set(activeTodayExams.map((e) => e.id));
    const uniqueStudentSet = new Set<string>();
    const finishedStudentSet = new Set<string>();
    const inProgressStudentSet = new Set<string>();
    const lockedStudentSet = new Set<string>();

    const examItems = activeTodayExams
      .map((exam) => {
        const examAttempts = attemptsByExam.get(exam.id) || [];
        const uniqueExamStudents = new Set<string>();
        let selesaiCount = 0;
        let mengerjakanCount = 0;
        let terkunciCount = 0;
        let scoreSum = 0;

        for (const att of examAttempts) {
          const sKey = getStudentIdentityKey(att);
          uniqueExamStudents.add(sKey);
          if (activeExamIds.has(exam.id)) {
            uniqueStudentSet.add(sKey);
          }

          if (att.status === 'selesai') {
            selesaiCount++;
            scoreSum += Number(att.nilai_skor || 0);
            finishedStudentSet.add(sKey);
          } else if (att.status === 'terkunci') {
            terkunciCount++;
            lockedStudentSet.add(sKey);
          } else {
            mengerjakanCount++;
            inProgressStudentSet.add(sKey);
          }
        }

        const windowState = resolveExamWindowState(exam, nowMs);
        const avgScore = selesaiCount > 0 ? Math.round(scoreSum / selesaiCount) : null;

        return {
          exam,
          windowState,
          totalPeserta: examAttempts.length,
          uniquePeserta: uniqueExamStudents.size,
          selesaiCount,
          mengerjakanCount,
          terkunciCount,
          avgScore,
        };
      })
      .sort((a, b) => {
        const rank = (st: TodayExamWindowState) =>
          st === 'berlangsung' ? 0 : st === 'menunggu' ? 1 : 2;
        const rDiff = rank(a.windowState) - rank(b.windowState);
        if (rDiff !== 0) return rDiff;
        return (parseMs(a.exam.jam_mulai) || 0) - (parseMs(b.exam.jam_mulai) || 0);
      });

    const currentlyRunningCount = examItems.filter((item) => item.windowState === 'berlangsung').length;
    const totalAttemptsAcrossActive = examItems.reduce((acc, item) => acc + item.totalPeserta, 0);
    const totalWorkingStudents = uniqueStudentSet.size;
    const participationPct =
      totalStudentsCount > 0
        ? Math.min(100, Math.round((totalWorkingStudents / totalStudentsCount) * 100))
        : 0;

    return {
      todayLabel: nowDate.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
      todayKey,
      examItems,
      currentlyRunningCount,
      otherActiveCount,
      totalWorkingStudents,
      totalAttemptsAcrossActive,
      finishedUniqueCount: finishedStudentSet.size,
      inProgressUniqueCount: inProgressStudentSet.size,
      lockedUniqueCount: lockedStudentSet.size,
      participationPct,
    };
  }, [exams, attempts, nowMs, totalStudentsCount]);

  const loading = loadingExams || loadingAttempts;

  if (loading) {
    return (
      <section
        aria-label="Ringkasan Ujian Hari Ini"
        className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4"
      >
        <div className="h-6 w-56 animate-pulse rounded bg-[#EAF5EC]" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-24 animate-pulse rounded-xl bg-[#F3FAF4]" />
          <div className="h-24 animate-pulse rounded-xl bg-[#F3FAF4]" />
          <div className="h-24 animate-pulse rounded-xl bg-[#F3FAF4]" />
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Ringkasan Ujian Hari Ini"
      className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2F0E5] pb-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-[#EAF5EC] p-2.5 text-[#15803D] shrink-0">
            <MonitorCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#0F2417]">Ringkasan Ujian Hari Ini</h3>
            <p className="text-xs text-[#4A6B56]">
              {summaryData.todayLabel} · Pantau jumlah siswa yang sudah mengerjakan ujian CBT aktif secara realtime
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Memuat...' : 'Segarkan'}
          </button>
          <button
            type="button"
            onClick={() => onOpenCbtExam()}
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
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700"
        >
          {error}
        </div>
      )}

      {/* 3 Highlight Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[#86EFAC] bg-[#F3FAF4] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#166534]">Siswa Sudah Mengerjakan</span>
            <Users className="h-4 w-4 text-[#15803D] shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[#0F2417] font-mono-num">
              {summaryData.totalWorkingStudents}
            </span>
            {totalStudentsCount > 0 && (
              <span className="text-xs font-medium text-[#4A6B56] font-mono-num">
                / {totalStudentsCount} siswa ({summaryData.participationPct}%)
              </span>
            )}
          </div>
          {totalStudentsCount > 0 ? (
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#DCEBE0]">
              <div
                className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                style={{ width: `${summaryData.participationPct}%` }}
              />
            </div>
          ) : (
            <p className="mt-1.5 text-[11px] text-[#4A6B56]">
              Total peserta unik pada ujian aktif hari ini
            </p>
          )}
        </div>

        <div className="rounded-xl border border-[#CBE3D0] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#365441]">Ujian Aktif Hari Ini</span>
            <PlayCircle className="h-4 w-4 text-[#15803D] shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[#0F2417] font-mono-num">
              {summaryData.examItems.length}
            </span>
            <span className="text-xs text-[#4A6B56]">
              ({summaryData.currentlyRunningCount} sedang berlangsung)
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-[#4A6B56]">
            {summaryData.otherActiveCount > 0
              ? `+${summaryData.otherActiveCount} ujian aktif terjadwal di hari lain`
              : 'Hanya menampilkan ujian CBT berstatus aktif'}
          </p>
        </div>

        <div className="rounded-xl border border-[#CBE3D0] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#365441]">Status Pengerjaan</span>
            <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" />
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-[#EAF5EC] px-2 py-1.5">
              <p className="text-base font-bold text-[#14532D] font-mono-num">
                {summaryData.finishedUniqueCount}
              </p>
              <p className="text-[10px] font-medium text-[#166534]">Selesai</p>
            </div>
            <div className="rounded-lg bg-amber-50 px-2 py-1.5">
              <p className="text-base font-bold text-amber-900 font-mono-num">
                {summaryData.inProgressUniqueCount}
              </p>
              <p className="text-[10px] font-medium text-amber-800">Mengerjakan</p>
            </div>
            <div className="rounded-lg bg-red-50 px-2 py-1.5">
              <p className="text-base font-bold text-red-800 font-mono-num">
                {summaryData.lockedUniqueCount}
              </p>
              <p className="text-[10px] font-medium text-red-700">Terkunci</p>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Exam Breakdown */}
      {summaryData.examItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-[#F7FCF8] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-bold text-[#0F2417]">
              Belum ada ujian CBT aktif yang dijadwalkan untuk hari ini.
            </p>
            <p className="text-[11px] text-[#4A6B56]">
              {summaryData.otherActiveCount > 0
                ? `Terdapat ${summaryData.otherActiveCount} ujian aktif pada tanggal lain di Kalender Ujian CBT.`
                : 'Buat atau aktifkan ujian di menu Ujian Online (CBT) untuk memantau kehadiran siswa hari ini.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenCbtExam()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3.5 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            Buka Ujian Online (CBT)
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-[#365441]">
            Rincian Partisipasi per Ujian Aktif ({summaryData.examItems.length})
          </p>
          <div className="divide-y divide-[#E2F0E5] rounded-xl border border-[#CBE3D0] bg-white overflow-hidden">
            {summaryData.examItems.map(
              ({
                exam,
                windowState,
                uniquePeserta,
                selesaiCount,
                mengerjakanCount,
                terkunciCount,
                avgScore,
              }) => {
                const examPct =
                  totalStudentsCount > 0
                    ? Math.min(100, Math.round((uniquePeserta / totalStudentsCount) * 100))
                    : 0;
                const statusBadge =
                  windowState === 'berlangsung'
                    ? {
                        label: 'Sedang Berlangsung',
                        cls: 'bg-[#DCFCE7] text-[#14532D] border border-[#86EFAC]',
                      }
                    : windowState === 'menunggu'
                    ? {
                        label: 'Menunggu Jam Mulai',
                        cls: 'bg-amber-50 text-amber-800 border border-amber-200',
                      }
                    : {
                        label: 'Sesi Hari Ini Berakhir',
                        cls: 'bg-slate-100 text-slate-700 border border-slate-200',
                      };

                return (
                  <div
                    key={exam.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F7FCF8] transition-colors"
                  >
                    <div className="min-w-0 space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${statusBadge.cls}`}>
                          {statusBadge.label}
                        </span>
                        <span className="rounded-md bg-[#EAF5EC] px-2 py-0.5 text-[10px] font-semibold text-[#15803D]">
                          {exam.jenis_cbt === 'quisis' ? 'Mode Kuis Cepat' : 'CBT Standar'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#4A6B56] font-mono-num">
                          <Clock className="h-3 w-3" />
                          {formatHourShort(exam.jam_mulai)} – {formatHourShort(exam.jam_tutup)} WIB
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-[#0F2417] truncate">{exam.nama_ujian}</h4>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#365441]">
                        <span>
                          <strong className="font-mono-num text-[#15803D]">{uniquePeserta}</strong> siswa sudah mengerjakan
                        </span>
                        <span className="text-[11px] text-[#4A6B56] font-mono-num">
                          Selesai: {selesaiCount} · Sedang ujian: {mengerjakanCount}
                          {terkunciCount > 0 ? ` · Terkunci: ${terkunciCount}` : ''}
                        </span>
                        {avgScore !== null && (
                          <span className="text-[11px] font-semibold text-[#14532D] font-mono-num">
                            Rata-rata nilai: {avgScore}
                          </span>
                        )}
                      </div>

                      {totalStudentsCount > 0 && (
                        <div className="pt-1 max-w-md flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EAF5EC]">
                            <div
                              className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                              style={{ width: `${examPct}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono-num font-semibold text-[#4A6B56] w-9 text-right">
                            {examPct}%
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {terkunciCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700">
                          <Lock className="h-3 w-3" />
                          {terkunciCount} terkunci
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenCbtExam(exam.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap"
                      >
                        Monitor Siswa
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }
            )}
          </div>
        </div>
      )}
    </section>
  );
};
