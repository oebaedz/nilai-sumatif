-- Skema Database Aplikasi Nilai Sumatif
-- SMP Darul Lughah Wal Karomah
-- Seluruh tabel dan view menggunakan prefix smf_ agar aman dalam proyek Supabase bersama.
-- Jalankan seluruh skrip ini di Supabase SQL Editor.

create extension if not exists pgcrypto;

-- 1. Tabel Kelas (Dinamis + Arsip)
create table if not exists public.smf_kelas (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  urutan integer not null default 0,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Tabel Mata Pelajaran (Dinamis + KKM + Mode Hanya SAS + Arsip)
create table if not exists public.smf_mapel (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  nama_rapor text not null default '',
  tanggal_ujian text not null default '',
  deadline_rt_rph text not null default '',
  urutan integer not null default 0,
  kkm integer not null default 75 check (kkm >= 0 and kkm <= 100),
  hanya_sas boolean not null default false,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.smf_mapel add column if not exists nama_rapor text not null default '';
alter table public.smf_mapel add column if not exists tanggal_ujian text not null default '';
alter table public.smf_mapel add column if not exists deadline_rt_rph text not null default '';

-- 3. Tabel Profiles (Admin, Guru & Panitia)
create table if not exists public.smf_profiles (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  nip text not null default '',
  role text not null check (role in ('admin', 'guru', 'panitia')),
  kelas_wali text references public.smf_kelas(nama) on update cascade on delete set null,
  nomor_wa text not null default '',
  pin_hash text not null,
  gagal_login integer not null default 0,
  terkunci boolean not null default false,
  aktif boolean not null default true,
  akses_override jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.smf_profiles add column if not exists nip text not null default '';
alter table public.smf_profiles add column if not exists akses_override jsonb not null default '{}'::jsonb;

-- 4. Tabel Siswa (Dinamis + Arsip + Identitas Rapor Hal. 1)
create table if not exists public.smf_siswa (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  kelas text not null references public.smf_kelas(nama) on update cascade on delete restrict,
  aktif boolean not null default true,
  nis text not null default '',
  nisn text not null default '',
  jenis_kelamin text not null default '',
  tempat_lahir text not null default '',
  tanggal_lahir text not null default '',
  agama text not null default 'Islam',
  status_keluarga text not null default '',
  anak_ke text not null default '',
  alamat text not null default '',
  sekolah_asal text not null default '',
  diterima_kelas text not null default '',
  diterima_tanggal text not null default '',
  nama_ayah text not null default '',
  nama_ibu text not null default '',
  pekerjaan_ayah text not null default '',
  pekerjaan_ibu text not null default '',
  created_at timestamptz not null default now(),
  unique (kelas, nama)
);

-- Tambah kolom identitas pada instalasi database yang sudah ada (aman dijalankan ulang)
alter table public.smf_siswa add column if not exists nis text not null default '';
alter table public.smf_siswa add column if not exists nisn text not null default '';
alter table public.smf_siswa add column if not exists jenis_kelamin text not null default '';
alter table public.smf_siswa add column if not exists tempat_lahir text not null default '';
alter table public.smf_siswa add column if not exists tanggal_lahir text not null default '';
alter table public.smf_siswa add column if not exists agama text not null default 'Islam';
alter table public.smf_siswa add column if not exists status_keluarga text not null default '';
alter table public.smf_siswa add column if not exists anak_ke text not null default '';
alter table public.smf_siswa add column if not exists alamat text not null default '';
alter table public.smf_siswa add column if not exists sekolah_asal text not null default '';
alter table public.smf_siswa add column if not exists diterima_kelas text not null default '';
alter table public.smf_siswa add column if not exists diterima_tanggal text not null default '';
alter table public.smf_siswa add column if not exists nama_ayah text not null default '';
alter table public.smf_siswa add column if not exists nama_ibu text not null default '';
alter table public.smf_siswa add column if not exists pekerjaan_ayah text not null default '';
alter table public.smf_siswa add column if not exists pekerjaan_ibu text not null default '';

-- 5. Tabel Pemetaan Guru - Kelas - Mapel
create table if not exists public.smf_guru_mapel (
  id uuid primary key default gen_random_uuid(),
  guru_id uuid not null references public.smf_profiles(id) on delete cascade,
  kelas text not null references public.smf_kelas(nama) on update cascade on delete cascade,
  mapel_id uuid not null references public.smf_mapel(id) on delete cascade,
  unique (guru_id, kelas, mapel_id)
);

-- 6. Tabel Nilai
create table if not exists public.smf_nilai (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null references public.smf_siswa(id) on delete cascade,
  mapel_id uuid not null references public.smf_mapel(id) on delete cascade,
  sas integer check (sas is null or (sas >= 0 and sas <= 100)),
  rt integer check (rt is null or (rt >= 0 and rt <= 100)),
  rph integer check (rph is null or (rph >= 0 and rph <= 100)),
  diubah_pada timestamptz not null default now(),
  diubah_oleh uuid references public.smf_profiles(id) on delete set null,
  unique (siswa_id, mapel_id)
);

-- 7. Tabel Pengaturan Global, Profil Sekolah & Pengaturan Cetak Rapor
create table if not exists public.smf_pengaturan (
  id integer primary key default 1 check (id = 1),
  input_dibuka boolean not null default true,
  input_cp_tp_dibuka boolean not null default true,
  menu_rapor_aktif boolean not null default false,
  template_massal_aktif boolean not null default false,
  nama_sekolah text not null default 'SMP Darul Lughah Wal Karomah',
  judul_sumatif text not null default 'Asesmen Sumatif Akhir Semester',
  nama_app text not null default 'Nilai Sumatif',
  logo_url text not null default '',
  waha_function_name text not null default 'waha',
  npsn text not null default '',
  alamat_sekolah text not null default '',
  semester text not null default 'Ganjil',
  tahun_ajaran text not null default '2026/2027',
  kota_ttd text not null default 'Kraksaan',
  tanggal_rapor text not null default '26 Desember 2026',
  nama_kepsek text not null default 'SUCI MULYANA, S.Pd., M.M.',
  nip_kepsek text not null default '',
  konversi_program jsonb not null default '{"aktif":true,"sumber_mapel_nama":"P2AT","aturan":[{"min":90,"predikat":"Sangat Baik"},{"min":75,"predikat":"Baik"},{"min":0,"predikat":"Cukup"}]}'::jsonb,
  waha_groups jsonb not null default '[]'::jsonb,
  akses_peran jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Tambah kolom pengaturan rapor pada instalasi database yang sudah ada
alter table public.smf_pengaturan add column if not exists input_cp_tp_dibuka boolean not null default true;
alter table public.smf_pengaturan add column if not exists menu_rapor_aktif boolean not null default false;
alter table public.smf_pengaturan add column if not exists template_massal_aktif boolean not null default false;
alter table public.smf_pengaturan add column if not exists npsn text not null default '';
alter table public.smf_pengaturan add column if not exists alamat_sekolah text not null default '';
alter table public.smf_pengaturan add column if not exists semester text not null default 'Ganjil';
alter table public.smf_pengaturan add column if not exists tahun_ajaran text not null default '2026/2027';
alter table public.smf_pengaturan add column if not exists kota_ttd text not null default 'Kraksaan';
alter table public.smf_pengaturan add column if not exists tanggal_rapor text not null default '26 Desember 2026';
alter table public.smf_pengaturan add column if not exists nama_kepsek text not null default 'SUCI MULYANA, S.Pd., M.M.';
alter table public.smf_pengaturan add column if not exists nip_kepsek text not null default '';
alter table public.smf_pengaturan add column if not exists konversi_program jsonb not null default '{"aktif":true,"sumber_mapel_nama":"P2AT","aturan":[{"min":90,"predikat":"Sangat Baik"},{"min":75,"predikat":"Baik"},{"min":0,"predikat":"Cukup"}]}'::jsonb;
alter table public.smf_pengaturan add column if not exists waha_groups jsonb not null default '[]'::jsonb;
alter table public.smf_pengaturan add column if not exists akses_peran jsonb not null default '{}'::jsonb;

insert into public.smf_pengaturan (
  id,
  input_dibuka,
  nama_sekolah,
  judul_sumatif,
  nama_app,
  logo_url,
  waha_function_name
)
values (
  1,
  true,
  'SMP Darul Lughah Wal Karomah',
  'Asesmen Sumatif Akhir Semester',
  'Nilai Sumatif',
  '',
  'waha'
)
on conflict (id) do nothing;

-- 8. Tabel Log Pengiriman WhatsApp (WAHA)
create table if not exists public.smf_wa_logs (
  id uuid primary key default gen_random_uuid(),
  tipe text not null check (tipe in ('pengingat', 'wali_lengkap', 'ringkasan', 'broadcast')),
  penerima_id uuid references public.smf_profiles(id) on delete set null,
  penerima_nama text not null,
  nomor_wa text not null,
  pesan text not null,
  status text not null check (status in ('terkirim', 'gagal')),
  error_detail text,
  dikirim_oleh uuid references public.smf_profiles(id) on delete set null,
  dikirim_pada timestamptz not null default now()
);

-- 8b. Tabel Rapor — 8 Dimensi Profil Lulusan (Bagian C)
create table if not exists public.smf_rapor_profil_lulusan (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null references public.smf_siswa(id) on delete cascade,
  dimensi_kode integer not null check (dimensi_kode >= 1 and dimensi_kode <= 8),
  predikat text not null default '',
  deskripsi text not null default '',
  diubah_oleh uuid references public.smf_profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (siswa_id, dimensi_kode)
);

-- 8c. Tabel Rapor — Program Unggulan (Bagian D: eksklusif Kitab Kuning/Tahfizh + KANVAS)
create table if not exists public.smf_rapor_program (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null references public.smf_siswa(id) on delete cascade,
  kategori text not null check (kategori in ('utama', 'kanvas')),
  program text not null check (program in ('Kitab Kuning', 'Tahfizh', 'KANVAS')),
  kelas_program text not null default '',
  nilai_angka integer check (nilai_angka is null or (nilai_angka >= 0 and nilai_angka <= 100)),
  predikat text not null default '',
  keterangan text not null default '',
  diubah_oleh uuid references public.smf_profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (siswa_id, kategori),
  check (
    (kategori = 'utama' and program in ('Kitab Kuning', 'Tahfizh')) or
    (kategori = 'kanvas' and program = 'KANVAS')
  )
);

alter table public.smf_rapor_program
  add column if not exists nilai_angka integer
  check (nilai_angka is null or (nilai_angka >= 0 and nilai_angka <= 100));

-- 8c-2. Tabel Master Kelas Program Unggulan (Kitab Kuning, Tahfizh, KANVAS)
create table if not exists public.smf_program_kelas (
  id uuid primary key default gen_random_uuid(),
  program text not null check (program in ('Kitab Kuning', 'Tahfizh', 'KANVAS')),
  nama text not null,
  urutan integer not null default 0,
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  unique (program, nama)
);

-- 8c-3. Tabel Pemetaan Mentor KANVAS
create table if not exists public.smf_mentor_kanvas (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null references public.smf_profiles(id) on delete cascade,
  program_kelas_id uuid not null references public.smf_program_kelas(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (mentor_id, program_kelas_id)
);

-- 8d. Tabel Rapor — Ekstrakurikuler (Bagian E)
create table if not exists public.smf_rapor_ekskul (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null references public.smf_siswa(id) on delete cascade,
  urutan integer not null default 1,
  nama_ekskul text not null,
  predikat text not null default '',
  keterangan text not null default '',
  diubah_oleh uuid references public.smf_profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 8e. Tabel Rapor — Ketidakhadiran & Catatan Wali Kelas (Bagian F & G)
create table if not exists public.smf_rapor_catatan (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null unique references public.smf_siswa(id) on delete cascade,
  sakit integer not null default 0 check (sakit >= 0),
  izin integer not null default 0 check (izin >= 0),
  tanpa_keterangan integer not null default 0 check (tanpa_keterangan >= 0),
  catatan_wali text not null default '',
  diubah_oleh uuid references public.smf_profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 8f. Tabel Tujuan Pembelajaran (TP) per Kelas x Mapel (Fase 2)
create table if not exists public.smf_tujuan_pembelajaran (
  id uuid primary key default gen_random_uuid(),
  kelas text not null references public.smf_kelas(nama) on update cascade on delete cascade,
  mapel_id uuid not null references public.smf_mapel(id) on delete cascade,
  urutan integer not null default 1,
  deskripsi text not null,
  aktif boolean not null default true,
  dibuat_oleh uuid references public.smf_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8g. Tabel Rapor — Capaian Kompetensi Mapel (Bagian B, Fase 2)
create table if not exists public.smf_rapor_capaian_mapel (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null references public.smf_siswa(id) on delete cascade,
  mapel_id uuid not null references public.smf_mapel(id) on delete cascade,
  tp_tercapai_ids jsonb not null default '[]'::jsonb,
  tp_bimbingan_ids jsonb not null default '[]'::jsonb,
  deskripsi_capaian text not null default '',
  diubah_oleh uuid references public.smf_profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (siswa_id, mapel_id)
);

-- 9. Indeks Performa Kueri & Paginasi
create index if not exists idx_smf_kelas_aktif_urutan
  on public.smf_kelas (aktif, urutan, nama);

create index if not exists idx_smf_mapel_aktif_urutan
  on public.smf_mapel (aktif, urutan, nama);

create index if not exists idx_smf_profiles_role_aktif
  on public.smf_profiles (role, aktif, nama);

create index if not exists idx_smf_siswa_kelas_aktif_nama
  on public.smf_siswa (kelas, aktif, nama);

create index if not exists idx_smf_siswa_nisn
  on public.smf_siswa (nisn)
  where nisn <> '';

create index if not exists idx_smf_guru_mapel_guru
  on public.smf_guru_mapel (guru_id, kelas);

create index if not exists idx_smf_nilai_siswa
  on public.smf_nilai (siswa_id);

create index if not exists idx_smf_nilai_mapel
  on public.smf_nilai (mapel_id);

create index if not exists idx_smf_wa_logs_dikirim_pada
  on public.smf_wa_logs (dikirim_pada desc);

create index if not exists idx_smf_rapor_profil_siswa
  on public.smf_rapor_profil_lulusan (siswa_id);

create index if not exists idx_smf_rapor_program_siswa
  on public.smf_rapor_program (siswa_id);

create index if not exists idx_smf_program_kelas_aktif
  on public.smf_program_kelas (aktif, program, urutan, nama);

create index if not exists idx_smf_mentor_kanvas_mentor
  on public.smf_mentor_kanvas (mentor_id);

create index if not exists idx_smf_mentor_kanvas_kelas
  on public.smf_mentor_kanvas (program_kelas_id);

create index if not exists idx_smf_rapor_ekskul_siswa
  on public.smf_rapor_ekskul (siswa_id, urutan);

create index if not exists idx_smf_tp_kelas_mapel
  on public.smf_tujuan_pembelajaran (kelas, mapel_id, aktif, urutan);

create index if not exists idx_smf_rapor_capaian_siswa
  on public.smf_rapor_capaian_mapel (siswa_id);

create index if not exists idx_smf_rapor_capaian_mapel
  on public.smf_rapor_capaian_mapel (mapel_id);

-- 10. View Nilai Akhir & Status Remidi (Terhitung Otomatis)
create or replace view public.smf_v_nilai_akhir
with (security_invoker = true) as
select
  s.id as siswa_id,
  s.nama as siswa_nama,
  s.kelas as kelas,
  m.id as mapel_id,
  m.nama as mapel_nama,
  m.urutan as mapel_urutan,
  m.kkm as kkm,
  m.hanya_sas as hanya_sas,
  n.sas,
  n.rt,
  n.rph,
  case
    when m.hanya_sas then n.sas
    when n.sas is not null and n.rt is not null and n.rph is not null
      then round((n.sas + n.rt + n.rph) / 3.0)::integer
    else null
  end as nilai_akhir,
  case
    when m.hanya_sas then (n.sas is not null and n.sas < m.kkm)
    when n.sas is not null and n.rt is not null and n.rph is not null
      then (round((n.sas + n.rt + n.rph) / 3.0)::integer < m.kkm)
    else false
  end as remidi,
  case
    when m.hanya_sas then (n.sas is not null)
    else (n.rt is not null and n.rph is not null)
  end as input_lengkap,
  n.diubah_pada
from public.smf_siswa s
cross join public.smf_mapel m
left join public.smf_nilai n on n.siswa_id = s.id and n.mapel_id = m.id
where s.aktif = true and m.aktif = true;

-- 11. View Rekap Kelengkapan per Kelas x Mapel (RT/RPH, SAS & Nilai Akhir)
create or replace view public.smf_v_kelengkapan_kelas_mapel
with (security_invoker = true) as
select
  k.nama as kelas,
  k.urutan as kelas_urutan,
  m.id as mapel_id,
  m.nama as mapel_nama,
  m.urutan as mapel_urutan,
  m.hanya_sas,
  count(s.id)::integer as total_siswa,
  count(case
    when not m.hanya_sas and n.rt is not null and n.rph is not null then 1
    else null
  end)::integer as rt_rph_terisi,
  count(case
    when n.sas is not null then 1
    else null
  end)::integer as sas_terisi,
  count(case
    when m.hanya_sas and n.sas is not null then 1
    when not m.hanya_sas and n.sas is not null and n.rt is not null and n.rph is not null then 1
    else null
  end)::integer as nilai_akhir_terisi,
  count(case
    when m.hanya_sas and n.sas is not null then 1
    when not m.hanya_sas and n.rt is not null and n.rph is not null then 1
    else null
  end)::integer as terisi,
  (count(s.id) > 0 and count(s.id) = count(case
    when m.hanya_sas and n.sas is not null then 1
    when not m.hanya_sas and n.rt is not null and n.rph is not null then 1
    else null
  end)) as lengkap
from public.smf_kelas k
cross join public.smf_mapel m
left join public.smf_siswa s on s.kelas = k.nama and s.aktif = true
left join public.smf_nilai n on n.siswa_id = s.id and n.mapel_id = m.id
where k.aktif = true and m.aktif = true
group by k.nama, k.urutan, m.id, m.nama, m.urutan, m.hanya_sas;

-- 12. Aktifkan Row Level Security (RLS)
alter table public.smf_kelas enable row level security;
alter table public.smf_mapel enable row level security;
alter table public.smf_profiles enable row level security;
alter table public.smf_siswa enable row level security;
alter table public.smf_guru_mapel enable row level security;
alter table public.smf_nilai enable row level security;
alter table public.smf_pengaturan enable row level security;
alter table public.smf_wa_logs enable row level security;

-- Kebijakan RLS untuk akses langsung melalui Supabase JWT / Service Role
-- Backend Express memakai service_role dan menegakkan aturan akses yang sama di API.
drop policy if exists "Service role full access smf_kelas" on public.smf_kelas;
create policy "Service role full access smf_kelas"
  on public.smf_kelas for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_mapel" on public.smf_mapel;
create policy "Service role full access smf_mapel"
  on public.smf_mapel for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_profiles" on public.smf_profiles;
create policy "Service role full access smf_profiles"
  on public.smf_profiles for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_siswa" on public.smf_siswa;
create policy "Service role full access smf_siswa"
  on public.smf_siswa for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_guru_mapel" on public.smf_guru_mapel;
create policy "Service role full access smf_guru_mapel"
  on public.smf_guru_mapel for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_nilai" on public.smf_nilai;
create policy "Service role full access smf_nilai"
  on public.smf_nilai for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_pengaturan" on public.smf_pengaturan;
create policy "Service role full access smf_pengaturan"
  on public.smf_pengaturan for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_wa_logs" on public.smf_wa_logs;
create policy "Service role full access smf_wa_logs"
  on public.smf_wa_logs for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

alter table public.smf_rapor_profil_lulusan enable row level security;
alter table public.smf_rapor_program enable row level security;
alter table public.smf_rapor_ekskul enable row level security;
alter table public.smf_rapor_catatan enable row level security;

drop policy if exists "Service role full access smf_rapor_profil_lulusan" on public.smf_rapor_profil_lulusan;
create policy "Service role full access smf_rapor_profil_lulusan"
  on public.smf_rapor_profil_lulusan for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_rapor_program" on public.smf_rapor_program;
create policy "Service role full access smf_rapor_program"
  on public.smf_rapor_program for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_rapor_ekskul" on public.smf_rapor_ekskul;
create policy "Service role full access smf_rapor_ekskul"
  on public.smf_rapor_ekskul for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_rapor_catatan" on public.smf_rapor_catatan;
create policy "Service role full access smf_rapor_catatan"
  on public.smf_rapor_catatan for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

alter table public.smf_program_kelas enable row level security;

drop policy if exists "Service role full access smf_program_kelas" on public.smf_program_kelas;
create policy "Service role full access smf_program_kelas"
  on public.smf_program_kelas for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

alter table public.smf_tujuan_pembelajaran enable row level security;
alter table public.smf_rapor_capaian_mapel enable row level security;

drop policy if exists "Service role full access smf_tujuan_pembelajaran" on public.smf_tujuan_pembelajaran;
create policy "Service role full access smf_tujuan_pembelajaran"
  on public.smf_tujuan_pembelajaran for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role full access smf_rapor_capaian_mapel" on public.smf_rapor_capaian_mapel;
create policy "Service role full access smf_rapor_capaian_mapel"
  on public.smf_rapor_capaian_mapel for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

alter table public.smf_mentor_kanvas enable row level security;

drop policy if exists "Service role full access smf_mentor_kanvas" on public.smf_mentor_kanvas;
create policy "Service role full access smf_mentor_kanvas"
  on public.smf_mentor_kanvas for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
