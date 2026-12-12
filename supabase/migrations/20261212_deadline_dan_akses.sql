-- Migrasi: Deadline Input Nilai RT/RPH per Mapel & Pengaturan Hak Akses Peran / Override Akun
-- Jalankan di Supabase SQL Editor

alter table public.smf_mapel
  add column if not exists tanggal_ujian text not null default '',
  add column if not exists deadline_rt_rph text not null default '';

alter table public.smf_pengaturan
  add column if not exists akses_peran jsonb not null default '{}'::jsonb;

alter table public.smf_profiles
  add column if not exists akses_override jsonb not null default '{}'::jsonb;
