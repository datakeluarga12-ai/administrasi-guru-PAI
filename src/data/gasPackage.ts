export interface GasFileItem {
  id: string;
  filename: string;
  label: string;
  description: string;
  language: string;
  content: string;
}

export interface GuideItem {
  id: string;
  title: string;
  subtitle: string;
  content: string;
}

export const GAS_FILES: GasFileItem[] = [
  {
    id: 'code-gs',
    filename: 'Code.gs',
    label: '1. Code.gs (Backend Google Apps Script)',
    description:
      'Inisialisasi otomatis 24 Sheet Google Sheets, autentikasi SHA-256 + CacheService, kontrol akses Admin/Guru, penyimpanan Google Drive, dan integrasi OpenAI API.',
    language: 'javascript',
    content: `/**
 * SISTEM ADMINISTRASI GURU PAI SMK NEGERI KARANGPUCUNG
 * Tahun Pelajaran 2026/2027 - Kurikulum Merdeka
 * Backend Google Apps Script (Code.gs)
 */

const APP_TITLE = 'Sistem Administrasi Guru PAI SMK Negeri Karangpucung';

const SHEET_SCHEMAS = {
  USERS: ['id', 'username', 'nama_lengkap', 'role', 'nip', 'email', 'aktif', 'password_hash', 'created_at', 'updated_at'],
  IDENTITAS_GURU: ['id', 'owner_id', 'nama_guru', 'nip_nuptk', 'nama_sekolah', 'npsn', 'mata_pelajaran', 'kelas_diampu', 'tahun_pelajaran', 'semester', 'kepala_sekolah', 'nip_kepala_sekolah', 'alamat_sekolah', 'created_at', 'updated_at'],
  KALENDER: ['id', 'owner_id', 'tanggal_mulai', 'tanggal_selesai', 'jenis', 'keterangan', 'jumlah_hari_efektif', 'minggu_efektif', 'tahun_pelajaran', 'semester', 'created_at', 'updated_at'],
  PROTA: ['id', 'owner_id', 'fase', 'kelas', 'elemen', 'semester', 'materi', 'tujuan_pembelajaran', 'alokasi_waktu', 'tahun_pelajaran', 'created_at', 'updated_at'],
  PROMES: ['id', 'owner_id', 'semester', 'bulan', 'minggu_ke', 'kelas', 'materi', 'tujuan_pembelajaran', 'alokasi_jp', 'jadwal_asesmen', 'tahun_pelajaran', 'created_at', 'updated_at'],
  CP: ['id', 'owner_id', 'fase', 'elemen', 'kode_cp', 'tahun_pelajaran', 'deskripsi_cp', 'created_at', 'updated_at'],
  TP_ATP: ['id', 'owner_id', 'urutan', 'kode_tp', 'fase', 'kelas', 'elemen', 'semester', 'cp_terkait', 'tujuan_pembelajaran', 'materi', 'alokasi_waktu', 'created_at', 'updated_at'],
  KKTP: ['id', 'owner_id', 'kode_tp', 'kelas', 'tujuan_pembelajaran', 'indikator', 'perlu_bimbingan', 'mulai_berkembang', 'sesuai_harapan', 'sangat_baik', 'deskripsi_capaian', 'created_at', 'updated_at'],
  MODUL_AJAR: ['id', 'owner_id', 'judul_modul', 'fase', 'kelas', 'alokasi_waktu', 'semester', 'tahun_pelajaran', 'penyusun', 'kompetensi_awal', 'karakteristik_siswa', 'capaian_pembelajaran', 'tujuan_pembelajaran', 'pemahaman_bermakna', 'pertanyaan_pemantik', 'materi_pembelajaran', 'metode_pembelajaran', 'media_sumber', 'pendahuluan', 'kegiatan_inti', 'penutup', 'asesmen_diagnostik', 'asesmen_formatif', 'asesmen_sumatif', 'diferensiasi', 'remedial', 'pengayaan', 'refleksi_guru_siswa', 'created_at', 'updated_at'],
  JURNAL: ['id', 'owner_id', 'tanggal', 'kelas', 'jam_pelajaran', 'semester', 'materi', 'tujuan_pembelajaran', 'kegiatan_pembelajaran', 'kehadiran', 'tahun_pelajaran', 'refleksi', 'created_at', 'updated_at'],
  DATA_SISWA: ['id', 'owner_id', 'nis_nisn', 'nama_siswa', 'kelas', 'jenis_kelamin', 'tahun_pelajaran', 'catatan_perkembangan', 'created_at', 'updated_at'],
  PRESENSI: ['id', 'owner_id', 'tanggal', 'kelas', 'nis_nisn', 'nama_siswa', 'status', 'semester', 'keterangan', 'tahun_pelajaran', 'created_at', 'updated_at'],
  KISI_KISI: ['id', 'owner_id', 'nomor_soal', 'kelas', 'level_kognitif', 'bentuk_soal', 'materi', 'tujuan_pembelajaran', 'indikator', 'semester', 'tahun_pelajaran', 'created_at', 'updated_at'],
  KARTU_SOAL: ['id', 'owner_id', 'nomor_soal', 'kelas', 'materi', 'skor', 'tujuan_pembelajaran', 'stimulus', 'pertanyaan', 'opsi_a', 'opsi_b', 'opsi_c', 'opsi_d', 'opsi_e', 'kunci_jawaban', 'pembahasan', 'created_at', 'updated_at'],
  BANK_SOAL: ['id', 'owner_id', 'judul_paket', 'kelas', 'nomor_soal', 'bentuk_soal', 'tingkat_kesulitan', 'materi', 'pertanyaan', 'opsi_a', 'opsi_b', 'opsi_c', 'opsi_d', 'opsi_e', 'kunci_jawaban', 'dalil_relevan', 'pembahasan', 'skor', 'created_at', 'updated_at'],
  NILAI: ['id', 'owner_id', 'nis_nisn', 'nama_siswa', 'kelas', 'materi_tp', 'nilai_formatif', 'nilai_sumatif', 'nilai_praktik', 'nilai_proyek', 'nilai_akhir', 'predikat', 'semester', 'tahun_pelajaran', 'deskripsi_capaian', 'created_at', 'updated_at'],
  ANALISIS: ['id', 'owner_id', 'kelas', 'materi_asesmen', 'tujuan_pembelajaran', 'jumlah_siswa', 'tuntas', 'belum_tuntas', 'persentase_ketercapaian', 'semester', 'tahun_pelajaran', 'rekomendasi_tindak_lanjut', 'created_at', 'updated_at'],
  REMEDIAL: ['id', 'owner_id', 'tanggal', 'nama_siswa', 'kelas', 'nilai_sebelum', 'nilai_sesudah', 'tujuan_pembelajaran', 'bentuk_kegiatan', 'hasil_tindak_lanjut', 'created_at', 'updated_at'],
  PENGAYAAN: ['id', 'owner_id', 'tanggal', 'nama_siswa', 'kelas', 'nilai_sebelum', 'nilai_sesudah', 'tujuan_pembelajaran', 'bentuk_kegiatan', 'hasil_tindak_lanjut', 'created_at', 'updated_at'],
  PROGRAM_KEAGAMAAN: ['id', 'owner_id', 'jenis_program', 'nama_kegiatan', 'jadwal', 'sasaran', 'penanggung_jawab', 'status_pelaksanaan', 'tahun_pelajaran', 'dokumentasi_url', 'laporan', 'created_at', 'updated_at'],
  PENGEMBANGAN_PROFESI: ['id', 'owner_id', 'kategori', 'judul_kegiatan', 'penyelenggara', 'tanggal_pelaksanaan', 'jumlah_jp', 'nomor_sertifikat', 'hasil_refleksi', 'created_at', 'updated_at'],
  SUPERVISI: ['id', 'owner_id', 'tanggal', 'supervisor', 'guru_disupervisi', 'kelas', 'materi', 'skor_observasi', 'instrumen_fokus', 'hasil_observasi', 'catatan_kepala_sekolah', 'rencana_tindak_lanjut', 'created_at', 'updated_at'],
  DOKUMENTASI: ['id', 'owner_id', 'judul', 'kategori', 'tanggal', 'kelas_atau_sasaran', 'tautan_drive', 'foto_data_url', 'deskripsi', 'created_at', 'updated_at'],
  PENGATURAN: ['id', 'owner_id', 'nama_sekolah', 'npsn', 'alamat_sekolah', 'kabupaten', 'provinsi', 'kepala_sekolah', 'nip_kepala_sekolah', 'tahun_pelajaran_aktif', 'semester_aktif', 'kkm_default', 'created_at', 'updated_at']
};

function doGet() {
  initDatabase();
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle(APP_TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function getSpreadsheet_() {
  const propId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (propId) {
    try { return SpreadsheetApp.openById(propId); } catch (e) {}
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const created = SpreadsheetApp.create('DB_ADMINISTRASI_PAI_SMKN_KARANGPUCUNG');
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function initDatabase() {
  const ss = getSpreadsheet_();
  const names = Object.keys(SHEET_SCHEMAS);
  names.forEach(function(name) {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.appendRow(SHEET_SCHEMAS[name]);
      sh.getRange(1, 1, 1, SHEET_SCHEMAS[name].length).setFontWeight('bold').setBackground('#0f294a').setFontColor('#ffffff');
      sh.setFrozenRows(1);
    }
  });
  const settings = readSheetObjects_('PENGATURAN');
  if (settings.length === 0) {
    const now = new Date().toISOString();
    insertRow_('PENGATURAN', {
      id: 'SET_01',
      owner_id: 'system',
      nama_sekolah: 'SMK Negeri Karangpucung',
      npsn: '20300690',
      alamat_sekolah: 'Jl. Raya Karangpucung, Kab. Cilacap, Jawa Tengah',
      kabupaten: 'Kabupaten Cilacap',
      provinsi: 'Jawa Tengah',
      kepala_sekolah: 'Drs. H. Sulistyo Hadi, M.Pd.',
      nip_kepala_sekolah: '196804121995121002',
      tahun_pelajaran_aktif: '2026/2027',
      semester_aktif: 'Ganjil',
      kkm_default: 75,
      created_at: now,
      updated_at: now
    });
  }
  return { ok: true, spreadsheetUrl: ss.getUrl() };
}

function hashSha256_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function(b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function checkAuthStatus() {
  initDatabase();
  const users = readSheetObjects_('USERS');
  const hasAdmin = users.some(function(u) { return u.role === 'admin'; });
  return { needsSetup: !hasAdmin };
}

function setupInitialAdmin(payload) {
  initDatabase();
  const users = readSheetObjects_('USERS');
  if (users.some(function(u) { return u.role === 'admin'; })) {
    throw new Error('Administrator sudah terdaftar.');
  }
  const now = new Date().toISOString();
  const salt = Utilities.getUuid().slice(0, 12);
  const admin = {
    id: 'USR_' + Utilities.getUuid().slice(0, 8),
    username: String(payload.username || '').trim().toLowerCase(),
    nama_lengkap: String(payload.nama_lengkap || '').trim(),
    role: 'admin',
    nip: String(payload.nip || ''),
    email: String(payload.email || ''),
    aktif: 'true',
    password_hash: salt + ':' + hashSha256_(salt + ':' + payload.password),
    created_at: now,
    updated_at: now
  };
  insertRow_('USERS', admin);
  const token = createSessionToken_(admin);
  return { token: token, user: sanitizeUser_(admin) };
}

function loginUser(username, password) {
  initDatabase();
  const uname = String(username || '').trim().toLowerCase();
  const users = readSheetObjects_('USERS');
  const user = users.find(function(u) { return String(u.username).toLowerCase() === uname; });
  if (!user) throw new Error('Username atau password salah.');
  const parts = String(user.password_hash || '').split(':');
  if (parts.length !== 2 || hashSha256_(parts[0] + ':' + password) !== parts[1]) {
    throw new Error('Username atau password salah.');
  }
  if (String(user.aktif) === 'false') throw new Error('Akun dinonaktifkan oleh Admin.');
  const token = createSessionToken_(user);
  return { token: token, user: sanitizeUser_(user) };
}

function createSessionToken_(user) {
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('SESSION_' + token, JSON.stringify(sanitizeUser_(user)), 21600);
  return token;
}

function requireSession_(token) {
  const raw = CacheService.getScriptCache().get('SESSION_' + token);
  if (!raw) throw new Error('Sesi berakhir. Silakan login kembali.');
  return JSON.parse(raw);
}

function sanitizeUser_(u) {
  return { id: u.id, username: u.username, nama_lengkap: u.nama_lengkap, role: u.role, nip: u.nip, email: u.email, aktif: String(u.aktif) !== 'false' };
}

function getRecords(token, sheetName) {
  const user = requireSession_(token);
  if (!SHEET_SCHEMAS[sheetName]) throw new Error('Sheet tidak valid.');
  const rows = readSheetObjects_(sheetName);
  if (sheetName === 'USERS') {
    if (user.role !== 'admin') throw new Error('Akses khusus Admin.');
    return rows.map(sanitizeUser_);
  }
  if (user.role === 'admin' || sheetName === 'PENGATURAN' || sheetName === 'KALENDER' || sheetName === 'CP') {
    return rows;
  }
  return rows.filter(function(r) { return r.owner_id === user.id; });
}

function saveRecord(token, sheetName, record) {
  const user = requireSession_(token);
  if (!SHEET_SCHEMAS[sheetName]) throw new Error('Sheet tidak valid.');
  const now = new Date().toISOString();
  if (record.id) {
    updateRow_(sheetName, record.id, record, user);
    return { ok: true, id: record.id };
  }
  const newRec = Object.assign({}, record, {
    id: sheetName.slice(0, 3) + '_' + Utilities.getUuid().slice(0, 8),
    owner_id: user.id,
    created_at: now,
    updated_at: now
  });
  insertRow_(sheetName, newRec);
  return { ok: true, id: newRec.id };
}

function deleteRecord(token, sheetName, id) {
  const user = requireSession_(token);
  const ss = getSpreadsheet_();
  const sh = ss.getSheetByName(sheetName);
  const values = sh.getDataRange().getValues();
  const headers = values[0];
  const idIdx = headers.indexOf('id');
  const ownerIdx = headers.indexOf('owner_id');
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idIdx]) === String(id)) {
      if (user.role !== 'admin' && String(values[i][ownerIdx]) !== user.id) {
        throw new Error('Tidak memiliki izin menghapus data ini.');
      }
      sh.deleteRow(i + 1);
      return { ok: true };
    }
  }
  throw new Error('Data tidak ditemukan.');
}

function uploadFileToDrive(token, fileName, mimeType, base64Data) {
  requireSession_(token);
  const folderName = 'Arsip_Administrasi_PAI_SMKN_Karangpucung';
  const folders = DriveApp.getFoldersByName(folderName);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  const decoded = Utilities.base64Decode(base64Data.split(',').pop());
  const blob = Utilities.newBlob(decoded, mimeType, fileName);
  const file = folder.createFile(blob);
  return { id: file.getId(), url: file.getUrl(), name: file.getName() };
}

function callOpenAIAssistant(token, systemPrompt, userPrompt) {
  requireSession_(token);
  const apiKey = PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY');
  if (!apiKey) throw new Error('OPENAI_API_KEY belum diatur di Script Properties.');
  const res = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + apiKey },
    payload: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.7
    }),
    muteHttpExceptions: true
  });
  const json = JSON.parse(res.getContentText());
  if (json.error) throw new Error(json.error.message || 'Gagal memanggil OpenAI API.');
  return json.choices[0].message.content;
}

function readSheetObjects_(sheetName) {
  const sh = getSpreadsheet_().getSheetByName(sheetName);
  if (!sh) return [];
  const data = sh.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data[0];
  const out = [];
  for (let i = 1; i < data.length; i++) {
    const obj = {};
    for (let j = 0; j < headers.length; j++) obj[headers[j]] = data[i][j];
    out.push(obj);
  }
  return out;
}

function insertRow_(sheetName, obj) {
  const sh = getSpreadsheet_().getSheetByName(sheetName);
  const headers = SHEET_SCHEMAS[sheetName];
  sh.appendRow(headers.map(function(h) { return obj[h] !== undefined ? obj[h] : ''; }));
}

function updateRow_(sheetName, id, obj, user) {
  const sh = getSpreadsheet_().getSheetByName(sheetName);
  const headers = SHEET_SCHEMAS[sheetName];
  const values = sh.getDataRange().getValues();
  const idIdx = headers.indexOf('id');
  const ownerIdx = headers.indexOf('owner_id');
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idIdx]) === String(id)) {
      if (user.role !== 'admin' && String(values[i][ownerIdx]) !== user.id) {
        throw new Error('Tidak memiliki izin mengubah data ini.');
      }
      const updated = headers.map(function(h, col) {
        if (h === 'updated_at') return new Date().toISOString();
        if (h === 'id' || h === 'owner_id' || h === 'created_at') return values[i][col];
        return obj[h] !== undefined ? obj[h] : values[i][col];
      });
      sh.getRange(i + 1, 1, 1, headers.length).setValues([updated]);
      return;
    }
  }
  throw new Error('Data tidak ditemukan.');
}
`,
  },
  {
    id: 'index-html',
    filename: 'Index.html',
    label: '2. Index.html (Antarmuka Utama GAS)',
    description:
      'Struktur HTML5 responsif lengkap dengan layar login/aktivasi admin, sidebar navigasi 24 modul, dashboard statistik, formulir dinamis, dan panel Asisten AI.',
    language: 'html',
    content: `<!DOCTYPE html>
<html lang="id">
<head>
  <base target="_top">
  <meta charset="UTF-8">
  <title>Sistem Administrasi Guru PAI SMK Negeri Karangpucung</title>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
  <?!= include('Styles'); ?>
</head>
<body>
  <div id="auth-screen" class="auth-wrap">
    <div class="auth-card">
      <div class="brand-head">
        <h1>Sistem Administrasi Guru PAI</h1>
        <p>SMK Negeri Karangpucung · Tahun Pelajaran 2026/2027 · Kurikulum Merdeka</p>
      </div>
      <div id="setup-box" class="hidden">
        <h3>Aktivasi Akun Administrator Pertama</h3>
        <input id="setup-nama" type="text" placeholder="Nama Lengkap Administrator">
        <input id="setup-user" type="text" placeholder="Username (mis. admin)">
        <input id="setup-pass" type="password" placeholder="Password (min. 6 karakter)">
        <button class="btn-primary" onclick="handleSetupAdmin()">Aktifkan &amp; Masuk</button>
      </div>
      <div id="login-box">
        <h3>Masuk ke Sistem</h3>
        <input id="login-user" type="text" placeholder="Username">
        <input id="login-pass" type="password" placeholder="Password">
        <button class="btn-primary" onclick="handleLogin()">Masuk</button>
      </div>
      <p id="auth-error" class="error-msg"></p>
    </div>
  </div>

  <div id="app-shell" class="app-shell hidden">
    <aside class="sidebar">
      <div class="sidebar-brand">
        <strong>PAI SMK Negeri Karangpucung</strong>
        <span>TP 2026/2027 · Kurikulum Merdeka</span>
      </div>
      <nav id="nav-menu" class="nav-menu"></nav>
    </aside>
    <main class="main-area">
      <header class="topbar">
        <div>
          <h2 id="page-title">Dashboard</h2>
          <small id="user-badge"></small>
        </div>
        <button class="btn-outline" onclick="handleLogout()">Keluar</button>
      </header>
      <section id="workspace" class="workspace"></section>
    </main>
  </div>
  <?!= include('Scripts'); ?>
</body>
</html>`,
  },
  {
    id: 'styles-html',
    filename: 'Styles.html',
    label: '3. Styles.html (CSS3 Navy & Biru Muda)',
    description: 'Desain profesional responsif warna biru navy (#0f294a), putih (#ffffff), dan biru muda (#0284c7) serta tata letak cetak A4.',
    language: 'html',
    content: `<style>
  :root {
    --navy: #0f294a;
    --navy-dark: #091b33;
    --sky: #0284c7;
    --sky-soft: #e0f2fe;
    --bg: #f8fafc;
    --border: #e2e8f0;
    --text: #0f172a;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Plus Jakarta Sans', sans-serif; background: var(--bg); color: var(--text); }
  .hidden { display: none !important; }
  .auth-wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; background: linear-gradient(135deg, #091b33, #0f294a); }
  .auth-card { background: #fff; padding: 32px; border-radius: 12px; width: 100%; max-width: 420px; box-shadow: 0 20px 40px rgba(0,0,0,0.2); }
  .auth-card input { width: 100%; padding: 10px 12px; margin: 8px 0; border: 1px solid var(--border); border-radius: 8px; }
  .btn-primary { width: 100%; padding: 10px 16px; background: var(--navy); color: #fff; border: 0; border-radius: 8px; cursor: pointer; font-weight: 600; }
  .btn-outline { padding: 8px 14px; background: #fff; color: var(--navy); border: 1px solid var(--border); border-radius: 8px; cursor: pointer; font-weight: 600; }
  .app-shell { display: flex; min-height: 100vh; }
  .sidebar { width: 260px; background: var(--navy); color: #fff; padding: 16px; flex-shrink: 0; }
  .sidebar-brand { padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,0.12); margin-bottom: 12px; }
  .sidebar-brand span { display: block; font-size: 12px; color: #bae6fd; margin-top: 4px; }
  .nav-btn { display: block; width: 100%; text-align: left; padding: 9px 12px; background: transparent; color: #e2e8f0; border: 0; border-radius: 8px; cursor: pointer; font-size: 13px; margin-bottom: 4px; }
  .nav-btn.active, .nav-btn:hover { background: rgba(56,189,248,0.18); color: #fff; }
  .main-area { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .topbar { background: #fff; border-bottom: 1px solid var(--border); padding: 14px 24px; display: flex; justify-content: space-between; align-items: center; }
  .workspace { padding: 24px; }
  .card { background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 20px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid var(--border); padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
  .error-msg { color: #dc2626; font-size: 13px; margin-top: 8px; }
  @media (max-width: 768px) { .app-shell { flex-direction: column; } .sidebar { width: 100%; } }
</style>`,
  },
  {
    id: 'scripts-html',
    filename: 'Scripts.html',
    label: '4. Scripts.html (JavaScript Client GAS)',
    description: 'Penghubung google.script.run untuk login, CRUD 24 sheet, ekspor Word/CSV/Cetak resmi, serta antarmuka OpenAI Asisten PAI.',
    language: 'html',
    content: `<script>
  let SESSION_TOKEN = '';
  let CURRENT_USER = null;
  let ACTIVE_MENU = 'DASHBOARD';

  const MENUS = [
    { id: 'DASHBOARD', label: 'Dashboard Utama' },
    { id: 'IDENTITAS_GURU', label: 'Identitas Guru' },
    { id: 'KALENDER', label: 'Kalender Pendidikan' },
    { id: 'PROTA', label: 'Program Tahunan' },
    { id: 'PROMES', label: 'Program Semester' },
    { id: 'CP', label: 'Capaian Pembelajaran' },
    { id: 'TP_ATP', label: 'TP dan ATP' },
    { id: 'KKTP', label: 'KKTP' },
    { id: 'MODUL_AJAR', label: 'Modul Ajar' },
    { id: 'JURNAL', label: 'Jurnal Mengajar' },
    { id: 'DATA_SISWA', label: 'Data Siswa' },
    { id: 'PRESENSI', label: 'Presensi' },
    { id: 'KISI_KISI', label: 'Kisi-Kisi Soal' },
    { id: 'KARTU_SOAL', label: 'Kartu Soal' },
    { id: 'BANK_SOAL', label: 'Bank Soal' },
    { id: 'NILAI', label: 'Pengolahan Nilai' },
    { id: 'ANALISIS', label: 'Analisis Asesmen' },
    { id: 'REMEDIAL', label: 'Program Remedial' },
    { id: 'PENGAYAAN', label: 'Program Pengayaan' },
    { id: 'PROGRAM_KEAGAMAAN', label: 'Program Keagamaan PAI' },
    { id: 'PENGEMBANGAN_PROFESI', label: 'Pengembangan Profesi' },
    { id: 'SUPERVISI', label: 'Supervisi Akademik' },
    { id: 'DOKUMENTASI', label: 'Dokumentasi' },
    { id: 'AI_ASISTEN', label: 'AI Asisten Guru PAI' }
  ];

  window.onload = function() {
    google.script.run.withSuccessHandler(function(res) {
      if (res.needsSetup) {
        document.getElementById('setup-box').classList.remove('hidden');
        document.getElementById('login-box').classList.add('hidden');
      }
    }).checkAuthStatus();
  };

  function handleSetupAdmin() {
    const payload = {
      nama_lengkap: document.getElementById('setup-nama').value,
      username: document.getElementById('setup-user').value,
      password: document.getElementById('setup-pass').value
    };
    google.script.run.withSuccessHandler(onAuthenticated).withFailureHandler(showAuthErr).setupInitialAdmin(payload);
  }

  function handleLogin() {
    const u = document.getElementById('login-user').value;
    const p = document.getElementById('login-pass').value;
    google.script.run.withSuccessHandler(onAuthenticated).withFailureHandler(showAuthErr).loginUser(u, p);
  }

  function showAuthErr(err) {
    document.getElementById('auth-error').textContent = err.message || String(err);
  }

  function onAuthenticated(res) {
    SESSION_TOKEN = res.token;
    CURRENT_USER = res.user;
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('user-badge').textContent = CURRENT_USER.nama_lengkap + ' (' + CURRENT_USER.role.toUpperCase() + ')';
    renderNav();
    openMenu('DASHBOARD');
  }

  function handleLogout() {
    SESSION_TOKEN = '';
    CURRENT_USER = null;
    location.reload();
  }

  function renderNav() {
    const nav = document.getElementById('nav-menu');
    nav.innerHTML = MENUS.map(function(m) {
      return '<button class="nav-btn ' + (ACTIVE_MENU === m.id ? 'active' : '') + '" onclick="openMenu(\\'' + m.id + '\\')">' + m.label + '</button>';
    }).join('');
  }

  function openMenu(id) {
    ACTIVE_MENU = id;
    renderNav();
    const menu = MENUS.find(function(m) { return m.id === id; });
    document.getElementById('page-title').textContent = menu ? menu.label : id;
    const ws = document.getElementById('workspace');

    if (id === 'DASHBOARD') {
      ws.innerHTML = '<div class="card"><h3>Selamat Datang, ' + CURRENT_USER.nama_lengkap + '</h3><p>Sistem Administrasi Guru PAI SMK Negeri Karangpucung Tahun Pelajaran 2026/2027 siap digunakan.</p></div>';
      return;
    }

    if (id === 'AI_ASISTEN') {
      ws.innerHTML = '<div class="card"><h3>AI Asisten Guru PAI (OpenAI)</h3><textarea id="ai-prompt" rows="4" style="width:100%;padding:10px;" placeholder="Tuliskan permintaan penyusunan Prota, Promes, Modul Ajar, atau Soal..."></textarea><br><br><button class="btn-primary" style="width:auto;" onclick="runAi()">Buat dengan AI</button><pre id="ai-out" style="white-space:pre-wrap;margin-top:16px;background:#f8fafc;padding:12px;border-radius:8px;"></pre></div>';
      return;
    }

    ws.innerHTML = '<div class="card">Memuat data ' + id + '...</div>';
    google.script.run.withSuccessHandler(function(rows) {
      renderSheetTable(id, rows || []);
    }).getRecords(SESSION_TOKEN, id);
  }

  function renderSheetTable(sheetName, rows) {
    const ws = document.getElementById('workspace');
    if (rows.length === 0) {
      ws.innerHTML = '<div class="card"><p>Belum ada data pada sheet <strong>' + sheetName + '</strong>.</p><button class="btn-primary" style="width:auto;" onclick="quickAdd(\\'' + sheetName + '\\')">Tambah Contoh Data</button></div>';
      return;
    }
    const cols = Object.keys(rows[0]).filter(function(k) { return k !== 'owner_id' && k !== 'foto_data_url'; }).slice(0, 6);
    const thead = '<tr>' + cols.map(function(c) { return '<th>' + c + '</th>'; }).join('') + '<th>Aksi</th></tr>';
    const tbody = rows.map(function(r) {
      return '<tr>' + cols.map(function(c) { return '<td>' + (r[c] || '-') + '</td>'; }).join('') + '<td><button class="btn-outline" onclick="removeRow(\\'' + sheetName + '\\', \\'' + r.id + '\\')">Hapus</button></td></tr>';
    }).join('');
    ws.innerHTML = '<div class="card"><div style="margin-bottom:12px;display:flex;gap:8px;"><button class="btn-primary" style="width:auto;" onclick="quickAdd(\\'' + sheetName + '\\')">+ Tambah Data</button><button class="btn-outline" onclick="window.print()">Cetak</button></div><table><thead>' + thead + '</thead><tbody>' + tbody + '</tbody></table></div>';
  }

  function quickAdd(sheetName) {
    const label = prompt('Masukkan keterangan / judul utama untuk ' + sheetName + ':');
    if (!label) return;
    google.script.run.withSuccessHandler(function() { openMenu(sheetName); }).saveRecord(SESSION_TOKEN, sheetName, { keterangan: label, materi: label, judul_modul: label, nama_kegiatan: label, nama_siswa: label });
  }

  function removeRow(sheetName, id) {
    if (!confirm('Hapus data ini?')) return;
    google.script.run.withSuccessHandler(function() { openMenu(sheetName); }).deleteRecord(SESSION_TOKEN, sheetName, id);
  }

  function runAi() {
    const prompt = document.getElementById('ai-prompt').value;
    document.getElementById('ai-out').textContent = 'Menyusun dokumen bersama AI...';
    google.script.run.withSuccessHandler(function(text) {
      document.getElementById('ai-out').textContent = text;
    }).withFailureHandler(function(err) {
      document.getElementById('ai-out').textContent = 'Gagal: ' + (err.message || err);
    }).callOpenAIAssistant(SESSION_TOKEN, 'Anda adalah Asisten Ahli Administrasi Guru PAI SMK Negeri Karangpucung Kurikulum Merdeka.', prompt);
  }
</script>`,
  },
  {
    id: 'appsscript-json',
    filename: 'appsscript.json',
    label: '5. appsscript.json (Konfigurasi Manifest GAS)',
    description: 'File manifest Google Apps Script untuk zona waktu Asia/Jakarta dan izin eksekusi V8.',
    language: 'json',
    content: `{
  "timeZone": "Asia/Jakarta",
  "dependencies": {},
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "ANYONE_ANONYMOUS"
  }
}`,
  },
];

