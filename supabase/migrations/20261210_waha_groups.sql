-- Migrasi Tambahan Daftar Grup WhatsApp (WAHA) untuk Share Rekap Wali Kelas
-- Jalankan skrip ini di Supabase SQL Editor untuk instalasi database yang sudah ada.
-- Aman dijalankan ulang (idempotent).

alter table public.smf_pengaturan
  add column if not exists waha_groups jsonb not null default '[]'::jsonb;
