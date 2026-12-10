-- Migrasi Tambahan Konversi Nilai Program Unggulan (P2AT -> Predikat)
-- Jalankan skrip ini di Supabase SQL Editor untuk instalasi database yang sudah ada.
-- Aman dijalankan ulang (idempotent).

alter table public.smf_pengaturan
  add column if not exists konversi_program jsonb not null
  default '{"aktif":true,"sumber_mapel_nama":"P2AT","aturan":[{"min":90,"predikat":"Sangat Baik"},{"min":75,"predikat":"Baik"},{"min":0,"predikat":"Cukup"}]}'::jsonb;
