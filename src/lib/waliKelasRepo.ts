import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { AuthUser, WaliKelasRecord, WaliKelasStoredModulId } from '../types/administrasi';
import { apiFetch } from '../utils/api';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { isSupabaseSession } from './supabase';
import {
  bulkCreateSupabaseWaliKelasItems,
  createSupabaseWaliKelasItem,
  deleteSupabaseWaliKelasItem,
  listSupabaseWaliKelasItems,
  updateSupabaseWaliKelasItem,
} from './supabaseRepo';
import { BLUEPRINT_LIMITS, clampString, sanitizeValidId } from './validationConstants';

const WALI_KELAS_COL = 'wali_kelas_items';
const BOOTSTRAPPED_ADMIN_EMAIL = 'datakeluarga12@gmail.com';
const WALI_DATA_KEYS_MAX = 35;

const RESERVED_KEYS = new Set([
  'id',
  'owner_id',
  'ownerId',
  'owner_name',
  'ownerName',
  'kelas',
  'tahun_pelajaran',
  'tahunPelajaran',
  'semester',
  'modul',
  'data',
  'created_at',
  'updated_at',
  'createdAt',
  'updatedAt',
]);

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function makeDocId(prefix = 'WK'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return sanitizeValidId(`${prefix}_${rand}`);
}

function sanitizeNestedValue(value: unknown, depth = 0): string | number | boolean | Record<string, any> | any[] {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    return value.length > BLUEPRINT_LIMITS.FIELD_TEXT_MAX
      ? value.slice(0, BLUEPRINT_LIMITS.FIELD_TEXT_MAX)
      : value;
  }
  if (depth >= 2) {
    return clampString(String(value), 500);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 80).map((item) => sanitizeNestedValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 120) break;
      if (!k || v === undefined) continue;
      const cleanKey = clampString(k, 64);
      if (!cleanKey) continue;
      out[cleanKey] = sanitizeNestedValue(v, depth + 1);
      count++;
    }
    return out;
  }
  return clampString(String(value), 500);
}

export function sanitizeWaliDataMap(raw: Record<string, unknown>): Record<string, any> {
  const out: Record<string, any> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw || {})) {
    if (count >= WALI_DATA_KEYS_MAX) break;
    if (!k || RESERVED_KEYS.has(k) || v === undefined) continue;
    const cleanKey = clampString(k, 64);
    if (!cleanKey) continue;
    out[cleanKey] = sanitizeNestedValue(v, 0);
    count++;
  }
  return out;
}

function docToWaliKelasRecord(id: string, raw: Record<string, any>): WaliKelasRecord {
  const dataMap = raw.data && typeof raw.data === 'object' ? raw.data : {};
  const kelas = String(raw.kelas || '');
  const tahun_pelajaran = String(raw.tahunPelajaran || '');
  const semester = String(raw.semester || '');
  return {
    ...dataMap,
    id,
    owner_id: String(raw.ownerId || ''),
    owner_name: String(raw.ownerName || ''),
    kelas,
    tahun_pelajaran,
    semester,
    modul: raw.modul as WaliKelasStoredModulId,
    data: dataMap,
    created_at: toIsoString(raw.createdAt),
    updated_at: toIsoString(raw.updatedAt ?? raw.createdAt),
  };
}

export async function listWaliKelasItems(
  currentUser: AuthUser,
  options: { scope?: 'mine' | 'all' } = {}
): Promise<WaliKelasRecord[]> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return listSupabaseWaliKelasItems(currentUser, options);
  }
  if (!auth.currentUser) {
    const scope = options.scope || 'all';
    const res = await apiFetch<{ items: Array<Record<string, any>> }>(
      `/api/local-wali-kelas?scope=${encodeURIComponent(scope)}`
    );
    const records = (res.items || []).map((item) => docToWaliKelasRecord(String(item.id || ''), item));
    return records.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  }

  const colRef = collection(db, WALI_KELAS_COL);
  const isBootstrappedAdmin =
    (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && options.scope !== 'mine';

  const records: WaliKelasRecord[] = [];
  try {
    const snap = isBootstrappedAdmin
      ? await getDocs(colRef)
      : await getDocs(query(colRef, where('ownerId', '==', currentUser.id)));
    for (const d of snap.docs) {
      records.push(docToWaliKelasRecord(d.id, d.data()));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, WALI_KELAS_COL);
  }

  return records.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
}

export interface WaliKelasWriteInput {
  kelas: string;
  tahun_pelajaran: string;
  semester: string;
  modul: WaliKelasStoredModulId;
  data: Record<string, any>;
}

