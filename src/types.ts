export type UserRole = 'admin' | 'guru' | 'panitia';

export type AccessGroupKey = 'guru' | 'wali_kelas' | 'panitia';

export type PermissionKey =
  | 'nilai.edit_own'
  | 'nilai.edit_asas'
  | 'nilai.edit_wali_all'
  | 'nilai.bypass_deadline'
  | 'wa.reminder_kelas'
  | 'wa.share_rekap_image'
  | 'wa.admin_broadcast'
  | 'rapor.isi_non_mapel'
  | 'rapor.cetak'
  | 'rapor.edit_identitas'
  | 'monitoring.kelengkapan_all'
  | 'admin.kelola_deadline';

export type RoleAccessMatrix = Record<AccessGroupKey, Record<PermissionKey, boolean>>;
export type AccountPermissionOverride = Partial<Record<PermissionKey, boolean>>;

export interface MapelDeadlineStatus {
  has_deadline: boolean;
  is_expired: boolean;
  is_urgent: boolean;
  tanggal_ujian_label: string;
  deadline_label: string;
  short_badge: string;
  detail_text: string;
  tone: 'neutral' | 'emerald' | 'amber' | 'rose';
}

export interface SiswaItem {
  id: string;
  nama: string;
  kelas: string;
  aktif: boolean;
}

export interface SiswaIdentitas extends SiswaItem {
  nis: string;
  nisn: string;
  jenis_kelamin: string;
  tempat_lahir: string;
  tanggal_lahir: string;
  agama: string;
  status_keluarga: string;
  anak_ke: string;
  alamat: string;
  sekolah_asal: string;
  diterima_kelas: string;
  diterima_tanggal: string;
  nama_ayah: string;
  nama_ibu: string;
  pekerjaan_ayah: string;
  pekerjaan_ibu: string;
}

export interface KelasItem {
  id: string;
  nama: string;
  urutan: number;
  aktif: boolean;
}

export interface MapelItem {
  id: string;
  nama: string;
  nama_rapor?: string;
  tanggal_ujian?: string;
  deadline_rt_rph?: string;
  urutan: number;
  kkm: number;
  hanya_sas: boolean;
  aktif: boolean;
}

export interface ProfilePublic {
  id: string;
  nama: string;
  nip?: string;
  role: UserRole;
  kelas_wali: string | null;
  nomor_wa: string;
  gagal_login: number;
  terkunci: boolean;
  aktif: boolean;
  akses_override?: AccountPermissionOverride;
}

export interface LoginCandidate {
  id: string;
  nama: string;
  role: UserRole;
  kelas_wali: string | null;
  terkunci: boolean;
}

export interface SessionUser {
  id: string;
  nama: string;
  role: UserRole;
  kelas_wali: string | null;
  nomor_wa: string;
  akses_override?: AccountPermissionOverride;
}

export interface KonversiAturanRow {
  min: number;
  predikat: string;
}

export interface KonversiProgramConfig {
  aktif: boolean;
  sumber_mapel_id?: string;
  sumber_mapel_nama: string;
  aturan: KonversiAturanRow[];
}

export interface WahaGroupItem {
  id: string;
  nama: string;
  chat_id: string;
  kelas?: string;
}

export interface PengaturanData {
  id: number;
  input_dibuka: boolean;
  input_cp_tp_dibuka?: boolean;
  cp_tp_migration_required?: boolean;
  menu_rapor_aktif?: boolean;
  template_massal_aktif?: boolean;
  nama_sekolah: string;
  judul_sumatif: string;
  nama_app: string;
  logo_url: string;
  waha_function_name?: string;
  npsn?: string;
  alamat_sekolah?: string;
  semester?: string;
  tahun_ajaran?: string;
  kota_ttd?: string;
  tanggal_rapor?: string;
  nama_kepsek?: string;
  nip_kepsek?: string;
  konversi_program?: KonversiProgramConfig;
  konversi_migration_required?: boolean;
  waha_groups?: WahaGroupItem[];
  waha_groups_migration_required?: boolean;
  akses_peran?: RoleAccessMatrix;
  akses_migration_required?: boolean;
  updated_at?: string;
}

export interface TeachingAssignmentCard {
  kelas: string;
  kelas_urutan: number;
  mapel_id: string;
  mapel_nama: string;
  mapel_urutan: number;
  kkm: number;
  hanya_sas: boolean;
  tanggal_ujian?: string;
  deadline_rt_rph?: string;
  deadline_status?: MapelDeadlineStatus;
  total_siswa: number;
  rt_rph_terisi: number;
  sas_terisi: number;
  nilai_akhir_terisi: number;
  terisi: number;
  lengkap: boolean;
  remidi_count: number;
  guru_id?: string | null;
  guru_nama?: string;
  is_own_subject: boolean;
  can_edit: boolean;
  edit_reason?: string;
  tp_count?: number;
  capaian_terisi?: number;
}

