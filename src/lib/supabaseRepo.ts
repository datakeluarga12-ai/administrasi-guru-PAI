import { createClient, User as SupabaseAuthUser } from '@supabase/supabase-js';
import {
  AuthUser,
  BaseRecord,
  BroadcastKategori,
  BroadcastPrioritas,
  CbtAttempt,
  CbtAttemptStatus,
  CbtBroadcastMessage,
  CbtExam,
  CbtJenis,
  CbtOptionKey,
  CbtQuestionPublic,
  CbtStudentLookup,
  CbtViolationLog,
  DashboardSummary,
  DiscussionCategory,
  PaiDiscussionPost,
  PaiDiscussionReply,
  PresensiQrCheckin,
  PresensiQrSession,
  PresensiQrStatus,
  SheetName,
  UserInvite,
  WaliKelasRecord,
  WaliKelasStoredModulId,
} from '../types/administrasi';
import {
  buildAdministrasiFields,
  buildDashboardSummaryFromDocs,
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_AGENDA,
  DEFAULT_JADWAL,
  DEFAULT_SCHOOL_SETTINGS,
  getRawSharedReferenceList,
  getRawStarterList,
} from './repoShared';
import {
  clearFastCacheByPrefix,
  extractSupabaseError,
  normalizeSupabaseProjectUrl,
  readFastCache,
  supabase,
  writeFastCache,
} from './supabase';
import {
  BLUEPRINT_LIMITS,
  clampString,
  normalizeNisId,
  sanitizeValidId,
  SHARED_READ_SHEETS,
} from './validationConstants';

const OPTION_KEYS: CbtOptionKey[] = ['A', 'B', 'C', 'D', 'E'];

function getSb() {
  if (!supabase) {
    throw new Error('Konfigurasi Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) belum tersedia.');
  }
  return supabase;
}

function makeTextId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return sanitizeValidId(`${prefix}_${rand}`);
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < data.length; i++) {
    const c = data[i];
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c ^ 0xa5), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (c * 31), 0x27d4eb2f) >>> 0;
  }
  const p = (n: number) => n.toString(16).padStart(8, '0');
  return `${p(h1)}${p(h2)}${p(h3)}${p(h4)}${p(h1 ^ h3)}${p(h2 ^ h4)}${p(h1 ^ h2)}${p(h3 ^ h4)}`;
}

