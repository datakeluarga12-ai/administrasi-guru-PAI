import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const SHEET_NAMES = [
  'USERS',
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
  'PENGATURAN',
] as const;

export type SheetName = (typeof SHEET_NAMES)[number];

export interface StoredUser {
  id: string;
  username: string;
  nama_lengkap: string;
  role: 'admin' | 'guru';
  nip?: string;
  email?: string;
  aktif: boolean;
  passwordHash: string;
  mustChangePassword?: boolean;
  created_at: string;
  updated_at: string;
}

export interface DatabaseState {
  sheets: Record<SheetName, Array<Record<string, any>>>;
  meta?: {
    defaultAdminSeeded?: boolean;
  };
  localStore?: {
    cbtExams: Array<Record<string, any>>;
    cbtAttempts: Array<Record<string, any>>;
    cbtBroadcasts: Record<string, Array<Record<string, any>>>;
    paiDiscussions: Array<Record<string, any>>;
    presensiSessions: Array<Record<string, any>>;
    presensiCheckins: Array<Record<string, any>>;
    waliKelasItems?: Array<Record<string, any>>;
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'database.json');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function createInitialDatabase(): DatabaseState {
  const ts = nowIso();
  const sheets = {} as Record<SheetName, Array<Record<string, any>>>;
  for (const name of SHEET_NAMES) {
    sheets[name] = [];
  }

  sheets.PENGATURAN = [
    {
      id: 'SET_01',
      owner_id: 'system',
      owner_name: 'Administrator',
      nama_sekolah: 'SMK Negeri Karangpucung',
      npsn: '20300690',
      alamat_sekolah: 'Jl. Raya Karangpucung, Kec. Karangpucung, Kab. Cilacap, Jawa Tengah 53255',
      kabupaten: 'Kabupaten Cilacap',
      provinsi: 'Jawa Tengah',
      kepala_sekolah: 'Drs. H. Sulistyo Hadi, M.Pd.',
      nip_kepala_sekolah: '196804121995121002',
      tahun_pelajaran_aktif: '2026/2027',
      semester_aktif: 'Ganjil',
      kkm_default: 75,
      jadwal_mengajar_json: JSON.stringify([
        { hari: 'Senin', jam: '07.30 - 09.45', kelas: 'X TKJ 1', materi: 'QS. Al-Maidah: 48 & Etos Kerja', ruang: 'R. Teori 04' },
        { hari: 'Selasa', jam: '10.00 - 12.15', kelas: 'X TKR 1', materi: 'Syariah & Prinsip Ekonomi Islam', ruang: 'Bengkel TKR' },
        { hari: 'Rabu', jam: '07.30 - 09.45', kelas: 'XI AKL 1', materi: 'Berpikir Kritis & IPTEK', ruang: 'R. AKL 02' },
        { hari: 'Kamis', jam: '08.15 - 10.30', kelas: 'X TKJ 2', materi: 'Kompetisi dalam Kebaikan', ruang: 'Lab TKJ' },
        { hari: 'Jumat', jam: '07.00 - 08.30', kelas: 'Semua Kelas', materi: 'Tadarus & Pembinaan Akhlak', ruang: 'Masjid Sekolah' },
      ]),
      agenda_json: JSON.stringify([
        { tanggal: '2026-07-13', kegiatan: 'Hari Pertama Masuk Tahun Pelajaran 2026/2027', kategori: 'Akademik' },
        { tanggal: '2026-08-17', kegiatan: 'Upacara HUT RI ke-81 & Doa Bersama Kebangsaan', kategori: 'Nasional' },
        { tanggal: '2026-09-21', kegiatan: 'Asesmen Sumatif Tengah Semester (ASTS) Ganjil', kategori: 'Asesmen' },
        { tanggal: '2026-10-05', kegiatan: 'Peringatan Maulid Nabi Muhammad SAW di Masjid Sekolah', kategori: 'PHBI' },
      ]),
      created_at: ts,
      updated_at: ts,
    },
  ];

  sheets.KALENDER = [
    {
      id: makeId('KAL'),
      owner_id: 'system',
      owner_name: 'Administrator',
      tanggal_mulai: '2026-07-13',
      tanggal_selesai: '2026-07-15',
      jenis: 'Kegiatan Sekolah',
      keterangan: 'MPLS Peserta Didik Baru & Penguatan Karakter Islami',
      jumlah_hari_efektif: 3,
      minggu_efektif: 1,
      tahun_pelajaran: '2026/2027',
      semester: 'Ganjil',
      created_at: ts,
      updated_at: ts,
    },
    {
      id: makeId('KAL'),
      owner_id: 'system',
      owner_name: 'Administrator',
      tanggal_mulai: '2026-07-20',
      tanggal_selesai: '2026-09-18',
      jenis: 'Minggu Efektif',
      keterangan: 'Kegiatan Belajar Mengajar Efektif Sebelum ASTS Ganjil',
      jumlah_hari_efektif: 44,
      minggu_efektif: 9,
      tahun_pelajaran: '2026/2027',
      semester: 'Ganjil',
      created_at: ts,
      updated_at: ts,
    },
    {
      id: makeId('KAL'),
      owner_id: 'system',
      owner_name: 'Administrator',
      tanggal_mulai: '2026-09-21',
      tanggal_selesai: '2026-09-26',
      jenis: 'Asesmen / Ujian',
      keterangan: 'Asesmen Sumatif Tengah Semester (ASTS) Ganjil',
      jumlah_hari_efektif: 5,
      minggu_efektif: 1,
      tahun_pelajaran: '2026/2027',
      semester: 'Ganjil',
      created_at: ts,
      updated_at: ts,
    },
  ];

  sheets.CP = [
    {
      id: makeId('CP'),
      owner_id: 'system',
      owner_name: 'Kurikulum',
      fase: 'Fase E (Kelas X)',
      elemen: "Al-Qur'an dan Hadis",
      kode_cp: 'CP-E-QH',
      tahun_pelajaran: '2026/2027',
      deskripsi_cp:
        'Peserta didik menganalisis ayat Al-Qur’an dan hadis tentang perintah untuk berkompetisi dalam kebaikan dan etos kerja serta larangan pergaulan bebas dan zina; dapat membaca Al-Qur’an dengan tartil, menghafal dengan fasih dan lancar ayat Al-Qur’an serta hadis tentang perintah untuk berkompetisi dalam kebaikan dan etos kerja serta bahaya dari pergaulan bebas dan zina; dapat menyajikan konten dan paparan tentang perintah untuk berkompetisi dalam kebaikan dan etos kerja serta larangan pergaulan bebas dan zina.',
      created_at: ts,
      updated_at: ts,
    },
    {
      id: makeId('CP'),
      owner_id: 'system',
      owner_name: 'Kurikulum',
      fase: 'Fase E (Kelas X)',
      elemen: 'Akidah',
      kode_cp: 'CP-E-AKD',
      tahun_pelajaran: '2026/2027',
      deskripsi_cp:
        'Peserta didik menganalisis makna syu’abul iman (cabang-cabang iman), pengertian, dalil, macam dan manfaatnya; mempresentasikan makna syu’abul iman dalam kehidupan sehari-hari di lingkungan sekolah dan dunia kerja SMK.',
      created_at: ts,
      updated_at: ts,
    },
    {
      id: makeId('CP'),
      owner_id: 'system',
      owner_name: 'Kurikulum',
      fase: 'Fase F (Kelas XI & XII)',
      elemen: "Al-Qur'an dan Hadis",
      kode_cp: 'CP-F-QH',
      tahun_pelajaran: '2026/2027',
      deskripsi_cp:
        'Peserta didik menganalisis ayat Al-Qur’an dan hadis tentang berpikir kritis, ilmu pengetahuan dan teknologi, toleransi, dan memelihara kehidupan manusia; membiasakan membaca Al-Qur’an dengan meyakini bahwa berpikir kritis dan menjaga kerukunan merupakan perintah agama.',
      created_at: ts,
      updated_at: ts,
    },
  ];

  return { sheets };
}

let cachedDb: DatabaseState | null = null;

export function ensureDatabase(): DatabaseState {
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial = createInitialDatabase();
    writeDatabaseFile(initial);
    cachedDb = initial;
    return initial;
  }
  const raw = fs.readFileSync(DB_PATH, 'utf-8');
  const parsed = JSON.parse(raw) as DatabaseState;
  for (const name of SHEET_NAMES) {
    if (!Array.isArray(parsed.sheets[name])) {
      parsed.sheets[name] = [];
    }
  }
  cachedDb = parsed;
  return parsed;
}

function writeDatabaseFile(db: DatabaseState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function saveDatabase(db: DatabaseState): void {
  cachedDb = db;
  writeDatabaseFile(db);
}

export function isValidSheetName(name: string): name is SheetName {
  return (SHEET_NAMES as readonly string[]).includes(name);
}

export function sanitizeUser(u: StoredUser) {
  const { passwordHash: _omit, ...safe } = u;
  return safe;
}
