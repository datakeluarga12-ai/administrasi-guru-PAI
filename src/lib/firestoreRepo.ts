import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth as getFirebaseAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut as signOutAuth,
  updateProfile as updateAuthProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  ActivityLogEntry,
  AuthUser,
  BaseRecord,
  DashboardSummary,
  SheetName,
  StaleDocumentWarning,
  UserInvite,
} from '../types/administrasi';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { apiFetch } from '../utils/api';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_AGENDA,
  DEFAULT_JADWAL,
  DEFAULT_SCHOOL_SETTINGS,
} from './repoShared';
import { isSupabaseSession } from './supabase';
import {
  bulkCreateSupabaseSheetRecords,
  createSupabaseLoginUserByAdmin,
  createSupabaseSheetRecord,
  createSupabaseUserInvite,
  deleteSupabaseSheetRecord,
  deleteSupabaseUserAdmin,
  deleteSupabaseUserInvite,
  exportSupabaseBackupData,
  getSupabaseDashboardSummary,
  getSupabaseSchoolSettings,
  listSupabaseSheetRows,
  listSupabaseUserInvites,
  listSupabaseUsers,
  restoreSupabaseBackupData,
  saveSupabaseSchoolSettings,
  sendSupabasePasswordReset,
  syncSupabaseDataSiswaToCbtLookup,
  updateSupabaseOwnProfile,
  updateSupabaseSheetRecord,
  updateSupabaseUserAdmin,
  updateSupabaseUserInvite,
} from './supabaseRepo';
import {
  BLUEPRINT_LIMITS,
  clampString,
  normalizeNisId,
  sanitizeModuleFields,
  sanitizeValidId,
  SHARED_READ_SHEETS,
} from './validationConstants';

export { DEFAULT_SCHOOL_SETTINGS };

const CBT_STUDENT_LOOKUP_COL = 'cbt_student_lookup';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return sanitizeValidId(`${prefix}_${rand}`);
}

