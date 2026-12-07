-- Skema Database Aplikasi Nilai Sumatif
-- SMP Darul Lughah Wal Karomah
-- Jalankan seluruh skrip ini di Supabase SQL Editor.

create extension if not exists pgcrypto;

-- 1. Tabel Kelas (Dinamis)
create table if not exists public.kelas (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  urutan integer not null default 0,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Tabel Mata Pelajaran (Dinamis)
create table if not exists public.mapel (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  urutan integer not null default 0,
  kkm integer not null default 75 check (kkm >= 0 and kkm <= 100),
  hanya_sas boolean not null default false,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Tabel Profiles (Guru & Admin)
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  role text not null check (role in ('admin', 'guru', 'panitia')),
  kelas_wali text references public.kelas(nama) on update cascade on delete set null,
  nomor_wa text not null default '',
  pin_hash text not null,
  gagal_login integer not null default 0,
  terkunci boolean not null default false,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

-- 4. Tabel Siswa
create table if not exists public.siswa (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  kelas text not null references public.kelas(nama) on update cascade on delete restrict,
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kelas, nama)
);

-- 5. Tabel Pemetaan Guru - Kelas - Mapel
create table if not exists public.guru_mapel (
  id uuid primary key default gen_random_uuid(),
  guru_id uuid not null references public.profiles(id) on delete cascade,
  kelas text not null references public.kelas(nama) on update cascade on delete cascade,
  mapel_id uuid not null references public.mapel(id) on delete cascade,
  unique (guru_id, kelas, mapel_id)
);

-- 6. Tabel Nilai
create table if not exists public.nilai (
  id uuid primary key default gen_random_uuid(),
  siswa_id uuid not null references public.siswa(id) on delete cascade,
  mapel_id uuid not null references public.mapel(id) on delete cascade,
  sas integer check (sas is null or (sas >= 0 and sas <= 100)),
  rt integer check (rt is null or (rt >= 0 and rt <= 100)),
  rph integer check (rph is null or (rph >= 0 and rph <= 100)),
  diubah_pada timestamptz not null default now(),
  diubah_oleh uuid references public.profiles(id) on delete set null,
  unique (siswa_id, mapel_id)
);

-- 7. Tabel Pengaturan Global
create table if not exists public.pengaturan (
  id integer primary key default 1 check (id = 1),
  input_dibuka boolean not null default true,
  nama_sekolah text not null default 'SMP Darul Lughah Wal Karomah',
  judul_sumatif text not null default 'Sumatif Akhir Tahun',
  nama_app text not null default 'Nilai Sumatif',
  logo_url text not null default '',
  waha_function_name text not null default 'waha',
  updated_at timestamptz not null default now()
);

insert into public.pengaturan (id, input_dibuka, nama_sekolah, judul_sumatif, nama_app, logo_url, waha_function_name)
values (1, true, 'SMP Darul Lughah Wal Karomah', 'Sumatif Akhir Tahun', 'Nilai Sumatif', '', 'waha')
on conflict (id) do nothing;

-- 8. Tabel Log Pengiriman WhatsApp (WAHA)
create table if not exists public.wa_logs (
  id uuid primary key default gen_random_uuid(),
  tipe text not null check (tipe in ('pengingat', 'wali_lengkap', 'ringkasan', 'broadcast')),
  penerima_id uuid references public.profiles(id) on delete set null,
  penerima_nama text not null,
  nomor_wa text not null,
  pesan text not null,
  status text not null check (status in ('terkirim', 'gagal')),
  error_detail text,
  dikirim_oleh uuid references public.profiles(id) on delete set null,
  dikirim_pada timestamptz not null default now()
);

-- 9. View Nilai Akhir & Status Remidi (Terhitung Otomatis)
create or replace view public.v_nilai_akhir as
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
from public.siswa s
cross join public.mapel m
left join public.nilai n on n.siswa_id = s.id and n.mapel_id = m.id
where s.aktif = true and m.aktif = true;

-- 10. View Rekap Kelengkapan per Kelas x Mapel
create or replace view public.v_kelengkapan_kelas_mapel as
select
  k.nama as kelas,
  k.urutan as kelas_urutan,
  m.id as mapel_id,
  m.nama as mapel_nama,
  m.urutan as mapel_urutan,
  m.hanya_sas,
  count(s.id)::integer as total_siswa,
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
from public.kelas k
cross join public.mapel m
left join public.siswa s on s.kelas = k.nama and s.aktif = true
left join public.nilai n on n.siswa_id = s.id and n.mapel_id = m.id
where k.aktif = true and m.aktif = true
group by k.nama, k.urutan, m.id, m.nama, m.urutan, m.hanya_sas;

-- 11. Aktifkan Row Level Security (RLS)
alter table public.kelas enable row level security;
alter table public.mapel enable row level security;
alter table public.profiles enable row level security;
alter table public.siswa enable row level security;
alter table public.guru_mapel enable row level security;
alter table public.nilai enable row level security;
alter table public.pengaturan enable row level security;
alter table public.wa_logs enable row level security;

-- Kebijakan RLS untuk akses langsung melalui Supabase JWT (jika digunakan)
-- Backend Express memakai service_role dan menegakkan aturan akses yang sama di API.
drop policy if exists "Service role full access kelas" on public.kelas;
create policy "Service role full access kelas" on public.kelas for all using (auth.role() = 'service_role');

drop policy if exists "Service role full access mapel" on public.mapel;
create policy "Service role full access mapel" on public.mapel for all using (auth.role() = 'service_role');

drop policy if exists "Service role full access profiles" on public.profiles;
create policy "Service role full access profiles" on public.profiles for all using (auth.role() = 'service_role');

drop policy if exists "Service role full access siswa" on public.siswa;
create policy "Service role full access siswa" on public.siswa for all using (auth.role() = 'service_role');

drop policy if exists "Service role full access guru_mapel" on public.guru_mapel;
create policy "Service role full access guru_mapel" on public.guru_mapel for all using (auth.role() = 'service_role');

drop policy if exists "Service role full access nilai" on public.nilai;
create policy "Service role full access nilai" on public.nilai for all using (auth.role() = 'service_role');

drop policy if exists "Service role full access pengaturan" on public.pengaturan;
create policy "Service role full access pengaturan" on public.pengaturan for all using (auth.role() = 'service_role');

drop policy if exists "Service role full access wa_logs" on public.wa_logs;
create policy "Service role full access wa_logs" on public.wa_logs for all using (auth.role() = 'service_role');
