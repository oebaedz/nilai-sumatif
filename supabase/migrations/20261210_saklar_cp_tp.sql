-- Tambah saklar kontrol terpisah untuk input CP/TP & Capaian Kompetensi
alter table public.smf_pengaturan
  add column if not exists input_cp_tp_dibuka boolean not null default true;
