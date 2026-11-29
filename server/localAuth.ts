import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { ensureDatabase, hashPassword, saveDatabase, StoredUser, verifyPassword } from './db';
import { seedSampleDataForUser } from './starterSeed';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'datakeluarga12@gmail.com';
const SESSION_COOKIE_NAME = 'pai_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 hari

export interface PublicAuthUser {
  id: string;
  username: string;
  nama_lengkap: string;
  role: 'admin' | 'guru';
  nip?: string;
  email?: string;
  aktif: boolean;
  authSource: 'local';
  mustChangePassword?: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuthedRequest extends Request {
  firebaseUser?: DecodedIdToken;
  localUser?: StoredUser;
  supabaseUser?: { id: string; email?: string };
  authMode?: 'firebase' | 'local' | 'supabase';
}

interface SessionPayload {
  uid: string;
  role: 'admin' | 'guru';
  iat: number;
  exp: number;
}

let cachedSecret: Buffer | null = null;

const SESSION_SECRET_PATH = path.resolve(process.cwd(), 'data', '.session_secret');

function getSessionSecret(): Buffer {
  if (cachedSecret) return cachedSecret;
  const envSecret = String(process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    cachedSecret = crypto.createHash('sha256').update(envSecret).digest();
    return cachedSecret;
  }
  try {
    const dir = path.dirname(SESSION_SECRET_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedSecret = Buffer.from(existing, 'hex');
        return cachedSecret;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(SESSION_SECRET_PATH, generated.toString('hex'), { encoding: 'utf-8', mode: 0o600 });
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = crypto.randomBytes(32);
    return cachedSecret;
  }
}

function signSessionToken(user: StoredUser): string {
  const now = Date.now();
  const payload: SessionPayload = {
    uid: user.id,
    role: user.role,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as SessionPayload;
    if (!decoded || typeof decoded.uid !== 'string' || typeof decoded.exp !== 'number') {
      return null;
    }
    if (Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return Boolean(req.secure || proto.includes('https'));
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function toPublicUser(u: StoredUser): PublicAuthUser {
  return {
    id: u.id,
    username: u.username,
    nama_lengkap: u.nama_lengkap,
    role: u.role === 'admin' ? 'admin' : 'guru',
    nip: u.nip || '',
    email: u.email || '',
    aktif: u.aktif !== false,
    authSource: 'local',
    mustChangePassword: Boolean(u.mustChangePassword),
    created_at: u.created_at,
    updated_at: u.updated_at,
  };
}

export function ensureDefaultAdminSeeded(): void {
  const db = ensureDatabase();
  const users = db.sheets.USERS as StoredUser[];
  if (!db.meta) db.meta = {};

  if (!db.meta.defaultAdminSeeded && !users.some((u) => u.role === 'admin')) {
    const ts = new Date().toISOString();
    const initialPassword = String(process.env.DEFAULT_ADMIN_PASSWORD || '').trim() || '123456';
    const defaultAdmin: StoredUser = {
      id: 'USR_ADMIN_DEFAULT',
      username: 'admin',
      nama_lengkap: 'Administrator PAI',
      role: 'admin',
      nip: '',
      email: 'admin@smknkarangpucung.sch.id',
      aktif: true,
      passwordHash: hashPassword(initialPassword),
      mustChangePassword: true,
      created_at: ts,
      updated_at: ts,
    };
    users.unshift(defaultAdmin);
    seedSampleDataForUser(db, defaultAdmin.id, defaultAdmin.nama_lengkap);
    db.meta.defaultAdminSeeded = true;
    saveDatabase(db);
  }
}

// Simple sliding-window login rate limiter (brute-force protection)
const loginFailures = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const rec = loginFailures.get(key);
  if (!rec || now > rec.resetAt) return true;
  return rec.count < 12;
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  if (loginFailures.size > 1000) {
    for (const [k, v] of loginFailures.entries()) {
      if (now > v.resetAt) loginFailures.delete(k);
    }
  }
  const rec = loginFailures.get(key);
  if (!rec || now > rec.resetAt) {
    loginFailures.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    rec.count += 1;
  }
}

function clearLoginFailure(key: string): void {
  loginFailures.delete(key);
}

function extractBearerOrCookieLocalToken(req: Request): { token: string; source: 'bearer' | 'cookie' } | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && bearer.split('.').length === 2) {
      return { token: bearer, source: 'bearer' };
    }
  }
  const cookies = parseCookies(req);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return null;
}

export function resolveLocalUserFromRequest(req: Request): { user: StoredUser; source: 'bearer' | 'cookie' } | null {
  ensureDefaultAdminSeeded();
  const extracted = extractBearerOrCookieLocalToken(req);
  if (!extracted) return null;
  const payload = verifySessionToken(extracted.token);
  if (!payload) return null;
  const db = ensureDatabase();
  const users = db.sheets.USERS as StoredUser[];
  const found = users.find((u) => u.id === payload.uid);
  if (!found || found.aktif === false) return null;
  return { user: found, source: extracted.source };
}

function enforceCsrfOnCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  return req.headers['x-requested-with'] === 'XMLHttpRequest';
}