function generateCbtToken(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

async function computeAnswerDigest(examId: string, questionId: string, answer: string): Promise<string> {
  return sha256Hex(`${examId}:${questionId}:${String(answer ?? '').trim().toUpperCase()}`);
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// --- Profile & Fast-Boot Cache ---

export function getCachedSupabaseProfile(uid: string): AuthUser | null {
  return readFastCache<AuthUser>(`sb_profile_${uid}`, 1000 * 60 * 60 * 24 * 7);
}

export function mapProfileRow(row: Record<string, any>): AuthUser {
  const email = clampString(row.email || '', BLUEPRINT_LIMITS.EMAIL_MAX);
  return {
    id: String(row.id || ''),
    username: clampString(row.username || email || row.id, BLUEPRINT_LIMITS.EMAIL_MAX),
    nama_lengkap: clampString(row.nama_lengkap || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX),
    role: row.role === 'admin' ? 'admin' : 'guru',
    nip: clampString(row.nip || '', BLUEPRINT_LIMITS.NIP_MAX),
    email,
    aktif: row.aktif !== false,
    authSource: 'supabase',
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export async function ensureSupabaseProfileAndSeed(sbUser: SupabaseAuthUser): Promise<AuthUser> {
  const client = getSb();
  const uid = sbUser.id;
  const email = clampString(sbUser.email || '', BLUEPRINT_LIMITS.EMAIL_MAX);
  const metaName = String(
    sbUser.user_metadata?.nama_lengkap ||
      sbUser.user_metadata?.full_name ||
      email.split('@')[0] ||
      'Guru PAI'
  );
  const displayName = clampString(metaName, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI';
  const isBootstrappedAdmin = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

  let { data: profileRow, error: profileErr } = await client
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  if (profileErr) {
    throw new Error(extractSupabaseError(profileErr, 'Gagal memuat profil pengguna dari Supabase.'));
  }

  if (!profileRow) {
    const newRow = {
      id: uid,
      username: email || uid,
      email,
      nama_lengkap: displayName,
      nip: clampString(String(sbUser.user_metadata?.nip || ''), BLUEPRINT_LIMITS.NIP_MAX),
      role: isBootstrappedAdmin ? 'admin' : 'guru',
      aktif: true,
      seeded: false,
    };
    const { data: inserted, error: insertErr } = await client
      .from('profiles')
      .upsert(newRow, { onConflict: 'id' })
      .select('*')
      .single();
    if (insertErr) {
      throw new Error(extractSupabaseError(insertErr, 'Gagal membuat profil pengguna di Supabase.'));
    }
    profileRow = inserted;
  }

  const isAdminUser = profileRow.role === 'admin' || isBootstrappedAdmin;

  if (isAdminUser && profileRow.role !== 'admin') {
    await client.from('profiles').update({ role: 'admin', aktif: true }).eq('id', uid);
    profileRow.role = 'admin';
    profileRow.aktif = true;
  }

  if (isAdminUser) {
    const { data: existingSettings } = await client
      .from('school_settings')
      .select('id')
      .eq('id', 'school')
      .maybeSingle();
    if (!existingSettings) {
      await client
        .from('school_settings')
        .upsert(
          {
            id: 'school',
            owner_id: uid,
            owner_name: clampString(profileRow.nama_lengkap || displayName, BLUEPRINT_LIMITS.NAMA_MAX),
            nama_sekolah: DEFAULT_SCHOOL_SETTINGS.nama_sekolah,
            npsn: DEFAULT_SCHOOL_SETTINGS.npsn,
            alamat_sekolah: DEFAULT_SCHOOL_SETTINGS.alamat_sekolah,
            kabupaten: DEFAULT_SCHOOL_SETTINGS.kabupaten,
            provinsi: DEFAULT_SCHOOL_SETTINGS.provinsi,
            kepala_sekolah: DEFAULT_SCHOOL_SETTINGS.kepala_sekolah,
            nip_kepala_sekolah: DEFAULT_SCHOOL_SETTINGS.nip_kepala_sekolah,
            tahun_pelajaran_aktif: DEFAULT_SCHOOL_SETTINGS.tahun_pelajaran_aktif,
            semester_aktif: DEFAULT_SCHOOL_SETTINGS.semester_aktif,
            kkm_default: DEFAULT_SCHOOL_SETTINGS.kkm_default,
            jadwal_mengajar: DEFAULT_JADWAL,
            agenda: DEFAULT_AGENDA,
          },
          { onConflict: 'id' }
        );
    }
  }

  // Starter seed once per active user (skip if user already has data in Supabase)
  if (!profileRow.seeded && profileRow.aktif !== false) {
    const { count: existingOwnCount, error: countErr } = await client
      .from('administrasi_items')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', uid);

    if (!countErr && (existingOwnCount ?? 0) > 0) {
      await client.from('profiles').update({ seeded: true }).eq('id', uid);
      profileRow.seeded = true;
      await syncSupabaseDataSiswaToCbtLookup({ ...mapProfileRow(profileRow) });
      clearFastCacheByPrefix(`sb_sheet_${uid}_`);
      clearFastCacheByPrefix(`sb_dash_${uid}`);
    } else {
      const ownerName = clampString(profileRow.nama_lengkap || displayName, BLUEPRINT_LIMITS.NAMA_MAX);
      const starterList = getRawStarterList(ownerName, profileRow.nip || '198705142019031004');
      const rowsToInsert: Array<Record<string, any>> = starterList.map((item) => {
        const built = buildAdministrasiFields(item.sheet, item.data);
        return {
          owner_id: uid,
          owner_name: ownerName,
          sheet: item.sheet,
          shared_read: built.sharedRead,
          tahun_pelajaran: built.tahunPelajaran,
          semester: built.semester,
          kelas: built.kelas,
          fields: built.fields,
        };
      });

      if (isAdminUser) {
        const { count } = await client
          .from('administrasi_items')
          .select('id', { count: 'exact', head: true })
          .eq('shared_read', true);
        if (!count || count === 0) {
          for (const refItem of getRawSharedReferenceList()) {
            const built = buildAdministrasiFields(refItem.sheet, refItem.data);
            rowsToInsert.push({
              owner_id: uid,
              owner_name: ownerName,
              sheet: refItem.sheet,
              shared_read: built.sharedRead,
              tahun_pelajaran: built.tahunPelajaran,
              semester: built.semester,
              kelas: built.kelas,
              fields: built.fields,
            });
          }
        }
      }

      const { error: seedErr } = await client.from('administrasi_items').insert(rowsToInsert);
      if (!seedErr) {
        await client.from('profiles').update({ seeded: true }).eq('id', uid);
        profileRow.seeded = true;
        const siswaSeeds = rowsToInsert
          .filter((r) => r.sheet === 'DATA_SISWA')
          .map((r) => ({ ...r.fields, owner_id: uid } as BaseRecord));
        if (siswaSeeds.length > 0) {
          await syncSupabaseDataSiswaToCbtLookup({ ...mapProfileRow(profileRow) }, siswaSeeds);
        }
        clearFastCacheByPrefix(`sb_sheet_${uid}_`);
        clearFastCacheByPrefix(`sb_dash_${uid}`);
      }
    }
  }

  const mapped = mapProfileRow(profileRow);
  writeFastCache(`sb_profile_${uid}`, mapped);
  return mapped;
}

// --- School Settings ---

function mapSchoolSettingsRow(row: Record<string, any> | null | undefined): BaseRecord {
  if (!row) return DEFAULT_SCHOOL_SETTINGS;
  return {
    id: String(row.id || 'school'),
    owner_id: String(row.owner_id || ''),
    owner_name: String(row.owner_name || 'Administrator'),
    nama_sekolah: row.nama_sekolah || DEFAULT_SCHOOL_SETTINGS.nama_sekolah,
    npsn: row.npsn || DEFAULT_SCHOOL_SETTINGS.npsn,
    alamat_sekolah: row.alamat_sekolah || DEFAULT_SCHOOL_SETTINGS.alamat_sekolah,
    kabupaten: row.kabupaten || DEFAULT_SCHOOL_SETTINGS.kabupaten,
    provinsi: row.provinsi || DEFAULT_SCHOOL_SETTINGS.provinsi,
    kepala_sekolah: row.kepala_sekolah || DEFAULT_SCHOOL_SETTINGS.kepala_sekolah,
    nip_kepala_sekolah: row.nip_kepala_sekolah || DEFAULT_SCHOOL_SETTINGS.nip_kepala_sekolah,
    tahun_pelajaran_aktif: row.tahun_pelajaran_aktif || DEFAULT_SCHOOL_SETTINGS.tahun_pelajaran_aktif,
    semester_aktif: row.semester_aktif === 'Genap' ? 'Genap' : 'Ganjil',
    kkm_default: Number(row.kkm_default ?? 75),
    jadwal_mengajar: Array.isArray(row.jadwal_mengajar) ? row.jadwal_mengajar : DEFAULT_JADWAL,
    agenda: Array.isArray(row.agenda) ? row.agenda : DEFAULT_AGENDA,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export async function getSupabaseSchoolSettings(): Promise<BaseRecord> {
  const client = getSb();
  const { data, error } = await client.from('school_settings').select('*').eq('id', 'school').maybeSingle();
  if (error) {
    const cached = readFastCache<BaseRecord>('sb_school_settings');
    if (cached) return cached;
    throw new Error(extractSupabaseError(error, 'Gagal memuat pengaturan sekolah dari Supabase.'));
  }
  const mapped = mapSchoolSettingsRow(data);
  writeFastCache('sb_school_settings', mapped);
  return mapped;
}

export async function saveSupabaseSchoolSettings(currentUser: AuthUser, next: Record<string, any>): Promise<BaseRecord> {
  const client = getSb();
  const payload = {
    id: 'school',
    owner_id: currentUser.id,
    owner_name: clampString(currentUser.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Administrator',
    nama_sekolah: clampString(next.nama_sekolah || 'SMK Negeri Karangpucung', BLUEPRINT_LIMITS.NAMA_MAX),
    npsn: clampString(next.npsn || '20300690', BLUEPRINT_LIMITS.NPSN_MAX),
    alamat_sekolah: clampString(next.alamat_sekolah || '', BLUEPRINT_LIMITS.ALAMAT_MAX),
    kabupaten: clampString(next.kabupaten || 'Kabupaten Cilacap', BLUEPRINT_LIMITS.KAB_PROV_MAX),
    provinsi: clampString(next.provinsi || 'Jawa Tengah', BLUEPRINT_LIMITS.KAB_PROV_MAX),
    kepala_sekolah: clampString(next.kepala_sekolah || '', BLUEPRINT_LIMITS.NAMA_MAX),
    nip_kepala_sekolah: clampString(next.nip_kepala_sekolah || '', BLUEPRINT_LIMITS.NIP_MAX),
    tahun_pelajaran_aktif: clampString(next.tahun_pelajaran_aktif || '2026/2027', BLUEPRINT_LIMITS.TAHUN_MAX),
    semester_aktif: next.semester_aktif === 'Genap' ? 'Genap' : 'Ganjil',
    kkm_default: Math.max(0, Math.min(100, Number(next.kkm_default ?? 75))),
    jadwal_mengajar: Array.isArray(next.jadwal_mengajar)
      ? next.jadwal_mengajar.slice(0, BLUEPRINT_LIMITS.JADWAL_LIST_MAX)
      : DEFAULT_JADWAL,
    agenda: Array.isArray(next.agenda)
      ? next.agenda.slice(0, BLUEPRINT_LIMITS.AGENDA_LIST_MAX)
      : DEFAULT_AGENDA,
  };

  const { data, error } = await client
    .from('school_settings')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal menyimpan pengaturan sekolah ke Supabase.'));
  }
  const mapped = mapSchoolSettingsRow(data);
  writeFastCache('sb_school_settings', mapped);
  clearFastCacheByPrefix('sb_dash_');
  return mapped;
}

// --- Administrasi Items (24 Sheets) ---

function mapAdministrasiRow(row: Record<string, any>): BaseRecord {
  const fields = row.fields && typeof row.fields === 'object' ? row.fields : {};
  return {
    ...fields,
    id: String(row.id || ''),
    owner_id: String(row.owner_id || ''),
    owner_name: String(row.owner_name || ''),
    sheet: row.sheet as SheetName,
    tahun_pelajaran: String(fields.tahun_pelajaran || row.tahun_pelajaran || ''),
    semester: String(fields.semester || row.semester || ''),
    kelas: String(fields.kelas || row.kelas || ''),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export function getCachedSupabaseSheetRows(
  sheet: SheetName,
  userId: string,
  scope: 'mine' | 'all' = 'all'
): BaseRecord[] | null {
  return readFastCache<BaseRecord[]>(`sb_sheet_${userId}_${sheet}_${scope}`);
}

export async function listSupabaseSheetRows(
  sheet: SheetName,
  currentUser: AuthUser,
  options: { scope?: 'mine' | 'all' } = {}
): Promise<BaseRecord[]> {
  const client = getSb();
  const isAdmin = currentUser.role === 'admin' && options.scope !== 'mine';
  let q = client
    .from('administrasi_items')
    .select('id, owner_id, owner_name, sheet, shared_read, tahun_pelajaran, semester, kelas, fields, created_at, updated_at')
    .eq('sheet', sheet)
    .order('created_at', { ascending: false });

  if (!isAdmin) {
    if (SHARED_READ_SHEETS.has(sheet) && options.scope !== 'mine') {
      q = q.or(`owner_id.eq.${currentUser.id},shared_read.eq.true`);
    } else {
      q = q.eq('owner_id', currentUser.id);
    }
  }

  const { data, error } = await q;
  if (error) {
    throw new Error(extractSupabaseError(error, `Gagal memuat data ${sheet} dari Supabase.`));
  }
  const rows = (data || []).map(mapAdministrasiRow);
  writeFastCache(`sb_sheet_${currentUser.id}_${sheet}_${options.scope || 'all'}`, rows);
  if (sheet === 'DATA_SISWA' && rows.length > 0) {
    void syncSupabaseDataSiswaToCbtLookup(currentUser, rows);
  }
  return rows;
}

export async function syncSupabaseDataSiswaToCbtLookup(
  currentUser: AuthUser,
  existingRows?: BaseRecord[]
): Promise<void> {
  const client = getSb();
  let rows = existingRows;
  if (!rows) {
    try {
      let q = client.from('administrasi_items').select('id, owner_id, fields').eq('sheet', 'DATA_SISWA');
      if (currentUser.role !== 'admin') {
        q = q.eq('owner_id', currentUser.id);
      }
      const { data } = await q;
      rows = (data || []).map((r: any) => ({ ...(r.fields || {}), id: r.id, owner_id: r.owner_id } as BaseRecord));
    } catch {
      return;
    }
  }

  const payloadByNis = new Map<string, Record<string, any>>();
  for (const row of rows) {
    const nis = normalizeNisId(row.nis_nisn);
    const nama_siswa = clampString(row.nama_siswa || '', BLUEPRINT_LIMITS.NAMA_MAX);
    const kelas = clampString(row.kelas || '', BLUEPRINT_LIMITS.KELAS_MAX);
    if (!nis || nis === '-' || !/[a-zA-Z0-9]/.test(nis) || !nama_siswa || !kelas) continue;
    payloadByNis.set(nis, {
      nis,
      nama_siswa,
      kelas,
      tahun_pelajaran: clampString(row.tahun_pelajaran || '2026/2027', BLUEPRINT_LIMITS.TAHUN_MAX),
      owner_id: row.owner_id || currentUser.id,
    });
  }

  const items = Array.from(payloadByNis.values());
  if (items.length === 0) return;

  for (let i = 0; i < items.length; i += 200) {
    await client
      .from('cbt_student_lookup')
      .upsert(items.slice(i, i + 200), { onConflict: 'nis' })
      .then(() => {}, () => {});
  }
}

export async function createSupabaseSheetRecord(
  sheet: SheetName,
  currentUser: AuthUser,
  rawFields: Record<string, any>
): Promise<BaseRecord> {
  const client = getSb();
  const built = buildAdministrasiFields(sheet, rawFields);
  const { data, error } = await client
    .from('administrasi_items')
    .insert({
      owner_id: currentUser.id,
      owner_name: clampString(currentUser.nama_lengkap || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
      sheet,
      shared_read: built.sharedRead,
      tahun_pelajaran: built.tahunPelajaran,
      semester: built.semester,
      kelas: built.kelas,
      fields: built.fields,
    })
    .select('*')
    .single();
  if (error) {
    throw new Error(extractSupabaseError(error, `Gagal menambahkan data ${sheet} ke Supabase.`));
  }
  const record = mapAdministrasiRow(data);
  clearFastCacheByPrefix(`sb_sheet_${currentUser.id}_${sheet}`);
  clearFastCacheByPrefix(`sb_dash_${currentUser.id}`);
  if (sheet === 'DATA_SISWA') {
    await syncSupabaseDataSiswaToCbtLookup(currentUser, [record]);
  }
  return record;
}

export async function bulkCreateSupabaseSheetRecords(
  sheet: SheetName,
  currentUser: AuthUser,
  items: Array<Record<string, any>>
): Promise<BaseRecord[]> {
  const client = getSb();
  const ownerName = clampString(currentUser.nama_lengkap || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI';
  const created: BaseRecord[] = [];
  const chunkSize = 250;

  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize).map((raw) => {
      const built = buildAdministrasiFields(sheet, raw);
      return {
        owner_id: currentUser.id,
        owner_name: ownerName,
        sheet,
        shared_read: built.sharedRead,
        tahun_pelajaran: built.tahunPelajaran,
        semester: built.semester,
        kelas: built.kelas,
        fields: built.fields,
      };
    });
    const { data, error } = await client.from('administrasi_items').insert(chunk).select('*');
    if (error) {
      throw new Error(extractSupabaseError(error, `Gagal mengimpor data ${sheet} ke Supabase.`));
    }
    for (const row of data || []) {
      created.push(mapAdministrasiRow(row));
    }
  }

  clearFastCacheByPrefix(`sb_sheet_${currentUser.id}_${sheet}`);
  clearFastCacheByPrefix(`sb_dash_${currentUser.id}`);
  if (sheet === 'DATA_SISWA' && created.length > 0) {
    await syncSupabaseDataSiswaToCbtLookup(currentUser, created);
  }
  return created;
}

export async function updateSupabaseSheetRecord(
  sheet: SheetName,
  id: string,
  currentUser: AuthUser,
  rawFields: Record<string, any>
): Promise<BaseRecord> {
  const client = getSb();
  const built = buildAdministrasiFields(sheet, rawFields);

  let previousNis = '';
  if (sheet === 'DATA_SISWA') {
    const { data: prev } = await client
      .from('administrasi_items')
      .select('fields')
      .eq('id', id)
      .maybeSingle();
    previousNis = normalizeNisId(prev?.fields?.nis_nisn);
  }

  const { data, error } = await client
    .from('administrasi_items')
    .update({
      owner_name: clampString(currentUser.nama_lengkap || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
      tahun_pelajaran: built.tahunPelajaran,
      semester: built.semester,
      kelas: built.kelas,
      fields: built.fields,
    })
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    throw new Error(extractSupabaseError(error, `Gagal memperbarui data ${sheet} di Supabase.`));
  }

  const record = mapAdministrasiRow(data);
  clearFastCacheByPrefix(`sb_sheet_${currentUser.id}_${sheet}`);
  clearFastCacheByPrefix(`sb_dash_${currentUser.id}`);

  if (sheet === 'DATA_SISWA') {
    const nextNis = normalizeNisId(built.fields.nis_nisn);
    if (previousNis && previousNis !== nextNis) {
      await client.from('cbt_student_lookup').delete().eq('nis', previousNis).then(() => {}, () => {});
    }
    await syncSupabaseDataSiswaToCbtLookup(currentUser, [record]);
  }
  return record;
}

export async function deleteSupabaseSheetRecord(id: string): Promise<void> {
  const client = getSb();
  const { data: prev } = await client
    .from('administrasi_items')
    .select('owner_id, sheet, fields')
    .eq('id', id)
    .maybeSingle();

  const { error } = await client.from('administrasi_items').delete().eq('id', id);
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal menghapus data dari Supabase.'));
  }

  if (prev?.sheet === 'DATA_SISWA') {
    const nis = normalizeNisId(prev.fields?.nis_nisn);
    if (nis && nis !== '-') {
      await client.from('cbt_student_lookup').delete().eq('nis', nis).then(() => {}, () => {});
    }
  }
  clearFastCacheByPrefix('sb_sheet_');
  clearFastCacheByPrefix('sb_dash_');
}

// --- Dashboard (Fast Boot RPC + Cache) ---

export function getCachedSupabaseDashboardSummary(userId: string): DashboardSummary | null {
  return readFastCache<DashboardSummary>(`sb_dash_${userId}`);
}

export async function getSupabaseDashboardSummary(currentUser: AuthUser): Promise<DashboardSummary> {
  const client = getSb();
  const isAdmin = currentUser.role === 'admin';

  // Parallel fast-boot RPC + items projection so initial load takes 1 HTTP round-trip
  let itemsQuery = client
    .from('administrasi_items')
    .select('id, owner_id, owner_name, sheet, shared_read, tahun_pelajaran, semester, kelas, fields, created_at, updated_at')
    .order('updated_at', { ascending: false });

  if (!isAdmin) {
    itemsQuery = itemsQuery.or(`owner_id.eq.${currentUser.id},shared_read.eq.true`);
  }

  const [rpcRes, itemsRes] = await Promise.all([
    client.rpc('get_initial_workspace'),
    itemsQuery,
  ]);

  if (itemsRes.error) {
    throw new Error(extractSupabaseError(itemsRes.error, 'Gagal memuat ringkasan dashboard dari Supabase.'));
  }

  let pengaturan: BaseRecord;
  if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object' && (rpcRes.data as any).settings) {
    pengaturan = mapSchoolSettingsRow((rpcRes.data as any).settings);
    writeFastCache('sb_school_settings', pengaturan);
  } else {
    pengaturan = await getSupabaseSchoolSettings();
  }

  const allMapped = (itemsRes.data || []).map(mapAdministrasiRow);
  const docsList = isAdmin ? allMapped : allMapped.filter((r) => r.owner_id === currentUser.id);
  const sharedPiketRows = isAdmin
    ? []
    : allMapped.filter((r) => r.sheet === 'JADWAL_PIKET' && r.owner_id !== currentUser.id);

  const summary = buildDashboardSummaryFromDocs(currentUser, docsList, sharedPiketRows, pengaturan);
  // Strip giant image strings before writing dashboard summary cache
  writeFastCache(`sb_dash_${currentUser.id}`, summary);
  return summary;
}

// --- Admin Users, Invites, Profiles & Backup ---

export async function listSupabaseUsers(currentUser: AuthUser): Promise<AuthUser[]> {
  const client = getSb();
  if (currentUser.role !== 'admin') {
    const { data, error } = await client.from('profiles').select('*').eq('id', currentUser.id).maybeSingle();
    if (error) throw new Error(extractSupabaseError(error, 'Gagal memuat profil user.'));
    return data ? [mapProfileRow(data)] : [currentUser];
  }
  const { data, error } = await client.from('profiles').select('*').order('created_at', { ascending: false });
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memuat daftar akun Supabase.'));
  return (data || []).map(mapProfileRow);
}

export async function updateSupabaseOwnProfile(
  currentUser: AuthUser,
  patch: { nama_lengkap: string; nip: string }
): Promise<AuthUser> {
  const client = getSb();
  const nama_lengkap = clampString(patch.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || currentUser.nama_lengkap;
  const nip = clampString(patch.nip, BLUEPRINT_LIMITS.NIP_MAX);

  const { data, error } = await client
    .from('profiles')
    .update({ nama_lengkap, nip, seeded: true })
    .eq('id', currentUser.id)
    .select('*')
    .single();
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal memperbarui profil akun Supabase.'));
  }

  await client.auth.updateUser({ data: { nama_lengkap, nip } }).catch(() => {});
  const updated = mapProfileRow(data);
  writeFastCache(`sb_profile_${currentUser.id}`, updated);
  return updated;
}

export async function updateSupabaseOwnPassword(newPassword: string): Promise<void> {
  const client = getSb();
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal memperbarui kata sandi Supabase.'));
  }
}

export async function createSupabaseLoginUserByAdmin(
  currentUser: AuthUser,
  input: {
    nama_lengkap: string;
    email: string;
    password: string;
    nip?: string;
    role: 'admin' | 'guru';
    aktif: boolean;
  }
): Promise<{ user: AuthUser; verificationEmailSent: boolean }> {
  const client = getSb();
  const url = normalizeSupabaseProjectUrl(String(import.meta.env.VITE_SUPABASE_URL || ''));
  const key = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) throw new Error('Konfigurasi Supabase belum lengkap.');

  const nama_lengkap = clampString(input.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const email = clampString(input.email, BLUEPRINT_LIMITS.EMAIL_MAX);
  const emailLower = email.toLowerCase();
  const nip = clampString(input.nip || '', BLUEPRINT_LIMITS.NIP_MAX);
  const role: 'admin' | 'guru' = input.role === 'admin' ? 'admin' : 'guru';
  const aktif = input.aktif !== false;

  if (nama_lengkap.length < 3) throw new Error('Nama lengkap minimal 3 karakter.');
  if (!email.includes('@') || !email.includes('.')) throw new Error('Masukkan alamat email yang valid.');
  if (!input.password || input.password.length < 8) throw new Error('Kata sandi awal minimal 8 karakter.');

  // Pre-seed invite so handle_new_user trigger picks up role/nip/aktif automatically
  await client
    .from('user_invites')
    .upsert(
      {
        email,
        email_lower: emailLower,
        nama_lengkap,
        nip,
        role,
        aktif,
        created_by: currentUser.id,
      },
      { onConflict: 'email_lower' }
    )
    .then(() => {}, () => {});

  const tempClient = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data: signUpData, error: signUpErr } = await tempClient.auth.signUp({
    email,
    password: input.password,
    options: {
      data: { nama_lengkap, nip, role },
    },
  });

  if (signUpErr) {
    throw new Error(extractSupabaseError(signUpErr, 'Gagal membuat akun pengguna baru di Supabase.'));
  }
  if (!signUpData.user || (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0)) {
    throw new Error('Email tersebut sudah terdaftar di Supabase Authentication.');
  }

  const createdUid = signUpData.user.id;
  // Ensure profile reflects chosen role/nip/aktif via admin RLS session
  await client
    .from('profiles')
    .update({ nama_lengkap, nip, role, aktif })
    .eq('id', createdUid)
    .then(() => {}, () => {});

  const nowIso = new Date().toISOString();
  return {
    verificationEmailSent: !signUpData.session,
    user: {
      id: createdUid,
      username: email,
      nama_lengkap,
      role,
      nip,
      email,
      aktif,
      authSource: 'supabase',
      created_at: nowIso,
      updated_at: nowIso,
    },
  };
}

export async function sendSupabasePasswordReset(email: string): Promise<void> {
  const client = getSb();
  const cleanEmail = clampString(email, BLUEPRINT_LIMITS.EMAIL_MAX);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Alamat email user tidak valid untuk pengiriman reset kata sandi.');
  }
  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
  });
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal mengirim email reset kata sandi Supabase.'));
  }
}

function mapSupabaseInviteRow(row: Record<string, any>): UserInvite {
  return {
    id: String(row.id || ''),
    email: clampString(row.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
    emailLower: clampString(row.email_lower || row.email || '', BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase(),
    nama_lengkap: clampString(row.nama_lengkap || '', BLUEPRINT_LIMITS.NAMA_MAX),
    nip: clampString(row.nip || '', BLUEPRINT_LIMITS.NIP_MAX),
    role: 'guru',
    aktif: row.aktif !== false,
    createdBy: String(row.created_by || ''),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export async function listSupabaseUserInvites(currentUser: AuthUser): Promise<UserInvite[]> {
  if (currentUser.role !== 'admin') return [];
  const client = getSb();
  const { data, error } = await client
    .from('user_invites')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memuat daftar pra-registrasi user.'));
  return (data || []).map(mapSupabaseInviteRow);
}

export async function createSupabaseUserInvite(
  currentUser: AuthUser,
  input: { email: string; nama_lengkap: string; nip?: string; aktif: boolean }
): Promise<UserInvite> {
  const client = getSb();
  const email = clampString(input.email, BLUEPRINT_LIMITS.EMAIL_MAX);
  const emailLower = email.toLowerCase();
  const nama_lengkap = clampString(input.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const nip = clampString(input.nip || '', BLUEPRINT_LIMITS.NIP_MAX);
  const aktif = input.aktif !== false;

  if (!email.includes('@') || !email.includes('.')) throw new Error('Masukkan alamat email yang valid.');
  if (nama_lengkap.length < 3) throw new Error('Nama lengkap minimal 3 karakter.');

  const { data, error } = await client
    .from('user_invites')
    .insert({
      email,
      email_lower: emailLower,
      nama_lengkap,
      nip,
      role: 'guru',
      aktif,
      created_by: currentUser.id,
    })
    .select('*')
    .single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menyimpan pra-registrasi akun.'));
  return mapSupabaseInviteRow(data);
}

export async function updateSupabaseUserInvite(
  invite: UserInvite,
  patch: { email?: string; nama_lengkap?: string; nip?: string; aktif?: boolean }
): Promise<UserInvite> {
  const client = getSb();
  const email = clampString(patch.email ?? invite.email, BLUEPRINT_LIMITS.EMAIL_MAX);
  const emailLower = email.toLowerCase();
  const nama_lengkap = clampString(patch.nama_lengkap ?? invite.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const nip = clampString(patch.nip ?? invite.nip, BLUEPRINT_LIMITS.NIP_MAX);
  const aktif = patch.aktif ?? invite.aktif;

  const { data, error } = await client
    .from('user_invites')
    .update({ email, email_lower: emailLower, nama_lengkap, nip, aktif })
    .eq('id', invite.id)
    .select('*')
    .single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memperbarui undangan akun.'));
  return mapSupabaseInviteRow(data);
}

export async function deleteSupabaseUserInvite(inviteId: string): Promise<void> {
  const client = getSb();
  const { error } = await client.from('user_invites').delete().eq('id', inviteId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menghapus undangan akun.'));
}

export async function updateSupabaseUserAdmin(
  targetUser: AuthUser,
  patch: { role?: 'admin' | 'guru'; aktif?: boolean; nama_lengkap?: string; nip?: string }
): Promise<AuthUser> {
  const client = getSb();
  const nextRole = patch.role ?? targetUser.role;
  const nextAktif = patch.aktif ?? targetUser.aktif;
  const nextNama = clampString(patch.nama_lengkap ?? targetUser.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const nextNip = clampString(patch.nip ?? targetUser.nip ?? '', BLUEPRINT_LIMITS.NIP_MAX);

  const { data, error } = await client
    .from('profiles')
    .update({
      nama_lengkap: nextNama,
      nip: nextNip,
      role: nextRole,
      aktif: nextAktif,
    })
    .eq('id', targetUser.id)
    .select('*')
    .single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memperbarui data pengguna di Supabase.'));
  const updated = mapProfileRow(data);
  writeFastCache(`sb_profile_${targetUser.id}`, updated);
  return updated;
}

export async function deleteSupabaseUserAdmin(targetUid: string): Promise<void> {
  const client = getSb();
  const { error } = await client.from('profiles').delete().eq('id', targetUid);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menghapus profil pengguna dari Supabase.'));
}

export async function exportSupabaseBackupData(currentUser: AuthUser): Promise<{
  exportedAt: string;
  app: string;
  sheets: Record<string, any[]>;
}> {
  const client = getSb();
  let q = client.from('administrasi_items').select('*');
  if (currentUser.role !== 'admin') {
    q = q.eq('owner_id', currentUser.id);
  }
  const { data, error } = await q;
  if (error) throw new Error(extractSupabaseError(error, 'Gagal mengekspor data backup dari Supabase.'));

  const pengaturan = await getSupabaseSchoolSettings();
  const sheets: Record<string, any[]> = {
    USERS: currentUser.role === 'admin' ? await listSupabaseUsers(currentUser) : [],
    PENGATURAN: [pengaturan],
  };

  for (const row of data || []) {
    const rec = mapAdministrasiRow(row);
    const s = String(rec.sheet || '');
    if (!s) continue;
    if (!sheets[s]) sheets[s] = [];
    sheets[s].push(rec);
  }

  return {
    exportedAt: new Date().toISOString(),
    app: 'Sistem Administrasi Guru PAI SMK Negeri Karangpucung',
    sheets,
  };
}

export async function restoreSupabaseBackupData(
  currentUser: AuthUser,
  incomingSheets: Record<string, any[]>
): Promise<number> {
  const client = getSb();
  const ownerName = clampString(currentUser.nama_lengkap || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI';
  const toInsert: Array<Record<string, any>> = [];

  for (const [sheetKey, rows] of Object.entries(incomingSheets)) {
    if (sheetKey === 'USERS' || sheetKey === 'PENGATURAN' || !Array.isArray(rows)) continue;
    for (const row of rows) {
      if (row && typeof row === 'object') {
        const built = buildAdministrasiFields(sheetKey as SheetName, row);
        toInsert.push({
          owner_id: currentUser.id,
          owner_name: ownerName,
          sheet: sheetKey,
          shared_read: built.sharedRead,
          tahun_pelajaran: built.tahunPelajaran,
          semester: built.semester,
          kelas: built.kelas,
          fields: built.fields,
        });
      }
    }
  }

  let restored = 0;
  for (let i = 0; i < toInsert.length; i += 250) {
    const chunk = toInsert.slice(i, i + 250);
    const { error } = await client.from('administrasi_items').insert(chunk);
    if (error) throw new Error(extractSupabaseError(error, 'Gagal memulihkan data backup ke Supabase.'));
    restored += chunk.length;
  }

  clearFastCacheByPrefix(`sb_sheet_${currentUser.id}_`);
  clearFastCacheByPrefix(`sb_dash_${currentUser.id}`);
  return restored;
}

// --- Wali Kelas ---

function mapWaliKelasRow(row: Record<string, any>): WaliKelasRecord {
  const dataMap = row.data && typeof row.data === 'object' ? row.data : {};
  return {
    ...dataMap,
    id: String(row.id || ''),
    owner_id: String(row.owner_id || ''),
    owner_name: String(row.owner_name || ''),
    kelas: String(row.kelas || ''),
    tahun_pelajaran: String(row.tahun_pelajaran || '2026/2027'),
    semester: String(row.semester || 'Ganjil'),
    modul: row.modul as WaliKelasStoredModulId,
    data: dataMap,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export function getCachedSupabaseWaliKelasItems(
  userId: string,
  scope: 'mine' | 'all' = 'all'
): WaliKelasRecord[] | null {
  return readFastCache<WaliKelasRecord[]>(`sb_wali_${userId}_${scope}`);
}

export async function listSupabaseWaliKelasItems(
  currentUser: AuthUser,
  options: { scope?: 'mine' | 'all' } = {}
): Promise<WaliKelasRecord[]> {
  const client = getSb();
  const isAdmin = currentUser.role === 'admin' && options.scope !== 'mine';
  let q = client.from('wali_kelas_items').select('*').order('updated_at', { ascending: false });
  if (!isAdmin) {
    q = q.eq('owner_id', currentUser.id);
  }
  const { data, error } = await q;
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memuat data Wali Kelas dari Supabase.'));
  const mapped = (data || []).map(mapWaliKelasRow);
  writeFastCache(`sb_wali_${currentUser.id}_${options.scope || 'all'}`, mapped);
  return mapped;
}

export async function createSupabaseWaliKelasItem(
  currentUser: AuthUser,
  payload: {
    ownerId: string;
    ownerName: string;
    kelas: string;
    tahunPelajaran: string;
    semester: string;
    modul: WaliKelasStoredModulId;
    data: Record<string, any>;
  }
): Promise<WaliKelasRecord> {
  const client = getSb();
  const { data, error } = await client
    .from('wali_kelas_items')
    .insert({
      owner_id: currentUser.id,
      owner_name: payload.ownerName,
      kelas: payload.kelas,
      tahun_pelajaran: payload.tahunPelajaran,
      semester: payload.semester,
      modul: payload.modul,
      data: payload.data,
    })
    .select('*')
    .single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menyimpan data Wali Kelas ke Supabase.'));
  clearFastCacheByPrefix(`sb_wali_${currentUser.id}_`);
  return mapWaliKelasRow(data);
}

export async function bulkCreateSupabaseWaliKelasItems(
  currentUser: AuthUser,
  payloads: Array<{
    ownerId: string;
    ownerName: string;
    kelas: string;
    tahunPelajaran: string;
    semester: string;
    modul: WaliKelasStoredModulId;
    data: Record<string, any>;
  }>
): Promise<WaliKelasRecord[]> {
  const client = getSb();
  const created: WaliKelasRecord[] = [];
  for (let i = 0; i < payloads.length; i += 250) {
    const chunk = payloads.slice(i, i + 250).map((p) => ({
      owner_id: currentUser.id,
      owner_name: p.ownerName,
      kelas: p.kelas,
      tahun_pelajaran: p.tahunPelajaran,
      semester: p.semester,
      modul: p.modul,
      data: p.data,
    }));
    const { data, error } = await client.from('wali_kelas_items').insert(chunk).select('*');
    if (error) throw new Error(extractSupabaseError(error, 'Gagal menyimpan data massal Wali Kelas ke Supabase.'));
    for (const row of data || []) created.push(mapWaliKelasRow(row));
  }
  clearFastCacheByPrefix(`sb_wali_${currentUser.id}_`);
  return created;
}

export async function updateSupabaseWaliKelasItem(
  id: string,
  currentUser: AuthUser,
  payload: {
    ownerName: string;
    kelas: string;
    tahunPelajaran: string;
    semester: string;
    data: Record<string, any>;
  }
): Promise<WaliKelasRecord> {
  const client = getSb();
  const { data, error } = await client
    .from('wali_kelas_items')
    .update({
      owner_name: payload.ownerName,
      kelas: payload.kelas,
      tahun_pelajaran: payload.tahunPelajaran,
      semester: payload.semester,
      data: payload.data,
    })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memperbarui data Wali Kelas di Supabase.'));
  clearFastCacheByPrefix(`sb_wali_${currentUser.id}_`);
  return mapWaliKelasRow(data);
}

export async function deleteSupabaseWaliKelasItem(id: string): Promise<void> {
  const client = getSb();
  const { error } = await client.from('wali_kelas_items').delete().eq('id', id);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menghapus data Wali Kelas di Supabase.'));
  clearFastCacheByPrefix('sb_wali_');
}

// --- CBT Exams, Attempts, Lookup & Broadcasts ---

function mapCbtExamRow(row: Record<string, any>, secret?: Record<string, any> | null): CbtExam {
  const questions: CbtQuestionPublic[] = Array.isArray(row.questions)
    ? row.questions.map((q: any, idx: number) => ({
        id: String(q?.id || `q_${idx + 1}`),
        nomor_soal: Number(q?.nomor_soal || idx + 1),
        bentuk_soal: q?.bentuk_soal === 'Uraian' ? 'Uraian' : 'Pilihan Ganda',
        pertanyaan: String(q?.pertanyaan || ''),
        opsi_a: String(q?.opsi_a || ''),
        opsi_b: String(q?.opsi_b || ''),
        opsi_c: String(q?.opsi_c || ''),
        opsi_d: String(q?.opsi_d || ''),
        opsi_e: String(q?.opsi_e || ''),
        dalil_relevan: String(q?.dalil_relevan || ''),
        skor: Number(q?.skor || 1),
        answer_digest: String(q?.answer_digest || ''),
      }))
    : [];

  return {
    id: String(row.id || ''),
    ownerId: String(row.owner_id || ''),
    ownerName: String(row.owner_name || ''),
    nama_ujian: String(row.nama_ujian || ''),
    jam_mulai: String(row.jam_mulai || ''),
    jam_tutup: String(row.jam_tutup || ''),
    soal_acak: Boolean(row.soal_acak),
    opsi_acak: Boolean(row.opsi_acak),
    anti_curang: Boolean(row.anti_curang),
    max_pelanggaran: Number(row.max_pelanggaran || 3),
    aktif: Boolean(row.aktif),
    tampilkan_token: row.tampilkan_token !== false,
    jenis_cbt: row.jenis_cbt === 'quisis' ? 'quisis' : 'biasa',
    quisis_waktu_per_soal: Math.min(300, Math.max(5, Number(row.quisis_waktu_per_soal) || 30)),
    quisis_bonus_kecepatan: row.quisis_bonus_kecepatan !== false,
    quisis_tampilkan_klasemen: row.quisis_tampilkan_klasemen !== false,
    token_hash: String(row.token_hash || ''),
    bank_soal_ids: Array.isArray(row.bank_soal_ids) ? row.bank_soal_ids.map(String) : [],
    questions,
    token: secret ? String(secret.token || '') : undefined,
    answerKeys: secret && typeof secret.answer_keys === 'object' ? secret.answer_keys : undefined,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

function mapCbtAttemptRow(row: Record<string, any>): CbtAttempt {
  return {
    id: String(row.id || ''),
    examId: String(row.exam_id || ''),
    teacherId: String(row.teacher_id || ''),
    token_hash: String(row.token_hash || ''),
    session_hash: String(row.session_hash || ''),
    nis: typeof row.nis === 'string' && row.nis ? row.nis : undefined,
    nama_siswa: String(row.nama_siswa || ''),
    kelas: String(row.kelas || ''),
    judul_ujian: String(row.judul_ujian || ''),
    status: (row.status as CbtAttemptStatus) || 'sedang_mengerjakan',
    answers: typeof row.answers === 'object' && row.answers ? row.answers : {},
    question_order: Array.isArray(row.question_order) ? row.question_order.map(String) : [],
    option_orders: typeof row.option_orders === 'object' && row.option_orders ? row.option_orders : {},
    answered_count: Number(row.answered_count || 0),
    total_questions: Number(row.total_questions || 0),
    total_pg: Number(row.total_pg || 0),
    benar_count: Number(row.benar_count || 0),
    nilai_skor: Number(row.nilai_skor || 0),
    pelanggaran_count: Number(row.pelanggaran_count || 0),
    pelanggaran_logs: Array.isArray(row.pelanggaran_logs)
      ? row.pelanggaran_logs.map((l: any) => ({
          waktu: String(l?.waktu || ''),
          alasan: String(l?.alasan || ''),
        }))
      : [],
    poin_balapan: Number(row.poin_balapan || 0),
    durasi_detik: Number(row.durasi_detik || 0),
    streak_terbaik: Number(row.streak_terbaik || 0),
    mulai_at: String(row.mulai_at || ''),
    selesai_at: String(row.selesai_at || ''),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export async function listSupabaseTeacherCbtExams(user: AuthUser): Promise<CbtExam[]> {
  const client = getSb();
  let examsQ = client.from('cbt_exams').select('*').order('created_at', { ascending: false });
  let secretsQ = client.from('cbt_exam_secrets').select('*');
  if (user.role !== 'admin') {
    examsQ = examsQ.eq('owner_id', user.id);
    secretsQ = secretsQ.eq('owner_id', user.id);
  }
  const [exRes, secRes] = await Promise.all([examsQ, secretsQ]);
  if (exRes.error) throw new Error(extractSupabaseError(exRes.error, 'Gagal memuat daftar ujian CBT.'));
  const secMap = new Map<string, Record<string, any>>();
  for (const s of secRes.data || []) secMap.set(String(s.exam_id), s);
  return (exRes.data || []).map((row: any) => mapCbtExamRow(row, secMap.get(String(row.id)) || null));
}

export function subscribeSupabaseTeacherCbtExams(
  teacherId: string,
  onData: (exams: CbtExam[]) => void,
  onError?: (message: string) => void,
  includeAll = false
): () => void {
  const client = getSb();
  const refresh = async () => {
    let q = client.from('cbt_exams').select('*');
    if (!includeAll) {
      q = q.eq('owner_id', teacherId);
    }
    const { data, error } = await q;
    if (error) {
      if (onError) onError(extractSupabaseError(error, 'Gagal menyinkronkan jadwal ujian CBT.'));
      return;
    }
    const list = (data || [])
      .map((r: any) => mapCbtExamRow(r, null))
      .sort((a, b) => (new Date(a.jam_mulai).getTime() || 0) - (new Date(b.jam_mulai).getTime() || 0));
    onData(list);
  };

  void refresh();
  const filterConfig = includeAll
    ? { event: '*', schema: 'public', table: 'cbt_exams' as const }
    : { event: '*', schema: 'public', table: 'cbt_exams' as const, filter: `owner_id=eq.${teacherId}` };
  const ch = client
    .channel(`cbt_exams_${includeAll ? 'all' : teacherId}_${Date.now()}`)
    .on('postgres_changes', filterConfig as any, () => void refresh())
    .subscribe();

  return () => {
    void client.removeChannel(ch);
  };
}

export async function saveSupabaseCbtExam(
  user: AuthUser,
  params: {
    examId: string;
    isUpdate: boolean;
    nama_ujian: string;
    jam_mulai: string;
    jam_tutup: string;
    soal_acak: boolean;
    opsi_acak: boolean;
    anti_curang: boolean;
    max_pelanggaran: number;
    aktif: boolean;
    tampilkan_token: boolean;
    jenis_cbt: CbtJenis;
    quisis_waktu_per_soal: number;
    quisis_bonus_kecepatan: boolean;
    quisis_tampilkan_klasemen: boolean;
    token: string;
    token_hash: string;
    bank_soal_ids: string[];
    questions: CbtQuestionPublic[];
    answerKeys: Record<string, { kunci_jawaban: string; pembahasan: string }>;
  }
): Promise<CbtExam> {
  const client = getSb();
  const examRow = {
    id: params.examId,
    owner_id: user.id,
    owner_name: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
    nama_ujian: params.nama_ujian,
    jam_mulai: params.jam_mulai,
    jam_tutup: params.jam_tutup,
    soal_acak: params.soal_acak,
    opsi_acak: params.opsi_acak,
    anti_curang: params.anti_curang,
    max_pelanggaran: params.max_pelanggaran,
    aktif: params.aktif,
    tampilkan_token: params.tampilkan_token,
    jenis_cbt: params.jenis_cbt,
    quisis_waktu_per_soal: params.quisis_waktu_per_soal,
    quisis_bonus_kecepatan: params.quisis_bonus_kecepatan,
    quisis_tampilkan_klasemen: params.quisis_tampilkan_klasemen,
    token_hash: params.token_hash,
    bank_soal_ids: params.bank_soal_ids,
    questions: params.questions,
  };

  const { data: savedExam, error: exErr } = await client
    .from('cbt_exams')
    .upsert(examRow, { onConflict: 'id' })
    .select('*')
    .single();
  if (exErr) throw new Error(extractSupabaseError(exErr, 'Gagal menyimpan ujian CBT ke Supabase.'));

  const { data: savedSec, error: secErr } = await client
    .from('cbt_exam_secrets')
    .upsert(
      {
        exam_id: params.examId,
        owner_id: user.id,
        token: params.token,
        answer_keys: params.answerKeys,
      },
      { onConflict: 'exam_id' }
    )
    .select('*')
    .single();
  if (secErr) throw new Error(extractSupabaseError(secErr, 'Gagal menyimpan kunci jawaban ujian CBT.'));

  return mapCbtExamRow(savedExam, savedSec);
}

export async function regenerateSupabaseCbtExamToken(examId: string): Promise<{ token: string; token_hash: string }> {
  const client = getSb();
  const nextToken = generateCbtToken();
  const nextHash = await sha256Hex(nextToken);
  const [r1, r2] = await Promise.all([
    client.from('cbt_exams').update({ token_hash: nextHash }).eq('id', examId),
    client.from('cbt_exam_secrets').update({ token: nextToken }).eq('exam_id', examId),
  ]);
  if (r1.error || r2.error) {
    throw new Error(extractSupabaseError(r1.error || r2.error, 'Gagal memperbarui token ujian CBT.'));
  }
  return { token: nextToken, token_hash: nextHash };
}

export async function toggleSupabaseCbtExamActive(examId: string, aktif: boolean): Promise<void> {
  const client = getSb();
  const { error } = await client.from('cbt_exams').update({ aktif: Boolean(aktif) }).eq('id', examId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal mengubah status aktif ujian CBT.'));
}

export async function toggleSupabaseCbtExamTokenVisibility(
  examId: string,
  tampilkan_token: boolean
): Promise<void> {
  const client = getSb();
  const { error } = await client
    .from('cbt_exams')
    .update({ tampilkan_token: Boolean(tampilkan_token) })
    .eq('id', examId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal mengubah visibilitas token ujian CBT.'));
}

export async function deleteSupabaseCbtExam(examId: string): Promise<void> {
  const client = getSb();
  const { error } = await client.from('cbt_exams').delete().eq('id', examId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menghapus ujian CBT.'));
}

export async function lookupSupabaseStudentByNis(nisId: string): Promise<CbtStudentLookup | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('cbt_student_lookup')
    .select('*')
    .eq('nis', nisId)
    .maybeSingle();
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal mencari data siswa di Supabase.'));
  }
  if (!data) return null;
  return {
    nis: String(data.nis),
    nama_siswa: String(data.nama_siswa || ''),
    kelas: String(data.kelas || ''),
    tahun_pelajaran: String(data.tahun_pelajaran || ''),
    ownerId: String(data.owner_id || ''),
    created_at: String(data.created_at || ''),
    updated_at: String(data.updated_at || ''),
  };
}

export async function getSupabasePublicCbtExam(examId: string): Promise<CbtExam | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('cbt_exams')
    .select('*')
    .eq('id', examId)
    .maybeSingle();
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal memuat ujian CBT dari Supabase.'));
  }
  if (!data) return null;
  return mapCbtExamRow(data);
}

export async function getSupabaseStudentAttemptById(attemptId: string): Promise<CbtAttempt | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('cbt_attempts')
    .select('*')
    .eq('id', attemptId)
    .maybeSingle();
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal memuat sesi pengerjaan siswa dari Supabase.'));
  }
  if (!data) return null;
  return mapCbtAttemptRow(data);
}

export async function startSupabaseStudentCbtAttempt(params: {
  exam: CbtExam;
  nis: string;
  nama_siswa: string;
  kelas: string;
}): Promise<{ attempt: CbtAttempt; sessionSecret: string }> {
  const client = getSb();
  const { exam, nis, nama_siswa, kelas } = params;

  const questionIds = exam.questions.map((q) => q.id);
  const questionOrder = exam.soal_acak ? shuffleArray(questionIds) : questionIds;

  const optionOrders: Record<string, CbtOptionKey[]> = {};
  for (const q of exam.questions) {
    if (q.bentuk_soal === 'Pilihan Ganda') {
      const available = OPTION_KEYS.filter((k) => {
        const val = q[`opsi_${k.toLowerCase()}` as keyof CbtQuestionPublic];
        return typeof val === 'string' && val.trim().length > 0;
      });
      const baseKeys = available.length > 0 ? available : OPTION_KEYS;
      optionOrders[q.id] = exam.opsi_acak ? shuffleArray(baseKeys) : baseKeys;
    }
  }

  const totalPg = exam.questions.filter((q) => q.bentuk_soal === 'Pilihan Ganda').length;
  const attemptId = `attempt_${randomHex(12)}`;
  const sessionSecret = randomHex(16);
  const sessionHash = await sha256Hex(sessionSecret);
  const nowIso = new Date().toISOString();

  const rowPayload = {
    id: attemptId,
    exam_id: exam.id,
    teacher_id: exam.ownerId,
    token_hash: exam.token_hash,
    session_hash: sessionHash,
    nis,
    nama_siswa,
    kelas,
    judul_ujian: exam.nama_ujian,
    status: 'sedang_mengerjakan' as CbtAttemptStatus,
    answers: {},
    question_order: questionOrder,
    option_orders: optionOrders,
    answered_count: 0,
    total_questions: exam.questions.length,
    total_pg: totalPg,
    benar_count: 0,
    nilai_skor: 0,
    pelanggaran_count: 0,
    pelanggaran_logs: [],
    poin_balapan: 0,
    durasi_detik: 0,
    streak_terbaik: 0,
    mulai_at: nowIso,
    selesai_at: '',
  };

  const { data, error } = await client.from('cbt_attempts').insert(rowPayload).select('*').single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memulai sesi ujian CBT di Supabase.'));
  return { attempt: mapCbtAttemptRow(data), sessionSecret };
}

export async function saveSupabaseStudentAttemptProgress(
  attemptId: string,
  answers: Record<string, string>,
  answeredCount: number,
  raceStats?: { poin_balapan?: number; streak_terbaik?: number; durasi_detik?: number }
): Promise<void> {
  const client = getSb();
  const patch: Record<string, unknown> = {
    answers,
    answered_count: answeredCount,
  };
  if (raceStats) {
    if (typeof raceStats.poin_balapan === 'number') {
      patch.poin_balapan = Math.min(1000000, Math.max(0, Math.round(raceStats.poin_balapan)));
    }
    if (typeof raceStats.streak_terbaik === 'number') {
      patch.streak_terbaik = Math.min(100, Math.max(0, Math.round(raceStats.streak_terbaik)));
    }
    if (typeof raceStats.durasi_detik === 'number') {
      patch.durasi_detik = Math.min(86400, Math.max(0, Math.round(raceStats.durasi_detik)));
    }
  }
  const { error } = await client.from('cbt_attempts').update(patch).eq('id', attemptId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menyimpan progres ujian CBT.'));
}

export async function recordSupabaseStudentViolation(params: {
  attemptId: string;
  reason: string;
  currentCount: number;
  currentLogs: CbtViolationLog[];
  maxPelanggaran: number;
  answers: Record<string, string>;
  answeredCount: number;
}): Promise<{ pelanggaran_count: number; pelanggaran_logs: CbtViolationLog[]; status: CbtAttemptStatus }> {
  const client = getSb();
  const nextCount = params.currentCount + 1;
  const newLog: CbtViolationLog = {
    waktu: new Date().toLocaleTimeString('id-ID'),
    alasan: clampString(params.reason, 180),
  };
  const nextLogs = [...params.currentLogs, newLog].slice(-BLUEPRINT_LIMITS.CBT_LOGS_MAX);
  const nextStatus: CbtAttemptStatus = nextCount >= params.maxPelanggaran ? 'terkunci' : 'sedang_mengerjakan';

  const { error } = await client
    .from('cbt_attempts')
    .update({
      answers: params.answers,
      answered_count: params.answeredCount,
      pelanggaran_count: nextCount,
      pelanggaran_logs: nextLogs,
      status: nextStatus,
    })
    .eq('id', params.attemptId);

  if (error) throw new Error(extractSupabaseError(error, 'Gagal mencatat pelanggaran ujian CBT.'));
  return { pelanggaran_count: nextCount, pelanggaran_logs: nextLogs, status: nextStatus };
}

export async function submitSupabaseStudentCbtAttempt(
  attemptId: string,
  answers: Record<string, string>,
  exam: CbtExam,
  raceStats?: { poin_balapan?: number; streak_terbaik?: number; durasi_detik?: number }
) {
  const client = getSb();
  let benarCount = 0;
  let totalPg = 0;
  let earnedWeight = 0;
  let totalPgWeight = 0;

  for (const q of exam.questions) {
    if (q.bentuk_soal === 'Pilihan Ganda') {
      totalPg++;
      const weight = Math.max(1, Number(q.skor) || 1);
      totalPgWeight += weight;
      const chosen = String(answers[q.id] || '').trim().toUpperCase();
      if (chosen) {
        const chosenDigest = await computeAnswerDigest(exam.id, q.id, chosen);
        if (chosenDigest === q.answer_digest) {
          benarCount++;
          earnedWeight += weight;
        }
      }
    }
  }

  const nilaiSkor = totalPgWeight > 0 ? Math.round((earnedWeight / totalPgWeight) * 100) : 0;
  const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
  const selesaiAt = new Date().toISOString();
  const poinBalapan = Math.min(1000000, Math.max(0, Math.round(raceStats?.poin_balapan ?? benarCount * 1000)));
  const durasiDetik = Math.min(86400, Math.max(0, Math.round(raceStats?.durasi_detik ?? 0)));
  const streakTerbaik = Math.min(100, Math.max(0, Math.round(raceStats?.streak_terbaik ?? 0)));

  const { error } = await client
    .from('cbt_attempts')
    .update({
      answers,
      answered_count: answeredCount,
      total_pg: totalPg,
      benar_count: benarCount,
      nilai_skor: nilaiSkor,
      poin_balapan: poinBalapan,
      durasi_detik: durasiDetik,
      streak_terbaik: streakTerbaik,
      status: 'selesai',
      selesai_at: selesaiAt,
    })
    .eq('id', attemptId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal mengirim jawaban ujian CBT.'));

  return {
    benar_count: benarCount,
    total_pg: totalPg,
    nilai_skor: nilaiSkor,
    poin_balapan: poinBalapan,
    durasi_detik: durasiDetik,
    streak_terbaik: streakTerbaik,
    selesai_at: selesaiAt,
  };
}

export function subscribeSupabaseExamAttempts(
  examId: string,
  teacherId: string,
  onData: (attempts: CbtAttempt[]) => void,
  onError?: (message: string) => void
): () => void {
  const client = getSb();
  const refresh = async () => {
    const { data, error } = await client
      .from('cbt_attempts')
      .select('*')
      .eq('exam_id', examId)
      .order('updated_at', { ascending: false });
    if (error) {
      if (onError) onError(extractSupabaseError(error, 'Gagal memantau peserta ujian CBT.'));
      return;
    }
    onData((data || []).map(mapCbtAttemptRow));
  };

  void refresh();
  const ch = client
    .channel(`cbt_attempts_${examId}_${teacherId}_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'cbt_attempts', filter: `exam_id=eq.${examId}` },
      () => void refresh()
    )
    .subscribe();

  return () => {
    void client.removeChannel(ch);
  };
}

export async function updateSupabaseAttemptByTeacher(
  attemptId: string,
  patch: Partial<Pick<CbtAttempt, 'status' | 'pelanggaran_count' | 'pelanggaran_logs' | 'nilai_skor' | 'benar_count' | 'total_pg' | 'selesai_at'>>
): Promise<void> {
  const client = getSb();
  const { error } = await client.from('cbt_attempts').update(patch).eq('id', attemptId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memperbarui status peserta ujian.'));
}

export async function deleteSupabaseAttemptByTeacher(attemptId: string): Promise<void> {
  const client = getSb();
  const { error } = await client.from('cbt_attempts').delete().eq('id', attemptId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menghapus sesi peserta ujian.'));
}

export async function listSupabaseAllAttemptsForTeacher(
  teacherId: string,
  includeAll = false
): Promise<CbtAttempt[]> {
  const client = getSb();
  let q = client.from('cbt_attempts').select('*').order('updated_at', { ascending: false });
  if (!includeAll) {
    q = q.eq('teacher_id', teacherId);
  }
  const { data, error } = await q;
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memuat rekap nilai CBT dari Supabase.'));
  return (data || []).map(mapCbtAttemptRow);
}

export function subscribeSupabaseTeacherAllAttempts(
  teacherId: string,
  onData: (attempts: CbtAttempt[]) => void,
  onError?: (message: string) => void,
  includeAll = false
): () => void {
  const client = getSb();
  let timer: number | null = null;
  const refresh = async () => {
    let q = client.from('cbt_attempts').select('*').order('updated_at', { ascending: false });
    if (!includeAll) {
      q = q.eq('teacher_id', teacherId);
    }
    const { data, error } = await q;
    if (error) {
      if (onError) onError(extractSupabaseError(error, 'Gagal menyinkronkan data pengerjaan ujian siswa.'));
      return;
    }
    onData((data || []).map(mapCbtAttemptRow));
  };

  const debouncedRefresh = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      void refresh();
    }, 250);
  };

  void refresh();
  const filterConfig = includeAll
    ? { event: '*', schema: 'public', table: 'cbt_attempts' as const }
    : { event: '*', schema: 'public', table: 'cbt_attempts' as const, filter: `teacher_id=eq.${teacherId}` };
  const ch = client
    .channel(`cbt_all_attempts_${includeAll ? 'all' : teacherId}_${Date.now()}`)
    .on('postgres_changes', filterConfig as any, debouncedRefresh)
    .subscribe();

  return () => {
    if (timer !== null) window.clearTimeout(timer);
    void client.removeChannel(ch);
  };
}

function normalizeBroadcastList(raw: unknown): CbtBroadcastMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object'))
    .slice(0, 15)
    .map((m) => ({
      id: sanitizeValidId(String(m.id || ''), 'brd'),
      judul: clampString(m.judul || 'Pengumuman Guru PAI', 120),
      isi: clampString(m.isi || '', 800),
      kategori: (['Pemberitahuan Ujian', 'Pengumuman Penting', 'Jadwal & Tata Tertib'].includes(String(m.kategori))
        ? m.kategori
        : 'Pengumuman Penting') as BroadcastKategori,
      prioritas: (m.prioritas === 'penting' ? 'penting' : 'normal') as BroadcastPrioritas,
      target_exam_id: clampString(m.target_exam_id || 'ALL', 128) || 'ALL',
      target_exam_name: clampString(m.target_exam_name || 'Semua Ujian CBT', 200) || 'Semua Ujian CBT',
      target_kelas: clampString(m.target_kelas || 'ALL', 64) || 'ALL',
      pengirim: clampString(m.pengirim || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
      aktif: m.aktif !== false,
      created_at: String(m.created_at || new Date().toISOString()),
    }))
    .filter((m) => m.isi.length > 0);
}

export async function getSupabaseTeacherBroadcastMessages(teacherId: string): Promise<CbtBroadcastMessage[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('cbt_broadcast_channels')
    .select('messages')
    .eq('teacher_id', teacherId)
    .maybeSingle();
  if (error || !data) return [];
  return normalizeBroadcastList(data.messages);
}

export function subscribeSupabaseTeacherBroadcastMessages(
  teacherId: string,
  onData: (messages: CbtBroadcastMessage[]) => void,
  onError?: (message: string) => void
): () => void {
  const client = getSb();
  const refresh = async () => {
    const { data, error } = await client
      .from('cbt_broadcast_channels')
      .select('messages')
      .eq('teacher_id', teacherId)
      .maybeSingle();
    if (error) {
      if (onError) onError(extractSupabaseError(error, 'Gagal memuat pesan siaran dari Supabase.'));
      return;
    }
    onData(normalizeBroadcastList(data?.messages));
  };

  void refresh();
  const ch = client
    .channel(`cbt_broadcast_${teacherId}_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'cbt_broadcast_channels', filter: `teacher_id=eq.${teacherId}` },
      () => void refresh()
    )
    .subscribe();

  return () => {
    void client.removeChannel(ch);
  };
}

export async function saveSupabaseTeacherBroadcastMessages(
  teacherId: string,
  ownerName: string,
  messages: CbtBroadcastMessage[]
): Promise<CbtBroadcastMessage[]> {
  const client = getSb();
  const { error } = await client
    .from('cbt_broadcast_channels')
    .upsert(
      {
        teacher_id: teacherId,
        owner_name: clampString(ownerName || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
        messages: messages.slice(0, 15),
      },
      { onConflict: 'teacher_id' }
    );
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menyimpan pesan siaran CBT ke Supabase.'));
  return messages.slice(0, 15);
}

// --- Forum Diskusi PAI ---

function mapPaiDiscussionRow(row: Record<string, any>): PaiDiscussionPost {
  const likes = Array.isArray(row.likes) ? row.likes.map(String) : [];
  const replies: PaiDiscussionReply[] = Array.isArray(row.replies)
    ? row.replies.map((r: any, idx: number) => ({
        id: String(r?.id || `rep_${idx + 1}`),
        authorId: String(r?.authorId || ''),
        authorName: String(r?.authorName || 'Guru PAI'),
        isi: String(r?.isi || ''),
        created_at: String(r?.created_at || new Date().toISOString()),
      }))
    : [];

  return {
    id: String(row.id || ''),
    authorId: String(row.author_id || ''),
    authorName: String(row.author_name || 'Guru PAI'),
    kategori: (['Materi Ajar', 'Tips Mengajar', 'Praktik Baik', 'Tanya Jawab'].includes(row.kategori)
      ? row.kategori
      : 'Materi Ajar') as DiscussionCategory,
    judul: String(row.judul || ''),
    isi: String(row.isi || ''),
    tautan_materi: String(row.tautan_materi || ''),
    shared: row.shared !== false,
    likes,
    replies,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export function subscribeSupabasePaiDiscussions(
  onData: (posts: PaiDiscussionPost[]) => void,
  onError?: (msg: string) => void
): () => void {
  const client = getSb();
  const refresh = async () => {
    const { data, error } = await client
      .from('pai_discussions')
      .select('*')
      .eq('shared', true)
      .order('created_at', { ascending: false });
    if (error) {
      if (onError) onError(extractSupabaseError(error, 'Gagal memuat Ruang Diskusi PAI.'));
      return;
    }
    onData((data || []).map(mapPaiDiscussionRow));
  };

  void refresh();
  const ch = client
    .channel(`pai_discussions_${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pai_discussions' }, () => void refresh())
    .subscribe();

  return () => {
    void client.removeChannel(ch);
  };
}

export async function createSupabasePaiDiscussionPost(
  user: AuthUser,
  input: { kategori: DiscussionCategory; judul: string; isi: string; tautan_materi: string }
): Promise<void> {
  const client = getSb();
  const { error } = await client.from('pai_discussions').insert({
    author_id: user.id,
    author_name: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
    kategori: input.kategori,
    judul: input.judul,
    isi: input.isi,
    tautan_materi: input.tautan_materi,
    shared: true,
    likes: [],
    replies: [],
  });
  if (error) throw new Error(extractSupabaseError(error, 'Gagal mempublikasikan topik diskusi.'));
}

export async function updateSupabasePaiDiscussionPost(
  postId: string,
  patch: { replies?: PaiDiscussionReply[]; likes?: string[] }
): Promise<void> {
  const client = getSb();
  const { error } = await client.from('pai_discussions').update(patch).eq('id', postId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memperbarui topik diskusi.'));
}

export async function deleteSupabasePaiDiscussionPost(postId: string): Promise<void> {
  const client = getSb();
  const { error } = await client.from('pai_discussions').delete().eq('id', postId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menghapus topik diskusi.'));
}

// --- Presensi QR Realtime ---

function mapPresensiSessionRow(row: Record<string, any>): PresensiQrSession {
  return {
    id: String(row.id || ''),
    ownerId: String(row.owner_id || ''),
    ownerName: String(row.owner_name || ''),
    kelas: String(row.kelas || ''),
    tanggal: String(row.tanggal || ''),
    materi: String(row.materi || ''),
    semester: String(row.semester || 'Ganjil'),
    tahun_pelajaran: String(row.tahun_pelajaran || '2026/2027'),
    aktif: Boolean(row.aktif),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

function mapPresensiCheckinRow(row: Record<string, any>): PresensiQrCheckin {
  return {
    id: String(row.id || ''),
    sessionId: String(row.session_id || ''),
    teacherId: String(row.teacher_id || ''),
    nis_nisn: String(row.nis_nisn || ''),
    nama_siswa: String(row.nama_siswa || ''),
    kelas: String(row.kelas || ''),
    status: (['Hadir', 'Izin', 'Sakit'].includes(row.status) ? row.status : 'Hadir') as PresensiQrStatus,
    keterangan: String(row.keterangan || ''),
    waktu_absen: String(row.waktu_absen || ''),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export function subscribeSupabaseTeacherPresensiSessions(
  teacherId: string,
  onData: (sessions: PresensiQrSession[]) => void,
  onError?: (msg: string) => void
): () => void {
  const client = getSb();
  const refresh = async () => {
    const { data, error } = await client
      .from('presensi_qr_sessions')
      .select('*')
      .eq('owner_id', teacherId)
      .order('created_at', { ascending: false });
    if (error) {
      if (onError) onError(extractSupabaseError(error, 'Gagal memuat sesi presensi QR.'));
      return;
    }
    onData((data || []).map(mapPresensiSessionRow));
  };

  void refresh();
  const ch = client
    .channel(`qr_sessions_${teacherId}_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'presensi_qr_sessions', filter: `owner_id=eq.${teacherId}` },
      () => void refresh()
    )
    .subscribe();

  return () => {
    void client.removeChannel(ch);
  };
}

export function subscribeSupabaseTeacherPresensiCheckins(
  teacherId: string,
  onData: (checkins: PresensiQrCheckin[]) => void,
  onError?: (msg: string) => void
): () => void {
  const client = getSb();
  const refresh = async () => {
    const { data, error } = await client
      .from('presensi_qr_checkins')
      .select('*')
      .eq('teacher_id', teacherId)
      .order('waktu_absen', { ascending: false });
    if (error) {
      if (onError) onError(extractSupabaseError(error, 'Gagal menyinkronkan presensi QR siswa.'));
      return;
    }
    onData((data || []).map(mapPresensiCheckinRow));
  };

  void refresh();
  const ch = client
    .channel(`qr_checkins_${teacherId}_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'presensi_qr_checkins', filter: `teacher_id=eq.${teacherId}` },
      () => void refresh()
    )
    .subscribe();

  return () => {
    void client.removeChannel(ch);
  };
}

export async function createSupabasePresensiQrSession(
  user: AuthUser,
  input: { kelas: string; tanggal: string; materi: string; semester: string; tahun_pelajaran: string }
): Promise<PresensiQrSession> {
  const client = getSb();
  const id = makeTextId('QRP');
  const { data, error } = await client
    .from('presensi_qr_sessions')
    .insert({
      id,
      owner_id: user.id,
      owner_name: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
      kelas: input.kelas,
      tanggal: input.tanggal,
      materi: clampString(input.materi || 'Pembelajaran PAI dan Budi Pekerti', 300),
      semester: clampString(input.semester || 'Ganjil', 32),
      tahun_pelajaran: clampString(input.tahun_pelajaran || '2026/2027', 32),
      aktif: true,
    })
    .select('*')
    .single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal membuat sesi QR Presensi di Supabase.'));
  return mapPresensiSessionRow(data);
}

export async function toggleSupabasePresensiQrSessionActive(sessionId: string, nextActive: boolean): Promise<void> {
  const client = getSb();
  const { error } = await client
    .from('presensi_qr_sessions')
    .update({ aktif: nextActive })
    .eq('id', sessionId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal memperbarui status sesi QR Presensi.'));
}

export async function deleteSupabasePresensiQrSession(sessionId: string): Promise<void> {
  const client = getSb();
  const { error } = await client.from('presensi_qr_sessions').delete().eq('id', sessionId);
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menghapus sesi QR Presensi.'));
}

export async function getSupabasePublicPresensiQrSession(sessionId: string): Promise<PresensiQrSession | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('presensi_qr_sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle();
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal memuat sesi presensi QR dari Supabase.'));
  }
  if (!data) return null;
  return mapPresensiSessionRow(data);
}

export async function getSupabaseStudentExistingQrCheckin(
  sessionId: string,
  nis: string
): Promise<PresensiQrCheckin | null> {
  if (!supabase) return null;
  const checkinId = sanitizeValidId(`${sanitizeValidId(sessionId)}_${nis}`);
  const { data, error } = await supabase
    .from('presensi_qr_checkins')
    .select('*')
    .eq('id', checkinId)
    .maybeSingle();
  if (error) {
    throw new Error(extractSupabaseError(error, 'Gagal memeriksa status presensi QR di Supabase.'));
  }
  if (!data) return null;
  return mapPresensiCheckinRow(data);
}

export async function submitSupabaseStudentQrCheckin(input: {
  session: PresensiQrSession;
  nis_nisn: string;
  nama_siswa: string;
  kelas: string;
  status: PresensiQrStatus;
  keterangan?: string;
}): Promise<PresensiQrCheckin> {
  const client = getSb();
  const nis = normalizeNisId(input.nis_nisn);
  const cleanSessionId = sanitizeValidId(input.session.id);
  const checkinId = sanitizeValidId(`${cleanSessionId}_${nis}`);

  const existing = await getSupabaseStudentExistingQrCheckin(cleanSessionId, nis);
  if (existing) return existing;

  const waktuAbsen = new Date().toISOString();
  const { data, error } = await client
    .from('presensi_qr_checkins')
    .insert({
      id: checkinId,
      session_id: cleanSessionId,
      teacher_id: input.session.ownerId,
      nis_nisn: nis,
      nama_siswa: clampString(input.nama_siswa, BLUEPRINT_LIMITS.NAMA_MAX),
      kelas: clampString(input.kelas, BLUEPRINT_LIMITS.KELAS_MAX),
      status: input.status,
      keterangan: clampString(input.keterangan || '', 300),
      waktu_absen: waktuAbsen,
    })
    .select('*')
    .single();
  if (error) throw new Error(extractSupabaseError(error, 'Gagal menyimpan presensi QR siswa ke Supabase.'));
  return mapPresensiCheckinRow(data);
}

// --- Generic Realtime Subscriptions for Dashboard, ModuleCrud & Wali Kelas ---

export function subscribeSupabaseWorkspaceChanges(
  userId: string,
  tables: Array<'administrasi_items' | 'wali_kelas_items' | 'school_settings'>,
  onChange: () => void,
  sheetFilter?: SheetName
): () => void {
  if (!supabase || tables.length === 0) return () => {};
  const client = supabase;
  let timer: number | null = null;
  const trigger = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      onChange();
    }, 250);
  };

  let channel = client.channel(`ws_${userId}_${sheetFilter || 'all'}_${Date.now()}`);
  for (const tbl of tables) {
    if (tbl === 'administrasi_items' && sheetFilter) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: tbl, filter: `sheet=eq.${sheetFilter}` },
        trigger
      );
    } else {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: tbl }, trigger);
    }
  }
  channel.subscribe();

  return () => {
    if (timer !== null) window.clearTimeout(timer);
    void client.removeChannel(channel);
  };
}
