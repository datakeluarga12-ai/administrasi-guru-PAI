import {
  ActivityLogEntry,
  AuthUser,
  BaseRecord,
  DashboardSummary,
  SheetName,
  StaleDocumentWarning,
} from '../types/administrasi';
import {
  BLUEPRINT_LIMITS,
  clampString,
  sanitizeModuleFields,
  SHARED_READ_SHEETS,
} from './validationConstants';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'datakeluarga12@gmail.com';

export const DEFAULT_JADWAL = [
  { hari: 'Senin', jam: '07.30 - 09.45', kelas: 'X TKJ 1', materi: 'QS. Al-Maidah: 48 & Etos Kerja', ruang: 'R. Teori 04' },
  { hari: 'Selasa', jam: '10.00 - 12.15', kelas: 'X TKR 1', materi: 'Syariah & Prinsip Ekonomi Islam', ruang: 'Bengkel TKR' },
  { hari: 'Rabu', jam: '07.30 - 09.45', kelas: 'XI AKL 1', materi: 'Berpikir Kritis & IPTEK', ruang: 'R. AKL 02' },
  { hari: 'Kamis', jam: '08.15 - 10.30', kelas: 'X TKJ 2', materi: 'Kompetisi dalam Kebaikan', ruang: 'Lab TKJ' },
  { hari: 'Jumat', jam: '07.00 - 08.30', kelas: 'Semua Kelas', materi: 'Tadarus & Pembinaan Akhlak', ruang: 'Masjid Sekolah' },
];

export const DEFAULT_AGENDA = [
  { tanggal: '2026-07-13', kegiatan: 'Hari Pertama Masuk Tahun Pelajaran 2026/2027', kategori: 'Akademik' },
  { tanggal: '2026-08-17', kegiatan: 'Upacara HUT RI ke-81 & Doa Bersama Kebangsaan', kategori: 'Nasional' },
  { tanggal: '2026-09-21', kegiatan: 'Asesmen Sumatif Tengah Semester (ASTS) Ganjil', kategori: 'Asesmen' },
  { tanggal: '2026-10-05', kegiatan: 'Peringatan Maulid Nabi Muhammad SAW di Masjid Sekolah', kategori: 'PHBI' },
];

export const DEFAULT_SCHOOL_SETTINGS: BaseRecord = {
  id: 'school',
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
  jadwal_mengajar: DEFAULT_JADWAL,
  agenda: DEFAULT_AGENDA,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const SHEET_LABEL_MAP: Partial<Record<SheetName, string>> = {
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

export function computeDerivedFields(sheet: SheetName, record: Record<string, any>) {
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

export function getRawStarterList(
  ownerName: string,
  nip = '198705142019031004'
): Array<{ sheet: SheetName; data: Record<string, any> }> {
  return [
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
}

export function getRawSharedReferenceList(): Array<{ sheet: SheetName; data: Record<string, any> }> {
  return [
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
}

export function buildAdministrasiFields(sheet: SheetName, rawFields: Record<string, any>) {
  const computed = computeDerivedFields(sheet, rawFields);
  const fields = sanitizeModuleFields(computed);
  return {
    sharedRead: SHARED_READ_SHEETS.has(sheet),
    tahunPelajaran: clampString(fields.tahun_pelajaran || '2026/2027', BLUEPRINT_LIMITS.TAHUN_MAX),
    semester: clampString(fields.semester || 'Ganjil', BLUEPRINT_LIMITS.SEMESTER_MAX),
    kelas: clampString(fields.kelas || fields.kelas_diampu || '', BLUEPRINT_LIMITS.KELAS_MAX),
    fields,
  };
}

function parseRecordTimestampMs(record: BaseRecord): number | null {
  const raw = record.updated_at || record.created_at;
  if (!raw || typeof raw !== 'string') return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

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

export function buildDashboardSummaryFromDocs(
  currentUser: AuthUser,
  docsList: BaseRecord[],
  sharedPiketRows: BaseRecord[],
  pengaturan: BaseRecord
): DashboardSummary {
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
