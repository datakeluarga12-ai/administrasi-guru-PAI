import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { apiFetch } from '../utils/api';
import { bulkCreateSheetRecords, extractDisplayError, listSheetRows } from './firestoreRepo';
import { isSupabaseConfigured, isSupabaseSession } from './supabase';
import {
  createSupabasePaiDiscussionPost,
  createSupabasePresensiQrSession,
  deleteSupabasePaiDiscussionPost,
  deleteSupabasePresensiQrSession,
  getSupabasePublicPresensiQrSession,
  getSupabaseStudentExistingQrCheckin,
  submitSupabaseStudentQrCheckin,
  subscribeSupabasePaiDiscussions,
  subscribeSupabaseTeacherPresensiCheckins,
  subscribeSupabaseTeacherPresensiSessions,
  toggleSupabasePresensiQrSessionActive,
  updateSupabasePaiDiscussionPost,
} from './supabaseRepo';
import { BLUEPRINT_LIMITS, clampString, normalizeNisId, sanitizeValidId } from './validationConstants';
import {
  AuthUser,
  DiscussionCategory,
  PaiDiscussionPost,
  PaiDiscussionReply,
  PresensiQrCheckin,
  PresensiQrSession,
  PresensiQrStatus,
} from '../types/administrasi';

const PAI_DISCUSSIONS_COL = 'pai_discussions';
const PRESENSI_SESSIONS_COL = 'presensi_qr_sessions';
const PRESENSI_CHECKINS_COL = 'presensi_qr_checkins';
const localPresensiSessionIds = new Set<string>();

function isUuidString(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

async function fetchPublicPresensiJson<T>(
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

function makeShortId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return sanitizeValidId(`${prefix}_${rand}`);
}

function mapDiscussionDoc(id: string, data: Record<string, any>): PaiDiscussionPost {
  const likes = Array.isArray(data.likes) ? data.likes.map((v) => String(v)) : [];
  const replies: PaiDiscussionReply[] = Array.isArray(data.replies)
    ? data.replies.map((r: any, idx: number) => ({
        id: String(r?.id || `rep_${idx + 1}`),
        authorId: String(r?.authorId || ''),
        authorName: String(r?.authorName || 'Guru PAI'),
        isi: String(r?.isi || ''),
        created_at: toIsoString(r?.created_at),
      }))
    : [];

  return {
    id,
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || 'Guru PAI'),
    kategori: (['Materi Ajar', 'Tips Mengajar', 'Praktik Baik', 'Tanya Jawab'].includes(data.kategori)
      ? data.kategori
      : 'Materi Ajar') as DiscussionCategory,
    judul: String(data.judul || ''),
    isi: String(data.isi || ''),
    tautan_materi: String(data.tautan_materi || ''),
    shared: data.shared !== false,
    likes,
    replies,
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt),
  };
}

export function subscribePaiDiscussions(
  onData: (posts: PaiDiscussionPost[]) => void,
  onError?: (msg: string) => void
): () => void {
  if (isSupabaseSession()) {
    return subscribeSupabasePaiDiscussions(onData, onError);
  }
  if (!auth.currentUser) {
    let active = true;
    apiFetch<{ posts: PaiDiscussionPost[] }>('/api/local-cbt/discussions')
      .then((res) => {
        if (active) onData(res.posts || []);
      })
      .catch((err) => {
        if (active && onError) onError(extractDisplayError(err, 'Gagal memuat Ruang Diskusi PAI.'));
      });
    return () => {
      active = false;
    };
  }
  const q = query(collection(db, PAI_DISCUSSIONS_COL), where('shared', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDiscussionDoc(d.id, d.data()))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(list);
    },
    (err) => {
      if (onError) onError(extractDisplayError(err, 'Gagal menyinkronkan Ruang Diskusi PAI secara real-time.'));
    }
  );
}

