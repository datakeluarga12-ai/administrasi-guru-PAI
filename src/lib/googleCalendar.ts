import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { BaseRecord } from '../types/administrasi';
import { OfficialDocMeta } from '../utils/exportUtils';
import { auth } from './firebase';

export const SCOPES = ['https://www.googleapis.com/auth/calendar.events'] as const;

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SOURCE_APP_TAG = 'administrasi-pai';

export type CalendarReminderPreset = 'default' | 'h_minus_1' | 'h_minus_2';

export interface SyncedCalendarEvent {
  eventId: string;
  kalenderRecordId: string;
  summary: string;
  startDate: string;
  endDate: string;
  htmlLink: string;
  updated?: string;
}

export interface CalendarSyncResult {
  created: number;
  updated: number;
  failed: number;
  errors: string[];
}

export interface CalendarDeleteResult {
  deleted: number;
  failed: number;
  errors: string[];
}

const calendarProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  calendarProvider.addScope(scope);
}
calendarProvider.setCustomParameters({
  prompt: 'consent select_account',
  include_granted_scopes: 'true',
});

// Token cached strictly in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedAccountEmail: string | null = null;
let isConnectingCalendar = false;

export function initCalendarAuth(
  onAuthChange?: (state: { connected: boolean; email: string | null; user: User | null }) => void
): () => void {
  return onAuthStateChanged(auth, (fbUser) => {
    if (!fbUser) {
      cachedAccessToken = null;
      cachedAccountEmail = null;
      onAuthChange?.({ connected: false, email: null, user: null });
      return;
    }

    if (cachedAccessToken) {
      onAuthChange?.({
        connected: true,
        email: cachedAccountEmail || fbUser.email || null,
        user: fbUser,
      });
    } else if (!isConnectingCalendar) {
      cachedAccessToken = null;
      cachedAccountEmail = null;
      onAuthChange?.({ connected: false, email: null, user: fbUser });
    }
  });
}

export function getCalendarAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCalendarAccountEmail(): string | null {
  return cachedAccountEmail;
}

export function disconnectCalendarSession(): void {
  cachedAccessToken = null;
  cachedAccountEmail = null;
}

function mapCalendarAuthError(err: any): string {
  const code = String(err?.code || '');
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Jendela persetujuan Google ditutup sebelum selesai. Silakan klik tombol masuk kembali.';
    case 'auth/popup-blocked':
      return 'Popup Google diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.';
    case 'auth/network-request-failed':
      return 'Koneksi internet bermasalah saat menghubungi Google. Periksa jaringan Anda.';
    case 'auth/account-exists-with-different-credential':
      return 'Akun Google ini terdaftar dengan metode login lain. Gunakan akun Google utama Anda.';
    default:
      return err?.message || 'Gagal menghubungkan akun Google Calendar.';
  }
}

export async function connectGoogleCalendar(): Promise<{
  email: string;
  accessToken: string;
}> {
  isConnectingCalendar = true;
  try {
    const currentUser = auth.currentUser;
    const hasGoogleLinked = Boolean(
      currentUser?.providerData?.some((p) => p.providerId === 'google.com')
    );

    let result;
    if (currentUser && hasGoogleLinked) {
      try {
        result = await reauthenticateWithPopup(currentUser, calendarProvider);
      } catch (reauthErr: any) {
        if (reauthErr?.code === 'auth/user-mismatch') {
          result = await signInWithPopup(auth, calendarProvider);
        } else {
          throw reauthErr;
        }
      }
    } else {
      result = await signInWithPopup(auth, calendarProvider);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Token akses Google Calendar tidak diperoleh. Pastikan Anda menyetujui izin kalender.');
    }

    cachedAccessToken = credential.accessToken;
    cachedAccountEmail = result.user.email || auth.currentUser?.email || 'Akun Google';

    return {
      email: cachedAccountEmail,
      accessToken: cachedAccessToken,
    };
  } catch (err: any) {
    throw new Error(mapCalendarAuthError(err));
  } finally {
    isConnectingCalendar = false;
  }
}

export function isValidIsoDate(value: unknown): boolean {
  const str = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(str);
}

/**
 * Adds whole calendar days in UTC to an ISO date (YYYY-MM-DD).
 * Google Calendar all-day events require `end.date` to be exclusive.
 */
export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function getColorIdForJenis(jenis: string): string {
  switch (jenis) {
    case 'Hari Libur':
      return '11'; // Tomato
    case 'Asesmen / Ujian':
      return '6'; // Tangerine
    case 'Kegiatan Sekolah':
      return '9'; // Blueberry
    case 'Minggu Efektif':
      return '7'; // Peacock
    case 'Hari Efektif':
    default:
      return '10'; // Basil
  }
}

function buildRemindersPayload(preset: CalendarReminderPreset) {
  if (preset === 'h_minus_1') {
    return {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 1020 }], // 17 jam sebelum 00:00 (pukul 07:00 H-1)
    };
  }
  if (preset === 'h_minus_2') {
    return {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 2460 }], // 41 jam sebelum 00:00 (pukul 07:00 H-2)
    };
  }
  return { useDefault: true };
}

