import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Info,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { SEMESTER_OPTIONS, TAHUN_PELAJARAN_OPTIONS } from '../data/moduleSchemas';
import { auth } from '../lib/firebase';
import {
  changeLocalPassword,
  createLocalAccount,
  createLoginUserByAdmin,
  createUserInvite,
  deleteLocalAccount,
  deleteUserAdmin,
  deleteUserInvite,
  exportBackupData,
  extractDisplayError,
  getSchoolSettings,
  listLocalAccounts,
  listUserInvites,
  listUsers,
  restoreBackupData,
  saveSchoolSettings,
  sendUserPasswordReset,
  updateLocalAccount,
  updateOwnProfile,
  updateUserAdmin,
  updateUserInvite,
} from '../lib/firestoreRepo';
import { isSupabaseSession } from '../lib/supabase';
import { updateSupabaseOwnPassword } from '../lib/supabaseRepo';
import { AuthUser, BaseRecord, UserInvite } from '../types/administrasi';
import {
  exportAllSheetsToExcel,
  exportBackupJsonFile,
  exportBackupSheetsToCsv,
  exportSingleBackupSheetToCsv,
} from '../utils/exportUtils';

interface AdminUsersSettingsViewProps {
  currentUser: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onSettingsUpdated: () => void;
}

type AddUserMode = 'local_username' | 'password' | 'google_invite';

interface BackupGroupDef {
  id: string;
  label: string;
  description: string;
  crucialCore: boolean;
  sheets: string[];
}

const BACKUP_DATA_GROUPS: BackupGroupDef[] = [
  {
    id: 'siswa_presensi',
    label: 'Data Siswa & Presensi',
    description: 'Daftar siswa aktif, NIS/NISN, kelas, dan catatan kehadiran.',
    crucialCore: true,
    sheets: ['DATA_SISWA', 'PRESENSI'],
  },
  {
    id: 'nilai_sikap',
    label: 'Nilai, Sikap & Remedial',
    description: 'Rekap nilai akhir, penilaian sikap harian, analisis, remedial, dan pengayaan.',
    crucialCore: true,
    sheets: ['NILAI', 'PENILAIAN_SIKAP', 'ANALISIS', 'REMEDIAL', 'PENGAYAAN'],
  },
  {
    id: 'asesmen_soal',
    label: 'Bank Soal & Perangkat Ujian',
    description: 'Arsip kisi-kisi soal, kartu soal, dan bank soal PG/Uraian.',
    crucialCore: true,
    sheets: ['KISI_KISI', 'KARTU_SOAL', 'BANK_SOAL'],
  },
  {
    id: 'sistem_akun',
    label: 'Akun, Identitas & Pengaturan Sekolah',
    description: 'Daftar akun pengguna, identitas guru PAI, dan konfigurasi sekolah.',
    crucialCore: true,
    sheets: ['USERS', 'IDENTITAS_GURU', 'PENGATURAN'],
  },
  {
    id: 'perangkat_jurnal',
    label: 'Perangkat Ajar & Jurnal Mengajar',
    description: 'Prota, Promes, CP, TP/ATP, KKTP, Modul Ajar, Jurnal, Kalender, dan Jadwal Piket.',
    crucialCore: false,
    sheets: ['PROTA', 'PROMES', 'CP', 'TP_ATP', 'KKTP', 'MODUL_AJAR', 'JURNAL', 'KALENDER', 'JADWAL_PIKET'],
  },
  {
    id: 'khusus_profesi',
    label: 'Program Keagamaan & Profesi',
    description: 'Program keagamaan/tahfidz, pengembangan profesi, supervisi, dan arsip.',
    crucialCore: false,
    sheets: ['PROGRAM_KEAGAMAAN', 'PENGEMBANGAN_PROFESI', 'SUPERVISI', 'DOKUMENTASI'],
  },
];

const BACKUP_SHEET_LABELS: Record<string, string> = {
  USERS: 'Akun Pengguna',
  IDENTITAS_GURU: 'Identitas Guru',
  PENGATURAN: 'Pengaturan Sekolah',
  DATA_SISWA: 'Data Siswa',
  PRESENSI: 'Presensi Siswa',
  NILAI: 'Pengolahan Nilai',
  PENILAIAN_SIKAP: 'Penilaian Sikap',
  ANALISIS: 'Analisis Asesmen',
  REMEDIAL: 'Program Remedial',
  PENGAYAAN: 'Program Pengayaan',
  KISI_KISI: 'Kisi-Kisi Soal',
  KARTU_SOAL: 'Kartu Soal',
  BANK_SOAL: 'Bank Soal',
  PROTA: 'Program Tahunan',
  PROMES: 'Program Semester',
  CP: 'Capaian Pembelajaran',
  TP_ATP: 'TP dan ATP',
  KKTP: 'KKTP',
  MODUL_AJAR: 'Modul Ajar',
  JURNAL: 'Jurnal Mengajar',
  KALENDER: 'Kalender Pendidikan',
  JADWAL_PIKET: 'Jadwal Piket Guru',
  PROGRAM_KEAGAMAAN: 'Program Keagamaan',
  PENGEMBANGAN_PROFESI: 'Pengembangan Profesi',
  SUPERVISI: 'Supervisi Akademik',
  DOKUMENTASI: 'Dokumentasi & Arsip',
};

function generateSecurePassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%*';
  const all = upper + lower + digits + symbols;
  const randomIndex = (max: number) => {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      return arr[0] % max;
    }
    return Math.floor(Math.random() * max);
  };
  const pick = (pool: string) => pool[randomIndex(pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function mapOwnPasswordError(err: any): string {
  const code = String(err?.code || '');
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Kata sandi saat ini tidak sesuai.';
    case 'auth/weak-password':
      return 'Kata sandi baru terlalu lemah. Gunakan minimal 8 karakter.';
    case 'auth/requires-recent-login':
      return 'Demi keamanan, silakan keluar lalu masuk kembali sebelum mengubah kata sandi, atau gunakan tombol kirim email reset kata sandi.';
    case 'auth/provider-already-linked':
      return 'Akun ini sudah memiliki metode login Email & Kata Sandi.';
    case 'auth/credential-already-in-use':
      return 'Email ini sudah terhubung ke akun lain.';
    default:
      return err?.message || 'Gagal memperbarui kata sandi login.';
  }
}

export const AdminUsersSettingsView: React.FC<AdminUsersSettingsViewProps> = ({
  currentUser,
  onUserUpdated,
  onSettingsUpdated,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const [activeTab, setActiveTab] = useState<'profile' | 'users' | 'school' | 'backup'>(
    isAdmin ? 'users' : 'profile'
  );
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Own Profile & Security State
  const [profileNama, setProfileNama] = useState(currentUser.nama_lengkap);
  const [profileNip, setProfileNip] = useState(currentUser.nip || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newOwnPassword, setNewOwnPassword] = useState('');
  const [confirmOwnPassword, setConfirmOwnPassword] = useState('');
  const [showOwnPass, setShowOwnPass] = useState(false);
  const [savingOwnPassword, setSavingOwnPassword] = useState(false);

  // Admin Users & Invites State
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);
  const [loadingAdminData, setLoadingAdminData] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'guru'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Add User Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<AddUserMode>('local_username');
  const [addUsername, setAddUsername] = useState('');
  const [addNama, setAddNama] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addShowPassword, setAddShowPassword] = useState(true);
  const [addNip, setAddNip] = useState('');
  const [addRole, setAddRole] = useState<'guru' | 'admin'>('guru');
  const [addAktif, setAddAktif] = useState(true);
  const [savingAdd, setSavingAdd] = useState(false);
  const [addError, setAddError] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<{
    nama: string;
    loginId: string;
    password: string;
    role: string;
    sourceLabel: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Edit User Modal State
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editNama, setEditNama] = useState('');
  const [editNip, setEditNip] = useState('');
  const [editRole, setEditRole] = useState<'admin' | 'guru'>('guru');
  const [editAktif, setEditAktif] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editShowPassword, setEditShowPassword] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [sendingResetForId, setSendingResetForId] = useState<string | null>(null);
  const [editError, setEditError] = useState('');

  // Edit Invite Modal State
  const [editingInvite, setEditingInvite] = useState<UserInvite | null>(null);
  const [editInviteEmail, setEditInviteEmail] = useState('');
  const [editInviteNama, setEditInviteNama] = useState('');
  const [editInviteNip, setEditInviteNip] = useState('');
  const [editInviteAktif, setEditInviteAktif] = useState(true);
  const [savingInviteEdit, setSavingInviteEdit] = useState(false);
  const [editInviteError, setEditInviteError] = useState('');

  // Inline Delete Confirmation
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [confirmDeleteInviteId, setConfirmDeleteInviteId] = useState<string | null>(null);

  // School & Backup State
  const [pengaturan, setPengaturan] = useState<BaseRecord | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedBackupGroups, setSelectedBackupGroups] = useState<string[]>(() =>
    BACKUP_DATA_GROUPS.map((g) => g.id)
  );
  const [backupSnapshot, setBackupSnapshot] = useState<{
    exportedAt: string;
    app: string;
    sheets: Record<string, any[]>;
  } | null>(null);
  const [loadingBackupPreview, setLoadingBackupPreview] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState<string | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [showRestoreTooltip, setShowRestoreTooltip] = useState(false);
  const [showRestoreGuide, setShowRestoreGuide] = useState(true);
  const [lastBackupInfo, setLastBackupInfo] = useState<{
    time: string;
    format: string;
    count: number;
  } | null>(null);

  const hasFirebaseSession = Boolean(auth.currentUser);
  const hasSupabaseSession = currentUser.authSource === 'supabase' || isSupabaseSession();
  const hasCloudAuth = hasFirebaseSession || hasSupabaseSession;
  const fbProviders = auth.currentUser?.providerData?.map((p) => p.providerId) || [];
  const hasPasswordProvider = !hasFirebaseSession || fbProviders.includes('password');
  const hasGoogleProvider = fbProviders.includes('google.com');

  useEffect(() => {
    setProfileNama(currentUser.nama_lengkap);
    setProfileNip(currentUser.nip || '');
  }, [currentUser.nama_lengkap, currentUser.nip]);

  async function fetchMergedBackupSnapshot() {
    const data = await exportBackupData(currentUser);
    const mergedSheets: Record<string, any[]> = { ...(data.sheets || {}) };
    if (hasCloudAuth && users.length > 0) {
      const existingUsers = Array.isArray(mergedSheets.USERS) ? mergedSheets.USERS : [];
      const seenIds = new Set(existingUsers.map((u: any) => u?.id));
      mergedSheets.USERS = [
        ...existingUsers,
        ...users.filter((u) => !seenIds.has(u.id)),
      ];
    }
    const snapshot = {
      exportedAt: data.exportedAt || new Date().toISOString(),
      app: data.app || 'Sistem Administrasi Guru PAI SMK Negeri Karangpucung',
      sheets: mergedSheets,
    };
    setBackupSnapshot(snapshot);
    return snapshot;
  }

  async function loadBackupPreview() {
    if (!isAdmin) return;
    setLoadingBackupPreview(true);
    try {
      await fetchMergedBackupSnapshot();
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal memuat ringkasan data backup.') });
    } finally {
      setLoadingBackupPreview(false);
    }
  }

  async function loadAdminData() {
    if (!isAdmin) return;
    setLoadingAdminData(true);
    try {
      const [localList, cloudList, inviteList, schoolDoc] = await Promise.all([
        hasSupabaseSession ? Promise.resolve([] as AuthUser[]) : listLocalAccounts().catch(() => [] as AuthUser[]),
        hasCloudAuth ? listUsers(currentUser).catch(() => [] as AuthUser[]) : Promise.resolve([] as AuthUser[]),
        hasCloudAuth ? listUserInvites(currentUser).catch(() => [] as UserInvite[]) : Promise.resolve([] as UserInvite[]),
        getSchoolSettings(),
      ]);
      const mergedMap = new Map<string, AuthUser>();
      for (const u of localList) mergedMap.set(u.id, { ...u, authSource: 'local' });
      for (const u of cloudList) {
        if (!mergedMap.has(u.id)) {
          mergedMap.set(u.id, {
            ...u,
            authSource: u.authSource || (hasSupabaseSession ? 'supabase' : 'firebase'),
          });
        }
      }
      if (!mergedMap.has(currentUser.id)) {
        mergedMap.set(currentUser.id, currentUser);
      }
      setUsers(Array.from(mergedMap.values()));
      setInvites(inviteList);
      setPengaturan(schoolDoc);
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal memuat data akun admin.') });
    } finally {
      setLoadingAdminData(false);
    }
  }

  useEffect(() => {
    loadAdminData();
  }, [isAdmin, currentUser.id]);

  useEffect(() => {
    if (isAdmin && activeTab === 'backup' && !backupSnapshot) {
      loadBackupPreview();
    }
  }, [isAdmin, activeTab]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'active' && !u.aktif) return false;
      if (statusFilter === 'inactive' && u.aktif) return false;
      if (!q) return true;
      return (
        u.nama_lengkap.toLowerCase().includes(q) ||
        (u.email || u.username || '').toLowerCase().includes(q) ||
        (u.nip || '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const filteredInvites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invites.filter((inv) => {
      if (roleFilter === 'admin') return false;
      if (statusFilter === 'active' && !inv.aktif) return false;
      if (statusFilter === 'inactive' && inv.aktif) return false;
      if (!q) return true;
      return (
        inv.nama_lengkap.toLowerCase().includes(q) ||
        inv.email.toLowerCase().includes(q) ||
        (inv.nip || '').toLowerCase().includes(q)
      );
    });
  }, [invites, searchQuery, roleFilter, statusFilter]);

  const activeUsersCount = users.filter((u) => u.aktif).length;
  const adminUsersCount = users.filter((u) => u.role === 'admin').length;

  function openAddModal(mode?: AddUserMode) {
    const resolvedMode: AddUserMode = mode || (hasSupabaseSession ? 'password' : 'local_username');
    setAddMode(resolvedMode);
    setAddUsername('');
    setAddNama('');
    setAddEmail('');
    setAddPassword(generateSecurePassword(10));
    setAddShowPassword(true);
    setAddNip('');
    setAddRole('guru');
    setAddAktif(true);
    setAddError('');
    setShowAddModal(true);
  }

  function openEditUserModal(u: AuthUser) {
    setEditingUser(u);
    setEditUsername(u.username || '');
    setEditEmail(u.email || '');
    setEditNama(u.nama_lengkap);
    setEditNip(u.nip || '');
    setEditRole(u.role);
    setEditAktif(u.aktif);
    setEditNewPassword('');
    setEditShowPassword(false);
    setEditError('');
  }

  function openEditInviteModal(inv: UserInvite) {
    setEditingInvite(inv);
    setEditInviteEmail(inv.email);
    setEditInviteNama(inv.nama_lengkap);
    setEditInviteNip(inv.nip || '');
    setEditInviteAktif(inv.aktif);
    setEditInviteError('');
  }

  async function handleAddUserSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAddError('');
    setStatus(null);

    const cleanNama = addNama.trim();
    const cleanEmail = addEmail.trim();
    const cleanNip = addNip.trim();
    const cleanUsername = addUsername.trim().toLowerCase();

    if (cleanNama.length < 3) {
      setAddError('Nama lengkap minimal 3 karakter.');
      return;
    }

    if (addMode === 'local_username') {
      if (!/^[a-z0-9_.-]{3,50}$/.test(cleanUsername)) {
        setAddError('Username login harus 3–50 karakter (huruf kecil, angka, titik, strip, atau garis bawah).');
        return;
      }
      if (cleanEmail && (!cleanEmail.includes('@') || !cleanEmail.includes('.'))) {
        setAddError('Format email tidak valid.');
        return;
      }
      if (!addPassword || addPassword.length < 6) {
        setAddError('Kata sandi awal minimal 6 karakter.');
        return;
      }

      setSavingAdd(true);
      try {
        const createdUser = await createLocalAccount({
          username: cleanUsername,
          nama_lengkap: cleanNama,
          email: cleanEmail || undefined,
          nip: cleanNip,
          role: addRole,
          password: addPassword,
          aktif: addAktif,
        });
        setUsers((prev) => [createdUser, ...prev.filter((x) => x.id !== createdUser.id)]);
        setCreatedCredentials({
          nama: createdUser.nama_lengkap,
          loginId: createdUser.username,
          password: addPassword,
          role: createdUser.role === 'admin' ? 'Administrator' : 'Guru PAI',
          sourceLabel: 'Login Langsung (1-Menu)',
        });
        setCopiedCreds(false);
        setShowAddModal(false);
        setStatus({
          type: 'success',
          text: `Akun ${createdUser.nama_lengkap} (username: ${createdUser.username}) berhasil dibuat dan langsung siap digunakan.`,
        });
      } catch (err: any) {
        setAddError(extractDisplayError(err, 'Gagal menambahkan akun baru.'));
      } finally {
        setSavingAdd(false);
      }
      return;
    }

    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setAddError('Masukkan alamat email yang valid.');
      return;
    }

    if (addMode === 'google_invite') {
      const existingUser = users.find(
        (u) => (u.email || u.username || '').toLowerCase() === cleanEmail.toLowerCase()
      );
      if (existingUser) {
        setAddError(
          `Email ${cleanEmail} sudah terdaftar pada akun ${existingUser.nama_lengkap}. Silakan gunakan tombol Edit pada tabel user di bawah.`
        );
        return;
      }
      setSavingAdd(true);
      try {
        const createdInvite = await createUserInvite(currentUser, {
          email: cleanEmail,
          nama_lengkap: cleanNama,
          nip: cleanNip,
          aktif: addAktif,
        });
        setInvites((prev) => [createdInvite, ...prev]);
        setShowAddModal(false);
        setStatus({
          type: 'success',
          text: `Pra-registrasi akun Google untuk ${createdInvite.nama_lengkap} (${createdInvite.email}) berhasil disimpan.`,
        });
      } catch (err: any) {
        setAddError(extractDisplayError(err, 'Gagal menyimpan pra-registrasi akun Google.'));
      } finally {
        setSavingAdd(false);
      }
      return;
    }

    if (!addPassword || addPassword.length < 8) {
      setAddError(`Kata sandi awal ${hasSupabaseSession ? 'Supabase' : 'Firebase'} minimal 8 karakter.`);
      return;
    }

    setSavingAdd(true);
    try {
      const { user: createdUser, verificationEmailSent } = await createLoginUserByAdmin(currentUser, {
        nama_lengkap: cleanNama,
        email: cleanEmail,
        password: addPassword,
        nip: cleanNip,
        role: addRole,
        aktif: addAktif,
      });

      const resolvedSource = createdUser.authSource || (hasSupabaseSession ? 'supabase' : 'firebase');
      setUsers((prev) => {
        const withoutSame = prev.filter((x) => x.id !== createdUser.id);
        return [{ ...createdUser, authSource: resolvedSource }, ...withoutSame];
      });
      setInvites((prev) => prev.filter((x) => x.emailLower !== cleanEmail.toLowerCase()));
      setCreatedCredentials({
        nama: createdUser.nama_lengkap,
        loginId: createdUser.email || cleanEmail,
        password: addPassword,
        role: createdUser.role === 'admin' ? 'Administrator' : 'Guru PAI',
        sourceLabel: verificationEmailSent ? 'Email verifikasi terkirim' : 'Siap login langsung',
      });
      setCopiedCreds(false);
      setShowAddModal(false);
      setStatus({
        type: 'success',
        text: `User login ${createdUser.nama_lengkap} (${createdUser.email}) berhasil dibuat dan siap digunakan.`,
      });
    } catch (err: any) {
      setAddError(extractDisplayError(err, 'Gagal menambahkan user login baru.'));
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleSaveEditUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setEditError('');
    setStatus(null);

    const cleanNama = editNama.trim();
    if (cleanNama.length < 3) {
      setEditError('Nama lengkap minimal 3 karakter.');
      return;
    }

    const isSelf = editingUser.id === currentUser.id;
    const isLocalAccount = editingUser.authSource === 'local' || !hasCloudAuth;

    if (isLocalAccount) {
      const cleanUsername = editUsername.trim().toLowerCase();
      const cleanEmail = editEmail.trim().toLowerCase();
      if (!/^[a-z0-9_.-]{3,50}$/.test(cleanUsername)) {
        setEditError('Username harus 3–50 karakter (huruf kecil, angka, titik, strip, atau garis bawah).');
        return;
      }
      if (cleanEmail && (!cleanEmail.includes('@') || !cleanEmail.includes('.'))) {
        setEditError('Format email tidak valid.');
        return;
      }
      if (editNewPassword && editNewPassword.length < 6) {
        setEditError('Kata sandi baru minimal 6 karakter.');
        return;
      }

      setSavingEdit(true);
      try {
        const updated = await updateLocalAccount(editingUser.id, {
          username: cleanUsername,
          nama_lengkap: cleanNama,
          email: cleanEmail,
          nip: editNip.trim(),
          role: isSelf ? editingUser.role : editRole,
          aktif: isSelf ? editingUser.aktif : editAktif,
          ...(editNewPassword ? { password: editNewPassword } : {}),
        });
        setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        if (isSelf) {
          onUserUpdated(updated);
        }
        setEditingUser(null);
        setStatus({
          type: 'success',
          text: `Akun ${updated.nama_lengkap} (${updated.username}) berhasil diperbarui.`,
        });
      } catch (err: any) {
        setEditError(extractDisplayError(err, 'Gagal memperbarui akun.'));
      } finally {
        setSavingEdit(false);
      }
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await updateUserAdmin(editingUser, {
        nama_lengkap: cleanNama,
        nip: editNip.trim(),
        role: isSelf ? editingUser.role : editRole,
        aktif: isSelf ? editingUser.aktif : editAktif,
      });
      const resolvedSource = updated.authSource || editingUser.authSource || (hasSupabaseSession ? 'supabase' : 'firebase');
      const withSource = { ...updated, authSource: resolvedSource };
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? withSource : x)));
      if (isSelf) {
        onUserUpdated(withSource);
      }
      setEditingUser(null);
      setStatus({
        type: 'success',
        text: `Data dan hak akses login ${updated.nama_lengkap} berhasil diperbarui.`,
      });
    } catch (err: any) {
      setEditError(extractDisplayError(err, 'Gagal memperbarui data user.'));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleSaveEditInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!editingInvite) return;
    setEditInviteError('');
    setStatus(null);

    const cleanEmail = editInviteEmail.trim();
    const cleanNama = editInviteNama.trim();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setEditInviteError('Masukkan alamat email Google yang valid.');
      return;
    }
    if (cleanNama.length < 3) {
      setEditInviteError('Nama lengkap minimal 3 karakter.');
      return;
    }

    setSavingInviteEdit(true);
    try {
      const updated = await updateUserInvite(editingInvite, {
        email: cleanEmail,
        nama_lengkap: cleanNama,
        nip: editInviteNip.trim(),
        aktif: editInviteAktif,
      });
      setInvites((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setEditingInvite(null);
      setStatus({
        type: 'success',
        text: `Data pra-registrasi Google ${updated.nama_lengkap} berhasil diperbarui.`,
      });
    } catch (err: any) {
      setEditInviteError(extractDisplayError(err, 'Gagal memperbarui undangan login.'));
    } finally {
      setSavingInviteEdit(false);
    }
  }

  async function handleSendPasswordReset(targetEmail: string, targetId: string) {
    setStatus(null);
    setSendingResetForId(targetId);
    try {
      await sendUserPasswordReset(targetEmail);
      setStatus({
        type: 'success',
        text: `Tautan atur ulang kata sandi telah dikirim ke email ${targetEmail}.`,
      });
    } catch (err: any) {
      setStatus({
        type: 'error',
        text: extractDisplayError(err, 'Gagal mengirim tautan reset kata sandi.'),
      });
    } finally {
      setSendingResetForId(null);
    }
  }

  async function handleCopyCreatedCredentials() {
    if (!createdCredentials) return;
    const text = [
      'Akun Login Sistem Administrasi Guru PAI SMK Negeri Karangpucung',
      `Nama: ${createdCredentials.nama}`,
      `Peran: ${createdCredentials.role}`,
      `Username / Email Login: ${createdCredentials.loginId}`,
      `Kata Sandi Awal: ${createdCredentials.password}`,
      `Keterangan: ${createdCredentials.sourceLabel}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
    } catch {
      setStatus({ type: 'error', text: 'Gagal menyalin ke clipboard browser.' });
    }
  }

  async function handleSaveOwnProfile(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    setSavingProfile(true);
    try {
      const updated = await updateOwnProfile(currentUser, {
        nama_lengkap: profileNama,
        nip: profileNip,
      });
      onUserUpdated(updated);
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setStatus({ type: 'success', text: 'Profil akun Anda berhasil diperbarui.' });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal memperbarui profil akun.') });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveOwnPassword(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);

    if (hasSupabaseSession && currentUser.authSource === 'supabase') {
      if (!newOwnPassword || newOwnPassword.length < 8) {
        setStatus({ type: 'error', text: 'Kata sandi baru minimal 8 karakter.' });
        return;
      }
      if (newOwnPassword !== confirmOwnPassword) {
        setStatus({ type: 'error', text: 'Konfirmasi kata sandi baru tidak cocok.' });
        return;
      }
      setSavingOwnPassword(true);
      try {
        await updateSupabaseOwnPassword(newOwnPassword);
        setCurrentPassword('');
        setNewOwnPassword('');
        setConfirmOwnPassword('');
        setStatus({ type: 'success', text: 'Kata sandi login Supabase Anda berhasil diperbarui.' });
      } catch (err: any) {
        setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal mengubah kata sandi Supabase.') });
      } finally {
        setSavingOwnPassword(false);
      }
      return;
    }

    if (!hasFirebaseSession || currentUser.authSource === 'local') {
      if (!currentPassword) {
        setStatus({ type: 'error', text: 'Masukkan kata sandi saat ini untuk verifikasi.' });
        return;
      }
      if (!newOwnPassword || newOwnPassword.length < 6) {
        setStatus({ type: 'error', text: 'Kata sandi baru minimal 6 karakter.' });
        return;
      }
      if (newOwnPassword !== confirmOwnPassword) {
        setStatus({ type: 'error', text: 'Konfirmasi kata sandi baru tidak cocok.' });
        return;
      }
      setSavingOwnPassword(true);
      try {
        const updated = await changeLocalPassword(currentPassword, newOwnPassword);
        onUserUpdated(updated);
        setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        setCurrentPassword('');
        setNewOwnPassword('');
        setConfirmOwnPassword('');
        setStatus({ type: 'success', text: 'Kata sandi login Anda berhasil diperbarui.' });
      } catch (err: any) {
        setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal mengubah kata sandi.') });
      } finally {
        setSavingOwnPassword(false);
      }
      return;
    }

    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.email) {
      setStatus({ type: 'error', text: 'Sesi autentikasi tidak ditemukan. Silakan masuk ulang.' });
      return;
    }
    if (!newOwnPassword || newOwnPassword.length < 8) {
      setStatus({ type: 'error', text: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    if (newOwnPassword !== confirmOwnPassword) {
      setStatus({ type: 'error', text: 'Konfirmasi kata sandi baru tidak cocok.' });
      return;
    }

    setSavingOwnPassword(true);
    try {
      if (hasPasswordProvider) {
        if (!currentPassword) {
          setStatus({ type: 'error', text: 'Masukkan kata sandi saat ini untuk verifikasi.' });
          setSavingOwnPassword(false);
          return;
        }
        const credential = EmailAuthProvider.credential(fbUser.email, currentPassword);
        await reauthenticateWithCredential(fbUser, credential);
        await updatePassword(fbUser, newOwnPassword);
        setStatus({ type: 'success', text: 'Kata sandi login Anda berhasil diperbarui.' });
      } else {
        const credential = EmailAuthProvider.credential(fbUser.email, newOwnPassword);
        await linkWithCredential(fbUser, credential);
        setStatus({
          type: 'success',
          text: 'Kata sandi berhasil ditautkan! Sekarang Anda dapat masuk menggunakan Email & Kata Sandi maupun Akun Google.',
        });
      }
      setCurrentPassword('');
      setNewOwnPassword('');
      setConfirmOwnPassword('');
    } catch (err: any) {
      setStatus({ type: 'error', text: mapOwnPasswordError(err) });
    } finally {
      setSavingOwnPassword(false);
    }
  }

  async function handleToggleUserActive(u: AuthUser) {
    try {
      const updated =
        u.authSource === 'local' || !hasCloudAuth
          ? await updateLocalAccount(u.id, { aktif: !u.aktif })
          : await updateUserAdmin(u, { aktif: !u.aktif });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      setStatus({
        type: 'success',
        text: `Status akun ${updated.nama_lengkap} diubah menjadi ${updated.aktif ? 'Aktif' : 'Nonaktif'}.`,
      });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal memperbarui status pengguna.') });
    }
  }

  async function handleToggleUserRole(u: AuthUser) {
    const nextRole = u.role === 'admin' ? 'guru' : 'admin';
    try {
      const updated =
        u.authSource === 'local' || !hasCloudAuth
          ? await updateLocalAccount(u.id, { role: nextRole })
          : await updateUserAdmin(u, { role: nextRole });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      setStatus({ type: 'success', text: `Peran ${updated.nama_lengkap} diubah menjadi ${nextRole.toUpperCase()}.` });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal mengubah peran pengguna.') });
    }
  }

  async function handleDeleteUser(u: AuthUser) {
    try {
      if (u.authSource === 'local' || !hasCloudAuth) {
        await deleteLocalAccount(u.id);
      } else {
        await deleteUserAdmin(u.id);
      }
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      setConfirmDeleteUserId(null);
      setStatus({ type: 'success', text: `Akun ${u.nama_lengkap} telah dihapus dari sistem.` });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal menghapus akun.') });
    }
  }

  async function handleDeleteInvite(inv: UserInvite) {
    try {
      await deleteUserInvite(inv.id);
      setInvites((prev) => prev.filter((x) => x.id !== inv.id));
      setConfirmDeleteInviteId(null);
      setStatus({ type: 'success', text: `Pra-registrasi ${inv.nama_lengkap} (${inv.email}) telah dihapus.` });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal menghapus undangan login.') });
    }
  }

  async function handleSaveSchoolSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!pengaturan) return;
    setStatus(null);
    try {
      const saved = await saveSchoolSettings(currentUser, pengaturan);
      setPengaturan(saved);
      onSettingsUpdated();
      setStatus({ type: 'success', text: 'Pengaturan sekolah & tahun pelajaran aktif berhasil disimpan.' });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal menyimpan pengaturan sekolah.') });
    }
  }

  const selectedSheetKeys = useMemo(() => {
    const keys: string[] = [];
    for (const group of BACKUP_DATA_GROUPS) {
      if (selectedBackupGroups.includes(group.id)) {
        keys.push(...group.sheets);
      }
    }
    return keys;
  }, [selectedBackupGroups]);

  const selectedBackupRecordCount = useMemo(() => {
    if (!backupSnapshot) return 0;
    return selectedSheetKeys.reduce(
      (sum, sheetKey) => sum + (Array.isArray(backupSnapshot.sheets[sheetKey]) ? backupSnapshot.sheets[sheetKey].length : 0),
      0
    );
  }, [backupSnapshot, selectedSheetKeys]);

  function toggleBackupGroup(groupId: string) {
    setSelectedBackupGroups((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  }

  function buildFilteredBackupSheets(allSheets: Record<string, any[]>) {
    const filtered: Record<string, any[]> = {};
    for (const sheetKey of selectedSheetKeys) {
      filtered[sheetKey] = Array.isArray(allSheets[sheetKey]) ? allSheets[sheetKey] : [];
    }
    return filtered;
  }

  async function handleBackupJson() {
    if (selectedSheetKeys.length === 0) {
      setStatus({ type: 'error', text: 'Pilih minimal satu kategori data krusial sebelum mengunduh cadangan.' });
      return;
    }
    setStatus(null);
    setDownloadingBackup('json');
    try {
      const data = await fetchMergedBackupSnapshot();
      const filteredSheets = buildFilteredBackupSheets(data.sheets);
      const totalRecords = Object.values(filteredSheets).reduce((sum, rows) => sum + rows.length, 0);
      const isFull = selectedBackupGroups.length === BACKUP_DATA_GROUPS.length;
      exportBackupJsonFile(
        {
          exportedAt: data.exportedAt,
          app: data.app,
          backupScope: isFull ? 'Semua Data (Lengkap)' : `Data Krusial Terpilih (${selectedSheetKeys.length} modul)`,
          totalRecords,
          sheets: filteredSheets,
        },
        `Backup_Data_${isFull ? 'Lengkap' : 'Krusial'}_PAI_SMKN_Karangpucung_${new Date().toISOString().slice(0, 10)}.json`
      );
      setLastBackupInfo({
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        format: 'JSON',
        count: totalRecords,
      });
      setStatus({
        type: 'success',
        text: `Cadangan data JSON berhasil diunduh (${totalRecords} baris dari ${selectedSheetKeys.length} modul).`,
      });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal mengunduh backup JSON.') });
    } finally {
      setDownloadingBackup(null);
    }
  }

  async function handleBackupCsv() {
    if (selectedSheetKeys.length === 0) {
      setStatus({ type: 'error', text: 'Pilih minimal satu kategori data krusial sebelum mengunduh cadangan CSV.' });
      return;
    }
    setStatus(null);
    setDownloadingBackup('csv');
    try {
      const data = await fetchMergedBackupSnapshot();
      const filteredSheets = buildFilteredBackupSheets(data.sheets);
      const totalRecords = Object.values(filteredSheets).reduce((sum, rows) => sum + rows.length, 0);
      exportBackupSheetsToCsv(
        filteredSheets,
        `Backup_Data_Krusial_PAI_SMKN_Karangpucung_${new Date().toISOString().slice(0, 10)}.csv`
      );
      setLastBackupInfo({
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        format: 'CSV',
        count: totalRecords,
      });
      setStatus({
        type: 'success',
        text: `Cadangan data CSV berhasil diunduh (${totalRecords} baris dari ${selectedSheetKeys.length} modul).`,
      });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal mengunduh backup CSV.') });
    } finally {
      setDownloadingBackup(null);
    }
  }

  async function handleBackupExcel() {
    if (selectedSheetKeys.length === 0) {
      setStatus({ type: 'error', text: 'Pilih minimal satu kategori data krusial sebelum mengunduh cadangan Excel.' });
      return;
    }
    setStatus(null);
    setDownloadingBackup('xlsx');
    try {
      const data = await fetchMergedBackupSnapshot();
      const filteredSheets = buildFilteredBackupSheets(data.sheets);
      const totalRecords = Object.values(filteredSheets).reduce((sum, rows) => sum + rows.length, 0);
      await exportAllSheetsToExcel(filteredSheets);
      setLastBackupInfo({
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        format: 'XLSX',
        count: totalRecords,
      });
      setStatus({
        type: 'success',
        text: `Backup Excel (${selectedSheetKeys.length} Sheet, ${totalRecords} baris) berhasil diunduh.`,
      });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal membuat backup Excel.') });
    } finally {
      setDownloadingBackup(null);
    }
  }

  async function handleDownloadSingleModuleBackup(sheetKey: string, format: 'json' | 'csv') {
    setStatus(null);
    setDownloadingBackup(`${sheetKey}:${format}`);
    try {
      const data = backupSnapshot || (await fetchMergedBackupSnapshot());
      const rows = Array.isArray(data.sheets[sheetKey]) ? data.sheets[sheetKey] : [];
      if (format === 'json') {
        exportBackupJsonFile(
          {
            exportedAt: new Date().toISOString(),
            app: data.app,
            backupScope: `Modul ${BACKUP_SHEET_LABELS[sheetKey] || sheetKey}`,
            totalRecords: rows.length,
            sheets: { [sheetKey]: rows },
          },
          `Backup_${sheetKey}_PAI_${new Date().toISOString().slice(0, 10)}.json`
        );
      } else {
        exportSingleBackupSheetToCsv(sheetKey, rows);
      }
      setStatus({
        type: 'success',
        text: `Salinan ${BACKUP_SHEET_LABELS[sheetKey] || sheetKey} (${rows.length} data) berhasil diunduh dalam format ${format.toUpperCase()}.`,
      });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'Gagal mengunduh salinan modul.') });
    } finally {
      setDownloadingBackup(null);
    }
  }

  async function handleRestoreJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus(null);
    setRestoringBackup(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const restoredCount = await restoreBackupData(currentUser, parsed.sheets);
      onSettingsUpdated();
      await loadBackupPreview();
      setStatus({ type: 'success', text: `Database berhasil dipulihkan (${restoredCount} baris data).` });
    } catch (err: any) {
      setStatus({ type: 'error', text: extractDisplayError(err, 'File backup JSON tidak valid.') });
    } finally {
      setRestoringBackup(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  }

  return (
    <div className="space-y-6">
      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#CBE3D0] bg-white p-1.5 w-fit">
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'users'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#365441] hover:bg-[#EAF5EC] hover:text-[#14532D]'
              }`}
            >
              Akun Guru &amp; Hak Akses
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('school')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'school'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#365441] hover:bg-[#EAF5EC] hover:text-[#14532D]'
              }`}
            >
              Data Sekolah &amp; Tahun Pelajaran
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'backup'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#365441] hover:bg-[#EAF5EC] hover:text-[#14532D]'
              }`}
            >
              Backup Data &amp; Restore
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'profile'
              ? 'bg-[#14532D] text-white'
              : 'text-[#365441] hover:bg-[#EAF5EC] hover:text-[#14532D]'
          }`}
        >
          Profil &amp; Keamanan Login Saya
        </button>
      </div>

      {status && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            status.type === 'success'
              ? 'border-[#86EFAC] bg-[#F3FAF4] text-[#14532D]'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {status.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            )}
            <span>{status.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatus(null)}
            className="rounded p-1 opacity-70 hover:opacity-100"
            aria-label="Tutup pemberitahuan"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TAB: USERS & RBAC */}
      {isAdmin && activeTab === 'users' && (
        <div className="space-y-5">
          {/* Header & Primary Action */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                <Users className="h-4 w-4" />
                <span>Manajemen User &amp; Akses Login</span>
              </div>
              <h3 className="text-base font-bold text-[#0F2417]">
                Tambah, Edit, dan Kelola Akun Login Guru PAI &amp; Admin
              </h3>
              <p className="text-xs text-[#4A6B56] max-w-3xl">
                Administrator dapat membuat akun login Email &amp; Kata Sandi secara langsung, melakukan pra-registrasi akun Google guru, serta mengubah nama, NIP, peran, status aktif, atau mengirim tautan reset kata sandi.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={loadAdminData}
                disabled={loadingAdminData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#14532D] hover:bg-[#F3FAF4] disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingAdminData ? 'animate-spin' : ''}`} />
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => openAddModal(hasSupabaseSession ? 'password' : 'local_username')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#166534] whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4" />
                Tambah Akun
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-xl border border-[#CBE3D0] bg-white p-4">
              <p className="text-xs font-medium text-[#4A6B56]">Total Akun Terdaftar</p>
              <p className="mt-1 text-2xl font-bold text-[#14532D] font-mono-num">{users.length}</p>
            </div>
            <div className="rounded-xl border border-[#CBE3D0] bg-white p-4">
              <p className="text-xs font-medium text-[#4A6B56]">Akun Login Aktif</p>
              <p className="mt-1 text-2xl font-bold text-[#15803D] font-mono-num">{activeUsersCount}</p>
            </div>
            <div className="rounded-xl border border-[#CBE3D0] bg-white p-4">
              <p className="text-xs font-medium text-[#4A6B56]">Administrator</p>
              <p className="mt-1 text-2xl font-bold text-[#14532D] font-mono-num">{adminUsersCount}</p>
            </div>
            <div className="rounded-xl border border-[#CBE3D0] bg-white p-4">
              <p className="text-xs font-medium text-[#4A6B56]">Pra-Daftar Google</p>
              <p className="mt-1 text-2xl font-bold text-[#166534] font-mono-num">{invites.length}</p>
            </div>
          </div>

          {/* Newly Created Credentials Helper Card */}
          {createdCredentials && (
            <div className="rounded-xl border border-[#86EFAC] bg-[#F3FAF4] p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#15803D]" />
                  <h4 className="text-sm font-bold text-[#14532D]">
                    Kredensial Login Baru untuk {createdCredentials.nama}
                  </h4>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCreatedCredentials}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedCreds ? 'Tersalin!' : 'Salin Kredensial'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreatedCredentials(null)}
                    className="rounded-lg p-1 text-[#4A6B56] hover:bg-white hover:text-[#14532D]"
                    aria-label="Tutup kredensial"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2">
                  <span className="text-[#4A6B56] block text-[11px]">Username / Email Login</span>
                  <span className="font-semibold font-mono-num text-[#0F2417] break-all">
                    {createdCredentials.loginId}
                  </span>
                </div>
                <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2">
                  <span className="text-[#4A6B56] block text-[11px]">Kata Sandi Awal</span>
                  <span className="font-semibold font-mono-num text-[#14532D]">
                    {createdCredentials.password}
                  </span>
                </div>
                <div className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2">
                  <span className="text-[#4A6B56] block text-[11px]">Peran &amp; Status</span>
                  <span className="font-semibold text-[#0F2417]">
                    {createdCredentials.role} · {createdCredentials.sourceLabel}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Search & Filter Toolbar */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5D8269]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama lengkap, email login, atau NIP/NUPTK..."
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] pl-9 pr-3 py-2 text-xs text-[#0F2417] placeholder:text-[#7D9C86] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | 'admin' | 'guru')}
                aria-label="Filter peran"
                className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#1E462B] focus:border-[#15803D] focus:outline-none"
              >
                <option value="all">Semua Peran</option>
                <option value="guru">Guru PAI</option>
                <option value="admin">Administrator</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                aria-label="Filter status"
                className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-medium text-[#1E462B] focus:border-[#15803D] focus:outline-none"
              >
                <option value="all">Semua Status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
          </div>

          {/* Registered Users Table */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white overflow-hidden">
            <div className="border-b border-[#DCEBE0] px-5 py-4 flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-[#14532D]">
                Daftar User Login Terdaftar ({filteredUsers.length})
              </h3>
              <span className="text-[11px] text-[#4A6B56]">
                Klik <strong>Edit</strong> untuk mengubah profil, peran, status login, atau kirim reset sandi
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#CBE3D0] bg-[#14532D] text-white">
                    <th className="px-4 py-3 font-semibold">Nama Lengkap</th>
                    <th className="px-4 py-3 font-semibold">Email / User Login</th>
                    <th className="px-4 py-3 font-semibold">NIP / NUPTK</th>
                    <th className="px-4 py-3 font-semibold">Peran</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Kelola &amp; Edit User</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7F2EA]">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#4A6B56]">
                        Tidak ada akun yang cocok dengan filter pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const isSelf = u.id === currentUser.id;
                      const isLocal = u.authSource === 'local' || !hasCloudAuth;
                      const loginLabel = isLocal ? u.username : u.email || u.username;
                      return (
                        <tr key={u.id} className="hover:bg-[#F3FAF4]/70 transition-colors">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#0F2417]">{u.nama_lengkap}</div>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="text-[10px] font-medium text-[#4A6B56]">
                                {isLocal
                                  ? 'Akun Username/Sandi'
                                  : u.authSource === 'supabase'
                                  ? 'Akun Supabase Cloud'
                                  : 'Akun Google/Cloud'}
                              </span>
                              {isSelf && (
                                <span className="text-[10px] font-semibold text-[#15803D]">
                                  · Akun Sedang Login
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono-num text-[#365441]">
                            <div>{loginLabel}</div>
                            {isLocal && u.email && (
                              <div className="text-[11px] text-[#5D8269]">{u.email}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono-num text-[#365441]">{u.nip || '-'}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                                u.role === 'admin'
                                  ? 'bg-[#DCFCE7] text-[#14532D]'
                                  : 'bg-[#F3FAF4] text-[#365441]'
                              }`}
                            >
                              {u.role === 'admin' ? 'Admin' : 'Guru PAI'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`font-semibold ${
                                u.aktif ? 'text-[#15803D]' : 'text-red-600'
                              }`}
                            >
                              {u.aktif ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditUserModal(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#15803D] bg-[#F3FAF4] px-2.5 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#DCFCE7] whitespace-nowrap"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>

                              {!isSelf && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleUserRole(u)}
                                    title="Ubah Peran Admin/Guru"
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1E462B] hover:bg-[#F3FAF4] whitespace-nowrap"
                                  >
                                    <Shield className="h-3 w-3" />
                                    {u.role === 'admin' ? 'Jadikan Guru' : 'Jadikan Admin'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleUserActive(u)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1E462B] hover:bg-[#F3FAF4] whitespace-nowrap"
                                  >
                                    {u.aktif ? (
                                      <UserX className="h-3 w-3 text-amber-600" />
                                    ) : (
                                      <UserCheck className="h-3 w-3 text-[#15803D]" />
                                    )}
                                    {u.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                                  </button>

                                  {!isLocal && (
                                    <button
                                      type="button"
                                      disabled={sendingResetForId === u.id}
                                      onClick={() => handleSendPasswordReset(loginLabel, u.id)}
                                      title="Kirim Email Reset Kata Sandi"
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1E462B] hover:bg-[#F3FAF4] disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <Send className="h-3 w-3 text-[#15803D]" />
                                      Reset Sandi
                                    </button>
                                  )}

                                  {confirmDeleteUserId === u.id ? (
                                    <div className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteUser(u)}
                                        className="text-[11px] font-bold text-red-700 hover:underline"
                                      >
                                        Ya, Hapus
                                      </button>
                                      <span className="text-red-300">|</span>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteUserId(null)}
                                        className="text-[11px] font-medium text-slate-600 hover:underline"
                                      >
                                        Batal
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteUserId(u.id)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                                      title="Hapus Akun"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      Hapus
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pending Google Invites Table */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white overflow-hidden">
            <div className="border-b border-[#DCEBE0] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#14532D]">
                  Pra-Registrasi Akun Google ({filteredInvites.length})
                </h3>
                <p className="text-[11px] text-[#4A6B56]">
                  Guru yang sudah didaftarkan email Google-nya di sini otomatis mendapatkan Nama, NIP, dan status aktif saat login pertama kali dengan Google.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openAddModal('google_invite')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#15803D] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#DCFCE7] whitespace-nowrap self-start sm:self-auto"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Pra-Daftar Email Google
              </button>
            </div>
            {filteredInvites.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-[#4A6B56]">
                Belum ada undangan pra-registrasi Google yang menunggu login pertama.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCEBE0] bg-[#F3FAF4] text-[#14532D]">
                      <th className="px-4 py-2.5 font-semibold">Nama Lengkap</th>
                      <th className="px-4 py-2.5 font-semibold">Email Google</th>
                      <th className="px-4 py-2.5 font-semibold">NIP / NUPTK</th>
                      <th className="px-4 py-2.5 font-semibold">Status Awal</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7F2EA]">
                    {filteredInvites.map((inv) => (
                      <tr key={inv.id} className="hover:bg-[#F3FAF4]/60">
                        <td className="px-4 py-2.5 font-semibold text-[#0F2417]">{inv.nama_lengkap}</td>
                        <td className="px-4 py-2.5 font-mono-num text-[#365441]">{inv.email}</td>
                        <td className="px-4 py-2.5 font-mono-num text-[#365441]">{inv.nip || '-'}</td>
                        <td className="px-4 py-2.5">
                          <span className={inv.aktif ? 'text-[#15803D] font-semibold' : 'text-red-600 font-semibold'}>
                            {inv.aktif ? 'Aktif' : 'Diblokir'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditInviteModal(inv)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#15803D] bg-[#F3FAF4] px-2.5 py-1 text-xs font-semibold text-[#14532D] hover:bg-[#DCFCE7]"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            {confirmDeleteInviteId === inv.id ? (
                              <div className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteInvite(inv)}
                                  className="text-[11px] font-bold text-red-700 hover:underline"
                                >
                                  Hapus
                                </button>
                                <span className="text-red-300">|</span>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteInviteId(null)}
                                  className="text-[11px] text-slate-600 hover:underline"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteInviteId(inv.id)}
                                className="rounded-lg p-1.5 text-[#5D8269] hover:bg-red-50 hover:text-red-700"
                                title="Hapus Undangan"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: SCHOOL SETTINGS */}
      {isAdmin && activeTab === 'school' && pengaturan && (
        <form onSubmit={handleSaveSchoolSettings} className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4">
          <div className="border-b border-[#DCEBE0] pb-3">
            <h3 className="text-base font-bold text-[#14532D]">Pengaturan Satuan Pendidikan &amp; Tahun Pelajaran</h3>
            <p className="text-xs text-[#4A6B56] mt-0.5">
              Data ini disimpan di database cloud dan digunakan pada kop surat cetak resmi, ekspor PDF/Word/Excel, serta dashboard seluruh guru.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nama Sekolah</label>
              <input
                type="text"
                value={pengaturan.nama_sekolah || ''}
                onChange={(e) => setPengaturan({ ...pengaturan, nama_sekolah: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">NPSN</label>
              <input
                type="text"
                value={pengaturan.npsn || ''}
                onChange={(e) => setPengaturan({ ...pengaturan, npsn: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nama Kepala Sekolah</label>
              <input
                type="text"
                value={pengaturan.kepala_sekolah || ''}
                onChange={(e) => setPengaturan({ ...pengaturan, kepala_sekolah: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIP Kepala Sekolah</label>
              <input
                type="text"
                value={pengaturan.nip_kepala_sekolah || ''}
                onChange={(e) => setPengaturan({ ...pengaturan, nip_kepala_sekolah: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Tahun Pelajaran Aktif</label>
              <select
                value={pengaturan.tahun_pelajaran_aktif || '2026/2027'}
                onChange={(e) => setPengaturan({ ...pengaturan, tahun_pelajaran_aktif: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                {TAHUN_PELAJARAN_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Semester Aktif</label>
              <select
                value={pengaturan.semester_aktif || 'Ganjil'}
                onChange={(e) => setPengaturan({ ...pengaturan, semester_aktif: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              >
                {SEMESTER_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Alamat Lengkap Sekolah</label>
              <input
                type="text"
                value={pengaturan.alamat_sekolah || ''}
                onChange={(e) => setPengaturan({ ...pengaturan, alamat_sekolah: e.target.value })}
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="rounded-lg bg-[#15803D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap"
            >
              Simpan Pengaturan Sekolah
            </button>
          </div>
        </form>
      )}

      {/* TAB: BACKUP & RESTORE */}
      {isAdmin && activeTab === 'backup' && (
        <div className="space-y-5">
          {/* Header & Primary Download Actions */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-[#DCEBE0] pb-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                  <Database className="h-4 w-4" />
                  <span>Cadangan Data Krusial &amp; Pemulihan Sistem</span>
                </div>
                <h3 className="text-base font-bold text-[#14532D]">
                  Backup Data Sekolah, Siswa, Nilai &amp; Perangkat Ajar (JSON / CSV)
                </h3>
                <p className="text-xs text-[#4A6B56] max-w-3xl">
                  Pilih kelompok data krusial yang ingin dicadangkan, lalu unduh salinan dalam format <strong>JSON</strong> (terstruktur &amp; kompatibel untuk pemulihan) atau <strong>CSV</strong> (siap dibuka di Excel/Spreadsheet).
                </p>
              </div>
              <button
                type="button"
                onClick={loadBackupPreview}
                disabled={loadingBackupPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3.5 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#F3FAF4] disabled:opacity-60 whitespace-nowrap self-start"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingBackupPreview ? 'animate-spin' : ''}`} />
                {loadingBackupPreview ? 'Menghitung...' : 'Segarkan Ringkasan'}
              </button>
            </div>

            {/* KPI Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                <p className="text-[11px] font-medium text-[#4A6B56]">Kategori Terpilih</p>
                <p className="mt-1 text-xl font-bold text-[#14532D] font-mono-num">
                  {selectedBackupGroups.length} / {BACKUP_DATA_GROUPS.length}
                </p>
              </div>
              <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                <p className="text-[11px] font-medium text-[#4A6B56]">Modul Data Tercakup</p>
                <p className="mt-1 text-xl font-bold text-[#15803D] font-mono-num">{selectedSheetKeys.length} Modul</p>
              </div>
              <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                <p className="text-[11px] font-medium text-[#4A6B56]">Total Baris Siap Backup</p>
                <p className="mt-1 text-xl font-bold text-[#14532D] font-mono-num">
                  {loadingBackupPreview ? '...' : selectedBackupRecordCount}
                </p>
              </div>
              <div className="rounded-xl border border-[#CBE3D0] bg-[#F7FCF8] p-3.5">
                <p className="text-[11px] font-medium text-[#4A6B56]">Backup Terakhir (Sesi Ini)</p>
                <p className="mt-1 text-sm font-bold text-[#166534]">
                  {lastBackupInfo ? `${lastBackupInfo.format} · ${lastBackupInfo.time}` : 'Belum Diunduh'}
                </p>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1E462B]">Pilih Kategori Data Krusial:</span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedBackupGroups(BACKUP_DATA_GROUPS.filter((g) => g.crucialCore).map((g) => g.id))
                  }
                  className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-[11px] font-semibold text-[#14532D] hover:bg-[#DCFCE7] whitespace-nowrap"
                >
                  Hanya Data Krusial Inti
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBackupGroups(BACKUP_DATA_GROUPS.map((g) => g.id))}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#14532D] hover:bg-[#F3FAF4] whitespace-nowrap"
                >
                  Pilih Semua ({BACKUP_DATA_GROUPS.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBackupGroups([])}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-[11px] font-medium text-[#4A6B56] hover:bg-[#F3FAF4] whitespace-nowrap"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            {/* Category Checklist Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {BACKUP_DATA_GROUPS.map((group) => {
                const checked = selectedBackupGroups.includes(group.id);
                const groupCount = backupSnapshot
                  ? group.sheets.reduce(
                      (sum, key) =>
                        sum + (Array.isArray(backupSnapshot.sheets[key]) ? backupSnapshot.sheets[key].length : 0),
                      0
                    )
                  : null;
                return (
                  <label
                    key={group.id}
                    className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#15803D] bg-[#F3FAF4]'
                        : 'border-[#DCEBE0] bg-white hover:border-[#CBE3D0]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBackupGroup(group.id)}
                      className="mt-0.5 h-4 w-4 accent-[#15803D] rounded shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F2417]">{group.label}</span>
                        {group.crucialCore && (
                          <span className="rounded bg-[#DCFCE7] px-1.5 py-0.5 text-[10px] font-semibold text-[#14532D] shrink-0">
                            Krusial
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#4A6B56] leading-relaxed">{group.description}</p>
                      <p className="text-[11px] font-mono-num font-semibold text-[#15803D]">
                        {group.sheets.length} modul · {groupCount === null ? '...' : `${groupCount} baris`}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            {/* Primary Download & Restore Buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#DCEBE0]">
              <button
                type="button"
                disabled={Boolean(downloadingBackup)}
                onClick={handleBackupJson}
                className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
              >
                <FileJson className="h-4 w-4" />
                {downloadingBackup === 'json' ? 'Menyiapkan JSON...' : 'Unduh Backup JSON'}
              </button>
              <button
                type="button"
                disabled={Boolean(downloadingBackup)}
                onClick={handleBackupCsv}
                className="inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F3D20] disabled:opacity-60 whitespace-nowrap"
              >
                <FileText className="h-4 w-4" />
                {downloadingBackup === 'csv' ? 'Menyiapkan CSV...' : 'Unduh Backup CSV'}
              </button>
              <button
                type="button"
                disabled={Boolean(downloadingBackup)}
                onClick={handleBackupExcel}
                className="inline-flex items-center gap-2 rounded-lg border border-[#CBE3D0] bg-white px-4 py-2.5 text-xs font-semibold text-[#14532D] hover:bg-[#F3FAF4] disabled:opacity-60 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-4 w-4 text-[#15803D]" />
                {downloadingBackup === 'xlsx' ? 'Menyiapkan Excel...' : 'Unduh Backup Excel (.xlsx)'}
              </button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json"
                onChange={handleRestoreJson}
                className="hidden"
              />
              <div
                className="relative inline-flex items-center gap-1.5 sm:ml-auto"
                onMouseEnter={() => setShowRestoreTooltip(true)}
                onMouseLeave={() => setShowRestoreTooltip(false)}
              >
                <button
                  type="button"
                  disabled={restoringBackup}
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#CBE3D0] bg-white px-4 py-2.5 text-xs font-semibold text-[#14532D] hover:bg-[#F3FAF4] disabled:opacity-60 whitespace-nowrap"
                >
                  <Upload className={`h-4 w-4 text-amber-700 ${restoringBackup ? 'animate-pulse' : ''}`} />
                  {restoringBackup ? 'Memulihkan Data...' : 'Pulihkan dari File JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRestoreTooltip((prev) => !prev)}
                  aria-label="Info cepat cara restore file JSON"
                  title="Lihat syarat & info cepat restore data"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] text-[#15803D] hover:bg-[#DCFCE7] transition-colors"
                >
                  <HelpCircle className="h-4 w-4" />
                </button>
                {showRestoreTooltip && (
                  <div
                    role="tooltip"
                    className="absolute right-0 bottom-full mb-2 z-30 w-80 rounded-xl border border-[#86EFAC] bg-[#0F2417] p-3.5 text-[11px] text-green-50 shadow-lg"
                  >
                    <p className="font-bold text-[#86EFAC] mb-1">Tips Cepat Restore Data</p>
                    <ul className="space-y-1 list-disc pl-4 leading-relaxed">
                      <li>Pilih file berformat <strong>.json</strong> hasil dari tombol <em>Unduh Backup JSON</em> (lengkap maupun per modul).</li>
                      <li>File <strong>CSV / Excel</strong> hanya untuk arsip spreadsheet, bukan untuk restore sistem.</li>
                      <li>Data dipulihkan secara aman tanpa menimpa akun pengguna atau pengaturan sekolah yang aktif.</li>
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Dedicated Restore Guide Module */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setShowRestoreGuide((prev) => !prev)}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 bg-[#F3FAF4] hover:bg-[#EAF5EC] transition-colors text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#14532D] text-white">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-[#14532D]">
                    Panduan Langkah-Langkah Restore (Pemulihan Data)
                  </h4>
                  <p className="text-[11px] text-[#4A6B56]">
                    Ikuti 4 langkah praktis berikut untuk memulihkan data administrasi dari file cadangan dengan aman.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] shrink-0">
                {showRestoreGuide ? (
                  <>
                    Tutup <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Buka Panduan <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </span>
            </button>

            {showRestoreGuide && (
              <div className="p-5 space-y-4 border-t border-[#DCEBE0]">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="rounded-xl border border-[#DCEBE0] bg-[#F7FCF8] p-4 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#14532D] text-xs font-bold text-white font-mono-num">
                        1
                      </span>
                      <h5 className="text-xs font-bold text-[#0F2417]">Siapkan File Cadangan .JSON</h5>
                    </div>
                    <p className="text-[11px] text-[#4A6B56] leading-relaxed">
                      Gunakan file cadangan berekstensi <strong>.json</strong> dari tombol <strong>Unduh Backup JSON</strong> (baik arsip lengkap maupun cadangan per modul). File CSV/Excel hanya untuk pembacaan di spreadsheet.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#DCEBE0] bg-[#F7FCF8] p-4 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#14532D] text-xs font-bold text-white font-mono-num">
                        2
                      </span>
                      <h5 className="text-xs font-bold text-[#0F2417]">Simpan Cadangan Kondisi Terbaru</h5>
                    </div>
                    <p className="text-[11px] text-[#4A6B56] leading-relaxed">
                      Sebelum memulihkan arsip lama, unduh terlebih dahulu <strong>Backup JSON</strong> terbaru sebagai titik pengaman agar perubahan terakhir tetap tersimpan.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#DCEBE0] bg-[#F7FCF8] p-4 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#14532D] text-xs font-bold text-white font-mono-num">
                        3
                      </span>
                      <h5 className="text-xs font-bold text-[#0F2417]">Unggah via Pulihkan File JSON</h5>
                    </div>
                    <p className="text-[11px] text-[#4A6B56] leading-relaxed">
                      Klik tombol <strong>Pulihkan dari File JSON</strong> di atas lalu pilih file cadangan Anda. Sistem otomatis memvalidasi struktur data dan memulihkan setiap modul yang tersedia.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#DCEBE0] bg-[#F7FCF8] p-4 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#14532D] text-xs font-bold text-white font-mono-num">
                        4
                      </span>
                      <h5 className="text-xs font-bold text-[#0F2417]">Verifikasi Jumlah &amp; Isi Data</h5>
                    </div>
                    <p className="text-[11px] text-[#4A6B56] leading-relaxed">
                      Setelah notifikasi sukses muncul, periksa angka ringkasan di atas lalu buka modul terkait (Data Siswa, Nilai, Bank Soal) untuk memastikan seluruh data sudah tampil.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                  <div className="flex items-start gap-2.5 rounded-xl border border-[#CBE3D0] bg-[#F3FAF4] p-3.5 text-[#1E462B]">
                    <Info className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-[#14532D] block">Mode Pemulihan Aman (Non-Destruktif)</span>
                      <span>
                        Data dari file cadangan ditambahkan kembali dengan ID unik baru sehingga tidak menghapus catatan aktif yang sedang berjalan. Jika ada data ganda setelah restore, Anda dapat membersihkannya langsung dari tabel modul.
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900">
                    <Shield className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">Akun &amp; Pengaturan Sekolah Dilindungi</span>
                      <span>
                        Saat restore otomatis, data <strong>Akun Pengguna (USERS)</strong> dan <strong>Pengaturan Sekolah</strong> tidak ditimpa demi menjaga keamanan sesi login Administrator. Perbarui keduanya secara manual di tab masing-masing bila diperlukan.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Per-Module Granular Backup Table */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white overflow-hidden">
            <div className="border-b border-[#DCEBE0] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#14532D]">
                  Unduh Cadangan Per Modul ({selectedSheetKeys.length} Modul Terpilih)
                </h4>
                <p className="text-[11px] text-[#4A6B56]">
                  Unduh salinan tabel tertentu (misalnya Data Siswa, Pengolahan Nilai, atau Bank Soal) dalam format CSV siap olah atau JSON.
                </p>
              </div>
            </div>
            {selectedSheetKeys.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#4A6B56]">
                Belum ada kategori data yang dipilih. Centang minimal satu kategori di atas.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#CBE3D0] bg-[#14532D] text-white">
                      <th className="px-4 py-2.5 font-semibold">Modul Data</th>
                      <th className="px-4 py-2.5 font-semibold">Kode Tabel</th>
                      <th className="px-4 py-2.5 font-semibold">Jumlah Baris</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Unduh Cadangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7F2EA]">
                    {selectedSheetKeys.map((sheetKey) => {
                      const count = Array.isArray(backupSnapshot?.sheets?.[sheetKey])
                        ? backupSnapshot!.sheets[sheetKey].length
                        : 0;
                      return (
                        <tr key={sheetKey} className="hover:bg-[#F3FAF4]/70">
                          <td className="px-4 py-2.5 font-semibold text-[#0F2417]">
                            {BACKUP_SHEET_LABELS[sheetKey] || sheetKey}
                          </td>
                          <td className="px-4 py-2.5 font-mono-num text-[#4A6B56]">{sheetKey}</td>
                          <td className="px-4 py-2.5 font-mono-num font-semibold text-[#15803D]">
                            {loadingBackupPreview ? '...' : `${count} data`}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={Boolean(downloadingBackup)}
                                onClick={() => handleDownloadSingleModuleBackup(sheetKey, 'json')}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#F3FAF4] disabled:opacity-60"
                              >
                                <Download className="h-3 w-3 text-[#15803D]" />
                                JSON
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(downloadingBackup)}
                                onClick={() => handleDownloadSingleModuleBackup(sheetKey, 'csv')}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#15803D] bg-[#F3FAF4] px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#DCFCE7] disabled:opacity-60"
                              >
                                <Download className="h-3 w-3 text-[#15803D]" />
                                CSV
                              </button>
                            </div>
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

      {/* TAB: OWN PROFILE & SECURITY */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveOwnProfile} className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#DCEBE0] pb-3">
              <div className="flex items-center gap-2">
                <UserCog className="h-4 w-4 text-[#15803D]" />
                <h3 className="text-base font-bold text-[#14532D]">Profil Akun Saya</h3>
              </div>
              <span className="rounded-md bg-[#F3FAF4] border border-[#CBE3D0] px-2.5 py-1 text-[11px] font-semibold text-[#14532D]">
                {!hasCloudAuth || currentUser.authSource === 'local'
                  ? 'Username & Kata Sandi'
                  : hasSupabaseSession
                  ? 'Supabase Cloud'
                  : hasGoogleProvider && hasPasswordProvider
                  ? 'Google + Email/Sandi'
                  : hasGoogleProvider
                  ? 'Akun Google'
                  : 'Email & Kata Sandi'}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                {!hasCloudAuth || currentUser.authSource === 'local'
                  ? 'Username Login'
                  : 'Email Login Terverifikasi'}
              </label>
              <input
                type="text"
                disabled
                value={
                  !hasCloudAuth || currentUser.authSource === 'local'
                    ? currentUser.username
                    : currentUser.email || currentUser.username
                }
                className="w-full rounded-lg border border-[#DCEBE0] bg-[#F3FAF4] px-3 py-2 text-xs text-[#4A6B56]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nama Lengkap &amp; Gelar</label>
              <input
                type="text"
                required
                maxLength={160}
                value={profileNama}
                onChange={(e) => setProfileNama(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIP / NUPTK</label>
              <input
                type="text"
                maxLength={64}
                value={profileNip}
                onChange={(e) => setProfileNip(e.target.value)}
                placeholder="Contoh: 198705142019031004"
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
          </form>

          <form onSubmit={handleSaveOwnPassword} className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#DCEBE0] pb-3">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#15803D]" />
                <h3 className="text-base font-bold text-[#14532D]">
                  {hasPasswordProvider ? 'Ubah Kata Sandi Login' : 'Atur Kata Sandi Login Cadangan'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowOwnPass((p) => !p)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] hover:underline"
              >
                {showOwnPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showOwnPass ? 'Sembunyikan' : 'Tampilkan'}
              </button>
            </div>

            <p className="text-xs text-[#4A6B56]">
              {!hasCloudAuth || currentUser.authSource === 'local'
                ? 'Perbarui kata sandi yang digunakan saat masuk menggunakan Username & Kata Sandi.'
                : hasSupabaseSession
                ? 'Perbarui kata sandi yang digunakan saat masuk menggunakan Email & Kata Sandi Supabase.'
                : hasPasswordProvider
                ? 'Perbarui kata sandi yang digunakan saat masuk dengan Email & Kata Sandi.'
                : 'Akun Anda saat ini menggunakan login Google. Anda dapat menambahkan kata sandi agar juga bisa masuk memakai Email & Kata Sandi.'}
            </p>

            {!hasSupabaseSession && hasPasswordProvider && (
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kata Sandi Saat Ini</label>
                <input
                  type={showOwnPass ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Masukkan kata sandi saat ini"
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kata Sandi Baru</label>
              <input
                type={showOwnPass ? 'text' : 'password'}
                value={newOwnPassword}
                onChange={(e) => setNewOwnPassword(e.target.value)}
                placeholder={!hasCloudAuth || currentUser.authSource === 'local' ? 'Minimal 6 karakter' : 'Minimal 8 karakter'}
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Konfirmasi Kata Sandi Baru</label>
              <input
                type={showOwnPass ? 'text' : 'password'}
                value={confirmOwnPassword}
                onChange={(e) => setConfirmOwnPassword(e.target.value)}
                placeholder="Ulangi kata sandi baru"
                className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={savingOwnPassword}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {savingOwnPassword
                  ? 'Menyimpan...'
                  : hasPasswordProvider
                  ? 'Simpan Kata Sandi Baru'
                  : 'Tambahkan Kata Sandi Login'}
              </button>
              {hasCloudAuth && currentUser.authSource !== 'local' && currentUser.email && (
                <button
                  type="button"
                  disabled={sendingResetForId === currentUser.id}
                  onClick={() => handleSendPasswordReset(currentUser.email || currentUser.username, currentUser.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#14532D] hover:bg-[#F3FAF4] disabled:opacity-60 whitespace-nowrap"
                >
                  <Mail className="h-3.5 w-3.5 text-[#15803D]" />
                  Kirim Link Reset via Email
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* MODAL: TAMBAH AKUN LOGIN */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#052E16]/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-[#CBE3D0] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#DCEBE0] bg-[#F3FAF4] px-6 py-4">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-[#15803D]" />
                <h3 className="text-sm font-bold text-[#14532D]">Tambah Akun Login Baru</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1 text-[#4A6B56] hover:bg-white hover:text-[#14532D]"
                aria-label="Tutup modal tambah akun"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddUserSubmit} className="p-6 space-y-4">
              {hasCloudAuth && (
                <div className={`grid gap-1.5 rounded-xl bg-[#EAF5EC] p-1 ${hasSupabaseSession ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {!hasSupabaseSession && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddMode('local_username');
                        setAddError('');
                      }}
                      className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                        addMode === 'local_username'
                          ? 'bg-white text-[#14532D] shadow-xs'
                          : 'text-[#365441] hover:text-[#14532D]'
                      }`}
                    >
                      Username &amp; Sandi
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode('password');
                      setAddError('');
                    }}
                    className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                      addMode === 'password'
                        ? 'bg-white text-[#14532D] shadow-xs'
                        : 'text-[#365441] hover:text-[#14532D]'
                    }`}
                  >
                    {hasSupabaseSession ? 'Email Supabase' : 'Email Firebase'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode('google_invite');
                      setAddError('');
                    }}
                    className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                      addMode === 'google_invite'
                        ? 'bg-white text-[#14532D] shadow-xs'
                        : 'text-[#365441] hover:text-[#14532D]'
                    }`}
                  >
                    {hasSupabaseSession ? 'Pra-Daftar Email' : 'Pra-Daftar Google'}
                  </button>
                </div>
              )}

              {addError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {addError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  Nama Lengkap &amp; Gelar <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={addNama}
                  onChange={(e) => setAddNama(e.target.value)}
                  placeholder="Contoh: Siti Aminah, S.Pd.I"
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              {addMode === 'local_username' && (
                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                    Username Login <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={addUsername}
                    onChange={(e) => setAddUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                    placeholder="Contoh: siti_aminah atau guru1"
                    className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#4A6B56]">
                    Digunakan pada halaman login utama (tanpa spasi, huruf kecil/angka/underscore).
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  {addMode === 'local_username'
                    ? 'Email (Opsional)'
                    : addMode === 'password'
                    ? 'Email Login'
                    : 'Email Akun Google Guru'}{' '}
                  {addMode !== 'local_username' && <span className="text-red-600">*</span>}
                </label>
                <input
                  type="email"
                  required={addMode !== 'local_username'}
                  maxLength={200}
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  placeholder="guru@smknkarangpucung.sch.id"
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              {addMode !== 'google_invite' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#1E462B]">
                      Kata Sandi Awal <span className="text-red-600">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setAddPassword(generateSecurePassword(10))}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] hover:underline"
                    >
                      <Sparkles className="h-3 w-3" />
                      Acak Sandi Kuat
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={addShowPassword ? 'text' : 'password'}
                      required
                      minLength={addMode === 'local_username' ? 6 : 8}
                      value={addPassword}
                      onChange={(e) => setAddPassword(e.target.value)}
                      placeholder={addMode === 'local_username' ? 'Minimal 6 karakter' : 'Minimal 8 karakter'}
                      className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] pl-3 pr-9 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setAddShowPassword((prev) => !prev)}
                      aria-label={addShowPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#5D8269] hover:text-[#14532D]"
                    >
                      {addShowPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-[#4A6B56]">
                    {addMode === 'local_username'
                      ? 'Akun dapat langsung dipakai login di menu login utama tanpa perlu verifikasi email.'
                      : 'Email verifikasi akan dikirim otomatis ke alamat email user saat akun dibuat.'}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIP / NUPTK</label>
                  <input
                    type="text"
                    maxLength={64}
                    value={addNip}
                    onChange={(e) => setAddNip(e.target.value)}
                    placeholder="Opsional"
                    className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                  />
                </div>

                {addMode !== 'google_invite' ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">Peran Akses</label>
                    <select
                      value={addRole}
                      onChange={(e) => setAddRole(e.target.value as 'guru' | 'admin')}
                      className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    >
                      <option value="guru">Guru PAI</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">Peran Awal</label>
                    <input
                      type="text"
                      disabled
                      value="Guru PAI"
                      className="w-full rounded-lg border border-[#DCEBE0] bg-[#F3FAF4] px-3 py-2 text-xs text-[#4A6B56]"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-[#DCEBE0] bg-[#F3FAF4] px-3 py-2.5 text-xs text-[#1E462B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={addAktif}
                  onChange={(e) => setAddAktif(e.target.checked)}
                  className="h-4 w-4 accent-[#15803D] rounded"
                />
                <span>Aktifkan izin login segera setelah akun dibuat</span>
              </label>

              {addMode === 'google_invite' && (
                <p className="text-[11px] text-[#4A6B56] leading-relaxed">
                  Cocok untuk guru yang login memakai tombol <strong>Masuk dengan Akun Google</strong>. Setelah login pertama kali, peran dapat dinaikkan menjadi Administrator kapan saja lewat tombol Edit.
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#DCEBE0]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-4 py-2 text-xs font-semibold text-[#365441] hover:bg-[#F3FAF4]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingAdd}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {savingAdd
                    ? 'Memproses...'
                    : addMode === 'google_invite'
                    ? 'Simpan Pra-Registrasi'
                    : 'Buat Akun Login'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT AKUN TERDAFTAR */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#052E16]/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-[#CBE3D0] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#DCEBE0] bg-[#F3FAF4] px-6 py-4">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-[#15803D]" />
                <h3 className="text-sm font-bold text-[#14532D]">Edit Data &amp; Hak Akses Akun</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-lg p-1 text-[#4A6B56] hover:bg-white hover:text-[#14532D]"
                aria-label="Tutup modal edit akun"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditUser} className="p-6 space-y-4">
              {editError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {editError}
                </div>
              )}

              {editingUser.authSource === 'local' || !hasCloudAuth ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                      Username Login <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={50}
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                      className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">Email (Opsional)</label>
                    <input
                      type="email"
                      maxLength={200}
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">Email Login Terdaftar</label>
                  <input
                    type="email"
                    disabled
                    value={editingUser.email || editingUser.username}
                    className="w-full rounded-lg border border-[#DCEBE0] bg-[#F3FAF4] px-3 py-2 text-xs font-mono-num text-[#4A6B56]"
                  />
                  <p className="mt-1 text-[11px] text-[#5D8269]">
                    Email terikat pada identitas {editingUser.authSource === 'supabase' ? 'Supabase Auth' : 'Firebase Auth'}. Untuk mengganti sandi user, kirim tautan reset di bawah.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">
                  Nama Lengkap &amp; Gelar <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={editNama}
                  onChange={(e) => setEditNama(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIP / NUPTK</label>
                <input
                  type="text"
                  maxLength={64}
                  value={editNip}
                  onChange={(e) => setEditNip(e.target.value)}
                  placeholder="Contoh: 198705142019031004"
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">Peran Akses</label>
                  <select
                    disabled={editingUser.id === currentUser.id}
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as 'admin' | 'guru')}
                    className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] disabled:bg-[#F3FAF4] disabled:text-[#4A6B56] focus:border-[#15803D] focus:outline-none"
                  >
                    <option value="guru">Guru PAI</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">Status Akses Login</label>
                  <select
                    disabled={editingUser.id === currentUser.id}
                    value={editAktif ? 'aktif' : 'nonaktif'}
                    onChange={(e) => setEditAktif(e.target.value === 'aktif')}
                    className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] disabled:bg-[#F3FAF4] disabled:text-[#4A6B56] focus:border-[#15803D] focus:outline-none"
                  >
                    <option value="aktif">Aktif (Diizinkan Login)</option>
                    <option value="nonaktif">Nonaktif (Diblokir)</option>
                  </select>
                </div>
              </div>

              {editingUser.id === currentUser.id && (
                <p className="text-[11px] text-[#4A6B56]">
                  Peran dan status aktif akun yang sedang login dikunci agar Anda tidak kehilangan akses Administrator.
                </p>
              )}

              {editingUser.authSource === 'local' || !hasCloudAuth ? (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#1E462B]">
                      Kata Sandi Baru (Opsional)
                    </label>
                    <button
                      type="button"
                      onClick={() => setEditShowPassword((p) => !p)}
                      className="text-[11px] font-medium text-[#15803D] hover:underline"
                    >
                      {editShowPassword ? 'Sembunyikan' : 'Tampilkan'}
                    </button>
                  </div>
                  <input
                    type={editShowPassword ? 'text' : 'password'}
                    minLength={6}
                    value={editNewPassword}
                    onChange={(e) => setEditNewPassword(e.target.value)}
                    placeholder="Kosongkan jika tidak ingin mengganti kata sandi"
                    className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-[#DCEBE0] bg-[#F3FAF4] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-xs text-[#365441]">
                    <p className="font-semibold text-[#14532D]">Reset Kata Sandi Login</p>
                    <p className="text-[11px]">Kirim tautan ubah kata sandi ke email user ini.</p>
                  </div>
                  <button
                    type="button"
                    disabled={sendingResetForId === editingUser.id}
                    onClick={() =>
                      handleSendPasswordReset(editingUser.email || editingUser.username, editingUser.id)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#15803D] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#DCFCE7] disabled:opacity-60 whitespace-nowrap self-start sm:self-auto"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingResetForId === editingUser.id ? 'Mengirim...' : 'Kirim Reset Sandi'}
                  </button>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#DCEBE0]">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-4 py-2 text-xs font-semibold text-[#365441] hover:bg-[#F3FAF4]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT PRA-REGISTRASI GOOGLE */}
      {editingInvite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#052E16]/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#CBE3D0] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#DCEBE0] bg-[#F3FAF4] px-6 py-4">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-[#15803D]" />
                <h3 className="text-sm font-bold text-[#14532D]">Edit Pra-Registrasi Email Google</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingInvite(null)}
                className="rounded-lg p-1 text-[#4A6B56] hover:bg-white hover:text-[#14532D]"
                aria-label="Tutup modal edit undangan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditInvite} className="p-6 space-y-4">
              {editInviteError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {editInviteError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Email Google</label>
                <input
                  type="email"
                  required
                  value={editInviteEmail}
                  onChange={(e) => setEditInviteEmail(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nama Lengkap &amp; Gelar</label>
                <input
                  type="text"
                  required
                  value={editInviteNama}
                  onChange={(e) => setEditInviteNama(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIP / NUPTK</label>
                <input
                  type="text"
                  value={editInviteNip}
                  onChange={(e) => setEditInviteNip(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-[#F7FCF8] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-[#DCEBE0] bg-[#F3FAF4] px-3 py-2.5 text-xs text-[#1E462B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editInviteAktif}
                  onChange={(e) => setEditInviteAktif(e.target.checked)}
                  className="h-4 w-4 accent-[#15803D] rounded"
                />
                <span>Izinkan akun ini aktif saat login pertama</span>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#DCEBE0]">
                <button
                  type="button"
                  onClick={() => setEditingInvite(null)}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-4 py-2 text-xs font-semibold text-[#365441] hover:bg-[#F3FAF4]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingInviteEdit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingInviteEdit ? 'Menyimpan...' : 'Simpan Undangan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