export async function createPaiDiscussionPost(
  user: AuthUser,
  input: {
    kategori: DiscussionCategory;
    judul: string;
    isi: string;
    tautan_materi?: string;
  }
): Promise<void> {
  const judul = clampString(input.judul, 200);
  const isi = clampString(input.isi, 5000);
  const tautan_materi = clampString(input.tautan_materi || '', 500);
  if (!judul || !isi) {
    throw new Error('Judul dan isi diskusi wajib diisi.');
  }

  if (isSupabaseSession() || user.authSource === 'supabase') {
    await createSupabasePaiDiscussionPost(user, { kategori: input.kategori, judul, isi, tautan_materi });
    return;
  }

  if (!auth.currentUser) {
    await apiFetch('/api/local-cbt/discussions', {
      method: 'POST',
      body: JSON.stringify({ kategori: input.kategori, judul, isi, tautan_materi }),
    });
    return;
  }

  const id = makeShortId('DISC');
  await setDoc(doc(db, PAI_DISCUSSIONS_COL, id), {
    id,
    authorId: sanitizeValidId(user.id),
    authorName: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
    kategori: input.kategori,
    judul,
    isi,
    tautan_materi,
    shared: true,
    likes: [],
    replies: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function addPaiDiscussionReply(
  post: PaiDiscussionPost,
  user: AuthUser,
  replyText: string
): Promise<void> {
  const isi = clampString(replyText, 1200);
  if (!isi) throw new Error('Isi balasan tidak boleh kosong.');
  if (post.replies.length >= 40) {
    throw new Error('Batas maksimal 40 balasan per topik telah tercapai.');
  }

  const nextReply: PaiDiscussionReply = {
    id: makeShortId('REP'),
    authorId: sanitizeValidId(user.id),
    authorName: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
    isi,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseSession() || user.authSource === 'supabase') {
    await updateSupabasePaiDiscussionPost(post.id, { replies: [...post.replies, nextReply].slice(-40) });
    return;
  }

  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/discussions/${encodeURIComponent(post.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ replies: [...post.replies, nextReply].slice(-40) }),
    });
    return;
  }

  await updateDoc(doc(db, PAI_DISCUSSIONS_COL, post.id), {
    replies: [...post.replies, nextReply].slice(-40),
    updatedAt: serverTimestamp(),
  });
}

export async function togglePaiDiscussionLike(post: PaiDiscussionPost, userId: string): Promise<void> {
  const cleanUid = sanitizeValidId(userId);
  const hasLiked = post.likes.includes(cleanUid);
  const nextLikes = hasLiked
    ? post.likes.filter((id) => id !== cleanUid)
    : [...post.likes, cleanUid].slice(-200);

  if (isSupabaseSession()) {
    await updateSupabasePaiDiscussionPost(post.id, { likes: nextLikes });
    return;
  }

  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/discussions/${encodeURIComponent(post.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ likes: nextLikes }),
    });
    return;
  }

  await updateDoc(doc(db, PAI_DISCUSSIONS_COL, post.id), {
    likes: nextLikes,
    updatedAt: serverTimestamp(),
  });
}

