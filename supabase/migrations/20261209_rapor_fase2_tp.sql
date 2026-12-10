-- Migrasi Tambahan Rapor Fase 2: Tujuan Pembelajaran (TP) & Capaian Kompetensi Mapel
-- Jalankan skrip ringkas ini di Supabase SQL Editor untuk instalasi database yang sudah ada.
-- Aman dijalankan ulang (idempotent).

-- 1. Tabel Tujuan Pembelajaran (TP) per Kelas x Mapel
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

-- 2. Tabel Capaian Kompetensi Siswa per Mapel (Bagian B Rapor)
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

-- 3. Indeks & Row Level Security
create index if not exists idx_smf_tp_kelas_mapel
  on public.smf_tujuan_pembelajaran (kelas, mapel_id, aktif, urutan);

create index if not exists idx_smf_rapor_capaian_siswa
  on public.smf_rapor_capaian_mapel (siswa_id);

create index if not exists idx_smf_rapor_capaian_mapel
  on public.smf_rapor_capaian_mapel (mapel_id);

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
