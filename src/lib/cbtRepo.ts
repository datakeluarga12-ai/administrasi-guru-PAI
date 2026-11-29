import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { apiFetch } from '../utils/api';
import {
  createSheetRecord,
  extractDisplayError,
  listSheetRows,
} from './firestoreRepo';
import { isSupabaseConfigured, isSupabaseSession } from './supabase';
import {
  deleteSupabaseAttemptByTeacher,
  deleteSupabaseCbtExam,
  getSupabasePublicCbtExam,
  getSupabaseStudentAttemptById,
  getSupabaseTeacherBroadcastMessages,
  listSupabaseAllAttemptsForTeacher,
  listSupabaseTeacherCbtExams,
  lookupSupabaseStudentByNis,
  recordSupabaseStudentViolation,
  regenerateSupabaseCbtExamToken,
  saveSupabaseCbtExam,
  saveSupabaseStudentAttemptProgress,
  saveSupabaseTeacherBroadcastMessages,
  startSupabaseStudentCbtAttempt,
  submitSupabaseStudentCbtAttempt,
  subscribeSupabaseExamAttempts,
  subscribeSupabaseTeacherAllAttempts,
  subscribeSupabaseTeacherBroadcastMessages,
  subscribeSupabaseTeacherCbtExams,
  toggleSupabaseCbtExamActive,
  toggleSupabaseCbtExamTokenVisibility,
  updateSupabaseAttemptByTeacher,
} from './supabaseRepo';
import { BLUEPRINT_LIMITS, clampString, normalizeNisId, sanitizeValidId } from './validationConstants';
import {
  AuthUser,
  BaseRecord,
  BroadcastKategori,
  BroadcastPrioritas,
  CbtAttempt,
  CbtAttemptStatus,
  CbtBroadcastMessage,
  CbtExam,
  CbtExamAnalysisSummary,
  CbtItemAnalysisRow,
  CbtJenis,
  CbtOptionKey,
  CbtQuestionPublic,
  CbtStudentLookup,
  CbtViolationLog,
} from '../types/administrasi';

const CBT_EXAMS_COL = 'cbt_exams';
const CBT_SECRETS_COL = 'cbt_exam_secrets';
const CBT_ATTEMPTS_COL = 'cbt_attempts';
const CBT_STUDENT_LOOKUP_COL = 'cbt_student_lookup';
const CBT_BROADCASTS_COL = 'cbt_broadcast_channels';

const OPTION_KEYS: CbtOptionKey[] = ['A', 'B', 'C', 'D', 'E'];
const supabaseExamIds = new Set<string>();
const supabaseAttemptIds = new Set<string>();
const localExamIds = new Set<string>();
const localAttemptIds = new Set<string>();

