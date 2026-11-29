import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  Archive,
  Award,
  BarChart3,
  BookOpenCheck,
  Bot,
  Briefcase,
  Calculator,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Camera,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Code2,
  FileQuestion,
  FolderKanban,
  GitBranch,
  HeartHandshake,
  IdCard,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  LogOut,
  Menu,
  MessageSquareText,
  MonitorCheck,
  MoonStar,
  NotebookPen,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  Target,
  Ticket,
  UserCheck,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { AdminUsersSettingsView } from './components/AdminUsersSettingsView';
import { AiAsistenView } from './components/AiAsistenView';
import { AnalisisButirSoalView } from './components/AnalisisButirSoalView';
import { AuthScreen } from './components/AuthScreen';
import { CbtGuruView } from './components/CbtGuruView';
import { CbtStudentView } from './components/CbtStudentView';
import { DashboardView } from './components/DashboardView';
import { GasPackageView } from './components/GasPackageView';
import { GeneratorSertifikatView } from './components/GeneratorSertifikatView';
import { KartuUjianView } from './components/KartuUjianView';
import { ModuleCrudView } from './components/ModuleCrudView';
import { PembuatSoalAiView } from './components/PembuatSoalAiView';
import { PresensiStudentView } from './components/PresensiStudentView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RekapNilaiUjianView } from './components/RekapNilaiUjianView';
import { RuangDiskusiPaiView } from './components/RuangDiskusiPaiView';
import { WaliKelasView } from './components/WaliKelasView';
import { auth } from './lib/firebase';
import {
  ensureUserProfileAndSeed,
  extractDisplayError,
  getSchoolSettings,
  listSheetRows,
} from './lib/firestoreRepo';
import {
  clearAllFastCache,
  isSupabaseConfigured,
  isSupabaseSession,
  readFastCache,
  setActiveSupabaseSession,
  supabase,
  writeFastCache,
} from './lib/supabase';
import {
  ensureSupabaseProfileAndSeed,
  getCachedSupabaseProfile,
} from './lib/supabaseRepo';
import { AuthUser, SheetName } from './types/administrasi';
import { apiFetch, setMemoryToken, setUnauthorizedHandler } from './utils/api';
import { extractDocMeta, OfficialDocMeta } from './utils/exportUtils';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  sheet?: SheetName;
}

