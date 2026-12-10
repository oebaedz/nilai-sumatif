-- Tambah kolom NIP opsional pada profil guru/wali kelas untuk tanda tangan cetak rapor A4
alter table public.smf_profiles
  add column if not exists nip text not null default '';