function isUuidString(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

async function fetchPublicJson<T>(
  url: string,
  options?: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null; error: string }> {
  try {
    const res = await fetch(url, {
      ...options,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(options?.headers || {}),
      },
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
    if (!res.ok) {
      let msg =
        (data && typeof data === 'object' && ((data as any).error || (data as any).message)) || '';
      if (!msg && !contentType.includes('application/json')) {
        const text = (await res.text().catch(() => '')).trim();
        if (res.status === 403 && (!text || text.startsWith('<!') || text.startsWith('<html'))) {
          msg =
            'Akses ditolak oleh server/proxy (403). Pastikan mengakses melalui Shared App URL (ais-pre-...) atau muat ulang halaman.';
        } else if (text && !text.startsWith('<!') && !text.startsWith('<html')) {
          msg = text.slice(0, 240);
        }
      }
      return { ok: false, status: res.status, data: null, error: String(msg || `Permintaan gagal (${res.status})`) };
    }
    return { ok: true, status: res.status, data: data as T, error: '' };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Koneksi ke server terputus.' };
  }
}

function toIsoString(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback pure-JS deterministic 64-hex digest if SubtleCrypto unavailable in non-secure context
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

export function generateCbtToken(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export function normalizeTokenInput(raw: string): string {
  return clampString(raw, 24).toUpperCase().replace(/\s+/g, '');
}

export function normalizeAnswerKey(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase();
}

export async function computeAnswerDigest(examId: string, questionId: string, answer: string): Promise<string> {
  return sha256Hex(`${examId}:${questionId}:${normalizeAnswerKey(answer)}`);
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function listBankSoalForCbt(user: AuthUser): Promise<BaseRecord[]> {
  return listSheetRows('BANK_SOAL', user, { scope: 'mine' });
}

function mapExamDoc(id: string, data: Record<string, any>, secret?: Record<string, any> | null): CbtExam {
  const questions: CbtQuestionPublic[] = Array.isArray(data.questions)
    ? data.questions.map((q: any, idx: number) => ({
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
    id,
    ownerId: String(data.ownerId || ''),
    ownerName: String(data.ownerName || ''),
    nama_ujian: String(data.nama_ujian || ''),
    jam_mulai: String(data.jam_mulai || ''),
    jam_tutup: String(data.jam_tutup || ''),
    soal_acak: Boolean(data.soal_acak),
    opsi_acak: Boolean(data.opsi_acak),
    anti_curang: Boolean(data.anti_curang),
    max_pelanggaran: Number(data.max_pelanggaran || 3),
    aktif: Boolean(data.aktif),
    tampilkan_token: data.tampilkan_token !== false,
    jenis_cbt: data.jenis_cbt === 'quisis' ? 'quisis' : 'biasa',
    quisis_waktu_per_soal: Math.min(300, Math.max(5, Number(data.quisis_waktu_per_soal) || 30)),
    quisis_bonus_kecepatan: data.quisis_bonus_kecepatan !== false,
    quisis_tampilkan_klasemen: data.quisis_tampilkan_klasemen !== false,
    token_hash: String(data.token_hash || ''),
    bank_soal_ids: Array.isArray(data.bank_soal_ids) ? data.bank_soal_ids.map(String) : [],
    questions,
    token: secret ? String(secret.token || '') : undefined,
    answerKeys: secret && typeof secret.answerKeys === 'object' ? secret.answerKeys : undefined,
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt),
  };
}

export async function listTeacherCbtExams(user: AuthUser): Promise<CbtExam[]> {
  if (isSupabaseSession() || user.authSource === 'supabase') {
    const list = await listSupabaseTeacherCbtExams(user);
    list.forEach((e) => supabaseExamIds.add(e.id));
    return list;
  }
  if (!auth.currentUser) {
    const res = await apiFetch<{ exams: CbtExam[] }>('/api/local-cbt/exams');
    return (res.exams || []).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }
  try {
    const examsQuery = query(collection(db, CBT_EXAMS_COL), where('ownerId', '==', user.id));
    const secretsQuery = query(collection(db, CBT_SECRETS_COL), where('ownerId', '==', user.id));
    const [examSnap, secretSnap] = await Promise.all([getDocs(examsQuery), getDocs(secretsQuery)]);
    const secretMap = new Map<string, Record<string, any>>();
    secretSnap.docs.forEach((d) => {
      secretMap.set(d.id, d.data());
    });
    const list = examSnap.docs.map((d) => mapExamDoc(d.id, d.data(), secretMap.get(d.id) || null));
    return list.sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal memuat daftar ujian CBT dari Firestore.'));
  }
}

export function subscribeTeacherCbtExams(
  teacherId: string,
  onData: (exams: CbtExam[]) => void,
  onError?: (message: string) => void,
  options?: { includeAll?: boolean }
): () => void {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return subscribeSupabaseTeacherCbtExams(teacherId, onData, onError, Boolean(options?.includeAll));
  }
  if (!auth.currentUser) {
    let active = true;
    apiFetch<{ exams: CbtExam[] }>('/api/local-cbt/exams')
      .then((res) => {
        if (!active) return;
        const list = (res.exams || []).sort(
          (a, b) => (new Date(a.jam_mulai).getTime() || 0) - (new Date(b.jam_mulai).getTime() || 0)
        );
        onData(list);
      })
      .catch((err) => {
        if (active && onError) onError(extractDisplayError(err, 'Gagal memuat jadwal ujian CBT.'));
      });
    return () => {
      active = false;
    };
  }
  const examsQuery = query(collection(db, CBT_EXAMS_COL), where('ownerId', '==', teacherId));
  return onSnapshot(
    examsQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => mapExamDoc(d.id, d.data(), null))
        .sort((a, b) => {
          const aStart = new Date(a.jam_mulai).getTime() || 0;
          const bStart = new Date(b.jam_mulai).getTime() || 0;
          return aStart - bStart;
        });
      onData(list);
    },
    (err) => {
      const msg = extractDisplayError(err, 'Gagal menyinkronkan jadwal ujian CBT dari Firestore.');
      console.error('Firestore CBT Calendar Sync Error:', err);
      if (onError) onError(msg);
    }
  );
}

export interface SaveCbtExamInput {
  id?: string;
  nama_ujian: string;
  jam_mulai: string;
  jam_tutup: string;
  soal_acak: boolean;
  opsi_acak: boolean;
  anti_curang: boolean;
  max_pelanggaran: number;
  aktif: boolean;
  tampilkan_token?: boolean;
  jenis_cbt?: CbtJenis;
  quisis_waktu_per_soal?: number;
  quisis_bonus_kecepatan?: boolean;
  quisis_tampilkan_klasemen?: boolean;
  token: string;
  selectedBankSoal: BaseRecord[];
}

export async function saveCbtExam(user: AuthUser, input: SaveCbtExamInput): Promise<CbtExam> {
  const namaUjian = clampString(input.nama_ujian, BLUEPRINT_LIMITS.CBT_TITLE_MAX);
  if (!namaUjian) throw new Error('Nama ujian wajib diisi.');
  if (!input.jam_mulai || !input.jam_tutup) throw new Error('Jam mulai dan jam tutup ujian wajib diisi.');
  if (new Date(input.jam_tutup).getTime() <= new Date(input.jam_mulai).getTime()) {
    throw new Error('Jam tutup ujian harus lebih akhir dari jam mulai.');
  }
  if (!input.selectedBankSoal || input.selectedBankSoal.length === 0) {
    throw new Error('Pilih minimal 1 butir soal dari Bank Soal.');
  }
  if (input.selectedBankSoal.length > BLUEPRINT_LIMITS.CBT_QUESTIONS_MAX) {
    throw new Error(`Maksimal ${BLUEPRINT_LIMITS.CBT_QUESTIONS_MAX} butir soal per ujian CBT.`);
  }

  const normalizedToken = normalizeTokenInput(input.token || generateCbtToken());
  if (normalizedToken.length < 4 || normalizedToken.length > 24) {
    throw new Error('Token ujian harus terdiri dari 4 hingga 24 karakter.');
  }

  const examId = sanitizeValidId(input.id || `cbt_${Date.now()}_${randomHex(4)}`, 'cbt');
  const tokenHash = await sha256Hex(normalizedToken);
  const maxPelanggaran = Math.min(20, Math.max(1, Math.round(Number(input.max_pelanggaran) || 3)));
  const jenisCbt: CbtJenis = input.jenis_cbt === 'quisis' ? 'quisis' : 'biasa';
  const quisisWaktuPerSoal = Math.min(300, Math.max(5, Math.round(Number(input.quisis_waktu_per_soal) || 30)));
  const quisisBonusKecepatan = input.quisis_bonus_kecepatan !== false;
  const quisisTampilkanKlasemen = input.quisis_tampilkan_klasemen !== false;

  const answerKeys: Record<string, { kunci_jawaban: string; pembahasan: string }> = {};
  const questions: CbtQuestionPublic[] = [];
  const bankIds: string[] = [];

  for (let idx = 0; idx < input.selectedBankSoal.length; idx++) {
    const row = input.selectedBankSoal[idx];
    const qId = sanitizeValidId(String(row.id || `soal_${idx + 1}`), 'soal');
    bankIds.push(qId);

    const bentuk: 'Pilihan Ganda' | 'Uraian' = row.bentuk_soal === 'Uraian' ? 'Uraian' : 'Pilihan Ganda';
    const kunci = normalizeAnswerKey(row.kunci_jawaban || '');
    const digest = await computeAnswerDigest(examId, qId, kunci);

    questions.push({
      id: qId,
      nomor_soal: idx + 1,
      bentuk_soal: bentuk,
      pertanyaan: clampString(row.pertanyaan || '', 6000),
      opsi_a: clampString(row.opsi_a || '', 1500),
      opsi_b: clampString(row.opsi_b || '', 1500),
      opsi_c: clampString(row.opsi_c || '', 1500),
      opsi_d: clampString(row.opsi_d || '', 1500),
      opsi_e: clampString(row.opsi_e || '', 1500),
      dalil_relevan: clampString(row.dalil_relevan || '', 2000),
      skor: Math.max(1, Number(row.skor) || 1),
      answer_digest: digest,
    });

    answerKeys[qId] = {
      kunci_jawaban: kunci,
      pembahasan: clampString(row.pembahasan || '', 3000),
    };
  }

  const examRef = doc(db, CBT_EXAMS_COL, examId);
  const secretRef = doc(db, CBT_SECRETS_COL, examId);
  const isUpdate = Boolean(input.id);

  if (isSupabaseSession() || user.authSource === 'supabase') {
    const saved = await saveSupabaseCbtExam(user, {
      examId,
      isUpdate,
      nama_ujian: namaUjian,
      jam_mulai: clampString(input.jam_mulai, 40),
      jam_tutup: clampString(input.jam_tutup, 40),
      soal_acak: Boolean(input.soal_acak),
      opsi_acak: Boolean(input.opsi_acak),
      anti_curang: Boolean(input.anti_curang),
      max_pelanggaran: maxPelanggaran,
      aktif: Boolean(input.aktif),
      tampilkan_token: input.tampilkan_token !== false,
      jenis_cbt: jenisCbt,
      quisis_waktu_per_soal: quisisWaktuPerSoal,
      quisis_bonus_kecepatan: quisisBonusKecepatan,
      quisis_tampilkan_klasemen: quisisTampilkanKlasemen,
      token: normalizedToken,
      token_hash: tokenHash,
      bank_soal_ids: bankIds,
      questions,
      answerKeys,
    });
    supabaseExamIds.add(saved.id);
    return saved;
  }

  if (!auth.currentUser) {
    const nowIso = new Date().toISOString();
    const localExam: CbtExam = {
      id: examId,
      ownerId: user.id,
      ownerName: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
      nama_ujian: namaUjian,
      jam_mulai: clampString(input.jam_mulai, 40),
      jam_tutup: clampString(input.jam_tutup, 40),
      soal_acak: Boolean(input.soal_acak),
      opsi_acak: Boolean(input.opsi_acak),
      anti_curang: Boolean(input.anti_curang),
      max_pelanggaran: maxPelanggaran,
      aktif: Boolean(input.aktif),
      tampilkan_token: input.tampilkan_token !== false,
      jenis_cbt: jenisCbt,
      quisis_waktu_per_soal: quisisWaktuPerSoal,
      quisis_bonus_kecepatan: quisisBonusKecepatan,
      quisis_tampilkan_klasemen: quisisTampilkanKlasemen,
      token_hash: tokenHash,
      bank_soal_ids: bankIds,
      questions,
      token: normalizedToken,
      answerKeys,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const res = await apiFetch<{ exam: CbtExam }>('/api/local-cbt/exams', {
      method: 'POST',
      body: JSON.stringify({ exam: localExam }),
    });
    return res.exam || localExam;
  }

  try {
    if (isUpdate) {
      await Promise.all([
        updateDoc(examRef, {
          ownerName: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
          nama_ujian: namaUjian,
          jam_mulai: clampString(input.jam_mulai, 40),
          jam_tutup: clampString(input.jam_tutup, 40),
          soal_acak: Boolean(input.soal_acak),
          opsi_acak: Boolean(input.opsi_acak),
          anti_curang: Boolean(input.anti_curang),
          max_pelanggaran: maxPelanggaran,
          aktif: Boolean(input.aktif),
          tampilkan_token: input.tampilkan_token !== false,
          jenis_cbt: jenisCbt,
          quisis_waktu_per_soal: quisisWaktuPerSoal,
          quisis_bonus_kecepatan: quisisBonusKecepatan,
          quisis_tampilkan_klasemen: quisisTampilkanKlasemen,
          token_hash: tokenHash,
          bank_soal_ids: bankIds,
          questions,
          updatedAt: serverTimestamp(),
        }),
        updateDoc(secretRef, {
          token: normalizedToken,
          answerKeys,
          updatedAt: serverTimestamp(),
        }),
      ]);
    } else {
      await Promise.all([
        setDoc(examRef, {
          id: examId,
          ownerId: user.id,
          ownerName: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
          nama_ujian: namaUjian,
          jam_mulai: clampString(input.jam_mulai, 40),
          jam_tutup: clampString(input.jam_tutup, 40),
          soal_acak: Boolean(input.soal_acak),
          opsi_acak: Boolean(input.opsi_acak),
          anti_curang: Boolean(input.anti_curang),
          max_pelanggaran: maxPelanggaran,
          aktif: Boolean(input.aktif),
          tampilkan_token: input.tampilkan_token !== false,
          jenis_cbt: jenisCbt,
          quisis_waktu_per_soal: quisisWaktuPerSoal,
          quisis_bonus_kecepatan: quisisBonusKecepatan,
          quisis_tampilkan_klasemen: quisisTampilkanKlasemen,
          token_hash: tokenHash,
          bank_soal_ids: bankIds,
          questions,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        setDoc(secretRef, {
          examId,
          ownerId: user.id,
          token: normalizedToken,
          answerKeys,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      ]);
    }

    const [savedExam, savedSecret] = await Promise.all([getDoc(examRef), getDoc(secretRef)]);
    return mapExamDoc(examId, savedExam.data() || {}, savedSecret.data() || null);
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal menyimpan pengaturan ujian CBT.'));
  }
}

export async function regenerateCbtExamToken(examId: string): Promise<{ token: string; token_hash: string }> {
  if (isSupabaseSession()) {
    return regenerateSupabaseCbtExamToken(examId);
  }
  const nextToken = generateCbtToken();
  const nextHash = await sha256Hex(nextToken);
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/exams/${encodeURIComponent(examId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ token: nextToken, token_hash: nextHash }),
    });
    return { token: nextToken, token_hash: nextHash };
  }
  try {
    await Promise.all([
      updateDoc(doc(db, CBT_EXAMS_COL, examId), {
        token_hash: nextHash,
        updatedAt: serverTimestamp(),
      }),
      updateDoc(doc(db, CBT_SECRETS_COL, examId), {
        token: nextToken,
        updatedAt: serverTimestamp(),
      }),
    ]);
    return { token: nextToken, token_hash: nextHash };
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal membuat token ujian baru.'));
  }
}

export async function toggleCbtExamActive(examId: string, aktif: boolean): Promise<void> {
  if (isSupabaseSession()) {
    return toggleSupabaseCbtExamActive(examId, aktif);
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/exams/${encodeURIComponent(examId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ aktif: Boolean(aktif) }),
    });
    return;
  }
  try {
    await updateDoc(doc(db, CBT_EXAMS_COL, examId), {
      aktif: Boolean(aktif),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal mengubah status aktif ujian CBT.'));
  }
}

export async function toggleCbtExamTokenVisibility(examId: string, tampilkan_token: boolean): Promise<void> {
  if (isSupabaseSession()) {
    return toggleSupabaseCbtExamTokenVisibility(examId, tampilkan_token);
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/exams/${encodeURIComponent(examId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ tampilkan_token: Boolean(tampilkan_token) }),
    });
    return;
  }
  try {
    await updateDoc(doc(db, CBT_EXAMS_COL, examId), {
      tampilkan_token: Boolean(tampilkan_token),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal mengubah visibilitas menu token ujian CBT.'));
  }
}

export async function lookupStudentByNis(nisInput: string): Promise<CbtStudentLookup | null> {
  const nisId = normalizeNisId(nisInput);
  if (!nisId || nisId === '-' || !/[a-zA-Z0-9]/.test(nisId)) return null;
  let sbErrorMsg = '';
  if (isSupabaseConfigured()) {
    try {
      const sbHit = await lookupSupabaseStudentByNis(nisId);
      if (sbHit) return sbHit;
    } catch (err: any) {
      sbErrorMsg = err?.message || '';
    }
  }
  const localRes = await fetchPublicJson<{ student: CbtStudentLookup | null }>(
    `/api/public-cbt/student-lookup?nis=${encodeURIComponent(nisId)}`
  );
  if (localRes.ok && localRes.data?.student) {
    return localRes.data.student;
  }
  try {
    const snap = await getDoc(doc(db, CBT_STUDENT_LOOKUP_COL, nisId));
    if (!snap.exists()) {
      if (sbErrorMsg) throw new Error(sbErrorMsg);
      return null;
    }
    const data = snap.data();
    return {
      nis: String(data.nis || snap.id),
      nama_siswa: String(data.nama_siswa || ''),
      kelas: String(data.kelas || ''),
      tahun_pelajaran: String(data.tahun_pelajaran || ''),
      ownerId: String(data.ownerId || ''),
      created_at: toIsoString(data.createdAt),
      updated_at: toIsoString(data.updatedAt),
    };
  } catch (err) {
    if (sbErrorMsg) throw new Error(sbErrorMsg);
    if (localRes.ok) return null;
    throw new Error(extractDisplayError(err, 'Gagal mencari data siswa berdasarkan NIS.'));
  }
}

export async function deleteCbtExam(examId: string): Promise<void> {
  if (isSupabaseSession()) {
    return deleteSupabaseCbtExam(examId);
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/exams/${encodeURIComponent(examId)}`, { method: 'DELETE' });
    return;
  }
  try {
    await Promise.all([
      deleteDoc(doc(db, CBT_EXAMS_COL, examId)),
      deleteDoc(doc(db, CBT_SECRETS_COL, examId)),
    ]);
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal menghapus ujian CBT.'));
  }
}

function mapAttemptDoc(id: string, data: Record<string, any>): CbtAttempt {
  return {
    id,
    examId: String(data.examId || ''),
    teacherId: String(data.teacherId || ''),
    token_hash: String(data.token_hash || ''),
    session_hash: String(data.session_hash || ''),
    nis: typeof data.nis === 'string' && data.nis ? data.nis : undefined,
    nama_siswa: String(data.nama_siswa || ''),
    kelas: String(data.kelas || ''),
    judul_ujian: String(data.judul_ujian || ''),
    status: (data.status as CbtAttemptStatus) || 'sedang_mengerjakan',
    answers: typeof data.answers === 'object' && data.answers ? data.answers : {},
    question_order: Array.isArray(data.question_order) ? data.question_order.map(String) : [],
    option_orders: typeof data.option_orders === 'object' && data.option_orders ? data.option_orders : {},
    answered_count: Number(data.answered_count || 0),
    total_questions: Number(data.total_questions || 0),
    total_pg: Number(data.total_pg || 0),
    benar_count: Number(data.benar_count || 0),
    nilai_skor: Number(data.nilai_skor || 0),
    pelanggaran_count: Number(data.pelanggaran_count || 0),
    pelanggaran_logs: Array.isArray(data.pelanggaran_logs)
      ? data.pelanggaran_logs.map((l: any) => ({
          waktu: String(l?.waktu || ''),
          alasan: String(l?.alasan || ''),
        }))
      : [],
    poin_balapan: Number(data.poin_balapan || 0),
    durasi_detik: Number(data.durasi_detik || 0),
    streak_terbaik: Number(data.streak_terbaik || 0),
    mulai_at: String(data.mulai_at || ''),
    selesai_at: String(data.selesai_at || ''),
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt),
  };
}

export function subscribeExamAttempts(
  examId: string,
  teacherId: string,
  onData: (attempts: CbtAttempt[]) => void,
  onError?: (message: string) => void
): () => void {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return subscribeSupabaseExamAttempts(examId, teacherId, onData, onError);
  }
  if (!auth.currentUser) {
    let active = true;
    apiFetch<{ attempts: CbtAttempt[] }>(`/api/local-cbt/attempts?examId=${encodeURIComponent(examId)}`)
      .then((res) => {
        if (active) onData(res.attempts || []);
      })
      .catch((err) => {
        if (active && onError) onError(extractDisplayError(err, 'Gagal memuat peserta ujian.'));
      });
    return () => {
      active = false;
    };
  }
  const q = query(collection(db, CBT_ATTEMPTS_COL), where('teacherId', '==', teacherId));
  return onSnapshot(
    q,
    (snap) => {
      const filtered = snap.docs
        .map((d) => mapAttemptDoc(d.id, d.data()))
        .filter((a) => a.examId === examId)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      onData(filtered);
    },
    (err) => {
      if (onError) onError(extractDisplayError(err, 'Gagal memantau peserta ujian secara real-time.'));
    }
  );
}

export async function updateAttemptByTeacher(
  attemptId: string,
  patch: Partial<Pick<CbtAttempt, 'status' | 'pelanggaran_count' | 'pelanggaran_logs' | 'nilai_skor' | 'benar_count' | 'total_pg' | 'selesai_at'>>
): Promise<void> {
  if (isSupabaseSession()) {
    return updateSupabaseAttemptByTeacher(attemptId, patch);
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/attempts/${encodeURIComponent(attemptId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return;
  }
  try {
    await updateDoc(doc(db, CBT_ATTEMPTS_COL, attemptId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal memperbarui status peserta ujian.'));
  }
}

export async function deleteAttemptByTeacher(attemptId: string): Promise<void> {
  if (isSupabaseSession()) {
    return deleteSupabaseAttemptByTeacher(attemptId);
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/attempts/${encodeURIComponent(attemptId)}`, {
      method: 'DELETE',
    });
    return;
  }
  try {
    await deleteDoc(doc(db, CBT_ATTEMPTS_COL, attemptId));
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal menghapus sesi peserta ujian.'));
  }
}

export async function listAllAttemptsForTeacher(
  teacherId: string,
  options?: { includeAll?: boolean }
): Promise<CbtAttempt[]> {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return listSupabaseAllAttemptsForTeacher(teacherId, Boolean(options?.includeAll));
  }
  if (!auth.currentUser) {
    const res = await apiFetch<{ attempts: CbtAttempt[] }>('/api/local-cbt/attempts');
    return res.attempts || [];
  }
  try {
    const q = query(collection(db, CBT_ATTEMPTS_COL), where('teacherId', '==', teacherId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapAttemptDoc(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, CBT_ATTEMPTS_COL);
    throw new Error(extractDisplayError(err, 'Gagal memuat data nilai CBT untuk analisis butir soal.'));
  }
}

export function subscribeTeacherAllAttempts(
  teacherId: string,
  onData: (attempts: CbtAttempt[]) => void,
  onError?: (message: string) => void,
  options?: { includeAll?: boolean }
): () => void {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return subscribeSupabaseTeacherAllAttempts(teacherId, onData, onError, Boolean(options?.includeAll));
  }
  if (!auth.currentUser) {
    let active = true;
    const loadLocal = () => {
      apiFetch<{ attempts: CbtAttempt[] }>('/api/local-cbt/attempts')
        .then((res) => {
          if (active) onData(res.attempts || []);
        })
        .catch((err) => {
          if (active && onError) onError(extractDisplayError(err, 'Gagal memuat data peserta ujian.'));
        });
    };
    loadLocal();
    const interval = window.setInterval(loadLocal, 20000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }
  const q = query(collection(db, CBT_ATTEMPTS_COL), where('teacherId', '==', teacherId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapAttemptDoc(d.id, d.data()))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      onData(list);
    },
    (err) => {
      if (onError) onError(extractDisplayError(err, 'Gagal memantau progres ujian siswa secara real-time.'));
    }
  );
}

export async function analyzeCbtExamItems(
  exam: CbtExam,
  attempts: CbtAttempt[]
): Promise<CbtExamAnalysisSummary> {
  const finished = attempts
    .filter((a) => a.examId === exam.id && a.status === 'selesai')
    .sort((a, b) => {
      if (b.nilai_skor !== a.nilai_skor) return b.nilai_skor - a.nilai_skor;
      return b.benar_count - a.benar_count;
    });

  const nTotal = finished.length;
  const groupSize =
    nTotal >= 15 ? Math.max(1, Math.round(nTotal * 0.27)) : nTotal >= 2 ? Math.floor(nTotal / 2) : 0;

  const upperGroup = groupSize > 0 ? finished.slice(0, groupSize) : [];
  const lowerGroup = groupSize > 0 ? finished.slice(nTotal - groupSize) : [];

  const rataRataNilai =
    nTotal > 0
      ? Number((finished.reduce((acc, a) => acc + Number(a.nilai_skor || 0), 0) / nTotal).toFixed(1))
      : 0;

  const items: CbtItemAnalysisRow[] = [];

  for (let idx = 0; idx < exam.questions.length; idx++) {
    const q = exam.questions[idx];
    const kunci = normalizeAnswerKey(exam.answerKeys?.[q.id]?.kunci_jawaban || '');
    const optionCounts: Record<'A' | 'B' | 'C' | 'D' | 'E' | 'kosong', number> = {
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
      kosong: 0,
    };

    const isStudentCorrect = async (a: CbtAttempt): Promise<boolean> => {
      const chosen = normalizeAnswerKey(a.answers?.[q.id] || '');
      if (!chosen) return false;
      if (q.bentuk_soal === 'Pilihan Ganda') {
        if (kunci) return chosen === kunci;
        const digest = await computeAnswerDigest(exam.id, q.id, chosen);
        return digest === q.answer_digest;
      }
      return Boolean(kunci && chosen === kunci);
    };

    let totalCorrect = 0;
    for (const a of finished) {
      const chosen = normalizeAnswerKey(a.answers?.[q.id] || '');
      if (chosen === 'A' || chosen === 'B' || chosen === 'C' || chosen === 'D' || chosen === 'E') {
        optionCounts[chosen]++;
      } else {
        optionCounts.kosong++;
      }
      if (await isStudentCorrect(a)) totalCorrect++;
    }

    let upperCorrect = 0;
    for (const a of upperGroup) {
      if (await isStudentCorrect(a)) upperCorrect++;
    }
    let lowerCorrect = 0;
    for (const a of lowerGroup) {
      if (await isStudentCorrect(a)) lowerCorrect++;
    }

    const p = nTotal > 0 ? Number((totalCorrect / nTotal).toFixed(2)) : 0;
    const d =
      groupSize > 0 ? Number(((upperCorrect / groupSize) - (lowerCorrect / groupSize)).toFixed(2)) : 0;

    const kategoriKesulitan: CbtItemAnalysisRow['kategoriKesulitan'] =
      nTotal === 0 ? 'Belum Ada Data' : p > 0.7 ? 'Mudah' : p >= 0.3 ? 'Sedang' : 'Sukar';

    const kategoriDayaPembeda: CbtItemAnalysisRow['kategoriDayaPembeda'] =
      groupSize === 0
        ? 'Min. 2 Peserta'
        : d >= 0.4
        ? 'Sangat Baik'
        : d >= 0.2
        ? 'Baik'
        : d >= 0
        ? 'Jelek'
        : 'Sangat Jelek';

    let rekomendasi = 'Menunggu Data Peserta';
    if (q.bentuk_soal === 'Uraian') {
      rekomendasi = nTotal > 0 ? 'Soal Uraian (Koreksi Manual)' : 'Menunggu Data Peserta';
    } else if (nTotal === 0) {
      rekomendasi = 'Menunggu Data Peserta';
    } else if (groupSize === 0) {
      rekomendasi = 'Butuh Min. 2 Peserta Selesai';
    } else if (d < 0) {
      rekomendasi = 'Ganti / Periksa Kunci Jawaban';
    } else if (d < 0.2 || p === 0 || p === 1) {
      rekomendasi = 'Revisi Butir / Opsi Pengecoh';
    } else {
      rekomendasi = 'Soal Baik (Pertahankan)';
    }

    items.push({
      questionId: q.id,
      nomorSoal: q.nomor_soal || idx + 1,
      bentukSoal: q.bentuk_soal,
      pertanyaan: q.pertanyaan,
      kunciJawaban: kunci || '-',
      totalPeserta: nTotal,
      jumlahBenar: totalCorrect,
      jumlahSalah: Math.max(0, nTotal - totalCorrect),
      tingkatKesulitan: p,
      kategoriKesulitan,
      dayaPembeda: d,
      kategoriDayaPembeda,
      rekomendasi,
      optionCounts,
    });
  }

  const pgItems = items.filter((it) => it.bentukSoal === 'Pilihan Ganda');
  const rataRataKesulitan =
    pgItems.length > 0
      ? Number((pgItems.reduce((acc, it) => acc + it.tingkatKesulitan, 0) / pgItems.length).toFixed(2))
      : 0;
  const rataRataDayaPembeda =
    pgItems.length > 0
      ? Number((pgItems.reduce((acc, it) => acc + it.dayaPembeda, 0) / pgItems.length).toFixed(2))
      : 0;
  const jumlahBaik = pgItems.filter((it) => it.rekomendasi === 'Soal Baik (Pertahankan)').length;
  const jumlahPerluRevisi = pgItems.filter(
    (it) =>
      it.rekomendasi === 'Ganti / Periksa Kunci Jawaban' ||
      it.rekomendasi === 'Revisi Butir / Opsi Pengecoh'
  ).length;

  return {
    examId: exam.id,
    namaUjian: exam.nama_ujian,
    totalPesertaSelesai: nTotal,
    groupSize,
    rataRataNilai,
    rataRataKesulitan,
    rataRataDayaPembeda,
    jumlahBaik,
    jumlahPerluRevisi,
    items,
  };
}

export async function getPublicCbtExam(examId: string): Promise<CbtExam> {
  const cleanId = sanitizeValidId(examId, 'cbt');
  let sbErrorMsg = '';
  if (isSupabaseConfigured()) {
    try {
      const sbExam = await getSupabasePublicCbtExam(cleanId);
      if (sbExam) {
        supabaseExamIds.add(sbExam.id);
        return sbExam;
      }
    } catch (err: any) {
      sbErrorMsg = err?.message || '';
    }
  }

  const localRes = await fetchPublicJson<{ exam: CbtExam }>(`/api/public-cbt/exams/${encodeURIComponent(cleanId)}`);
  if (localRes.ok && localRes.data?.exam) {
    localExamIds.add(localRes.data.exam.id);
    return localRes.data.exam;
  }

  try {
    const snap = await getDoc(doc(db, CBT_EXAMS_COL, cleanId));
    if (!snap.exists()) {
      if (sbErrorMsg) throw new Error(sbErrorMsg);
      throw new Error('Ujian CBT tidak ditemukan atau link tidak valid.');
    }
    return mapExamDoc(snap.id, snap.data());
  } catch (err) {
    if (sbErrorMsg) throw new Error(sbErrorMsg);
    throw new Error(extractDisplayError(err, 'Gagal memuat ujian CBT. Pastikan link dari guru benar dan ujian sedang aktif.'));
  }
}

export async function getStudentAttemptById(attemptId: string): Promise<CbtAttempt | null> {
  if (!attemptId || attemptId.length < 24) return null;
  if (isSupabaseConfigured()) {
    const sbAttempt = await getSupabaseStudentAttemptById(attemptId).catch(() => null);
    if (sbAttempt) {
      supabaseAttemptIds.add(sbAttempt.id);
      return sbAttempt;
    }
  }
  const localRes = await fetchPublicJson<{ attempt: CbtAttempt }>(`/api/public-cbt/attempts/${encodeURIComponent(attemptId)}`);
  if (localRes.ok && localRes.data?.attempt) {
    localAttemptIds.add(localRes.data.attempt.id);
    return localRes.data.attempt;
  }
  try {
    const snap = await getDoc(doc(db, CBT_ATTEMPTS_COL, attemptId));
    if (!snap.exists()) return null;
    return mapAttemptDoc(snap.id, snap.data());
  } catch {
    return null;
  }
}

export async function startStudentCbtAttempt(params: {
  exam: CbtExam;
  nis: string;
  nama_siswa: string;
  kelas: string;
}): Promise<{ attempt: CbtAttempt; sessionSecret: string }> {
  const { exam } = params;
  const nis = normalizeNisId(params.nis);
  const namaSiswa = clampString(params.nama_siswa, BLUEPRINT_LIMITS.NAMA_MAX);
  const kelas = clampString(params.kelas, BLUEPRINT_LIMITS.KELAS_MAX);

  if (!nis) throw new Error('NIS / NISN siswa wajib diisi.');
  if (!namaSiswa || !kelas) {
    throw new Error('Data siswa belum termuat. Masukkan NIS yang terdaftar pada Data Siswa.');
  }

  if (!exam.aktif) {
    throw new Error('Ujian ini sedang dinonaktifkan oleh guru.');
  }
  if (exam.tampilkan_token === false) {
    throw new Error('Menu ujian siswa sedang disembunyikan oleh guru.');
  }

  const nowMs = Date.now();
  const startMs = new Date(exam.jam_mulai).getTime();
  const endMs = new Date(exam.jam_tutup).getTime();
  if (Number.isFinite(startMs) && nowMs < startMs) {
    throw new Error(`Ujian belum dimulai. Jadwal buka: ${new Date(startMs).toLocaleString('id-ID')}.`);
  }
  if (Number.isFinite(endMs) && nowMs > endMs) {
    throw new Error(`Waktu ujian sudah ditutup pada ${new Date(endMs).toLocaleString('id-ID')}.`);
  }

  if (
    isSupabaseConfigured() &&
    (supabaseExamIds.has(exam.id) || isUuidString(exam.ownerId))
  ) {
    const res = await startSupabaseStudentCbtAttempt({
      exam,
      nis,
      nama_siswa: namaSiswa,
      kelas,
    });
    supabaseAttemptIds.add(res.attempt.id);
    return res;
  }

  if (localExamIds.has(exam.id) || !auth.currentUser) {
    const localRes = await fetchPublicJson<{ attempt: CbtAttempt; sessionSecret: string }>(
      '/api/public-cbt/attempts',
      {
        method: 'POST',
        body: JSON.stringify({
          examId: exam.id,
          nis,
          nama_siswa: namaSiswa,
          kelas,
          tzOffsetMinutes: new Date().getTimezoneOffset(),
        }),
      }
    );
    if (!localRes.ok || !localRes.data?.attempt) {
      throw new Error(localRes.error || 'Gagal memulai sesi ujian CBT.');
    }
    localAttemptIds.add(localRes.data.attempt.id);
    return localRes.data;
  }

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

  const payload = {
    examId: exam.id,
    teacherId: exam.ownerId,
    token_hash: exam.token_hash,
    session_hash: sessionHash,
    nis,
    nama_siswa: namaSiswa,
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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, CBT_ATTEMPTS_COL, attemptId), payload);
    const created = await getDoc(doc(db, CBT_ATTEMPTS_COL, attemptId));
    return {
      attempt: mapAttemptDoc(attemptId, created.data() || payload),
      sessionSecret,
    };
  } catch (err) {
    throw new Error(extractDisplayError(err, 'Gagal memulai sesi ujian CBT.'));
  }
}

export async function saveStudentAttemptProgress(
  attemptId: string,
  answers: Record<string, string>,
  answeredCount: number,
  raceStats?: { poin_balapan?: number; streak_terbaik?: number; durasi_detik?: number }
): Promise<void> {
  if (isSupabaseConfigured() && supabaseAttemptIds.has(attemptId)) {
    return saveSupabaseStudentAttemptProgress(attemptId, answers, answeredCount, raceStats);
  }
  if (localAttemptIds.has(attemptId) || !auth.currentUser) {
    const localRes = await fetchPublicJson(`/api/public-cbt/attempts/${encodeURIComponent(attemptId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'progress', answers, answeredCount, raceStats }),
    });
    if (!localRes.ok) {
      throw new Error(localRes.error || 'Gagal menyimpan progres ujian CBT.');
    }
    return;
  }
  const patch: Record<string, unknown> = {
    answers,
    answered_count: answeredCount,
    updatedAt: serverTimestamp(),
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
  await updateDoc(doc(db, CBT_ATTEMPTS_COL, attemptId), patch);
}

export async function recordStudentViolation(params: {
  attemptId: string;
  reason: string;
  currentCount: number;
  currentLogs: CbtViolationLog[];
  maxPelanggaran: number;
  answers: Record<string, string>;
  answeredCount: number;
}): Promise<{ pelanggaran_count: number; pelanggaran_logs: CbtViolationLog[]; status: CbtAttemptStatus }> {
  if (isSupabaseConfigured() && supabaseAttemptIds.has(params.attemptId)) {
    return recordSupabaseStudentViolation(params);
  }
  if (localAttemptIds.has(params.attemptId) || !auth.currentUser) {
    const localRes = await fetchPublicJson<{
      pelanggaran_count: number;
      pelanggaran_logs: CbtViolationLog[];
      status: CbtAttemptStatus;
    }>(`/api/public-cbt/attempts/${encodeURIComponent(params.attemptId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        action: 'violation',
        reason: params.reason,
        maxPelanggaran: params.maxPelanggaran,
        answers: params.answers,
      }),
    });
    if (!localRes.ok || !localRes.data) {
      throw new Error(localRes.error || 'Gagal mencatat pelanggaran ujian.');
    }
    return localRes.data;
  }
  const nextCount = params.currentCount + 1;
  const newLog: CbtViolationLog = {
    waktu: new Date().toLocaleTimeString('id-ID'),
    alasan: clampString(params.reason, 180),
  };
  const nextLogs = [...params.currentLogs, newLog].slice(-BLUEPRINT_LIMITS.CBT_LOGS_MAX);
  const locked = nextCount >= params.maxPelanggaran;
  const nextStatus: CbtAttemptStatus = locked ? 'terkunci' : 'sedang_mengerjakan';

  await updateDoc(doc(db, CBT_ATTEMPTS_COL, params.attemptId), {
    answers: params.answers,
    answered_count: params.answeredCount,
    pelanggaran_count: nextCount,
    pelanggaran_logs: nextLogs,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });

  return { pelanggaran_count: nextCount, pelanggaran_logs: nextLogs, status: nextStatus };
}

export async function submitStudentCbtAttempt(
  attemptId: string,
  answers: Record<string, string>,
  exam: CbtExam,
  raceStats?: { poin_balapan?: number; streak_terbaik?: number; durasi_detik?: number }
): Promise<{
  benar_count: number;
  total_pg: number;
  nilai_skor: number;
  poin_balapan: number;
  durasi_detik: number;
  streak_terbaik: number;
  selesai_at: string;
}> {
  if (
    isSupabaseConfigured() &&
    (supabaseAttemptIds.has(attemptId) || supabaseExamIds.has(exam.id) || isUuidString(exam.ownerId))
  ) {
    return submitSupabaseStudentCbtAttempt(attemptId, answers, exam, raceStats);
  }
  if (localAttemptIds.has(attemptId) || localExamIds.has(exam.id) || !auth.currentUser) {
    const localRes = await fetchPublicJson<{
      benar_count: number;
      total_pg: number;
      nilai_skor: number;
      poin_balapan: number;
      durasi_detik: number;
      streak_terbaik: number;
      selesai_at: string;
    }>(`/api/public-cbt/attempts/${encodeURIComponent(attemptId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        action: 'submit',
        answers,
        raceStats,
      }),
    });
    if (!localRes.ok || !localRes.data) {
      throw new Error(localRes.error || 'Gagal mengumpulkan jawaban ujian CBT.');
    }
    return localRes.data;
  }
  let benarCount = 0;
  let totalPg = 0;
  let earnedWeight = 0;
  let totalPgWeight = 0;

  for (const q of exam.questions) {
    if (q.bentuk_soal === 'Pilihan Ganda') {
      totalPg++;
      const weight = Math.max(1, Number(q.skor) || 1);
      totalPgWeight += weight;
      const chosen = normalizeAnswerKey(answers[q.id] || '');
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
  const poinBalapan = Math.min(
    1000000,
    Math.max(0, Math.round(raceStats?.poin_balapan ?? benarCount * 1000))
  );
  const durasiDetik = Math.min(86400, Math.max(0, Math.round(raceStats?.durasi_detik ?? 0)));
  const streakTerbaik = Math.min(100, Math.max(0, Math.round(raceStats?.streak_terbaik ?? 0)));

  await updateDoc(doc(db, CBT_ATTEMPTS_COL, attemptId), {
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
    updatedAt: serverTimestamp(),
  });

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

export async function syncCbtAttemptsToNilai(
  exam: CbtExam,
  attempts: CbtAttempt[],
  user: AuthUser,
  tahunPelajaran: string,
  semester: string
): Promise<number> {
  return syncAttemptsListToNilai(attempts, new Map([[exam.id, exam]]), user, tahunPelajaran, semester);
}

export async function syncAttemptsListToNilai(
  attempts: CbtAttempt[],
  examMap: Map<string, CbtExam>,
  user: AuthUser,
  tahunPelajaran: string,
  semester: string
): Promise<number> {
  const finished = attempts.filter((a) => a.status === 'selesai');
  let saved = 0;
  for (const a of finished) {
    const skor = Number(a.nilai_skor || 0);
    const predikat =
      skor >= 90
        ? 'A (Sangat Baik)'
        : skor >= 80
        ? 'B (Baik)'
        : skor >= 75
        ? 'C (Cukup)'
        : 'D (Perlu Bimbingan)';
    const examTitle = examMap.get(a.examId)?.nama_ujian || a.judul_ujian || 'Ujian CBT PAI';
    await createSheetRecord('NILAI', user, {
      nis_nisn: a.nis || '-',
      nama_siswa: a.nama_siswa,
      kelas: a.kelas,
      materi_tp: `CBT: ${examTitle}`,
      nilai_formatif: skor,
      nilai_sumatif: skor,
      nilai_praktik: skor,
      nilai_proyek: skor,
      nilai_akhir: skor,
      predikat,
      semester,
      tahun_pelajaran: tahunPelajaran,
      deskripsi_capaian: `Hasil Ujian Online (CBT) ${examTitle}: Benar ${a.benar_count}/${a.total_pg} soal PG.`,
    });
    saved++;
  }
  return saved;
}

function normalizeBroadcastMessages(raw: unknown): CbtBroadcastMessage[] {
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
      created_at: toIsoString(m.created_at),
    }))
    .filter((m) => m.isi.length > 0);
}

export async function getTeacherBroadcastMessages(teacherId: string): Promise<CbtBroadcastMessage[]> {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return getSupabaseTeacherBroadcastMessages(teacherId);
  }
  if (!auth.currentUser) {
    const res = await fetchPublicJson<{ messages: CbtBroadcastMessage[] }>(
      `/api/public-cbt/broadcasts/${encodeURIComponent(teacherId)}`
    );
    return normalizeBroadcastMessages(res.data?.messages);
  }
  const cleanTeacherId = sanitizeValidId(teacherId);
  try {
    const snap = await getDoc(doc(db, CBT_BROADCASTS_COL, cleanTeacherId));
    if (!snap.exists()) return [];
    return normalizeBroadcastMessages(snap.data()?.messages);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${CBT_BROADCASTS_COL}/${cleanTeacherId}`);
    return [];
  }
}

export function subscribeTeacherBroadcastMessages(
  teacherId: string,
  onData: (messages: CbtBroadcastMessage[]) => void,
  onError?: (message: string) => void
): () => void {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return subscribeSupabaseTeacherBroadcastMessages(teacherId, onData, onError);
  }
  if (!auth.currentUser) {
    let active = true;
    fetchPublicJson<{ messages: CbtBroadcastMessage[] }>(
      `/api/public-cbt/broadcasts/${encodeURIComponent(teacherId)}`
    )
      .then((res) => {
        if (!active) return;
        if (res.ok) {
          onData(normalizeBroadcastMessages(res.data?.messages));
        } else if (onError && res.error) {
          onError(res.error);
        }
      })
      .catch((err) => {
        if (active && onError) onError(extractDisplayError(err, 'Gagal memuat pesan siaran.'));
      });
    return () => {
      active = false;
    };
  }
  const cleanTeacherId = sanitizeValidId(teacherId);
  return onSnapshot(
    doc(db, CBT_BROADCASTS_COL, cleanTeacherId),
    (snap) => {
      if (!snap.exists()) {
        onData([]);
        return;
      }
      onData(normalizeBroadcastMessages(snap.data()?.messages));
    },
    (err) => {
      if (onError) {
        onError(extractDisplayError(err, 'Gagal memuat pesan siaran dari guru.'));
      }
    }
  );
}