interface NavGroup {
  group: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: 'Utama',
    items: [{ id: 'DASHBOARD', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    group: 'Administrasi Pembelajaran',
    items: [
      { id: 'IDENTITAS_GURU', label: 'Identitas Guru', icon: IdCard, sheet: 'IDENTITAS_GURU' },
      { id: 'KALENDER', label: 'Kalender Pendidikan', icon: CalendarDays, sheet: 'KALENDER' },
      { id: 'JADWAL_PIKET', label: 'Jadwal Piket Guru', icon: CalendarClock, sheet: 'JADWAL_PIKET' },
      { id: 'PROTA', label: 'Program Tahunan', icon: CalendarRange, sheet: 'PROTA' },
      { id: 'PROMES', label: 'Program Semester', icon: CalendarCheck2, sheet: 'PROMES' },
      { id: 'CP', label: 'Capaian Pembelajaran', icon: Target, sheet: 'CP' },
      { id: 'TP_ATP', label: 'TP dan ATP', icon: GitBranch, sheet: 'TP_ATP' },
      { id: 'KKTP', label: 'KKTP', icon: SlidersHorizontal, sheet: 'KKTP' },
      { id: 'MODUL_AJAR', label: 'Modul Ajar', icon: BookOpenCheck, sheet: 'MODUL_AJAR' },
    ],
  },
  {
    group: 'Jurnal & Data Siswa',
    items: [
      { id: 'JURNAL', label: 'Jurnal Mengajar', icon: NotebookPen, sheet: 'JURNAL' },
      { id: 'DATA_SISWA', label: 'Data Siswa', icon: Users, sheet: 'DATA_SISWA' },
      { id: 'PRESENSI', label: 'Presensi', icon: UserCheck, sheet: 'PRESENSI' },
    ],
  },
  {
    group: 'Tugas Tambahan',
    items: [{ id: 'WALI_KELAS', label: 'Administrasi Wali Kelas', icon: FolderKanban }],
  },
  {
    group: 'Asesmen & Penilaian',
    items: [
      { id: 'KISI_KISI', label: 'Kisi-Kisi Soal', icon: Table2, sheet: 'KISI_KISI' },
      { id: 'KARTU_SOAL', label: 'Kartu Soal', icon: FileQuestion, sheet: 'KARTU_SOAL' },
      { id: 'PEMBUAT_SOAL_AI', label: 'Pembuat Soal AI', icon: Wand2 },
      { id: 'BANK_SOAL', label: 'Bank Soal', icon: Archive, sheet: 'BANK_SOAL' },
      { id: 'CBT_GURU', label: 'Ujian Online (CBT)', icon: MonitorCheck },
      { id: 'KARTU_UJIAN', label: 'Generate Kartu Ujian', icon: Ticket },
      { id: 'REKAP_NILAI_UJIAN', label: 'Rekap Nilai Ujian', icon: ClipboardList },
      { id: 'ANALISIS_BUTIR_SOAL', label: 'Analisis Butir Soal', icon: ListChecks },
      { id: 'NILAI', label: 'Pengolahan Nilai', icon: Calculator, sheet: 'NILAI' },
      { id: 'PENILAIAN_SIKAP', label: 'Penilaian Sikap', icon: HeartHandshake, sheet: 'PENILAIAN_SIKAP' },
      { id: 'ANALISIS', label: 'Analisis Asesmen', icon: BarChart3, sheet: 'ANALISIS' },
      { id: 'REMEDIAL', label: 'Program Remedial', icon: LifeBuoy, sheet: 'REMEDIAL' },
      { id: 'PENGAYAAN', label: 'Program Pengayaan', icon: Award, sheet: 'PENGAYAAN' },
    ],
  },
  {
    group: 'Program Khusus PAI',
    items: [
      { id: 'PROGRAM_KEAGAMAAN', label: 'Program Keagamaan', icon: MoonStar, sheet: 'PROGRAM_KEAGAMAAN' },
      { id: 'RUANG_DISKUSI_PAI', label: 'Ruang Diskusi PAI', icon: MessageSquareText },
      { id: 'GENERATOR_SERTIFIKAT', label: 'Generator Sertifikat', icon: Award },
    ],
  },
  {
    group: 'Profesi & Supervisi',
    items: [
      { id: 'PENGEMBANGAN_PROFESI', label: 'Pengembangan Profesi', icon: Briefcase, sheet: 'PENGEMBANGAN_PROFESI' },
      { id: 'SUPERVISI', label: 'Supervisi Akademik', icon: ClipboardCheck, sheet: 'SUPERVISI' },
      { id: 'DOKUMENTASI', label: 'Dokumentasi & Arsip', icon: Camera, sheet: 'DOKUMENTASI' },
    ],
  },
  {
    group: 'Asisten AI & Sistem',
    items: [
      { id: 'AI_ASISTEN', label: 'AI Asisten Guru PAI', icon: Bot },
      { id: 'PENGATURAN_AKUN', label: 'Akun, Sekolah & Keamanan', icon: ShieldCheck },
      { id: 'GAS_PACKAGE', label: 'Paket GAS & Panduan', icon: Code2 },
    ],
  },
];

export default function App() {
  const [cbtExamId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('cbt')?.trim() || '';
  });
  const [presensiSessionId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('presensi')?.trim() || '';
  });

  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const userRef = React.useRef<AuthUser | null>(null);
  userRef.current = user;
  const [pendingVerificationUser, setPendingVerificationUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');

  const [activeMenu, setActiveMenu] = useState<string>('DASHBOARD');
  const [aiInitialTask, setAiInitialTask] = useState<string | undefined>(undefined);
  const [cbtInitialExamId, setCbtInitialExamId] = useState<string | undefined>(undefined);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [docMeta, setDocMeta] = useState<OfficialDocMeta>(extractDocMeta());

  async function refreshDocMeta(targetUser: AuthUser | null = user) {
    if (!targetUser) return;
    if (targetUser.authSource === 'supabase') {
      const cachedMeta = readFastCache<OfficialDocMeta>(`sb_docmeta_${targetUser.id}`);
      if (cachedMeta) {
        setDocMeta(cachedMeta);
      }
    }
    try {
      const [idRows, pengaturan] = await Promise.all([
        listSheetRows('IDENTITAS_GURU', targetUser, { scope: 'mine' }),
        getSchoolSettings(),
      ]);
      const identitas = idRows[0] || null;
      const nextMeta = extractDocMeta(identitas, pengaturan);
      setDocMeta(nextMeta);
      if (targetUser.authSource === 'supabase') {
        writeFastCache(`sb_docmeta_${targetUser.id}`, nextMeta);
      }
    } catch {
      // Fallback defaults retained
    }
  }

  async function completeFirebaseLogin(fbUser: User) {
    try {
      const profile = await ensureUserProfileAndSeed(fbUser);
      if (!profile.aktif) {
        setAuthError('Akun Anda sedang dinonaktifkan oleh Administrator sekolah.');
        await signOut(auth);
        setUser(null);
        setPendingVerificationUser(null);
        return;
      }
      setAuthError('');
      setPendingVerificationUser(null);
      setUser(profile);
      await refreshDocMeta(profile);
    } catch (err) {
      setAuthError(extractDisplayError(err, 'Gagal menyiapkan profil pengguna dari Firestore.'));
      setUser(null);
    }
  }

  async function handleLocalLoginSuccess(localUser: AuthUser, token: string) {
    setMemoryToken(token);
    setActiveSupabaseSession(null);
    void supabase?.auth.signOut().catch(() => {});
    void signOut(auth).catch(() => {});
    const normalized: AuthUser = { ...localUser, authSource: 'local' };
    setAuthError('');
    setPendingVerificationUser(null);
    setUser(normalized);
    await refreshDocMeta(normalized);
  }

  async function handleSupabaseLoginSuccess(sbUser: AuthUser) {
    setAuthError('');
    setPendingVerificationUser(null);
    const cachedMeta = readFastCache<OfficialDocMeta>(`sb_docmeta_${sbUser.id}`);
    if (cachedMeta) {
      setDocMeta(cachedMeta);
    }
    setUser(sbUser);
    setAuthChecked(true);
    void refreshDocMeta(sbUser);
  }

  useEffect(() => {
    if (cbtExamId || presensiSessionId) {
      setAuthChecked(true);
      return;
    }

    let cancelled = false;

    setUnauthorizedHandler(() => {
      setMemoryToken(null);
      setActiveSupabaseSession(null);
      clearAllFastCache();
      supabase?.auth.signOut().catch(() => {});
      signOut(auth).catch(() => {});
      setUser(null);
      setPendingVerificationUser(null);
    });

    const sbBootPromise: Promise<boolean> = supabase
      ? (async () => {
          try {
            const { data } = await supabase.auth.getSession();
            const session = data?.session ?? null;
            setActiveSupabaseSession(session);
            if (!session?.user || cancelled) return false;

            const cachedProfile = getCachedSupabaseProfile(session.user.id);
            const cachedMeta = readFastCache<OfficialDocMeta>(`sb_docmeta_${session.user.id}`);

            if (cachedProfile && cachedProfile.aktif !== false) {
              if (!cancelled) {
                setAuthError('');
                setPendingVerificationUser(null);
                if (cachedMeta) setDocMeta(cachedMeta);
                setUser(cachedProfile);
                setAuthChecked(true);
              }
              void ensureSupabaseProfileAndSeed(session.user)
                .then(async (freshProfile) => {
                  if (cancelled) return;
                  if (!freshProfile.aktif) {
                    setAuthError('Akun Anda sedang dinonaktifkan oleh Administrator sekolah.');
                    await supabase?.auth.signOut().catch(() => {});
                    setActiveSupabaseSession(null);
                    clearAllFastCache();
                    setUser(null);
                    return;
                  }
                  setUser(freshProfile);
                  await refreshDocMeta(freshProfile);
                })
                .catch(() => {});
              return true;
            }

            const freshProfile = await ensureSupabaseProfileAndSeed(session.user);
            if (cancelled) return true;
            if (!freshProfile.aktif) {
              setAuthError('Akun Anda sedang dinonaktifkan oleh Administrator sekolah.');
              await supabase?.auth.signOut().catch(() => {});
              setActiveSupabaseSession(null);
              clearAllFastCache();
              setUser(null);
              setAuthChecked(true);
              return true;
            }
            setAuthError('');
            setPendingVerificationUser(null);
            setUser(freshProfile);
            setAuthChecked(true);
            void refreshDocMeta(freshProfile);
            return true;
          } catch (err) {
            if (!cancelled) {
              setAuthError(extractDisplayError(err, 'Gagal menyiapkan sesi Supabase.'));
              setAuthChecked(true);
            }
            return false;
          }
        })()
      : Promise.resolve(false);

    const sbSub = supabase
      ? supabase.auth.onAuthStateChange((event, session) => {
          setActiveSupabaseSession(session);
          if (cancelled) return;
          if (event === 'SIGNED_OUT') {
            clearAllFastCache();
            setUser((prev) => (prev?.authSource === 'supabase' ? null : prev));
          } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
            const sbAuthUser = session.user;
            if (!userRef.current && !auth.currentUser) {
              void ensureSupabaseProfileAndSeed(sbAuthUser)
                .then((profile) => {
                  if (!cancelled && profile.aktif) {
                    setUser(profile);
                    setAuthChecked(true);
                    void refreshDocMeta(profile);
                  }
                })
                .catch(() => {});
            }
          }
        })
      : null;

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (cancelled) return;
      const hasSb = await sbBootPromise;
      if (cancelled || hasSb || isSupabaseSession()) return;

      if (isSupabaseConfigured()) {
        if (fbUser) {
          void signOut(auth).catch(() => {});
        }
        try {
          const res = await apiFetch<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/me');
          if (!cancelled && res?.authenticated && res.user) {
            const localUser: AuthUser = { ...res.user, authSource: 'local' };
            setUser(localUser);
            setPendingVerificationUser(null);
            await refreshDocMeta(localUser);
            setAuthChecked(true);
            return;
          }
        } catch {
          // No active local session
        }
        if (!cancelled) {
          setUser(null);
          setPendingVerificationUser(null);
          setAuthChecked(true);
        }
        return;
      }

      if (!fbUser) {
        try {
          const res = await apiFetch<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/me');
          if (!cancelled && res?.authenticated && res.user) {
            const localUser: AuthUser = { ...res.user, authSource: 'local' };
            setUser(localUser);
            setPendingVerificationUser(null);
            await refreshDocMeta(localUser);
            setAuthChecked(true);
            return;
          }
        } catch {
          // No active local session
        }
        if (!cancelled) {
          setUser(null);
          setPendingVerificationUser(null);
          setAuthChecked(true);
        }
        return;
      }

      if (!fbUser.emailVerified) {
        setUser(null);
        setPendingVerificationUser(fbUser);
        setAuthError('');
        setAuthChecked(true);
        return;
      }

      try {
        await completeFirebaseLogin(fbUser);
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    });

    return () => {
      cancelled = true;
      unsub();
      sbSub?.data?.subscription?.unsubscribe();
      setUnauthorizedHandler(null);
    };
  }, [cbtExamId, presensiSessionId]);

  if (cbtExamId) {
    return <CbtStudentView examId={cbtExamId} />;
  }

  if (presensiSessionId) {
    return <PresensiStudentView sessionId={presensiSessionId} />;
  }

  async function handleLogout() {
    setMemoryToken(null);
    setActiveSupabaseSession(null);
    clearAllFastCache();
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore local logout errors
    }
    try {
      await supabase?.auth.signOut();
    } catch {
      // Ignore Supabase sign-out errors
    }
    try {
      await signOut(auth);
    } catch {
      // Ignore sign-out errors
    }
    setUser(null);
    setPendingVerificationUser(null);
    setActiveMenu('DASHBOARD');
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EAF5EC] text-sm text-[#1E462B]">
        Memuat Sistem Administrasi Guru PAI SMK Negeri Karangpucung...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        externalError={authError}
        pendingVerificationUser={pendingVerificationUser}
        onVerificationConfirmed={completeFirebaseLogin}
        onLocalLoginSuccess={handleLocalLoginSuccess}
        onSupabaseLoginSuccess={handleSupabaseLoginSuccess}
      />
    );
  }

  const allItems = NAV_GROUPS.flatMap((g) => g.items);
  const currentNav = allItems.find((i) => i.id === activeMenu) || allItems[0];

  function selectMenu(id: string) {
    if (id !== 'CBT_GURU') {
      setCbtInitialExamId(undefined);
    }
    setActiveMenu(id);
    setSidebarOpen(false);
  }

  function openCbtExam(examId?: string) {
    setCbtInitialExamId(examId);
    setActiveMenu('CBT_GURU');
    setSidebarOpen(false);
  }

  return (
    <div className="min-h-screen flex bg-[#EAF5EC] text-[#0F2417]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-[#052E16]/50 lg:hidden no-print"
        />
      )}

      {/* Left Leaf-Green Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-[268px] bg-[#14532D] text-white flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 shrink-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/15 px-4 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/school/logo_smk.jpg"
              alt="Logo SMK Negeri Karangpucung"
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-lg bg-white object-contain p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-white">PAI SMK Negeri Karangpucung</p>
              <p className="truncate text-[11px] text-green-200">TP {docMeta.tahunPelajaran} · Kurikulum Merdeka</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-green-200 hover:bg-white/10 lg:hidden"
            aria-label="Tutup menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.group}>
              <p className="px-3 mb-1.5 text-[11px] font-semibold text-green-200/80">{group.group}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeMenu === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectMenu(item.id)}
                      className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors text-left ${
                        active
                          ? 'bg-[#22C55E]/25 text-white font-semibold'
                          : 'text-green-50/90 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-green-300' : 'text-green-200/80'}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {active && <ChevronRight className="h-3.5 w-3.5 text-green-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/15 p-3.5 text-xs">
          <div className="truncate font-semibold text-white">{user.nama_lengkap}</div>
          <div className="mt-0.5 flex items-center justify-between text-[11px] text-green-200">
            <span>{user.role === 'admin' ? 'Administrator' : 'Guru PAI'}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 text-green-200 hover:text-white font-medium"
            >
              <LogOut className="h-3 w-3" />
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-[#CBE3D0] bg-white/95 backdrop-blur-sm px-4 md:px-6 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-[#CBE3D0] p-2 text-[#14532D] hover:bg-[#EAF5EC] lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm md:text-base font-bold text-[#14532D]">
                Sistem Administrasi Guru PAI SMK Negeri Karangpucung
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#4A6B56]">
                <span className="font-medium text-[#166534]">{currentNav.label}</span>
                <span aria-hidden="true">·</span>
                <span>TP {docMeta.tahunPelajaran}</span>
                <span aria-hidden="true">·</span>
                <span>Semester {docMeta.semester}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:block text-right">
              <p className="text-xs font-semibold text-[#0F2417]">{user.nama_lengkap}</p>
              <p className="text-[11px] text-[#4A6B56]">
                {user.role === 'admin' ? 'Administrator Sistem' : 'Guru PAI & Budi Pekerti'}
              </p>
            </div>
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </header>

        {/* Active Workspace */}
        <main className="flex-1 p-4 md:p-6 max-w-[1440px] w-full mx-auto">
          {user.mustChangePassword && (
            <div className="no-print mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <div>
                <span className="font-bold">Peringatan Keamanan Kata Sandi Sementara: </span>
                Akun Administrator ini masih menggunakan kata sandi bawaan sementara. Segera ganti kata sandi Anda demi keamanan data sekolah.
              </div>
              <button
                type="button"
                onClick={() => selectMenu('PENGATURAN_AKUN')}
                className="shrink-0 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap self-start sm:self-auto"
              >
                Kelola &amp; Ganti Sandi
              </button>
            </div>
          )}
          {activeMenu === 'DASHBOARD' && (
            <DashboardView
              user={user}
              onNavigate={selectMenu}
              onOpenCbtExam={openCbtExam}
            />
          )}

          {currentNav.sheet && (
            <ModuleCrudView
              sheet={currentNav.sheet}
              user={user}
              docMeta={docMeta}
              onDataChanged={() => refreshDocMeta(user)}
              onNavigate={selectMenu}
              onOpenAiAssistant={(taskType) => {
                setAiInitialTask(taskType);
                selectMenu('AI_ASISTEN');
              }}
            />
          )}

          {activeMenu === 'PEMBUAT_SOAL_AI' && (
            <PembuatSoalAiView user={user} docMeta={docMeta} onDocMetaChanged={() => refreshDocMeta(user)} />
          )}

          {activeMenu === 'CBT_GURU' && (
            <CbtGuruView
              user={user}
              docMeta={docMeta}
              initialExamId={cbtInitialExamId}
              onDocMetaChanged={() => refreshDocMeta(user)}
            />
          )}

          {activeMenu === 'KARTU_UJIAN' && (
            <KartuUjianView user={user} docMeta={docMeta} />
          )}

          {activeMenu === 'REKAP_NILAI_UJIAN' && (
            <RekapNilaiUjianView
              user={user}
              docMeta={docMeta}
              onDocMetaChanged={() => refreshDocMeta(user)}
            />
          )}

          {activeMenu === 'ANALISIS_BUTIR_SOAL' && (
            <AnalisisButirSoalView
              user={user}
              docMeta={docMeta}
              onDocMetaChanged={() => refreshDocMeta(user)}
            />
          )}

          {activeMenu === 'AI_ASISTEN' && (
            <AiAsistenView
              user={user}
              docMeta={docMeta}
              initialTask={aiInitialTask}
              onDocMetaChanged={() => refreshDocMeta(user)}
            />
          )}

          {activeMenu === 'PENGATURAN_AKUN' && (
            <AdminUsersSettingsView
              currentUser={user}
              onUserUpdated={(nextUser) => setUser(nextUser)}
              onSettingsUpdated={() => refreshDocMeta(user)}
            />
          )}

          {activeMenu === 'RUANG_DISKUSI_PAI' && <RuangDiskusiPaiView user={user} />}

          {activeMenu === 'WALI_KELAS' && (
            <WaliKelasView
              user={user}
              docMeta={docMeta}
              onDocMetaChanged={() => refreshDocMeta(user)}
            />
          )}

          {activeMenu === 'GENERATOR_SERTIFIKAT' && (
            <GeneratorSertifikatView user={user} docMeta={docMeta} />
          )}

          {activeMenu === 'GAS_PACKAGE' && <GasPackageView />}
        </main>
      </div>
    </div>
  );
}
