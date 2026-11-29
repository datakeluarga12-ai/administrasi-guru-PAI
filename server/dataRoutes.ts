import crypto from 'crypto';
import type { Express, Response } from 'express';
import { ensureDatabase, isValidSheetName, saveDatabase, SheetName, StoredUser } from './db';
import { AuthedRequest, createAuthMiddlewares, toPublicUser } from './localAuth';

const SHARED_SHEETS = new Set<SheetName>(['KALENDER', 'CP', 'JADWAL_PIKET']);

function getActorInfo(req: AuthedRequest): { id: string; name: string; isAdmin: boolean } {
  if (req.authMode === 'local' && req.localUser) {
    return {
      id: req.localUser.id,
      name: req.localUser.nama_lengkap,
      isAdmin: req.localUser.role === 'admin',
    };
  }
  const fb = req.firebaseUser!;
  return {
    id: fb.uid,
    name: fb.name || fb.email || 'Guru PAI',
    isAdmin: String(fb.email || '').toLowerCase() === 'datakeluarga12@gmail.com',
  };
}

function getLocalStore(db: ReturnType<typeof ensureDatabase>) {
  if (!db.localStore) {
    db.localStore = {
      cbtExams: [],
      cbtAttempts: [],
      cbtBroadcasts: {},
      paiDiscussions: [],
      presensiSessions: [],
      presensiCheckins: [],
      waliKelasItems: [],
    };
  }
  if (!Array.isArray(db.localStore.waliKelasItems)) {
    db.localStore.waliKelasItems = [];
  }
  return db.localStore;
}

const CBT_OPTION_KEYS = ['A', 'B', 'C', 'D', 'E'] as const;

function normalizeNisIdServer(raw: unknown): string {
  const trimmed = String(raw ?? '').trim().slice(0, 64);
  if (!trimmed) return '';
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function sanitizeValidIdServer(raw: unknown, fallbackPrefix = 'ID'): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

function sha256HexServer(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function shuffleServerArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function stripPublicCbtExam(exam: Record<string, any>): Record<string, any> {
  const { token: _token, answerKeys: _keys, ...publicExam } = exam;
  return publicExam;
}

function sanitizeAnswersMapServer(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 150) break;
    const cleanKey = sanitizeValidIdServer(k, 'q');
    out[cleanKey] = String(v ?? '').trim().slice(0, 4000);
    count++;
  }
  return out;
}

function parseExamDateMs(raw: unknown, tzOffsetMinutes?: unknown): number {
  const s = String(raw || '').trim();
  if (!s) return NaN;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    return new Date(s).getTime();
  }
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const [, y, mo, d, hh, mm, ss] = m;
    const parsedOffset = Number(tzOffsetMinutes);
    // Default to -420 (WIB / UTC+7) when client offset is absent
    const offsetMin =
      Number.isFinite(parsedOffset) && parsedOffset >= -840 && parsedOffset <= 840
        ? Math.round(parsedOffset)
        : -420;
    return (
      Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss || 0)) +
      offsetMin * 60_000
    );
  }
  return new Date(s).getTime();
}

const VALID_WALI_KELAS_MODULS = new Set([
  'DATA_KELAS',
  'BUKU_INDUK',
  'DENAH_DUDUK',
  'STRUKTUR_ORGANISASI',
  'JADWAL_PIKET_KELAS',
  'JADWAL_PELAJARAN',
  'BUKU_MUTASI',
  'BUKU_KASUS',
  'CATATAN_PERKEMBANGAN',
  'DATA_PRESTASI',
  'DATA_PELANGGARAN',
  'CATATAN_WALI_KELAS',
]);

const WALI_RESERVED_KEYS = new Set([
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

function sanitizeWaliNested(value: unknown, depth = 0): any {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') return value.slice(0, 25000);
  if (depth >= 2) return String(value).slice(0, 500);
  if (Array.isArray(value)) {
    return value.slice(0, 80).map((item) => sanitizeWaliNested(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 120) break;
      const cleanKey = String(k || '').trim().slice(0, 64);
      if (!cleanKey || v === undefined) continue;
      out[cleanKey] = sanitizeWaliNested(v, depth + 1);
      count++;
    }
    return out;
  }
  return String(value).slice(0, 500);
}

function sanitizeWaliDataMapServer(raw: unknown): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, any> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 35) break;
    const cleanKey = String(k || '').trim().slice(0, 64);
    if (!cleanKey || WALI_RESERVED_KEYS.has(cleanKey) || v === undefined) continue;
    out[cleanKey] = sanitizeWaliNested(v, 0);
    count++;
  }
  return out;
}

