import { auth } from '../lib/firebase';
import { getActiveSupabaseAccessToken } from '../lib/supabase';

let unauthorizedHandler: (() => void) | null = null;
let memorySessionToken: string | null = null;

export function setMemoryToken(token: string | null) {
  memorySessionToken = token || null;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

async function getAuthToken(forceRefresh = false): Promise<string | null> {
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return getActiveSupabaseAccessToken() || memorySessionToken;
    }
  }
  return getActiveSupabaseAccessToken() || memorySessionToken;
}

function sanitizeErrorText(raw: string, status: number): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
    if (status === 502 || status === 503 || status === 504) {
      return `Server AI sedang sibuk atau koneksi sementara terputus (${status}). Silakan coba lagi beberapa detik lagi.`;
    }
    return `Permintaan ke server gagal (${status}). Silakan coba lagi.`;
  }
  return trimmed.slice(0, 300);
}

function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 502 || status === 503 || status === 504;
}

function delay(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

export interface ApiFetchOptions extends RequestInit {
  skipUnauthorizedLogout?: boolean;
}

export async function apiFetch<T = any>(url: string, options: ApiFetchOptions = {}): Promise<T> {
  const maxAttempts = url.startsWith('/api/ai/') ? 2 : 1;
  let lastError: Error | null = null;
  let forcedTokenRefresh = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await delay(800 * attempt, options.signal);
    }

    const headers = new Headers(options.headers || {});
    headers.set('X-Requested-With', 'XMLHttpRequest');

    const idToken = await getAuthToken(forcedTokenRefresh);
    if (idToken) {
      headers.set('Authorization', `Bearer ${idToken}`);
    }

    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    let res: Response;
    try {
      res = await fetch(url, {
        ...options,
        headers,
        credentials: 'include',
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastError = new Error('Koneksi ke server terputus sementara. Periksa internet lalu coba lagi.');
      if (attempt < maxAttempts - 1) continue;
      throw lastError;
    }

    if (res.status === 401 && auth.currentUser && !forcedTokenRefresh) {
      forcedTokenRefresh = true;
      const freshToken = await getAuthToken(true);
      if (freshToken) {
        attempt--;
        continue;
      }
    }

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json().catch(() => null) : await res.text();

    if (!res.ok) {
      const skipUnauthorizedTrigger =
        Boolean(options.skipUnauthorizedLogout) ||
        url.startsWith('/api/auth/login') ||
        url.startsWith('/api/auth/me') ||
        url.startsWith('/api/auth/change-password');
      if (res.status === 401 && unauthorizedHandler && !skipUnauthorizedTrigger) {
        unauthorizedHandler();
      }
      const message =
        (typeof data === 'object' && data && (data.error || data.message)) ||
        (typeof data === 'string' && sanitizeErrorText(data, res.status)) ||
        `Permintaan gagal (${res.status})`;
      lastError = new Error(message);

      if (isTransientHttpStatus(res.status) && attempt < maxAttempts - 1) {
        continue;
      }
      throw lastError;
    }

    return data as T;
  }

  throw lastError || new Error('Permintaan ke server gagal.');
}

export interface SseEventMessage {
  event: string;
  data: any;
}

export async function apiFetchSseStream(
  url: string,
  options: RequestInit,
  onEvent: (msg: SseEventMessage) => void
): Promise<void> {
  let forcedTokenRefresh = false;

  for (let authTry = 0; authTry < 2; authTry++) {
    const headers = new Headers(options.headers || {});
    headers.set('X-Requested-With', 'XMLHttpRequest');
    headers.set('Accept', 'text/event-stream');

    const idToken = await getAuthToken(forcedTokenRefresh);
    if (idToken) {
      headers.set('Authorization', `Bearer ${idToken}`);
    }
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (res.status === 401 && auth.currentUser && !forcedTokenRefresh) {
      forcedTokenRefresh = true;
      await getAuthToken(true);
      continue;
    }

    if (!res.ok) {
      if (res.status === 401 && unauthorizedHandler) {
        unauthorizedHandler();
      }
      const contentType = res.headers.get('content-type') || '';
      const errBody = contentType.includes('application/json')
        ? await res.json().catch(() => null)
        : await res.text();
      const message =
        (typeof errBody === 'object' && errBody && (errBody.error || errBody.message)) ||
        (typeof errBody === 'string' && sanitizeErrorText(errBody, res.status)) ||
        `Permintaan gagal (${res.status})`;
      throw new Error(message);
    }

    if (!res.body) {
      throw new Error('Browser tidak mendukung pembacaan stream AI.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx: number;
      while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);

        if (!block.trim() || block.trimStart().startsWith(':')) {
          continue;
        }

        let eventName = 'message';
        const dataLines: string[] = [];
        for (const rawLine of block.split('\n')) {
          const line = rawLine.replace(/\r$/, '');
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length === 0) continue;
        const dataStr = dataLines.join('\n');
        let parsed: any = dataStr;
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          // Keep raw string
        }
        onEvent({ event: eventName, data: parsed });
      }
    }
    return;
  }
}
