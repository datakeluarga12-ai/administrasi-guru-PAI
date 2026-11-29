-- =====================================================================
-- SKEMA DATABASE SUPABASE (POSTGRESQL + REALTIME + FAST BOOT + RLS)
-- Sistem Administrasi Guru PAI & Wali Kelas - SMK Negeri Karangpucung
-- Jalankan seluruh skrip ini di Supabase -> SQL Editor -> New Query
-- =====================================================================

create extension if not exists "pgcrypto";

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. PROFIL PENGGUNA & UNDANGAN
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  email text not null,
  nama_lengkap text not null,
  nip text default '',
  role text not null default 'guru' check (role in ('admin', 'guru')),
  aktif boolean not null default true,
  seeded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists nip text default '';
alter table public.profiles add column if not exists role text not null default 'guru';
alter table public.profiles add column if not exists aktif boolean not null default true;
alter table public.profiles add column if not exists seeded boolean not null default false;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create table if not exists public.user_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  email_lower text not null unique,
  nama_lengkap text not null,
  nip text default '',
  role text not null default 'guru' check (role in ('admin', 'guru')),
  aktif boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_invites_updated_at on public.user_invites;
create trigger trg_user_invites_updated_at
before update on public.user_invites
for each row execute function public.set_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
      and aktif = true
  );
$$;

-- Trigger otomatis membuat profil saat user daftar/login via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := coalesce(new.email, '');
  v_email_lower text := lower(coalesce(new.email, ''));
  v_username text := coalesce(nullif(trim(coalesce(new.email, '')), ''), new.id::text);
  v_name text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'nama_lengkap'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Guru PAI'
  );
  v_nip text := coalesce(trim(new.raw_user_meta_data->>'nip'), '');
  v_role text := 'guru';
  v_aktif boolean := true;
  v_has_admin boolean := false;
  v_inv_name text;
  v_inv_nip text;
  v_inv_role text;
  v_inv_aktif boolean;
begin
  select exists (select 1 from public.profiles where role = 'admin') into v_has_admin;

  select i.nama_lengkap, i.nip, i.role, i.aktif
  into v_inv_name, v_inv_nip, v_inv_role, v_inv_aktif
  from public.user_invites i
  where i.email_lower = v_email_lower
  limit 1;

  if found then
    v_name := coalesce(nullif(trim(v_inv_name), ''), v_name);
    v_nip := coalesce(v_inv_nip, v_nip);
    v_role := case when v_inv_role in ('admin', 'guru') then v_inv_role else v_role end;
    v_aktif := coalesce(v_inv_aktif, v_aktif);
  end if;

  if v_email_lower = 'datakeluarga12@gmail.com' or not v_has_admin then
    v_role := 'admin';
    v_aktif := true;
  end if;

  insert into public.profiles (id, username, email, nama_lengkap, nip, role, aktif, seeded)
  values (
    new.id,
    v_username,
    v_email,
    coalesce(nullif(trim(v_name), ''), 'Guru PAI'),
    coalesce(v_nip, ''),
    coalesce(v_role, 'guru'),
    coalesce(v_aktif, true),
    false
  )
  on conflict do nothing;

  delete from public.user_invites where email_lower = v_email_lower;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Sinkronkan akun auth.users yang sudah terlanjur dibuat sebelum skrip ini dijalankan
insert into public.profiles (id, username, email, nama_lengkap, nip, role, aktif, seeded)
select
  u.id,
  coalesce(nullif(trim(coalesce(u.email, '')), ''), u.id::text),
  coalesce(u.email, ''),
  coalesce(
    nullif(trim(u.raw_user_meta_data->>'nama_lengkap'), ''),
    nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Guru PAI'
  ),
  coalesce(trim(u.raw_user_meta_data->>'nip'), ''),
  case when lower(coalesce(u.email, '')) = 'datakeluarga12@gmail.com' then 'admin' else 'guru' end,
  true,
  false
from auth.users u
on conflict do nothing;

