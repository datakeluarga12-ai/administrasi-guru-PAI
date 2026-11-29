import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  EyeOff,
  Flame,
  Gauge,
  IdCard,
  Loader2,
  Lock,
  Maximize2,
  Megaphone,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  computeAnswerDigest,
  getPublicCbtExam,
  getStudentAttemptById,
  lookupStudentByNis,
  normalizeAnswerKey,
  recordStudentViolation,
  saveStudentAttemptProgress,
  sha256Hex,
  startStudentCbtAttempt,
  submitStudentCbtAttempt,
  subscribeTeacherBroadcastMessages,
} from '../lib/cbtRepo';
import {
  CbtAttempt,
  CbtBroadcastMessage,
  CbtExam,
  CbtOptionKey,
  CbtQuestionPublic,
  CbtStudentLookup,
} from '../types/administrasi';

interface CbtStudentViewProps {
  examId: string;
}

const VISUAL_LETTERS: CbtOptionKey[] = ['A', 'B', 'C', 'D', 'E'];

function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return '00:00:00';
  const totalSec = Math.floor(msRemaining / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export const CbtStudentView: React.FC<CbtStudentViewProps> = ({ examId }) => {
  const [loadingExam, setLoadingExam] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [exam, setExam] = useState<CbtExam | null>(null);
  const [attempt, setAttempt] = useState<CbtAttempt | null>(null);

  // Student Login Form (NIS-only auto-lookup)
  const [nisInput, setNisInput] = useState('');
  const [lookingUpStudent, setLookingUpStudent] = useState(false);
  const [studentProfile, setStudentProfile] = useState<CbtStudentLookup | null>(null);
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [refreshingExam, setRefreshingExam] = useState(false);
  const [starting, setStarting] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Active exam runner state
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [savingProgress, setSavingProgress] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [cheatBanner, setCheatBanner] = useState<string>('');
  const [checkingUnlock, setCheckingUnlock] = useState(false);
  const [broadcastMessages, setBroadcastMessages] = useState<CbtBroadcastMessage[]>([]);
  const [dismissedBroadcastIds, setDismissedBroadcastIds] = useState<string[]>([]);

  // Quisis (Balapan) race state
  const [racePoints, setRacePoints] = useState(0);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [questionTimeLeft, setQuestionTimeLeft] = useState<number>(30);
  const [quisisFeedback, setQuisisFeedback] = useState<{
    chosenKey?: string;
    isCorrect: boolean | null;
    pointsEarned: number;
    streak: number;
    timedOut?: boolean;
    message: string;
  } | null>(null);

  const sessionStorageKey = `cbt_session_${examId}`;
  const lastViolationTsRef = useRef<number>(0);
  const attemptRef = useRef<CbtAttempt | null>(null);
  const answersRef = useRef<Record<string, string>>({});
  const examRef = useRef<CbtExam | null>(null);
  const fullscreenRequestedRef = useRef(false);
  const questionStartTsRef = useRef<number>(Date.now());
  const raceStatsRef = useRef<{ poin_balapan: number; streak_terbaik: number }>({
    poin_balapan: 0,
    streak_terbaik: 0,
  });
  const advanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    examRef.current = exam;
  }, [exam]);

  useEffect(() => {
    let active = true;
    async function init() {
      setLoadingExam(true);
      setLoadError('');
      try {
        const loadedExam = await getPublicCbtExam(examId);
        if (!active) return;
        setExam(loadedExam);

        // Restore existing student session from sessionStorage if present
        const savedRaw = window.sessionStorage.getItem(sessionStorageKey);
        if (savedRaw) {
          try {
            const parsed = JSON.parse(savedRaw) as { attemptId?: string; sessionSecret?: string };
            if (parsed.attemptId && parsed.sessionSecret) {
              const existingAttempt = await getStudentAttemptById(parsed.attemptId);
              const expectedHash = await sha256Hex(parsed.sessionSecret);
              if (existingAttempt && existingAttempt.session_hash === expectedHash && existingAttempt.examId === loadedExam.id) {
                if (!active) return;
                setAttempt(existingAttempt);
                setAnswers(existingAttempt.answers || {});
                const restoredPoin = Number(existingAttempt.poin_balapan || 0);
                const restoredStreak = Number(existingAttempt.streak_terbaik || 0);
                setRacePoints(restoredPoin);
                setBestStreak(restoredStreak);
                raceStatsRef.current = { poin_balapan: restoredPoin, streak_terbaik: restoredStreak };
                if (loadedExam.jenis_cbt === 'quisis' && existingAttempt.status === 'sedang_mengerjakan') {
                  const order = existingAttempt.question_order.length
                    ? existingAttempt.question_order
                    : loadedExam.questions.map((q) => q.id);
                  const nextIdx = order.findIndex((qid) => !String(existingAttempt.answers?.[qid] || '').trim());
                  setCurrentIndex(nextIdx >= 0 ? nextIdx : Math.max(0, order.length - 1));
                }
              }
            }
          } catch {
            // Ignore corrupt sessionStorage
          }
        }
      } catch (err: any) {
        if (!active) return;
        setLoadError(err?.message || 'Gagal membuka ujian CBT. Pastikan link dari guru benar.');
      } finally {
        if (active) setLoadingExam(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [examId, sessionStorageKey]);

  // Real-time subscription to teacher broadcast announcements (Pesan Siaran)
  useEffect(() => {
    if (!exam?.ownerId) return;
    const unsub = subscribeTeacherBroadcastMessages(exam.ownerId, (msgs) => {
      setBroadcastMessages(msgs);
    });
    return () => unsub();
  }, [exam?.ownerId]);

  // Auto-load student data when NIS is entered
  useEffect(() => {
    const trimmed = nisInput.trim();
    if (!trimmed || trimmed.length < 3) {
      setStudentProfile(null);
      setLookupNotFound(false);
      setLookingUpStudent(false);
      return;
    }

    let cancelled = false;
    setLookingUpStudent(true);
    setLookupNotFound(false);
    setLoginError('');

    const timer = window.setTimeout(async () => {
      try {
        const found = await lookupStudentByNis(trimmed);
        if (cancelled) return;
        setStudentProfile(found);
        setLookupNotFound(!found);
      } catch (err: any) {
        if (cancelled) return;
        setStudentProfile(null);
        setLookupNotFound(false);
        setLoginError(err?.message || 'Gagal memuat data siswa berdasarkan NIS.');
      } finally {
        if (!cancelled) setLookingUpStudent(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [nisInput]);

  // Countdown timer + auto-submit when exam window closes
  const handleFinishExam = useCallback(
    async (
      overrideAnswers?: Record<string, string>,
      overrideRace?: { poin_balapan: number; streak_terbaik: number }
    ) => {
      const currentAttempt = attemptRef.current;
      const currentExam = examRef.current;
      if (!currentAttempt || !currentExam || currentAttempt.status !== 'sedang_mengerjakan') return;

      const finalAnswers = overrideAnswers || answersRef.current;
      const startTs = new Date(currentAttempt.mulai_at).getTime();
      const durasiDetik = Number.isFinite(startTs)
        ? Math.max(1, Math.round((Date.now() - startTs) / 1000))
        : 0;
      const poinBalapan = overrideRace?.poin_balapan ?? raceStatsRef.current.poin_balapan;
      const streakTerbaik = overrideRace?.streak_terbaik ?? raceStatsRef.current.streak_terbaik;

      setSubmitting(true);
      try {
        const res = await submitStudentCbtAttempt(currentAttempt.id, finalAnswers, currentExam, {
          poin_balapan: poinBalapan,
          streak_terbaik: streakTerbaik,
          durasi_detik: durasiDetik,
        });
        setAttempt((prev) =>
          prev
            ? {
                ...prev,
                status: 'selesai',
                benar_count: res.benar_count,
                total_pg: res.total_pg,
                nilai_skor: res.nilai_skor,
                poin_balapan: res.poin_balapan,
                durasi_detik: res.durasi_detik,
                streak_terbaik: res.streak_terbaik,
                selesai_at: res.selesai_at,
                answers: finalAnswers,
              }
            : prev
        );
        setConfirmSubmitOpen(false);
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
      } catch (err: any) {
        setCheatBanner(err?.message || 'Gagal mengirim jawaban. Periksa koneksi lalu coba kirim ulang.');
      } finally {
        setSubmitting(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!exam || !attempt || attempt.status !== 'sedang_mengerjakan') return;

    const endMs = new Date(exam.jam_tutup).getTime();
    const tick = () => {
      const diff = endMs - Date.now();
      setRemainingMs(Math.max(0, diff));
      if (Number.isFinite(endMs) && diff <= 0) {
        handleFinishExam();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [exam, attempt?.status, handleFinishExam]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  // Anti-Curang Monitors (tab switch, blur, fullscreen exit, copy/paste/devtools)
  const triggerViolation = useCallback(async (reason: string) => {
    const currentExam = examRef.current;
    const currentAttempt = attemptRef.current;
    if (!currentExam || !currentExam.anti_curang || !currentAttempt || currentAttempt.status !== 'sedang_mengerjakan') {
      return;
    }

    const now = Date.now();
    if (now - lastViolationTsRef.current < 1500) return;
    lastViolationTsRef.current = now;

    const answeredCount = Object.values(answersRef.current).filter((v) => String(v || '').trim().length > 0).length;
    setCheatBanner(`Peringatan Anti-Curang: ${reason}`);

    try {
      const res = await recordStudentViolation({
        attemptId: currentAttempt.id,
        reason,
        currentCount: currentAttempt.pelanggaran_count,
        currentLogs: currentAttempt.pelanggaran_logs,
        maxPelanggaran: currentExam.max_pelanggaran || 3,
        answers: answersRef.current,
        answeredCount,
      });
      setAttempt((prev) =>
        prev
          ? {
              ...prev,
              pelanggaran_count: res.pelanggaran_count,
              pelanggaran_logs: res.pelanggaran_logs,
              status: res.status,
            }
          : prev
      );
    } catch {
      // Non-fatal network glitch while logging
    }
  }, []);

  useEffect(() => {
    if (!exam?.anti_curang || attempt?.status !== 'sedang_mengerjakan') return;

    const onVisibilityChange = () => {
      if (document.hidden) {
        triggerViolation('Berpindah tab atau meminimalkan halaman ujian');
      }
    };

    const onWindowBlur = () => {
      triggerViolation('Fokus keluar dari jendela ujian');
    };

    const onFullscreenChange = () => {
      if (fullscreenRequestedRef.current && !document.fullscreenElement) {
        triggerViolation('Keluar dari mode layar penuh (Fullscreen)');
      }
    };

    const onClipboardOrMenu = (e: Event) => {
      e.preventDefault();
      setCheatBanner('Fitur salin, tempel, dan klik kanan dinonaktifkan selama ujian.');
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && ['C', 'V', 'X', 'U', 'P', 'S'].includes(key)) ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ['I', 'J', 'C'].includes(key))
      ) {
        e.preventDefault();
        triggerViolation(`Menekan pintasan terlarang (${e.key})`);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('copy', onClipboardOrMenu);
    document.addEventListener('cut', onClipboardOrMenu);
    document.addEventListener('paste', onClipboardOrMenu);
    document.addEventListener('contextmenu', onClipboardOrMenu);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('copy', onClipboardOrMenu);
      document.removeEventListener('cut', onClipboardOrMenu);
      document.removeEventListener('paste', onClipboardOrMenu);
      document.removeEventListener('contextmenu', onClipboardOrMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exam?.anti_curang, attempt?.status, triggerViolation]);

  async function handleRefreshExamVisibility() {
    setRefreshingExam(true);
    try {
      const fresh = await getPublicCbtExam(examId);
      setExam(fresh);
    } catch (err: any) {
      setLoadError(err?.message || 'Gagal memeriksa status ujian terbaru.');
    } finally {
      setRefreshingExam(false);
    }
  }

  async function handleStudentLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!exam) return;
    const trimmedNis = nisInput.trim();
    if (!trimmedNis) {
      setLoginError('Masukkan NIS / NISN Anda terlebih dahulu.');
      return;
    }

    setLoginError('');
    setStarting(true);

    try {
      const normalizedInput = trimmedNis.replace(/[^a-zA-Z0-9_-]/g, '_');
      let profile = studentProfile;
      if (!profile || profile.nis.toLowerCase() !== normalizedInput.toLowerCase()) {
        profile = await lookupStudentByNis(trimmedNis);
        setStudentProfile(profile);
        setLookupNotFound(!profile);
      }

      if (!profile) {
        setLoginError('NIS tidak ditemukan di Data Siswa. Periksa kembali NIS Anda atau hubungi Guru PAI.');
        return;
      }

      const { attempt: created, sessionSecret } = await startStudentCbtAttempt({
        exam,
        nis: profile.nis,
        nama_siswa: profile.nama_siswa,
        kelas: profile.kelas,
      });

      window.sessionStorage.setItem(
        sessionStorageKey,
        JSON.stringify({ attemptId: created.id, sessionSecret })
      );

      setAttempt(created);
      setAnswers(created.answers || {});
      setCurrentIndex(0);
      setRacePoints(0);
      setCurrentStreak(0);
      setBestStreak(0);
      raceStatsRef.current = { poin_balapan: 0, streak_terbaik: 0 };
      setQuisisFeedback(null);

      if (exam.anti_curang && document.documentElement.requestFullscreen) {
        fullscreenRequestedRef.current = true;
        document.documentElement.requestFullscreen().catch(() => {
          fullscreenRequestedRef.current = false;
        });
      }
    } catch (err: any) {
      setLoginError(err?.message || 'Gagal masuk ke ujian CBT.');
    } finally {
      setStarting(false);
    }
  }

  async function handleSelectAnswer(questionId: string, value: string) {
    if (!attempt || attempt.status !== 'sedang_mengerjakan') return;
    const nextAnswers = { ...answers, [questionId]: value };
    setAnswers(nextAnswers);
    const count = Object.values(nextAnswers).filter((v) => String(v || '').trim().length > 0).length;

    setSavingProgress(true);
    try {
      await saveStudentAttemptProgress(attempt.id, nextAnswers, count);
      setAttempt((prev) => (prev ? { ...prev, answers: nextAnswers, answered_count: count } : prev));
    } catch {
      // Retain local state even if transient save fails
    } finally {
      setSavingProgress(false);
    }
  }

  async function handleRefreshLockStatus() {
    if (!attempt) return;
    setCheckingUnlock(true);
    try {
      const fresh = await getStudentAttemptById(attempt.id);
      if (fresh) {
        setAttempt(fresh);
        if (fresh.status === 'sedang_mengerjakan') {
          setCheatBanner('');
          if (exam?.anti_curang && document.documentElement.requestFullscreen) {
            fullscreenRequestedRef.current = true;
            document.documentElement.requestFullscreen().catch(() => {
              fullscreenRequestedRef.current = false;
            });
          }
        }
      }
    } finally {
      setCheckingUnlock(false);
    }
  }

  const orderedQuestions = useMemo(() => {
    if (!exam) return [];
    const map = new Map<string, CbtQuestionPublic>(exam.questions.map((q) => [q.id, q]));
    if (attempt && attempt.question_order.length > 0) {
      const list = attempt.question_order.map((id) => map.get(id)).filter(Boolean) as CbtQuestionPublic[];
      if (list.length > 0) return list;
    }
    return exam.questions;
  }, [exam, attempt]);

  const currentQuestion = orderedQuestions[currentIndex] || null;
  const answeredCount = useMemo(
    () => Object.values(answers).filter((v) => String(v || '').trim().length > 0).length,
    [answers]
  );

  const isQuisisMode = exam?.jenis_cbt === 'quisis';
  const quisisQuestionLimit = exam?.quisis_waktu_per_soal || 30;

  const advanceQuisisOrFinish = useCallback(
    (nextAnswers: Record<string, string>, nextRace: { poin_balapan: number; streak_terbaik: number }) => {
      if (advanceTimerRef.current) {
        window.clearTimeout(advanceTimerRef.current);
      }
      advanceTimerRef.current = window.setTimeout(() => {
        setQuisisFeedback(null);
        if (currentIndex < orderedQuestions.length - 1) {
          setCurrentIndex((idx) => idx + 1);
        } else {
          handleFinishExam(nextAnswers, nextRace);
        }
      }, 1050);
    },
    [currentIndex, orderedQuestions.length, handleFinishExam]
  );

  const handleQuisisSubmitQuestion = useCallback(
    async (chosenKey: string | null, timedOut = false) => {
      if (!exam || !attempt || attempt.status !== 'sedang_mengerjakan' || !currentQuestion) return;
      if (quisisFeedback) return;

      const isPg = currentQuestion.bentuk_soal === 'Pilihan Ganda';
      const nextAnswers =
        chosenKey !== null
          ? { ...answersRef.current, [currentQuestion.id]: chosenKey }
          : { ...answersRef.current };

      if (chosenKey !== null) {
        setAnswers(nextAnswers);
      }

      const elapsedSec = Math.max(0, (Date.now() - questionStartTsRef.current) / 1000);
      const secLeft = Math.max(0, quisisQuestionLimit - elapsedSec);

      let isCorrect: boolean | null = null;
      let earned = 0;
      let nextStreak = currentStreak;

      if (timedOut && (chosenKey === null || !String(chosenKey).trim())) {
        isCorrect = false;
        nextStreak = 0;
      } else if (isPg && chosenKey) {
        const digest = await computeAnswerDigest(exam.id, currentQuestion.id, normalizeAnswerKey(chosenKey));
        isCorrect = digest === currentQuestion.answer_digest;
        if (isCorrect) {
          const speedOn = exam.quisis_bonus_kecepatan !== false;
          const basePts = speedOn ? 600 : 1000;
          const speedBonus = speedOn ? Math.round((secLeft / quisisQuestionLimit) * 400) : 0;
          nextStreak = currentStreak + 1;
          const streakBonus = speedOn ? Math.min(5, Math.max(0, nextStreak - 1)) * 100 : 0;
          earned = basePts + speedBonus + streakBonus;
        } else {
          nextStreak = 0;
        }
      } else if (!isPg && chosenKey && String(chosenKey).trim().length > 0) {
        isCorrect = true;
        earned = 500;
      } else {
        isCorrect = false;
        nextStreak = 0;
      }

      const nextPoints = racePoints + earned;
      const nextBestStreak = Math.max(bestStreak, nextStreak);
      setRacePoints(nextPoints);
      setCurrentStreak(nextStreak);
      setBestStreak(nextBestStreak);
      raceStatsRef.current = { poin_balapan: nextPoints, streak_terbaik: nextBestStreak };

      const message = timedOut
        ? 'Waktu Habis! Lanjut ke soal berikutnya.'
        : isCorrect
        ? `Benar! +${earned.toLocaleString('id-ID')} poin${nextStreak > 1 ? ` · Streak ${nextStreak}x` : ''}`
        : 'Kurang Tepat · Tetap semangat!';

      setQuisisFeedback({
        chosenKey: chosenKey || undefined,
        isCorrect,
        pointsEarned: earned,
        streak: nextStreak,
        timedOut,
        message,
      });

      const count = Object.values(nextAnswers).filter((v) => String(v || '').trim().length > 0).length;
      const startTs = new Date(attempt.mulai_at).getTime();
      const totalElapsed = Number.isFinite(startTs) ? Math.max(1, Math.round((Date.now() - startTs) / 1000)) : 0;

      setSavingProgress(true);
      saveStudentAttemptProgress(attempt.id, nextAnswers, count, {
        poin_balapan: nextPoints,
        streak_terbaik: nextBestStreak,
        durasi_detik: totalElapsed,
      })
        .then(() => {
          setAttempt((prev) =>
            prev
              ? {
                  ...prev,
                  answers: nextAnswers,
                  answered_count: count,
                  poin_balapan: nextPoints,
                  streak_terbaik: nextBestStreak,
                  durasi_detik: totalElapsed,
                }
              : prev
          );
        })
        .catch(() => {})
        .finally(() => setSavingProgress(false));

      advanceQuisisOrFinish(nextAnswers, { poin_balapan: nextPoints, streak_terbaik: nextBestStreak });
    },
    [
      exam,
      attempt,
      currentQuestion,
      quisisFeedback,
      quisisQuestionLimit,
      currentStreak,
      racePoints,
      bestStreak,
      advanceQuisisOrFinish,
    ]
  );

  // Per-question countdown for CBT Quisis (Balapan)
  useEffect(() => {
    if (!isQuisisMode || !attempt || attempt.status !== 'sedang_mengerjakan' || !currentQuestion || quisisFeedback) {
      return;
    }
    questionStartTsRef.current = Date.now();
    setQuestionTimeLeft(quisisQuestionLimit);

    const interval = window.setInterval(() => {
      const elapsed = (Date.now() - questionStartTsRef.current) / 1000;
      const left = Math.max(0, quisisQuestionLimit - elapsed);
      setQuestionTimeLeft(left);
      if (left <= 0) {
        const draftAnswer =
          currentQuestion.bentuk_soal === 'Uraian'
            ? String(answersRef.current[currentQuestion.id] || '').trim() || null
            : null;
        void handleQuisisSubmitQuestion(draftAnswer, true);
      }
    }, 200);

    return () => window.clearInterval(interval);
  }, [
    isQuisisMode,
    attempt?.status,
    currentIndex,
    currentQuestion?.id,
    quisisQuestionLimit,
    quisisFeedback,
    handleQuisisSubmitQuestion,
  ]);

  const visibleBroadcasts = useMemo(() => {
    if (!exam) return [];
    const activeKelas = String(attempt?.kelas || studentProfile?.kelas || '').trim().toLowerCase();
    return broadcastMessages.filter((m) => {
      if (!m.aktif) return false;
      if (m.target_exam_id !== 'ALL' && m.target_exam_id !== exam.id) return false;
      if (activeKelas && m.target_kelas !== 'ALL' && m.target_kelas.toLowerCase() !== activeKelas) {
        return false;
      }
      return true;
    });
  }, [broadcastMessages, exam, attempt?.kelas, studentProfile?.kelas]);

  const activeExamBroadcasts = useMemo(
    () => visibleBroadcasts.filter((m) => !dismissedBroadcastIds.includes(m.id)),
    [visibleBroadcasts, dismissedBroadcastIds]
  );

  function renderStudentBroadcastCards() {
    if (visibleBroadcasts.length === 0) return null;
    return (
      <div className="space-y-2.5 text-left">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#14532D]">
          <Megaphone className="h-4 w-4 text-[#15803D]" />
          <span>Pesan Siaran dari Guru ({visibleBroadcasts.length})</span>
        </div>
        {visibleBroadcasts.map((msg) => {
          const isUrgent = msg.prioritas === 'penting';
          const timeStr = new Date(msg.created_at).toLocaleString('id-ID', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <div
              key={msg.id}
              className={`rounded-xl border p-3.5 text-xs ${
                isUrgent
                  ? 'border-amber-300 bg-amber-50/90 text-amber-950'
                  : 'border-[#CBE3D0] bg-[#F3FAF4] text-[#0F2417]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      isUrgent
                        ? 'bg-amber-200 text-amber-950'
                        : 'bg-[#DCFCE7] text-[#14532D]'
                    }`}
                  >
                    {isUrgent ? 'PENTING' : msg.kategori}
                  </span>
                  {msg.target_kelas !== 'ALL' && (
                    <span className="rounded border border-[#CBE3D0] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#14532D]">
                      Khusus {msg.target_kelas}
                    </span>
                  )}
                </div>
                <span className="text-[11px] opacity-75 font-mono-num">{timeStr}</span>
              </div>
              <p className="mt-1.5 font-bold">{msg.judul}</p>
              <p className="mt-1 leading-relaxed whitespace-pre-line opacity-90">{msg.isi}</p>
              <p className="mt-1.5 text-[11px] opacity-75">Pengirim: {msg.pengirim}</p>
            </div>
          );
        })}
      </div>
    );
  }

  if (loadingExam) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6 text-sm text-slate-600">
        Memuat Portal Ujian Online (CBT) SMK Negeri Karangpucung...
      </div>
    );
  }

  if (loadError || !exam) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-base font-bold text-slate-900">Ujian Tidak Dapat Dibuka</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {loadError || 'Link ujian CBT tidak valid atau ujian sudah dinonaktifkan oleh guru.'}
          </p>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163864]"
          >
            Kembali ke Beranda
          </a>
        </div>
      </div>
    );
  }

  // HIDDEN EXAM MENU WHEN TOKEN MENU IS DISABLED BY TEACHER
  if (exam.tampilkan_token === false && (!attempt || attempt.status !== 'selesai')) {
    return (
      <div className="min-h-screen bg-[#EAF5EC] flex items-center justify-center p-4 md:p-8">
        <div className="max-w-md w-full rounded-2xl border border-[#CBE3D0] bg-white overflow-hidden shadow-sm">
          <div className="bg-[#14532D] px-6 py-5 text-white flex items-center gap-3.5">
            <img
              src="/assets/school/logo_smk.jpg"
              alt="Logo SMK Negeri Karangpucung"
              referrerPolicy="no-referrer"
              className="h-11 w-11 rounded-lg bg-white object-contain p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-green-200">Portal Ujian Online (CBT) Siswa PAI</p>
              <h1 className="text-base font-bold truncate">SMK Negeri Karangpucung</h1>
            </div>
          </div>

          <div className="p-7 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <EyeOff className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-[#0F2417]">Menu Ujian Siswa Tidak Ditampilkan</h2>
              <p className="text-xs text-[#4A6B56] leading-relaxed">
                Menu token untuk ujian ini sedang disembunyikan oleh Guru PAI, sehingga menu ujian siswa belum muncul.
                Silakan tunggu sampai guru menampilkan menu token, lalu periksa kembali.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                disabled={refreshingExam}
                onClick={handleRefreshExamVisibility}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingExam ? 'animate-spin' : ''}`} />
                {refreshingExam ? 'Memeriksa...' : 'Periksa Kembali'}
              </button>
              <a
                href="/"
                className="inline-flex items-center justify-center rounded-lg border border-[#CBE3D0] bg-white px-4 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
              >
                Kembali ke Beranda
              </a>
            </div>
            {visibleBroadcasts.length > 0 && (
              <div className="pt-4 border-t border-[#E2F0E5]">
                {renderStudentBroadcastCards()}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 1: STUDENT LOGIN FORM (NIS-ONLY WITH AUTO-LOADED STUDENT DATA)
  if (!attempt) {
    const startDate = new Date(exam.jam_mulai);
    const endDate = new Date(exam.jam_tutup);
    const now = Date.now();
    const notStarted = Number.isFinite(startDate.getTime()) && now < startDate.getTime();
    const alreadyClosed = Number.isFinite(endDate.getTime()) && now > endDate.getTime();

    return (
      <div className="min-h-screen bg-[#EAF5EC] flex items-center justify-center p-4 md:p-8">
        <div className="w-full max-w-xl rounded-2xl border border-[#CBE3D0] bg-white shadow-sm overflow-hidden">
          <div className="bg-[#14532D] px-6 py-5 text-white flex items-center gap-3.5">
            <img
              src="/assets/school/logo_smk.jpg"
              alt="Logo SMK Negeri Karangpucung"
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-lg bg-white object-contain p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-green-200">Portal Ujian Online (CBT) Siswa PAI</p>
              <h1 className="text-base font-bold truncate">SMK Negeri Karangpucung</h1>
            </div>
          </div>

          <div className="p-6 md:p-7 space-y-5">
            <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#14532D] text-sm">{exam.nama_ujian}</span>
                <span className="text-[11px] font-semibold text-[#14532D]">
                  {exam.jenis_cbt === 'quisis' ? 'CBT Quisis (Balapan)' : 'CBT Biasa'} · {exam.questions.length} Soal
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[#365441]">
                <p>
                  <Clock className="inline h-3.5 w-3.5 mr-1 text-[#15803D]" />
                  Mulai: <strong>{startDate.toLocaleString('id-ID')}</strong>
                </p>
                <p>
                  <Clock className="inline h-3.5 w-3.5 mr-1 text-[#15803D]" />
                  Tutup: <strong>{endDate.toLocaleString('id-ID')}</strong>
                </p>
              </div>
              {exam.jenis_cbt === 'quisis' && (
                <p className="text-[11px] font-medium text-[#14532D] flex items-center gap-1.5 pt-1.5 border-t border-[#CBE3D0]">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  Mode Balapan: {exam.quisis_waktu_per_soal || 30} detik/soal · Jawab cepat &amp; tepat untuk raih poin kecepatan dan bonus streak!
                </p>
              )}
              {exam.anti_curang && (
                <p className="text-[11px] font-medium text-amber-800 flex items-center gap-1.5 pt-1.5 border-t border-[#CBE3D0]">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  Mode Anti-Curang Aktif: Dilarang berpindah tab, membuka aplikasi lain, atau menyalin soal.
                </p>
              )}
            </div>

            {renderStudentBroadcastCards()}

            {(!exam.aktif || notStarted || alreadyClosed) && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
                {!exam.aktif
                  ? 'Ujian ini sedang dinonaktifkan sementara oleh guru.'
                  : notStarted
                  ? `Ujian belum dibuka. Silakan login kembali pada ${startDate.toLocaleString('id-ID')}.`
                  : `Waktu pengerjaan ujian telah ditutup pada ${endDate.toLocaleString('id-ID')}.`}
              </div>
            )}

            {loginError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
                {loginError}
              </div>
            )}

            <form onSubmit={handleStudentLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1.5">
                  NIS / NISN Siswa <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <IdCard className="absolute left-3 top-3 h-4 w-4 text-[#5D8269]" />
                  <input
                    type="text"
                    required
                    autoFocus
                    value={nisInput}
                    onChange={(e) => setNisInput(e.target.value)}
                    placeholder="Masukkan NIS Anda (contoh: 20261001)"
                    className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] pl-9 pr-9 py-2.5 text-sm font-mono-num font-semibold text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                  />
                  {lookingUpStudent && (
                    <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-[#15803D]" />
                  )}
                </div>
                <p className="mt-1.5 text-[11px] text-[#4A6B56]">
                  Masukkan NIS yang terdaftar di Data Siswa untuk memuat identitas Anda secara otomatis.
                </p>
              </div>

              {studentProfile && (
                <div className="rounded-xl border border-[#86EFAC] bg-[#F3FAF4] p-4 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-[#14532D]">
                    <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                    <span>Data Siswa Ditemukan</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-[#CBE3D0]">
                    <div>
                      <p className="text-[11px] text-[#4A6B56]">Nama Lengkap</p>
                      <p className="font-bold text-[#0F2417]">{studentProfile.nama_siswa}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#4A6B56]">Kelas</p>
                      <p className="font-bold text-[#0F2417]">{studentProfile.kelas}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#4A6B56]">NIS / NISN</p>
                      <p className="font-mono-num font-semibold text-[#14532D]">{studentProfile.nis}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#4A6B56]">Tahun Pelajaran</p>
                      <p className="font-semibold text-[#1E462B]">{studentProfile.tahun_pelajaran || '-'}</p>
                    </div>
                  </div>
                </div>
              )}

              {lookupNotFound && !lookingUpStudent && nisInput.trim().length >= 3 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  NIS <strong>{nisInput.trim()}</strong> belum ditemukan pada Data Siswa. Pastikan NIS benar atau hubungi Guru PAI.
                </div>
              )}

              <button
                type="submit"
                disabled={starting || !exam.aktif || notStarted || alreadyClosed || !nisInput.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#15803D] px-4 py-3 text-sm font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
              >
                <UserCheck className="h-4 w-4" />
                {starting ? 'Memuat Data & Memulai Ujian...' : 'Masuk & Mulai Ujian'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 2: LOCKED BY ANTI-CURANG
  if (attempt.status === 'terkunci') {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full rounded-2xl border border-red-200 bg-white p-7 shadow-sm space-y-5 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
            <Lock className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Sesi Ujian Terkunci (Anti-Curang)</h1>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Halo <strong>{attempt.nama_siswa}</strong> ({attempt.kelas}), sistem mendeteksi{' '}
              <strong>{attempt.pelanggaran_count} kali pelanggaran</strong> melebihi batas maksimal ({exam.max_pelanggaran}x).
              Hubungi Guru Pengawas Anda untuk membuka kunci sesi melalui Dasbor Monitoring Guru.
            </p>
          </div>

          {attempt.pelanggaran_logs.length > 0 && (
            <div className="rounded-xl border border-red-100 bg-red-50/70 p-3.5 text-left">
              <p className="text-[11px] font-semibold text-red-800 mb-1.5">Catatan Pelanggaran:</p>
              <ul className="space-y-1 text-[11px] text-red-700 list-disc pl-4">
                {attempt.pelanggaran_logs.map((log, i) => (
                  <li key={i}>
                    <span className="font-mono font-semibold">[{log.waktu}]</span> {log.alasan}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            disabled={checkingUnlock}
            onClick={handleRefreshLockStatus}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingUnlock ? 'animate-spin' : ''}`} />
            {checkingUnlock ? 'Memeriksa Status...' : 'Periksa Status Buka Kunci'}
          </button>
        </div>
      </div>
    );
  }

  // SCREEN 3: COMPLETED RESULT SUMMARY
  if (attempt.status === 'selesai') {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="bg-[#0F294A] px-6 py-5 text-white flex items-center gap-3">
            <img
              src="/assets/school/logo_smk.jpg"
              alt="Logo SMK Negeri Karangpucung"
              referrerPolicy="no-referrer"
              className="h-11 w-11 rounded-lg bg-white object-contain p-0.5 shrink-0"
            />
            <div>
              <p className="text-[11px] text-sky-200">Bukti Penyelesaian Ujian CBT</p>
              <h1 className="text-base font-bold">{exam.nama_ujian}</h1>
            </div>
          </div>

          <div className="p-6 space-y-5 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Ujian Telah Dikumpulkan</h2>
              <p className="mt-1 text-xs text-slate-500">
                Terima kasih telah mengerjakan ujian dengan jujur dan tertib.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs space-y-2">
              {attempt.nis && (
                <div className="flex justify-between">
                  <span className="text-slate-500">NIS / NISN</span>
                  <span className="font-mono-num font-semibold text-slate-900">{attempt.nis}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Nama Siswa</span>
                <span className="font-semibold text-slate-900">{attempt.nama_siswa}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Kelas</span>
                <span className="font-semibold text-slate-900">{attempt.kelas}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Jawaban PG Benar</span>
                <span className="font-semibold text-slate-900">
                  {attempt.benar_count} / {attempt.total_pg} Soal
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Pelanggaran Anti-Curang</span>
                <span className="font-semibold text-slate-900">{attempt.pelanggaran_count} Kali</span>
              </div>
              {exam.jenis_cbt === 'quisis' && (
                <>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span className="text-slate-600 font-semibold inline-flex items-center gap-1">
                      <Trophy className="h-3.5 w-3.5 text-amber-600" />
                      Total Poin Balapan (Quisis)
                    </span>
                    <span className="font-mono-num font-extrabold text-[#14532D]">
                      {(attempt.poin_balapan || 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Streak Terbaik</span>
                    <span className="font-mono-num font-semibold text-amber-700">
                      {attempt.streak_terbaik || 0}x Berturut-turut
                    </span>
                  </div>
                  {attempt.durasi_detik ? (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Waktu Penyelesaian</span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        {attempt.durasi_detik} detik
                      </span>
                    </div>
                  ) : null}
                </>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="font-bold text-slate-800">Nilai Pilihan Ganda</span>
                <span className="text-lg font-bold text-[#0F294A]">{attempt.nilai_skor}</span>
              </div>
            </div>

            {renderStudentBroadcastCards()}
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 4: ACTIVE EXAM WORKSPACE
  const optionKeysForCurrent: CbtOptionKey[] =
    currentQuestion && currentQuestion.bentuk_soal === 'Pilihan Ganda'
      ? attempt.option_orders?.[currentQuestion.id]?.length
        ? attempt.option_orders[currentQuestion.id]
        : VISUAL_LETTERS.filter((k) => {
            const val = currentQuestion[`opsi_${k.toLowerCase()}` as keyof CbtQuestionPublic];
            return typeof val === 'string' && val.trim().length > 0;
          })
      : [];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col select-none">
      {/* Top Exam Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-[#0F294A] text-white px-4 md:px-6 py-3">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/school/logo_smk.jpg"
              alt="Logo SMK"
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-lg bg-white object-contain p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm font-bold truncate">{exam.nama_ujian}</h1>
              <p className="text-[11px] text-sky-200 truncate">
                {attempt.nis ? `${attempt.nis} · ` : ''}
                {attempt.nama_siswa} · {attempt.kelas} · Terjawab {answeredCount}/{orderedQuestions.length}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {exam.anti_curang && (
              <button
                type="button"
                onClick={() => {
                  fullscreenRequestedRef.current = true;
                  document.documentElement.requestFullscreen?.().catch(() => {});
                }}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-sky-100 hover:bg-white/20"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Layar Penuh
              </button>
            )}
            <div className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-mono font-bold flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-sky-300" />
              <span>{formatCountdown(remainingMs)}</span>
            </div>
            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-600"
            >
              <Send className="h-3.5 w-3.5" />
              Kumpulkan
            </button>
          </div>
        </div>
      </header>

      {/* Anti-cheat warning strip */}
      {cheatBanner && (
        <div className="bg-red-600 text-white px-4 py-2 text-xs font-medium flex items-center justify-between gap-3">
          <div className="max-w-6xl mx-auto w-full flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {cheatBanner} (Pelanggaran: {attempt.pelanggaran_count}/{exam.max_pelanggaran})
            </span>
            <button
              type="button"
              onClick={() => setCheatBanner('')}
              className="rounded bg-white/20 px-2 py-0.5 text-[11px] hover:bg-white/30"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Live Teacher Broadcast Notifications during Active Exam */}
      {activeExamBroadcasts.length > 0 && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="max-w-6xl mx-auto space-y-2">
            {activeExamBroadcasts.map((msg) => (
              <div key={msg.id} className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <Megaphone className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <span className="font-bold">[{msg.judul}] </span>
                    <span>{msg.isi}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissedBroadcastIds((prev) => [...prev, msg.id])}
                  aria-label="Tutup pesan siaran"
                  className="rounded p-1 text-amber-700 hover:bg-amber-200/60 shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Question & Navigator Layout */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Question Card */}
        <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 md:p-6 space-y-5 shadow-xs">
          {currentQuestion ? (
            <>
              {isQuisisMode && (
                <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 font-bold text-[#14532D]">
                        <Zap className="h-3.5 w-3.5 text-amber-600" />
                        Poin: <span className="font-mono-num">{racePoints.toLocaleString('id-ID')}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                        <Flame className="h-3.5 w-3.5" />
                        Streak: <span className="font-mono-num">{currentStreak}x</span>
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono-num text-xs font-bold ${
                        questionTimeLeft <= 5
                          ? 'text-red-600'
                          : questionTimeLeft <= 10
                          ? 'text-amber-700'
                          : 'text-[#14532D]'
                      }`}
                    >
                      <Gauge className="h-3.5 w-3.5" />
                      {Math.ceil(questionTimeLeft)} detik
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white border border-[#CBE3D0] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        questionTimeLeft <= 5
                          ? 'bg-red-600'
                          : questionTimeLeft <= 10
                          ? 'bg-amber-500'
                          : 'bg-[#15803D]'
                      }`}
                      style={{
                        width: `${Math.max(0, Math.min(100, (questionTimeLeft / quisisQuestionLimit) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-[#0F294A] px-3 py-1 text-xs font-bold text-white">
                    Soal No. {currentIndex + 1}
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    dari {orderedQuestions.length} · {currentQuestion.bentuk_soal}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {savingProgress ? 'Menyimpan jawaban...' : 'Tersimpan otomatis'}
                </span>
              </div>

              {quisisFeedback && (
                <div
                  role="status"
                  className={`rounded-xl border px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 ${
                    quisisFeedback.isCorrect
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  <span>{quisisFeedback.message}</span>
                  <span className="font-mono-num">
                    {currentIndex < orderedQuestions.length - 1 ? 'Soal berikutnya...' : 'Menghitung hasil...'}
                  </span>
                </div>
              )}

              {currentQuestion.dalil_relevan && (
                <div className="rounded-lg border border-sky-100 bg-sky-50/60 p-3.5 text-xs text-slate-700 leading-relaxed">
                  {currentQuestion.dalil_relevan}
                </div>
              )}

              <div className="text-sm md:text-[15px] text-slate-900 leading-relaxed whitespace-pre-wrap font-medium">
                {currentQuestion.pertanyaan}
              </div>

              {currentQuestion.bentuk_soal === 'Pilihan Ganda' ? (
                <div className="space-y-2.5 pt-1">
                  {optionKeysForCurrent.map((origKey, visualIdx) => {
                    const displayLabel = VISUAL_LETTERS[visualIdx] || origKey;
                    const optionText = String(
                      currentQuestion[`opsi_${origKey.toLowerCase()}` as keyof CbtQuestionPublic] || ''
                    );
                    const selected = answers[currentQuestion.id] === origKey;
                    const isFeedbackTarget = isQuisisMode && quisisFeedback?.chosenKey === origKey;
                    return (
                      <button
                        key={origKey}
                        type="button"
                        disabled={isQuisisMode && Boolean(quisisFeedback)}
                        onClick={() => {
                          if (isQuisisMode) {
                            void handleQuisisSubmitQuestion(origKey, false);
                          } else {
                            void handleSelectAnswer(currentQuestion.id, origKey);
                          }
                        }}
                        className={`w-full text-left flex items-start gap-3 rounded-xl border p-3.5 text-xs md:text-sm transition-colors ${
                          isFeedbackTarget
                            ? quisisFeedback?.isCorrect
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold'
                              : 'border-red-400 bg-red-50 text-red-900 font-semibold'
                            : selected
                            ? 'border-[#0F294A] bg-sky-50 text-slate-900 font-semibold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold ${
                            isFeedbackTarget
                              ? quisisFeedback?.isCorrect
                                ? 'bg-emerald-600 text-white'
                                : 'bg-red-600 text-white'
                              : selected
                              ? 'bg-[#0F294A] text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {displayLabel}
                        </span>
                        <span className="pt-0.5 leading-relaxed">{optionText}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jawaban Uraian Anda</label>
                  <textarea
                    rows={5}
                    disabled={isQuisisMode && Boolean(quisisFeedback)}
                    value={answers[currentQuestion.id] || ''}
                    onChange={(e) => handleSelectAnswer(currentQuestion.id, e.target.value)}
                    placeholder="Tulis jawaban uraian Anda di sini..."
                    className="w-full rounded-xl border border-slate-300 p-3.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                  {isQuisisMode && !quisisFeedback && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuisisSubmitQuestion(answers[currentQuestion.id] || '', false)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Kirim Jawaban &amp; Lanjut
                    </button>
                  )}
                </div>
              )}

              {!isQuisisMode && (
                <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Sebelumnya
                  </button>

                  {currentIndex < orderedQuestions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setCurrentIndex((i) => Math.min(orderedQuestions.length - 1, i + 1))}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163864]"
                    >
                      Berikutnya
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmSubmitOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Selesai &amp; Kumpulkan
                    </button>
                  )}
                </div>
              )}
            </>
          ) : null}
        </section>

        {/* Right Question Navigator / Quisis Race Progress & Anti-Cheat Status */}
        <aside className="lg:col-span-4 space-y-4">
          {isQuisisMode ? (
            <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-[#0F2417] flex items-center gap-1.5">
                  <Trophy className="h-4 w-4 text-amber-600" />
                  Progres Balapan Quisis
                </h2>
                <span className="text-xs font-mono-num font-bold text-[#14532D]">
                  {currentIndex + 1} / {orderedQuestions.length}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-[#E2F0E5] bg-[#F3FAF4] p-2.5">
                  <p className="text-[11px] text-[#4A6B56]">Total Poin</p>
                  <p className="text-base font-extrabold font-mono-num text-[#14532D]">
                    {racePoints.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                  <p className="text-[11px] text-amber-800">Streak Terbaik</p>
                  <p className="text-base font-extrabold font-mono-num text-amber-700">
                    {bestStreak}x
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1.5 pt-1">
                {orderedQuestions.map((q, idx) => {
                  const isPassed = idx < currentIndex;
                  const isActive = idx === currentIndex;
                  return (
                    <div
                      key={q.id}
                      className={`h-8 rounded-lg text-xs font-mono-num font-bold border flex items-center justify-center ${
                        isActive
                          ? 'border-[#15803D] bg-[#15803D] text-white'
                          : isPassed
                          ? 'border-[#CBE3D0] bg-[#EAF5EC] text-[#14532D]'
                          : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      {idx + 1}
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#4A6B56]">
                Soal berjalan berurutan sesuai waktu tiap soal. Pilih jawaban secepat dan setepat mungkin!
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <h2 className="text-xs font-bold text-slate-900">Navigasi Nomor Soal</h2>
              <div className="grid grid-cols-5 gap-2">
                {orderedQuestions.map((q, idx) => {
                  const isDone = Boolean(String(answers[q.id] || '').trim());
                  const isActive = idx === currentIndex;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      className={`h-9 rounded-lg text-xs font-bold border transition-colors ${
                        isActive
                          ? 'border-[#0F294A] bg-[#0F294A] text-white'
                          : isDone
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#0F294A]" /> Aktif
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Terjawab ({answeredCount})
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" /> Belum ({orderedQuestions.length - answeredCount})
                </span>
              </div>
            </div>
          )}

          {exam.anti_curang && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-sky-700" />
                  Status Anti-Curang
                </span>
                <span
                  className={`font-bold ${
                    attempt.pelanggaran_count > 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {attempt.pelanggaran_count} / {exam.max_pelanggaran}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Tetap berada di halaman ini hingga ujian selesai. Sistem mengunci sesi otomatis jika melebihi batas pelanggaran.
              </p>
            </div>
          )}
        </aside>
      </main>

      {/* Confirm Submit Modal */}
      {confirmSubmitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900">Kumpulkan Jawaban Ujian?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Anda telah menjawab <strong>{answeredCount}</strong> dari <strong>{orderedQuestions.length}</strong> soal.
              Setelah dikumpulkan, jawaban tidak dapat diubah kembali.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFinishExam()}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Mengumpulkan...' : 'Ya, Kumpulkan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