function buildPayload(currentUser: AuthUser, input: WaliKelasWriteInput) {
  const ownerId = sanitizeValidId(currentUser.id);
  const ownerName = clampString(currentUser.nama_lengkap || 'Wali Kelas', BLUEPRINT_LIMITS.NAMA_MAX) || 'Wali Kelas';
  const kelas = clampString(input.kelas || 'X TKJ 1', BLUEPRINT_LIMITS.KELAS_MAX) || 'X TKJ 1';
  const tahunPelajaran = clampString(input.tahun_pelajaran || '2026/2027', BLUEPRINT_LIMITS.TAHUN_MAX);
  const semester = clampString(input.semester || 'Ganjil', BLUEPRINT_LIMITS.SEMESTER_MAX);
  const data = sanitizeWaliDataMap(input.data);

  return {
    ownerId,
    ownerName,
    kelas,
    tahunPelajaran,
    semester,
    modul: input.modul,
    data,
  };
}

export async function createWaliKelasItem(
  currentUser: AuthUser,
  input: WaliKelasWriteInput
): Promise<WaliKelasRecord> {
  const payload = buildPayload(currentUser, input);
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return createSupabaseWaliKelasItem(currentUser, payload);
  }
  if (!auth.currentUser) {
    const res = await apiFetch<{ item: Record<string, any> }>('/api/local-wali-kelas', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return docToWaliKelasRecord(String(res.item.id || ''), res.item);
  }

  const id = makeDocId('WK');
  try {
    await setDoc(doc(db, WALI_KELAS_COL, id), {
      id,
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${WALI_KELAS_COL}/${id}`);
  }
  const nowIso = new Date().toISOString();
  return docToWaliKelasRecord(id, { ...payload, createdAt: nowIso, updatedAt: nowIso });
}

export async function bulkCreateWaliKelasItems(
  currentUser: AuthUser,
  items: WaliKelasWriteInput[]
): Promise<WaliKelasRecord[]> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    const payloads = items.map((item) => buildPayload(currentUser, item));
    return bulkCreateSupabaseWaliKelasItems(currentUser, payloads);
  }
  if (!auth.currentUser) {
    const created: WaliKelasRecord[] = [];
    const chunkSize = 350;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunkPayloads = items.slice(i, i + chunkSize).map((item) => buildPayload(currentUser, item));
      const res = await apiFetch<{ items: Array<Record<string, any>> }>('/api/local-wali-kelas/bulk', {
        method: 'POST',
        body: JSON.stringify({ items: chunkPayloads }),
      });
      for (const saved of res.items || []) {
        created.push(docToWaliKelasRecord(String(saved.id || ''), saved));
      }
    }
    return created;
  }

  const created: WaliKelasRecord[] = [];
  const nowIso = new Date().toISOString();
  const chunkSize = 350;

  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const id = makeDocId('WK');
      const payload = buildPayload(currentUser, item);
      batch.set(doc(db, WALI_KELAS_COL, id), {
        id,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      created.push(docToWaliKelasRecord(id, { ...payload, createdAt: nowIso, updatedAt: nowIso }));
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, WALI_KELAS_COL);
    }
  }
  return created;
}

export async function updateWaliKelasItem(
  id: string,
  currentUser: AuthUser,
  input: WaliKelasWriteInput,
  existingOwnerId?: string,
  existingCreatedAt?: string
): Promise<WaliKelasRecord> {
  const cleanId = sanitizeValidId(id);
  const payload = buildPayload(currentUser, input);
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return updateSupabaseWaliKelasItem(id, currentUser, payload);
  }
  if (!auth.currentUser) {
    const res = await apiFetch<{ item: Record<string, any> }>(
      `/api/local-wali-kelas/${encodeURIComponent(cleanId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    return docToWaliKelasRecord(String(res.item.id || cleanId), res.item);
  }

  try {
    await updateDoc(doc(db, WALI_KELAS_COL, cleanId), {
      ownerName: payload.ownerName,
      kelas: payload.kelas,
      tahunPelajaran: payload.tahunPelajaran,
      semester: payload.semester,
      data: payload.data,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${WALI_KELAS_COL}/${cleanId}`);
  }
  const nowIso = new Date().toISOString();
  return docToWaliKelasRecord(cleanId, {
    ...payload,
    ownerId: existingOwnerId || payload.ownerId,
    createdAt: existingCreatedAt || nowIso,
    updatedAt: nowIso,
  });
}

export async function upsertWaliKelasSingleton(
  currentUser: AuthUser,
  existingRecord: WaliKelasRecord | null | undefined,
  input: WaliKelasWriteInput
): Promise<WaliKelasRecord> {
  if (existingRecord?.id) {
    return updateWaliKelasItem(
      existingRecord.id,
      currentUser,
      input,
      existingRecord.owner_id,
      existingRecord.created_at
    );
  }
  return createWaliKelasItem(currentUser, input);
}

export async function deleteWaliKelasItem(id: string): Promise<void> {
  if (isSupabaseSession()) {
    return deleteSupabaseWaliKelasItem(id);
  }
  const cleanId = sanitizeValidId(id);
  if (!auth.currentUser) {
    await apiFetch(`/api/local-wali-kelas/${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
    });
    return;
  }

  try {
    await deleteDoc(doc(db, WALI_KELAS_COL, cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${WALI_KELAS_COL}/${cleanId}`);
  }
}
