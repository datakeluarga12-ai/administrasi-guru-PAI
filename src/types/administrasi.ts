export type UserRole = 'admin' | 'guru';

export type SheetName =
  | 'USERS'
  | 'IDENTITAS_GURU'
  | 'KALENDER'
  | 'JADWAL_PIKET'
  | 'PROTA'
  | 'PROMES'
  | 'CP'
  | 'TP_ATP'
  | 'KKTP'
  | 'MODUL_AJAR'
  | 'JURNAL'
  | 'DATA_SISWA'
  | 'PRESENSI'
  | 'KISI_KISI'
  | 'KARTU_SOAL'
  | 'BANK_SOAL'
  | 'NILAI'
  | 'PENILAIAN_SIKAP'
  | 'ANALISIS'
  | 'REMEDIAL'
  | 'PENGAYAAN'
  | 'PROGRAM_KEAGAMAAN'
  | 'PENGEMBANGAN_PROFESI'
  | 'SUPERVISI'
  | 'DOKUMENTASI'
  | 'PENGATURAN';

export interface AuthUser {
  id: string;
  username: string;
  nama_lengkap: string;
  role: UserRole;
  nip?: string;
  email?: string;
  aktif: boolean;
  authSource?: 'local' | 'firebase' | 'supabase';
  mustChangePassword?: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserInvite {
  id: string;
  email: string;
  emailLower: string;
  nama_lengkap: string;
  nip: string;
  role: 'guru';
  aktif: boolean;
  createdBy: string;
  created_at: string;
  updated_at: string;
}

export interface BaseRecord {
  id: string;
  owner_id: string;
  owner_name?: string;
  created_at: string;
  updated_at: string;
  [key: string]: any;
}

export interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'image';
  options?: string[];
  required?: boolean;
  placeholder?: string;
  tableVisible?: boolean;
  numeric?: boolean;
  colSpan?: 1 | 2;
}

export interface ModuleConfig {
  sheet: SheetName;
  title: string;
  shortTitle: string;
  description: string;
  sharedRead?: boolean;
  adminOnlyWrite?: boolean;
  fields: FieldDef[];
  supportsExcelImport?: boolean;
  supportsAiDraft?: boolean;
  aiTaskType?: string;
}

export interface StaleDocumentWarning {
  sheet: SheetName;
  nama: string;
  kategori: string;
  lastUpdatedAt: string;
  daysSinceUpdate: number;
  itemCount: number;
}

export interface ActivityLogEntry {
  id: string;
  sheet: SheetName;
  sheetLabel: string;
  title: string;
  ownerName: string;
  action: 'dibuat' | 'diperbarui';
  createdAt: string;
  updatedAt: string;
}

export interface DashboardSummary {
  kelasDiampuCount: number;
  kelasList: string[];
  pesertaDidikCount: number;
  administrasiCount: number;
  modulAjarCount: number;
  asesmenCount: number;
  programPaiCount: number;
  progresKelengkapan: Array<{
    kategori: string;
    terisi: number;
    target: number;
    persen: number;
  }>;
  kelengkapanDokumen: Array<{
    sheet: SheetName;
    nama: string;
    kategori: string;
    terisi: number;
    target: number;
    persen: number;
  }>;
  staleDocuments: StaleDocumentWarning[];
  recentActivities: ActivityLogEntry[];
  piketHariIni: BaseRecord[];
  identitasGuru: BaseRecord | null;
  pengaturan: BaseRecord | null;
}

export interface GeneratedSoalItem {
  nomor_soal: number;
  pertanyaan: string;
  opsi_a: string;
  opsi_b: string;
  opsi_c: string;
  opsi_d: string;
  opsi_e: string;
  kunci_jawaban: string;
  tingkat_kesulitan: string;
  dalil_relevan: string;
  pembahasan: string;
  skor: number;
}

export type CbtOptionKey = 'A' | 'B' | 'C' | 'D' | 'E';
export type CbtJenis = 'biasa' | 'quisis';

export interface CbtQuestionPublic {
  id: string;
  nomor_soal: number;
  bentuk_soal: 'Pilihan Ganda' | 'Uraian';
  pertanyaan: string;
  opsi_a: string;
  opsi_b: string;
  opsi_c: string;
  opsi_d: string;
  opsi_e: string;
  dalil_relevan: string;
  skor: number;
  answer_digest: string;
}

export interface CbtExam {
  id: string;
  ownerId: string;
  ownerName: string;
  nama_ujian: string;
  jam_mulai: string;
  jam_tutup: string;
  soal_acak: boolean;
  opsi_acak: boolean;
  anti_curang: boolean;
  max_pelanggaran: number;
  aktif: boolean;
  tampilkan_token: boolean;
  jenis_cbt?: CbtJenis;
  quisis_waktu_per_soal?: number;
  quisis_bonus_kecepatan?: boolean;
  quisis_tampilkan_klasemen?: boolean;
  token_hash: string;
  bank_soal_ids: string[];
  questions: CbtQuestionPublic[];
  token?: string;
  answerKeys?: Record<string, { kunci_jawaban: string; pembahasan: string }>;
  created_at: string;
  updated_at: string;
}

export type CbtAttemptStatus = 'sedang_mengerjakan' | 'selesai' | 'terkunci';

export interface CbtViolationLog {
  waktu: string;
  alasan: string;
}