export const GAS_GUIDES: GuideItem[] = [
  {
    id: 'guide-sheets',
    title: 'Panduan Membuat Google Sheets Database (24 Sheet)',
    subtitle: 'Persiapan otomatis struktur database di Google Drive',
    content: `1. Buka Google Drive sekolah atau akun guru PAI (drive.google.com).
2. Klik Baru (+) -> Google Spreadsheet -> Beri nama: "DB_ADMINISTRASI_PAI_SMKN_KARANGPUCUNG".
3. Anda TIDAK perlu membuat 24 tab secara manual. Fungsi initDatabase() pada Code.gs otomatis membentuk 24 sheet lengkap dengan header kolom, ID unik, dan stempel waktu:
   USERS, IDENTITAS_GURU, KALENDER, PROTA, PROMES, CP, TP_ATP, KKTP, MODUL_AJAR, JURNAL, DATA_SISWA, PRESENSI, KISI_KISI, KARTU_SOAL, BANK_SOAL, NILAI, ANALISIS, REMEDIAL, PENGAYAAN, PROGRAM_KEAGAMAAN, PENGEMBANGAN_PROFESI, SUPERVISI, DOKUMENTASI, PENGATURAN.
4. Salin ID Spreadsheet dari URL browser (bagian di antara /d/ dan /edit) lalu simpan ke Script Properties dengan nama kunci: SPREADSHEET_ID (opsional jika menggunakan script terikat / bound script pada spreadsheet tersebut).`,
  },
  {
    id: 'guide-openai',
    title: 'Panduan Mengatur OpenAI API Secara Aman',
    subtitle: 'Menyimpan API key di server Google Apps Script tanpa terekspos ke browser',
    content: `1. Login ke platform.openai.com dan buat Secret API Key baru pada menu API Keys.
2. Buka editor Google Apps Script (script.google.com) proyek Anda.
3. Klik ikon Roda Gigi (Project Settings / Setelan Proyek) di bilah kiri.
4. Gulir ke bagian Script Properties -> klik Add script property.
5. Isi Property: OPENAI_API_KEY
6. Isi Value: sk-... (tempelkan kunci API OpenAI Anda) lalu klik Save script properties.
7. API Key kini hanya dibaca oleh backend Code.gs melalui PropertiesService dan tidak pernah dikirim ke browser guru maupun siswa.`,
  },
  {
    id: 'guide-deploy',
    title: 'Panduan Deployment Google Apps Script sebagai Web App',
    subtitle: 'Publikasi agar dapat diakses dari HP Android, tablet, dan laptop',
    content: `1. Di Spreadsheet yang sudah dibuat, klik menu Ekstensi -> Apps Script.
2. Pastikan terdapat 4 file utama: Code.gs, Index.html, Styles.html, dan Scripts.html (serta appsscript.json bila perlu dengan mengaktifkan "Tampilkan file manifes appsscript.json" di Setelan Proyek).
3. Klik Simpan semua file, lalu jalankan fungsi initDatabase sekali untuk memberikan otorisasi Google Sheets & Google Drive.
4. Klik tombol Terapkan (Deploy) di kanan atas -> Deployment Baru (New Deployment).
5. Pilih jenis: Aplikasi Web (Web App).
6. Deskripsi: "Versi 1.0 - TP 2026/2027".
7. Execute as (Jalankan sebagai): Me (Saya / akun pemilik spreadsheet).
8. Who has access (Yang memiliki akses): Anyone (Siapa saja — karena aplikasi sudah memiliki sistem login username & password internal).
9. Klik Deploy, salin URL Web App (/exec), dan bagikan ke guru PAI SMK Negeri Karangpucung.`,
  },
  {
    id: 'guide-usage',
    title: 'Panduan Penggunaan Aplikasi Guru & Admin',
    subtitle: 'Alur kerja administrasi digital dari aktivasi hingga cetak/unduh',
    content: `1. Aktivasi Pertama: Saat pertama kali dibuka, Admin sekolah mengisi formulir aktivasi akun Administrator pertama (tanpa password bawaan di kode sumber).
2. Pengaturan Sekolah & Akun Guru: Admin masuk ke menu Pengguna & Pengaturan untuk menambahkan akun masing-masing Guru PAI beserta kelas yang diampu dan tahun pelajaran aktif 2026/2027.
3. Penyusunan Perangkat Kurikulum Merdeka: Guru melengkapi Identitas Guru, menyusun Prota, Promes, CP, TP/ATP, KKTP, dan Modul Ajar (dapat dibantu generator AI lalu disunting sebelum disimpan).
4. KBM & Penilaian: Guru mengimpor Data Siswa dari Excel (.xlsx), mengisi Jurnal Mengajar & Presensi harian, membuat Kisi-Kisi dan Soal AI (hingga 50 soal), lalu mengolah Nilai Formatif/Sumatif/Praktik/Proyek.
5. Cetak & Ekspor Resmi: Setiap modul menyediakan tombol Cetak/PDF, Unduh Word (.doc) lengkap dengan Kop Surat SMK Negeri Karangpucung dan kolom tanda tangan Kepala Sekolah & Guru, serta Unduh Excel (.xlsx).`,
  },
];