export async function publishCbtBroadcastMessage(params: {
  teacherId: string;
  ownerName: string;
  judul: string;
  isi: string;
  kategori: BroadcastKategori;
  prioritas: BroadcastPrioritas;
  target_exam_id: string;
  target_exam_name: string;
  target_kelas: string;
  pengirim: string;
}): Promise<CbtBroadcastMessage[]> {
  const cleanTeacherId = sanitizeValidId(params.teacherId);
  const cleanOwnerName = clampString(params.ownerName || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI';
  const cleanJudul = clampString(params.judul, 120);
  const cleanIsi = clampString(params.isi, 800);

  if (!cleanJudul) throw new Error('Judul pesan siaran wajib diisi.');
  if (!cleanIsi) throw new Error('Isi pesan siaran tidak boleh kosong.');

  const newMsg: CbtBroadcastMessage = {
    id: `brd_${randomHex(6)}`,
    judul: cleanJudul,
    isi: cleanIsi,
    kategori: params.kategori,
    prioritas: params.prioritas,
    target_exam_id: clampString(params.target_exam_id || 'ALL', 128) || 'ALL',
    target_exam_name: clampString(params.target_exam_name || 'Semua Ujian CBT', 200) || 'Semua Ujian CBT',
    target_kelas: clampString(params.target_kelas || 'ALL', 64) || 'ALL',
    pengirim: clampString(params.pengirim || cleanOwnerName, BLUEPRINT_LIMITS.NAMA_MAX) || cleanOwnerName,
    aktif: true,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(cleanTeacherId))) {
    const existing = await getSupabaseTeacherBroadcastMessages(cleanTeacherId);
    const nextMessages = [newMsg, ...existing].slice(0, 15);
    return saveSupabaseTeacherBroadcastMessages(cleanTeacherId, cleanOwnerName, nextMessages);
  }

  if (!auth.currentUser) {
    const existing = await getTeacherBroadcastMessages(cleanTeacherId);
    const nextMessages = [newMsg, ...existing].slice(0, 15);
    await apiFetch('/api/local-cbt/broadcasts', {
      method: 'PUT',
      body: JSON.stringify({ messages: nextMessages }),
    });
    return nextMessages;
  }

  const docRef = doc(db, CBT_BROADCASTS_COL, cleanTeacherId);
  try {
    const existingSnap = await getDoc(docRef);
    const currentMessages = existingSnap.exists()
      ? normalizeBroadcastMessages(existingSnap.data()?.messages)
      : [];
    const nextMessages = [newMsg, ...currentMessages].slice(0, 15);

    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ownerName: cleanOwnerName,
        messages: nextMessages,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        teacherId: cleanTeacherId,
        ownerName: cleanOwnerName,
        messages: nextMessages,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return nextMessages;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${CBT_BROADCASTS_COL}/${cleanTeacherId}`);
    throw new Error(extractDisplayError(err, 'Gagal mengirim pesan siaran ke Firestore.'));
  }
}

export async function toggleCbtBroadcastActive(
  teacherId: string,
  ownerName: string,
  messageId: string,
  aktif: boolean
): Promise<CbtBroadcastMessage[]> {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    const existing = await getSupabaseTeacherBroadcastMessages(teacherId);
    const nextMessages = existing.map((m) => (m.id === messageId ? { ...m, aktif } : m));
    return saveSupabaseTeacherBroadcastMessages(teacherId, ownerName, nextMessages);
  }
  if (!auth.currentUser) {
    const existing = await getTeacherBroadcastMessages(teacherId);
    const nextMessages = existing.map((m) => (m.id === messageId ? { ...m, aktif } : m));
    await apiFetch('/api/local-cbt/broadcasts', {
      method: 'PUT',
      body: JSON.stringify({ messages: nextMessages }),
    });
    return nextMessages;
  }
  const cleanTeacherId = sanitizeValidId(teacherId);
  const cleanOwnerName = clampString(ownerName || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI';
  const docRef = doc(db, CBT_BROADCASTS_COL, cleanTeacherId);
  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) return [];
    const nextMessages = normalizeBroadcastMessages(existingSnap.data()?.messages).map((m) =>
      m.id === messageId ? { ...m, aktif } : m
    );
    await updateDoc(docRef, {
      ownerName: cleanOwnerName,
      messages: nextMessages,
      updatedAt: serverTimestamp(),
    });
    return nextMessages;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${CBT_BROADCASTS_COL}/${cleanTeacherId}`);
    throw new Error(extractDisplayError(err, 'Gagal memperbarui status pesan siaran.'));
  }
}