function computeLocalDerivedFields(sheet: SheetName, record: Record<string, any>): Record<string, any> {
  const next = { ...record };
  if (sheet === 'PENILAIAN_SIKAP') {
    const rawScore = Number(next.skor_sikap);
    const skor = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 80;
    next.skor_sikap = skor;
    if (skor >= 90) next.predikat_sikap = 'SB (Sangat Baik)';
    else if (skor >= 75) next.predikat_sikap = 'B (Baik)';
    else if (skor >= 61) next.predikat_sikap = 'C (Cukup)';
    else next.predikat_sikap = 'K (Perlu Pembinaan)';
  }
  if (sheet === 'NILAI') {
    const f = Number(next.nilai_formatif) || 0;
    const s = Number(next.nilai_sumatif) || 0;
    const p = Number(next.nilai_praktik) || 0;
    const pr = Number(next.nilai_proyek) || 0;
    const akademik = (f + s + p + pr) / 4;
    const hasSikap =
      next.nilai_sikap !== undefined &&
      next.nilai_sikap !== '' &&
      next.nilai_sikap !== null &&
      Number.isFinite(Number(next.nilai_sikap));

    let akhir = Math.round(akademik);
    if (hasSikap) {
      const sikap = Math.max(0, Math.min(100, Number(next.nilai_sikap)));
      next.nilai_sikap = Math.round(sikap);
      const bobotRaw = Number(next.bobot_sikap);
      const bobot = Number.isFinite(bobotRaw) && bobotRaw >= 0 && bobotRaw <= 50 ? Math.round(bobotRaw) : 20;
      next.bobot_sikap = bobot;
      if (!next.predikat_sikap) {
        next.predikat_sikap =
          sikap >= 90
            ? 'SB (Sangat Baik)'
            : sikap >= 75
            ? 'B (Baik)'
            : sikap >= 61
            ? 'C (Cukup)'
            : 'K (Perlu Pembinaan)';
      }
      if (f === 0 && s === 0 && p === 0 && pr === 0 && sikap > 0) {
        akhir = Math.round(sikap);
      } else {
        akhir = Math.round((akademik * (100 - bobot) + sikap * bobot) / 100);
      }
    }

    next.nilai_akhir = akhir;
    if (akhir >= 90) next.predikat = 'A (Sangat Baik)';
    else if (akhir >= 75) next.predikat = 'B (Sesuai Harapan)';
    else if (akhir >= 61) next.predikat = 'C (Mulai Berkembang)';
    else next.predikat = 'D (Perlu Bimbingan)';
    if (!next.deskripsi_capaian) {
      next.deskripsi_capaian =
        akhir >= 75
          ? `Peserta didik telah mencapai ketuntasan pada materi ${next.materi_tp || 'PAI'} dengan nilai akhir ${akhir}${
              hasSikap ? ` (terintegrasi sikap ${next.predikat_sikap})` : ''
            }.`
          : `Peserta didik memerlukan bimbingan lanjutan dan remedial pada materi ${next.materi_tp || 'PAI'}.`;
    }
  }
  if (sheet === 'ANALISIS') {
    const total = Math.max(1, Number(next.jumlah_siswa) || 0);
    const tuntas = Math.min(total, Math.max(0, Number(next.tuntas) || 0));
    next.belum_tuntas = Math.max(0, total - tuntas);
    next.persentase_ketercapaian = Math.round((tuntas / total) * 100);
  }
  return next;
}

function parseSchoolSettingsDoc(raw: Record<string, any> | undefined) {
  const d = raw || {};
  let jadwal = Array.isArray(d.jadwal_mengajar) ? d.jadwal_mengajar : [];
  if (jadwal.length === 0 && typeof d.jadwal_mengajar_json === 'string') {
    try {
      jadwal = JSON.parse(d.jadwal_mengajar_json);
    } catch {
      jadwal = [];
    }
  }
  let agenda = Array.isArray(d.agenda) ? d.agenda : [];
  if (agenda.length === 0 && typeof d.agenda_json === 'string') {
    try {
      agenda = JSON.parse(d.agenda_json);
    } catch {
      agenda = [];
    }
  }
  return {
    id: String(d.id || 'school'),
    owner_id: String(d.owner_id || 'system'),
    owner_name: String(d.owner_name || 'Administrator'),
    nama_sekolah: String(d.nama_sekolah || 'SMK Negeri Karangpucung'),
    npsn: String(d.npsn || '20300690'),
    alamat_sekolah: String(
      d.alamat_sekolah || 'Jl. Raya Karangpucung, Kec. Karangpucung, Kab. Cilacap, Jawa Tengah 53255'
    ),
    kabupaten: String(d.kabupaten || 'Kabupaten Cilacap'),
    provinsi: String(d.provinsi || 'Jawa Tengah'),
    kepala_sekolah: String(d.kepala_sekolah || 'Drs. H. Sulistyo Hadi, M.Pd.'),
    nip_kepala_sekolah: String(d.nip_kepala_sekolah || '196804121995121002'),
    tahun_pelajaran_aktif: String(d.tahun_pelajaran_aktif || '2026/2027'),
    semester_aktif: d.semester_aktif === 'Genap' ? 'Genap' : 'Ganjil',
    kkm_default: Number(d.kkm_default ?? 75),
    jadwal_mengajar: jadwal,
    agenda,
    created_at: String(d.created_at || new Date().toISOString()),
    updated_at: String(d.updated_at || new Date().toISOString()),
  };
}