export interface CbtAttempt {
  id: string;
  examId: string;
  teacherId: string;
  token_hash: string;
  session_hash: string;
  nis?: string;
  nama_siswa: string;
  kelas: string;
  judul_ujian: string;
  status: CbtAttemptStatus;
  answers: Record<string, string>;
  question_order: string[];
  option_orders: Record<string, CbtOptionKey[]>;
  answered_count: number;
  total_questions: number;
  total_pg: number;
  benar_count: number;
  nilai_skor: number;
  pelanggaran_count: number;
  pelanggaran_logs: CbtViolationLog[];
  poin_balapan?: number;
  durasi_detik?: number;
  streak_terbaik?: number;
  mulai_at: string;
  selesai_at: string;
  created_at: string;
  updated_at: string;
}

export interface CbtStudentLookup {
  nis: string;
  nama_siswa: string;
  kelas: string;
  tahun_pelajaran: string;
  ownerId: string;
  created_at: string;
  updated_at: string;
}

export interface CbtItemAnalysisRow {
  questionId: string;
  nomorSoal: number;
  bentukSoal: 'Pilihan Ganda' | 'Uraian';
  pertanyaan: string;
  kunciJawaban: string;
  totalPeserta: number;
  jumlahBenar: number;
  jumlahSalah: number;
  tingkatKesulitan: number; // P (0.00 - 1.00)
  kategoriKesulitan: 'Mudah' | 'Sedang' | 'Sukar' | 'Belum Ada Data';
  dayaPembeda: number; // D (-1.00 - 1.00)
  kategoriDayaPembeda: 'Sangat Baik' | 'Baik' | 'Jelek' | 'Sangat Jelek' | 'Min. 2 Peserta';
  rekomendasi: string;
  optionCounts: Record<'A' | 'B' | 'C' | 'D' | 'E' | 'kosong', number>;
}

export interface CbtExamAnalysisSummary {
  examId: string;
  namaUjian: string;
  totalPesertaSelesai: number;
  groupSize: number;
  rataRataNilai: number;
  rataRataKesulitan: number;
  rataRataDayaPembeda: number;
  jumlahBaik: number;
  jumlahPerluRevisi: number;
  items: CbtItemAnalysisRow[];
}

export type BroadcastKategori =
  | 'Pemberitahuan Ujian'
  | 'Pengumuman Penting'
  | 'Jadwal & Tata Tertib';

export type BroadcastPrioritas = 'normal' | 'penting';

export interface CbtBroadcastMessage {
  id: string;
  judul: string;
  isi: string;
  kategori: BroadcastKategori;
  prioritas: BroadcastPrioritas;
  target_exam_id: string;
  target_exam_name: string;
  target_kelas: string;
  pengirim: string;
  aktif: boolean;
  created_at: string;
}

export interface CbtBroadcastChannel {
  teacherId: string;
  ownerName: string;
  messages: CbtBroadcastMessage[];
  created_at: string;
  updated_at: string;
}

export type DiscussionCategory =
  | 'Materi Ajar'
  | 'Tips Mengajar'
  | 'Praktik Baik'
  | 'Tanya Jawab';

export interface PaiDiscussionReply {
  id: string;
  authorId: string;
  authorName: string;
  isi: string;
  created_at: string;
}

export interface PaiDiscussionPost {
  id: string;
  authorId: string;
  authorName: string;
  kategori: DiscussionCategory;
  judul: string;
  isi: string;
  tautan_materi: string;
  shared: boolean;
  likes: string[];
  replies: PaiDiscussionReply[];
  created_at: string;
  updated_at: string;
}

export interface PresensiQrSession {
  id: string;
  ownerId: string;
  ownerName: string;
  kelas: string;
  tanggal: string;
  materi: string;
  semester: string;
  tahun_pelajaran: string;
  aktif: boolean;
  created_at: string;
  updated_at: string;
}

export type PresensiQrStatus = 'Hadir' | 'Izin' | 'Sakit';

export interface PresensiQrCheckin {
  id: string;
  sessionId: string;
  teacherId: string;
  nis_nisn: string;
  nama_siswa: string;
  kelas: string;
  status: PresensiQrStatus;
  keterangan: string;
  waktu_absen: string;
  created_at: string;
  updated_at: string;
}

export type WaliKelasStoredModulId =
  | 'DATA_KELAS'
  | 'BUKU_INDUK'
  | 'DENAH_DUDUK'
  | 'STRUKTUR_ORGANISASI'
  | 'JADWAL_PIKET_KELAS'
  | 'JADWAL_PELAJARAN'
  | 'BUKU_MUTASI'
  | 'BUKU_KASUS'
  | 'CATATAN_PERKEMBANGAN'
  | 'CATATAN_WALI_KELAS'
  | 'DATA_PRESTASI'
  | 'DATA_PELANGGARAN';

export type WaliKelasModulId =
  | WaliKelasStoredModulId
  | 'DAFTAR_SISWA'
  | 'ABSENSI_BERKALA'
  | 'REKAP_PRESENSI_KELAS'
  | 'REKAP_NILAI_KELAS';

export interface WaliKelasRecord extends BaseRecord {
  kelas: string;
  tahun_pelajaran: string;
  semester: string;
  modul: WaliKelasStoredModulId;
  data: Record<string, any>;
}
