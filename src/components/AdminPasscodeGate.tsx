import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { auth, CREATOR_ADMIN_EMAIL } from '../lib/firebase';
import { AuthUser } from '../types/administrasi';
import { apiFetch } from '../utils/api';

// In-memory admin session token (never stored in localStorage/sessionStorage).
let memoryAdminToken: string | null = null;

export interface AdminAccessStatus {
  adminEmail: string;
  configuredViaEnv: boolean;
  claimedInStore: boolean;
  needsSetup: boolean;
  unlocked: boolean;
}

function generateStrongAdminPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%*';
  const all = upper + lower + digits + symbols;
  const pickIndex = (max: number) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  };
  const pick = (pool: string) => pool[pickIndex(pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = pickIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

interface AdminPasscodeGateProps {
  currentUser: AuthUser;
  onStatusChange?: (status: AdminAccessStatus) => void;
  children: React.ReactNode;
}

export const AdminPasscodeGate: React.FC<AdminPasscodeGateProps> = ({
  currentUser,
  onStatusChange,
  children,
}) => {
  const [status, setStatus] = useState<AdminAccessStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedSuggested, setCopiedSuggested] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isCreatorEmail =
    (currentUser.email || '').toLowerCase() === CREATOR_ADMIN_EMAIL.toLowerCase();

  async function fetchStatus() {
    setLoadingStatus(true);
    setError('');
    try {
      const data = await apiFetch<AdminAccessStatus>('/api/admin-access/status', {
        headers: memoryAdminToken ? { 'X-Admin-Token': memoryAdminToken } : undefined,
      });
      if (!data.unlocked) {
        memoryAdminToken = null;
      }
      setStatus(data);
      onStatusChange?.(data);
    } catch (err: any) {
      setError(err?.message || 'Gagal memeriksa status akses administrator.');
    } finally {
      setLoadingStatus(false);
    }
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        memoryAdminToken = null;
      }
    });
    fetchStatus();
    return () => unsub();
  }, [currentUser.id]);

  function handleGenerateSuggested() {
    const generated = generateStrongAdminPassword(14);
    setPassword(generated);
    setConfirmPassword(generated);
    setShowPassword(true);
    setCopiedSuggested(false);
    setError('');
  }

  async function handleCopyPassword() {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopiedSuggested(true);
      window.setTimeout(() => setCopiedSuggested(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  }

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Kata sandi administrator minimal 8 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; adminToken: string }>('/api/admin-access/setup', {
        method: 'POST',
        skipUnauthorizedLogout: true,
        body: JSON.stringify({ password, confirmPassword }),
      });
      memoryAdminToken = res.adminToken;
      setPassword('');
      setConfirmPassword('');
      await fetchStatus();
    } catch (err: any) {
      setError(err?.message || 'Gagal menyimpan kata sandi administrator.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifySubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('Masukkan kata sandi administrator.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; adminToken: string }>('/api/admin-access/verify', {
        method: 'POST',
        skipUnauthorizedLogout: true,
        body: JSON.stringify({ password }),
      });
      memoryAdminToken = res.adminToken;
      setPassword('');
      await fetchStatus();
    } catch (err: any) {
      setError(err?.message || 'Kata sandi administrator tidak sesuai.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleLockAdminPanel() {
    memoryAdminToken = null;
    setPassword('');
    setConfirmPassword('');
    setError('');
    fetchStatus();
  }

  if (loadingStatus && !status) {
    return (
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-8 text-center text-xs text-[#4A6B56]">
        Memeriksa status keamanan panel Administrator...
      </div>
    );
  }

  if (status?.unlocked) {
    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#B7DEC0] bg-[#F3FAF4] px-4 py-3">
          <div className="flex items-center gap-2.5 text-xs text-[#14532D]">
            <Unlock className="h-4 w-4 text-[#15803D] shrink-0" />
            <span>
              Sesi Administrator terverifikasi untuk{' '}
              <strong className="font-mono-num">{currentUser.email || CREATOR_ADMIN_EMAIL}</strong>
              {status.configuredViaEnv ? ' · Mode Secret Server (ADMIN_ACCESS_PASSCODE)' : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={handleLockAdminPanel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] self-start sm:self-auto whitespace-nowrap"
          >
            <Lock className="h-3.5 w-3.5" />
            Kunci Akses Admin
          </button>
        </div>
        {children}
      </div>
    );
  }

  const needsSetup = Boolean(status?.needsSetup);

  return (
    <div className="max-w-xl mx-auto rounded-2xl border border-[#CBE3D0] bg-white overflow-hidden shadow-xs">
      <div className="border-b border-[#DCEBE0] bg-[#F3FAF4] px-6 py-4 flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-[#14532D] text-white flex items-center justify-center shrink-0">
          <ShieldCheck className="h-5 w-5 text-[#86EFAC]" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-[#14532D]">
            {needsSetup
              ? 'Buat Kata Sandi Akses Administrator'
              : 'Verifikasi Kata Sandi Administrator'}
          </h3>
          <p className="text-xs text-[#365441]">
            Email Administrator Utama:{' '}
            <strong className="font-mono-num">{status?.adminEmail || CREATOR_ADMIN_EMAIL}</strong>
          </p>
        </div>
      </div>

      <div className="p-6 space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        )}

        {needsSetup ? (
          isCreatorEmail ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div className="rounded-xl border border-[#DCEBE0] bg-[#F7FCF8] p-3.5 text-xs text-[#365441] leading-relaxed">
                Atur kata sandi khusus administrator untuk mengamankan panel manajemen akun guru, data sekolah, dan cadangan database. Kata sandi ini dienkripsi di server dan hanya dapat dibuat satu kali saat setup awal.
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1E462B]">
                  Kata Sandi Administrator (min. 8 karakter)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateSuggested}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#DCFCE7]"
                  >
                    <Sparkles className="h-3 w-3" />
                    Buat Sandi Otomatis
                  </button>
                  {password && (
                    <button
                      type="button"
                      onClick={handleCopyPassword}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#F3FAF4]"
                    >
                      {copiedSuggested ? (
                        <CheckCircle2 className="h-3 w-3 text-[#15803D]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedSuggested ? 'Tersalin' : 'Salin'}
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan atau buat kata sandi administrator"
                  className="w-full rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] pl-9 pr-10 py-2.5 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#5D8269] hover:text-[#14532D]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  Konfirmasi Kata Sandi Administrator
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi administrator"
                  className="w-full rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] px-3.5 py-2.5 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {submitting ? 'Menyimpan Kata Sandi...' : 'Simpan & Buka Akses Administrator'}
              </button>
            </form>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 leading-relaxed">
              Kata sandi akses administrator belum diatur. Silakan masuk terlebih dahulu menggunakan akun administrator utama{' '}
              <strong className="font-mono-num">{CREATOR_ADMIN_EMAIL}</strong> untuk mengatur kata sandi awal, atau konfigurasi{' '}
              <code className="font-mono-num">ADMIN_ACCESS_PASSCODE</code> pada pengaturan Secrets server.
            </div>
          )
        ) : (
          <form onSubmit={handleVerifySubmit} className="space-y-4">
            <p className="text-xs text-[#4A6B56] leading-relaxed">
              Masukkan kata sandi akses administrator untuk membuka pengelolaan akun guru, pengaturan sekolah, dan cadangan database.
            </p>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                Kata Sandi Administrator
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi administrator"
                  className="w-full rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] pl-9 pr-10 py-2.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#5D8269] hover:text-[#14532D]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
            >
              <Unlock className="h-4 w-4" />
              {submitting ? 'Memverifikasi...' : 'Buka Akses Administrator'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

interface AdminPasscodeChangeCardProps {
  currentUser: AuthUser;
  configuredViaEnv: boolean;
  onStatusNotice: (notice: { type: 'success' | 'error'; text: string }) => void;
}

export const AdminPasscodeChangeCard: React.FC<AdminPasscodeChangeCardProps> = ({
  currentUser,
  configuredViaEnv,
  onStatusNotice,
}) => {
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);

  const isCreatorEmail =
    (currentUser.email || '').toLowerCase() === CREATOR_ADMIN_EMAIL.toLowerCase();

  if (!isCreatorEmail) return null;

  async function handleChangePasscode(e: React.FormEvent) {
    e.preventDefault();
    if (!memoryAdminToken) {
      onStatusNotice({
        type: 'error',
        text: 'Buka verifikasi panel administrator terlebih dahulu sebelum mengubah kata sandi admin.',
      });
      return;
    }
    if (newPass.length < 8) {
      onStatusNotice({ type: 'error', text: 'Kata sandi administrator baru minimal 8 karakter.' });
      return;
    }
    if (newPass !== confirmPass) {
      onStatusNotice({ type: 'error', text: 'Konfirmasi kata sandi administrator baru tidak cocok.' });
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; adminToken: string }>('/api/admin-access/change', {
        method: 'POST',
        skipUnauthorizedLogout: true,
        headers: { 'X-Admin-Token': memoryAdminToken },
        body: JSON.stringify({
          currentPassword: curPass,
          newPassword: newPass,
          confirmPassword: confirmPass,
        }),
      });
      memoryAdminToken = res.adminToken;
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
      onStatusNotice({
        type: 'success',
        text: 'Kata sandi akses panel administrator berhasil diperbarui.',
      });
    } catch (err: any) {
      onStatusNotice({
        type: 'error',
        text: err?.message || 'Gagal memperbarui kata sandi akses administrator.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4 lg:col-span-2">
      <div className="flex items-center justify-between gap-2 border-b border-[#DCEBE0] pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#15803D]" />
          <h3 className="text-base font-bold text-[#14532D]">
            Kata Sandi Khusus Panel Administrator ({CREATOR_ADMIN_EMAIL})
          </h3>
        </div>
        {!configuredViaEnv && (
          <button
            type="button"
            onClick={() => setShow((p) => !p)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] hover:underline"
          >
            {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {show ? 'Sembunyikan' : 'Tampilkan'}
          </button>
        )}
      </div>

      {configuredViaEnv ? (
        <p className="text-xs text-[#4A6B56] leading-relaxed">
          Kata sandi administrator saat ini dikelola melalui Secrets server (
          <code className="font-mono-num">ADMIN_ACCESS_PASSCODE</code>). Ubah nilai tersebut pada menu Secrets untuk mengganti kata sandi.
        </p>
      ) : (
        <form onSubmit={handleChangePasscode} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Kata Sandi Admin Saat Ini
            </label>
            <input
              type={show ? 'text' : 'password'}
              required
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              placeholder="Kata sandi admin saat ini"
              className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Kata Sandi Admin Baru
            </label>
            <input
              type={show ? 'text' : 'password'}
              required
              minLength={8}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Minimal 8 karakter"
              className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                Konfirmasi Sandi Baru
              </label>
              <input
                type={show ? 'text' : 'password'}
                required
                minLength={8}
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                placeholder="Ulangi sandi baru"
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {saving ? 'Menyimpan...' : 'Perbarui Sandi Admin'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