-- 2. PENGATURAN SEKOLAH
create table if not exists public.school_settings (
  id text primary key default 'school',
  owner_id uuid references public.profiles(id) on delete set null,
  owner_name text default 'Administrator',
  nama_sekolah text not null default 'SMK Negeri Karangpucung',
  npsn text not null default '20300690',
  alamat_sekolah text default 'Jl. Raya Karangpucung, Kec. Karangpucung, Kab. Cilacap, Jawa Tengah 53255',
  kabupaten text default 'Kabupaten Cilacap',
  provinsi text default 'Jawa Tengah',
  kepala_sekolah text default 'Drs. H. Sulistyo Hadi, M.Pd.',
  nip_kepala_sekolah text default '196804121995121002',
  tahun_pelajaran_aktif text not null default '2026/2027',
  semester_aktif text not null default 'Ganjil' check (semester_aktif in ('Ganjil', 'Genap')),
  kkm_default integer not null default 75,
  jadwal_mengajar jsonb not null default '[]'::jsonb,
  agenda jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_school_settings_updated_at on public.school_settings;
create trigger trg_school_settings_updated_at
before update on public.school_settings
for each row execute function public.set_updated_at();

insert into public.school_settings (id)
values ('school')
on conflict (id) do nothing;

-- 3. ADMINISTRASI PEMBELAJARAN, SISWA, PRESENSI, NILAI (24 SHEET)
create table if not exists public.administrasi_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  owner_name text not null,
  sheet text not null check (sheet in (
    'IDENTITAS_GURU','KALENDER','JADWAL_PIKET','PROTA','PROMES','CP','TP_ATP',
    'KKTP','MODUL_AJAR','JURNAL','DATA_SISWA','PRESENSI','KISI_KISI',
    'KARTU_SOAL','BANK_SOAL','NILAI','PENILAIAN_SIKAP','ANALISIS',
    'REMEDIAL','PENGAYAAN','PROGRAM_KEAGAMAAN','PENGEMBANGAN_PROFESI',
    'SUPERVISI','DOKUMENTASI'
  )),
  shared_read boolean not null default false,
  tahun_pelajaran text not null default '2026/2027',
  semester text not null default 'Ganjil',
  kelas text not null default '',
  fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_administrasi_items_updated_at on public.administrasi_items;
create trigger trg_administrasi_items_updated_at
before update on public.administrasi_items
for each row execute function public.set_updated_at();

create index if not exists idx_admin_sheet_owner_term
  on public.administrasi_items (sheet, owner_id, tahun_pelajaran, semester);
create index if not exists idx_admin_sheet_kelas
  on public.administrasi_items (sheet, kelas, updated_at desc);
create index if not exists idx_admin_shared_read
  on public.administrasi_items (sheet, shared_read) where shared_read = true;
create index if not exists idx_admin_presensi_tanggal
  on public.administrasi_items ((fields->>'tanggal')) where sheet = 'PRESENSI';

-- 4. ADMINISTRASI WALI KELAS (12 MODUL TERSIMPAN)
create table if not exists public.wali_kelas_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  owner_name text not null,
  kelas text not null,
  tahun_pelajaran text not null default '2026/2027',
  semester text not null default 'Ganjil',
  modul text not null check (modul in (
    'DATA_KELAS','BUKU_INDUK','DENAH_DUDUK','STRUKTUR_ORGANISASI',
    'JADWAL_PIKET_KELAS','JADWAL_PELAJARAN','BUKU_MUTASI','BUKU_KASUS',
    'CATATAN_PERKEMBANGAN','CATATAN_WALI_KELAS','DATA_PRESTASI','DATA_PELANGGARAN'
  )),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_wali_kelas_items_updated_at on public.wali_kelas_items;
create trigger trg_wali_kelas_items_updated_at
before update on public.wali_kelas_items
for each row execute function public.set_updated_at();

create index if not exists idx_wali_owner_kelas_modul
  on public.wali_kelas_items (owner_id, kelas, modul, tahun_pelajaran, semester);

-- 5. UJIAN ONLINE (CBT) & LOOKUP NIS CEPAT
create table if not exists public.cbt_exams (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  owner_name text not null,
  nama_ujian text not null,
  jam_mulai text not null,
  jam_tutup text not null,
  soal_acak boolean not null default true,
  opsi_acak boolean not null default true,
  anti_curang boolean not null default true,
  max_pelanggaran integer not null default 3,
  aktif boolean not null default true,
  tampilkan_token boolean not null default true,
  jenis_cbt text not null default 'biasa' check (jenis_cbt in ('biasa', 'quisis')),
  quisis_waktu_per_soal integer default 30,
  quisis_bonus_kecepatan boolean default true,
  quisis_tampilkan_klasemen boolean default true,
  token_hash text not null,
  bank_soal_ids jsonb not null default '[]'::jsonb,
  questions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_cbt_exams_updated_at on public.cbt_exams;
create trigger trg_cbt_exams_updated_at
before update on public.cbt_exams
for each row execute function public.set_updated_at();

create index if not exists idx_cbt_exams_owner_aktif
  on public.cbt_exams (owner_id, aktif, updated_at desc);

create table if not exists public.cbt_exam_secrets (
  exam_id text primary key references public.cbt_exams(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  token text not null,
  answer_keys jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_cbt_exam_secrets_updated_at on public.cbt_exam_secrets;
create trigger trg_cbt_exam_secrets_updated_at
before update on public.cbt_exam_secrets
for each row execute function public.set_updated_at();

create table if not exists public.cbt_attempts (
  id text primary key,
  exam_id text not null references public.cbt_exams(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null,
  session_hash text not null,
  nis text default '',
  nama_siswa text not null,
  kelas text not null,
  judul_ujian text not null,
  status text not null default 'sedang_mengerjakan' check (status in ('sedang_mengerjakan', 'selesai', 'terkunci')),
  answers jsonb not null default '{}'::jsonb,
  question_order jsonb not null default '[]'::jsonb,
  option_orders jsonb not null default '{}'::jsonb,
  answered_count integer not null default 0,
  total_questions integer not null default 0,
  total_pg integer not null default 0,
  benar_count integer not null default 0,
  nilai_skor numeric(5,2) not null default 0,
  pelanggaran_count integer not null default 0,
  pelanggaran_logs jsonb not null default '[]'::jsonb,
  poin_balapan integer not null default 0,
  durasi_detik integer not null default 0,
  streak_terbaik integer not null default 0,
  mulai_at text not null default '',
  selesai_at text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_cbt_attempts_updated_at on public.cbt_attempts;
create trigger trg_cbt_attempts_updated_at
before update on public.cbt_attempts
for each row execute function public.set_updated_at();

create index if not exists idx_cbt_attempts_exam_status
  on public.cbt_attempts (exam_id, status, updated_at desc);
create index if not exists idx_cbt_attempts_teacher
  on public.cbt_attempts (teacher_id, updated_at desc);

create table if not exists public.cbt_student_lookup (
  nis text primary key,
  nama_siswa text not null,
  kelas text not null,
  tahun_pelajaran text default '2026/2027',
  owner_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_cbt_student_lookup_updated_at on public.cbt_student_lookup;
create trigger trg_cbt_student_lookup_updated_at
before update on public.cbt_student_lookup
for each row execute function public.set_updated_at();

create table if not exists public.cbt_broadcast_channels (
  teacher_id uuid primary key references public.profiles(id) on delete cascade,
  owner_name text not null,
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_cbt_broadcast_updated_at on public.cbt_broadcast_channels;
create trigger trg_cbt_broadcast_updated_at
before update on public.cbt_broadcast_channels
for each row execute function public.set_updated_at();

-- 6. FORUM DISKUSI PAI & PRESENSI QR REALTIME
create table if not exists public.pai_discussions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null,
  kategori text not null check (kategori in ('Materi Ajar', 'Tips Mengajar', 'Praktik Baik', 'Tanya Jawab')),
  judul text not null,
  isi text not null,
  tautan_materi text default '',
  shared boolean not null default true,
  likes jsonb not null default '[]'::jsonb,
  replies jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_pai_discussions_updated_at on public.pai_discussions;
create trigger trg_pai_discussions_updated_at
before update on public.pai_discussions
for each row execute function public.set_updated_at();

create index if not exists idx_pai_discussions_created
  on public.pai_discussions (created_at desc);

create table if not exists public.presensi_qr_sessions (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  owner_name text not null,
  kelas text not null,
  tanggal text not null,
  materi text default '',
  semester text default 'Ganjil',
  tahun_pelajaran text default '2026/2027',
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_presensi_qr_sessions_updated_at on public.presensi_qr_sessions;
create trigger trg_presensi_qr_sessions_updated_at
before update on public.presensi_qr_sessions
for each row execute function public.set_updated_at();

create table if not exists public.presensi_qr_checkins (
  id text primary key,
  session_id text not null references public.presensi_qr_sessions(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  nis_nisn text not null,
  nama_siswa text not null,
  kelas text not null,
  status text not null check (status in ('Hadir', 'Izin', 'Sakit')),
  keterangan text default '',
  waktu_absen text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, nis_nisn)
);

drop trigger if exists trg_presensi_qr_checkins_updated_at on public.presensi_qr_checkins;
create trigger trg_presensi_qr_checkins_updated_at
before update on public.presensi_qr_checkins
for each row execute function public.set_updated_at();

create index if not exists idx_qr_checkins_session
  on public.presensi_qr_checkins (session_id, waktu_absen desc);

-- 7. ROW LEVEL SECURITY (RLS) CEPAT
alter table public.profiles enable row level security;
alter table public.user_invites enable row level security;
alter table public.school_settings enable row level security;
alter table public.administrasi_items enable row level security;
alter table public.wali_kelas_items enable row level security;
alter table public.cbt_exams enable row level security;
alter table public.cbt_exam_secrets enable row level security;
alter table public.cbt_attempts enable row level security;
alter table public.cbt_student_lookup enable row level security;
alter table public.cbt_broadcast_channels enable row level security;
alter table public.pai_discussions enable row level security;
alter table public.presensi_qr_sessions enable row level security;
alter table public.presensi_qr_checkins enable row level security;

-- Profiles
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
create policy "profiles_select_self_or_admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "profiles_delete_admin" on public.profiles;
create policy "profiles_delete_admin" on public.profiles
  for delete to authenticated
  using (public.is_admin());

-- User Invites
drop policy if exists "invites_admin_all" on public.user_invites;
create policy "invites_admin_all" on public.user_invites
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- School Settings
drop policy if exists "settings_select_all" on public.school_settings;
create policy "settings_select_all" on public.school_settings
  for select to authenticated using (true);
drop policy if exists "settings_write_admin" on public.school_settings;
create policy "settings_write_admin" on public.school_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Administrasi Items
drop policy if exists "admin_items_select" on public.administrasi_items;
create policy "admin_items_select" on public.administrasi_items
  for select to authenticated
  using (owner_id = (select auth.uid()) or shared_read = true or public.is_admin());

drop policy if exists "admin_items_insert" on public.administrasi_items;
create policy "admin_items_insert" on public.administrasi_items
  for insert to authenticated
  with check (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists "admin_items_update" on public.administrasi_items;
create policy "admin_items_update" on public.administrasi_items
  for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists "admin_items_delete" on public.administrasi_items;
create policy "admin_items_delete" on public.administrasi_items
  for delete to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());

-- Wali Kelas Items
drop policy if exists "wali_items_owner_or_admin" on public.wali_kelas_items;
create policy "wali_items_owner_or_admin" on public.wali_kelas_items
  for all to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());

-- CBT Exams & Secrets
drop policy if exists "cbt_exams_select" on public.cbt_exams;
create policy "cbt_exams_select" on public.cbt_exams
  for select to anon, authenticated
  using (aktif = true or owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists "cbt_exams_write_owner" on public.cbt_exams;
create policy "cbt_exams_write_owner" on public.cbt_exams
  for all to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists "cbt_secrets_owner_only" on public.cbt_exam_secrets;
create policy "cbt_secrets_owner_only" on public.cbt_exam_secrets
  for all to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());

-- CBT Attempts
drop policy if exists "cbt_attempts_select_public_or_teacher" on public.cbt_attempts;
create policy "cbt_attempts_select_public_or_teacher" on public.cbt_attempts
  for select to anon, authenticated
  using (true);

drop policy if exists "cbt_attempts_insert_public" on public.cbt_attempts;
create policy "cbt_attempts_insert_public" on public.cbt_attempts
  for insert to anon, authenticated
  with check (true);

drop policy if exists "cbt_attempts_update_public" on public.cbt_attempts;
create policy "cbt_attempts_update_public" on public.cbt_attempts
  for update to anon, authenticated
  using (true);

drop policy if exists "cbt_attempts_delete_teacher" on public.cbt_attempts;
create policy "cbt_attempts_delete_teacher" on public.cbt_attempts
  for delete to authenticated
  using (teacher_id = (select auth.uid()) or public.is_admin());

-- Lookup NIS & Broadcast CBT
drop policy if exists "cbt_lookup_read_public" on public.cbt_student_lookup;
create policy "cbt_lookup_read_public" on public.cbt_student_lookup
  for select to anon, authenticated using (true);
drop policy if exists "cbt_lookup_write_teacher" on public.cbt_student_lookup;
create policy "cbt_lookup_write_teacher" on public.cbt_student_lookup
  for all to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists "cbt_broadcast_read_public" on public.cbt_broadcast_channels;
create policy "cbt_broadcast_read_public" on public.cbt_broadcast_channels
  for select to anon, authenticated using (true);
drop policy if exists "cbt_broadcast_write_teacher" on public.cbt_broadcast_channels;
create policy "cbt_broadcast_write_teacher" on public.cbt_broadcast_channels
  for all to authenticated
  using (teacher_id = (select auth.uid()) or public.is_admin())
  with check (teacher_id = (select auth.uid()) or public.is_admin());

-- Diskusi PAI
drop policy if exists "pai_discussions_read_auth" on public.pai_discussions;
create policy "pai_discussions_read_auth" on public.pai_discussions
  for select to authenticated using (true);
drop policy if exists "pai_discussions_insert_auth" on public.pai_discussions;
create policy "pai_discussions_insert_auth" on public.pai_discussions
  for insert to authenticated with check (author_id = (select auth.uid()));
drop policy if exists "pai_discussions_update_auth" on public.pai_discussions;
create policy "pai_discussions_update_auth" on public.pai_discussions
  for update to authenticated using (true);
drop policy if exists "pai_discussions_delete_owner" on public.pai_discussions;
create policy "pai_discussions_delete_owner" on public.pai_discussions
  for delete to authenticated using (author_id = (select auth.uid()) or public.is_admin());

-- Presensi QR
drop policy if exists "qr_sessions_select_active_or_owner" on public.presensi_qr_sessions;
create policy "qr_sessions_select_active_or_owner" on public.presensi_qr_sessions
  for select to anon, authenticated
  using (aktif = true or owner_id = (select auth.uid()) or public.is_admin());
drop policy if exists "qr_sessions_write_owner" on public.presensi_qr_sessions;
create policy "qr_sessions_write_owner" on public.presensi_qr_sessions
  for all to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists "qr_checkins_select_public" on public.presensi_qr_checkins;
create policy "qr_checkins_select_public" on public.presensi_qr_checkins
  for select to anon, authenticated
  using (true);
drop policy if exists "qr_checkins_insert_student" on public.presensi_qr_checkins;
create policy "qr_checkins_insert_student" on public.presensi_qr_checkins
  for insert to anon, authenticated with check (true);

-- 8. RPC BOOT AWAL 1-KALI REQUEST
create or replace function public.get_initial_workspace()
returns jsonb
language plpgsql
stable
security invoker
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile jsonb;
  v_settings jsonb;
  v_counts jsonb;
begin
  select to_jsonb(p) into v_profile
  from public.profiles p where p.id = v_uid;

  select to_jsonb(s) into v_settings
  from public.school_settings s where s.id = 'school';

  select coalesce(jsonb_object_agg(sheet, cnt), '{}'::jsonb) into v_counts
  from (
    select sheet, count(*)::int as cnt
    from public.administrasi_items
    where owner_id = v_uid or shared_read = true
    group by sheet
  ) t;

  return jsonb_build_object(
    'profile', v_profile,
    'settings', v_settings,
    'counts', v_counts
  );
end;
$$;

-- 9. HAK AKSES TABEL & FUNGSI (WAJIB UNTUK REST API & PORTAL UJIAN SISWA)
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on
  public.profiles,
  public.user_invites,
  public.school_settings,
  public.administrasi_items,
  public.wali_kelas_items,
  public.cbt_exams,
  public.cbt_exam_secrets,
  public.cbt_attempts,
  public.cbt_student_lookup,
  public.cbt_broadcast_channels,
  public.pai_discussions,
  public.presensi_qr_sessions,
  public.presensi_qr_checkins
to authenticated;

-- Hak akses terbatas untuk portal siswa (anon) yang tetap dikontrol ketat oleh RLS
grant select on
  public.cbt_exams,
  public.cbt_student_lookup,
  public.cbt_broadcast_channels,
  public.presensi_qr_sessions
to anon;

grant select, insert, update on public.cbt_attempts to anon;
grant select, insert on public.presensi_qr_checkins to anon;

grant execute on function public.get_initial_workspace() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- 10. AKTIFKAN SUPABASE REALTIME (AMAN DIJALANKAN ULANG)
do $$
declare
  t text;
  tables text[] := array[
    'school_settings',
    'administrasi_items',
    'wali_kelas_items',
    'cbt_exams',
    'cbt_attempts',
    'cbt_broadcast_channels',
    'pai_discussions',
    'presensi_qr_sessions',
    'presensi_qr_checkins'
  ];
begin
  foreach t in array tables loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