export async function deletePaiDiscussionPost(postId: string): Promise<void> {
  if (isSupabaseSession()) {
    await deleteSupabasePaiDiscussionPost(postId);
    return;
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/discussions/${encodeURIComponent(postId)}`, { method: 'DELETE' });
    return;
  }
  await deleteDoc(doc(db, PAI_DISCUSSIONS_COL, sanitizeValidId(postId)));
}

// --- Real-Time Presensi QR Sessions & Check-Ins ---

function mapSessionDoc(id: string, data: Record<string, any>): PresensiQrSession {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    ownerName: String(data.ownerName || ''),
    kelas: String(data.kelas || ''),
    tanggal: String(data.tanggal || ''),
    materi: String(data.materi || ''),
    semester: String(data.semester || 'Ganjil'),
    tahun_pelajaran: String(data.tahun_pelajaran || '2026/2027'),
    aktif: Boolean(data.aktif),
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt),
  };
}

function mapCheckinDoc(id: string, data: Record<string, any>): PresensiQrCheckin {
  return {
    id,
    sessionId: String(data.sessionId || ''),
    teacherId: String(data.teacherId || ''),
    nis_nisn: String(data.nis_nisn || ''),
    nama_siswa: String(data.nama_siswa || ''),
    kelas: String(data.kelas || ''),
    status: (['Hadir', 'Izin', 'Sakit'].includes(data.status) ? data.status : 'Hadir') as PresensiQrStatus,
    keterangan: String(data.keterangan || ''),
    waktu_absen: String(data.waktu_absen || ''),
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt),
  };
}

export function subscribeTeacherPresensiSessions(
  teacherId: string,
  onData: (sessions: PresensiQrSession[]) => void,
  onError?: (msg: string) => void
): () => void {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return subscribeSupabaseTeacherPresensiSessions(teacherId, onData, onError);
  }
  if (!auth.currentUser) {
    let active = true;
    apiFetch<{ sessions: PresensiQrSession[] }>('/api/local-cbt/presensi')
      .then((res) => {
        if (active) onData(res.sessions || []);
      })
      .catch((err) => {
        if (active && onError) onError(extractDisplayError(err, 'Gagal memuat sesi presensi QR.'));
      });
    return () => {
      active = false;
    };
  }
  const q = query(collection(db, PRESENSI_SESSIONS_COL), where('ownerId', '==', sanitizeValidId(teacherId)));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapSessionDoc(d.id, d.data()))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(list);
    },
    (err) => {
      if (onError) onError(extractDisplayError(err, 'Gagal memuat sesi presensi QR dari Firestore.'));
    }
  );
}

export function subscribeTeacherPresensiCheckins(
  teacherId: string,
  onData: (checkins: PresensiQrCheckin[]) => void,
  onError?: (msg: string) => void
): () => void {
  if (isSupabaseSession() || (isSupabaseConfigured() && isUuidString(teacherId))) {
    return subscribeSupabaseTeacherPresensiCheckins(teacherId, onData, onError);
  }
  if (!auth.currentUser) {
    let active = true;
    apiFetch<{ checkins: PresensiQrCheckin[] }>('/api/local-cbt/presensi')
      .then((res) => {
        if (active) onData(res.checkins || []);
      })
      .catch((err) => {
        if (active && onError) onError(extractDisplayError(err, 'Gagal memuat check-in presensi.'));
      });
    return () => {
      active = false;
    };
  }
  const q = query(collection(db, PRESENSI_CHECKINS_COL), where('teacherId', '==', sanitizeValidId(teacherId)));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapCheckinDoc(d.id, d.data()))
        .sort((a, b) => b.waktu_absen.localeCompare(a.waktu_absen));
      onData(list);
    },
    (err) => {
      if (onError) onError(extractDisplayError(err, 'Gagal menyinkronkan data check-in siswa.'));
    }
  );
}

export async function createPresensiQrSession(
  user: AuthUser,
  input: {
    kelas: string;
    tanggal: string;
    materi: string;
    semester: string;
    tahun_pelajaran: string;
  }
): Promise<PresensiQrSession> {
  const kelas = clampString(input.kelas, BLUEPRINT_LIMITS.KELAS_MAX);
  const tanggal = clampString(input.tanggal, 32);
  if (!kelas || !tanggal) {
    throw new Error('Kelas dan tanggal pertemuan wajib diisi untuk membuat QR Presensi.');
  }

  if (isSupabaseSession() || user.authSource === 'supabase') {
    return createSupabasePresensiQrSession(user, {
      kelas,
      tanggal,
      materi: clampString(input.materi || 'Pembelajaran PAI dan Budi Pekerti', 300),
      semester: clampString(input.semester || 'Ganjil', 32),
      tahun_pelajaran: clampString(input.tahun_pelajaran || '2026/2027', 32),
    });
  }

  if (!auth.currentUser) {
    const res = await apiFetch<{ session: PresensiQrSession }>('/api/local-cbt/presensi', {
      method: 'POST',
      body: JSON.stringify({
        kelas,
        tanggal,
        materi: clampString(input.materi || 'Pembelajaran PAI dan Budi Pekerti', 300),
        semester: clampString(input.semester || 'Ganjil', 32),
        tahun_pelajaran: clampString(input.tahun_pelajaran || '2026/2027', 32),
      }),
    });
    return res.session;
  }

  const id = makeShortId('QRP');
  const payload = {
    id,
    ownerId: sanitizeValidId(user.id),
    ownerName: clampString(user.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
    kelas,
    tanggal,
    materi: clampString(input.materi || 'Pembelajaran PAI dan Budi Pekerti', 300),
    semester: clampString(input.semester || 'Ganjil', 32),
    tahun_pelajaran: clampString(input.tahun_pelajaran || '2026/2027', 32),
    aktif: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, PRESENSI_SESSIONS_COL, id), payload);
  const nowIso = new Date().toISOString();
  return {
    ...payload,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export async function togglePresensiQrSessionActive(sessionId: string, nextActive: boolean): Promise<void> {
  if (isSupabaseSession()) {
    return toggleSupabasePresensiQrSessionActive(sessionId, nextActive);
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/presensi/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ aktif: nextActive }),
    });
    return;
  }
  await updateDoc(doc(db, PRESENSI_SESSIONS_COL, sanitizeValidId(sessionId)), {
    aktif: nextActive,
    updatedAt: serverTimestamp(),
  });
}

export async function deletePresensiQrSession(sessionId: string): Promise<void> {
  if (isSupabaseSession()) {
    return deleteSupabasePresensiQrSession(sessionId);
  }
  if (!auth.currentUser) {
    await apiFetch(`/api/local-cbt/presensi/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    return;
  }
  await deleteDoc(doc(db, PRESENSI_SESSIONS_COL, sanitizeValidId(sessionId)));
}

