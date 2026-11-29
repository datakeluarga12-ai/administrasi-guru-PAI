export const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const BLUEPRINT_LIMITS = {
  UID_MAX: 128,
  EMAIL_MAX: 200,
  NAMA_MAX: 160,
  NIP_MAX: 64,
  NIS_MAX: 64,
  ROLE_MAX: 16,
  NPSN_MAX: 32,
  ALAMAT_MAX: 400,
  KAB_PROV_MAX: 100,
  TAHUN_MAX: 32,
  SEMESTER_MAX: 32,
  KELAS_MAX: 64,
  SHEET_MAX: 40,
  JADWAL_LIST_MAX: 30,
  AGENDA_LIST_MAX: 50,
  FIELDS_KEYS_MAX: 40,
  FIELD_TEXT_MAX: 25000,
  FOTO_DATA_URL_MAX: 450000,
  CBT_TITLE_MAX: 200,
  CBT_QUESTIONS_MAX: 100,
  CBT_LOGS_MAX: 50,
} as const;

export const SHARED_READ_SHEETS = new Set(['KALENDER', 'CP', 'JADWAL_PIKET']);

export function clampString(value: unknown, maxLen: number): string {
  const s = typeof value === 'string' ? value.trim() : String(value ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function normalizeNisId(raw: unknown): string {
  const trimmed = clampString(raw, BLUEPRINT_LIMITS.NIS_MAX);
  if (!trimmed) return '';
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, BLUEPRINT_LIMITS.NIS_MAX);
}

export function sanitizeValidId(raw: string, fallbackPrefix = 'ID'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, BLUEPRINT_LIMITS.UID_MAX);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

export function sanitizeModuleFields(raw: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw || {})) {
    if (count >= BLUEPRINT_LIMITS.FIELDS_KEYS_MAX) break;
    if (
      k === 'id' ||
      k === 'owner_id' ||
      k === 'ownerId' ||
      k === 'owner_name' ||
      k === 'ownerName' ||
      k === 'created_at' ||
      k === 'updated_at' ||
      k === 'createdAt' ||
      k === 'updatedAt' ||
      k === 'passwordHash'
    ) {
      continue;
    }
    if (v === undefined || v === null) {
      out[k] = '';
    } else if (typeof v === 'number') {
      out[k] = Number.isFinite(v) ? v : 0;
    } else if (typeof v === 'boolean') {
      out[k] = v;
    } else if (typeof v === 'string') {
      const limit = k === 'foto_data_url' ? BLUEPRINT_LIMITS.FOTO_DATA_URL_MAX : BLUEPRINT_LIMITS.FIELD_TEXT_MAX;
      out[k] = v.length > limit ? v.slice(0, limit) : v;
    } else {
      const str = String(v);
      out[k] = str.length > BLUEPRINT_LIMITS.FIELD_TEXT_MAX ? str.slice(0, BLUEPRINT_LIMITS.FIELD_TEXT_MAX) : str;
    }
    count++;
  }
  return out;
}