export async function deleteCbtBroadcastMessage(
  teacherId: string,
  ownerName: string,
  messageId: string
): Promise<CbtBroadcastMessage[]> {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    const existing = await getSupabaseTeacherBroadcastMessages(teacherId);
    const nextMessages = existing.filter((m) => m.id !== messageId);
    return saveSupabaseTeacherBroadcastMessages(teacherId, ownerName, nextMessages);
  }
  if (!auth.currentUser) {
    const existing = await getTeacherBroadcastMessages(teacherId);
    const nextMessages = existing.filter((m) => m.id !== messageId);
    await apiFetch('/api/local-cbt/broadcasts', {
      method: 'PUT',
      body: JSON.stringify({ messages: nextMessages }),
    });
    return nextMessages;
  }
  const cleanTeacherId = sanitizeValidId(teacherId);
  const cleanOwnerName = clampString(ownerName || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI';
  const docRef = doc(db, CBT_BROADCASTS_COL, cleanTeacherId);
  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) return [];
    const nextMessages = normalizeBroadcastMessages(existingSnap.data()?.messages).filter(
      (m) => m.id !== messageId
    );
    await updateDoc(docRef, {
      ownerName: cleanOwnerName,
      messages: nextMessages,
      updatedAt: serverTimestamp(),
    });
    return nextMessages;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${CBT_BROADCASTS_COL}/${cleanTeacherId}`);
    throw new Error(extractDisplayError(err, 'Gagal menghapus pesan siaran.'));
  }
}