export async function getPublicPresensiQrSession(sessionId: string): Promise<PresensiQrSession | null> {
  const cleanId = sanitizeValidId(sessionId);
  let sbErrorMsg = '';
  if (isSupabaseConfigured()) {
    try {
      const sbSession = await getSupabasePublicPresensiQrSession(cleanId);
      if (sbSession) return sbSession;
    } catch (err: any) {
      sbErrorMsg = err?.message || '';
    }
  }
  const localRes = await fetchPublicPresensiJson<{ session: PresensiQrSession }>(
    `/api/public-presensi/sessions/${encodeURIComponent(cleanId)}`
  );
  if (localRes.ok && localRes.data?.session) {
    localPresensiSessionIds.add(localRes.data.session.id);
    return localRes.data.session;
  }
  try {
    const snap = await getDoc(doc(db, PRESENSI_SESSIONS_COL, cleanId));
    if (!snap.exists()) {
      if (sbErrorMsg) throw new Error(sbErrorMsg);
      return null;
    }
    return mapSessionDoc(snap.id, snap.data());
  } catch (err) {
    if (sbErrorMsg) throw new Error(sbErrorMsg);
    if (localRes.status === 404) return null;
    throw err;
  }
}

export async function getStudentExistingQrCheckin(
  sessionId: string,
  nisRaw: string
): Promise<PresensiQrCheckin | null> {
  const nis = normalizeNisId(nisRaw);
  if (!nis) return null;
  if (isSupabaseConfigured()) {
    const sbCheckin = await getSupabaseStudentExistingQrCheckin(sanitizeValidId(sessionId), nis).catch(() => null);
    if (sbCheckin) return sbCheckin;
  }
  const localRes = await fetchPublicPresensiJson<{ checkin: PresensiQrCheckin | null }>(
    `/api/public-presensi/checkins?sessionId=${encodeURIComponent(sanitizeValidId(sessionId))}&nis=${encodeURIComponent(nis)}`
  );
  if (localRes.ok && localRes.data?.checkin) {
    return localRes.data.checkin;
  }
  const checkinId = sanitizeValidId(`${sanitizeValidId(sessionId)}_${nis}`);
  const snap = await getDoc(doc(db, PRESENSI_CHECKINS_COL, checkinId)).catch(() => null);
  if (!snap || !snap.exists()) return null;
  return mapCheckinDoc(snap.id, snap.data());
}

