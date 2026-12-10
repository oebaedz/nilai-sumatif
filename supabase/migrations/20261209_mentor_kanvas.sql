-- Migrasi Tambahan Mentor KANVAS (Opsi A)
-- Jalankan skrip ini di Supabase SQL Editor untuk instalasi database yang sudah ada.
-- Aman dijalankan ulang (idempotent).

-- 1. Opsional nilai angka pada Baris Program Unggulan (khususnya KANVAS)
alter table public.smf_rapor_program
  add column if not exists nilai_angka integer
  check (nilai_angka is null or (nilai_angka >= 0 and nilai_angka <= 100));

-- 2. Tabel Pemetaan Mentor x Kelas Program KANVAS
create table if not exists public.smf_mentor_kanvas (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null references public.smf_profiles(id) on delete cascade,
  program_kelas_id uuid not null references public.smf_program_kelas(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (mentor_id, program_kelas_id)
);

create index if not exists idx_smf_mentor_kanvas_mentor
  on public.smf_mentor_kanvas (mentor_id);

create index if not exists idx_smf_mentor_kanvas_kelas
  on public.smf_mentor_kanvas (program_kelas_id);

alter table public.smf_mentor_kanvas enable row level security;

drop policy if exists "Service role full access smf_mentor_kanvas" on public.smf_mentor_kanvas;
create policy "Service role full access smf_mentor_kanvas"
  on public.smf_mentor_kanvas for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
