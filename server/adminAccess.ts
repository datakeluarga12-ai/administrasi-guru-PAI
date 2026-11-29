import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const ADMIN_ACCESS_EMAIL = 'datakeluarga12@gmail.com';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CRED_PATH = path.join(DATA_DIR, 'admin-credential.json');
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 jam

const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const fromEnv = String(process.env.ADMIN_SESSION_SECRET || '').trim();
  return fromEnv || EPHEMERAL_SIGNING_SECRET;
}

interface StoredAdminCredential {
  email: string;
  passwordHash: string;
  claimedAt: string;
  updatedAt: string;
}

interface RateLimitState {
  failures: number;
  blockedUntil: number;
}

const attemptTracker = new Map<string, RateLimitState>();

function checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = attemptTracker.get(key);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (entry.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailure(key: string): void {
  const now = Date.now();
  const prev = attemptTracker.get(key);
  const failures = (prev && prev.blockedUntil <= now ? prev.failures : 0) + 1;
  const blockedUntil = failures >= 5 ? now + 5 * 60 * 1000 : 0;
  attemptTracker.set(key, { failures, blockedUntil });
}

function clearFailures(key: string): void {
  attemptTracker.delete(key);
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function constantTimeComparePlain(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function readStoredCredential(): StoredAdminCredential | null {
  if (!fs.existsSync(CRED_PATH)) return null;
  try {
    const raw = fs.readFileSync(CRED_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as StoredAdminCredential;
    if (
      parsed &&
      typeof parsed.passwordHash === 'string' &&
      parsed.passwordHash.includes(':')
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredCredentialAtomic(cred: StoredAdminCredential): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${CRED_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cred, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, CRED_PATH);
}

export function getEnvAdminPasscode(): string {
  return String(process.env.ADMIN_ACCESS_PASSCODE || '').trim();
}

export function getAdminAccessConfigStatus(uid: string, tokenHeader?: string) {
  const envPasscode = getEnvAdminPasscode();
  const configuredViaEnv = envPasscode.length > 0;
  const stored = readStoredCredential();
  const claimedInStore = Boolean(stored);
  const needsSetup = !configuredViaEnv && !claimedInStore;
  const unlocked = Boolean(tokenHeader && verifyAdminSessionToken(tokenHeader, uid));

  return {
    adminEmail: ADMIN_ACCESS_EMAIL,
    configuredViaEnv,
    claimedInStore,
    needsSetup,
    unlocked,
  };
}

export function issueAdminSessionToken(uid: string, email: string): {
  adminToken: string;
  expiresAt: string;
} {
  const exp = Date.now() + TOKEN_TTL_MS;
  const payloadObj = {
    uid,
    email: email.toLowerCase(),
    exp,
    nonce: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return {
    adminToken: `${payloadB64}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyAdminSessionToken(token: string, expectedUid: string): boolean {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return false;
    }
    return parsed.uid === expectedUid;
  } catch {
    return false;
  }
}

export function claimInitialAdminPassword(
  uid: string,
  email: string,
  password: string
): { adminToken: string; expiresAt: string } {
  if (email.toLowerCase() !== ADMIN_ACCESS_EMAIL) {
    throw Object.assign(
      new Error(`Hanya email administrator utama (${ADMIN_ACCESS_EMAIL}) yang dapat mengatur kata sandi awal.`),
      { statusCode: 403 }
    );
  }
  if (getEnvAdminPasscode()) {
    throw Object.assign(
      new Error('Kata sandi administrator sudah diatur melalui environment server (Secrets).'),
      { statusCode: 409 }
    );
  }
  if (readStoredCredential()) {
    throw Object.assign(
      new Error('Kata sandi administrator sudah pernah dibuat sebelumnya.'),
      { statusCode: 409 }
    );
  }
  if (password.length < 8 || password.length > 128) {
    throw Object.assign(
      new Error('Kata sandi administrator minimal 8 karakter dan maksimal 128 karakter.'),
      { statusCode: 400 }
    );
  }

  const now = new Date().toISOString();
  writeStoredCredentialAtomic({
    email: ADMIN_ACCESS_EMAIL,
    passwordHash: hashPasswordScrypt(password),
    claimedAt: now,
    updatedAt: now,
  });

  clearFailures(uid);
  return issueAdminSessionToken(uid, email);
}

export function verifyAdminPasscodeAndIssueToken(
  uid: string,
  email: string,
  password: string
): { adminToken: string; expiresAt: string } {
  const limit = checkRateLimit(uid);
  if (!limit.allowed) {
    throw Object.assign(
      new Error(`Terlalu banyak percobaan gagal. Tunggu ${limit.retryAfterSec} detik sebelum mencoba lagi.`),
      { statusCode: 429 }
    );
  }

  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    if (!constantTimeComparePlain(password, envPasscode)) {
      recordFailure(uid);
      throw Object.assign(new Error('Kata sandi administrator tidak sesuai.'), { statusCode: 401 });
    }
    clearFailures(uid);
    return issueAdminSessionToken(uid, email);
  }

  const stored = readStoredCredential();
  if (!stored) {
    throw Object.assign(
      new Error('Kata sandi administrator belum dibuat. Silakan buat kata sandi awal terlebih dahulu.'),
      { statusCode: 409 }
    );
  }

  if (!verifyPasswordScrypt(password, stored.passwordHash)) {
    recordFailure(uid);
    throw Object.assign(new Error('Kata sandi administrator tidak sesuai.'), { statusCode: 401 });
  }

  clearFailures(uid);
  return issueAdminSessionToken(uid, email);
}

export function changeClaimedAdminPassword(
  uid: string,
  email: string,
  currentPassword: string,
  newPassword: string
): { adminToken: string; expiresAt: string } {
  if (email.toLowerCase() !== ADMIN_ACCESS_EMAIL) {
    throw Object.assign(
      new Error(`Hanya ${ADMIN_ACCESS_EMAIL} yang dapat mengubah kata sandi administrator.`),
      { statusCode: 403 }
    );
  }
  if (getEnvAdminPasscode()) {
    throw Object.assign(
      new Error('Kata sandi administrator dikelola oleh Secrets server (ADMIN_ACCESS_PASSCODE). Ubah melalui menu Secrets.'),
      { statusCode: 409 }
    );
  }
  const stored = readStoredCredential();
  if (!stored) {
    throw Object.assign(new Error('Kata sandi administrator belum dibuat.'), { statusCode: 409 });
  }
  if (!verifyPasswordScrypt(currentPassword, stored.passwordHash)) {
    throw Object.assign(new Error('Kata sandi administrator saat ini tidak sesuai.'), { statusCode: 401 });
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    throw Object.assign(new Error('Kata sandi baru minimal 8 karakter dan maksimal 128 karakter.'), { statusCode: 400 });
  }

  writeStoredCredentialAtomic({
    ...stored,
    passwordHash: hashPasswordScrypt(newPassword),
    updatedAt: new Date().toISOString(),
  });

  return issueAdminSessionToken(uid, email);
}