export interface GradeRow {
  siswa_id: string;
  nama: string;
  kelas: string;
  mapel_id: string;
  sas: number | null;
  rt: number | null;
  rph: number | null;
  nilai_akhir: number | null;
  remidi: boolean;
  input_lengkap: boolean;
  diubah_pada: string | null;
}

export interface LegerCell {
  sas: number | null;
  rt: number | null;
  rph: number | null;
  nilai_akhir: number | null;
  remidi: boolean;
  input_lengkap: boolean;
}

export interface LegerStudentRow {
  siswa_id: string;
  nama: string;
  kelas: string;
  terisi_mapel: number;
  total_mapel: number;
  nilai_by_mapel: Record<string, LegerCell>;
}

export interface LegerResponse {
  kelas: string;
  pengaturan: PengaturanData;
  mapel_list: MapelItem[];
  students: LegerStudentRow[];
  can_edit_all_rt_rph: boolean;
  can_edit_sas: boolean;
  editable_mapel_ids: string[];
  accessible_kelas: KelasItem[];
}

export interface CompletenessCell {
  kelas: string;
  mapel_id: string;
  mapel_nama: string;
  hanya_sas: boolean;
  total_siswa: number;
  rt_rph_terisi: number;
  sas_terisi: number;
  nilai_akhir_terisi: number;
  terisi: number;
  belum: number;
  lengkap: boolean;
  guru_names: string[];
  tp_count?: number;
  capaian_terisi?: number;
}

export interface CompletenessResponse {
  pengaturan?: PengaturanData;
  kelas_list: KelasItem[];
  mapel_list: MapelItem[];
  cells: CompletenessCell[];
}

export interface RemidiItem {
  siswa_id: string;
  siswa_nama: string;
  kelas: string;
  mapel_id: string;
  mapel_nama: string;
  kkm: number;
  hanya_sas: boolean;
  sas: number | null;
  rt: number | null;
  rph: number | null;
  nilai_akhir: number;
}

export interface GuruMapelMapping {
  id: string;
  guru_id: string;
  guru_nama: string;
  kelas: string;
  mapel_id: string;
  mapel_nama: string;
}

export type WahaTargetType = 'pengingat' | 'wali_lengkap' | 'ringkasan' | 'broadcast';

export interface WahaPreviewRecipient {
  penerima_id: string | null;
  penerima_nama: string;
  role: UserRole;
  kelas_wali: string | null;
  nomor_wa: string;
  pesan: string;
  detail_ringkas: string;
  selected: boolean;
}

export interface WahaLogItem {
  id: string;
  tipe: WahaTargetType;
  penerima_id: string | null;
  penerima_nama: string;
  nomor_wa: string;
  pesan: string;
  status: 'terkirim' | 'gagal';
  error_detail: string | null;
  dikirim_pada: string;
}

export interface WaliReminderMapelItem {
  mapel_id: string;
  mapel_nama: string;
  total_siswa: number;
  rt_rph_terisi: number;
  capaian_terisi: number;
  kurang_rt_rph: number;
  kurang_capaian: number;
}

export interface WaliReminderTeacherItem {
  penerima_id: string;
  penerima_nama: string;
  role: UserRole;
  nomor_wa: string;
  has_rt_rph_kurang: boolean;
  has_capaian_kurang: boolean;
  items: WaliReminderMapelItem[];
  pesan: string;
  selected: boolean;
}

export interface WaliReminderPreviewResponse {
  kelas: string;
  waha_function_name: string;
  waha_groups: WahaGroupItem[];
  recipients: WaliReminderTeacherItem[];
  unmapped_mapels: Array<{
    mapel_id: string;
    mapel_nama: string;
    kurang_rt_rph: number;
    kurang_capaian: number;
  }>;
}

export interface DashboardMapelProgress {
  mapel_id: string;
  mapel_nama: string;
  hanya_sas: boolean;
  tanggal_ujian?: string;
  deadline_rt_rph?: string;
  kkm: number;
  total_siswa: number;
  rt_rph_terisi: number;
  sas_terisi: number;
  nilai_akhir_terisi: number;
  remidi_count: number;
  tp_count?: number;
  capaian_terisi?: number;
}

export interface DashboardData {
  pengaturan: PengaturanData;
  summary: {
    total_siswa: number;
    total_guru: number;
    total_pasangan: number;
    rt_rph_persen: number;
    sas_persen: number;
    nilai_akhir_persen: number;
    total_remidi: number;
    capaian_persen?: number;
  };
  mapel_progress: DashboardMapelProgress[];
  wali_kelas_summary?: {
    kelas: string;
    total_siswa: number;
    total_mapel: number;
    rt_rph_persen: number;
    sas_persen: number;
    nilai_akhir_persen: number;
    remidi_count: number;
    capaian_persen?: number;
    rapor_wali_summary?: {
      total_siswa: number;
      profil_lengkap: number;
      program_lengkap: number;
      catatan_lengkap: number;
    } | null;
  } | null;
}

