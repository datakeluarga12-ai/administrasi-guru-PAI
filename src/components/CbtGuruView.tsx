import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flame,
  Gauge,
  KeyRound,
  Link2,
  Lock,
  Medal,
  MonitorCheck,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Trash2,
  Trophy,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import {
  deleteAttemptByTeacher,
  deleteCbtExam,
  generateCbtToken,
  listBankSoalForCbt,
  listTeacherCbtExams,
  regenerateCbtExamToken,
  saveCbtExam,
  subscribeExamAttempts,
  syncCbtAttemptsToNilai,
  toggleCbtExamActive,
  toggleCbtExamTokenVisibility,
  updateAttemptByTeacher,
} from '../lib/cbtRepo';
import { syncDataSiswaToCbtLookup } from '../lib/firestoreRepo';
import { AuthUser, BaseRecord, CbtAttempt, CbtExam, CbtJenis, FieldDef } from '../types/administrasi';
import {
  buildCbtRekapHtml,
  CbtRekapExportOptions,
  downloadWordFile,
  exportCbtRekapToExcel,
  exportCbtRekapToPdf,
  exportRowsToCsv,
  OfficialDocMeta,
} from '../utils/exportUtils';
import { PrintPreviewModal } from './PrintPreviewModal';

interface CbtGuruViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  initialExamId?: string;
  onDocMetaChanged?: () => void;
}

type CbtTab = 'pengaturan' | 'monitoring' | 'rekap';

function toLocalDateTimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toLocalDateTimeInput(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) return toLocalDateTimeValue(parsed);
  }
  return s.slice(0, 16);
}

function toOffsetIso(localVal: string): string {
  const s = String(localVal || '').trim();
  if (!s) return '';
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return s;
  const offsetMin = -parsed.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hh = pad(Math.floor(absMin / 60));
  const mm = pad(absMin % 60);
  return `${toLocalDateTimeValue(parsed)}:00${sign}${hh}:${mm}`;
}

function defaultStartTime(): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  return toLocalDateTimeValue(d);
}

function defaultEndTime(): string {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return toLocalDateTimeValue(d);
}

const REKAP_FIELDS: FieldDef[] = [
  { key: 'nama_siswa', label: 'Nama Siswa', type: 'text', tableVisible: true },
  { key: 'kelas', label: 'Kelas', type: 'text', tableVisible: true },
  { key: 'benar_total', label: 'Benar / Total PG', type: 'text', tableVisible: true },
  { key: 'nilai_skor', label: 'Nilai', type: 'number', numeric: true, tableVisible: true },
  { key: 'predikat', label: 'Predikat', type: 'text', tableVisible: true },
  { key: 'ketuntasan', label: 'Ketuntasan', type: 'text', tableVisible: true },
  { key: 'pelanggaran_count', label: 'Pelanggaran', type: 'number', numeric: true, tableVisible: true },
  { key: 'status_label', label: 'Status', type: 'text', tableVisible: true },
  { key: 'selesai_label', label: 'Waktu Selesai', type: 'text', tableVisible: true },
];