const supabaseTokenCache = new Map<string, { id: string; email?: string; exp: number }>();

function normalizeSupabaseOriginServer(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+(rest|auth|storage)\/v1.*$/i, '').replace(/\/+$/, '');
  }
}

async function verifySupabaseBearerToken(token: string): Promise<{ id: string; email?: string } | null> {
  const sbUrl = normalizeSupabaseOriginServer(String(process.env.VITE_SUPABASE_URL || ''));
  const sbKey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!sbUrl || !sbKey || !token) return null;

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const cached = supabaseTokenCache.get(tokenHash);
  if (cached && cached.exp > Date.now()) {
    return { id: cached.id, email: cached.email };
  }

  try {
    const resp = await fetch(`${sbUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json().catch(() => null)) as { id?: string; email?: string } | null;
    if (!data || !data.id) return null;
    if (supabaseTokenCache.size > 500) supabaseTokenCache.clear();
    supabaseTokenCache.set(tokenHash, {
      id: data.id,
      email: data.email,
      exp: Date.now() + 2 * 60 * 1000,
    });
    return { id: data.id, email: data.email };
  } catch {
    return null;
  }
}

export function createAuthMiddlewares(
  adminAuth: { verifyIdToken: (token: string) => Promise<DecodedIdToken> } | null
) {
  async function requireAnyAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      // Local HMAC token has 2 dot-separated parts; Firebase/Supabase JWT has 3 parts
      if (token.split('.').length === 2) {
        const local = resolveLocalUserFromRequest(req);
        if (!local) {
          return res.status(401).json({ error: 'Sesi login lokal tidak valid atau telah berakhir. Silakan masuk kembali.' });
        }
        req.localUser = local.user;
        req.authMode = 'local';
        return next();
      }
      if (adminAuth && token) {
        try {
          const decoded = await adminAuth.verifyIdToken(token);
          if (!decoded.uid || decoded.email_verified === false) {
            return res.status(401).json({ error: 'Akun Google/Email Anda belum terverifikasi.' });
          }
          req.firebaseUser = decoded;
          req.authMode = 'firebase';
          return next();
        } catch {
          // Try Supabase JWT verification before returning 401
        }
      }
      if (token) {
        const sbUser = await verifySupabaseBearerToken(token);
        if (sbUser) {
          req.supabaseUser = sbUser;
          req.authMode = 'supabase';
          return next();
        }
        return res.status(401).json({ error: 'Sesi autentikasi telah kedaluwarsa. Silakan masuk kembali.' });
      }
    }

    // Fallback to HttpOnly session cookie
    const local = resolveLocalUserFromRequest(req);
    if (local) {
      if (local.source === 'cookie' && !enforceCsrfOnCookieMutation(req)) {
        return res.status(403).json({ error: 'Permintaan tidak valid (header verifikasi CSRF hilang).' });
      }
      req.localUser = local.user;
      req.authMode = 'local';
      return next();
    }

    return res.status(401).json({ error: 'Sesi autentikasi tidak ditemukan. Silakan masuk terlebih dahulu.' });
  }

  async function requireAdminAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    await requireAnyAuth(req, res, () => {
      if (req.authMode === 'local' && req.localUser) {
        if (req.localUser.role !== 'admin') {
          return res.status(403).json({ error: 'Akses ditolak. Hanya Administrator yang dapat mengelola akun.' });
        }
        return next();
      }
      if (req.authMode === 'firebase' && req.firebaseUser) {
        const emailLower = String(req.firebaseUser.email || '').toLowerCase();
        if (emailLower !== BOOTSTRAPPED_ADMIN_EMAIL) {
          return res.status(403).json({
            error: 'Pengelolaan akun lokal server memerlukan login Administrator utama.',
          });
        }
        return next();
      }
      return res.status(403).json({ error: 'Akses Administrator diperlukan.' });
    });
  }

  return { requireAnyAuth, requireAdminAuth };
}

function normalizeUsername(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase();
}

function isValidUsername(username: string): boolean {
  return /^[a-z0-9_.-]{3,50}$/.test(username);
}

export function registerAuthAndAccountRoutes(
  app: import('express').Express,
  middlewares: ReturnType<typeof createAuthMiddlewares>
) {
  ensureDefaultAdminSeeded();

  // --- AUTHENTICATION ---
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const local = resolveLocalUserFromRequest(req);
    if (!local) {
      return res.json({ authenticated: false, user: null });
    }
    return res.json({ authenticated: true, user: toPublicUser(local.user) });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    ensureDefaultAdminSeeded();
    const rawIdentifier = String(req.body?.identifier ?? req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const cleanIdentifier = rawIdentifier.toLowerCase();

    if (!cleanIdentifier || !password) {
      return res.status(400).json({ error: 'Username/email dan kata sandi wajib diisi.' });
    }

    const rateKey = `${req.ip || 'ip'}:${cleanIdentifier}`;
    if (!checkRateLimit(rateKey)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan login gagal. Silakan tunggu beberapa menit lalu coba lagi.',
      });
    }

    const db = ensureDatabase();
    const users = db.sheets.USERS as StoredUser[];
    const matched = users.find(
      (u) =>
        u.username.toLowerCase() === cleanIdentifier ||
        (u.email && u.email.toLowerCase() === cleanIdentifier)
    );

    if (!matched || !verifyPassword(password, matched.passwordHash)) {
      recordLoginFailure(rateKey);
      return res.status(401).json({ error: 'Username/email atau kata sandi tidak sesuai.' });
    }

    if (matched.aktif === false) {
      return res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Administrator sekolah.' });
    }

    clearLoginFailure(rateKey);
    const token = signSessionToken(matched);
    setSessionCookie(req, res, token);

    return res.json({
      user: toPublicUser(matched),
      token,
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.patch('/api/auth/profile', middlewares.requireAnyAuth, (req: AuthedRequest, res: Response) => {
    if (req.authMode !== 'local' || !req.localUser) {
      return res.status(400).json({ error: 'Endpoint ini khusus untuk akun login username/lokal.' });
    }
    const nama_lengkap = String(req.body?.nama_lengkap || '').trim().slice(0, 160);
    const nip = String(req.body?.nip || '').trim().slice(0, 64);
    if (nama_lengkap.length < 3) {
      return res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
    }

    const db = ensureDatabase();
    const users = db.sheets.USERS as StoredUser[];
    const idx = users.findIndex((u) => u.id === req.localUser!.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    }

    users[idx] = {
      ...users[idx],
      nama_lengkap,
      nip,
      updated_at: new Date().toISOString(),
    };
    saveDatabase(db);
    return res.json({ user: toPublicUser(users[idx]) });
  });

  app.post('/api/auth/change-password', middlewares.requireAnyAuth, (req: AuthedRequest, res: Response) => {
    if (req.authMode !== 'local' || !req.localUser) {
      return res.status(400).json({ error: 'Endpoint ini khusus untuk akun login username/lokal.' });
    }
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');

    if (!currentPassword) {
      return res.status(400).json({ error: 'Kata sandi saat ini wajib diisi.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
    }

    const db = ensureDatabase();
    const users = db.sheets.USERS as StoredUser[];
    const idx = users.findIndex((u) => u.id === req.localUser!.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    }

    if (!verifyPassword(currentPassword, users[idx].passwordHash)) {
      return res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
    }

    users[idx] = {
      ...users[idx],
      passwordHash: hashPassword(newPassword),
      mustChangePassword: false,
      updated_at: new Date().toISOString(),
    };
    saveDatabase(db);
    return res.json({ ok: true, user: toPublicUser(users[idx]) });
  });

  // --- ADMIN ACCOUNT MANAGEMENT CRUD ---
  app.get('/api/accounts', middlewares.requireAdminAuth, (_req: AuthedRequest, res: Response) => {
    ensureDefaultAdminSeeded();
    const db = ensureDatabase();
    const users = (db.sheets.USERS as StoredUser[]).map(toPublicUser);
    users.sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ users });
  });

  app.post('/api/accounts', middlewares.requireAdminAuth, (req: AuthedRequest, res: Response) => {
    ensureDefaultAdminSeeded();
    const username = normalizeUsername(req.body?.username);
    const nama_lengkap = String(req.body?.nama_lengkap || '').trim().slice(0, 160);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
    const nip = String(req.body?.nip || '').trim().slice(0, 64);
    const role: 'admin' | 'guru' = req.body?.role === 'admin' ? 'admin' : 'guru';
    const aktif = req.body?.aktif !== false;
    const password = String(req.body?.password ?? '');

    if (!isValidUsername(username)) {
      return res.status(400).json({
        error: 'Username login harus 3–50 karakter dan hanya boleh berisi huruf, angka, titik, strip, atau garis bawah.',
      });
    }
    if (nama_lengkap.length < 3) {
      return res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
    }
    if (email && (!email.includes('@') || !email.includes('.'))) {
      return res.status(400).json({ error: 'Format email tidak valid.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Kata sandi awal minimal 6 karakter.' });
    }

    const db = ensureDatabase();
    const users = db.sheets.USERS as StoredUser[];
    if (users.some((u) => u.username.toLowerCase() === username)) {
      return res.status(409).json({ error: `Username "${username}" sudah digunakan. Pilih username lain.` });
    }
    if (email && users.some((u) => u.email && u.email.toLowerCase() === email)) {
      return res.status(409).json({ error: `Email "${email}" sudah terdaftar pada akun lain.` });
    }

    const ts = new Date().toISOString();
    const newUser: StoredUser = {
      id: `USR_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      username,
      nama_lengkap,
      role,
      nip,
      email,
      aktif,
      passwordHash: hashPassword(password),
      mustChangePassword: false,
      created_at: ts,
      updated_at: ts,
    };

    users.unshift(newUser);
    seedSampleDataForUser(db, newUser.id, newUser.nama_lengkap, nip || undefined);
    saveDatabase(db);

    return res.status(201).json({ user: toPublicUser(newUser) });
  });

  app.patch('/api/accounts/:id', middlewares.requireAdminAuth, (req: AuthedRequest, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const db = ensureDatabase();
    const users = db.sheets.USERS as StoredUser[];
    const idx = users.findIndex((u) => u.id === targetId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Akun yang akan diubah tidak ditemukan.' });
    }

    const target = users[idx];
    const nextUsername = req.body?.username !== undefined ? normalizeUsername(req.body.username) : target.username;
    const nextNama =
      req.body?.nama_lengkap !== undefined
        ? String(req.body.nama_lengkap || '').trim().slice(0, 160)
        : target.nama_lengkap;
    const nextEmail =
      req.body?.email !== undefined ? String(req.body.email || '').trim().toLowerCase().slice(0, 200) : target.email || '';
    const nextNip = req.body?.nip !== undefined ? String(req.body.nip || '').trim().slice(0, 64) : target.nip || '';
    const nextRole: 'admin' | 'guru' =
      req.body?.role !== undefined ? (req.body.role === 'admin' ? 'admin' : 'guru') : target.role;
    const nextAktif = req.body?.aktif !== undefined ? Boolean(req.body.aktif) : target.aktif;
    const nextPassword = req.body?.password !== undefined ? String(req.body.password ?? '') : '';

    if (!isValidUsername(nextUsername)) {
      return res.status(400).json({
        error: 'Username login harus 3–50 karakter dan hanya boleh berisi huruf, angka, titik, strip, atau garis bawah.',
      });
    }
    if (nextNama.length < 3) {
      return res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
    }
    if (nextEmail && (!nextEmail.includes('@') || !nextEmail.includes('.'))) {
      return res.status(400).json({ error: 'Format email tidak valid.' });
    }
    if (nextPassword && nextPassword.length < 6) {
      return res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
    }

    const isSelf = req.authMode === 'local' && req.localUser?.id === target.id;
    if (isSelf && (nextRole !== target.role || !nextAktif)) {
      return res.status(400).json({
        error: 'Anda tidak dapat menurunkan peran atau menonaktifkan akun yang sedang Anda gunakan.',
      });
    }

    // Ensure at least one active admin remains
    if (target.role === 'admin' && (nextRole !== 'admin' || !nextAktif)) {
      const otherActiveAdmins = users.filter((u) => u.id !== target.id && u.role === 'admin' && u.aktif !== false);
      if (otherActiveAdmins.length === 0) {
        return res.status(400).json({
          error: 'Sistem harus memiliki minimal satu akun Administrator yang aktif.',
        });
      }
    }

    if (users.some((u) => u.id !== target.id && u.username.toLowerCase() === nextUsername)) {
      return res.status(409).json({ error: `Username "${nextUsername}" sudah digunakan oleh akun lain.` });
    }
    if (nextEmail && users.some((u) => u.id !== target.id && u.email && u.email.toLowerCase() === nextEmail)) {
      return res.status(409).json({ error: `Email "${nextEmail}" sudah digunakan oleh akun lain.` });
    }

    users[idx] = {
      ...target,
      username: nextUsername,
      nama_lengkap: nextNama,
      email: nextEmail,
      nip: nextNip,
      role: nextRole,
      aktif: nextAktif,
      passwordHash: nextPassword ? hashPassword(nextPassword) : target.passwordHash,
      mustChangePassword: nextPassword ? false : target.mustChangePassword,
      updated_at: new Date().toISOString(),
    };
    saveDatabase(db);
    return res.json({ user: toPublicUser(users[idx]) });
  });

  app.delete('/api/accounts/:id', middlewares.requireAdminAuth, (req: AuthedRequest, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const db = ensureDatabase();
    const users = db.sheets.USERS as StoredUser[];
    const idx = users.findIndex((u) => u.id === targetId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Akun yang akan dihapus tidak ditemukan.' });
    }

    const target = users[idx];
    if (req.authMode === 'local' && req.localUser?.id === target.id) {
      return res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang digunakan untuk login.' });
    }

    if (target.role === 'admin') {
      const otherActiveAdmins = users.filter((u) => u.id !== target.id && u.role === 'admin' && u.aktif !== false);
      if (otherActiveAdmins.length === 0) {
        return res.status(400).json({ error: 'Tidak dapat menghapus satu-satunya akun Administrator yang tersisa.' });
      }
    }

    users.splice(idx, 1);
    saveDatabase(db);
    return res.json({ ok: true });
  });
}
