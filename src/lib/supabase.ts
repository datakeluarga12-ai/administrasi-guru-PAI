import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';

export function normalizeSupabaseProjectUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return trimmed.replace(/\/+(rest|auth|storage)\/v1.*$/i, '').replace(/\/+$/, '');
  }
}

const supabaseUrl = normalizeSupabaseProjectUrl(String(import.meta.env.VITE_SUPABASE_URL || ''));
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabaseAnonKey);
}

export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'pai_smkn_karangpucung_sb_auth',
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

let activeSupabaseSession: Session | null = null;

if (supabase) {
  void supabase.auth
    .getSession()
    .then(({ data }) => {
      if (data?.session) {
        activeSupabaseSession = data.session;
      }
    })
    .catch(() => {});
}

export function setActiveSupabaseSession(session: Session | null) {
  activeSupabaseSession = session;
}

export function getActiveSupabaseSession(): Session | null {
  return activeSupabaseSession;
}

export function isSupabaseSession(): boolean {
  return Boolean(supabase && activeSupabaseSession?.user?.id);
}

export function getActiveSupabaseAccessToken(): string | null {
  return activeSupabaseSession?.access_token || null;
}

// --- Fast-Boot Stale-While-Revalidate Cache (Memory + localStorage) ---

const CACHE_PREFIX = 'pai_fast_cache_v1:';
const memoryCache = new Map<string, { ts: number; data: unknown }>();

export function readFastCache<T>(key: string, maxAgeMs = 1000 * 60 * 60 * 12): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem) {
    if (now - mem.ts <= maxAgeMs) {
      return mem.data as T;
    }
    memoryCache.delete(key);
  }
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: T };
    if (!parsed || typeof parsed.ts !== 'number' || parsed.data === undefined) return null;
    if (now - parsed.ts > maxAgeMs) {
      window.localStorage.removeItem(`${CACHE_PREFIX}${key}`);
      return null;
    }
    memoryCache.set(key, { ts: parsed.ts, data: parsed.data });
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeFastCache<T>(key: string, data: T): void {
  const ts = Date.now();
  memoryCache.set(key, { ts, data });
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const serialized = JSON.stringify({ ts, data });
    if (serialized.length <= 800_000) {
      window.localStorage.setItem(`${CACHE_PREFIX}${key}`, serialized);
    }
  } catch {
    // Ignore QuotaExceededError or private browsing storage blocks
  }
}

export function removeFastCache(key: string): void {
  memoryCache.delete(key);
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(`${CACHE_PREFIX}${key}`);
  } catch {
    // Ignore
  }
}

export function clearFastCacheByPrefix(prefix: string): void {
  for (const k of Array.from(memoryCache.keys())) {
    if (k.startsWith(prefix)) memoryCache.delete(k);
  }
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const fullPrefix = `${CACHE_PREFIX}${prefix}`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) toRemove.push(k);
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
}

export function clearAllFastCache(): void {
  clearFastCacheByPrefix('');
}

export function extractSupabaseError(err: unknown, fallback = 'Terjadi kesalahan pada database Supabase.'): string {
  if (!err) return fallback;
  const anyErr = err as { code?: string; message?: string; details?: string; hint?: string };
  const code = String(anyErr?.code || '');
  const msg = String(anyErr?.message || (err instanceof Error ? err.message : '') || '');
  const lower = msg.toLowerCase();

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    lower.includes('could not find the table') ||
    lower.includes('does not exist')
  ) {
    return 'Tabel database di Supabase belum dibuat. Jalankan skrip supabase/schema.sql melalui menu SQL Editor di Dashboard Supabase Anda terlebih dahulu.';
  }
  if (code === '23505' || lower.includes('duplicate key')) {
    return 'Data dengan identitas yang sama sudah terdaftar di Supabase.';
  }
  if (lower.includes('permission denied for table') || lower.includes('permission denied for schema')) {
    return 'Izin akses tabel Supabase (GRANT) belum diaktifkan. Silakan jalankan ulang skrip supabase/schema.sql terbaru di SQL Editor Dashboard Supabase Anda.';
  }
  if (code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'Akses ditolak oleh kebijakan keamanan RLS Supabase.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi Supabase tidak sesuai.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email akun Supabase Anda belum dikonfirmasi. Cek kotak masuk email Anda atau matikan opsi Confirm Email di Supabase Authentication.';
  }
  if (lower.includes('user already registered')) {
    return 'Email tersebut sudah terdaftar di Supabase. Silakan masuk atau reset kata sandi.';
  }
  if (lower.includes('password should be at least')) {
    return 'Kata sandi minimal 6 karakter (disarankan 8+ karakter).';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak permintaan ke server Supabase. Tunggu beberapa saat lalu coba lagi.';
  }

  return msg || fallback;
}
