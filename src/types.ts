export type UserRole = 'admin' | 'guru' | 'panitia';

export interface SiswaItem {
  id: string;
  nama: string;
  kelas: string;
  aktif: boolean;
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
  urutan: number;
  kkm: number;
  hanya_sas: boolean;
  aktif: boolean;
}

export interface ProfilePublic {
  id: string;
  nama: string;
  role: UserRole;
  kelas_wali: string | null;
  nomor_wa: string;
  gagal_login: number;
  terkunci: boolean;
  aktif: boolean;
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
}

export interface PengaturanData {
  id: number;
  input_dibuka: boolean;
  nama_sekolah: string;
  judul_sumatif: string;
  nama_app: string;
  logo_url: string;
  waha_function_name?: string;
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

export interface DashboardMapelProgress {
  mapel_id: string;
  mapel_nama: string;
  hanya_sas: boolean;
  kkm: number;
  total_siswa: number;
  rt_rph_terisi: number;
  sas_terisi: number;
  nilai_akhir_terisi: number;
  remidi_count: number;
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
  } | null;
}

export interface SystemStatus {
  supabase_configured: boolean;
  schema_ready: boolean;
  has_admin: boolean;
  local_mode: boolean;
  login_disabled: boolean;
  waha_function_name: string;
  pengaturan?: PengaturanData;
  error_message?: string;
}