export function extractDisplayError(err: unknown, fallback = 'Terjadi kesalahan operasi data.'): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message);
    if (parsed && typeof parsed.error === 'string') {
      const lower = parsed.error.toLowerCase();
      if (lower.includes('quota exceeded')) {
        return 'Kuota harian Firestore tercapai. Kuota akan direset kembali besok.';
      }
      if (lower.includes('missing or insufficient permissions')) {
        return 'Anda tidak memiliki izin untuk melakukan operasi data ini.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message || fallback;
}

function computeDerivedFields(sheet: SheetName, record: Record<string, any>) {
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

function parseRecordTimestampMs(record: BaseRecord): number | null {
  const raw = record.updated_at || record.created_at;
  if (!raw || typeof raw !== 'string') return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

const SHEET_LABEL_MAP: Partial<Record<SheetName, string>> = {
  IDENTITAS_GURU: 'Identitas Guru',
  KALENDER: 'Kalender Pendidikan',
  JADWAL_PIKET: 'Jadwal Piket Guru',
  PROTA: 'Program Tahunan',
  PROMES: 'Program Semester',
  CP: 'Capaian Pembelajaran',
  TP_ATP: 'TP & ATP',
  KKTP: 'KKTP',
  MODUL_AJAR: 'Modul Ajar',
  JURNAL: 'Jurnal Mengajar',
  DATA_SISWA: 'Data Siswa',
  PRESENSI: 'Presensi Siswa',
  KISI_KISI: 'Kisi-Kisi Soal',
  KARTU_SOAL: 'Kartu Soal',
  BANK_SOAL: 'Bank Soal',
  NILAI: 'Pengolahan Nilai',
  PENILAIAN_SIKAP: 'Penilaian Sikap',
  ANALISIS: 'Analisis Asesmen',
  REMEDIAL: 'Program Remedial',
  PENGAYAAN: 'Program Pengayaan',
  PROGRAM_KEAGAMAAN: 'Program Keagamaan',
  PENGEMBANGAN_PROFESI: 'Pengembangan Profesi',
  SUPERVISI: 'Supervisi Akademik',
  DOKUMENTASI: 'Dokumentasi & Arsip',
};

function extractActivityTitle(record: BaseRecord, fallbackLabel: string): string {
  const candidates = [
    record.judul_modul,
    record.judul,
    record.nama_kegiatan,
    record.judul_kegiatan,
    record.judul_paket,
    record.materi_tp,
    record.materi_asesmen,
    record.materi,
    record.nama_siswa,
    record.kode_tp,
    record.kode_cp,
    record.keterangan,
    record.nama_guru,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return c.trim();
    }
  }
  return fallbackLabel;
}

function getTodayIndonesianWeekday(): string {
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return days[new Date().getDay()] || 'Senin';
}

function docToBaseRecord(id: string, data: Record<string, any>): BaseRecord {
  const fields = data.fields && typeof data.fields === 'object' ? data.fields : {};
  return {
    ...fields,
    id,
    owner_id: String(data.ownerId || ''),
    owner_name: String(data.ownerName || ''),
    sheet: data.sheet,
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt ?? data.createdAt),
  };
}

function buildAdministrasiPayload(
  sheet: SheetName,
  ownerId: string,
  ownerName: string,
  rawFields: Record<string, any>
) {
  const computed = computeDerivedFields(sheet, rawFields);
  const fields = sanitizeModuleFields(computed);
  return {
    ownerId: sanitizeValidId(ownerId),
    ownerName: clampString(ownerName || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI',
    sheet,
    sharedRead: SHARED_READ_SHEETS.has(sheet),
    tahunPelajaran: clampString(fields.tahun_pelajaran || '', BLUEPRINT_LIMITS.TAHUN_MAX),
    semester: clampString(fields.semester || '', BLUEPRINT_LIMITS.SEMESTER_MAX),
    kelas: clampString(fields.kelas || fields.kelas_diampu || '', BLUEPRINT_LIMITS.KELAS_MAX),
    fields,
  };
}

function mapUserDoc(uid: string, data: Record<string, any>): AuthUser {
  return {
    id: uid,
    username: clampString(data.email || uid, BLUEPRINT_LIMITS.EMAIL_MAX),
    nama_lengkap: clampString(data.nama_lengkap || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX),
    role: data.role === 'admin' ? 'admin' : 'guru',
    nip: clampString(data.nip || '', BLUEPRINT_LIMITS.NIP_MAX),
    email: clampString(data.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
    aktif: data.aktif !== false,
    authSource: 'firebase',
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt),
  };
}

function isLocalSession(): boolean {
  return !auth.currentUser && !isSupabaseSession();
}

function getStarterItemsForUser(ownerId: string, ownerName: string, nip = '198705142019031004') {
  const list: Array<{ sheet: SheetName; data: Record<string, any> }> = [
    {
      sheet: 'IDENTITAS_GURU',
      data: {
        nama_guru: ownerName,
        nip_nuptk: nip || '-',
        nama_sekolah: 'SMK Negeri Karangpucung',
        npsn: '20300690',
        mata_pelajaran: 'Pendidikan Agama Islam dan Budi Pekerti',
        kelas_diampu: 'X TKJ 1, X TKJ 2, X TKR 1, XI AKL 1',
        tahun_pelajaran: '2026/2027',
        semester: 'Ganjil',
        kepala_sekolah: 'Drs. H. Sulistyo Hadi, M.Pd.',
        nip_kepala_sekolah: '196804121995121002',
        alamat_sekolah: 'Jl. Raya Karangpucung, Kab. Cilacap, Jawa Tengah',
      },
    },
    {
      sheet: 'PROTA',
      data: {
        fase: 'Fase E (Kelas X)',
        kelas: 'X',
        elemen: "Al-Qur'an dan Hadis",
        semester: 'Ganjil',
        materi: 'Meraih Kesuksesan dengan Kompetisi dalam Kebaikan dan Etos Kerja (QS. Al-Maidah: 48 & QS. At-Taubah: 105)',
        tujuan_pembelajaran:
          'Peserta didik mampu membaca tartil, menganalisis isi kandungan, serta membiasakan perilaku kompetitif dalam kebaikan dan etos kerja di lingkungan SMK.',
        alokasi_waktu: 9,
        tahun_pelajaran: '2026/2027',
      },
    },
    {
      sheet: 'PROTA',
      data: {
        fase: 'Fase E (Kelas X)',
        kelas: 'X',
        elemen: 'Akidah',
        semester: 'Ganjil',
        materi: "Memahami Hakikat dan Mewujudkan Ketauhidan melalui Syu'abul Iman",
        tujuan_pembelajaran:
          "Peserta didik menganalisis cabang-cabang iman (syu'abul iman) serta menerapkannya dalam sikap amanah dan jujur saat praktik kejuruan.",
        alokasi_waktu: 9,
        tahun_pelajaran: '2026/2027',
      },
    },
    {
      sheet: 'PROMES',
      data: {
        semester: 'Ganjil',
        bulan: 'Juli',
        minggu_ke: 'Minggu 3',
        kelas: 'X (Fase E)',
        materi: 'Kompetisi dalam Kebaikan (QS. Al-Maidah: 48)',
        tujuan_pembelajaran: 'Membaca dengan tartil dan mengidentifikasi hukum tajwid pada QS. Al-Maidah: 48.',
        alokasi_jp: 3,
        jadwal_asesmen: 'Asesmen Diagnostik & Formatif Membaca',
        tahun_pelajaran: '2026/2027',
      },
    },
    {
      sheet: 'TP_ATP',
      data: {
        urutan: 1,
        kode_tp: 'TP-10.1',
        fase: 'Fase E (Kelas X)',
        kelas: 'X',
        elemen: "Al-Qur'an dan Hadis",
        semester: 'Ganjil',
        cp_terkait:
          'Peserta didik menganalisis ayat Al-Qur’an dan hadis tentang perintah untuk berkompetisi dalam kebaikan dan etos kerja.',
        tujuan_pembelajaran:
          'Membaca, menghafal, dan menganalisis pesan utama QS. Al-Maidah: 48 serta QS. At-Taubah: 105 dalam konteks budaya kerja industri.',
        materi: 'Kompetisi dalam Kebaikan dan Etos Kerja',
        alokasi_waktu: 9,
      },
    },
    {
      sheet: 'KKTP',
      data: {
        kode_tp: 'TP-10.1',
        kelas: 'X',
        tujuan_pembelajaran:
          'Membaca, menghafal, dan menganalisis pesan utama QS. Al-Maidah: 48 serta QS. At-Taubah: 105.',
        indikator: 'Ketepatan tajwid, kelancaran hafalan, dan ketajaman analisis penerapan etos kerja.',
        perlu_bimbingan: 'Belum mampu membaca sesuai makhraj dan tajwid dasar (0–60).',
        mulai_berkembang: 'Membaca cukup lancar namun analisis isi kandungan masih terbatas (61–74).',
        sesuai_harapan: 'Membaca tartil, hafal ayat pokok, dan mampu memberi contoh etos kerja SMK (75–89).',
        sangat_baik: 'Membaca sangat fasih, menganalisis mendalam, dan menjadi teladan disiplin di kelas (90–100).',
        deskripsi_capaian:
          'Peserta didik menunjukkan pemahaman baik terhadap nilai kompetisi dalam kebaikan dan etos kerja Islami.',
      },
    },
    {
      sheet: 'MODUL_AJAR',
      data: {
        judul_modul: 'Kompetisi dalam Kebaikan dan Etos Kerja (QS. Al-Maidah: 48 & At-Taubah: 105)',
        fase: 'Fase E (Kelas X)',
        kelas: 'X TKJ 1',
        alokasi_waktu: '3 x 45 Menit (3 JP)',
        semester: 'Ganjil',
        tahun_pelajaran: '2026/2027',
        penyusun: ownerName,
        kompetensi_awal: 'Peserta didik telah mengenal huruf hijaiyah dan hukum bacaan dasar ilmu tajwid.',
        karakteristik_siswa:
          'Siswa kelas X kompetensi keahlian TKJ dengan gaya belajar kinestetik-visual dan berorientasi praktik teknologi.',
        capaian_pembelajaran:
          'Menganalisis ayat Al-Qur’an dan hadis tentang perintah berkompetisi dalam kebaikan dan etos kerja.',
        tujuan_pembelajaran:
          'Siswa mampu membaca QS. Al-Maidah: 48 dengan tartil serta merancang komitmen etos kerja Islami di laboratorium.',
        pemahaman_bermakna: 'Islam mendorong umatnya berprestasi, disiplin, dan profesional sebagai wujud ibadah.',
        pertanyaan_pemantik:
          'Mengapa seorang teknisi atau pekerja profesional muslim harus menjunjung tinggi etos kerja dan kejujuran?',
        materi_pembelajaran:
          'Teks dan kandungan QS. Al-Maidah: 48 dan QS. At-Taubah: 105, tajwid mad/qalqalah, serta etos kerja SMK.',
        metode_pembelajaran: 'Problem Based Learning, Tutor Sebaya, Diskusi Kelompok',
        media_sumber: "Al-Qur'an Digital, Proyektor, LKPD Vokasi, Buku PAI SMK Kemendikbud",
        pendahuluan: 'Salam, tadarus bersama 5 menit, apersepsi kasus dunia kerja IT, penyampaian tujuan pembelajaran.',
        kegiatan_inti:
          'Membaca bergantian (tutor sebaya), mengidentifikasi hukum tajwid, diskusi studi kasus etos kerja di industri, presentasi.',
        penutup: 'Penguatan nilai, refleksi siswa, doa penutup majelis, dan informasi tugas pekan berikutnya.',
        asesmen_diagnostik: 'Tes lisan membaca 2 baris awal QS. Al-Maidah: 48.',
        asesmen_formatif: 'Lembar observasi diskusi dan LKPD analisis tajwid.',
        asesmen_sumatif: 'Uji praktik membaca tartil dan kuis pilihan ganda 10 soal.',
        diferensiasi: 'Siswa mahir menjadi tutor sebaya; siswa pemula didampingi kartu panduan makhraj.',
        remedial: 'Bimbingan intensif membaca tartil di luar jam atau pendampingan tutor sebaya.',
        pengayaan: 'Membuat konten infografis digital tentang etos kerja Islami untuk mading sekolah.',
        refleksi_guru_siswa: 'Mayoritas siswa antusias mengaitkan ayat etos kerja dengan persiapan PKL.',
      },
    },
    {
      sheet: 'DATA_SISWA',
      data: {
        nis_nisn: '20261001',
        nama_siswa: 'Ahmad Rifai',
        kelas: 'X TKJ 1',
        jenis_kelamin: 'Laki-laki',
        tahun_pelajaran: '2026/2027',
        catatan_perkembangan: 'Aktif memimpin tadarus pagi dan disiplin praktik.',
      },
    },
    {
      sheet: 'DATA_SISWA',
      data: {
        nis_nisn: '20261002',
        nama_siswa: 'Siti Nurhaliza',
        kelas: 'X TKJ 1',
        jenis_kelamin: 'Perempuan',
        tahun_pelajaran: '2026/2027',
        catatan_perkembangan: 'Bacaan Al-Qur’an tartil, menjadi tutor sebaya.',
      },
    },
    {
      sheet: 'JURNAL',
      data: {
        tanggal: '2026-07-20',
        kelas: 'X TKJ 1',
        jam_pelajaran: '1 - 3',
        semester: 'Ganjil',
        materi: 'Kompetisi dalam Kebaikan (QS. Al-Maidah: 48)',
        tujuan_pembelajaran: 'Membaca tartil dan mengidentifikasi hukum tajwid pada QS. Al-Maidah: 48.',
        kegiatan_pembelajaran: 'Pembukaan tadarus, pemodelan bacaan oleh guru, latihan berpasangan, dan identifikasi mad.',
        kehadiran: 'Hadir 35, Izin 1',
        tahun_pelajaran: '2026/2027',
        refleksi: 'Pembelajaran berjalan kondusif; 3 siswa memerlukan pendampingan khusus makhraj.',
      },
    },
    {
      sheet: 'NILAI',
      data: {
        nis_nisn: '20261001',
        nama_siswa: 'Ahmad Rifai',
        kelas: 'X TKJ 1',
        materi_tp: 'TP-10.1 Kompetisi dalam Kebaikan',
        nilai_formatif: 88,
        nilai_sumatif: 85,
        nilai_praktik: 90,
        nilai_proyek: 87,
        semester: 'Ganjil',
        tahun_pelajaran: '2026/2027',
      },
    },
    {
      sheet: 'PROGRAM_KEAGAMAAN',
      data: {
        jenis_program: "Tadarus Al-Qur'an",
        nama_kegiatan: 'Tadarus Pagi 15 Menit Sebelum Jam Pertama',
        jadwal: 'Setiap Senin–Kamis, 07.00–07.15 WIB',
        sasaran: 'Seluruh Peserta Didik Muslim Kelas X–XII',
        penanggung_jawab: ownerName,
        status_pelaksanaan: 'Berjalan Rutin',
        tahun_pelajaran: '2026/2027',
        dokumentasi_url: '',
        laporan: 'Pelaksanaan tadarus dipandu melalui sentral audio sekolah dan didampingi wali kelas.',
      },
    },
  ];
  return list.map((item) => ({
    id: makeDocId(item.sheet.slice(0, 3)),
    payload: buildAdministrasiPayload(item.sheet, ownerId, ownerName, item.data),
  }));
}

function getSharedReferenceItems(ownerId: string, ownerName: string) {
  const items: Array<{ sheet: SheetName; data: Record<string, any> }> = [
    {
      sheet: 'KALENDER',
      data: {
        tanggal_mulai: '2026-07-13',
        tanggal_selesai: '2026-07-15',
        jenis: 'Kegiatan Sekolah',
        keterangan: 'MPLS Peserta Didik Baru & Penguatan Karakter Islami',
        jumlah_hari_efektif: 3,
        minggu_efektif: 1,
        tahun_pelajaran: '2026/2027',
        semester: 'Ganjil',
      },
    },
    {
      sheet: 'KALENDER',
      data: {
        tanggal_mulai: '2026-07-20',
        tanggal_selesai: '2026-09-18',
        jenis: 'Minggu Efektif',
        keterangan: 'Kegiatan Belajar Mengajar Efektif Sebelum ASTS Ganjil',
        jumlah_hari_efektif: 44,
        minggu_efektif: 9,
        tahun_pelajaran: '2026/2027',
        semester: 'Ganjil',
      },
    },
    {
      sheet: 'CP',
      data: {
        fase: 'Fase E (Kelas X)',
        elemen: "Al-Qur'an dan Hadis",
        kode_cp: 'CP-E-QH',
        tahun_pelajaran: '2026/2027',
        deskripsi_cp:
          'Peserta didik menganalisis ayat Al-Qur’an dan hadis tentang perintah untuk berkompetisi dalam kebaikan dan etos kerja serta larangan pergaulan bebas dan zina.',
      },
    },
    {
      sheet: 'CP',
      data: {
        fase: 'Fase F (Kelas XI & XII)',
        elemen: "Al-Qur'an dan Hadis",
        kode_cp: 'CP-F-QH',
        tahun_pelajaran: '2026/2027',
        deskripsi_cp:
          'Peserta didik menganalisis ayat Al-Qur’an dan hadis tentang berpikir kritis, ilmu pengetahuan dan teknologi, toleransi, dan memelihara kehidupan manusia.',
      },
    },
  ];
  return items.map((item) => ({
    id: makeDocId(item.sheet.slice(0, 3)),
    payload: buildAdministrasiPayload(item.sheet, ownerId, ownerName, item.data),
  }));
}

export async function ensureUserProfileAndSeed(firebaseUser: User): Promise<AuthUser> {
  const uid = sanitizeValidId(firebaseUser.uid);
  const email = clampString(firebaseUser.email || '', BLUEPRINT_LIMITS.EMAIL_MAX);
  const isBootstrappedAdmin =
    email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified === true;
  const userDocRef = doc(db, 'users', uid);

  let snapData: Record<string, any> | null = null;
  try {
    const snap = await getDoc(userDocRef);
    if (snap.exists()) {
      snapData = snap.data();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  let isAdminUser = isBootstrappedAdmin;
  if (!isAdminUser) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists()) isAdminUser = true;
    } catch {
      // Non-admins may not have an entry in /admins
    }
  }

  let displayName =
    clampString(firebaseUser.displayName || email.split('@')[0] || 'Guru PAI', BLUEPRINT_LIMITS.NAMA_MAX) || 'Guru PAI';

  if (!snapData) {
    let matchedInviteId = '';
    let invitedNip = '';
    let inviteDisabled = false;

    if (email && firebaseUser.emailVerified) {
      try {
        const emailLower = email.toLowerCase();
        const inviteSnap = await getDocs(
          query(collection(db, 'user_invites'), where('emailLower', '==', emailLower))
        );
        if (!inviteSnap.empty) {
          const inviteDoc = inviteSnap.docs[0];
          const inviteData = inviteDoc.data();
          matchedInviteId = inviteDoc.id;
          if (inviteData.nama_lengkap) {
            displayName = clampString(inviteData.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || displayName;
          }
          if (inviteData.nip) {
            invitedNip = clampString(inviteData.nip, BLUEPRINT_LIMITS.NIP_MAX);
          }
          if (inviteData.aktif === false && !isAdminUser) {
            inviteDisabled = true;
          }
        }
      } catch {
        // Ignore invite lookup failures so standard verified sign-in remains resilient
      }
    }

    if (inviteDisabled) {
      return {
        id: uid,
        username: email || uid,
        nama_lengkap: displayName,
        role: 'guru',
        nip: invitedNip,
        email,
        aktif: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    }

    const newProfile = {
      uid,
      email,
      nama_lengkap: displayName,
      nip: invitedNip,
      role: isAdminUser ? 'admin' : 'guru',
      aktif: true,
      seeded: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(userDocRef, newProfile);
      if (matchedInviteId) {
        await deleteDoc(doc(db, 'user_invites', matchedInviteId)).catch(() => {});
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }
    snapData = { ...newProfile, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  }

  // Ensure /admins/{uid} exists for bootstrapped admin so rules & admin UI stay consistent
  if (isAdminUser) {
    const adminRef = doc(db, 'admins', uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          email,
          nama_lengkap: clampString(snapData.nama_lengkap || displayName, BLUEPRINT_LIMITS.NAMA_MAX),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${uid}`);
    }

    // Ensure settings/school exists when admin logs in
    const schoolRef = doc(db, 'settings', 'school');
    try {
      const schoolSnap = await getDoc(schoolRef);
      if (!schoolSnap.exists()) {
        await setDoc(schoolRef, {
          ownerId: uid,
          ownerName: clampString(snapData.nama_lengkap || displayName, BLUEPRINT_LIMITS.NAMA_MAX),
          nama_sekolah: DEFAULT_SCHOOL_SETTINGS.nama_sekolah,
          npsn: DEFAULT_SCHOOL_SETTINGS.npsn,
          alamat_sekolah: DEFAULT_SCHOOL_SETTINGS.alamat_sekolah,
          kabupaten: DEFAULT_SCHOOL_SETTINGS.kabupaten,
          provinsi: DEFAULT_SCHOOL_SETTINGS.provinsi,
          kepala_sekolah: DEFAULT_SCHOOL_SETTINGS.kepala_sekolah,
          nip_kepala_sekolah: DEFAULT_SCHOOL_SETTINGS.nip_kepala_sekolah,
          tahun_pelajaran_aktif: DEFAULT_SCHOOL_SETTINGS.tahun_pelajaran_aktif,
          semester_aktif: DEFAULT_SCHOOL_SETTINGS.semester_aktif,
          kkm_default: DEFAULT_SCHOOL_SETTINGS.kkm_default,
          jadwal_mengajar: DEFAULT_JADWAL,
          agenda: DEFAULT_AGENDA,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/school');
    }
  }

  // Seed initial Kurikulum Merdeka PAI records once for each verified user
  if (!snapData.seeded && snapData.aktif !== false) {
    const batch = writeBatch(db);
    const ownerName = clampString(snapData.nama_lengkap || displayName, BLUEPRINT_LIMITS.NAMA_MAX);
    const starterItems = getStarterItemsForUser(uid, ownerName, snapData.nip || '198705142019031004');
    for (const item of starterItems) {
      batch.set(doc(db, 'administrasi_items', item.id), {
        ...item.payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (isAdminUser) {
      const sharedSnap = await getDocs(
        query(collection(db, 'administrasi_items'), where('sharedRead', '==', true))
      ).catch(() => null);
      if (!sharedSnap || sharedSnap.empty) {
        for (const refItem of getSharedReferenceItems(uid, ownerName)) {
          batch.set(doc(db, 'administrasi_items', refItem.id), {
            ...refItem.payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    batch.update(userDocRef, {
      seeded: true,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      snapData.seeded = true;
      await Promise.all(
        starterItems
          .filter((item) => item.payload.sheet === 'DATA_SISWA')
          .map((item) => syncSingleStudentToLookup(item.payload.fields, uid, isAdminUser))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'administrasi_items');
    }
  }

  return mapUserDoc(uid, snapData);
}

export async function getSchoolSettings(): Promise<BaseRecord> {
  if (isSupabaseSession()) {
    return getSupabaseSchoolSettings();
  }
  if (isLocalSession()) {
    const res = await apiFetch<{ settings: BaseRecord }>('/api/data/settings');
    return res.settings || DEFAULT_SCHOOL_SETTINGS;
  }
  try {
    const snap = await getDoc(doc(db, 'settings', 'school'));
    if (!snap.exists()) return DEFAULT_SCHOOL_SETTINGS;
    const d = snap.data();
    return {
      id: snap.id,
      owner_id: String(d.ownerId || ''),
      owner_name: String(d.ownerName || ''),
      nama_sekolah: d.nama_sekolah || DEFAULT_SCHOOL_SETTINGS.nama_sekolah,
      npsn: d.npsn || DEFAULT_SCHOOL_SETTINGS.npsn,
      alamat_sekolah: d.alamat_sekolah || DEFAULT_SCHOOL_SETTINGS.alamat_sekolah,
      kabupaten: d.kabupaten || DEFAULT_SCHOOL_SETTINGS.kabupaten,
      provinsi: d.provinsi || DEFAULT_SCHOOL_SETTINGS.provinsi,
      kepala_sekolah: d.kepala_sekolah || DEFAULT_SCHOOL_SETTINGS.kepala_sekolah,
      nip_kepala_sekolah: d.nip_kepala_sekolah || DEFAULT_SCHOOL_SETTINGS.nip_kepala_sekolah,
      tahun_pelajaran_aktif: d.tahun_pelajaran_aktif || DEFAULT_SCHOOL_SETTINGS.tahun_pelajaran_aktif,
      semester_aktif: d.semester_aktif || DEFAULT_SCHOOL_SETTINGS.semester_aktif,
      kkm_default: Number(d.kkm_default ?? 75),
      jadwal_mengajar: Array.isArray(d.jadwal_mengajar) ? d.jadwal_mengajar : DEFAULT_JADWAL,
      agenda: Array.isArray(d.agenda) ? d.agenda : DEFAULT_AGENDA,
      created_at: toIsoString(d.createdAt),
      updated_at: toIsoString(d.updatedAt),
    };
  } catch (err: any) {
    // Allow fallback when non-admin logs in before admin creates settings/school
    if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
      return DEFAULT_SCHOOL_SETTINGS;
    }
    handleFirestoreError(err, OperationType.GET, 'settings/school');
  }
}

export async function saveSchoolSettings(currentUser: AuthUser, next: Record<string, any>): Promise<BaseRecord> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return saveSupabaseSchoolSettings(currentUser, next);
  }
  if (isLocalSession()) {
    const res = await apiFetch<{ settings: BaseRecord }>('/api/data/settings', {
      method: 'PUT',
      body: JSON.stringify(next),
    });
    return res.settings;
  }
  const ref = doc(db, 'settings', 'school');
  const existing = await getDoc(ref).catch((err) => handleFirestoreError(err, OperationType.GET, 'settings/school'));

  const payload = {
    ownerName: clampString(currentUser.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || 'Administrator',
    nama_sekolah: clampString(next.nama_sekolah || 'SMK Negeri Karangpucung', BLUEPRINT_LIMITS.NAMA_MAX),
    npsn: clampString(next.npsn || '20300690', BLUEPRINT_LIMITS.NPSN_MAX),
    alamat_sekolah: clampString(next.alamat_sekolah || '', BLUEPRINT_LIMITS.ALAMAT_MAX),
    kabupaten: clampString(next.kabupaten || 'Kabupaten Cilacap', BLUEPRINT_LIMITS.KAB_PROV_MAX),
    provinsi: clampString(next.provinsi || 'Jawa Tengah', BLUEPRINT_LIMITS.KAB_PROV_MAX),
    kepala_sekolah: clampString(next.kepala_sekolah || '', BLUEPRINT_LIMITS.NAMA_MAX),
    nip_kepala_sekolah: clampString(next.nip_kepala_sekolah || '', BLUEPRINT_LIMITS.NIP_MAX),
    tahun_pelajaran_aktif: clampString(next.tahun_pelajaran_aktif || '2026/2027', BLUEPRINT_LIMITS.TAHUN_MAX),
    semester_aktif: next.semester_aktif === 'Genap' ? 'Genap' : 'Ganjil',
    kkm_default: Math.max(0, Math.min(100, Number(next.kkm_default ?? 75))),
    jadwal_mengajar: Array.isArray(next.jadwal_mengajar)
      ? next.jadwal_mengajar.slice(0, BLUEPRINT_LIMITS.JADWAL_LIST_MAX)
      : DEFAULT_JADWAL,
    agenda: Array.isArray(next.agenda)
      ? next.agenda.slice(0, BLUEPRINT_LIMITS.AGENDA_LIST_MAX)
      : DEFAULT_AGENDA,
    updatedAt: serverTimestamp(),
  };

  try {
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        ownerId: sanitizeValidId(currentUser.id),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/school');
  }
  return getSchoolSettings();
}

export async function listSheetRows(
  sheet: SheetName,
  currentUser: AuthUser,
  options: { scope?: 'mine' | 'all' } = {}
): Promise<BaseRecord[]> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return listSupabaseSheetRows(sheet, currentUser, options);
  }
  if (isLocalSession()) {
    const scopeParam = options.scope === 'mine' ? '?scope=mine' : '';
    const res = await apiFetch<{ rows: BaseRecord[] }>(`/api/data/sheets/${sheet}${scopeParam}`);
    return Array.isArray(res.rows) ? res.rows : [];
  }
  const colRef = collection(db, 'administrasi_items');
  const isBootstrappedAdmin =
    (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && options.scope !== 'mine';

  const resultMap = new Map<string, BaseRecord>();

  if (isBootstrappedAdmin) {
    try {
      const snap = await getDocs(query(colRef, where('sheet', '==', sheet)));
      for (const d of snap.docs) {
        resultMap.set(d.id, docToBaseRecord(d.id, d.data()));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `administrasi_items/${sheet}`);
    }
  } else {
    try {
      const ownSnap = await getDocs(query(colRef, where('ownerId', '==', currentUser.id)));
      for (const d of ownSnap.docs) {
        const data = d.data();
        if (data.sheet === sheet) {
          resultMap.set(d.id, docToBaseRecord(d.id, data));
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `administrasi_items/${sheet}`);
    }

    if (SHARED_READ_SHEETS.has(sheet)) {
      try {
        const sharedSnap = await getDocs(query(colRef, where('sharedRead', '==', true)));
        for (const d of sharedSnap.docs) {
          const data = d.data();
          if (data.sheet === sheet && !resultMap.has(d.id)) {
            resultMap.set(d.id, docToBaseRecord(d.id, data));
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `administrasi_items/${sheet}`);
      }
    }
  }

  const sorted = Array.from(resultMap.values()).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  if (sheet === 'DATA_SISWA' && sorted.length > 0) {
    void syncDataSiswaToCbtLookup(currentUser, sorted);
  }
  return sorted;
}

function buildStudentLookupPayload(
  fields: Record<string, any>,
  ownerId: string
): { nis: string; nama_siswa: string; kelas: string; tahun_pelajaran: string; ownerId: string } | null {
  const nis = normalizeNisId(fields.nis_nisn);
  const namaSiswa = clampString(fields.nama_siswa || '', BLUEPRINT_LIMITS.NAMA_MAX);
  const kelas = clampString(fields.kelas || '', BLUEPRINT_LIMITS.KELAS_MAX);
  const tahunPelajaran = clampString(fields.tahun_pelajaran || '', BLUEPRINT_LIMITS.TAHUN_MAX);
  if (!nis || nis === '-' || !/[a-zA-Z0-9]/.test(nis) || !namaSiswa || !kelas) {
    return null;
  }
  return {
    nis,
    nama_siswa: namaSiswa,
    kelas,
    tahun_pelajaran: tahunPelajaran,
    ownerId: sanitizeValidId(ownerId),
  };
}

async function syncSingleStudentToLookup(
  fields: Record<string, any>,
  ownerId: string,
  isAdminUser: boolean
): Promise<void> {
  const payload = buildStudentLookupPayload(fields, ownerId);
  if (!payload) return;
  const ref = doc(db, CBT_STUDENT_LOOKUP_COL, payload.nis);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const data = existing.data();
      if (data.ownerId === payload.ownerId || isAdminUser) {
        await updateDoc(ref, {
          nama_siswa: payload.nama_siswa,
          kelas: payload.kelas,
          tahun_pelajaran: payload.tahun_pelajaran,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal: avoid blocking user workflows if an identical NIS belongs to another teacher
  }
}

async function deleteStudentLookupByNis(nisRaw: unknown): Promise<void> {
  const nis = normalizeNisId(nisRaw);
  if (!nis || nis === '-') return;
  try {
    await deleteDoc(doc(db, CBT_STUDENT_LOOKUP_COL, nis));
  } catch {
    // Ignore missing or cross-owner lookup entries
  }
}

export async function syncDataSiswaToCbtLookup(currentUser: AuthUser, existingRows?: BaseRecord[]): Promise<void> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return syncSupabaseDataSiswaToCbtLookup(currentUser, existingRows);
  }
  const isAdminUser =
    currentUser.role === 'admin' || (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
  let rows = existingRows;
  if (!rows) {
    try {
      const colRef = collection(db, 'administrasi_items');
      const snap = isAdminUser
        ? await getDocs(query(colRef, where('sheet', '==', 'DATA_SISWA')))
        : await getDocs(query(colRef, where('ownerId', '==', currentUser.id)));
      rows = snap.docs
        .map((d) => docToBaseRecord(d.id, d.data()))
        .filter((r) => r.sheet === 'DATA_SISWA');
    } catch {
      return;
    }
  }
  await Promise.all(
    rows.map((row) => syncSingleStudentToLookup(row, row.owner_id || currentUser.id, isAdminUser))
  );
}

export async function createSheetRecord(
  sheet: SheetName,
  currentUser: AuthUser,
  rawFields: Record<string, any>
): Promise<BaseRecord> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return createSupabaseSheetRecord(sheet, currentUser, rawFields);
  }
  if (isLocalSession()) {
    const computed = computeDerivedFields(sheet, rawFields);
    const res = await apiFetch<{ record: BaseRecord }>(`/api/data/sheets/${sheet}`, {
      method: 'POST',
      body: JSON.stringify({ fields: computed }),
    });
    return res.record;
  }
  const id = makeDocId(sheet.slice(0, 3));
  const payload = buildAdministrasiPayload(sheet, currentUser.id, currentUser.nama_lengkap, rawFields);
  try {
    await setDoc(doc(db, 'administrasi_items', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `administrasi_items/${id}`);
  }
  if (sheet === 'DATA_SISWA') {
    const isAdminUser =
      currentUser.role === 'admin' || (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
    await syncSingleStudentToLookup(payload.fields, currentUser.id, isAdminUser);
  }
  const nowIso = new Date().toISOString();
  return docToBaseRecord(id, { ...payload, createdAt: nowIso, updatedAt: nowIso });
}

export async function bulkCreateSheetRecords(
  sheet: SheetName,
  currentUser: AuthUser,
  items: Array<Record<string, any>>
): Promise<BaseRecord[]> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return bulkCreateSupabaseSheetRecords(sheet, currentUser, items);
  }
  if (isLocalSession()) {
    const computedItems = items.map((raw) => computeDerivedFields(sheet, raw));
    const res = await apiFetch<{ records: BaseRecord[] }>(`/api/data/sheets/${sheet}/bulk`, {
      method: 'POST',
      body: JSON.stringify({ items: computedItems }),
    });
    return res.records || [];
  }
  const created: BaseRecord[] = [];
  const nowIso = new Date().toISOString();
  const chunkSize = 400;

  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const raw of chunk) {
      const id = makeDocId(sheet.slice(0, 3));
      const payload = buildAdministrasiPayload(sheet, currentUser.id, currentUser.nama_lengkap, raw);
      batch.set(doc(db, 'administrasi_items', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      created.push(docToBaseRecord(id, { ...payload, createdAt: nowIso, updatedAt: nowIso }));
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `administrasi_items/${sheet}`);
    }
  }
  if (sheet === 'DATA_SISWA' && created.length > 0) {
    await syncDataSiswaToCbtLookup(currentUser, created);
  }
  return created;
}

export async function updateSheetRecord(
  sheet: SheetName,
  id: string,
  currentUser: AuthUser,
  rawFields: Record<string, any>
): Promise<BaseRecord> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return updateSupabaseSheetRecord(sheet, id, currentUser, rawFields);
  }
  if (isLocalSession()) {
    const computed = computeDerivedFields(sheet, rawFields);
    const res = await apiFetch<{ record: BaseRecord }>(`/api/data/sheets/${sheet}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ fields: computed }),
    });
    return res.record;
  }
  const cleanId = sanitizeValidId(id);
  const payload = buildAdministrasiPayload(sheet, currentUser.id, currentUser.nama_lengkap, rawFields);
  let previousNis = '';
  let recordOwnerId = rawFields.owner_id || currentUser.id;

  if (sheet === 'DATA_SISWA') {
    const prevSnap = await getDoc(doc(db, 'administrasi_items', cleanId)).catch(() => null);
    if (prevSnap && prevSnap.exists()) {
      const prevData = prevSnap.data();
      previousNis = normalizeNisId(prevData.fields?.nis_nisn);
      if (prevData.ownerId) recordOwnerId = String(prevData.ownerId);
    }
  }

  try {
    await updateDoc(doc(db, 'administrasi_items', cleanId), {
      ownerName: payload.ownerName,
      tahunPelajaran: payload.tahunPelajaran,
      semester: payload.semester,
      kelas: payload.kelas,
      fields: payload.fields,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `administrasi_items/${cleanId}`);
  }

  if (sheet === 'DATA_SISWA') {
    const nextNis = normalizeNisId(payload.fields.nis_nisn);
    if (previousNis && previousNis !== nextNis) {
      await deleteStudentLookupByNis(previousNis);
    }
    const isAdminUser =
      currentUser.role === 'admin' || (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
    await syncSingleStudentToLookup(payload.fields, recordOwnerId, isAdminUser);
  }

  const nowIso = new Date().toISOString();
  return docToBaseRecord(cleanId, {
    ...payload,
    ownerId: recordOwnerId,
    createdAt: rawFields.created_at || nowIso,
    updatedAt: nowIso,
  });
}

export async function deleteSheetRecord(id: string): Promise<void> {
  if (isSupabaseSession()) {
    return deleteSupabaseSheetRecord(id);
  }
  if (isLocalSession()) {
    await apiFetch(`/api/data/sheets/ALL/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return;
  }
  const cleanId = sanitizeValidId(id);
  let deletedStudentNis = '';
  const prevSnap = await getDoc(doc(db, 'administrasi_items', cleanId)).catch(() => null);
  if (prevSnap && prevSnap.exists() && prevSnap.data().sheet === 'DATA_SISWA') {
    deletedStudentNis = normalizeNisId(prevSnap.data().fields?.nis_nisn);
  }
  try {
    await deleteDoc(doc(db, 'administrasi_items', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `administrasi_items/${cleanId}`);
  }
  if (deletedStudentNis) {
    await deleteStudentLookupByNis(deletedStudentNis);
  }
}

export async function saveSignatories(
  currentUser: AuthUser,
  input: {
    kepala_sekolah?: string;
    nip_kepala_sekolah?: string;
    nama_guru?: string;
    nip_nuptk?: string;
  }
): Promise<BaseRecord> {
  const kepalaSekolah = clampString(input.kepala_sekolah || '', BLUEPRINT_LIMITS.NAMA_MAX);
  const nipKepalaSekolah = clampString(input.nip_kepala_sekolah || '', BLUEPRINT_LIMITS.NIP_MAX);
  const namaGuru = clampString(input.nama_guru || '', BLUEPRINT_LIMITS.NAMA_MAX);
  const nipGuru = clampString(input.nip_nuptk || '', BLUEPRINT_LIMITS.NIP_MAX);

  const [existingIdentitas, settings] = await Promise.all([
    listSheetRows('IDENTITAS_GURU', currentUser, { scope: 'mine' }),
    getSchoolSettings(),
  ]);

  let saved: BaseRecord;
  if (existingIdentitas.length > 0) {
    const first = existingIdentitas[0];
    saved = await updateSheetRecord('IDENTITAS_GURU', first.id, currentUser, {
      ...first,
      ...(kepalaSekolah ? { kepala_sekolah: kepalaSekolah } : {}),
      ...(nipKepalaSekolah ? { nip_kepala_sekolah: nipKepalaSekolah } : {}),
      ...(namaGuru ? { nama_guru: namaGuru } : {}),
      ...(nipGuru ? { nip_nuptk: nipGuru } : {}),
    });
  } else {
    saved = await createSheetRecord('IDENTITAS_GURU', currentUser, {
      nama_guru: namaGuru || currentUser.nama_lengkap,
      nip_nuptk: nipGuru || currentUser.nip || '-',
      nama_sekolah: settings.nama_sekolah || 'SMK Negeri Karangpucung',
      npsn: settings.npsn || '20300690',
      mata_pelajaran: 'Pendidikan Agama Islam dan Budi Pekerti',
      kelas_diampu: 'X TKJ 1',
      tahun_pelajaran: settings.tahun_pelajaran_aktif || '2026/2027',
      semester: settings.semester_aktif || 'Ganjil',
      kepala_sekolah: kepalaSekolah || settings.kepala_sekolah || '',
      nip_kepala_sekolah: nipKepalaSekolah || settings.nip_kepala_sekolah || '',
      alamat_sekolah: settings.alamat_sekolah || 'Jl. Raya Karangpucung, Kab. Cilacap, Jawa Tengah',
    });
  }

  if (currentUser.role === 'admin' && (kepalaSekolah || nipKepalaSekolah)) {
    await saveSchoolSettings(currentUser, {
      ...settings,
      ...(kepalaSekolah ? { kepala_sekolah: kepalaSekolah } : {}),
      ...(nipKepalaSekolah ? { nip_kepala_sekolah: nipKepalaSekolah } : {}),
    });
  }

  return saved;
}

export async function getDashboardSummary(currentUser: AuthUser): Promise<DashboardSummary> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return getSupabaseDashboardSummary(currentUser);
  }
  let docsList: BaseRecord[] = [];
  let sharedPiketRows: BaseRecord[] = [];
  let pengaturan: BaseRecord;

  if (isLocalSession()) {
    const res = await apiFetch<{
      pengaturan: BaseRecord;
      sheets: Record<string, BaseRecord[]>;
    }>('/api/data/dashboard');
    pengaturan = res.pengaturan || DEFAULT_SCHOOL_SETTINGS;
    for (const rows of Object.values(res.sheets || {})) {
      if (Array.isArray(rows)) {
        docsList.push(...rows);
      }
    }
  } else {
    const isBootstrappedAdmin = (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
    const colRef = collection(db, 'administrasi_items');

    try {
      const snap = isBootstrappedAdmin
        ? await getDocs(colRef)
        : await getDocs(query(colRef, where('ownerId', '==', currentUser.id)));
      docsList = snap.docs.map((d) => docToBaseRecord(d.id, d.data()));
      if (!isBootstrappedAdmin) {
        const sharedSnap = await getDocs(query(colRef, where('sharedRead', '==', true))).catch(() => null);
        if (sharedSnap) {
          const ownIds = new Set(docsList.map((d) => d.id));
          sharedPiketRows = sharedSnap.docs
            .map((d) => docToBaseRecord(d.id, d.data()))
            .filter((r) => r.sheet === 'JADWAL_PIKET' && !ownIds.has(r.id));
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'administrasi_items');
    }
    pengaturan = await getSchoolSettings();
  }

  const bySheet = (sheet: SheetName) => docsList.filter((r) => r.sheet === sheet);

  const identitasRows = bySheet('IDENTITAS_GURU').filter((r) => r.owner_id === currentUser.id);
  const identitasGuru = identitasRows[0] || bySheet('IDENTITAS_GURU')[0] || null;

  const siswaRows = bySheet('DATA_SISWA');
  const modulRows = bySheet('MODUL_AJAR');
  const kisiRows = bySheet('KISI_KISI');
  const kartuRows = bySheet('KARTU_SOAL');
  const bankRows = bySheet('BANK_SOAL');
  const nilaiRows = bySheet('NILAI');
  const sikapRows = bySheet('PENILAIAN_SIKAP');
  const analisisRows = bySheet('ANALISIS');
  const protaRows = bySheet('PROTA');
  const promesRows = bySheet('PROMES');
  const tpRows = bySheet('TP_ATP');
  const kktpRows = bySheet('KKTP');
  const jurnalRows = bySheet('JURNAL');
  const presensiRows = bySheet('PRESENSI');
  const progRows = bySheet('PROGRAM_KEAGAMAAN');
  const profesiRows = bySheet('PENGEMBANGAN_PROFESI');
  const supervisiRows = bySheet('SUPERVISI');

  const kelasSet = new Set<string>();
  if (identitasGuru?.kelas_diampu) {
    for (const k of String(identitasGuru.kelas_diampu).split(',')) {
      const clean = k.trim();
      if (clean) kelasSet.add(clean);
    }
  }
  for (const s of siswaRows) {
    if (s.kelas) kelasSet.add(String(s.kelas).trim());
  }

  const administrasiCount =
    protaRows.length +
    promesRows.length +
    tpRows.length +
    kktpRows.length +
    modulRows.length +
    jurnalRows.length +
    kisiRows.length +
    kartuRows.length +
    bankRows.length +
    analisisRows.length +
    sikapRows.length +
    progRows.length +
    profesiRows.length +
    supervisiRows.length;

  const asesmenCount = kisiRows.length + kartuRows.length + bankRows.length + analisisRows.length + sikapRows.length;

  const kategoriList = [
    {
      kategori: 'Perencanaan (Prota/Promes/ATP/KKTP)',
      terisi: protaRows.length + promesRows.length + tpRows.length + kktpRows.length,
      target: 8,
    },
    { kategori: 'Modul Ajar Kurikulum Merdeka', terisi: modulRows.length, target: 4 },
    {
      kategori: 'Jurnal, Data Siswa & Presensi',
      terisi: jurnalRows.length + (siswaRows.length > 0 ? 1 : 0) + (presensiRows.length > 0 ? 1 : 0),
      target: 6,
    },
    {
      kategori: 'Asesmen, Soal & Pengolahan Nilai',
      terisi: asesmenCount + (nilaiRows.length > 0 ? 1 : 0),
      target: 6,
    },
    { kategori: 'Program Khusus Keagamaan PAI', terisi: progRows.length, target: 4 },
    { kategori: 'Pengembangan Profesi & Supervisi', terisi: profesiRows.length + supervisiRows.length, target: 3 },
  ];

  const cpRows = bySheet('CP');
  const kalenderRows = bySheet('KALENDER');
  const remedialRows = bySheet('REMEDIAL');
  const pengayaanRows = bySheet('PENGAYAAN');
  const dokumentasiRows = bySheet('DOKUMENTASI');

  const docTargets: Array<{
    sheet: SheetName;
    nama: string;
    kategori: string;
    count: number;
    target: number;
    rows: BaseRecord[];
    trackFreshness?: boolean;
  }> = [
    { sheet: 'IDENTITAS_GURU', nama: 'Identitas Guru', kategori: 'Perencanaan', count: bySheet('IDENTITAS_GURU').length, target: 1, rows: bySheet('IDENTITAS_GURU') },
    { sheet: 'KALENDER', nama: 'Kalender Pendidikan', kategori: 'Perencanaan', count: kalenderRows.length, target: 2, rows: kalenderRows, trackFreshness: true },
    { sheet: 'PROTA', nama: 'Program Tahunan', kategori: 'Perencanaan', count: protaRows.length, target: 2, rows: protaRows, trackFreshness: true },
    { sheet: 'PROMES', nama: 'Program Semester', kategori: 'Perencanaan', count: promesRows.length, target: 2, rows: promesRows, trackFreshness: true },
    { sheet: 'CP', nama: 'Capaian Pembelajaran', kategori: 'Perencanaan', count: cpRows.length, target: 2, rows: cpRows },
    { sheet: 'TP_ATP', nama: 'TP & ATP', kategori: 'Perencanaan', count: tpRows.length, target: 2, rows: tpRows, trackFreshness: true },
    { sheet: 'KKTP', nama: 'KKTP', kategori: 'Perencanaan', count: kktpRows.length, target: 2, rows: kktpRows, trackFreshness: true },
    { sheet: 'MODUL_AJAR', nama: 'Modul Ajar', kategori: 'Modul Ajar', count: modulRows.length, target: 4, rows: modulRows, trackFreshness: true },
    { sheet: 'JURNAL', nama: 'Jurnal Mengajar', kategori: 'Pelaksanaan', count: jurnalRows.length, target: 4, rows: jurnalRows, trackFreshness: true },
    { sheet: 'DATA_SISWA', nama: 'Data Siswa', kategori: 'Pelaksanaan', count: siswaRows.length, target: 5, rows: siswaRows, trackFreshness: true },
    { sheet: 'PRESENSI', nama: 'Presensi Siswa', kategori: 'Pelaksanaan', count: presensiRows.length, target: 4, rows: presensiRows, trackFreshness: true },
    { sheet: 'KISI_KISI', nama: 'Kisi-Kisi Soal', kategori: 'Asesmen', count: kisiRows.length, target: 2, rows: kisiRows, trackFreshness: true },
    { sheet: 'KARTU_SOAL', nama: 'Kartu Soal', kategori: 'Asesmen', count: kartuRows.length, target: 2, rows: kartuRows, trackFreshness: true },
    { sheet: 'BANK_SOAL', nama: 'Bank Soal', kategori: 'Asesmen', count: bankRows.length, target: 5, rows: bankRows, trackFreshness: true },
    { sheet: 'NILAI', nama: 'Pengolahan Nilai', kategori: 'Asesmen', count: nilaiRows.length, target: 5, rows: nilaiRows, trackFreshness: true },
    { sheet: 'PENILAIAN_SIKAP', nama: 'Penilaian Sikap', kategori: 'Asesmen', count: sikapRows.length, target: 4, rows: sikapRows, trackFreshness: true },
    { sheet: 'ANALISIS', nama: 'Analisis Asesmen', kategori: 'Asesmen', count: analisisRows.length, target: 2, rows: analisisRows, trackFreshness: true },
    { sheet: 'REMEDIAL', nama: 'Program Remedial', kategori: 'Asesmen', count: remedialRows.length, target: 2, rows: remedialRows },
    { sheet: 'PENGAYAAN', nama: 'Program Pengayaan', kategori: 'Asesmen', count: pengayaanRows.length, target: 2, rows: pengayaanRows },
    { sheet: 'PROGRAM_KEAGAMAAN', nama: 'Program Keagamaan', kategori: 'Program PAI', count: progRows.length, target: 4, rows: progRows, trackFreshness: true },
    { sheet: 'PENGEMBANGAN_PROFESI', nama: 'Pengembangan Profesi', kategori: 'Profesi & Supervisi', count: profesiRows.length, target: 2, rows: profesiRows },
    { sheet: 'SUPERVISI', nama: 'Supervisi Pembelajaran', kategori: 'Profesi & Supervisi', count: supervisiRows.length, target: 1, rows: supervisiRows },
    { sheet: 'DOKUMENTASI', nama: 'Dokumentasi & Laporan', kategori: 'Profesi & Supervisi', count: dokumentasiRows.length, target: 2, rows: dokumentasiRows },
  ];

  const nowMs = Date.now();
  const msPerDay = 1000 * 60 * 60 * 24;
  const staleThresholdDays = 30;

  const staleDocuments: StaleDocumentWarning[] = [];
  for (const item of docTargets) {
    if (!item.trackFreshness || item.rows.length === 0) continue;
    let latestMs: number | null = null;
    for (const row of item.rows) {
      const ts = parseRecordTimestampMs(row);
      if (ts !== null && (latestMs === null || ts > latestMs)) {
        latestMs = ts;
      }
    }
    if (latestMs === null) continue;
    const daysSinceUpdate = Math.floor((nowMs - latestMs) / msPerDay);
    if (daysSinceUpdate >= staleThresholdDays) {
      staleDocuments.push({
        sheet: item.sheet,
        nama: item.nama,
        kategori: item.kategori,
        lastUpdatedAt: new Date(latestMs).toISOString(),
        daysSinceUpdate,
        itemCount: item.rows.length,
      });
    }
  }

  staleDocuments.sort((a, b) => {
    if (a.sheet === 'MODUL_AJAR' && b.sheet !== 'MODUL_AJAR') return -1;
    if (b.sheet === 'MODUL_AJAR' && a.sheet !== 'MODUL_AJAR') return 1;
    return b.daysSinceUpdate - a.daysSinceUpdate;
  });

  const kelengkapanDokumen = docTargets.map((item) => ({
    sheet: item.sheet,
    nama: item.nama,
    kategori: item.kategori,
    terisi: item.count,
    target: item.target,
    persen: Math.min(100, Math.round((item.count / item.target) * 100)),
  }));

  const progresKelengkapan = kategoriList.map((item) => ({
    ...item,
    persen: Math.min(100, Math.round((item.terisi / item.target) * 100)),
  }));

  const recentActivities: ActivityLogEntry[] = docsList
    .filter((r) => Boolean(r.sheet))
    .slice()
    .sort((a, b) => (parseRecordTimestampMs(b) ?? 0) - (parseRecordTimestampMs(a) ?? 0))
    .slice(0, 25)
    .map((r) => {
      const sheet = r.sheet as SheetName;
      const sheetLabel = SHEET_LABEL_MAP[sheet] || String(sheet);
      const createdMs = Date.parse(r.created_at || '');
      const updatedMs = Date.parse(r.updated_at || '');
      const isUpdated = Number.isFinite(createdMs) && Number.isFinite(updatedMs) && updatedMs - createdMs > 3000;
      return {
        id: r.id,
        sheet,
        sheetLabel,
        title: extractActivityTitle(r, sheetLabel),
        ownerName: r.owner_name || currentUser.nama_lengkap,
        action: isUpdated ? 'diperbarui' : 'dibuat',
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });

  const todayDay = getTodayIndonesianWeekday().toLowerCase();
  const allPiketRows = [...bySheet('JADWAL_PIKET'), ...sharedPiketRows];
  const piketHariIni = allPiketRows.filter(
    (p) =>
      String(p.hari || '').trim().toLowerCase() === todayDay &&
      String(p.status_aktif || 'Aktif').trim() === 'Aktif'
  );

  return {
    kelasDiampuCount: kelasSet.size,
    kelasList: Array.from(kelasSet),
    pesertaDidikCount: siswaRows.length,
    administrasiCount,
    modulAjarCount: modulRows.length,
    asesmenCount,
    programPaiCount: progRows.length,
    progresKelengkapan,
    kelengkapanDokumen,
    staleDocuments,
    recentActivities,
    piketHariIni,
    identitasGuru,
    pengaturan,
  };
}

export async function listUsers(currentUser: AuthUser): Promise<AuthUser[]> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return listSupabaseUsers(currentUser);
  }
  if (isLocalSession()) {
    return currentUser.role === 'admin' ? listLocalAccounts() : [currentUser];
  }
  const isBootstrappedAdmin = (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
  if (!isBootstrappedAdmin) {
    try {
      const own = await getDoc(doc(db, 'users', currentUser.id));
      return own.exists() ? [mapUserDoc(own.id, own.data())] : [currentUser];
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${currentUser.id}`);
    }
  }

  try {
    const snap = await getDocs(collection(db, 'users'));
    return snap.docs.map((d) => mapUserDoc(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function listLocalAccounts(): Promise<AuthUser[]> {
  const res = await apiFetch<{ users: AuthUser[] }>('/api/accounts');
  return Array.isArray(res.users) ? res.users.map((u) => ({ ...u, authSource: 'local' })) : [];
}

export async function createLocalAccount(input: {
  username: string;
  nama_lengkap: string;
  email?: string;
  nip?: string;
  role: 'admin' | 'guru';
  password: string;
  aktif: boolean;
}): Promise<AuthUser> {
  const res = await apiFetch<{ user: AuthUser }>('/api/accounts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return { ...res.user, authSource: 'local' };
}

export async function updateLocalAccount(
  id: string,
  patch: {
    username?: string;
    nama_lengkap?: string;
    email?: string;
    nip?: string;
    role?: 'admin' | 'guru';
    aktif?: boolean;
    password?: string;
  }
): Promise<AuthUser> {
  const res = await apiFetch<{ user: AuthUser }>(`/api/accounts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return { ...res.user, authSource: 'local' };
}

export async function deleteLocalAccount(id: string): Promise<void> {
  await apiFetch(`/api/accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function changeLocalPassword(currentPassword: string, newPassword: string): Promise<AuthUser> {
  const res = await apiFetch<{ user: AuthUser }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return { ...res.user, authSource: 'local' };
}

export async function updateOwnProfile(
  currentUser: AuthUser,
  patch: { nama_lengkap: string; nip: string }
): Promise<AuthUser> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return updateSupabaseOwnProfile(currentUser, patch);
  }
  if (isLocalSession() || currentUser.authSource === 'local') {
    const res = await apiFetch<{ user: AuthUser }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return { ...res.user, authSource: 'local' };
  }
  const nama_lengkap = clampString(patch.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX) || currentUser.nama_lengkap;
  const nip = clampString(patch.nip, BLUEPRINT_LIMITS.NIP_MAX);
  try {
    await updateDoc(doc(db, 'users', currentUser.id), {
      nama_lengkap,
      nip,
      seeded: true,
      updatedAt: serverTimestamp(),
    });
    if (auth.currentUser && auth.currentUser.uid === currentUser.id) {
      await updateAuthProfile(auth.currentUser, { displayName: nama_lengkap }).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.id}`);
  }
  return { ...currentUser, nama_lengkap, nip, updated_at: new Date().toISOString() };
}

function mapAdminAuthError(err: any, fallback: string): string {
  const code = String(err?.code || '');
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Email tersebut sudah terdaftar di sistem autentikasi. Jika akun masuk via Google/pernah daftar, gunakan tab Undangan Google atau edit user yang sudah ada.';
    case 'auth/invalid-email':
      return 'Format email login tidak valid.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 8 karakter kombinasi huruf dan angka.';
    case 'auth/operation-not-allowed':
      return 'Metode login Email & Kata Sandi belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/too-many-requests':
      return 'Terlalu banyak permintaan ke server autentikasi. Tunggu beberapa saat lalu coba lagi.';
    default:
      return err?.message || fallback;
  }
}

export async function createLoginUserByAdmin(
  _currentUser: AuthUser,
  input: {
    nama_lengkap: string;
    email: string;
    password: string;
    nip?: string;
    role: 'admin' | 'guru';
    aktif: boolean;
  }
): Promise<{ user: AuthUser; verificationEmailSent: boolean }> {
  if (isSupabaseSession() || _currentUser.authSource === 'supabase') {
    return createSupabaseLoginUserByAdmin(_currentUser, input);
  }
  const nama_lengkap = clampString(input.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const email = clampString(input.email, BLUEPRINT_LIMITS.EMAIL_MAX);
  const nip = clampString(input.nip || '', BLUEPRINT_LIMITS.NIP_MAX);
  const role: 'admin' | 'guru' = input.role === 'admin' ? 'admin' : 'guru';
  const aktif = input.aktif !== false;

  if (nama_lengkap.length < 3) {
    throw new Error('Nama lengkap minimal 3 karakter.');
  }
  if (!email.includes('@') || !email.includes('.')) {
    throw new Error('Masukkan alamat email yang valid.');
  }
  if (!input.password || input.password.length < 8) {
    throw new Error('Kata sandi awal minimal 8 karakter.');
  }

  const secondaryAppName = `admin_provision_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getFirebaseAuth(secondaryApp);

  let createdUid = '';
  let verificationEmailSent = false;

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, input.password);
    createdUid = sanitizeValidId(cred.user.uid);
    await updateAuthProfile(cred.user, { displayName: nama_lengkap }).catch(() => {});
    try {
      await sendEmailVerification(cred.user);
      verificationEmailSent = true;
    } catch {
      verificationEmailSent = false;
    }
  } catch (err: any) {
    throw new Error(mapAdminAuthError(err, 'Gagal membuat akun login baru.'));
  } finally {
    await signOutAuth(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }

  const nowIso = new Date().toISOString();
  const profilePayload = {
    uid: createdUid,
    email,
    nama_lengkap,
    nip,
    role,
    aktif,
    seeded: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', createdUid), profilePayload);
    if (role === 'admin') {
      await setDoc(doc(db, 'admins', createdUid), {
        uid: createdUid,
        email,
        nama_lengkap,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    // Remove matching pending invite if one existed for this email
    const existingInviteSnap = await getDocs(
      query(collection(db, 'user_invites'), where('emailLower', '==', email.toLowerCase()))
    ).catch(() => null);
    if (existingInviteSnap && !existingInviteSnap.empty) {
      await Promise.all(
        existingInviteSnap.docs.map((d) => deleteDoc(doc(db, 'user_invites', d.id)).catch(() => {}))
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${createdUid}`);
  }

  return {
    verificationEmailSent,
    user: {
      id: createdUid,
      username: email,
      nama_lengkap,
      role,
      nip,
      email,
      aktif,
      created_at: nowIso,
      updated_at: nowIso,
    },
  };
}

export async function sendUserPasswordReset(email: string): Promise<void> {
  if (isSupabaseSession()) {
    return sendSupabasePasswordReset(email);
  }
  const cleanEmail = clampString(email, BLUEPRINT_LIMITS.EMAIL_MAX);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Alamat email user tidak valid untuk pengiriman reset kata sandi.');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err: any) {
    throw new Error(mapAdminAuthError(err, 'Gagal mengirim email reset kata sandi.'));
  }
}

function mapInviteDoc(id: string, data: Record<string, any>): UserInvite {
  return {
    id,
    email: clampString(data.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
    emailLower: clampString(data.emailLower || data.email || '', BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase(),
    nama_lengkap: clampString(data.nama_lengkap || '', BLUEPRINT_LIMITS.NAMA_MAX),
    nip: clampString(data.nip || '', BLUEPRINT_LIMITS.NIP_MAX),
    role: 'guru',
    aktif: data.aktif !== false,
    createdBy: String(data.createdBy || ''),
    created_at: toIsoString(data.createdAt),
    updated_at: toIsoString(data.updatedAt),
  };
}

export async function listUserInvites(currentUser: AuthUser): Promise<UserInvite[]> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return listSupabaseUserInvites(currentUser);
  }
  if (isLocalSession()) return [];
  const isBootstrappedAdmin = (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
  if (!isBootstrappedAdmin) return [];
  try {
    const snap = await getDocs(collection(db, 'user_invites'));
    return snap.docs
      .map((d) => mapInviteDoc(d.id, d.data()))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'user_invites');
  }
}

export async function createUserInvite(
  currentUser: AuthUser,
  input: { email: string; nama_lengkap: string; nip?: string; aktif: boolean }
): Promise<UserInvite> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return createSupabaseUserInvite(currentUser, input);
  }
  const email = clampString(input.email, BLUEPRINT_LIMITS.EMAIL_MAX);
  const emailLower = email.toLowerCase();
  const nama_lengkap = clampString(input.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const nip = clampString(input.nip || '', BLUEPRINT_LIMITS.NIP_MAX);
  const aktif = input.aktif !== false;

  if (!email.includes('@') || !email.includes('.')) {
    throw new Error('Masukkan alamat email Google yang valid.');
  }
  if (nama_lengkap.length < 3) {
    throw new Error('Nama lengkap minimal 3 karakter.');
  }

  const existingSnap = await getDocs(
    query(collection(db, 'user_invites'), where('emailLower', '==', emailLower))
  ).catch(() => null);
  if (existingSnap && !existingSnap.empty) {
    throw new Error(`Email ${email} sudah ada di daftar pra-registrasi Google.`);
  }

  const id = makeDocId('INV');
  const nowIso = new Date().toISOString();
  const payload = {
    id,
    email,
    emailLower,
    nama_lengkap,
    nip,
    role: 'guru',
    aktif,
    createdBy: sanitizeValidId(currentUser.id),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'user_invites', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `user_invites/${id}`);
  }

  return {
    id,
    email,
    emailLower,
    nama_lengkap,
    nip,
    role: 'guru',
    aktif,
    createdBy: currentUser.id,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export async function updateUserInvite(
  invite: UserInvite,
  patch: { email?: string; nama_lengkap?: string; nip?: string; aktif?: boolean }
): Promise<UserInvite> {
  if (isSupabaseSession()) {
    return updateSupabaseUserInvite(invite, patch);
  }
  const email = clampString(patch.email ?? invite.email, BLUEPRINT_LIMITS.EMAIL_MAX);
  const emailLower = email.toLowerCase();
  const nama_lengkap = clampString(patch.nama_lengkap ?? invite.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const nip = clampString(patch.nip ?? invite.nip, BLUEPRINT_LIMITS.NIP_MAX);
  const aktif = patch.aktif ?? invite.aktif;

  if (!email.includes('@') || !email.includes('.')) {
    throw new Error('Masukkan alamat email Google yang valid.');
  }
  if (nama_lengkap.length < 3) {
    throw new Error('Nama lengkap minimal 3 karakter.');
  }

  try {
    await updateDoc(doc(db, 'user_invites', invite.id), {
      email,
      emailLower,
      nama_lengkap,
      nip,
      aktif,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `user_invites/${invite.id}`);
  }

  return {
    ...invite,
    email,
    emailLower,
    nama_lengkap,
    nip,
    aktif,
    updated_at: new Date().toISOString(),
  };
}

export async function deleteUserInvite(inviteId: string): Promise<void> {
  if (isSupabaseSession()) {
    return deleteSupabaseUserInvite(inviteId);
  }
  const cleanId = sanitizeValidId(inviteId);
  try {
    await deleteDoc(doc(db, 'user_invites', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `user_invites/${cleanId}`);
  }
}

export async function updateUserAdmin(
  targetUser: AuthUser,
  patch: { role?: 'admin' | 'guru'; aktif?: boolean; nama_lengkap?: string; nip?: string }
): Promise<AuthUser> {
  if (isSupabaseSession() || targetUser.authSource === 'supabase') {
    return updateSupabaseUserAdmin(targetUser, patch);
  }
  const nextRole = patch.role ?? targetUser.role;
  const nextAktif = patch.aktif ?? targetUser.aktif;
  const nextNama = clampString(patch.nama_lengkap ?? targetUser.nama_lengkap, BLUEPRINT_LIMITS.NAMA_MAX);
  const nextNip = clampString(patch.nip ?? targetUser.nip ?? '', BLUEPRINT_LIMITS.NIP_MAX);

  try {
    await updateDoc(doc(db, 'users', targetUser.id), {
      nama_lengkap: nextNama,
      nip: nextNip,
      role: nextRole,
      aktif: nextAktif,
      updatedAt: serverTimestamp(),
    });
    const adminRef = doc(db, 'admins', targetUser.id);
    if (nextRole === 'admin') {
      const existingAdmin = await getDoc(adminRef).catch(() => null);
      if (existingAdmin && existingAdmin.exists()) {
        await updateDoc(adminRef, {
          email: clampString(targetUser.email || targetUser.username, BLUEPRINT_LIMITS.EMAIL_MAX),
          nama_lengkap: nextNama,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(adminRef, {
          uid: targetUser.id,
          email: clampString(targetUser.email || targetUser.username, BLUEPRINT_LIMITS.EMAIL_MAX),
          nama_lengkap: nextNama,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else if (patch.role) {
      await deleteDoc(adminRef).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
  }
  return {
    ...targetUser,
    role: nextRole,
    aktif: nextAktif,
    nama_lengkap: nextNama,
    nip: nextNip,
    updated_at: new Date().toISOString(),
  };
}

export async function deleteUserAdmin(targetUid: string): Promise<void> {
  if (isSupabaseSession()) {
    return deleteSupabaseUserAdmin(targetUid);
  }
  const cleanUid = sanitizeValidId(targetUid);
  try {
    await deleteDoc(doc(db, 'users', cleanUid));
    await deleteDoc(doc(db, 'admins', cleanUid)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${cleanUid}`);
  }
}

export async function exportBackupData(currentUser: AuthUser): Promise<{
  exportedAt: string;
  app: string;
  sheets: Record<string, any[]>;
}> {
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return exportSupabaseBackupData(currentUser);
  }
  if (isLocalSession()) {
    return apiFetch('/api/data/backup');
  }
  const isBootstrappedAdmin = (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
  const colRef = collection(db, 'administrasi_items');

  let docs: BaseRecord[] = [];
  try {
    const snap = isBootstrappedAdmin
      ? await getDocs(colRef)
      : await getDocs(query(colRef, where('ownerId', '==', currentUser.id)));
    docs = snap.docs.map((d) => docToBaseRecord(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'administrasi_items');
  }

  const pengaturan = await getSchoolSettings();
  const sheets: Record<string, any[]> = {
    USERS: currentUser.role === 'admin' ? await listUsers(currentUser) : [],
    PENGATURAN: [pengaturan],
  };

  for (const r of docs) {
    const s = String(r.sheet || '');
    if (!s) continue;
    if (!sheets[s]) sheets[s] = [];
    sheets[s].push(r);
  }

  return {
    exportedAt: new Date().toISOString(),
    app: 'Sistem Administrasi Guru PAI SMK Negeri Karangpucung',
    sheets,
  };
}

export async function restoreBackupData(
  currentUser: AuthUser,
  incomingSheets: Record<string, any[]>
): Promise<number> {
  if (!incomingSheets || typeof incomingSheets !== 'object') {
    throw new Error('Format file backup JSON tidak valid.');
  }
  if (isSupabaseSession() || currentUser.authSource === 'supabase') {
    return restoreSupabaseBackupData(currentUser, incomingSheets);
  }
  if (isLocalSession()) {
    const res = await apiFetch<{ restoredCount: number }>('/api/data/restore', {
      method: 'POST',
      body: JSON.stringify({ sheets: incomingSheets }),
    });
    return Number(res.restoredCount || 0);
  }

  let restoredCount = 0;
  const toWrite: Array<{ sheet: SheetName; data: Record<string, any> }> = [];

  for (const [sheetKey, rows] of Object.entries(incomingSheets)) {
    if (sheetKey === 'USERS' || sheetKey === 'PENGATURAN' || !Array.isArray(rows)) continue;
    for (const row of rows) {
      if (row && typeof row === 'object') {
        toWrite.push({ sheet: sheetKey as SheetName, data: row });
      }
    }
  }

  for (let i = 0; i < toWrite.length; i += 350) {
    const chunk = toWrite.slice(i, i + 350);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const id = makeDocId(item.sheet.slice(0, 3));
      const payload = buildAdministrasiPayload(item.sheet, currentUser.id, currentUser.nama_lengkap, item.data);
      batch.set(doc(db, 'administrasi_items', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      restoredCount++;
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'administrasi_items');
    }
  }

  return restoredCount;
}
