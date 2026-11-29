import crypto from 'crypto';
import { DatabaseState } from './db';

function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

export function seedSampleDataForUser(db: DatabaseState, ownerId: string, ownerName: string, nip = '198705142019031004') {
  const ts = new Date().toISOString();

  if (!db.sheets.IDENTITAS_GURU.some((r) => r.owner_id === ownerId)) {
    db.sheets.IDENTITAS_GURU.push({
      id: id('IDG'),
      owner_id: ownerId,
      owner_name: ownerName,
      nama_guru: ownerName,
      nip_nuptk: nip,
      nama_sekolah: 'SMK Negeri Karangpucung',
      npsn: '20300690',
      mata_pelajaran: 'Pendidikan Agama Islam dan Budi Pekerti',
      kelas_diampu: 'X TKJ 1, X TKJ 2, X TKR 1, XI AKL 1',
      tahun_pelajaran: '2026/2027',
      semester: 'Ganjil',
      kepala_sekolah: 'Drs. H. Sulistyo Hadi, M.Pd.',
      nip_kepala_sekolah: '196804121995121002',
      alamat_sekolah: 'Jl. Raya Karangpucung, Kab. Cilacap, Jawa Tengah',
      created_at: ts,
      updated_at: ts,
    });
  }

  if (db.sheets.PROTA.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.PROTA.push(
      {
        id: id('PRT'),
        owner_id: ownerId,
        owner_name: ownerName,
        fase: 'Fase E (Kelas X)',
        kelas: 'X',
        elemen: "Al-Qur'an dan Hadis",
        semester: 'Ganjil',
        materi: 'Meraih Kesuksesan dengan Kompetisi dalam Kebaikan dan Etos Kerja (QS. Al-Maidah: 48 & QS. At-Taubah: 105)',
        tujuan_pembelajaran: 'Peserta didik mampu membaca tartil, menganalisis isi kandungan, serta membiasakan perilaku kompetitif dalam kebaikan dan etos kerja di lingkungan SMK.',
        alokasi_waktu: 9,
        tahun_pelajaran: '2026/2027',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: id('PRT'),
        owner_id: ownerId,
        owner_name: ownerName,
        fase: 'Fase E (Kelas X)',
        kelas: 'X',
        elemen: 'Akidah',
        semester: 'Ganjil',
        materi: "Memahami Hakikat dan Mewujudkan Ketauhidan melalui Syu'abul Iman",
        tujuan_pembelajaran: "Peserta didik menganalisis cabang-cabang iman (syu'abul iman) serta menerapkannya dalam sikap amanah dan jujur saat praktik kejuruan.",
        alokasi_waktu: 9,
        tahun_pelajaran: '2026/2027',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: id('PRT'),
        owner_id: ownerId,
        owner_name: ownerName,
        fase: 'Fase E (Kelas X)',
        kelas: 'X',
        elemen: 'Fikih',
        semester: 'Genap',
        materi: 'Menerapkan Al-Kulliyatu Al-Khamsah & Prinsip Ekonomi Syariah',
        tujuan_pembelajaran: 'Peserta didik memahami lima prinsip dasar hukum Islam dan transaksi syariah dalam dunia usaha dan industri.',
        alokasi_waktu: 12,
        tahun_pelajaran: '2026/2027',
        created_at: ts,
        updated_at: ts,
      }
    );
  }

  if (db.sheets.PROMES.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.PROMES.push(
      {
        id: id('PRM'),
        owner_id: ownerId,
        owner_name: ownerName,
        semester: 'Ganjil',
        bulan: 'Juli',
        minggu_ke: 'Minggu 3',
        kelas: 'X (Fase E)',
        materi: 'Kompetisi dalam Kebaikan (QS. Al-Maidah: 48)',
        tujuan_pembelajaran: 'Membaca dengan tartil dan mengidentifikasi hukum tajwid pada QS. Al-Maidah: 48.',
        alokasi_jp: 3,
        jadwal_asesmen: 'Asesmen Diagnostik & Formatif Membaca',
        tahun_pelajaran: '2026/2027',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: id('PRM'),
        owner_id: ownerId,
        owner_name: ownerName,
        semester: 'Ganjil',
        bulan: 'Agustus',
        minggu_ke: 'Minggu 1',
        kelas: 'X (Fase E)',
        materi: 'Etos Kerja Islami (QS. At-Taubah: 105)',
        tujuan_pembelajaran: 'Menghubungkan nilai etos kerja Al-Qur’an dengan kedisiplinan bengkel/lab SMK.',
        alokasi_jp: 3,
        jadwal_asesmen: 'Penilaian Proyek Poster Etos Kerja',
        tahun_pelajaran: '2026/2027',
        created_at: ts,
        updated_at: ts,
      }
    );
  }

  if (db.sheets.TP_ATP.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.TP_ATP.push({
      id: id('TP'),
      owner_id: ownerId,
      owner_name: ownerName,
      urutan: 1,
      kode_tp: 'TP-10.1',
      fase: 'Fase E (Kelas X)',
      kelas: 'X',
      elemen: "Al-Qur'an dan Hadis",
      semester: 'Ganjil',
      cp_terkait: 'Peserta didik menganalisis ayat Al-Qur’an dan hadis tentang perintah untuk berkompetisi dalam kebaikan dan etos kerja.',
      tujuan_pembelajaran: 'Membaca, menghafal, dan menganalisis pesan utama QS. Al-Maidah: 48 serta QS. At-Taubah: 105 dalam konteks budaya kerja industri.',
      materi: 'Kompetisi dalam Kebaikan dan Etos Kerja',
      alokasi_waktu: 9,
      created_at: ts,
      updated_at: ts,
    });
  }

  if (db.sheets.KKTP.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.KKTP.push({
      id: id('KKT'),
      owner_id: ownerId,
      owner_name: ownerName,
      kode_tp: 'TP-10.1',
      kelas: 'X',
      tujuan_pembelajaran: 'Membaca, menghafal, dan menganalisis pesan utama QS. Al-Maidah: 48 serta QS. At-Taubah: 105.',
      indikator: 'Ketepatan tajwid, kelancaran hafalan, dan ketajaman analisis penerapan etos kerja.',
      perlu_bimbingan: 'Belum mampu membaca sesuai makhraj dan tajwid dasar (0–60).',
      mulai_berkembang: 'Membaca cukup lancar namun analisis isi kandungan masih terbatas (61–74).',
      sesuai_harapan: 'Membaca tartil, hafal ayat pokok, dan mampu memberi contoh etos kerja SMK (75–89).',
      sangat_baik: 'Membaca sangat fasih, menganalisis mendalam, dan menjadi teladan disiplin di kelas (90–100).',
      deskripsi_capaian: 'Peserta didik menunjukkan pemahaman baik terhadap nilai kompetisi dalam kebaikan dan etos kerja Islami.',
      created_at: ts,
      updated_at: ts,
    });
  }

  if (db.sheets.MODUL_AJAR.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.MODUL_AJAR.push({
      id: id('MOD'),
      owner_id: ownerId,
      owner_name: ownerName,
      judul_modul: 'Kompetisi dalam Kebaikan dan Etos Kerja (QS. Al-Maidah: 48 & At-Taubah: 105)',
      fase: 'Fase E (Kelas X)',
      kelas: 'X TKJ 1',
      alokasi_waktu: '3 x 45 Menit (3 JP)',
      semester: 'Ganjil',
      tahun_pelajaran: '2026/2027',
      penyusun: ownerName,
      kompetensi_awal: 'Peserta didik telah mengenal huruf hijaiyah dan hukum bacaan dasar ilmu tajwid.',
      karakteristik_siswa: 'Siswa kelas X kompetensi keahlian TKJ dengan gaya belajar kinestetik-visual dan berorientasi praktik teknologi.',
      capaian_pembelajaran: 'Menganalisis ayat Al-Qur’an dan hadis tentang perintah berkompetisi dalam kebaikan dan etos kerja.',
      tujuan_pembelajaran: 'Siswa mampu membaca QS. Al-Maidah: 48 dengan tartil serta merancang komitmen etos kerja Islami di laboratorium.',
      pemahaman_bermakna: 'Islam mendorong umatnya berprestasi, disiplin, dan profesional sebagai wujud ibadah.',
      pertanyaan_pemantik: 'Mengapa seorang teknisi atau pekerja profesional muslim harus menjunjung tinggi etos kerja dan kejujuran?',
      materi_pembelajaran: 'Teks dan kandungan QS. Al-Maidah: 48 dan QS. At-Taubah: 105, tajwid mad/qalqalah, serta etos kerja SMK.',
      metode_pembelajaran: 'Problem Based Learning, Tutor Sebaya, Diskusi Kelompok',
      media_sumber: "Al-Qur'an Digital, Proyektor, LKPD Vokasi, Buku PAI SMK Kemendikbud",
      pendahuluan: 'Salam, tadarus bersama 5 menit, apersepsi kasus dunia kerja IT, penyampaian tujuan pembelajaran.',
      kegiatan_inti: 'Membaca bergantian (tutor sebaya), mengidentifikasi hukum tajwid, diskusi studi kasus etos kerja di industri, presentasi.',
      penutup: 'Penguatan nilai, refleksi siswa, doa penutup majelis, dan informasi tugas pekan berikutnya.',
      asesmen_diagnostik: 'Tes lisan membaca 2 baris awal QS. Al-Maidah: 48.',
      asesmen_formatif: 'Lembar observasi diskusi dan LKPD analisis tajwid.',
      asesmen_sumatif: 'Uji praktik membaca tartil dan kuis pilihan ganda 10 soal.',
      diferensiasi: 'Siswa mahir menjadi tutor sebaya; siswa pemula didampingi kartu panduan makhraj.',
      remedial: 'Bimbingan intensif membaca tartil di luar jam atau pendampingan tutor sebaya.',
      pengayaan: 'Membuat konten infografis digital tentang etos kerja Islami untuk mading sekolah.',
      refleksi_guru_siswa: 'Mayoritas siswa antusias mengaitkan ayat etos kerja dengan persiapan PKL.',
      created_at: ts,
      updated_at: ts,
    });
  }

  if (db.sheets.DATA_SISWA.filter((r) => r.owner_id === ownerId).length === 0) {
    const sampleStudents = [
      { nis_nisn: '20261001', nama_siswa: 'Ahmad Rifai', kelas: 'X TKJ 1', jenis_kelamin: 'Laki-laki', catatan_perkembangan: 'Aktif memimpin tadarus pagi dan disiplin praktik.' },
      { nis_nisn: '20261002', nama_siswa: 'Siti Nurhaliza', kelas: 'X TKJ 1', jenis_kelamin: 'Perempuan', catatan_perkembangan: 'Bacaan Al-Qur’an tartil, menjadi tutor sebaya.' },
      { nis_nisn: '20261003', nama_siswa: 'Bagus Prasetyo', kelas: 'X TKJ 1', jenis_kelamin: 'Laki-laki', catatan_perkembangan: 'Perlu bimbingan lanjutan pada pelafalan makhraj.' },
      { nis_nisn: '20261004', nama_siswa: 'Dewi Rahmawati', kelas: 'XI AKL 1', jenis_kelamin: 'Perempuan', catatan_perkembangan: 'Menunjukkan sikap jujur dan teliti dalam tugas proyek.' },
    ];
    for (const s of sampleStudents) {
      db.sheets.DATA_SISWA.push({
        id: id('SIS'),
        owner_id: ownerId,
        owner_name: ownerName,
        ...s,
        tahun_pelajaran: '2026/2027',
        created_at: ts,
        updated_at: ts,
      });
    }
  }

  if (db.sheets.JURNAL.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.JURNAL.push({
      id: id('JUR'),
      owner_id: ownerId,
      owner_name: ownerName,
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
      created_at: ts,
      updated_at: ts,
    });
  }

  if (db.sheets.NILAI.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.NILAI.push(
      {
        id: id('NIL'),
        owner_id: ownerId,
        owner_name: ownerName,
        nis_nisn: '20261001',
        nama_siswa: 'Ahmad Rifai',
        kelas: 'X TKJ 1',
        materi_tp: 'TP-10.1 Kompetisi dalam Kebaikan',
        nilai_formatif: 88,
        nilai_sumatif: 85,
        nilai_praktik: 90,
        nilai_proyek: 87,
        nilai_akhir: 88,
        predikat: 'B (Sesuai Harapan)',
        semester: 'Ganjil',
        tahun_pelajaran: '2026/2027',
        deskripsi_capaian: 'Menunjukkan penguasaan baik dalam membaca tartil dan menganalisis etos kerja Islami.',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: id('NIL'),
        owner_id: ownerId,
        owner_name: ownerName,
        nis_nisn: '20261002',
        nama_siswa: 'Siti Nurhaliza',
        kelas: 'X TKJ 1',
        materi_tp: 'TP-10.1 Kompetisi dalam Kebaikan',
        nilai_formatif: 94,
        nilai_sumatif: 92,
        nilai_praktik: 95,
        nilai_proyek: 93,
        nilai_akhir: 94,
        predikat: 'A (Sangat Baik)',
        semester: 'Ganjil',
        tahun_pelajaran: '2026/2027',
        deskripsi_capaian: 'Sangat baik dalam kefasihan membaca Al-Qur’an serta teladan perilaku amanah.',
        created_at: ts,
        updated_at: ts,
      }
    );
  }

  if (db.sheets.PROGRAM_KEAGAMAAN.filter((r) => r.owner_id === ownerId).length === 0) {
    db.sheets.PROGRAM_KEAGAMAAN.push(
      {
        id: id('PK'),
        owner_id: ownerId,
        owner_name: ownerName,
        jenis_program: "Tadarus Al-Qur'an",
        nama_kegiatan: 'Tadarus Pagi 15 Menit Sebelum Jam Pertama',
        jadwal: 'Setiap Senin–Kamis, 07.00–07.15 WIB',
        sasaran: 'Seluruh Peserta Didik Muslim Kelas X–XII',
        penanggung_jawab: ownerName,
        status_pelaksanaan: 'Berjalan Rutin',
        tahun_pelajaran: '2026/2027',
        dokumentasi_url: '',
        laporan: 'Pelaksanaan tadarus dipandu melalui sentral audio sekolah dan didampingi wali kelas.',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: id('PK'),
        owner_id: ownerId,
        owner_name: ownerName,
        jenis_program: 'Salat Berjamaah',
        nama_kegiatan: 'Salat Zuhur Berjamaah & Kultum Siswa',
        jadwal: 'Senin–Jumat Pukul 12.00 WIB',
        sasaran: 'Warga Sekolah Muslim di Masjid SMK Negeri Karangpucung',
        penanggung_jawab: ownerName,
        status_pelaksanaan: 'Berjalan Rutin',
        tahun_pelajaran: '2026/2027',
        dokumentasi_url: '',
        laporan: 'Petugas azan dan kultum dijadwalkan bergilir per kelas setiap pekan.',
        created_at: ts,
        updated_at: ts,
      }
    );
  }
}