export const CbtGuruView: React.FC<CbtGuruViewProps> = ({
  user,
  docMeta,
  initialExamId,
  onDocMetaChanged,
}) => {
  const [activeTab, setActiveTab] = useState<CbtTab>('pengaturan');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [exams, setExams] = useState<CbtExam[]>([]);
  const [bankSoal, setBankSoal] = useState<BaseRecord[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  // Exam form state (strictly scoped to requested features)
  const [namaUjian, setNamaUjian] = useState('');
  const [jamMulai, setJamMulai] = useState(defaultStartTime);
  const [jamTutup, setJamTutup] = useState(defaultEndTime);
  const [soalAcak, setSoalAcak] = useState(true);
  const [opsiAcak, setOpsiAcak] = useState(true);
  const [antiCurang, setAntiCurang] = useState(true);
  const [maxPelanggaran, setMaxPelanggaran] = useState(3);
  const [aktif, setAktif] = useState(true);
  const [tampilkanToken, setTampilkanToken] = useState(true);
  const [jenisCbt, setJenisCbt] = useState<CbtJenis>('biasa');
  const [quisisWaktuPerSoal, setQuisisWaktuPerSoal] = useState(30);
  const [quisisBonusKecepatan, setQuisisBonusKecepatan] = useState(true);
  const [quisisTampilkanKlasemen, setQuisisTampilkanKlasemen] = useState(true);
  const [token, setToken] = useState(() => generateCbtToken());
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([]);

  // Bank soal filter
  const [paketFilter, setPaketFilter] = useState('ALL');
  const [kelasFilter, setKelasFilter] = useState('ALL');

  // Monitoring & Rekap state
  const [attempts, setAttempts] = useState<CbtAttempt[]>([]);
  const [monitoringError, setMonitoringError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [expandedViolationId, setExpandedViolationId] = useState<string | null>(null);
  const [rekapKelasFilter, setRekapKelasFilter] = useState('ALL');
  const [rekapSearch, setRekapSearch] = useState('');
  const [rekapKkm, setRekapKkm] = useState<number>(75);
  const [editingAttemptId, setEditingAttemptId] = useState<string | null>(null);
  const [editScoreValue, setEditScoreValue] = useState('');
  const [savingEditScore, setSavingEditScore] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [syncingNilai, setSyncingNilai] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  async function loadInitial(preferExamId?: string) {
    setLoading(true);
    setError('');
    try {
      const [loadedExams, loadedSoal] = await Promise.all([
        listTeacherCbtExams(user),
        listBankSoalForCbt(user),
      ]);
      setExams(loadedExams);
      setBankSoal(loadedSoal);
      void syncDataSiswaToCbtLookup(user);

      const targetId = preferExamId && loadedExams.some((e) => e.id === preferExamId)
        ? preferExamId
        : loadedExams[0]?.id || '';

      if (targetId) {
        setSelectedExamId(targetId);
        setIsCreatingNew(false);
        const found = loadedExams.find((e) => e.id === targetId);
        if (found) populateFormFromExam(found);
      } else {
        resetNewExamForm(loadedSoal);
      }
    } catch (err: any) {
      setError(err?.message || 'Gagal memuat data CBT.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInitial(initialExamId);
  }, [user.id, initialExamId]);

  // Subscribe live attempts when viewing an existing exam
  useEffect(() => {
    if (!selectedExam || isCreatingNew) {
      setAttempts([]);
      return;
    }
    setMonitoringError('');
    const unsub = subscribeExamAttempts(
      selectedExam.id,
      selectedExam.ownerId,
      (rows) => setAttempts(rows),
      (msg) => setMonitoringError(msg)
    );
    return () => unsub();
  }, [selectedExam?.id, selectedExam?.ownerId, isCreatingNew]);

  function populateFormFromExam(exam: CbtExam) {
    setNamaUjian(exam.nama_ujian);
    setJamMulai(toLocalDateTimeInput(exam.jam_mulai));
    setJamTutup(toLocalDateTimeInput(exam.jam_tutup));
    setSoalAcak(exam.soal_acak);
    setOpsiAcak(exam.opsi_acak);
    setAntiCurang(exam.anti_curang);
    setMaxPelanggaran(exam.max_pelanggaran || 3);
    setAktif(exam.aktif);
    setTampilkanToken(exam.tampilkan_token !== false);
    setJenisCbt(exam.jenis_cbt === 'quisis' ? 'quisis' : 'biasa');
    setQuisisWaktuPerSoal(exam.quisis_waktu_per_soal || 30);
    setQuisisBonusKecepatan(exam.quisis_bonus_kecepatan !== false);
    setQuisisTampilkanKlasemen(exam.quisis_tampilkan_klasemen !== false);
    setToken(exam.token || generateCbtToken());
    setSelectedBankIds(exam.bank_soal_ids || []);
  }

  function resetNewExamForm(sourceSoal: BaseRecord[] = bankSoal) {
    setIsCreatingNew(true);
    setSelectedExamId('');
    setNamaUjian('');
    setJamMulai(defaultStartTime());
    setJamTutup(defaultEndTime());
    setSoalAcak(true);
    setOpsiAcak(true);
    setAntiCurang(true);
    setMaxPelanggaran(3);
    setAktif(true);
    setTampilkanToken(true);
    setJenisCbt('biasa');
    setQuisisWaktuPerSoal(30);
    setQuisisBonusKecepatan(true);
    setQuisisTampilkanKlasemen(true);
    setToken(generateCbtToken());
    setSelectedBankIds(sourceSoal.slice(0, 10).map((s) => s.id));
    setRekapKelasFilter('ALL');
    setActiveTab('pengaturan');
  }

  function handleSelectExam(exam: CbtExam) {
    setIsCreatingNew(false);
    setSelectedExamId(exam.id);
    setRekapKelasFilter('ALL');
    populateFormFromExam(exam);
    setError('');
    setNotice('');
  }

  const paketOptions = useMemo(() => {
    const set = new Set<string>();
    bankSoal.forEach((s) => {
      if (s.judul_paket) set.add(String(s.judul_paket));
    });
    return Array.from(set).sort();
  }, [bankSoal]);

  const kelasOptions = useMemo(() => {
    const set = new Set<string>();
    bankSoal.forEach((s) => {
      if (s.kelas) set.add(String(s.kelas));
    });
    return Array.from(set).sort();
  }, [bankSoal]);

  const filteredBankSoal = useMemo(() => {
    return bankSoal.filter((s) => {
      if (paketFilter !== 'ALL' && String(s.judul_paket || '') !== paketFilter) return false;
      if (kelasFilter !== 'ALL' && String(s.kelas || '') !== kelasFilter) return false;
      return true;
    });
  }, [bankSoal, paketFilter, kelasFilter]);

  function toggleQuestionSelection(id: string) {
    setSelectedBankIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function selectAllFiltered() {
    const filteredIds = filteredBankSoal.map((s) => s.id);
    setSelectedBankIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
  }

  function clearFilteredSelection() {
    const filteredSet = new Set(filteredBankSoal.map((s) => s.id));
    setSelectedBankIds((prev) => prev.filter((id) => !filteredSet.has(id)));
  }

  async function handleSaveExam(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const selectedRows = bankSoal.filter((s) => selectedBankIds.includes(s.id));
      const saved = await saveCbtExam(user, {
        id: isCreatingNew ? undefined : selectedExamId || undefined,
        nama_ujian: namaUjian,
        jam_mulai: toOffsetIso(jamMulai),
        jam_tutup: toOffsetIso(jamTutup),
        soal_acak: soalAcak,
        opsi_acak: opsiAcak,
        anti_curang: antiCurang,
        max_pelanggaran: maxPelanggaran,
        aktif,
        tampilkan_token: tampilkanToken,
        jenis_cbt: jenisCbt,
        quisis_waktu_per_soal: quisisWaktuPerSoal,
        quisis_bonus_kecepatan: quisisBonusKecepatan,
        quisis_tampilkan_klasemen: quisisTampilkanKlasemen,
        token,
        selectedBankSoal: selectedRows,
      });

      setExams((prev) => {
        const idx = prev.findIndex((item) => item.id === saved.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [saved, ...prev];
      });
      setIsCreatingNew(false);
      setSelectedExamId(saved.id);
      populateFormFromExam(saved);
      setNotice(
        saved.tampilkan_token
          ? 'Pengaturan ujian CBT disimpan. Menu token aktif dan menu ujian siswa siap diakses via NIS.'
          : 'Pengaturan ujian CBT disimpan. Menu token disembunyikan sehingga menu ujian siswa tidak muncul.'
      );
    } catch (err: any) {
      setError(err?.message || 'Gagal menyimpan pengaturan ujian CBT.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerateToken() {
    if (isCreatingNew || !selectedExam) {
      setToken(generateCbtToken());
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await regenerateCbtExamToken(selectedExam.id);
      setToken(res.token);
      setExams((prev) =>
        prev.map((e) => (e.id === selectedExam.id ? { ...e, token: res.token, token_hash: res.token_hash } : e))
      );
      setNotice(`Token ujian baru berhasil dibuat: ${res.token}`);
    } catch (err: any) {
      setError(err?.message || 'Gagal memperbarui token ujian.');
    }
  }

  async function handleToggleAktif(exam: CbtExam) {
    try {
      const next = !exam.aktif;
      await toggleCbtExamActive(exam.id, next);
      setExams((prev) => prev.map((e) => (e.id === exam.id ? { ...e, aktif: next } : e)));
      if (selectedExamId === exam.id) setAktif(next);
      setNotice(next ? 'Ujian CBT diaktifkan.' : 'Ujian CBT dinonaktifkan sementara.');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengubah status ujian.');
    }
  }

  async function handleToggleTokenVisibility(exam: CbtExam) {
    setError('');
    setNotice('');
    try {
      const next = exam.tampilkan_token === false;
      await toggleCbtExamTokenVisibility(exam.id, next);
      setExams((prev) => prev.map((e) => (e.id === exam.id ? { ...e, tampilkan_token: next } : e)));
      if (selectedExamId === exam.id) setTampilkanToken(next);
      setNotice(
        next
          ? 'Menu Token ditampilkan — Menu Ujian Siswa kini muncul dan dapat diakses siswa melalui NIS.'
          : 'Menu Token disembunyikan — Menu Ujian Siswa kini tidak muncul di halaman siswa.'
      );
    } catch (err: any) {
      setError(err?.message || 'Gagal mengubah visibilitas menu token.');
    }
  }

  async function handleDeleteExam(examId: string) {
    try {
      await deleteCbtExam(examId);
      const remaining = exams.filter((e) => e.id !== examId);
      setExams(remaining);
      setConfirmDeleteId(null);
      if (remaining.length > 0) {
        handleSelectExam(remaining[0]);
      } else {
        resetNewExamForm();
      }
      setNotice('Ujian CBT telah dihapus.');
    } catch (err: any) {
      setError(err?.message || 'Gagal menghapus ujian CBT.');
    }
  }

  const shareableLink = useMemo(() => {
    if (!selectedExam || isCreatingNew || typeof window === 'undefined') return '';
    return `${window.location.origin}/?cbt=${encodeURIComponent(selectedExam.id)}`;
  }, [selectedExam?.id, isCreatingNew]);

  async function copyText(key: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2200);
    } catch {
      setNotice(`Salin manual: ${value}`);
    }
  }

  async function handleUnlockAttempt(attempt: CbtAttempt) {
    try {
      await updateAttemptByTeacher(attempt.id, { status: 'sedang_mengerjakan' });
      setNotice(`Sesi ujian ${attempt.nama_siswa} (${attempt.kelas}) berhasil dibuka kembali.`);
    } catch (err: any) {
      setError(err?.message || 'Gagal membuka kunci peserta.');
    }
  }

  async function handleForceFinishAttempt(attempt: CbtAttempt) {
    if (!selectedExam) return;
    try {
      // Grade answered PG questions using teacher answer keys if available, else keep existing score
      let benar = attempt.benar_count;
      let totalPg = attempt.total_pg;
      let skor = attempt.nilai_skor;

      if (selectedExam.answerKeys) {
        let b = 0;
        let tp = 0;
        let earned = 0;
        let totalW = 0;
        for (const q of selectedExam.questions) {
          if (q.bentuk_soal === 'Pilihan Ganda') {
            tp++;
            const w = Math.max(1, Number(q.skor) || 1);
            totalW += w;
            const key = String(selectedExam.answerKeys[q.id]?.kunci_jawaban || '').trim().toUpperCase();
            const ans = String(attempt.answers?.[q.id] || '').trim().toUpperCase();
            if (key && ans === key) {
              b++;
              earned += w;
            }
          }
        }
        benar = b;
        totalPg = tp;
        skor = totalW > 0 ? Math.round((earned / totalW) * 100) : 0;
      }

      await updateAttemptByTeacher(attempt.id, {
        status: 'selesai',
        benar_count: benar,
        total_pg: totalPg,
        nilai_skor: skor,
        selesai_at: new Date().toISOString(),
      });
      setNotice(`Sesi ${attempt.nama_siswa} diselesaikan oleh guru dengan nilai ${skor}.`);
    } catch (err: any) {
      setError(err?.message || 'Gagal menyelesaikan sesi peserta.');
    }
  }

  async function handleDeleteAttempt(attemptId: string) {
    try {
      await deleteAttemptByTeacher(attemptId);
      setNotice('Data sesi peserta dihapus.');
    } catch (err: any) {
      setError(err?.message || 'Gagal menghapus sesi peserta.');
    }
  }

  const rekapKelasOptions = useMemo(() => {
    const set = new Set<string>();
    attempts.forEach((a) => {
      if (a.kelas) set.add(a.kelas);
    });
    return Array.from(set).sort();
  }, [attempts]);

  async function handleSaveEditedAttemptScore(attempt: CbtAttempt) {
    const parsed = Math.max(0, Math.min(100, Math.round(Number(editScoreValue))));
    if (!Number.isFinite(parsed)) {
      setError('Nilai harus berupa angka antara 0 sampai 100.');
      return;
    }
    setSavingEditScore(true);
    setError('');
    setNotice('');
    try {
      await updateAttemptByTeacher(attempt.id, {
        nilai_skor: parsed,
        status: 'selesai',
        selesai_at: attempt.selesai_at || new Date().toISOString(),
      });
      setEditingAttemptId(null);
      setNotice(`Nilai ${attempt.nama_siswa} berhasil diperbarui menjadi ${parsed}.`);
    } catch (err: any) {
      setError(err?.message || 'Gagal memperbarui nilai siswa.');
    } finally {
      setSavingEditScore(false);
    }
  }

  const filteredRekapAttempts = useMemo(() => {
    const q = rekapSearch.trim().toLowerCase();
    const base = attempts.filter((a) => {
      if (rekapKelasFilter !== 'ALL' && a.kelas !== rekapKelasFilter) return false;
      if (q && !a.nama_siswa.toLowerCase().includes(q) && !a.kelas.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...base].sort((a, b) => {
      if (b.nilai_skor !== a.nilai_skor) return b.nilai_skor - a.nilai_skor;
      return a.nama_siswa.localeCompare(b.nama_siswa, 'id');
    });
  }, [attempts, rekapKelasFilter, rekapSearch]);

  const rekapStats = useMemo(() => {
    const finished = filteredRekapAttempts.filter((a) => a.status === 'selesai');
    const scores = finished.map((a) => Number(a.nilai_skor || 0));
    const avg = scores.length > 0 ? Math.round(scores.reduce((acc, s) => acc + s, 0) / scores.length) : 0;
    const max = scores.length > 0 ? Math.max(...scores) : 0;
    const min = scores.length > 0 ? Math.min(...scores) : 0;
    const tuntasCount = scores.filter((s) => s >= rekapKkm).length;
    return {
      total: filteredRekapAttempts.length,
      finished: finished.length,
      avg,
      max,
      min,
      tuntasCount,
      remedialCount: Math.max(0, finished.length - tuntasCount),
    };
  }, [filteredRekapAttempts, rekapKkm]);

  const rekapRows = useMemo(() => {
    return filteredRekapAttempts.map((a) => {
      const score = Number(a.nilai_skor || 0);
      const isFinished = a.status === 'selesai';
      const predikat = !isFinished
        ? '-'
        : score >= 90
        ? 'A (Sangat Baik)'
        : score >= 80
        ? 'B (Baik)'
        : score >= 75
        ? 'C (Cukup)'
        : 'D (Perlu Bimbingan)';
      const ketuntasan = !isFinished
        ? 'Belum Selesai'
        : score >= rekapKkm
        ? 'Tuntas'
        : 'Remedial';
      return {
        attempt: a,
        nama_siswa: a.nama_siswa,
        kelas: a.kelas,
        benar_total: `${a.benar_count} / ${a.total_pg}`,
        nilai_skor: isFinished ? score : '-',
        predikat,
        ketuntasan,
        pelanggaran_count: a.pelanggaran_count,
        status_label:
          a.status === 'selesai'
            ? 'Selesai'
            : a.status === 'terkunci'
            ? 'Terkunci (Anti-Curang)'
            : 'Sedang Mengerjakan',
        selesai_label: a.selesai_at ? new Date(a.selesai_at).toLocaleString('id-ID') : '-',
      };
    });
  }, [filteredRekapAttempts, rekapKkm]);

  const rekapTitle = selectedExam ? `Rekap Nilai Ujian CBT - ${selectedExam.nama_ujian}` : 'Rekap Nilai Ujian CBT';
  const rekapFilename = selectedExam
    ? `Rekap_Nilai_CBT_${selectedExam.nama_ujian.replace(/[^a-zA-Z0-9]+/g, '_')}${
        rekapKelasFilter !== 'ALL' ? `_${rekapKelasFilter.replace(/[^a-zA-Z0-9]+/g, '_')}` : ''
      }`
    : 'Rekap_Nilai_CBT';

  const rekapExportOptions = useMemo<CbtRekapExportOptions>(() => {
    const scheduleLabel = selectedExam
      ? `${new Date(selectedExam.jam_mulai).toLocaleString('id-ID')} s.d. ${new Date(
          selectedExam.jam_tutup
        ).toLocaleString('id-ID')}`
      : '-';
    return {
      filename: rekapFilename,
      examTitle: selectedExam?.nama_ujian || 'Ujian CBT PAI',
      scheduleLabel,
      kelasLabel: rekapKelasFilter === 'ALL' ? 'Semua Kelas' : rekapKelasFilter,
      totalPeserta: rekapStats.total,
      selesaiCount: rekapStats.finished,
      rataRata: rekapStats.avg,
      nilaiTertinggi: rekapStats.max,
      nilaiTerendah: rekapStats.min,
      kkm: rekapKkm,
      tuntasCount: rekapStats.tuntasCount,
      rows: rekapRows,
      meta: docMeta,
    };
  }, [selectedExam, rekapFilename, rekapKelasFilter, rekapStats, rekapKkm, rekapRows, docMeta]);

  const rekapHtmlBody = useMemo(() => buildCbtRekapHtml(rekapExportOptions), [rekapExportOptions]);

  async function handleExportExcel() {
    if (rekapRows.length === 0) return;
    setExportingExcel(true);
    setError('');
    try {
      await exportCbtRekapToExcel(rekapExportOptions);
      setNotice('File Excel (.xlsx) rekap nilai CBT berhasil diunduh.');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengekspor rekap nilai ke Excel.');
    } finally {
      setExportingExcel(false);
    }
  }

  async function handleExportPdf() {
    if (rekapRows.length === 0) return;
    setExportingPdf(true);
    setError('');
    try {
      await exportCbtRekapToPdf(rekapExportOptions);
      setNotice('File PDF (.pdf) rekap nilai CBT berhasil diunduh.');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengekspor rekap nilai ke PDF.');
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleSyncToNilai() {
    if (!selectedExam) return;
    setSyncingNilai(true);
    setError('');
    setNotice('');
    try {
      const count = await syncCbtAttemptsToNilai(
        selectedExam,
        attempts,
        user,
        docMeta.tahunPelajaran,
        docMeta.semester
      );
      if (count === 0) {
        setNotice('Belum ada peserta berstatus Selesai untuk disimpan ke Pengolahan Nilai.');
      } else {
        setNotice(`${count} nilai siswa berstatus Selesai berhasil disalin ke modul Pengolahan Nilai.`);
      }
    } catch (err: any) {
      setError(err?.message || 'Gagal menyalin nilai ke Pengolahan Nilai.');
    } finally {
      setSyncingNilai(false);
    }
  }

  const liveStats = useMemo(() => {
    const active = attempts.filter((a) => a.status === 'sedang_mengerjakan').length;
    const finished = attempts.filter((a) => a.status === 'selesai').length;
    const locked = attempts.filter((a) => a.status === 'terkunci').length;
    const avg =
      finished > 0
        ? Math.round(
            attempts.filter((a) => a.status === 'selesai').reduce((acc, a) => acc + a.nilai_skor, 0) / finished
          )
        : 0;
    return { total: attempts.length, active, finished, locked, avg };
  }, [attempts]);

  const liveLeaderboard = useMemo(() => {
    return [...attempts].sort((a, b) => {
      const poinDiff = Number(b.poin_balapan || 0) - Number(a.poin_balapan || 0);
      if (poinDiff !== 0) return poinDiff;
      const scoreDiff = Number(b.nilai_skor || 0) - Number(a.nilai_skor || 0);
      if (scoreDiff !== 0) return scoreDiff;
      const ansDiff = Number(b.answered_count || 0) - Number(a.answered_count || 0);
      if (ansDiff !== 0) return ansDiff;
      return Number(a.durasi_detik || 99999) - Number(b.durasi_detik || 99999);
    });
  }, [attempts]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Memuat Dasbor Ujian CBT &amp; Bank Soal...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Exam Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-700 mb-1">
              <MonitorCheck className="h-4 w-4" />
              <span>Computer Based Test (CBT) Siswa · Guru PAI</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900">Pengelolaan Ujian Online (CBT)</h2>
            <p className="mt-1 text-xs text-slate-500 max-w-2xl">
              Atur jadwal ujian, acak soal &amp; opsi jawaban dari Bank Soal, aktifkan anti-curang, buat token &amp; link siswa, pantau ujian secara langsung, dan ekspor rekap nilai.
            </p>
          </div>
          <button
            type="button"
            onClick={() => resetNewExamForm()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163864] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Buat Ujian Baru
          </button>
        </div>

        {/* Saved Exams Switcher */}
        {exams.length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <p className="text-[11px] font-semibold text-slate-500 mb-2">Daftar Ujian CBT Tersimpan</p>
            <div className="flex flex-wrap gap-2">
              {exams.map((exam) => {
                const isSelected = !isCreatingNew && selectedExamId === exam.id;
                return (
                  <button
                    key={exam.id}
                    type="button"
                    onClick={() => handleSelectExam(exam)}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isSelected
                        ? 'border-[#0F294A] bg-[#0F294A] text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${exam.aktif ? 'bg-emerald-400' : 'bg-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span className="truncate max-w-[220px]">{exam.nama_ujian}</span>
                    <span className={`text-[10px] ${isSelected ? 'text-sky-200' : 'text-slate-500'}`}>
                      {exam.jenis_cbt === 'quisis' ? 'Quisis · ' : ''}
                      {exam.questions.length} soal
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Shareable Student Link & Token Quick Strip (visible for saved exam) */}
      {selectedExam && !isCreatingNew && (
        <div
          className={`rounded-xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
            selectedExam.tampilkan_token !== false
              ? 'border-[#CBE3D0] bg-[#F3FAF4]'
              : 'border-amber-200 bg-amber-50/70'
          }`}
        >
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#14532D]">
                  <Link2 className="h-3.5 w-3.5 text-[#15803D]" />
                  Akses &amp; Menu Token Ujian Siswa
                </span>
                <span className="text-[11px] font-semibold text-[#1E462B]">
                  · {selectedExam.jenis_cbt === 'quisis' ? 'CBT Quisis (Balapan)' : 'CBT Biasa'}
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    selectedExam.aktif ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {selectedExam.aktif ? 'Ujian Aktif' : 'Ujian Nonaktif'}
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    selectedExam.tampilkan_token !== false
                      ? 'bg-[#DCFCE7] text-[#14532D]'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {selectedExam.tampilkan_token !== false
                    ? 'Menu Token: Tampil (Ujian Siswa Muncul)'
                    : 'Menu Token: Disembunyikan (Ujian Siswa Tidak Muncul)'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleToggleTokenVisibility(selectedExam)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  selectedExam.tampilkan_token !== false
                    ? 'border-amber-300 bg-white text-amber-800 hover:bg-amber-50'
                    : 'border-[#15803D] bg-[#15803D] text-white hover:bg-[#166534]'
                }`}
              >
                {selectedExam.tampilkan_token !== false ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    Sembunyikan Menu Token
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    Tampilkan Menu Token
                  </>
                )}
              </button>
            </div>

            {selectedExam.tampilkan_token !== false ? (
              <div className="space-y-1.5 mt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareableLink}
                    className="flex-1 min-w-[240px] rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('link', shareableLink)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap"
                  >
                    {copiedKey === 'link' ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                    {copiedKey === 'link' ? 'Link Tersalin' : 'Salin Link'}
                  </button>
                  <a
                    href={shareableLink}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Buka Halaman Siswa
                  </a>
                </div>
                <p className="text-[11px] text-[#4A6B56]">
                  Link ini dapat dibuka langsung oleh siswa tanpa login melalui browser HP atau komputer di alamat aplikasi publik sekolah.
                </p>
              </div>
            ) : (
              <p className="text-xs text-amber-900 pt-1">
                Menu token sedang disembunyikan sehingga <strong>menu ujian siswa tidak muncul</strong>. Klik{' '}
                <strong>Tampilkan Menu Token</strong> di atas untuk memunculkan menu token dan akses ujian siswa.
              </p>
            )}
          </div>

          {selectedExam.tampilkan_token !== false && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0 border-t lg:border-t-0 lg:border-l border-[#CBE3D0] pt-3 lg:pt-0 lg:pl-4">
              <div>
                <p className="text-[11px] font-medium text-[#4A6B56]">Token Ujian Aktif</p>
                <p className="text-base font-bold tracking-widest font-mono text-[#14532D]">
                  {selectedExam.token || token}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText('token', selectedExam.token || token)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1E462B] hover:bg-[#EAF5EC]"
              >
                {copiedKey === 'token' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                {copiedKey === 'token' ? 'Tersalin' : 'Salin Token'}
              </button>
              <button
                type="button"
                onClick={handleRegenerateToken}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Token Baru
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('pengaturan')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'pengaturan'
              ? 'bg-[#0F294A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Settings2 className="h-3.5 w-3.5" />
          Pengaturan Ujian &amp; Bank Soal
        </button>
        <button
          type="button"
          disabled={isCreatingNew || !selectedExam}
          onClick={() => setActiveTab('monitoring')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
            activeTab === 'monitoring'
              ? 'bg-[#0F294A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          Monitoring Ujian ({liveStats.active} Aktif)
        </button>
        <button
          type="button"
          disabled={isCreatingNew || !selectedExam}
          onClick={() => setActiveTab('rekap')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
            activeTab === 'rekap'
              ? 'bg-[#0F294A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Award className="h-3.5 w-3.5" />
          Rekap Nilai Ujian ({liveStats.finished})
        </button>
      </div>

      {/* TAB 1: PENGATURAN UJIAN & BANK SOAL */}
      {activeTab === 'pengaturan' && (
        <form onSubmit={handleSaveExam} className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isCreatingNew ? 'Pengaturan Ujian CBT Baru' : `Edit Pengaturan: ${selectedExam?.nama_ujian || ''}`}
                </h3>
                <p className="text-xs text-slate-500">
                  Atur judul, waktu pelaksanaan, pengacakan, keamanan anti-curang, serta token ujian.
                </p>
              </div>

              {!isCreatingNew && selectedExam && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleAktif(selectedExam)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      selectedExam.aktif
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    {selectedExam.aktif ? 'Nonaktifkan Ujian' : 'Aktifkan Ujian'}
                  </button>
                  {confirmDeleteId === selectedExam.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDeleteExam(selectedExam.id)}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Ya, Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedExam.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Jenis CBT Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Jenis CBT <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setJenisCbt('biasa')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                    jenisCbt === 'biasa'
                      ? 'border-[#14532D] bg-[#F3FAF4]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      jenisCbt === 'biasa' ? 'bg-[#14532D] text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <MonitorCheck className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">CBT Biasa</span>
                      {jenisCbt === 'biasa' && (
                        <span className="text-[11px] font-semibold text-[#15803D]">Dipilih</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 leading-relaxed">
                      Ujian standar dengan navigasi bebas antar nomor soal, rincian kisi/uraian, dan batas waktu global.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setJenisCbt('quisis')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                    jenisCbt === 'quisis'
                      ? 'border-[#15803D] bg-[#F3FAF4]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      jenisCbt === 'quisis' ? 'bg-[#15803D] text-white' : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    <Zap className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">CBT Quisis (Balapan)</span>
                      {jenisCbt === 'quisis' && (
                        <span className="text-[11px] font-semibold text-[#15803D]">Dipilih</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 leading-relaxed">
                      Mode balapan interaktif dengan timer per soal, poin bonus kecepatan, streak jawaban beruntun, dan klasemen langsung.
                    </p>
                  </div>
                </button>
              </div>

              {jenisCbt === 'quisis' && (
                <div className="rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                  <div>
                    <label className="block text-xs font-semibold text-[#14532D] mb-1">
                      <span className="inline-flex items-center gap-1">
                        <Gauge className="h-3.5 w-3.5" />
                        Waktu per Soal
                      </span>
                    </label>
                    <select
                      value={quisisWaktuPerSoal}
                      onChange={(e) => setQuisisWaktuPerSoal(Number(e.target.value) || 30)}
                      className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#0F2417]"
                    >
                      {[15, 20, 30, 45, 60, 90, 120].map((sec) => (
                        <option key={sec} value={sec}>
                          {sec} detik / soal
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#0F2417]">
                    <input
                      type="checkbox"
                      checked={quisisBonusKecepatan}
                      onChange={(e) => setQuisisBonusKecepatan(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#15803D]"
                    />
                    <span>
                      <strong className="block text-[#14532D]">Bonus Kecepatan &amp; Streak</strong>
                      <span className="text-[11px] text-[#4A6B56]">
                        Jawaban cepat dan beruntun mendapat poin balapan lebih tinggi.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#0F2417]">
                    <input
                      type="checkbox"
                      checked={quisisTampilkanKlasemen}
                      onChange={(e) => setQuisisTampilkanKlasemen(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#15803D]"
                    />
                    <span>
                      <strong className="block text-[#14532D]">Klasemen Balapan Live</strong>
                      <span className="text-[11px] text-[#4A6B56]">
                        Tampilkan podium peringkat dan lintasan balap di tab Monitoring.
                      </span>
                    </span>
                  </label>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="md:col-span-2 lg:col-span-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Ujian <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={namaUjian}
                  onChange={(e) => setNamaUjian(e.target.value)}
                  placeholder="Contoh: Sumatif Tengah Semester PAI Kelas X"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-500" />
                    Jam Mulai Ujian <span className="text-red-500">*</span>
                  </span>
                </label>
                <input
                  type="datetime-local"
                  required
                  value={jamMulai}
                  onChange={(e) => setJamMulai(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-500" />
                    Jam Tutup Ujian <span className="text-red-500">*</span>
                  </span>
                </label>
                <input
                  type="datetime-local"
                  required
                  value={jamTutup}
                  onChange={(e) => setJamTutup(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Token Ujian & Toggle Flags */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tampilkanToken}
                    onChange={(e) => setTampilkanToken(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#15803D]"
                  />
                  <div>
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      {tampilkanToken ? (
                        <Eye className="h-3.5 w-3.5 text-[#15803D]" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-amber-600" />
                      )}
                      Tampilkan Menu Token
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {tampilkanToken
                        ? 'Menu token tampil & menu ujian siswa muncul.'
                        : 'Menu token disembunyikan & menu ujian siswa tidak muncul.'}
                    </p>
                  </div>
                </label>

                {tampilkanToken && (
                  <div className="pt-1.5 border-t border-slate-200/80">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      <span className="inline-flex items-center gap-1">
                        <KeyRound className="h-3 w-3 text-[#14532D]" />
                        Token Ujian
                      </span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        required
                        minLength={4}
                        maxLength={24}
                        value={token}
                        onChange={(e) => setToken(e.target.value.toUpperCase())}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold tracking-wider text-[#14532D]"
                      />
                      <button
                        type="button"
                        onClick={() => setToken(generateCbtToken())}
                        title="Buat Token Acak"
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                      >
                        Acak
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={soalAcak}
                  onChange={(e) => setSoalAcak(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F294A]"
                />
                <div>
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Shuffle className="h-3.5 w-3.5 text-sky-700" />
                    Soal Acak
                  </span>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Urutan nomor soal diacak berbeda untuk setiap sesi siswa.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={opsiAcak}
                  onChange={(e) => setOpsiAcak(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F294A]"
                />
                <div>
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Shuffle className="h-3.5 w-3.5 text-indigo-700" />
                    Opsi Jawaban Acak
                  </span>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Pilihan A–E diacak otomatis dengan koreksi kunci tetap akurat.
                  </p>
                </div>
              </label>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={antiCurang}
                    onChange={(e) => setAntiCurang(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F294A]"
                  />
                  <div>
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                      Fitur Anti Curang
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Deteksi pindah tab, blur jendela, salin/tempel &amp; keluar fullscreen.
                    </p>
                  </div>
                </label>
                {antiCurang && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                    <span className="text-[11px] font-medium text-slate-600">Batas Kunci Otomatis:</span>
                    <select
                      value={maxPelanggaran}
                      onChange={(e) => setMaxPelanggaran(Number(e.target.value))}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800"
                    >
                      {[1, 2, 3, 5, 10].map((n) => (
                        <option key={n} value={n}>
                          {n}x Pelanggaran
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bank Soal Picker */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Pilih Soal dari Bank Soal ({selectedBankIds.length} Soal Dipilih)
                </h3>
                <p className="text-xs text-slate-500">
                  Soal diambil langsung dari modul Bank Soal Anda. Saring berdasarkan paket soal atau kelas.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={paketFilter}
                  onChange={(e) => setPaketFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                >
                  <option value="ALL">Semua Paket Soal</option>
                  {paketOptions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  value={kelasFilter}
                  onChange={(e) => setKelasFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                >
                  <option value="ALL">Semua Kelas</option>
                  {kelasOptions.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Pilih Semua
                </button>
                <button
                  type="button"
                  onClick={clearFilteredSelection}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            {bankSoal.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
                Bank Soal Anda masih kosong. Silakan tambahkan soal di menu <strong>Bank Soal</strong> atau buat otomatis melalui <strong>Pembuat Soal AI</strong>.
              </div>
            ) : (
              <div className="max-h-[380px] overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                {filteredBankSoal.map((item, idx) => {
                  const checked = selectedBankIds.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-start gap-3 p-3 text-xs cursor-pointer transition-colors ${
                        checked ? 'bg-sky-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleQuestionSelection(item.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F294A]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="font-bold text-slate-800">#{item.nomor_soal || idx + 1}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                            {item.judul_paket || 'Tanpa Paket'}
                          </span>
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                            {item.kelas || '-'}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {item.bentuk_soal || 'Pilihan Ganda'} · Kunci: <strong>{item.kunci_jawaban || '-'}</strong>
                          </span>
                        </div>
                        <p className="text-slate-700 line-clamp-2">{item.pertanyaan || '-'}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aktif}
                  onChange={(e) => setAktif(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F294A]"
                />
                Langsung aktifkan ujian agar link dapat dibuka siswa
              </label>

              <button
                type="submit"
                disabled={saving || selectedBankIds.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#163864] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Menyimpan Ujian...' : isCreatingNew ? 'Simpan & Buat Link Ujian' : 'Simpan Perubahan Ujian'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: MONITORING UJIAN LIVE */}
      {activeTab === 'monitoring' && selectedExam && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Total Peserta Masuk</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{liveStats.total}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <p className="text-xs text-amber-800">Sedang Mengerjakan</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">{liveStats.active}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <p className="text-xs text-emerald-800">Sudah Selesai</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{liveStats.finished}</p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
              <p className="text-xs text-red-800">Terkunci Anti-Curang</p>
              <p className="mt-1 text-2xl font-bold text-red-700">{liveStats.locked}</p>
            </div>
          </div>

          {monitoringError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {monitoringError}
            </div>
          )}

          {selectedExam.jenis_cbt === 'quisis' && selectedExam.quisis_tampilkan_klasemen !== false && (
            <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2F0E5] pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-amber-600" />
                    <h3 className="text-sm font-bold text-[#0F2417]">
                      Klasemen &amp; Lintasan Balapan (CBT Quisis)
                    </h3>
                  </div>
                  <p className="text-xs text-[#4A6B56] mt-0.5">
                    Peringkat peserta diperbarui secara langsung berdasarkan total poin kecepatan, ketepatan, dan streak ({selectedExam.quisis_waktu_per_soal || 30} detik/soal).
                  </p>
                </div>
                <span className="text-xs font-mono-num font-semibold text-[#14532D]">
                  {liveLeaderboard.length} Pembalap Terdaftar
                </span>
              </div>

              {liveLeaderboard.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#CBE3D0] bg-[#F8FCF9] p-6 text-center text-xs text-[#4A6B56]">
                  Menunggu siswa masuk untuk memulai balapan Quisis...
                </div>
              ) : (
                <>
                  {/* Top 3 Podium */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {liveLeaderboard.slice(0, 3).map((entry, idx) => {
                      const rank = idx + 1;
                      const podiumStyle =
                        rank === 1
                          ? 'border-amber-300 bg-amber-50/70'
                          : rank === 2
                          ? 'border-slate-300 bg-slate-50'
                          : 'border-orange-200 bg-orange-50/50';
                      return (
                        <div
                          key={entry.id}
                          className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${podiumStyle}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono-num text-sm font-bold ${
                                rank === 1
                                  ? 'bg-amber-500 text-white'
                                  : rank === 2
                                  ? 'bg-slate-600 text-white'
                                  : 'bg-orange-600 text-white'
                              }`}
                            >
                              #{rank}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#0F2417] truncate">{entry.nama_siswa}</p>
                              <p className="text-[11px] text-[#4A6B56] truncate">
                                {entry.kelas} · Nilai {entry.nilai_skor}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-extrabold font-mono-num text-[#14532D]">
                              {(entry.poin_balapan || 0).toLocaleString('id-ID')}
                            </p>
                            <p className="text-[10px] text-[#4A6B56] inline-flex items-center gap-0.5 justify-end">
                              <Flame className="h-3 w-3 text-amber-600" />
                              Streak {entry.streak_terbaik || 0}x
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Race Track Bars */}
                  <div className="space-y-2 pt-1">
                    {liveLeaderboard.slice(0, 15).map((entry, idx) => {
                      const progressPct =
                        entry.total_questions > 0
                          ? Math.min(100, Math.round((entry.answered_count / entry.total_questions) * 100))
                          : 0;
                      return (
                        <div
                          key={entry.id}
                          className="rounded-lg border border-[#E2F0E5] bg-[#F8FCF9] px-3.5 py-2.5 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono-num font-bold text-[#14532D] w-6">#{idx + 1}</span>
                              <Medal className="h-3.5 w-3.5 text-[#15803D] shrink-0" />
                              <span className="font-semibold text-[#0F2417] truncate">{entry.nama_siswa}</span>
                              <span className="text-[11px] text-[#4A6B56]">({entry.kelas})</span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] font-mono-num shrink-0">
                              <span className="text-[#4A6B56]">
                                {entry.answered_count}/{entry.total_questions} soal
                              </span>
                              <span className="text-amber-700 font-semibold">
                                Streak {entry.streak_terbaik || 0}x
                              </span>
                              {entry.durasi_detik ? (
                                <span className="text-[#4A6B56]">{entry.durasi_detik}d</span>
                              ) : null}
                              <span className="font-bold text-[#14532D]">
                                {(entry.poin_balapan || 0).toLocaleString('id-ID')} poin
                              </span>
                            </div>
                          </div>
                          <div className="h-2 w-full rounded-full bg-[#E2F0E5] overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                entry.status === 'selesai'
                                  ? 'bg-[#15803D]'
                                  : entry.status === 'terkunci'
                                  ? 'bg-red-500'
                                  : 'bg-amber-500'
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Monitoring Peserta Real-Time</h3>
                <p className="text-xs text-slate-500">
                  Pantau progres pengerjaan, pelanggaran anti-curang, serta buka kunci atau selesaikan sesi siswa secara langsung.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {attempts.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={handleExportPdf}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0F294A] hover:bg-slate-100"
                    >
                      <FileText className="h-3.5 w-3.5 text-red-600" />
                      Ekspor PDF
                    </button>
                    <button
                      type="button"
                      disabled={exportingExcel}
                      onClick={handleExportExcel}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-slate-100"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                      Ekspor Excel
                    </button>
                  </>
                )}
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 ml-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  Live Sync Aktif
                </span>
              </div>
            </div>

            {attempts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Belum ada siswa yang masuk ke ujian ini. Bagikan link ujian &amp; token kepada siswa untuk mulai memantau.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Nama Siswa &amp; Kelas</th>
                      <th className="px-4 py-3 font-semibold">Progres Soal</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Anti-Curang</th>
                      {selectedExam.jenis_cbt === 'quisis' && (
                        <th className="px-4 py-3 font-semibold">Poin Balapan</th>
                      )}
                      <th className="px-4 py-3 font-semibold">Nilai</th>
                      <th className="px-4 py-3 font-semibold text-right">Aksi Guru</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attempts.map((a) => {
                      const pct = a.total_questions > 0 ? Math.round((a.answered_count / a.total_questions) * 100) : 0;
                      const expanded = expandedViolationId === a.id;
                      return (
                        <React.Fragment key={a.id}>
                          <tr className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">{a.nama_siswa}</p>
                              <p className="text-[11px] text-slate-500">
                                {a.kelas} · Mulai {new Date(a.mulai_at).toLocaleTimeString('id-ID')}
                              </p>
                            </td>
                            <td className="px-4 py-3 min-w-[150px]">
                              <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                                <span>
                                  {a.answered_count} / {a.total_questions} terjawab
                                </span>
                                <span className="font-semibold">{pct}%</span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                <div className="h-full bg-[#0F294A]" style={{ width: `${pct}%` }} />
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {a.status === 'selesai' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Selesai
                                </span>
                              )}
                              {a.status === 'sedang_mengerjakan' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                  <Activity className="h-3 w-3" />
                                  Mengerjakan
                                </span>
                              )}
                              {a.status === 'terkunci' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                  <Lock className="h-3 w-3" />
                                  Terkunci
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {a.pelanggaran_count > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setExpandedViolationId(expanded ? null : a.id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                >
                                  <AlertTriangle className="h-3 w-3" />
                                  {a.pelanggaran_count}x Pelanggaran
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  Aman (0)
                                </span>
                              )}
                            </td>
                            {selectedExam.jenis_cbt === 'quisis' && (
                              <td className="px-4 py-3 font-mono-num">
                                <span className="font-bold text-[#14532D]">
                                  {(a.poin_balapan || 0).toLocaleString('id-ID')}
                                </span>
                                <span className="block text-[10px] text-slate-500">
                                  Streak {a.streak_terbaik || 0}x
                                </span>
                              </td>
                            )}
                            <td className="px-4 py-3 font-bold text-slate-900">
                              {a.status === 'selesai' ? a.nilai_skor : '-'}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {a.status === 'terkunci' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnlockAttempt(a)}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                  >
                                    <Unlock className="h-3 w-3" />
                                    Buka Kunci
                                  </button>
                                )}
                                {a.status !== 'selesai' && (
                                  <button
                                    type="button"
                                    onClick={() => handleForceFinishAttempt(a)}
                                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Selesaikan
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAttempt(a.id)}
                                  title="Hapus Sesi"
                                  className="rounded-md border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {expanded && a.pelanggaran_logs.length > 0 && (
                            <tr className="bg-red-50/40">
                              <td colSpan={selectedExam.jenis_cbt === 'quisis' ? 7 : 6} className="px-4 py-2.5">
                                <p className="text-[11px] font-semibold text-red-800 mb-1">
                                  Riwayat Deteksi Anti-Curang ({a.nama_siswa}):
                                </p>
                                <ul className="space-y-0.5 text-[11px] text-red-700 list-disc pl-4">
                                  {a.pelanggaran_logs.map((log, i) => (
                                    <li key={i}>
                                      <span className="font-mono font-semibold">[{log.waktu}]</span> {log.alasan}
                                    </li>
                                  ))}
                                </ul>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: REKAP NILAI UJIAN */}
      {activeTab === 'rekap' && selectedExam && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F2417]">{rekapTitle}</h3>
                <p className="text-xs text-[#4A6B56] mt-0.5">
                  Rata-rata: <strong className="text-[#14532D]">{rekapStats.avg}</strong> · Tertinggi:{' '}
                  <strong>{rekapStats.max}</strong> · Terendah: <strong>{rekapStats.min}</strong> · Tuntas KKM {rekapKkm}:{' '}
                  <strong className="text-[#15803D]">{rekapStats.tuntasCount}</strong>/{rekapStats.finished} selesai.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-[#5D8269] absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={rekapSearch}
                    onChange={(e) => setRekapSearch(e.target.value)}
                    placeholder="Cari nama/kelas..."
                    className="w-40 rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] pl-7 pr-2.5 py-1.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                  />
                </div>
                {rekapKelasOptions.length > 0 && (
                  <select
                    aria-label="Filter kelas rekap nilai"
                    value={rekapKelasFilter}
                    onChange={(e) => setRekapKelasFilter(e.target.value)}
                    className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F2417]"
                  >
                    <option value="ALL">Semua Kelas ({attempts.length})</option>
                    {rekapKelasOptions.map((k) => (
                      <option key={k} value={k}>
                        Kelas {k}
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2 py-1">
                  <span className="text-[11px] font-semibold text-[#1E462B]">KKM</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    aria-label="KKM Ujian"
                    value={rekapKkm}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setRekapKkm(Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : 75);
                    }}
                    className="w-11 rounded border border-[#CBE3D0] bg-white px-1 py-0.5 text-center text-xs font-mono-num font-bold text-[#14532D]"
                  />
                </div>
                <button
                  type="button"
                  disabled={rekapRows.length === 0 || exportingPdf}
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {exportingPdf ? 'Membuat PDF...' : 'Unduh PDF'}
                </button>
                <button
                  type="button"
                  disabled={rekapRows.length === 0 || exportingExcel}
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#DCFCE7] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
                  {exportingExcel ? 'Membuat Excel...' : 'Unduh Excel (.xlsx)'}
                </button>
                <button
                  type="button"
                  disabled={rekapRows.length === 0}
                  onClick={() => exportRowsToCsv(rekapFilename, REKAP_FIELDS, rekapRows)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E462B] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-[#15803D]" />
                  Unduh CSV
                </button>
                <button
                  type="button"
                  disabled={rekapRows.length === 0}
                  onClick={() => downloadWordFile(rekapFilename, rekapTitle, rekapHtmlBody, docMeta)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E462B] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileText className="h-3.5 w-3.5 text-[#15803D]" />
                  Unduh Word
                </button>
                <button
                  type="button"
                  disabled={rekapRows.length === 0}
                  onClick={() => setPrintOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E462B] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Printer className="h-3.5 w-3.5 text-[#14532D]" />
                  Pratinjau &amp; Cetak
                </button>
                <button
                  type="button"
                  disabled={rekapStats.finished === 0 || syncingNilai}
                  onClick={handleSyncToNilai}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Save className="h-3.5 w-3.5" />
                  {syncingNilai ? 'Menyimpan...' : 'Simpan ke Pengolahan Nilai'}
                </button>
              </div>
            </div>

            {rekapRows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#CBE3D0] bg-[#F7FCF8] p-8 text-center text-xs text-[#4A6B56]">
                Belum ada rekap nilai siswa untuk ujian ini.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#CBE3D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#14532D] text-white">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold text-center">No</th>
                      <th className="px-3.5 py-2.5 font-semibold">Nama Siswa</th>
                      <th className="px-3 py-2.5 font-semibold">Kelas</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Benar / PG</th>
                      {selectedExam.jenis_cbt === 'quisis' && (
                        <th className="px-3 py-2.5 font-semibold text-center">Poin Balapan</th>
                      )}
                      <th className="px-3 py-2.5 font-semibold text-center">Nilai</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Predikat</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Ketuntasan</th>
                      <th className="px-3 py-2.5 font-semibold text-center">Pelanggaran</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                      <th className="px-3 py-2.5 font-semibold">Waktu Selesai</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2F0E5] bg-white">
                    {rekapRows.map((row, idx) => {
                      const isEditing = editingAttemptId === row.attempt.id;
                      const isTuntas = row.ketuntasan === 'Tuntas';
                      return (
                        <tr key={row.attempt.id} className="hover:bg-[#F7FCF8]">
                          <td className="px-3 py-2.5 text-center font-mono-num text-[#5D8269]">{idx + 1}</td>
                          <td className="px-3.5 py-2.5 font-semibold text-[#0F2417]">{row.nama_siswa}</td>
                          <td className="px-3 py-2.5 text-[#1E462B]">{row.kelas}</td>
                          <td className="px-3 py-2.5 text-center font-mono-num text-[#1E462B]">{row.benar_total}</td>
                          {selectedExam.jenis_cbt === 'quisis' && (
                            <td className="px-3 py-2.5 text-center font-mono-num font-semibold text-[#14532D]">
                              {(row.attempt.poin_balapan || 0).toLocaleString('id-ID')}
                            </td>
                          )}
                          <td className="px-3 py-2.5 text-center">
                            {isEditing ? (
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={editScoreValue}
                                onChange={(e) => setEditScoreValue(e.target.value)}
                                className="w-16 rounded border border-[#15803D] bg-white px-2 py-1 text-center text-xs font-mono-num font-bold text-[#14532D] focus:outline-none"
                              />
                            ) : (
                              <span className="font-mono-num font-bold text-[#14532D]">{row.nilai_skor}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center text-[#1E462B] whitespace-nowrap">{row.predikat}</td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {row.attempt.status !== 'selesai' ? (
                              <span className="text-[#5D8269]">-</span>
                            ) : isTuntas ? (
                              <span className="inline-flex items-center rounded border border-[#CBE3D0] bg-[#EAF5EC] px-2 py-0.5 text-[11px] font-semibold text-[#14532D]">
                                Tuntas
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                Remedial
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono-num text-[#4A6B56]">{row.pelanggaran_count}</td>
                          <td className="px-3 py-2.5 text-[#1E462B] whitespace-nowrap">{row.status_label}</td>
                          <td className="px-3 py-2.5 text-[#4A6B56] whitespace-nowrap">{row.selesai_label}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={savingEditScore}
                                  onClick={() => handleSaveEditedAttemptScore(row.attempt)}
                                  className="inline-flex items-center gap-1 rounded bg-[#15803D] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                  Simpan
                                </button>
                                <button
                                  type="button"
                                  disabled={savingEditScore}
                                  onClick={() => setEditingAttemptId(null)}
                                  className="rounded border border-[#CBE3D0] bg-white p-1 text-[#4A6B56] hover:bg-[#EAF5EC]"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAttemptId(row.attempt.id);
                                  setEditScoreValue(String(row.attempt.nilai_skor ?? 0));
                                }}
                                className="inline-flex items-center gap-1 rounded border border-[#CBE3D0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#14532D] hover:bg-[#EAF5EC]"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit Nilai
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <PrintPreviewModal
        open={printOpen}
        title={rekapTitle}
        filename={rekapFilename}
        bodyHtml={rekapHtmlBody}
        meta={docMeta}
        user={user}
        onClose={() => setPrintOpen(false)}
        onMetaSaved={onDocMetaChanged}
      />
    </div>
  );
};
