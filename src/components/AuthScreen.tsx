import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import {
  extractSupabaseError,
  isSupabaseConfigured,
  setActiveSupabaseSession,
  supabase,
} from '../lib/supabase';
import { ensureSupabaseProfileAndSeed } from '../lib/supabaseRepo';
import { AuthUser } from '../types/administrasi';
import { apiFetch, setMemoryToken } from '../utils/api';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  externalError?: string;
  pendingVerificationUser?: User | null;
  onVerificationConfirmed?: (verifiedUser: User) => Promise<void>;
  onLocalLoginSuccess?: (localUser: AuthUser, token: string) => Promise<void>;
  onSupabaseLoginSuccess?: (sbUser: AuthUser) => Promise<void>;
}

type AuthMode = 'login' | 'register' | 'reset';

function mapFirebaseAuthError(err: any): string {
  const code = String(err?.code || '');
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Jendela login Google ditutup sebelum proses selesai. Silakan klik tombol masuk kembali.';
    case 'auth/popup-blocked':
      return 'Popup login diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.';
    case 'auth/network-request-failed':
      return 'Koneksi internet bermasalah. Periksa jaringan Anda lalu coba masuk kembali.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi tidak sesuai. Periksa kembali kredensial Anda.';
    case 'auth/invalid-email':
      return 'Format email tidak valid. Masukkan alamat email yang benar (contoh: guru@sekolah.sch.id).';
    case 'auth/email-already-in-use':
      return 'Email tersebut sudah terdaftar. Silakan masuk menggunakan email dan kata sandi Anda atau login dengan Google.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter dengan kombinasi huruf dan angka.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login gagal. Silakan tunggu beberapa saat sebelum mencoba lagi.';
    case 'auth/user-disabled':
      return 'Akun ini telah dinonaktifkan. Hubungi Administrator sekolah untuk bantuan.';
    case 'auth/operation-not-allowed':
      return 'Metode login Email & Kata Sandi belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password).';
    default:
      return err?.message || 'Gagal melakukan autentikasi akun.';
  }
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  externalError = '',
  pendingVerificationUser = null,
  onVerificationConfirmed,
  onLocalLoginSuccess,
  onSupabaseLoginSuccess,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loadingPassword, setLoadingPassword] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingVerify, setLoadingVerify] = useState(false);
  const [error, setError] = useState(externalError);
  const [notice, setNotice] = useState('');

  function switchMode(next: AuthMode) {
    setMode(next);
    setError('');
    setNotice('');
  }

  async function handleGoogleLogin() {
    setError('');
    setNotice('');
    setLoadingGoogle(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoadingGoogle(false);
    }
  }

  async function handleCredentialSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    const cleanIdentifier = emailInput.trim();
    if (!cleanIdentifier) {
      setError(
        mode === 'login'
          ? 'Masukkan username atau alamat email akun Anda terlebih dahulu.'
          : 'Masukkan alamat email akun Anda terlebih dahulu.'
      );
      return;
    }

    if (mode !== 'login' && (!cleanIdentifier.includes('@') || !cleanIdentifier.includes('.'))) {
      setError('Gunakan alamat email lengkap yang valid (contoh: nama@gmail.com).');
      return;
    }

    if (mode === 'reset') {
      setLoadingPassword(true);
      try {
        if (isSupabaseConfigured() && supabase) {
          const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanIdentifier, {
            redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          });
          if (resetErr) throw new Error(extractSupabaseError(resetErr, 'Gagal mengirim email reset kata sandi.'));
        } else {
          await sendPasswordResetEmail(auth, cleanIdentifier);
        }
        setNotice(
          `Tautan pengaturan ulang kata sandi telah dikirim ke ${cleanIdentifier}. Periksa kotak masuk atau folder spam Anda.`
        );
      } catch (err: any) {
        setError(err?.code ? mapFirebaseAuthError(err) : err?.message || 'Gagal mengirim tautan reset kata sandi.');
      } finally {
        setLoadingPassword(false);
      }
      return;
    }

    if (!password) {
      setError('Kata sandi wajib diisi.');
      return;
    }

    if (mode === 'register') {
      const cleanName = namaLengkap.trim();
      if (cleanName.length < 3) {
        setError('Nama lengkap minimal 3 karakter.');
        return;
      }
      if (password.length < 8) {
        setError('Kata sandi minimal 8 karakter demi keamanan akun Anda.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }

      setLoadingPassword(true);
      try {
        if (isSupabaseConfigured() && supabase) {
          const { data, error: sbSignUpErr } = await supabase.auth.signUp({
            email: cleanIdentifier,
            password,
            options: {
              data: { nama_lengkap: cleanName },
            },
          });
          if (sbSignUpErr) {
            throw new Error(extractSupabaseError(sbSignUpErr, 'Gagal mendaftarkan akun di Supabase.'));
          }
          if (data.session) {
            setActiveSupabaseSession(data.session);
            const profile = await ensureSupabaseProfileAndSeed(data.session.user);
            if (onSupabaseLoginSuccess) {
              await onSupabaseLoginSuccess(profile);
            }
            return;
          }
          setNotice(
            `Akun Supabase berhasil dibuat. Tautan verifikasi telah dikirim ke ${cleanIdentifier}. Silakan cek email Anda lalu masuk.`
          );
          return;
        }

        const cred = await createUserWithEmailAndPassword(auth, cleanIdentifier, password);
        await updateProfile(cred.user, { displayName: cleanName });
        await sendEmailVerification(cred.user);
        setNotice(
          `Akun berhasil dibuat. Tautan verifikasi telah dikirim ke ${cleanIdentifier}. Silakan verifikasi email sebelum masuk.`
        );
      } catch (err: any) {
        setError(err?.code ? mapFirebaseAuthError(err) : err?.message || 'Gagal mendaftarkan akun baru.');
      } finally {
        setLoadingPassword(false);
      }
      return;
    }

    // Unified 1-Menu Login: Local Username, Supabase Email/Password, and Firebase Email/Password
    setLoadingPassword(true);
    try {
      if (!cleanIdentifier.includes('@')) {
        const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier: cleanIdentifier, password }),
        });
        setMemoryToken(res.token);
        if (onLocalLoginSuccess) {
          await onLocalLoginSuccess(res.user, res.token);
        }
        return;
      }

      if (isSupabaseConfigured() && supabase) {
        const { data: sbData, error: sbErr } = await supabase.auth.signInWithPassword({
          email: cleanIdentifier,
          password,
        });
        if (!sbErr && sbData.session) {
          setActiveSupabaseSession(sbData.session);
          const profile = await ensureSupabaseProfileAndSeed(sbData.session.user);
          if (!profile.aktif) {
            await supabase.auth.signOut().catch(() => {});
            setActiveSupabaseSession(null);
            throw new Error('Akun Anda sedang dinonaktifkan oleh Administrator sekolah.');
          }
          if (onSupabaseLoginSuccess) {
            await onSupabaseLoginSuccess(profile);
          }
          return;
        }
        if (sbErr && !sbErr.message.toLowerCase().includes('invalid login credentials')) {
          throw new Error(extractSupabaseError(sbErr, 'Gagal masuk ke akun Supabase.'));
        }
        throw new Error(
          'Email atau kata sandi belum cocok di Supabase. Jika email ini belum dibuat di Supabase Authentication, klik tab Daftar Akun terlebih dahulu.'
        );
      }

      try {
        await signInWithEmailAndPassword(auth, cleanIdentifier, password);
      } catch (fbErr: any) {
        const code = String(fbErr?.code || '');
        if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
          try {
            const localRes = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/login', {
              method: 'POST',
              body: JSON.stringify({ identifier: cleanIdentifier, password }),
            });
            setMemoryToken(localRes.token);
            if (onLocalLoginSuccess) {
              await onLocalLoginSuccess(localRes.user, localRes.token);
            }
            return;
          } catch {
            // Fall through to error display
          }
        }
        throw fbErr;
      }
    } catch (err: any) {
      setError(err?.code ? mapFirebaseAuthError(err) : err?.message || 'Gagal masuk ke akun.');
    } finally {
      setLoadingPassword(false);
    }
  }

  async function handleCheckVerification() {
    if (!pendingVerificationUser) return;
    setError('');
    setNotice('');
    setLoadingVerify(true);
    try {
      await pendingVerificationUser.reload();
      const refreshed = auth.currentUser;
      if (refreshed && refreshed.emailVerified) {
        if (onVerificationConfirmed) {
          await onVerificationConfirmed(refreshed);
        }
      } else {
        setError('Email Anda belum terverifikasi. Silakan klik tautan yang dikirim ke kotak masuk email Anda.');
      }
    } catch (err: any) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoadingVerify(false);
    }
  }

  async function handleResendVerification() {
    if (!pendingVerificationUser) return;
    setError('');
    setNotice('');
    setLoadingVerify(true);
    try {
      await sendEmailVerification(pendingVerificationUser);
      setNotice(`Email verifikasi baru telah dikirim ke ${pendingVerificationUser.email}.`);
    } catch (err: any) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoadingVerify(false);
    }
  }

  async function handleCancelVerification() {
    setError('');
    setNotice('');
    await signOut(auth).catch(() => {});
  }

  const isBusy = loadingPassword || loadingGoogle || loadingVerify;

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#DCFCE7] via-[#EAF5EC] to-[#D1FAE5] flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl overflow-hidden rounded-2xl border border-[#B7DEC0] bg-white shadow-[0_24px_60px_-18px_rgba(20,83,45,0.18)] grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left Leaf-Green Institutional Showcase */}
        <div className="lg:col-span-6 relative bg-gradient-to-br from-[#14532D] via-[#166534] to-[#15803D] text-white flex flex-col justify-between p-8 md:p-10 min-h-[300px] overflow-hidden">
          <img
            src="/src/assets/images/login_campus_banner_1795505321149.jpg"
            alt="Lingkungan SMK Negeri Karangpucung"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-luminosity"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-white/10 bg-[#22C55E]/15"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-28 -left-20 h-64 w-64 rounded-full border border-white/10 bg-[#4ADE80]/10"
          />

          {/* Top Brand */}
          <div className="relative z-10 flex items-center gap-3.5">
            <img
              src="/assets/school/logo_smk.jpg"
              alt="Logo SMK Negeri Karangpucung"
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-xl bg-white object-contain p-1 shadow-xs shrink-0"
            />
            <div>
              <p className="text-xs font-medium text-green-200">Portal Digital Guru Pendidikan Agama Islam</p>
              <h1 className="text-base font-bold tracking-tight text-white">SMK Negeri Karangpucung</h1>
            </div>
          </div>

          {/* Center Editorial Value Statement */}
          <div className="relative z-10 my-8 space-y-5">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold leading-tight text-balance">
                Sistem Administrasi Guru PAI &amp; Budi Pekerti
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-green-100/95">
                Platform kerja guru Kurikulum Merdeka Tahun Pelajaran 2026/2027 yang dirancang rapi untuk perangkat ajar, asesmen CBT, dan arsip sekolah.
              </p>
            </div>

            <ul className="space-y-2.5 text-xs text-green-50/95">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-[#86EFAC] shrink-0 mt-0.5" />
                <span>Kelola 22 modul administrasi pembelajaran, jurnal mengajar, dan generator soal AI</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-[#86EFAC] shrink-0 mt-0.5" />
                <span>Pantau jadwal CBT bulanan, pengawasan anti-curang, serta analisis butir soal otomatis</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-[#86EFAC] shrink-0 mt-0.5" />
                <span>Akses terpadu untuk Admin &amp; Guru via Username, Email/Password, atau Akun Google</span>
              </li>
            </ul>
          </div>

          {/* Bottom Metadata */}
          <div className="relative z-10 border-t border-white/15 pt-4 text-xs text-green-100 flex flex-wrap gap-x-3 gap-y-1">
            <span>Kurikulum Merdeka</span>
            <span aria-hidden="true">·</span>
            <span>TP 2026/2027</span>
            <span aria-hidden="true">·</span>
            <span>Kabupaten Cilacap</span>
          </div>
        </div>

        {/* Right Modern Leaf-Green Login / Register / Verification Menu */}
        <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-center bg-white">
          {pendingVerificationUser ? (
            <div className="space-y-5">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[#EAF5EC] text-[#15803D]">
                <MailCheck className="h-6 w-6" />
              </div>

              <div>
                <h3 className="text-xl font-bold text-[#0F2417]">Verifikasi Email Diperlukan</h3>
                <p className="mt-1.5 text-sm text-[#4A6B56]">
                  Kami telah mengirimkan tautan verifikasi ke{' '}
                  <strong className="text-[#14532D]">{pendingVerificationUser.email}</strong>. Buka kotak masuk Anda dan klik tautan tersebut sebelum masuk ke dasbor.
                </p>
              </div>

              {(error || externalError) && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {error || externalError}
                </div>
              )}

              {notice && (
                <div className="rounded-xl border border-[#86EFAC] bg-[#F3FAF4] px-3.5 py-2.5 text-xs font-medium text-[#14532D]">
                  {notice}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleCheckVerification}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${loadingVerify ? 'animate-spin' : ''}`} />
                  {loadingVerify ? 'Memeriksa Status Verifikasi...' : 'Saya Sudah Verifikasi — Masuk Sekarang'}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleResendVerification}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#CBE3D0] bg-white px-4 py-2.5 text-xs font-semibold text-[#14532D] transition-colors hover:bg-[#F3FAF4] disabled:opacity-60"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Kirim Ulang Email Verifikasi
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleCancelVerification}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-[#4A6B56] hover:text-[#14532D] transition-colors"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Kembali ke Halaman Login
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Header + Mode Switcher */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                      <ShieldCheck className="h-4 w-4" />
                      <span>Akses Ruang Kerja Guru</span>
                    </div>
                    <h3 className="mt-1 text-xl font-bold text-[#0F2417]">
                      {mode === 'login'
                        ? 'Masuk ke Akun Anda'
                        : mode === 'register'
                        ? 'Daftar Akun Baru'
                        : 'Reset Kata Sandi'}
                    </h3>
                  </div>
                  <PWAInstallButton variant="auth" />
                </div>

                {mode !== 'reset' && (
                  <div className="inline-flex items-center rounded-xl bg-[#EAF5EC] p-1 self-start sm:self-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        mode === 'login'
                          ? 'bg-white text-[#14532D] shadow-xs'
                          : 'text-[#3B5946] hover:text-[#0F2417]'
                      }`}
                    >
                      Masuk
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        mode === 'register'
                          ? 'bg-white text-[#14532D] shadow-xs'
                          : 'text-[#3B5946] hover:text-[#0F2417]'
                      }`}
                    >
                      Daftar Akun
                    </button>
                  </div>
                )}
              </div>

              {(error || externalError) && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {error || externalError}
                </div>
              )}

              {notice && (
                <div className="mb-4 rounded-xl border border-[#86EFAC] bg-[#F3FAF4] px-3.5 py-2.5 text-xs font-medium text-[#14532D]">
                  {notice}
                </div>
              )}

              {/* User/Email & Password Form */}
              <form onSubmit={handleCredentialSubmit} className="space-y-3.5" noValidate>
                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="auth-nama"
                      className="block text-xs font-semibold text-[#1E462B] mb-1.5"
                    >
                      Nama Lengkap &amp; Gelar
                    </label>
                    <div className="relative">
                      <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
                      <input
                        id="auth-nama"
                        type="text"
                        autoComplete="name"
                        value={namaLengkap}
                        onChange={(e) => setNamaLengkap(e.target.value)}
                        placeholder="Contoh: Ahmad Fauzi, S.Pd.I"
                        className="w-full rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] pl-10 pr-3.5 py-2.5 text-sm text-[#0F2417] placeholder:text-[#7D9C86] focus:border-[#15803D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#15803D]/20 transition-colors"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-[#1E462B] mb-1.5"
                  >
                    {mode === 'register'
                      ? 'Email Aktif'
                      : mode === 'reset'
                      ? 'Email Terdaftar'
                      : isSupabaseConfigured()
                      ? 'Email Akun Supabase'
                      : 'Username / Email Akun'}
                  </label>
                  <div className="relative">
                    {mode === 'login' ? (
                      <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
                    ) : (
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
                    )}
                    <input
                      id="auth-email"
                      type={mode === 'login' ? 'text' : 'email'}
                      autoComplete={mode === 'login' ? 'username' : 'email'}
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder={
                        mode === 'login'
                          ? isSupabaseConfigured()
                            ? 'nama@gmail.com'
                            : 'admin atau nama@sekolah.sch.id'
                          : 'nama@sekolah.sch.id'
                      }
                      className="w-full rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] pl-10 pr-3.5 py-2.5 text-sm text-[#0F2417] placeholder:text-[#7D9C86] focus:border-[#15803D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#15803D]/20 transition-colors"
                    />
                  </div>
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-semibold text-[#1E462B]"
                      >
                        Kata Sandi
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs font-semibold text-[#15803D] hover:underline"
                        >
                          Lupa kata sandi?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'register' ? 'Minimal 8 karakter' : 'Masukkan kata sandi'}
                        className="w-full rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] pl-10 pr-10 py-2.5 text-sm text-[#0F2417] placeholder:text-[#7D9C86] focus:border-[#15803D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#15803D]/20 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#5D8269] hover:bg-[#EAF5EC] hover:text-[#14532D] transition-colors"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="auth-confirm-password"
                      className="block text-xs font-semibold text-[#1E462B] mb-1.5"
                    >
                      Konfirmasi Kata Sandi
                    </label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
                      <input
                        id="auth-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Ulangi kata sandi Anda"
                        className="w-full rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] pl-10 pr-10 py-2.5 text-sm text-[#0F2417] placeholder:text-[#7D9C86] focus:border-[#15803D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#15803D]/20 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi kata sandi' : 'Tampilkan konfirmasi kata sandi'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#5D8269] hover:bg-[#EAF5EC] hover:text-[#14532D] transition-colors"
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#166534] disabled:opacity-60"
                >
                  {mode === 'login' && <LogIn className="h-4 w-4" />}
                  {mode === 'register' && <UserPlus className="h-4 w-4" />}
                  {mode === 'reset' && <Mail className="h-4 w-4" />}
                  {loadingPassword
                    ? 'Memproses...'
                    : mode === 'login'
                    ? 'Masuk ke Sistem'
                    : mode === 'register'
                    ? 'Buat Akun Baru'
                    : 'Kirim Link Reset Kata Sandi'}
                </button>

                {mode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-[#15803D] hover:bg-[#F3FAF4] transition-colors"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Kembali ke Login
                  </button>
                )}
              </form>

              {mode !== 'reset' && !isSupabaseConfigured() && (
                <>
                  {/* Divider */}
                  <div className="relative my-5 flex items-center">
                    <div className="flex-grow border-t border-[#DCEBE0]" />
                    <span className="mx-3 shrink-0 text-[11px] font-medium text-[#5D8269]">
                      atau masuk cepat dengan
                    </span>
                    <div className="flex-grow border-t border-[#DCEBE0]" />
                  </div>

                  {/* Google Login Button */}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleGoogleLogin}
                    className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-[#CBE3D0] bg-white px-4 py-2.5 text-sm font-semibold text-[#0F2417] transition-colors hover:border-[#15803D] hover:bg-[#F3FAF4] disabled:opacity-60"
                  >
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    {loadingGoogle ? 'Menghubungkan ke Google...' : 'Masuk dengan Akun Google'}
                  </button>
                </>
              )}

              <div className="mt-5 rounded-xl border border-[#DCEBE0] bg-[#F3FAF4] p-3.5 text-xs text-[#365441] leading-relaxed">
                <span className="font-semibold text-[#14532D]">Keamanan &amp; Hak Akses Terisolasi: </span>
                {isSupabaseConfigured()
                  ? 'Masuk menggunakan Email & Kata Sandi (atau buat melalui tab Daftar Akun) untuk mengakses database sekolah di Supabase. Gunakan email Administrator sekolah (datakeluarga12@gmail.com) untuk hak kelola penuh.'
                  : 'Setiap guru memiliki ruang penyimpanan perangkat ajar pribadi yang aman, sedangkan Administrator sekolah mengelola kalender pendidikan, hak akses pengguna, dan tahun pelajaran aktif.'}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