export function buildCalendarEventPayload(
  record: BaseRecord,
  docMeta: OfficialDocMeta,
  reminderPreset: CalendarReminderPreset
) {
  const startDate = String(record.tanggal_mulai || '').trim();
  const rawEndDate = String(record.tanggal_selesai || '').trim();
  const effectiveEnd = isValidIsoDate(rawEndDate) && rawEndDate >= startDate ? rawEndDate : startDate;
  const exclusiveEndDate = addDaysIso(effectiveEnd, 1);

  const jenis = String(record.jenis || 'Agenda Sekolah').trim();
  const keterangan = String(record.keterangan || 'Agenda Kalender Pendidikan').trim();
  const tahunPelajaran = String(record.tahun_pelajaran || docMeta.tahunPelajaran || '').trim();
  const semester = String(record.semester || docMeta.semester || '').trim();
  const hariEfektif = Number(record.jumlah_hari_efektif || 0);
  const mingguEfektif = Number(record.minggu_efektif || 0);

  const lines: string[] = [
    `Kategori: ${jenis}`,
    `Sekolah: ${docMeta.namaSekolah}`,
  ];
  if (tahunPelajaran || semester) {
    lines.push(`Periode: TP ${tahunPelajaran || '-'} · Semester ${semester || '-'}`);
  }
  if (hariEfektif > 0) {
    lines.push(`Jumlah Hari Efektif: ${hariEfektif} hari`);
  }
  if (mingguEfektif > 0) {
    lines.push(`Jumlah Minggu Efektif: ${mingguEfektif} minggu`);
  }
  lines.push('');
  lines.push('Disinkronkan otomatis dari Kalender Pendidikan — Sistem Administrasi Guru PAI.');

  return {
    summary: `[${jenis}] ${keterangan}`,
    description: lines.join('\n'),
    location: docMeta.namaSekolah || undefined,
    start: { date: startDate },
    end: { date: exclusiveEndDate },
    colorId: getColorIdForJenis(jenis),
    reminders: buildRemindersPayload(reminderPreset),
    extendedProperties: {
      private: {
        sourceApp: SOURCE_APP_TAG,
        kalenderRecordId: String(record.id),
      },
    },
  };
}

async function parseCalendarApiError(res: Response): Promise<string> {
  if (res.status === 401 || res.status === 403) {
    cachedAccessToken = null;
    return 'Sesi akses Google Calendar berakhir atau izin belum diberikan. Silakan hubungkan kembali akun Google Anda.';
  }
  try {
    const json = await res.json();
    return json?.error?.message || `Permintaan Google Calendar gagal (HTTP ${res.status}).`;
  } catch {
    return `Permintaan Google Calendar gagal (HTTP ${res.status}).`;
  }
}

export async function listSyncedCalendarEvents(
  accessToken: string
): Promise<Map<string, SyncedCalendarEvent>> {
  const result = new Map<string, SyncedCalendarEvent>();
  let pageToken = '';

  do {
    const params = new URLSearchParams({
      privateExtendedProperty: `sourceApp=${SOURCE_APP_TAG}`,
      maxResults: '250',
      singleEvents: 'false',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`${CALENDAR_API_BASE}?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!res.ok) {
      throw new Error(await parseCalendarApiError(res));
    }

    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    for (const ev of items) {
      if (ev.status === 'cancelled') continue;
      const recId = ev?.extendedProperties?.private?.kalenderRecordId;
      if (!recId) continue;
      result.set(String(recId), {
        eventId: String(ev.id),
        kalenderRecordId: String(recId),
        summary: String(ev.summary || ''),
        startDate: String(ev.start?.date || ev.start?.dateTime || ''),
        endDate: String(ev.end?.date || ev.end?.dateTime || ''),
        htmlLink: String(ev.htmlLink || 'https://calendar.google.com'),
        updated: ev.updated ? String(ev.updated) : undefined,
      });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return result;
}

export async function syncKalenderRecordsToGoogle(
  accessToken: string,
  records: BaseRecord[],
  existingMap: Map<string, SyncedCalendarEvent>,
  docMeta: OfficialDocMeta,
  reminderPreset: CalendarReminderPreset
): Promise<CalendarSyncResult> {
  let created = 0;
  let updated = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const record of records) {
    if (!isValidIsoDate(record.tanggal_mulai)) {
      failed++;
      errors.push(`"${record.keterangan || record.id}": tanggal mulai tidak valid.`);
      continue;
    }

    const existing = existingMap.get(String(record.id));
    const payload = buildCalendarEventPayload(record, docMeta, reminderPreset);

    try {
      const url = existing
        ? `${CALENDAR_API_BASE}/${encodeURIComponent(existing.eventId)}`
        : CALENDAR_API_BASE;
      const method = existing ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const msg = await parseCalendarApiError(res);
        failed++;
        errors.push(`"${record.keterangan || record.id}": ${msg}`);
        if (res.status === 401 || res.status === 403) {
          break;
        }
        continue;
      }

      if (existing) updated++;
      else created++;
    } catch (err: any) {
      failed++;
      errors.push(`"${record.keterangan || record.id}": ${err?.message || 'Gagal mengirim agenda.'}`);
    }
  }

  return { created, updated, failed, errors };
}

export async function deleteSyncedCalendarEvents(
  accessToken: string,
  items: Array<{ eventId: string; label: string }>
): Promise<CalendarDeleteResult> {
  let deleted = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const item of items) {
    try {
      const res = await fetch(`${CALENDAR_API_BASE}/${encodeURIComponent(item.eventId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      // 404/410 means already deleted on Google Calendar side
      if (res.status === 404 || res.status === 410 || res.ok) {
        deleted++;
        continue;
      }

      const msg = await parseCalendarApiError(res);
      failed++;
      errors.push(`"${item.label}": ${msg}`);
      if (res.status === 401 || res.status === 403) {
        break;
      }
    } catch (err: any) {
      failed++;
      errors.push(`"${item.label}": ${err?.message || 'Gagal menghapus acara.'}`);
    }
  }

  return { deleted, failed, errors };
}