export async function submitStudentQrCheckin(input: {
  session: PresensiQrSession;
  nis_nisn: string;
  nama_siswa: string;
  kelas: string;
  status: PresensiQrStatus;
  keterangan?: string;
}): Promise<PresensiQrCheckin> {
  if (isSupabaseConfigured() && isUuidString(input.session.ownerId)) {
    return submitSupabaseStudentQrCheckin(input);
  }
  const nis = normalizeNisId(input.nis_nisn);
  const nama = clampString(input.nama_siswa, BLUEPRINT_LIMITS.NAMA_MAX);
  const kelas = clampString(input.kelas, BLUEPRINT_LIMITS.KELAS_MAX);
  if (!nis || !nama || !kelas) {
    throw new Error('NIS/NISN, nama siswa, dan kelas wajib diisi.');
  }

  const cleanSessionId = sanitizeValidId(input.session.id);
  if (localPresensiSessionIds.has(input.session.id) || !auth.currentUser) {
    const localRes = await fetchPublicPresensiJson<{ checkin: PresensiQrCheckin }>(
      '/api/public-presensi/checkins',
      {
        method: 'POST',
        body: JSON.stringify({
          sessionId: cleanSessionId,
          nis_nisn: nis,
          nama_siswa: nama,
          kelas,
          status: input.status,
          keterangan: clampString(input.keterangan || '', 300),
        }),
      }
    );
    if (!localRes.ok || !localRes.data?.checkin) {
      throw new Error(localRes.error || 'Gagal menyimpan presensi QR siswa.');
    }
    return localRes.data.checkin;
  }

  const checkinId = sanitizeValidId(`${cleanSessionId}_${nis}`);
  const existing = await getDoc(doc(db, PRESENSI_CHECKINS_COL, checkinId)).catch(() => null);
  if (existing && existing.exists()) {
    return mapCheckinDoc(existing.id, existing.data());
  }

  const waktuAbsen = new Date().toISOString();
  const payload = {
    id: checkinId,
    sessionId: cleanSessionId,
    teacherId: sanitizeValidId(input.session.ownerId),
    nis_nisn: nis,
    nama_siswa: nama,
    kelas,
    status: input.status,
    keterangan: clampString(input.keterangan || '', 300),
    waktu_absen: waktuAbsen,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, PRESENSI_CHECKINS_COL, checkinId), payload);
  return {
    ...payload,
    created_at: waktuAbsen,
    updated_at: waktuAbsen,
  };
}

export async function syncQrCheckinsToPresensiSheet(
  user: AuthUser,
  session: PresensiQrSession,
  checkins: PresensiQrCheckin[]
): Promise<{ added: number; skipped: number }> {
  if (checkins.length === 0) return { added: 0, skipped: 0 };
  const existingRows = await listSheetRows('PRESENSI', user, { scope: 'mine' });
  const existingKeys = new Set(
    existingRows.map((r) => `${String(r.tanggal || '').trim()}|${normalizeNisId(r.nis_nisn)}|${String(r.kelas || '').trim()}`)
  );

  const toCreate: Array<Record<string, any>> = [];
  let skipped = 0;

  for (const c of checkins) {
    const key = `${session.tanggal}|${normalizeNisId(c.nis_nisn)}|${c.kelas}`;
    if (existingKeys.has(key)) {
      skipped++;
      continue;
    }
    existingKeys.add(key);
    toCreate.push({
      tanggal: session.tanggal,
      kelas: c.kelas,
      nis_nisn: c.nis_nisn,
      nama_siswa: c.nama_siswa,
      status: c.status,
      semester: session.semester || 'Ganjil',
      keterangan: c.keterangan
        ? `${c.keterangan} (Presensi QR)`
        : `Presensi QR Real-Time${session.materi ? ` · ${session.materi}` : ''}`,
      tahun_pelajaran: session.tahun_pelajaran || '2026/2027',
    });
  }

  if (toCreate.length > 0) {
    await bulkCreateSheetRecords('PRESENSI', user, toCreate);
  }

  return { added: toCreate.length, skipped };
}