export function registerLocalDataRoutes(
  app: Express,
  middlewares: ReturnType<typeof createAuthMiddlewares>
) {
  const { requireAnyAuth, requireAdminAuth } = middlewares;

  app.get('/api/data/settings', requireAnyAuth, (_req: AuthedRequest, res: Response) => {
    const db = ensureDatabase();
    const settings = parseSchoolSettingsDoc(db.sheets.PENGATURAN[0]);
    res.json({ settings });
  });

  app.put('/api/data/settings', requireAdminAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const next = req.body || {};
    const existing = parseSchoolSettingsDoc(db.sheets.PENGATURAN[0]);
    const now = new Date().toISOString();

    const updated = {
      id: existing.id || 'SET_01',
      owner_id: existing.owner_id || actor.id,
      owner_name: actor.name,
      nama_sekolah: String(next.nama_sekolah || existing.nama_sekolah).slice(0, 160),
      npsn: String(next.npsn || existing.npsn).slice(0, 32),
      alamat_sekolah: String(next.alamat_sekolah ?? existing.alamat_sekolah).slice(0, 400),
      kabupaten: String(next.kabupaten || existing.kabupaten).slice(0, 100),
      provinsi: String(next.provinsi || existing.provinsi).slice(0, 100),
      kepala_sekolah: String(next.kepala_sekolah ?? existing.kepala_sekolah).slice(0, 160),
      nip_kepala_sekolah: String(next.nip_kepala_sekolah ?? existing.nip_kepala_sekolah).slice(0, 64),
      tahun_pelajaran_aktif: String(next.tahun_pelajaran_aktif || existing.tahun_pelajaran_aktif).slice(0, 32),
      semester_aktif: next.semester_aktif === 'Genap' ? 'Genap' : 'Ganjil',
      kkm_default: Math.max(0, Math.min(100, Number(next.kkm_default ?? existing.kkm_default ?? 75))),
      jadwal_mengajar: Array.isArray(next.jadwal_mengajar) ? next.jadwal_mengajar.slice(0, 30) : existing.jadwal_mengajar,
      agenda: Array.isArray(next.agenda) ? next.agenda.slice(0, 50) : existing.agenda,
      created_at: existing.created_at || now,
      updated_at: now,
    };

    db.sheets.PENGATURAN = [updated];
    saveDatabase(db);
    res.json({ settings: parseSchoolSettingsDoc(updated) });
  });

  app.get('/api/data/sheets/:sheet', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const sheet = String(req.params.sheet || '').toUpperCase();
    if (!isValidSheetName(sheet) || sheet === 'USERS' || sheet === 'PENGATURAN') {
      return res.status(400).json({ error: 'Nama modul sheet tidak valid.' });
    }
    const actor = getActorInfo(req);
    const scope = String(req.query.scope || 'all');
    const db = ensureDatabase();
    const allRows = db.sheets[sheet] || [];

    const visible = allRows.filter((r) => {
      if (actor.isAdmin && scope !== 'mine') return true;
      if (r.owner_id === actor.id) return true;
      if (SHARED_SHEETS.has(sheet) && scope !== 'mine') return true;
      return false;
    });

    visible.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    res.json({ rows: visible });
  });

  app.post('/api/data/sheets/:sheet', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const sheet = String(req.params.sheet || '').toUpperCase();
    if (!isValidSheetName(sheet) || sheet === 'USERS' || sheet === 'PENGATURAN') {
      return res.status(400).json({ error: 'Nama modul sheet tidak valid.' });
    }
    const actor = getActorInfo(req);
    const raw = req.body?.fields && typeof req.body.fields === 'object' ? req.body.fields : req.body || {};
    const db = ensureDatabase();
    const now = new Date().toISOString();
    const clean = computeLocalDerivedFields(sheet, raw);
    const record: Record<string, any> = {
      ...clean,
      id: `${sheet.slice(0, 3)}_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      sheet,
      owner_id: actor.id,
      owner_name: actor.name,
      created_at: now,
      updated_at: now,
    };
    db.sheets[sheet].unshift(record);
    saveDatabase(db);
    res.status(201).json({ record });
  });

  app.post('/api/data/sheets/:sheet/bulk', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const sheet = String(req.params.sheet || '').toUpperCase();
    if (!isValidSheetName(sheet) || sheet === 'USERS' || sheet === 'PENGATURAN') {
      return res.status(400).json({ error: 'Nama modul sheet tidak valid.' });
    }
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const now = new Date().toISOString();
    const created: Array<Record<string, any>> = [];
    for (const raw of items.slice(0, 500)) {
      if (!raw || typeof raw !== 'object') continue;
      const clean = computeLocalDerivedFields(sheet, raw);
      const record: Record<string, any> = {
        ...clean,
        id: `${sheet.slice(0, 3)}_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
        sheet,
        owner_id: actor.id,
        owner_name: actor.name,
        created_at: now,
        updated_at: now,
      };
      db.sheets[sheet].unshift(record);
      created.push(record);
    }
    saveDatabase(db);
    res.status(201).json({ records: created });
  });

  app.put('/api/data/sheets/:sheet/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const sheet = String(req.params.sheet || '').toUpperCase();
    const id = String(req.params.id || '').trim();
    if (!isValidSheetName(sheet) || sheet === 'USERS' || sheet === 'PENGATURAN') {
      return res.status(400).json({ error: 'Nama modul sheet tidak valid.' });
    }
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const rows = db.sheets[sheet];
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data yang akan diubah tidak ditemukan.' });
    }
    const existing = rows[idx];
    if (!actor.isAdmin && existing.owner_id !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah data milik guru lain.' });
    }
    const raw = req.body?.fields && typeof req.body.fields === 'object' ? req.body.fields : req.body || {};
    const clean = computeLocalDerivedFields(sheet, raw);
    const updated: Record<string, any> = {
      ...existing,
      ...clean,
      id: existing.id,
      sheet,
      owner_id: existing.owner_id,
      owner_name: existing.owner_name,
      created_at: existing.created_at,
      updated_at: new Date().toISOString(),
    };
    rows[idx] = updated;
    saveDatabase(db);
    res.json({ record: updated });
  });

  app.delete('/api/data/sheets/:sheet/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const sheet = String(req.params.sheet || '').toUpperCase();
    const id = String(req.params.id || '').trim();
    const actor = getActorInfo(req);
    const db = ensureDatabase();

    if (sheet === 'ALL') {
      for (const name of Object.keys(db.sheets) as SheetName[]) {
        if (name === 'USERS' || name === 'PENGATURAN') continue;
        const idx = db.sheets[name].findIndex((r) => r.id === id);
        if (idx !== -1) {
          if (!actor.isAdmin && db.sheets[name][idx].owner_id !== actor.id) {
            return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus data ini.' });
          }
          db.sheets[name].splice(idx, 1);
          saveDatabase(db);
          return res.json({ ok: true });
        }
      }
      return res.status(404).json({ error: 'Data tidak ditemukan.' });
    }

    if (!isValidSheetName(sheet) || sheet === 'USERS' || sheet === 'PENGATURAN') {
      return res.status(400).json({ error: 'Nama modul sheet tidak valid.' });
    }
    const rows = db.sheets[sheet];
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data tidak ditemukan.' });
    }
    if (!actor.isAdmin && rows[idx].owner_id !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus data milik guru lain.' });
    }
    rows.splice(idx, 1);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.get('/api/data/dashboard', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const pengaturan = parseSchoolSettingsDoc(db.sheets.PENGATURAN[0]);

    const filterRows = (sheet: SheetName) => {
      const rows = db.sheets[sheet] || [];
      if (actor.isAdmin) return rows;
      return rows.filter((r) => r.owner_id === actor.id || SHARED_SHEETS.has(sheet));
    };

    const allSheetsToCollect: SheetName[] = [
      'IDENTITAS_GURU',
      'KALENDER',
      'JADWAL_PIKET',
      'PROTA',
      'PROMES',
      'CP',
      'TP_ATP',
      'KKTP',
      'MODUL_AJAR',
      'JURNAL',
      'DATA_SISWA',
      'PRESENSI',
      'KISI_KISI',
      'KARTU_SOAL',
      'BANK_SOAL',
      'NILAI',
      'PENILAIAN_SIKAP',
      'ANALISIS',
      'REMEDIAL',
      'PENGAYAAN',
      'PROGRAM_KEAGAMAAN',
      'PENGEMBANGAN_PROFESI',
      'SUPERVISI',
      'DOKUMENTASI',
    ];

    const sheetMap: Record<string, Array<Record<string, any>>> = {};
    for (const s of allSheetsToCollect) {
      sheetMap[s] = filterRows(s).map((r) => ({ ...r, sheet: s }));
    }

    res.json({
      pengaturan,
      sheets: sheetMap,
    });
  });

  app.get('/api/data/backup', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const sheets: Record<string, any[]> = {
      USERS: actor.isAdmin ? (db.sheets.USERS as StoredUser[]).map(toPublicUser) : [],
      PENGATURAN: [parseSchoolSettingsDoc(db.sheets.PENGATURAN[0])],
    };
    for (const [key, rows] of Object.entries(db.sheets)) {
      if (key === 'USERS' || key === 'PENGATURAN') continue;
      sheets[key] = actor.isAdmin ? rows : rows.filter((r) => r.owner_id === actor.id);
    }
    res.json({
      exportedAt: new Date().toISOString(),
      app: 'Sistem Administrasi Guru PAI SMK Negeri Karangpucung',
      sheets,
    });
  });

  app.post('/api/data/restore', requireAdminAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const incoming = req.body?.sheets;
    if (!incoming || typeof incoming !== 'object') {
      return res.status(400).json({ error: 'Format file backup JSON tidak valid.' });
    }
    const db = ensureDatabase();
    const now = new Date().toISOString();
    let restoredCount = 0;

    for (const [key, rows] of Object.entries(incoming)) {
      const sheet = key.toUpperCase();
      if (!isValidSheetName(sheet) || sheet === 'USERS' || sheet === 'PENGATURAN' || !Array.isArray(rows)) {
        continue;
      }
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        db.sheets[sheet].push({
          ...row,
          id: `${sheet.slice(0, 3)}_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
          sheet,
          owner_id: actor.id,
          owner_name: actor.name,
          created_at: now,
          updated_at: now,
        });
        restoredCount++;
      }
    }
    saveDatabase(db);
    res.json({ restoredCount });
  });

  // --- LOCAL FALLBACK ROUTES FOR CBT, DISKUSI & PRESENSI QR ---
  app.get('/api/local-cbt/exams', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const exams = store.cbtExams.filter((e) => actor.isAdmin || e.ownerId === actor.id);
    res.json({ exams });
  });

  app.post('/api/local-cbt/exams', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const exam = req.body?.exam;
    if (!exam || !exam.id) {
      return res.status(400).json({ error: 'Data ujian CBT tidak valid.' });
    }
    const idx = store.cbtExams.findIndex((e) => e.id === exam.id);
    if (idx !== -1 && !actor.isAdmin && store.cbtExams[idx].ownerId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah ujian CBT milik guru lain.' });
    }
    const now = new Date().toISOString();
    const saved = {
      ...exam,
      ownerId: idx !== -1 ? store.cbtExams[idx].ownerId : actor.id,
      ownerName: idx !== -1 ? store.cbtExams[idx].ownerName : actor.name,
      updated_at: now,
    };
    if (idx === -1) {
      store.cbtExams.unshift({ ...saved, created_at: now });
    } else {
      store.cbtExams[idx] = { ...store.cbtExams[idx], ...saved };
    }
    saveDatabase(db);
    res.json({ exam: saved });
  });

  app.patch('/api/local-cbt/exams/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const idx = store.cbtExams.findIndex((e) => e.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Ujian CBT tidak ditemukan.' });
    if (!actor.isAdmin && store.cbtExams[idx].ownerId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah ujian CBT milik guru lain.' });
    }
    const existing = store.cbtExams[idx];
    const patch = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    delete patch.id;
    delete patch.ownerId;
    delete patch.created_at;
    store.cbtExams[idx] = { ...existing, ...patch, updated_at: new Date().toISOString() };
    saveDatabase(db);
    res.json({ exam: store.cbtExams[idx] });
  });

  app.delete('/api/local-cbt/exams/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const target = store.cbtExams.find((e) => e.id === id);
    if (!target) return res.status(404).json({ error: 'Ujian CBT tidak ditemukan.' });
    if (!actor.isAdmin && target.ownerId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus ujian CBT milik guru lain.' });
    }
    store.cbtExams = store.cbtExams.filter((e) => e.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.get('/api/local-cbt/attempts', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const examId = String(req.query.examId || '');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const attempts = store.cbtAttempts.filter(
      (a) => (actor.isAdmin || a.teacherId === actor.id) && (!examId || a.examId === examId)
    );
    res.json({ attempts });
  });

  app.patch('/api/local-cbt/attempts/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '').trim();
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const idx = store.cbtAttempts.findIndex((a) => a.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Sesi peserta ujian tidak ditemukan.' });
    const existing = store.cbtAttempts[idx];
    if (!actor.isAdmin && existing.teacherId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah sesi ujian milik guru lain.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const nextPatch: Record<string, any> = {};
    if (typeof body.status === 'string' && ['sedang_mengerjakan', 'terkunci', 'selesai'].includes(body.status)) {
      nextPatch.status = body.status;
    }
    if (typeof body.pelanggaran_count === 'number' && Number.isFinite(body.pelanggaran_count)) {
      nextPatch.pelanggaran_count = Math.max(0, Math.min(100, Math.round(body.pelanggaran_count)));
    }
    if (Array.isArray(body.pelanggaran_logs)) {
      nextPatch.pelanggaran_logs = body.pelanggaran_logs.slice(-50);
    }
    if (typeof body.nilai_skor === 'number' && Number.isFinite(body.nilai_skor)) {
      nextPatch.nilai_skor = Math.max(0, Math.min(100, Math.round(body.nilai_skor)));
    }
    if (typeof body.benar_count === 'number' && Number.isFinite(body.benar_count)) {
      nextPatch.benar_count = Math.max(0, Math.round(body.benar_count));
    }
    if (typeof body.total_pg === 'number' && Number.isFinite(body.total_pg)) {
      nextPatch.total_pg = Math.max(0, Math.round(body.total_pg));
    }
    if (typeof body.selesai_at === 'string') {
      nextPatch.selesai_at = body.selesai_at.slice(0, 64);
    }
    store.cbtAttempts[idx] = { ...existing, ...nextPatch, updated_at: new Date().toISOString() };
    saveDatabase(db);
    res.json({ attempt: store.cbtAttempts[idx] });
  });

  app.delete('/api/local-cbt/attempts/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '').trim();
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const target = store.cbtAttempts.find((a) => a.id === id);
    if (!target) return res.status(404).json({ error: 'Sesi peserta ujian tidak ditemukan.' });
    if (!actor.isAdmin && target.teacherId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus sesi ujian milik guru lain.' });
    }
    store.cbtAttempts = store.cbtAttempts.filter((a) => a.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.get('/api/local-cbt/broadcasts', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const store = getLocalStore(db);
    res.json({ messages: store.cbtBroadcasts[actor.id] || [] });
  });

  app.put('/api/local-cbt/broadcasts', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const messages = Array.isArray(req.body?.messages) ? req.body.messages.slice(0, 15) : [];
    store.cbtBroadcasts[actor.id] = messages;
    saveDatabase(db);
    res.json({ messages });
  });

  app.get('/api/local-cbt/discussions', requireAnyAuth, (_req: AuthedRequest, res: Response) => {
    const db = ensureDatabase();
    const store = getLocalStore(db);
    res.json({ posts: store.paiDiscussions });
  });

  app.post('/api/local-cbt/discussions', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const now = new Date().toISOString();
    const post = {
      id: `DISC_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      authorId: actor.id,
      authorName: actor.name,
      kategori: String(req.body?.kategori || 'Materi Ajar'),
      judul: String(req.body?.judul || '').slice(0, 200),
      isi: String(req.body?.isi || '').slice(0, 5000),
      tautan_materi: String(req.body?.tautan_materi || '').slice(0, 500),
      shared: true,
      likes: [],
      replies: [],
      created_at: now,
      updated_at: now,
    };
    store.paiDiscussions.unshift(post);
    saveDatabase(db);
    res.status(201).json({ post });
  });

  app.patch('/api/local-cbt/discussions/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const idx = store.paiDiscussions.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Diskusi tidak ditemukan.' });
    const existing = store.paiDiscussions[idx];
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const isContentEdit =
      body.judul !== undefined ||
      body.isi !== undefined ||
      body.kategori !== undefined ||
      body.tautan_materi !== undefined;
    if (isContentEdit && !actor.isAdmin && existing.authorId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah konten diskusi milik guru lain.' });
    }
    const nextPatch: Record<string, any> = {};
    if (Array.isArray(body.likes)) nextPatch.likes = body.likes.slice(-200);
    if (Array.isArray(body.replies)) nextPatch.replies = body.replies.slice(-40);
    if (isContentEdit) {
      if (body.judul !== undefined) nextPatch.judul = String(body.judul).slice(0, 200);
      if (body.isi !== undefined) nextPatch.isi = String(body.isi).slice(0, 5000);
      if (body.kategori !== undefined) nextPatch.kategori = String(body.kategori);
      if (body.tautan_materi !== undefined) nextPatch.tautan_materi = String(body.tautan_materi).slice(0, 500);
    }
    store.paiDiscussions[idx] = { ...existing, ...nextPatch, updated_at: new Date().toISOString() };
    saveDatabase(db);
    res.json({ post: store.paiDiscussions[idx] });
  });

  app.delete('/api/local-cbt/discussions/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const target = store.paiDiscussions.find((p) => p.id === id);
    if (!target) return res.status(404).json({ error: 'Diskusi tidak ditemukan.' });
    if (!actor.isAdmin && target.authorId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus diskusi milik guru lain.' });
    }
    store.paiDiscussions = store.paiDiscussions.filter((p) => p.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.get('/api/local-cbt/presensi', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const sessions = store.presensiSessions.filter((s) => actor.isAdmin || s.ownerId === actor.id);
    const checkins = store.presensiCheckins.filter((c) => actor.isAdmin || c.teacherId === actor.id);
    res.json({ sessions, checkins });
  });

  app.post('/api/local-cbt/presensi', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const now = new Date().toISOString();
    const session = {
      id: `QRP_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      ownerId: actor.id,
      ownerName: actor.name,
      kelas: String(req.body?.kelas || ''),
      tanggal: String(req.body?.tanggal || ''),
      materi: String(req.body?.materi || ''),
      semester: String(req.body?.semester || 'Ganjil'),
      tahun_pelajaran: String(req.body?.tahun_pelajaran || '2026/2027'),
      aktif: true,
      created_at: now,
      updated_at: now,
    };
    store.presensiSessions.unshift(session);
    saveDatabase(db);
    res.status(201).json({ session });
  });

  app.patch('/api/local-cbt/presensi/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const idx = store.presensiSessions.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Sesi presensi tidak ditemukan.' });
    if (!actor.isAdmin && store.presensiSessions[idx].ownerId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah sesi presensi milik guru lain.' });
    }
    const patch = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    delete patch.id;
    delete patch.ownerId;
    delete patch.created_at;
    store.presensiSessions[idx] = { ...store.presensiSessions[idx], ...patch, updated_at: new Date().toISOString() };
    saveDatabase(db);
    res.json({ session: store.presensiSessions[idx] });
  });

  app.delete('/api/local-cbt/presensi/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const target = store.presensiSessions.find((s) => s.id === id);
    if (!target) return res.status(404).json({ error: 'Sesi presensi tidak ditemukan.' });
    if (!actor.isAdmin && target.ownerId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus sesi presensi milik guru lain.' });
    }
    store.presensiSessions = store.presensiSessions.filter((s) => s.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // --- LOCAL FALLBACK ROUTES FOR ADMINISTRASI WALI KELAS ---
  app.get('/api/local-wali-kelas', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const scope = String(req.query.scope || 'all');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const list = (store.waliKelasItems || []).filter(
      (item) => (actor.isAdmin && scope !== 'mine') || item.ownerId === actor.id
    );
    list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    res.json({ items: list });
  });

  app.post('/api/local-wali-kelas', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const modul = String(body.modul || '').trim().toUpperCase();
    if (!VALID_WALI_KELAS_MODULS.has(modul)) {
      return res.status(400).json({ error: 'Sub-modul Wali Kelas tidak valid.' });
    }
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const now = new Date().toISOString();
    const item = {
      id: `WK_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      ownerId: actor.id,
      ownerName: actor.name,
      kelas: String(body.kelas || 'X TKJ 1').trim().slice(0, 64) || 'X TKJ 1',
      tahunPelajaran: String(body.tahunPelajaran || body.tahun_pelajaran || '2026/2027').trim().slice(0, 32),
      semester: String(body.semester || 'Ganjil').trim().slice(0, 32),
      modul,
      data: sanitizeWaliDataMapServer(body.data),
      createdAt: now,
      updatedAt: now,
    };
    store.waliKelasItems!.unshift(item);
    saveDatabase(db);
    res.status(201).json({ item });
  });

  app.post('/api/local-wali-kelas/bulk', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const incoming = Array.isArray(req.body?.items) ? req.body.items : [];
    if (incoming.length === 0) {
      return res.json({ items: [] });
    }
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const now = new Date().toISOString();
    const created: Array<Record<string, any>> = [];

    for (const raw of incoming.slice(0, 350)) {
      if (!raw || typeof raw !== 'object') continue;
      const modul = String((raw as any).modul || '').trim().toUpperCase();
      if (!VALID_WALI_KELAS_MODULS.has(modul)) continue;
      const item = {
        id: `WK_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        ownerId: actor.id,
        ownerName: actor.name,
        kelas: String((raw as any).kelas || 'X TKJ 1').trim().slice(0, 64) || 'X TKJ 1',
        tahunPelajaran: String((raw as any).tahunPelajaran || (raw as any).tahun_pelajaran || '2026/2027')
          .trim()
          .slice(0, 32),
        semester: String((raw as any).semester || 'Ganjil').trim().slice(0, 32),
        modul,
        data: sanitizeWaliDataMapServer((raw as any).data),
        createdAt: now,
        updatedAt: now,
      };
      store.waliKelasItems!.unshift(item);
      created.push(item);
    }

    saveDatabase(db);
    res.status(201).json({ items: created });
  });

  app.put('/api/local-wali-kelas/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '').trim();
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const list = store.waliKelasItems || [];
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data Wali Kelas tidak ditemukan.' });
    }
    const existing = list[idx];
    if (!actor.isAdmin && existing.ownerId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah data Wali Kelas milik guru lain.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const updated = {
      ...existing,
      id: existing.id,
      ownerId: existing.ownerId,
      ownerName: actor.name || existing.ownerName,
      modul: existing.modul,
      kelas: String(body.kelas ?? existing.kelas).trim().slice(0, 64) || existing.kelas,
      tahunPelajaran: String(body.tahunPelajaran ?? body.tahun_pelajaran ?? existing.tahunPelajaran)
        .trim()
        .slice(0, 32),
      semester: String(body.semester ?? existing.semester).trim().slice(0, 32),
      data: body.data !== undefined ? sanitizeWaliDataMapServer(body.data) : existing.data,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    list[idx] = updated;
    saveDatabase(db);
    res.json({ item: updated });
  });

  app.delete('/api/local-wali-kelas/:id', requireAnyAuth, (req: AuthedRequest, res: Response) => {
    const actor = getActorInfo(req);
    const id = String(req.params.id || '').trim();
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const list = store.waliKelasItems || [];
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data Wali Kelas tidak ditemukan.' });
    }
    if (!actor.isAdmin && list[idx].ownerId !== actor.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus data Wali Kelas milik guru lain.' });
    }
    list.splice(idx, 1);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // --- PUBLIC STUDENT ROUTES (NO AUTH REQUIRED) FOR LOCAL MODE ---
  app.get('/api/public-cbt/exams/:id', (req, res: Response) => {
    const cleanId = sanitizeValidIdServer(req.params.id, 'cbt');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const exam = store.cbtExams.find((e) => e.id === cleanId);
    if (!exam) {
      return res.status(404).json({ error: 'Ujian CBT tidak ditemukan.' });
    }
    res.json({ exam: stripPublicCbtExam(exam) });
  });

  app.get('/api/public-cbt/student-lookup', (req, res: Response) => {
    const nis = normalizeNisIdServer(req.query.nis);
    if (!nis || nis === '-' || !/[a-zA-Z0-9]/.test(nis)) {
      return res.json({ student: null });
    }
    const db = ensureDatabase();
    const siswaRows = Array.isArray(db.sheets.DATA_SISWA) ? db.sheets.DATA_SISWA : [];
    const hit = siswaRows.find((r) => normalizeNisIdServer(r.nis_nisn || r.nis || '') === nis);
    if (!hit) {
      return res.json({ student: null });
    }
    res.json({
      student: {
        nis,
        nama_siswa: String(hit.nama_siswa || '').slice(0, 160),
        kelas: String(hit.kelas || '').slice(0, 64),
        tahun_pelajaran: String(hit.tahun_pelajaran || '').slice(0, 32),
        ownerId: String(hit.owner_id || ''),
        created_at: String(hit.created_at || ''),
        updated_at: String(hit.updated_at || ''),
      },
    });
  });

  app.get('/api/public-cbt/attempts/:id', (req, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length < 16) {
      return res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    }
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const attempt = store.cbtAttempts.find((a) => a.id === id);
    if (!attempt) {
      return res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    }
    res.json({ attempt });
  });

  app.post('/api/public-cbt/attempts', (req, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const cleanExamId = sanitizeValidIdServer(body.examId, 'cbt');
    const nis = normalizeNisIdServer(body.nis);
    const namaSiswa = String(body.nama_siswa || '').trim().slice(0, 160);
    const kelas = String(body.kelas || '').trim().slice(0, 64);

    if (!nis) return res.status(400).json({ error: 'NIS / NISN siswa wajib diisi.' });
    if (!namaSiswa || !kelas) {
      return res.status(400).json({ error: 'Data siswa belum termuat. Masukkan NIS yang terdaftar pada Data Siswa.' });
    }

    const db = ensureDatabase();
    const store = getLocalStore(db);
    const exam = store.cbtExams.find((e) => e.id === cleanExamId);
    if (!exam) return res.status(404).json({ error: 'Ujian CBT tidak ditemukan.' });
    if (!exam.aktif) return res.status(403).json({ error: 'Ujian ini sedang dinonaktifkan oleh guru.' });
    if (exam.tampilkan_token === false) {
      return res.status(403).json({ error: 'Menu ujian siswa sedang disembunyikan oleh guru.' });
    }

    const nowMs = Date.now();
    const startMs = parseExamDateMs(exam.jam_mulai, body.tzOffsetMinutes);
    const endMs = parseExamDateMs(exam.jam_tutup, body.tzOffsetMinutes);
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return res.status(403).json({
        error: `Ujian belum dimulai. Jadwal buka: ${new Date(startMs).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB.`,
      });
    }
    if (Number.isFinite(endMs) && nowMs > endMs) {
      return res.status(403).json({
        error: `Waktu ujian sudah ditutup pada ${new Date(endMs).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB.`,
      });
    }

    const questions: Array<Record<string, any>> = Array.isArray(exam.questions) ? exam.questions : [];
    const questionIds = questions.map((q) => String(q.id));
    const questionOrder = exam.soal_acak ? shuffleServerArray(questionIds) : questionIds;
    const optionOrders: Record<string, string[]> = {};
    for (const q of questions) {
      if (q.bentuk_soal === 'Pilihan Ganda') {
        const available = CBT_OPTION_KEYS.filter((k) => {
          const val = q[`opsi_${k.toLowerCase()}`];
          return typeof val === 'string' && val.trim().length > 0;
        });
        const baseKeys = available.length > 0 ? [...available] : [...CBT_OPTION_KEYS];
        optionOrders[String(q.id)] = exam.opsi_acak ? shuffleServerArray(baseKeys) : baseKeys;
      }
    }

    const totalPg = questions.filter((q) => q.bentuk_soal === 'Pilihan Ganda').length;
    const attemptId = `attempt_${crypto.randomBytes(12).toString('hex')}`;
    const sessionSecret = crypto.randomBytes(16).toString('hex');
    const sessionHash = sha256HexServer(sessionSecret);
    const nowIso = new Date().toISOString();

    const attempt = {
      id: attemptId,
      examId: exam.id,
      teacherId: String(exam.ownerId || ''),
      token_hash: String(exam.token_hash || ''),
      session_hash: sessionHash,
      nis,
      nama_siswa: namaSiswa,
      kelas,
      judul_ujian: String(exam.nama_ujian || ''),
      status: 'sedang_mengerjakan',
      answers: {},
      question_order: questionOrder,
      option_orders: optionOrders,
      answered_count: 0,
      total_questions: questions.length,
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
      created_at: nowIso,
      updated_at: nowIso,
    };

    store.cbtAttempts.unshift(attempt);
    saveDatabase(db);
    res.status(201).json({ attempt, sessionSecret });
  });

  app.patch('/api/public-cbt/attempts/:id', (req, res: Response) => {
    const id = String(req.params.id || '').trim();
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const idx = store.cbtAttempts.findIndex((a) => a.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    const existing = store.cbtAttempts[idx];
    if (existing.status === 'selesai') {
      return res.status(409).json({ error: 'Ujian sudah dikumpulkan dan tidak dapat diubah.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(body.action || 'progress');
    const exam = store.cbtExams.find((e) => e.id === existing.examId);
    const nowIso = new Date().toISOString();

    if (action === 'violation') {
      const answers =
        body.answers && typeof body.answers === 'object' ? sanitizeAnswersMapServer(body.answers) : existing.answers;
      const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
      const nextCount = Number(existing.pelanggaran_count || 0) + 1;
      const newLog = {
        waktu: new Date().toLocaleTimeString('id-ID'),
        alasan: String(body.reason || 'Pelanggaran fokus ujian').trim().slice(0, 180),
      };
      const prevLogs = Array.isArray(existing.pelanggaran_logs) ? existing.pelanggaran_logs : [];
      const nextLogs = [...prevLogs, newLog].slice(-50);
      const maxPelanggaran = Math.min(
        20,
        Math.max(1, Number(exam?.max_pelanggaran || body.maxPelanggaran || 3))
      );
      const nextStatus = nextCount >= maxPelanggaran ? 'terkunci' : 'sedang_mengerjakan';

      store.cbtAttempts[idx] = {
        ...existing,
        answers,
        answered_count: answeredCount,
        pelanggaran_count: nextCount,
        pelanggaran_logs: nextLogs,
        status: nextStatus,
        updated_at: nowIso,
      };
      saveDatabase(db);
      return res.json({ pelanggaran_count: nextCount, pelanggaran_logs: nextLogs, status: nextStatus });
    }

    if (action === 'submit') {
      const answers =
        body.answers && typeof body.answers === 'object' ? sanitizeAnswersMapServer(body.answers) : existing.answers;
      const questions: Array<Record<string, any>> = Array.isArray(exam?.questions) ? exam.questions : [];
      let benarCount = 0;
      let totalPg = 0;
      let earnedWeight = 0;
      let totalPgWeight = 0;

      for (const q of questions) {
        if (q.bentuk_soal === 'Pilihan Ganda') {
          totalPg++;
          const weight = Math.max(1, Number(q.skor) || 1);
          totalPgWeight += weight;
          const chosen = String(answers[q.id] || '').trim().toUpperCase();
          if (chosen) {
            const secretKey = String(exam?.answerKeys?.[q.id]?.kunci_jawaban || '').trim().toUpperCase();
            if (secretKey) {
              if (chosen === secretKey) {
                benarCount++;
                earnedWeight += weight;
              }
            } else if (q.answer_digest) {
              const chosenDigest = sha256HexServer(`${existing.examId}:${q.id}:${chosen}`);
              if (chosenDigest === q.answer_digest) {
                benarCount++;
                earnedWeight += weight;
              }
            }
          }
        }
      }

      const nilaiSkor = totalPgWeight > 0 ? Math.round((earnedWeight / totalPgWeight) * 100) : 0;
      const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
      const raceStats = body.raceStats && typeof body.raceStats === 'object' ? body.raceStats : {};
      const poinBalapan = Math.min(
        1000000,
        Math.max(0, Math.round(Number(raceStats.poin_balapan ?? benarCount * 1000) || 0))
      );
      const durasiDetik = Math.min(86400, Math.max(0, Math.round(Number(raceStats.durasi_detik ?? 0) || 0)));
      const streakTerbaik = Math.min(100, Math.max(0, Math.round(Number(raceStats.streak_terbaik ?? 0) || 0)));

      store.cbtAttempts[idx] = {
        ...existing,
        answers,
        answered_count: answeredCount,
        total_pg: totalPg,
        benar_count: benarCount,
        nilai_skor: nilaiSkor,
        poin_balapan: poinBalapan,
        durasi_detik: durasiDetik,
        streak_terbaik: streakTerbaik,
        status: 'selesai',
        selesai_at: nowIso,
        updated_at: nowIso,
      };
      saveDatabase(db);
      return res.json({
        benar_count: benarCount,
        total_pg: totalPg,
        nilai_skor: nilaiSkor,
        poin_balapan: poinBalapan,
        durasi_detik: durasiDetik,
        streak_terbaik: streakTerbaik,
        selesai_at: nowIso,
      });
    }

    if (existing.status === 'terkunci') {
      return res.status(409).json({ error: 'Sesi ujian sedang terkunci oleh sistem pengawasan.' });
    }

    const answers =
      body.answers && typeof body.answers === 'object' ? sanitizeAnswersMapServer(body.answers) : existing.answers;
    const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
    const patch: Record<string, any> = {
      answers,
      answered_count: answeredCount,
      updated_at: nowIso,
    };
    const raceStats = body.raceStats && typeof body.raceStats === 'object' ? body.raceStats : null;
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
    store.cbtAttempts[idx] = { ...existing, ...patch };
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.get('/api/public-cbt/broadcasts/:teacherId', (req, res: Response) => {
    const teacherId = String(req.params.teacherId || '').trim();
    const db = ensureDatabase();
    const store = getLocalStore(db);
    res.json({ messages: store.cbtBroadcasts[teacherId] || [] });
  });

  app.get('/api/public-presensi/sessions/:id', (req, res: Response) => {
    const cleanId = sanitizeValidIdServer(req.params.id, 'QRP');
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const session = store.presensiSessions.find((s) => s.id === cleanId);
    if (!session) {
      return res.status(404).json({ error: 'Sesi presensi QR tidak ditemukan.' });
    }
    res.json({ session });
  });

  app.get('/api/public-presensi/checkins', (req, res: Response) => {
    const sessionId = sanitizeValidIdServer(req.query.sessionId, 'QRP');
    const nis = normalizeNisIdServer(req.query.nis);
    if (!nis) return res.json({ checkin: null });
    const db = ensureDatabase();
    const store = getLocalStore(db);
    const checkin = store.presensiCheckins.find((c) => c.sessionId === sessionId && c.nis_nisn === nis) || null;
    res.json({ checkin });
  });

  app.post('/api/public-presensi/checkins', (req, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const cleanSessionId = sanitizeValidIdServer(body.sessionId, 'QRP');
    const nis = normalizeNisIdServer(body.nis_nisn);
    const nama = String(body.nama_siswa || '').trim().slice(0, 160);
    const kelas = String(body.kelas || '').trim().slice(0, 64);
    const status = ['Hadir', 'Izin', 'Sakit'].includes(String(body.status)) ? String(body.status) : 'Hadir';
    const keterangan = String(body.keterangan || '').trim().slice(0, 300);

    if (!nis || !nama || !kelas) {
      return res.status(400).json({ error: 'NIS/NISN, nama siswa, dan kelas wajib diisi.' });
    }

    const db = ensureDatabase();
    const store = getLocalStore(db);
    const session = store.presensiSessions.find((s) => s.id === cleanSessionId);
    if (!session) {
      return res.status(404).json({ error: 'Sesi presensi QR tidak ditemukan.' });
    }
    if (!session.aktif) {
      return res.status(403).json({ error: 'Sesi presensi QR sudah ditutup oleh guru.' });
    }

    const existing = store.presensiCheckins.find(
      (c) => c.sessionId === cleanSessionId && c.nis_nisn === nis
    );
    if (existing) {
      return res.json({ checkin: existing });
    }

    const waktuAbsen = new Date().toISOString();
    const checkin = {
      id: sanitizeValidIdServer(`${cleanSessionId}_${nis}`, 'CHK'),
      sessionId: cleanSessionId,
      teacherId: String(session.ownerId || ''),
      nis_nisn: nis,
      nama_siswa: nama,
      kelas,
      status,
      keterangan,
      waktu_absen: waktuAbsen,
      created_at: waktuAbsen,
      updated_at: waktuAbsen,
    };

    store.presensiCheckins.unshift(checkin);
    saveDatabase(db);
    res.status(201).json({ checkin });
  });
}
