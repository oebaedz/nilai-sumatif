-- Migrasi Tambahan Rapor A4 (Fase 1 & Fase 3)
-- Jalankan skrip ringkas ini di Supabase SQL Editor untuk instalasi database yang sudah ada.
-- Aman dijalankan ulang (idempotent).

-- 1. Kolom Identitas Siswa (Halaman 1 Rapor)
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

create index if not exists idx_smf_siswa_nisn
  on public.smf_siswa (nisn)
  where nisn <> '';

-- 2. Kolom Pengaturan Cetak Rapor A4 & Saklar Fitur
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

-- 3. Tabel Rapor — 8 Dimensi Profil Lulusan (Bagian C)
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

-- 4. Tabel Rapor — Program Unggulan (Bagian D: eksklusif Kitab Kuning/Tahfizh + KANVAS)
create table if not exists public.smf_rapor_program (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null references public.smf_siswa(id) on delete cascade,
  kategori text not null check (kategori in ('utama', 'kanvas')),
  program text not null check (program in ('Kitab Kuning', 'Tahfizh', 'KANVAS')),
  kelas_program text not null default '',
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

-- 4b. Tabel Master Kelas Program Unggulan (Kitab Kuning, Tahfizh, KANVAS)
create table if not exists public.smf_program_kelas (
  id uuid primary key default gen_random_uuid(),
  program text not null check (program in ('Kitab Kuning', 'Tahfizh', 'KANVAS')),
  nama text not null,
  urutan integer not null default 0,
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  unique (program, nama)
);

-- 5. Tabel Rapor — Ekstrakurikuler (Bagian E)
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

-- 6. Tabel Rapor — Ketidakhadiran & Catatan Wali Kelas (Bagian F & G)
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

-- 7. Indeks & RLS
create index if not exists idx_smf_rapor_profil_siswa
  on public.smf_rapor_profil_lulusan (siswa_id);
create index if not exists idx_smf_rapor_program_siswa
  on public.smf_rapor_program (siswa_id);
create index if not exists idx_smf_rapor_ekskul_siswa
  on public.smf_rapor_ekskul (siswa_id, urutan);
create index if not exists idx_smf_program_kelas_aktif
  on public.smf_program_kelas (aktif, program, urutan, nama);

alter table public.smf_rapor_profil_lulusan enable row level security;
alter table public.smf_rapor_program enable row level security;
alter table public.smf_program_kelas enable row level security;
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

drop policy if exists "Service role full access smf_program_kelas" on public.smf_program_kelas;
create policy "Service role full access smf_program_kelas"
  on public.smf_program_kelas for all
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