export interface SystemStatus {
  supabase_configured: boolean;
  schema_ready: boolean;
  has_admin: boolean;
  waha_function_name: string;
  pengaturan?: PengaturanData;
  error_message?: string;
}

export type RaporProgramKategori = 'utama' | 'kanvas';
export type RaporProgramNama = 'Kitab Kuning' | 'Tahfizh' | 'KANVAS';

export interface RaporProfilLulusanItem {
  id?: string;
  siswa_id: string;
  dimensi_kode: number;
  predikat: string;
  deskripsi: string;
  updated_at?: string;
}

export interface RaporProgramItem {
  id?: string;
  siswa_id: string;
  kategori: RaporProgramKategori;
  program: RaporProgramNama;
  kelas_program: string;
  nilai_angka?: number | null;
  predikat: string;
  keterangan: string;
  updated_at?: string;
}

export interface RaporEkskulItem {
  id?: string;
  siswa_id: string;
  urutan: number;
  nama_ekskul: string;
  predikat: string;
  keterangan: string;
  updated_at?: string;
}

export interface RaporCatatanItem {
  id?: string;
  siswa_id: string;
  sakit: number;
  izin: number;
  tanpa_keterangan: number;
  catatan_wali: string;
  updated_at?: string;
}

export interface ProgramKelasItem {
  id: string;
  program: RaporProgramNama;
  nama: string;
  urutan: number;
  aktif: boolean;
}

export interface MentorKanvasMapping {
  id: string;
  mentor_id: string;
  mentor_nama: string;
  program_kelas_id: string;
  kelas_program: string;
}

export interface KanvasAssignmentCard {
  program_kelas_id: string;
  kelas_program: string;
  urutan: number;
  total_siswa: number;
  terisi: number;
  lengkap: boolean;
  mentor_names: string[];
  can_edit: boolean;
}

export interface KanvasSheetStudentRow {
  siswa_id: string;
  nama: string;
  kelas: string;
  nisn: string;
  kelas_program: string;
  nilai_angka: number | null;
  predikat: string;
  keterangan: string;
  updated_at: string | null;
}

export interface KanvasSheetResponse {
  program_kelas_id: string;
  kelas_program: string;
  pengaturan: PengaturanData;
  mentor_names: string[];
  can_edit: boolean;
  edit_reason?: string;
  rows: KanvasSheetStudentRow[];
  migration_required: boolean;
}

export interface RaporKelasResponse {
  kelas: string;
  accessible_kelas: KelasItem[];
  pengaturan: PengaturanData;
  students: SiswaIdentitas[];
  profil_lulusan: RaporProfilLulusanItem[];
  program_unggulan: RaporProgramItem[];
  program_kelas: ProgramKelasItem[];
  program_konversi_source?: {
    mapel_id: string;
    mapel_nama: string;
    by_siswa: Record<string, {nilai: number | null; predikat: string}>;
  } | null;
  kanvas_mentors_by_kelas?: Record<string, string[]>;
  ekskul: RaporEkskulItem[];
  catatan: RaporCatatanItem[];
  migration_required: boolean;
}

export interface RaporCetakNilaiItem {
  siswa_id: string;
  mapel_id: string;
  sas: number | null;
  rt: number | null;
  rph: number | null;
  nilai_akhir: number | null;
  remidi: boolean;
}

export interface RaporCetakCapaianItem {
  siswa_id: string;
  mapel_id: string;
  deskripsi_capaian: string;
}

export interface RaporCetakDataResponse {
  kelas: string;
  wali_kelas: {
    nama: string;
    nip: string;
  } | null;
  excluded_konversi_mapel_id: string | null;
  mapel_list: MapelItem[];
  nilai: RaporCetakNilaiItem[];
  capaian_mapel: RaporCetakCapaianItem[];
}

export interface TujuanPembelajaranItem {
  id: string;
  kelas: string;
  mapel_id: string;
  urutan: number;
  deskripsi: string;
  aktif: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface RaporCapaianMapelItem {
  id?: string;
  siswa_id: string;
  mapel_id: string;
  tp_tercapai_ids: string[];
  tp_bimbingan_ids: string[];
  deskripsi_capaian: string;
  updated_at?: string;
}

export interface CapaianMapelResponse {
  kelas: string;
  mapel: MapelItem;
  pengaturan: PengaturanData;
  can_edit: boolean;
  edit_reason?: string;
  tp_list: TujuanPembelajaranItem[];
  other_kelas_with_tp: Array<{kelas: string; count: number}>;
  students: Array<{
    siswa_id: string;
    nama: string;
    nisn: string;
    nilai_akhir: number | null;
    remidi: boolean;
  }>;
  capaian_rows: RaporCapaianMapelItem[];
  migration_required: boolean;
}


