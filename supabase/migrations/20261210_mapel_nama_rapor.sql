-- Tambah kolom nama_rapor untuk memisahkan nama singkat di aplikasi dan nama resmi pada cetak rapor A4
alter table public.smf_mapel
  add column if not exists nama_rapor text not null default '';
