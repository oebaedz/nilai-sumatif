import type {
  GuruMapelMapping,
  KelasItem,
  MapelItem,
  PengaturanData,
  ProfilePublic,
  ProgramKelasItem,
  RaporCapaianMapelItem,
  RaporCatatanItem,
  RaporEkskulItem,
  RaporProfilLulusanItem,
  RaporProgramItem,
  RaporProgramNama,
  SiswaIdentitas,
  TujuanPembelajaranItem,
  UserRole,
  WahaGroupItem,
  WahaLogItem,
} from '../src/types.js';
import {normalizeKonversiConfig} from '../src/lib/programKonversi.js';
import {
  normalizeAccountOverride,
  normalizeRoleAccessMatrix,
} from '../src/lib/permissions.js';
import {normalizeDateInput, normalizeDeadlineInput} from '../src/lib/deadline.js';
import {
  getDefaultWahaFunctionName,
  getSupabaseAdmin,
  SB_TABLES,
} from './supabaseClient.js';

export interface DbProfileRow extends ProfilePublic {
  pin_hash: string;
}

export interface DbSiswaRow {
  id: string;
  nama: string;
  kelas: string;
  aktif: boolean;
}

export interface DbGuruMapelRow {
  id: string;
  guru_id: string;
  kelas: string;
  mapel_id: string;
}

export interface DbNilaiRow {
  id: string;
  siswa_id: string;
  mapel_id: string;
  sas: number | null;
  rt: number | null;
  rph: number | null;
  diubah_pada: string;
  diubah_oleh: string | null;
}

const SUPABASE_PAGE_SIZE = 1000;
const PENGATURAN_CACHE_TTL_MS = 10_000;
const PROFILE_CACHE_TTL_MS = 15_000;

let pengaturanCache: {data: PengaturanData; expiresAt: number} | null = null;
const profileCache = new Map<string, {data: DbProfileRow | null; expiresAt: number}>();

export function invalidatePengaturanCache(): void {
  pengaturanCache = null;
}

export function invalidateProfileCache(id?: string): void {
  if (id) {
    profileCache.delete(id);
  } else {
    profileCache.clear();
  }
}

function requireSupabase() {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error('Konfigurasi Supabase belum diatur.');
  }
  return supabase;
}

async function fetchAllSupabaseRows<T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{data: T[] | null; error: {message: string} | null}>
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;
  while (true) {
    const {data, error} = await fetchPage(offset, offset + SUPABASE_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data || [];
    all.push(...page);
    if (page.length < SUPABASE_PAGE_SIZE) break;
    offset += SUPABASE_PAGE_SIZE;
  }
  return all;
}

export function normalizeWahaGroups(raw: unknown): WahaGroupItem[] {
  if (!Array.isArray(raw)) return [];
  const results: WahaGroupItem[] = [];
  const seenChatIds = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const nama = String(rec.nama ?? '').trim().slice(0, 80);
    const chatId = String(rec.chat_id ?? '').trim().slice(0, 120);
    if (!nama || !chatId) continue;
    const normChatKey = chatId.toLowerCase();
    if (seenChatIds.has(normChatKey)) continue;
    seenChatIds.add(normChatKey);
    const id = String(rec.id ?? '').trim().slice(0, 64) || `grp-${i + 1}`;
    const kelas = String(rec.kelas ?? '').trim().slice(0, 40);
    results.push({
      id,
      nama,
      chat_id: chatId,
      ...(kelas ? {kelas} : {}),
    });
    if (results.length >= 60) break;
  }
  return results;
}

function normalizePengaturanRow(
  row?: (Partial<PengaturanData> & Record<string, unknown>) | null
): PengaturanData {
  const hasCpTpColumn = Boolean(
    row && Object.prototype.hasOwnProperty.call(row, 'input_cp_tp_dibuka')
  );
  const hasKonversiColumn = Boolean(
    row && Object.prototype.hasOwnProperty.call(row, 'konversi_program')
  );
  const hasWahaGroupsColumn = Boolean(
    row && Object.prototype.hasOwnProperty.call(row, 'waha_groups')
  );
  const hasAksesPeranColumn = Boolean(
    row && Object.prototype.hasOwnProperty.call(row, 'akses_peran')
  );
  return {
    id: 1,
    input_dibuka: row?.input_dibuka ?? true,
    input_cp_tp_dibuka: row?.input_cp_tp_dibuka ?? true,
    cp_tp_migration_required: Boolean(row && !hasCpTpColumn),
    menu_rapor_aktif: row?.menu_rapor_aktif ?? false,
    template_massal_aktif: row?.template_massal_aktif ?? false,
    nama_sekolah: row?.nama_sekolah || 'SMP Darul Lughah Wal Karomah',
    judul_sumatif: row?.judul_sumatif || 'Asesmen Sumatif Akhir Semester',
    nama_app: row?.nama_app || 'Nilai Sumatif',
    logo_url: row?.logo_url || '',
    waha_function_name: row?.waha_function_name || getDefaultWahaFunctionName(),
    npsn: row?.npsn ?? '',
    alamat_sekolah: row?.alamat_sekolah ?? '',
    semester: row?.semester || 'Ganjil',
    tahun_ajaran: row?.tahun_ajaran || '2026/2027',
    kota_ttd: row?.kota_ttd || 'Kraksaan',
    tanggal_rapor: row?.tanggal_rapor || '26 Desember 2026',
    nama_kepsek: row?.nama_kepsek || 'SUCI MULYANA, S.Pd., M.M.',
    nip_kepsek: row?.nip_kepsek ?? '',
    konversi_program: normalizeKonversiConfig(row?.konversi_program),
    konversi_migration_required: Boolean(row && !hasKonversiColumn),
    waha_groups: normalizeWahaGroups(row?.waha_groups),
    waha_groups_migration_required: Boolean(row && !hasWahaGroupsColumn),
    akses_peran: normalizeRoleAccessMatrix(row?.akses_peran),
    akses_migration_required: Boolean(row && !hasAksesPeranColumn),
    updated_at: row?.updated_at,
  };
}

export function isMissingColumnError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return lower.includes('does not exist') || lower.includes('schema cache');
}

export function isMissingRelationError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('does not exist') ||
    lower.includes('could not find the table') ||
    lower.includes('schema cache')
  );
}

export async function dbGetPengaturan(): Promise<PengaturanData> {
  const now = Date.now();
  if (pengaturanCache && pengaturanCache.expiresAt > now) {
    return pengaturanCache.data;
  }

  const supabase = requireSupabase();
  const {data, error} = await supabase.from(SB_TABLES.pengaturan).select('*').eq('id', 1).maybeSingle();
  if (error || !data) {
    return normalizePengaturanRow(null);
  }
  const normalized = normalizePengaturanRow(data as Partial<PengaturanData> & Record<string, unknown>);
  pengaturanCache = {
    data: normalized,
    expiresAt: Date.now() + PENGATURAN_CACHE_TTL_MS,
  };
  return normalized;
}

export async function dbUpdatePengaturan(updates: Partial<PengaturanData>): Promise<PengaturanData> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.pengaturan)
    .upsert({id: 1, ...updates, updated_at: new Date().toISOString()})
    .select('*')
    .single();
  if (error) {
    if (isMissingColumnError(error.message)) {
      if (error.message.toLowerCase().includes('akses_peran')) {
        throw new Error(
          'Kolom akses_peran belum ada di database. Silakan jalankan supabase/migrations/20261212_deadline_dan_akses.sql di Supabase SQL Editor.'
        );
      }
      if (error.message.toLowerCase().includes('input_cp_tp_dibuka')) {
        throw new Error(
          'Kolom input_cp_tp_dibuka belum ada di database. Silakan jalankan supabase/migrations/20261210_saklar_cp_tp.sql di Supabase SQL Editor.'
        );
      }
      if (error.message.toLowerCase().includes('waha_groups')) {
        throw new Error(
          'Kolom waha_groups belum ada di database. Silakan jalankan supabase/migrations/20261210_waha_groups.sql di Supabase SQL Editor.'
        );
      }
      if (error.message.toLowerCase().includes('konversi_program')) {
        throw new Error(
          'Kolom konversi_program belum ada di database. Silakan jalankan supabase/migrations/20261209_konversi_program.sql di Supabase SQL Editor.'
        );
      }
      throw new Error(
        'Kolom pengaturan rapor belum ada di database. Silakan jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
      );
    }
    throw new Error(error.message);
  }
  invalidatePengaturanCache();
  return normalizePengaturanRow(data as Partial<PengaturanData> & Record<string, unknown>);
}

export async function dbListKelas(activeOnly = true): Promise<KelasItem[]> {
  const supabase = requireSupabase();
  let q = supabase.from(SB_TABLES.kelas).select('id, nama, urutan, aktif');
  if (activeOnly) q = q.eq('aktif', true);
  const {data, error} = await q.order('urutan', {ascending: true}).order('nama', {ascending: true});
  if (error) throw new Error(error.message);
  return (data || []) as KelasItem[];
}

export async function dbUpsertKelas(nama: string, urutan: number): Promise<KelasItem> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.kelas)
    .upsert({nama, urutan, aktif: true}, {onConflict: 'nama'})
    .select('id, nama, urutan, aktif')
    .single();
  if (error) throw new Error(error.message);
  return data as KelasItem;
}

export async function dbUpdateKelas(id: string, updates: Partial<KelasItem>): Promise<KelasItem> {
  const supabase = requireSupabase();
  const {data, error} = await supabase.from(SB_TABLES.kelas).update(updates).eq('id', id).select('*').single();
  if (error) throw new Error(error.message);
  return data as KelasItem;
}

export async function dbDeleteOrArchiveKelas(id: string): Promise<{archived?: boolean; deleted?: boolean}> {
  const supabase = requireSupabase();
  const {data: kelasObj} = await supabase.from(SB_TABLES.kelas).select('nama').eq('id', id).maybeSingle();
  if (!kelasObj) throw new Error('Kelas tidak ditemukan.');
  const {count} = await supabase
    .from(SB_TABLES.siswa)
    .select('id', {count: 'exact', head: true})
    .eq('kelas', kelasObj.nama);
  if ((count ?? 0) > 0) {
    const {error} = await supabase.from(SB_TABLES.kelas).update({aktif: false}).eq('id', id);
    if (error) throw new Error(error.message);
    return {archived: true};
  }
  const {error} = await supabase.from(SB_TABLES.kelas).delete().eq('id', id);
  if (error) throw new Error(error.message);
  return {deleted: true};
}

export async function dbReorderKelas(orderedIds: string[]): Promise<void> {
  const supabase = requireSupabase();
  const uniqueIds = Array.from(new Set(orderedIds.map((id) => id.trim()).filter(Boolean)));
  await Promise.all(
    uniqueIds.map(async (id, idx) => {
      const {error} = await supabase
        .from(SB_TABLES.kelas)
        .update({urutan: idx + 1})
        .eq('id', id);
      if (error) throw new Error(error.message);
    })
  );
}

const MAPEL_BASE_COLS = 'id, nama, urutan, kkm, hanya_sas, aktif';
const MAPEL_RAPOR_COLS = 'id, nama, nama_rapor, urutan, kkm, hanya_sas, aktif';
const MAPEL_FULL_COLS =
  'id, nama, nama_rapor, tanggal_ujian, deadline_rt_rph, urutan, kkm, hanya_sas, aktif';

function normalizeMapelRow(row: Partial<MapelItem> & {id: string; nama: string}): MapelItem {
  return {
    id: row.id,
    nama: row.nama,
    nama_rapor: String(row.nama_rapor ?? '').trim(),
    tanggal_ujian: normalizeDateInput(row.tanggal_ujian),
    deadline_rt_rph: normalizeDeadlineInput(row.deadline_rt_rph),
    urutan: Number(row.urutan ?? 0),
    kkm: Number(row.kkm ?? 75),
    hanya_sas: Boolean(row.hanya_sas),
    aktif: Boolean(row.aktif ?? true),
  };
}

export async function dbListMapelWithMeta(
  activeOnly = true
): Promise<{
  rows: MapelItem[];
  migration_required: boolean;
  deadline_migration_required: boolean;
}> {
  const supabase = requireSupabase();
  let q = supabase.from(SB_TABLES.mapel).select(MAPEL_FULL_COLS);
  if (activeOnly) q = q.eq('aktif', true);
  const {data, error} = await q.order('urutan', {ascending: true}).order('nama', {ascending: true});
  if (error) {
    if (isMissingColumnError(error.message)) {
      let raporQ = supabase.from(SB_TABLES.mapel).select(MAPEL_RAPOR_COLS);
      if (activeOnly) raporQ = raporQ.eq('aktif', true);
      const raporRes = await raporQ
        .order('urutan', {ascending: true})
        .order('nama', {ascending: true});
      if (!raporRes.error) {
        return {
          rows: (
            (raporRes.data || []) as Array<Partial<MapelItem> & {id: string; nama: string}>
          ).map(normalizeMapelRow),
          migration_required: false,
          deadline_migration_required: true,
        };
      }
      if (!isMissingColumnError(raporRes.error.message)) {
        throw new Error(raporRes.error.message);
      }

      let fallbackQ = supabase.from(SB_TABLES.mapel).select(MAPEL_BASE_COLS);
      if (activeOnly) fallbackQ = fallbackQ.eq('aktif', true);
      const fallback = await fallbackQ
        .order('urutan', {ascending: true})
        .order('nama', {ascending: true});
      if (fallback.error) throw new Error(fallback.error.message);
      return {
        rows: ((fallback.data || []) as Array<Partial<MapelItem> & {id: string; nama: string}>).map(
          normalizeMapelRow
        ),
        migration_required: true,
        deadline_migration_required: true,
      };
    }
    throw new Error(error.message);
  }
  return {
    rows: ((data || []) as Array<Partial<MapelItem> & {id: string; nama: string}>).map(
      normalizeMapelRow
    ),
    migration_required: false,
    deadline_migration_required: false,
  };
}

export async function dbListMapel(activeOnly = true): Promise<MapelItem[]> {
  const {rows} = await dbListMapelWithMeta(activeOnly);
  return rows;
}

export async function dbGetMapelById(id: string): Promise<MapelItem | null> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.mapel)
    .select(MAPEL_FULL_COLS)
    .eq('id', id)
    .eq('aktif', true)
    .maybeSingle();
  if (error) {
    if (isMissingColumnError(error.message)) {
      const raporRes = await supabase
        .from(SB_TABLES.mapel)
        .select(MAPEL_RAPOR_COLS)
        .eq('id', id)
        .eq('aktif', true)
        .maybeSingle();
      if (!raporRes.error) {
        return raporRes.data
          ? normalizeMapelRow(raporRes.data as Partial<MapelItem> & {id: string; nama: string})
          : null;
      }
      const fallback = await supabase
        .from(SB_TABLES.mapel)
        .select(MAPEL_BASE_COLS)
        .eq('id', id)
        .eq('aktif', true)
        .maybeSingle();
      if (fallback.error) throw new Error(fallback.error.message);
      return fallback.data
        ? normalizeMapelRow(fallback.data as Partial<MapelItem> & {id: string; nama: string})
        : null;
    }
    throw new Error(error.message);
  }
  return data ? normalizeMapelRow(data as Partial<MapelItem> & {id: string; nama: string}) : null;
}

export async function dbUpsertMapel(payload: {
  nama: string;
  nama_rapor?: string;
  tanggal_ujian?: string;
  deadline_rt_rph?: string;
  urutan: number;
  kkm: number;
  hanya_sas: boolean;
}): Promise<MapelItem> {
  const supabase = requireSupabase();
  const cleanNamaRapor = typeof payload.nama_rapor === 'string' ? payload.nama_rapor.trim() : '';
  const cleanTanggalUjian =
    payload.tanggal_ujian !== undefined ? normalizeDateInput(payload.tanggal_ujian) : undefined;
  const cleanDeadline =
    payload.deadline_rt_rph !== undefined
      ? normalizeDeadlineInput(payload.deadline_rt_rph)
      : undefined;
  const upsertRow: Record<string, unknown> = {
    nama: payload.nama,
    urutan: payload.urutan,
    kkm: payload.kkm,
    hanya_sas: payload.hanya_sas,
    aktif: true,
  };
  if (payload.nama_rapor !== undefined) {
    upsertRow.nama_rapor = cleanNamaRapor;
  }
  if (cleanTanggalUjian !== undefined) {
    upsertRow.tanggal_ujian = cleanTanggalUjian;
  }
  if (cleanDeadline !== undefined) {
    upsertRow.deadline_rt_rph = cleanDeadline;
  }
  const {data, error} = await supabase
    .from(SB_TABLES.mapel)
    .upsert(upsertRow, {onConflict: 'nama'})
    .select('*')
    .single();
  if (error) {
    if (isMissingColumnError(error.message)) {
      const msgLower = error.message.toLowerCase();
      if (
        (msgLower.includes('tanggal_ujian') || msgLower.includes('deadline_rt_rph')) &&
        (cleanTanggalUjian || cleanDeadline)
      ) {
        throw new Error(
          'Kolom jadwal ujian & deadline mapel belum ada di database. Silakan jalankan supabase/migrations/20261212_deadline_dan_akses.sql di Supabase SQL Editor.'
        );
      }
      if (cleanNamaRapor && msgLower.includes('nama_rapor')) {
        throw new Error(
          'Kolom nama_rapor belum ada di database. Silakan jalankan supabase/migrations/20261210_mapel_nama_rapor.sql di Supabase SQL Editor.'
        );
      }
      const fallback = await supabase
        .from(SB_TABLES.mapel)
        .upsert(
          {
            nama: payload.nama,
            urutan: payload.urutan,
            kkm: payload.kkm,
            hanya_sas: payload.hanya_sas,
            aktif: true,
          },
          {onConflict: 'nama'}
        )
        .select(MAPEL_BASE_COLS)
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return normalizeMapelRow(fallback.data as Partial<MapelItem> & {id: string; nama: string});
    }
    throw new Error(error.message);
  }
  return normalizeMapelRow(data as Partial<MapelItem> & {id: string; nama: string});
}

export async function dbUpdateMapel(id: string, updates: Partial<MapelItem>): Promise<MapelItem> {
  const supabase = requireSupabase();
  const cleanUpdates: Partial<MapelItem> = {...updates};
  if (cleanUpdates.nama_rapor !== undefined) {
    cleanUpdates.nama_rapor = cleanUpdates.nama_rapor.trim();
  }
  if (cleanUpdates.tanggal_ujian !== undefined) {
    cleanUpdates.tanggal_ujian = normalizeDateInput(cleanUpdates.tanggal_ujian);
  }
  if (cleanUpdates.deadline_rt_rph !== undefined) {
    cleanUpdates.deadline_rt_rph = normalizeDeadlineInput(cleanUpdates.deadline_rt_rph);
  }
  const {data, error} = await supabase
    .from(SB_TABLES.mapel)
    .update(cleanUpdates)
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    if (isMissingColumnError(error.message)) {
      const msgLower = error.message.toLowerCase();
      if (msgLower.includes('tanggal_ujian') || msgLower.includes('deadline_rt_rph')) {
        if (
          (cleanUpdates.tanggal_ujian !== undefined && cleanUpdates.tanggal_ujian !== '') ||
          (cleanUpdates.deadline_rt_rph !== undefined && cleanUpdates.deadline_rt_rph !== '')
        ) {
          throw new Error(
            'Kolom jadwal ujian & deadline mapel belum ada di database. Silakan jalankan supabase/migrations/20261212_deadline_dan_akses.sql di Supabase SQL Editor.'
          );
        }
      }
      if (
        msgLower.includes('nama_rapor') &&
        cleanUpdates.nama_rapor !== undefined &&
        cleanUpdates.nama_rapor !== ''
      ) {
        throw new Error(
          'Kolom nama_rapor belum ada di database. Silakan jalankan supabase/migrations/20261210_mapel_nama_rapor.sql di Supabase SQL Editor.'
        );
      }
      const {
        nama_rapor: _ignoredRapor,
        tanggal_ujian: _ignoredTgl,
        deadline_rt_rph: _ignoredDl,
        ...restUpdates
      } = cleanUpdates;
      const fallback = await supabase
        .from(SB_TABLES.mapel)
        .update(restUpdates)
        .eq('id', id)
        .select(MAPEL_BASE_COLS)
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return normalizeMapelRow(fallback.data as Partial<MapelItem> & {id: string; nama: string});
    }
    throw new Error(error.message);
  }
  return normalizeMapelRow(data as Partial<MapelItem> & {id: string; nama: string});
}

export async function dbDeleteOrArchiveMapel(id: string): Promise<{archived?: boolean; deleted?: boolean}> {
  const supabase = requireSupabase();
  const {count} = await supabase
    .from(SB_TABLES.nilai)
    .select('id', {count: 'exact', head: true})
    .eq('mapel_id', id);
  if ((count ?? 0) > 0) {
    const {error} = await supabase.from(SB_TABLES.mapel).update({aktif: false}).eq('id', id);
    if (error) throw new Error(error.message);
    return {archived: true};
  }
  const {error} = await supabase.from(SB_TABLES.mapel).delete().eq('id', id);
  if (error) throw new Error(error.message);
  return {deleted: true};
}

export async function dbReorderMapel(orderedIds: string[]): Promise<void> {
  const supabase = requireSupabase();
  const uniqueIds = Array.from(new Set(orderedIds.map((id) => id.trim()).filter(Boolean)));
  await Promise.all(
    uniqueIds.map(async (id, idx) => {
      const {error} = await supabase
        .from(SB_TABLES.mapel)
        .update({urutan: idx + 1})
        .eq('id', id);
      if (error) throw new Error(error.message);
    })
  );
}

const PROFILE_BASE_COLS =
  'id, nama, role, kelas_wali, nomor_wa, pin_hash, gagal_login, terkunci, aktif';
const PROFILE_NIP_COLS =
  'id, nama, nip, role, kelas_wali, nomor_wa, pin_hash, gagal_login, terkunci, aktif';
const PROFILE_FULL_COLS =
  'id, nama, nip, role, kelas_wali, nomor_wa, pin_hash, gagal_login, terkunci, aktif, akses_override';
const PROFILE_PUBLIC_BASE_COLS =
  'id, nama, role, kelas_wali, nomor_wa, gagal_login, terkunci, aktif';
const PROFILE_PUBLIC_NIP_COLS =
  'id, nama, nip, role, kelas_wali, nomor_wa, gagal_login, terkunci, aktif';
const PROFILE_PUBLIC_FULL_COLS =
  'id, nama, nip, role, kelas_wali, nomor_wa, gagal_login, terkunci, aktif, akses_override';

function normalizeDbProfileRow(
  row: Partial<DbProfileRow> & {id: string; nama: string; role: UserRole}
): DbProfileRow {
  return {
    id: row.id,
    nama: row.nama,
    nip: String(row.nip ?? '').trim(),
    role: row.role,
    kelas_wali: row.kelas_wali ?? null,
    nomor_wa: row.nomor_wa ?? '',
    pin_hash: row.pin_hash ?? '',
    gagal_login: Number(row.gagal_login ?? 0),
    terkunci: Boolean(row.terkunci),
    aktif: Boolean(row.aktif ?? true),
    akses_override: normalizeAccountOverride(row.akses_override),
  };
}

function normalizePublicProfileRow(
  row: Partial<ProfilePublic> & {id: string; nama: string; role: UserRole}
): ProfilePublic {
  return {
    id: row.id,
    nama: row.nama,
    nip: String(row.nip ?? '').trim(),
    role: row.role,
    kelas_wali: row.kelas_wali ?? null,
    nomor_wa: row.nomor_wa ?? '',
    gagal_login: Number(row.gagal_login ?? 0),
    terkunci: Boolean(row.terkunci),
    aktif: Boolean(row.aktif ?? true),
    akses_override: normalizeAccountOverride(row.akses_override),
  };
}

export async function dbListProfilesWithMeta(activeOnly = false): Promise<{
  rows: DbProfileRow[];
  migration_required: boolean;
  override_migration_required: boolean;
}> {
  const supabase = requireSupabase();
  try {
    const rows = await fetchAllSupabaseRows<DbProfileRow>((from, to) => {
      let q = supabase.from(SB_TABLES.profiles).select(PROFILE_FULL_COLS);
      if (activeOnly) q = q.eq('aktif', true);
      return q
        .order('role', {ascending: true})
        .order('nama', {ascending: true})
        .range(from, to);
    });
    return {
      rows: rows.map((r) => normalizeDbProfileRow(r)),
      migration_required: false,
      override_migration_required: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isMissingColumnError(msg)) {
      try {
        const nipRows = await fetchAllSupabaseRows<DbProfileRow>((from, to) => {
          let q = supabase.from(SB_TABLES.profiles).select(PROFILE_NIP_COLS);
          if (activeOnly) q = q.eq('aktif', true);
          return q
            .order('role', {ascending: true})
            .order('nama', {ascending: true})
            .range(from, to);
        });
        return {
          rows: nipRows.map((r) => normalizeDbProfileRow(r)),
          migration_required: false,
          override_migration_required: true,
        };
      } catch (innerErr) {
        const innerMsg = innerErr instanceof Error ? innerErr.message : '';
        if (!isMissingColumnError(innerMsg)) throw innerErr;
      }

      const rows = await fetchAllSupabaseRows<DbProfileRow>((from, to) => {
        let q = supabase.from(SB_TABLES.profiles).select(PROFILE_BASE_COLS);
        if (activeOnly) q = q.eq('aktif', true);
        return q
          .order('role', {ascending: true})
          .order('nama', {ascending: true})
          .range(from, to);
      });
      return {
        rows: rows.map((r) => normalizeDbProfileRow(r)),
        migration_required: true,
        override_migration_required: true,
      };
    }
    throw err;
  }
}

export async function dbListProfiles(activeOnly = false): Promise<DbProfileRow[]> {
  const {rows} = await dbListProfilesWithMeta(activeOnly);
  return rows;
}

export async function dbFindProfileById(id: string): Promise<DbProfileRow | null> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .select(PROFILE_FULL_COLS)
    .eq('id', id)
    .maybeSingle();
  if (error) {
    if (isMissingColumnError(error.message)) {
      const nipFallback = await supabase
        .from(SB_TABLES.profiles)
        .select(PROFILE_NIP_COLS)
        .eq('id', id)
        .maybeSingle();
      if (!nipFallback.error) {
        return nipFallback.data ? normalizeDbProfileRow(nipFallback.data as DbProfileRow) : null;
      }
      const fallback = await supabase
        .from(SB_TABLES.profiles)
        .select(PROFILE_BASE_COLS)
        .eq('id', id)
        .maybeSingle();
      if (fallback.error) throw new Error(fallback.error.message);
      return fallback.data ? normalizeDbProfileRow(fallback.data as DbProfileRow) : null;
    }
    throw new Error(error.message);
  }
  return data ? normalizeDbProfileRow(data as DbProfileRow) : null;
}

export async function dbFindProfileByIdCached(id: string): Promise<DbProfileRow | null> {
  const now = Date.now();
  const cached = profileCache.get(id);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  const row = await dbFindProfileById(id);
  profileCache.set(id, {
    data: row,
    expiresAt: Date.now() + PROFILE_CACHE_TTL_MS,
  });
  return row;
}

export async function dbCreateProfile(payload: {
  nama: string;
  nip?: string;
  role: UserRole;
  kelas_wali: string | null;
  nomor_wa: string;
  pin_hash: string;
}): Promise<ProfilePublic> {
  const supabase = requireSupabase();
  const cleanNip = typeof payload.nip === 'string' ? payload.nip.trim() : '';
  const insertRow: Record<string, unknown> = {
    nama: payload.nama,
    role: payload.role,
    kelas_wali: payload.kelas_wali,
    nomor_wa: payload.nomor_wa,
    pin_hash: payload.pin_hash,
    gagal_login: 0,
    terkunci: false,
    aktif: true,
  };
  if (payload.nip !== undefined) {
    insertRow.nip = cleanNip;
  }
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .insert(insertRow)
    .select(PROFILE_PUBLIC_FULL_COLS)
    .single();
  if (error) {
    if (isMissingColumnError(error.message)) {
      if (error.message.toLowerCase().includes('akses_override')) {
        const nipFallback = await supabase
          .from(SB_TABLES.profiles)
          .insert(insertRow)
          .select(PROFILE_PUBLIC_NIP_COLS)
          .single();
        if (!nipFallback.error) {
          return normalizePublicProfileRow(nipFallback.data as ProfilePublic);
        }
      }
      if (cleanNip && error.message.toLowerCase().includes('nip')) {
        throw new Error(
          'Kolom nip belum ada di database. Silakan jalankan supabase/migrations/20261210_profile_nip.sql di Supabase SQL Editor.'
        );
      }
      const fallback = await supabase
        .from(SB_TABLES.profiles)
        .insert({
          nama: payload.nama,
          role: payload.role,
          kelas_wali: payload.kelas_wali,
          nomor_wa: payload.nomor_wa,
          pin_hash: payload.pin_hash,
          gagal_login: 0,
          terkunci: false,
          aktif: true,
        })
        .select(PROFILE_PUBLIC_BASE_COLS)
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return normalizePublicProfileRow(fallback.data as ProfilePublic);
    }
    throw new Error(error.message);
  }
  return normalizePublicProfileRow(data as ProfilePublic);
}

export async function dbUpdateProfile(
  id: string,
  updates: Partial<DbProfileRow>
): Promise<ProfilePublic> {
  const supabase = requireSupabase();
  const cleanUpdates: Partial<DbProfileRow> = {...updates};
  if (cleanUpdates.nip !== undefined) {
    cleanUpdates.nip = cleanUpdates.nip.trim();
  }
  if (cleanUpdates.akses_override !== undefined) {
    cleanUpdates.akses_override = normalizeAccountOverride(cleanUpdates.akses_override);
  }
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .update(cleanUpdates)
    .eq('id', id)
    .select(PROFILE_PUBLIC_FULL_COLS)
    .single();
  if (error) {
    if (isMissingColumnError(error.message)) {
      const msgLower = error.message.toLowerCase();
      if (msgLower.includes('akses_override')) {
        if (
          cleanUpdates.akses_override &&
          Object.keys(cleanUpdates.akses_override).length > 0
        ) {
          throw new Error(
            'Kolom akses_override belum ada di database. Silakan jalankan supabase/migrations/20261212_deadline_dan_akses.sql di Supabase SQL Editor.'
          );
        }
        const {akses_override: _ignoredOv, ...withoutOv} = cleanUpdates;
        const nipFallback = await supabase
          .from(SB_TABLES.profiles)
          .update(withoutOv)
          .eq('id', id)
          .select(PROFILE_PUBLIC_NIP_COLS)
          .single();
        if (!nipFallback.error) {
          invalidateProfileCache(id);
          return normalizePublicProfileRow(nipFallback.data as ProfilePublic);
        }
      }
      if (cleanUpdates.nip !== undefined && cleanUpdates.nip !== '' && msgLower.includes('nip')) {
        throw new Error(
          'Kolom nip belum ada di database. Silakan jalankan supabase/migrations/20261210_profile_nip.sql di Supabase SQL Editor.'
        );
      }
      const {nip: _ignored, akses_override: _ignoredOv2, ...restUpdates} = cleanUpdates;
      const fallback = await supabase
        .from(SB_TABLES.profiles)
        .update(restUpdates)
        .eq('id', id)
        .select(PROFILE_PUBLIC_BASE_COLS)
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      invalidateProfileCache(id);
      return normalizePublicProfileRow(fallback.data as ProfilePublic);
    }
    throw new Error(error.message);
  }
  invalidateProfileCache(id);
  return normalizePublicProfileRow(data as ProfilePublic);
}

export async function dbDeleteProfile(id: string): Promise<{deleted: boolean}> {
  const supabase = requireSupabase();
  const {error} = await supabase.from(SB_TABLES.profiles).delete().eq('id', id);
  if (error) throw new Error(error.message);
  invalidateProfileCache(id);
  return {deleted: true};
}

export async function dbListSiswa(kelas?: string, activeOnly = true): Promise<DbSiswaRow[]> {
  const supabase = requireSupabase();
  return fetchAllSupabaseRows<DbSiswaRow>((from, to) => {
    let q = supabase.from(SB_TABLES.siswa).select('id, nama, kelas, aktif');
    if (activeOnly) q = q.eq('aktif', true);
    if (kelas) q = q.eq('kelas', kelas);
    return q
      .order('kelas', {ascending: true})
      .order('nama', {ascending: true})
      .range(from, to);
  });
}

export async function dbListSiswaByKelasList(
  kelasList: string[],
  activeOnly = true
): Promise<DbSiswaRow[]> {
  const uniqueKelas = Array.from(new Set(kelasList.map((k) => k.trim()).filter(Boolean)));
  if (uniqueKelas.length === 0) return [];
  if (uniqueKelas.length === 1) {
    return dbListSiswa(uniqueKelas[0], activeOnly);
  }
  const supabase = requireSupabase();
  return fetchAllSupabaseRows<DbSiswaRow>((from, to) => {
    let q = supabase.from(SB_TABLES.siswa).select('id, nama, kelas, aktif').in('kelas', uniqueKelas);
    if (activeOnly) q = q.eq('aktif', true);
    return q
      .order('kelas', {ascending: true})
      .order('nama', {ascending: true})
      .range(from, to);
  });
}

const SISWA_IDENTITAS_COLS =
  'id, nama, kelas, aktif, nis, nisn, jenis_kelamin, tempat_lahir, tanggal_lahir, agama, status_keluarga, anak_ke, alamat, sekolah_asal, diterima_kelas, diterima_tanggal, nama_ayah, nama_ibu, pekerjaan_ayah, pekerjaan_ibu';

function normalizeSiswaIdentitasRow(row: Partial<SiswaIdentitas> & DbSiswaRow): SiswaIdentitas {
  return {
    id: row.id,
    nama: row.nama,
    kelas: row.kelas,
    aktif: row.aktif,
    nis: row.nis ?? '',
    nisn: row.nisn ?? '',
    jenis_kelamin: row.jenis_kelamin ?? '',
    tempat_lahir: row.tempat_lahir ?? '',
    tanggal_lahir: row.tanggal_lahir ?? '',
    agama: row.agama ?? 'Islam',
    status_keluarga: row.status_keluarga ?? '',
    anak_ke: row.anak_ke ?? '',
    alamat: row.alamat ?? '',
    sekolah_asal: row.sekolah_asal ?? '',
    diterima_kelas: row.diterima_kelas ?? '',
    diterima_tanggal: row.diterima_tanggal ?? '',
    nama_ayah: row.nama_ayah ?? '',
    nama_ibu: row.nama_ibu ?? '',
    pekerjaan_ayah: row.pekerjaan_ayah ?? '',
    pekerjaan_ibu: row.pekerjaan_ibu ?? '',
  };
}

export async function dbListSiswaIdentitas(
  kelas?: string,
  activeOnly = true
): Promise<{rows: SiswaIdentitas[]; migration_required: boolean}> {
  const supabase = requireSupabase();
  try {
    const rows = await fetchAllSupabaseRows<SiswaIdentitas>((from, to) => {
      let q = supabase.from(SB_TABLES.siswa).select(SISWA_IDENTITAS_COLS);
      if (activeOnly) q = q.eq('aktif', true);
      if (kelas) q = q.eq('kelas', kelas);
      return q
        .order('kelas', {ascending: true})
        .order('nama', {ascending: true})
        .range(from, to);
    });
    return {
      rows: rows.map((r) => normalizeSiswaIdentitasRow(r)),
      migration_required: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isMissingColumnError(msg)) {
      const basic = await dbListSiswa(kelas, activeOnly);
      return {
        rows: basic.map((r) => normalizeSiswaIdentitasRow(r)),
        migration_required: true,
      };
    }
    throw err;
  }
}

export async function dbUpdateSiswaIdentitas(
  id: string,
  updates: Partial<Omit<SiswaIdentitas, 'id' | 'aktif'>>
): Promise<SiswaIdentitas> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.siswa)
    .update(updates)
    .eq('id', id)
    .select(SISWA_IDENTITAS_COLS)
    .single();
  if (error) {
    if (isMissingColumnError(error.message)) {
      throw new Error(
        'Kolom identitas rapor siswa belum ada di database. Jalankan pembaruan supabase/schema.sql di Supabase SQL Editor.'
      );
    }
    throw new Error(error.message);
  }
  return normalizeSiswaIdentitasRow(data as SiswaIdentitas);
}

export async function dbBatchUpsertSiswaIdentitas(
  items: Array<
    {id?: string; nama: string; kelas: string} & Partial<
      Omit<SiswaIdentitas, 'id' | 'nama' | 'kelas' | 'aktif'>
    >
  >
): Promise<SiswaIdentitas[]> {
  if (items.length === 0) return [];
  const supabase = requireSupabase();
  const results: SiswaIdentitas[] = [];

  const toUpdateById = items.filter((it): it is typeof it & {id: string} => Boolean(it.id));
  const toUpsertByKey = items.filter((it) => !it.id);

  const UPDATE_BATCH = 25;
  for (let i = 0; i < toUpdateById.length; i += UPDATE_BATCH) {
    const batch = toUpdateById.slice(i, i + UPDATE_BATCH);
    const updatedRows = await Promise.all(
      batch.map(async (it) => {
        const {id, ...fields} = it;
        const {data, error} = await supabase
          .from(SB_TABLES.siswa)
          .update({...fields, aktif: true})
          .eq('id', id)
          .select(SISWA_IDENTITAS_COLS)
          .single();
        if (error) {
          if (isMissingColumnError(error.message)) {
            throw new Error(
              'Kolom identitas rapor siswa belum ada di database. Jalankan pembaruan supabase/schema.sql di Supabase SQL Editor.'
            );
          }
          throw new Error(error.message);
        }
        return normalizeSiswaIdentitasRow(data as SiswaIdentitas);
      })
    );
    results.push(...updatedRows);
  }

  const CHUNK_SIZE = 200;
  for (let i = 0; i < toUpsertByKey.length; i += CHUNK_SIZE) {
    const chunk = toUpsertByKey.slice(i, i + CHUNK_SIZE).map((it) => {
      const {id: _ignored, ...rest} = it;
      return {
        ...rest,
        aktif: true,
      };
    });
    const {data, error} = await supabase
      .from(SB_TABLES.siswa)
      .upsert(chunk, {onConflict: 'kelas,nama'})
      .select(SISWA_IDENTITAS_COLS);
    if (error) {
      if (isMissingColumnError(error.message)) {
        throw new Error(
          'Kolom identitas rapor siswa belum ada di database. Jalankan pembaruan supabase/schema.sql di Supabase SQL Editor.'
        );
      }
      throw new Error(error.message);
    }
    if (data) {
      results.push(...(data as SiswaIdentitas[]).map((r) => normalizeSiswaIdentitasRow(r)));
    }
  }
  return results;
}

export async function dbFindSiswaById(id: string): Promise<DbSiswaRow | null> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.siswa)
    .select('id, nama, kelas, aktif')
    .eq('id', id)
    .eq('aktif', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as DbSiswaRow) || null;
}

export async function dbInsertSiswa(
  nama: string,
  kelas: string,
  nisn?: string
): Promise<DbSiswaRow> {
  const supabase = requireSupabase();
  const cleanNisn = (nisn || '').trim();
  const payload: {nama: string; kelas: string; aktif: boolean; nisn?: string} = cleanNisn
    ? {nama, kelas, nisn: cleanNisn, aktif: true}
    : {nama, kelas, aktif: true};
  const {data, error} = await supabase
    .from(SB_TABLES.siswa)
    .insert(payload)
    .select('id, nama, kelas, aktif')
    .single();
  if (error) {
    if (cleanNisn && isMissingColumnError(error.message)) {
      const fallback = await supabase
        .from(SB_TABLES.siswa)
        .insert({nama, kelas, aktif: true})
        .select('id, nama, kelas, aktif')
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return fallback.data as DbSiswaRow;
    }
    throw new Error(error.message);
  }
  return data as DbSiswaRow;
}

export async function dbBatchInsertSiswa(
  items: Array<{nama: string; kelas: string; nisn?: string}>
): Promise<DbSiswaRow[]> {
  if (items.length === 0) return [];
  const supabase = requireSupabase();
  const results: DbSiswaRow[] = [];
  const CHUNK_SIZE = 300;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const slice = items.slice(i, i + CHUNK_SIZE);
    const hasNisn = slice.some((it) => Boolean(it.nisn?.trim()));
    const chunk: Array<{nama: string; kelas: string; aktif: boolean; nisn?: string}> = slice.map(
      (it) =>
        hasNisn && it.nisn?.trim()
          ? {nama: it.nama, kelas: it.kelas, nisn: it.nisn.trim(), aktif: true}
          : {nama: it.nama, kelas: it.kelas, aktif: true}
    );
    const {data, error} = await supabase
      .from(SB_TABLES.siswa)
      .upsert(chunk, {onConflict: 'kelas,nama'})
      .select('id, nama, kelas, aktif');
    if (error) {
      if (hasNisn && isMissingColumnError(error.message)) {
        const fallbackChunk = slice.map((it) => ({
          nama: it.nama,
          kelas: it.kelas,
          aktif: true,
        }));
        const fallback = await supabase
          .from(SB_TABLES.siswa)
          .upsert(fallbackChunk, {onConflict: 'kelas,nama'})
          .select('id, nama, kelas, aktif');
        if (fallback.error) throw new Error(fallback.error.message);
        if (fallback.data) results.push(...(fallback.data as DbSiswaRow[]));
        continue;
      }
      throw new Error(error.message);
    }
    if (data) results.push(...(data as DbSiswaRow[]));
  }
  return results;
}

export async function dbUpdateSiswa(
  id: string,
  updates: Partial<Pick<DbSiswaRow, 'nama' | 'kelas' | 'aktif'>> & {nisn?: string}
): Promise<DbSiswaRow> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.siswa)
    .update(updates)
    .eq('id', id)
    .select('id, nama, kelas, aktif')
    .single();
  if (error) {
    if (updates.nisn !== undefined && isMissingColumnError(error.message)) {
      const {nisn: _ignored, ...fallbackUpdates} = updates;
      if (Object.keys(fallbackUpdates).length === 0) {
        throw new Error(
          'Kolom NISN belum ada di database. Jalankan pembaruan supabase/schema.sql di Supabase SQL Editor.'
        );
      }
      const fallback = await supabase
        .from(SB_TABLES.siswa)
        .update(fallbackUpdates)
        .eq('id', id)
        .select('id, nama, kelas, aktif')
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return fallback.data as DbSiswaRow;
    }
    throw new Error(error.message);
  }
  return data as DbSiswaRow;
}

export async function dbReactivateSiswaByIds(siswaIds: string[]): Promise<void> {
  if (siswaIds.length === 0) return;
  const supabase = requireSupabase();
  const CHUNK_SIZE = 200;
  for (let i = 0; i < siswaIds.length; i += CHUNK_SIZE) {
    const slice = siswaIds.slice(i, i + CHUNK_SIZE);
    const {error} = await supabase
      .from(SB_TABLES.siswa)
      .update({aktif: true})
      .in('id', slice);
    if (error) throw new Error(error.message);
  }
}

export async function dbDeleteOrArchiveSiswa(
  id: string
): Promise<{archived?: boolean; deleted?: boolean}> {
  const supabase = requireSupabase();
  const {count} = await supabase
    .from(SB_TABLES.nilai)
    .select('id', {count: 'exact', head: true})
    .eq('siswa_id', id);
  if ((count ?? 0) > 0) {
    const {error} = await supabase.from(SB_TABLES.siswa).update({aktif: false}).eq('id', id);
    if (error) throw new Error(error.message);
    return {archived: true};
  }
  const {error} = await supabase.from(SB_TABLES.siswa).delete().eq('id', id);
  if (error) throw new Error(error.message);
  return {deleted: true};
}

export async function dbListGuruMapel(guruId?: string): Promise<DbGuruMapelRow[]> {
  const supabase = requireSupabase();
  return fetchAllSupabaseRows<DbGuruMapelRow>((from, to) => {
    let q = supabase.from(SB_TABLES.guru_mapel).select('id, guru_id, kelas, mapel_id');
    if (guruId) q = q.eq('guru_id', guruId);
    return q.order('kelas', {ascending: true}).range(from, to);
  });
}

export async function dbListMappingsWithNames(): Promise<GuruMapelMapping[]> {
  const [gmRows, profiles, mapels] = await Promise.all([
    dbListGuruMapel(),
    dbListProfiles(false),
    dbListMapel(false),
  ]);
  const pMap = new Map(profiles.map((p) => [p.id, p.nama]));
  const mMap = new Map(mapels.map((m) => [m.id, m.nama]));
  return gmRows.map((row) => ({
    id: row.id,
    guru_id: row.guru_id,
    guru_nama: pMap.get(row.guru_id) || 'Guru',
    kelas: row.kelas,
    mapel_id: row.mapel_id,
    mapel_nama: mMap.get(row.mapel_id) || 'Mapel',
  }));
}

export async function dbUpsertGuruMapel(
  guruId: string,
  kelas: string,
  mapelId: string
): Promise<DbGuruMapelRow> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.guru_mapel)
    .upsert({guru_id: guruId, kelas, mapel_id: mapelId}, {onConflict: 'guru_id,kelas,mapel_id'})
    .select('id, guru_id, kelas, mapel_id')
    .single();
  if (error) throw new Error(error.message);
  return data as DbGuruMapelRow;
}

export async function dbUpdateGuruMapel(
  id: string,
  updates: {guru_id: string; kelas: string; mapel_id: string}
): Promise<DbGuruMapelRow> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.guru_mapel)
    .update(updates)
    .eq('id', id)
    .select('id, guru_id, kelas, mapel_id')
    .single();
  if (error) throw new Error(error.message);
  return data as DbGuruMapelRow;
}

export async function dbDeleteGuruMapel(id: string): Promise<void> {
  const supabase = requireSupabase();
  const {error} = await supabase.from(SB_TABLES.guru_mapel).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function dbClearAllGuruMapel(): Promise<void> {
  const supabase = requireSupabase();
  await supabase.from(SB_TABLES.guru_mapel).delete().neq('id', '00000000-0000-0000-0000-000000000000');
}

export async function dbListNilai(filter?: {
  mapelId?: string;
  siswaIds?: string[];
}): Promise<DbNilaiRow[]> {
  const supabase = requireSupabase();
  const selectCols = 'id, siswa_id, mapel_id, sas, rt, rph, diubah_pada, diubah_oleh';

  if (filter?.siswaIds) {
    if (filter.siswaIds.length === 0) return [];
    const results: DbNilaiRow[] = [];
    const ID_CHUNK_SIZE = 200;
    for (let i = 0; i < filter.siswaIds.length; i += ID_CHUNK_SIZE) {
      const idChunk = filter.siswaIds.slice(i, i + ID_CHUNK_SIZE);
      const chunkRows = await fetchAllSupabaseRows<DbNilaiRow>((from, to) => {
        let q = supabase.from(SB_TABLES.nilai).select(selectCols).in('siswa_id', idChunk);
        if (filter.mapelId) q = q.eq('mapel_id', filter.mapelId);
        return q.order('id', {ascending: true}).range(from, to);
      });
      results.push(...chunkRows);
    }
    return results;
  }

  return fetchAllSupabaseRows<DbNilaiRow>((from, to) => {
    let q = supabase.from(SB_TABLES.nilai).select(selectCols);
    if (filter?.mapelId) q = q.eq('mapel_id', filter.mapelId);
    return q.order('id', {ascending: true}).range(from, to);
  });
}

export async function dbGetNilaiOne(siswaId: string, mapelId: string): Promise<DbNilaiRow | null> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.nilai)
    .select('id, siswa_id, mapel_id, sas, rt, rph, diubah_pada, diubah_oleh')
    .eq('siswa_id', siswaId)
    .eq('mapel_id', mapelId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as DbNilaiRow) || null;
}

export async function dbUpsertNilai(payload: {
  siswa_id: string;
  mapel_id: string;
  sas: number | null;
  rt: number | null;
  rph: number | null;
  diubah_pada: string;
  diubah_oleh: string | null;
}): Promise<void> {
  const supabase = requireSupabase();
  const {error} = await supabase.from(SB_TABLES.nilai).upsert(payload, {onConflict: 'siswa_id,mapel_id'});
  if (error) throw new Error(error.message);
}

export async function dbBatchUpsertNilai(
  payloads: Array<{
    siswa_id: string;
    mapel_id: string;
    sas: number | null;
    rt: number | null;
    rph: number | null;
    diubah_pada: string;
    diubah_oleh: string | null;
  }>
): Promise<void> {
  if (payloads.length === 0) return;
  const supabase = requireSupabase();
  const CHUNK_SIZE = 500;
  for (let i = 0; i < payloads.length; i += CHUNK_SIZE) {
    const chunk = payloads.slice(i, i + CHUNK_SIZE);
    const {error} = await supabase.from(SB_TABLES.nilai).upsert(chunk, {onConflict: 'siswa_id,mapel_id'});
    if (error) throw new Error(error.message);
  }
}

export async function dbInsertWaLog(
  entry: Omit<WahaLogItem, 'id' | 'dikirim_pada'> & {dikirim_oleh?: string | null}
): Promise<void> {
  const nowIso = new Date().toISOString();
  const supabase = requireSupabase();
  await supabase.from(SB_TABLES.wa_logs).insert({
    tipe: entry.tipe,
    penerima_id: entry.penerima_id,
    penerima_nama: entry.penerima_nama,
    nomor_wa: entry.nomor_wa,
    pesan: entry.pesan,
    status: entry.status,
    error_detail: entry.error_detail,
    dikirim_oleh: entry.dikirim_oleh || null,
    dikirim_pada: nowIso,
  });
}

export async function dbListWaLogs(): Promise<WahaLogItem[]> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.wa_logs)
    .select('id, tipe, penerima_id, penerima_nama, nomor_wa, pesan, status, error_detail, dikirim_pada')
    .order('dikirim_pada', {ascending: false})
    .limit(50);
  if (error) throw new Error(error.message);
  return (data || []) as WahaLogItem[];
}

// ================== FASE 3: DATA RAPOR NON-MAPEL (WALI KELAS) ==================

export async function dbGetRaporKelasBundle(siswaIds: string[]): Promise<{
  profil_lulusan: RaporProfilLulusanItem[];
  program_unggulan: RaporProgramItem[];
  ekskul: RaporEkskulItem[];
  catatan: RaporCatatanItem[];
  migration_required: boolean;
}> {
  if (siswaIds.length === 0) {
    return {
      profil_lulusan: [],
      program_unggulan: [],
      ekskul: [],
      catatan: [],
      migration_required: false,
    };
  }
  const supabase = requireSupabase();
  try {
    const [pRes, progResRaw, eksRes, catRes] = await Promise.all([
      supabase
        .from(SB_TABLES.rapor_profil_lulusan)
        .select('id, siswa_id, dimensi_kode, predikat, deskripsi, updated_at')
        .in('siswa_id', siswaIds)
        .order('dimensi_kode', {ascending: true}),
      supabase
        .from(SB_TABLES.rapor_program)
        .select(
          'id, siswa_id, kategori, program, kelas_program, nilai_angka, predikat, keterangan, updated_at'
        )
        .in('siswa_id', siswaIds),
      supabase
        .from(SB_TABLES.rapor_ekskul)
        .select('id, siswa_id, urutan, nama_ekskul, predikat, keterangan, updated_at')
        .in('siswa_id', siswaIds)
        .order('urutan', {ascending: true}),
      supabase
        .from(SB_TABLES.rapor_catatan)
        .select('id, siswa_id, sakit, izin, tanpa_keterangan, catatan_wali, updated_at')
        .in('siswa_id', siswaIds),
    ]);

    let progRes = progResRaw;
    if (progRes.error && isMissingColumnError(progRes.error.message)) {
      progRes = (await supabase
        .from(SB_TABLES.rapor_program)
        .select('id, siswa_id, kategori, program, kelas_program, predikat, keterangan, updated_at')
        .in('siswa_id', siswaIds)) as unknown as typeof progResRaw;
    }

    const firstError = pRes.error || progRes.error || eksRes.error || catRes.error;
    if (firstError) {
      if (isMissingRelationError(firstError.message)) {
        return {
          profil_lulusan: [],
          program_unggulan: [],
          ekskul: [],
          catatan: [],
          migration_required: true,
        };
      }
      throw new Error(firstError.message);
    }

    return {
      profil_lulusan: (pRes.data || []) as RaporProfilLulusanItem[],
      program_unggulan: (progRes.data || []) as RaporProgramItem[],
      ekskul: (eksRes.data || []) as RaporEkskulItem[],
      catatan: (catRes.data || []) as RaporCatatanItem[],
      migration_required: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isMissingRelationError(msg)) {
      return {
        profil_lulusan: [],
        program_unggulan: [],
        ekskul: [],
        catatan: [],
        migration_required: true,
      };
    }
    throw err;
  }
}

export async function dbSaveRaporSiswa(params: {
  siswaId: string;
  userId: string;
  profil_lulusan?: Array<{dimensi_kode: number; predikat: string; deskripsi: string}>;
  program_unggulan?: {
    utama: {
      program: 'Kitab Kuning' | 'Tahfizh';
      kelas_program: string;
      predikat: string;
      keterangan: string;
    } | null;
    kanvas?: {
      kelas_program: string;
      predikat: string;
      keterangan: string;
    } | null;
  };
  ekskul?: Array<{nama_ekskul: string; predikat: string; keterangan: string}>;
  catatan?: {sakit: number; izin: number; tanpa_keterangan: number; catatan_wali: string};
}): Promise<{
  profil_lulusan: RaporProfilLulusanItem[];
  program_unggulan: RaporProgramItem[];
  ekskul: RaporEkskulItem[];
  catatan: RaporCatatanItem | null;
}> {
  const supabase = requireSupabase();
  const nowIso = new Date().toISOString();
  const {siswaId, userId} = params;

  const throwIfMissingTable = (msg: string) => {
    if (isMissingRelationError(msg)) {
      throw new Error(
        'Tabel rapor (smf_rapor_*) belum dibuat di database. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
      );
    }
    throw new Error(msg);
  };

  if (params.profil_lulusan) {
    const nonEmpty = params.profil_lulusan.filter(
      (p) => p.dimensi_kode >= 1 && p.dimensi_kode <= 8 && (p.predikat.trim() || p.deskripsi.trim())
    );
    const keepCodes = nonEmpty.map((p) => p.dimensi_kode);
    if (keepCodes.length === 0) {
      const {error} = await supabase
        .from(SB_TABLES.rapor_profil_lulusan)
        .delete()
        .eq('siswa_id', siswaId);
      if (error) throwIfMissingTable(error.message);
    } else {
      const removeCodes = [1, 2, 3, 4, 5, 6, 7, 8].filter((c) => !keepCodes.includes(c));
      if (removeCodes.length > 0) {
        const {error} = await supabase
          .from(SB_TABLES.rapor_profil_lulusan)
          .delete()
          .eq('siswa_id', siswaId)
          .in('dimensi_kode', removeCodes);
        if (error) throwIfMissingTable(error.message);
      }
      const rows = nonEmpty.map((p) => ({
        siswa_id: siswaId,
        dimensi_kode: p.dimensi_kode,
        predikat: p.predikat.trim(),
        deskripsi: p.deskripsi.trim(),
        diubah_oleh: userId,
        updated_at: nowIso,
      }));
      const {error} = await supabase
        .from(SB_TABLES.rapor_profil_lulusan)
        .upsert(rows, {onConflict: 'siswa_id,dimensi_kode'});
      if (error) throwIfMissingTable(error.message);
    }
  }

  if (params.program_unggulan) {
    const {utama, kanvas} = params.program_unggulan;
    const upserts: Array<{
      siswa_id: string;
      kategori: 'utama' | 'kanvas';
      program: RaporProgramNama;
      kelas_program: string;
      predikat: string;
      keterangan: string;
      diubah_oleh: string;
      updated_at: string;
    }> = [];

    if (utama) {
      upserts.push({
        siswa_id: siswaId,
        kategori: 'utama',
        program: utama.program,
        kelas_program: utama.kelas_program.trim(),
        predikat: utama.predikat.trim(),
        keterangan: utama.keterangan.trim(),
        diubah_oleh: userId,
        updated_at: nowIso,
      });
    } else {
      const {error} = await supabase
        .from(SB_TABLES.rapor_program)
        .delete()
        .eq('siswa_id', siswaId)
        .eq('kategori', 'utama');
      if (error) throwIfMissingTable(error.message);
    }

    if (kanvas) {
      upserts.push({
        siswa_id: siswaId,
        kategori: 'kanvas',
        program: 'KANVAS',
        kelas_program: kanvas.kelas_program.trim(),
        predikat: kanvas.predikat.trim(),
        keterangan: kanvas.keterangan.trim(),
        diubah_oleh: userId,
        updated_at: nowIso,
      });
    } else if (kanvas === null) {
      const {error} = await supabase
        .from(SB_TABLES.rapor_program)
        .delete()
        .eq('siswa_id', siswaId)
        .eq('kategori', 'kanvas');
      if (error) throwIfMissingTable(error.message);
    }

    if (upserts.length > 0) {
      const {error} = await supabase
        .from(SB_TABLES.rapor_program)
        .upsert(upserts, {onConflict: 'siswa_id,kategori'});
      if (error) throwIfMissingTable(error.message);
    }
  }

  if (params.ekskul) {
    const {error: delErr} = await supabase
      .from(SB_TABLES.rapor_ekskul)
      .delete()
      .eq('siswa_id', siswaId);
    if (delErr) throwIfMissingTable(delErr.message);

    const validEkskul = params.ekskul
      .map((e) => ({
        nama_ekskul: e.nama_ekskul.trim(),
        predikat: e.predikat.trim(),
        keterangan: e.keterangan.trim(),
      }))
      .filter((e) => e.nama_ekskul.length > 0);

    if (validEkskul.length > 0) {
      const insertRows = validEkskul.map((e, idx) => ({
        siswa_id: siswaId,
        urutan: idx + 1,
        nama_ekskul: e.nama_ekskul,
        predikat: e.predikat,
        keterangan: e.keterangan,
        diubah_oleh: userId,
        updated_at: nowIso,
      }));
      const {error: insErr} = await supabase.from(SB_TABLES.rapor_ekskul).insert(insertRows);
      if (insErr) throwIfMissingTable(insErr.message);
    }
  }

  if (params.catatan) {
    const {error} = await supabase.from(SB_TABLES.rapor_catatan).upsert(
      {
        siswa_id: siswaId,
        sakit: Math.max(0, Math.round(params.catatan.sakit || 0)),
        izin: Math.max(0, Math.round(params.catatan.izin || 0)),
        tanpa_keterangan: Math.max(0, Math.round(params.catatan.tanpa_keterangan || 0)),
        catatan_wali: params.catatan.catatan_wali.trim(),
        diubah_oleh: userId,
        updated_at: nowIso,
      },
      {onConflict: 'siswa_id'}
    );
    if (error) throwIfMissingTable(error.message);
  }

  const bundle = await dbGetRaporKelasBundle([siswaId]);
  return {
    profil_lulusan: bundle.profil_lulusan,
    program_unggulan: bundle.program_unggulan,
    ekskul: bundle.ekskul,
    catatan: bundle.catatan[0] ?? null,
  };
}

export async function dbBatchSaveRaporAbsensiCatatan(
  rows: Array<{
    siswa_id: string;
    sakit: number;
    izin: number;
    tanpa_keterangan: number;
    catatan_wali: string;
  }>,
  userId: string
): Promise<void> {
  if (rows.length === 0) return;
  const supabase = requireSupabase();
  const nowIso = new Date().toISOString();
  const payload = rows.map((r) => ({
    siswa_id: r.siswa_id,
    sakit: Math.max(0, Math.round(r.sakit || 0)),
    izin: Math.max(0, Math.round(r.izin || 0)),
    tanpa_keterangan: Math.max(0, Math.round(r.tanpa_keterangan || 0)),
    catatan_wali: (r.catatan_wali || '').trim(),
    diubah_oleh: userId,
    updated_at: nowIso,
  }));
  const CHUNK_SIZE = 200;
  for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
    const {error} = await supabase
      .from(SB_TABLES.rapor_catatan)
      .upsert(payload.slice(i, i + CHUNK_SIZE), {onConflict: 'siswa_id'});
    if (error) {
      if (isMissingRelationError(error.message)) {
        throw new Error(
          'Tabel rapor (smf_rapor_*) belum dibuat di database. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
        );
      }
      throw new Error(error.message);
    }
  }
}

export async function dbListProgramKelas(activeOnly = true): Promise<{
  rows: ProgramKelasItem[];
  migration_required: boolean;
}> {
  const supabase = requireSupabase();
  let q = supabase
    .from(SB_TABLES.program_kelas)
    .select('id, program, nama, urutan, aktif');
  if (activeOnly) q = q.eq('aktif', true);
  const {data, error} = await q
    .order('program', {ascending: true})
    .order('urutan', {ascending: true})
    .order('nama', {ascending: true});
  if (error) {
    if (isMissingRelationError(error.message)) {
      return {rows: [], migration_required: true};
    }
    throw new Error(error.message);
  }
  return {rows: (data || []) as ProgramKelasItem[], migration_required: false};
}

export async function dbUpsertProgramKelas(
  program: RaporProgramNama,
  nama: string,
  urutan = 1
): Promise<ProgramKelasItem> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.program_kelas)
    .upsert({program, nama: nama.trim(), urutan, aktif: true}, {onConflict: 'program,nama'})
    .select('id, program, nama, urutan, aktif')
    .single();
  if (error) {
    if (isMissingRelationError(error.message)) {
      throw new Error(
        'Tabel smf_program_kelas belum dibuat. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
      );
    }
    throw new Error(error.message);
  }
  return data as ProgramKelasItem;
}

export async function dbBatchUpsertProgramKelas(
  items: Array<{program: RaporProgramNama; nama: string; urutan: number}>
): Promise<ProgramKelasItem[]> {
  if (items.length === 0) return [];
  const supabase = requireSupabase();
  const payload = items.map((it) => ({
    program: it.program,
    nama: it.nama.trim(),
    urutan: it.urutan,
    aktif: true,
  }));
  const {data, error} = await supabase
    .from(SB_TABLES.program_kelas)
    .upsert(payload, {onConflict: 'program,nama'})
    .select('id, program, nama, urutan, aktif');
  if (error) {
    if (isMissingRelationError(error.message)) {
      throw new Error(
        'Tabel smf_program_kelas belum dibuat. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
      );
    }
    throw new Error(error.message);
  }
  return (data || []) as ProgramKelasItem[];
}

export async function dbUpdateProgramKelas(
  id: string,
  updates: Partial<ProgramKelasItem>
): Promise<ProgramKelasItem> {
  const supabase = requireSupabase();
  let previousRow: {program: string; nama: string} | null = null;
  if (typeof updates.nama === 'string' && updates.nama.trim()) {
    const {data: prev} = await supabase
      .from(SB_TABLES.program_kelas)
      .select('program, nama')
      .eq('id', id)
      .maybeSingle();
    if (prev) previousRow = prev as {program: string; nama: string};
  }

  const {data, error} = await supabase
    .from(SB_TABLES.program_kelas)
    .update(updates)
    .eq('id', id)
    .select('id, program, nama, urutan, aktif')
    .single();
  if (error) throw new Error(error.message);

  const updated = data as ProgramKelasItem;
  if (previousRow && previousRow.nama !== updated.nama) {
    await supabase
      .from(SB_TABLES.rapor_program)
      .update({kelas_program: updated.nama})
      .eq('program', previousRow.program)
      .eq('kelas_program', previousRow.nama);
  }
  return updated;
}

export async function dbDeleteOrArchiveProgramKelas(
  id: string
): Promise<{archived?: boolean; deleted?: boolean}> {
  const supabase = requireSupabase();
  const {data: pkObj, error: findErr} = await supabase
    .from(SB_TABLES.program_kelas)
    .select('program, nama')
    .eq('id', id)
    .maybeSingle();
  if (findErr) throw new Error(findErr.message);
  if (!pkObj) throw new Error('Kelas program tidak ditemukan.');

  const {count} = await supabase
    .from(SB_TABLES.rapor_program)
    .select('id', {count: 'exact', head: true})
    .eq('program', pkObj.program)
    .eq('kelas_program', pkObj.nama);

  if ((count ?? 0) > 0) {
    const {error} = await supabase
      .from(SB_TABLES.program_kelas)
      .update({aktif: false})
      .eq('id', id);
    if (error) throw new Error(error.message);
    return {archived: true};
  }

  const {error} = await supabase.from(SB_TABLES.program_kelas).delete().eq('id', id);
  if (error) throw new Error(error.message);
  return {deleted: true};
}

export async function dbReorderProgramKelas(
  program: RaporProgramNama,
  orderedIds: string[]
): Promise<void> {
  const supabase = requireSupabase();
  const uniqueIds = Array.from(new Set(orderedIds.map((id) => id.trim()).filter(Boolean)));
  await Promise.all(
    uniqueIds.map(async (id, idx) => {
      const {error} = await supabase
        .from(SB_TABLES.program_kelas)
        .update({urutan: idx + 1})
        .eq('id', id)
        .eq('program', program);
      if (error) {
        if (isMissingRelationError(error.message)) {
          throw new Error(
            'Tabel smf_program_kelas belum dibuat. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
          );
        }
        throw new Error(error.message);
      }
    })
  );
}

export async function dbListAllRaporProgram(): Promise<{
  rows: RaporProgramItem[];
  migration_required: boolean;
}> {
  const supabase = requireSupabase();
  try {
    const rows = await fetchAllSupabaseRows<RaporProgramItem>((from, to) =>
      supabase
        .from(SB_TABLES.rapor_program)
        .select(
          'id, siswa_id, kategori, program, kelas_program, nilai_angka, predikat, keterangan, updated_at'
        )
        .order('siswa_id', {ascending: true})
        .range(from, to)
    );
    return {rows, migration_required: false};
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isMissingColumnError(msg)) {
      const rows = await fetchAllSupabaseRows<RaporProgramItem>((from, to) =>
        supabase
          .from(SB_TABLES.rapor_program)
          .select('id, siswa_id, kategori, program, kelas_program, predikat, keterangan, updated_at')
          .order('siswa_id', {ascending: true})
          .range(from, to)
      );
      return {rows, migration_required: false};
    }
    if (isMissingRelationError(msg)) {
      return {rows: [], migration_required: true};
    }
    throw err;
  }
}

export async function dbBatchUpsertRaporProgramMappings(
  rows: Array<{
    siswa_id: string;
    kategori: 'utama' | 'kanvas';
    program: RaporProgramNama;
    kelas_program: string;
    predikat?: string;
    keterangan?: string;
  }>,
  userId: string
): Promise<void> {
  if (rows.length === 0) return;
  const supabase = requireSupabase();
  const nowIso = new Date().toISOString();

  const siswaIds = Array.from(new Set(rows.map((r) => r.siswa_id)));
  const existingMap = new Map<string, RaporProgramItem>();
  const ID_CHUNK = 250;
  for (let i = 0; i < siswaIds.length; i += ID_CHUNK) {
    const slice = siswaIds.slice(i, i + ID_CHUNK);
    const {data, error} = await supabase
      .from(SB_TABLES.rapor_program)
      .select('id, siswa_id, kategori, program, kelas_program, predikat, keterangan')
      .in('siswa_id', slice);
    if (error) {
      if (isMissingRelationError(error.message)) {
        throw new Error(
          'Tabel rapor (smf_rapor_program) belum dibuat di database. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
        );
      }
      throw new Error(error.message);
    }
    for (const item of (data || []) as RaporProgramItem[]) {
      existingMap.set(`${item.siswa_id}|${item.kategori}`, item);
    }
  }

  const payload = rows.map((r) => {
    const prev = existingMap.get(`${r.siswa_id}|${r.kategori}`);
    const predikat =
      r.predikat !== undefined && r.predikat.trim() !== ''
        ? r.predikat.trim()
        : prev?.predikat || '';
    const keterangan =
      r.keterangan !== undefined && r.keterangan.trim() !== ''
        ? r.keterangan.trim()
        : prev?.keterangan || '';

    return {
      siswa_id: r.siswa_id,
      kategori: r.kategori,
      program: r.program,
      kelas_program: r.kelas_program.trim(),
      predikat,
      keterangan,
      diubah_oleh: userId,
      updated_at: nowIso,
    };
  });

  const UPSERT_CHUNK = 200;
  for (let i = 0; i < payload.length; i += UPSERT_CHUNK) {
    const {error} = await supabase
      .from(SB_TABLES.rapor_program)
      .upsert(payload.slice(i, i + UPSERT_CHUNK), {onConflict: 'siswa_id,kategori'});
    if (error) {
      if (isMissingRelationError(error.message)) {
        throw new Error(
          'Tabel rapor (smf_rapor_program) belum dibuat di database. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
        );
      }
      throw new Error(error.message);
    }
  }
}

export interface DbMentorKanvasRow {
  id: string;
  mentor_id: string;
  program_kelas_id: string;
}

const MENTOR_KANVAS_MIGRATION_HINT =
  'Tabel smf_mentor_kanvas belum dibuat di database. Jalankan supabase/migrations/20261209_mentor_kanvas.sql di Supabase SQL Editor.';

export async function dbListMentorKanvas(mentorId?: string): Promise<{
  rows: DbMentorKanvasRow[];
  migration_required: boolean;
}> {
  const supabase = requireSupabase();
  let q = supabase.from(SB_TABLES.mentor_kanvas).select('id, mentor_id, program_kelas_id');
  if (mentorId) q = q.eq('mentor_id', mentorId);
  const {data, error} = await q;
  if (error) {
    if (isMissingRelationError(error.message)) {
      return {rows: [], migration_required: true};
    }
    throw new Error(error.message);
  }
  return {rows: (data || []) as DbMentorKanvasRow[], migration_required: false};
}

export async function dbCreateMentorKanvas(
  mentorId: string,
  programKelasId: string
): Promise<DbMentorKanvasRow> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.mentor_kanvas)
    .upsert(
      {mentor_id: mentorId, program_kelas_id: programKelasId},
      {onConflict: 'mentor_id,program_kelas_id'}
    )
    .select('id, mentor_id, program_kelas_id')
    .single();
  if (error) {
    if (isMissingRelationError(error.message)) {
      throw new Error(MENTOR_KANVAS_MIGRATION_HINT);
    }
    throw new Error(error.message);
  }
  return data as DbMentorKanvasRow;
}

export async function dbDeleteMentorKanvas(id: string): Promise<void> {
  const supabase = requireSupabase();
  const {error} = await supabase.from(SB_TABLES.mentor_kanvas).delete().eq('id', id);
  if (error) {
    if (isMissingRelationError(error.message)) {
      throw new Error(MENTOR_KANVAS_MIGRATION_HINT);
    }
    throw new Error(error.message);
  }
}

export async function dbBatchSaveKanvasScores(params: {
  kelasProgram: string;
  rows: Array<{
    siswa_id: string;
    nilai_angka: number | null;
    predikat: string;
    keterangan: string;
  }>;
  userId: string;
}): Promise<void> {
  if (params.rows.length === 0) return;
  const supabase = requireSupabase();
  const nowIso = new Date().toISOString();

  const fullPayload = params.rows.map((r) => ({
    siswa_id: r.siswa_id,
    kategori: 'kanvas' as const,
    program: 'KANVAS' as const,
    kelas_program: params.kelasProgram,
    nilai_angka: r.nilai_angka,
    predikat: r.predikat.trim(),
    keterangan: r.keterangan.trim(),
    diubah_oleh: params.userId,
    updated_at: nowIso,
  }));

  const CHUNK_SIZE = 200;
  for (let i = 0; i < fullPayload.length; i += CHUNK_SIZE) {
    const slice = fullPayload.slice(i, i + CHUNK_SIZE);
    const {error} = await supabase
      .from(SB_TABLES.rapor_program)
      .upsert(slice, {onConflict: 'siswa_id,kategori'});
    if (error) {
      if (isMissingColumnError(error.message)) {
        const legacySlice = slice.map(({nilai_angka: _drop, ...rest}) => rest);
        const {error: legacyErr} = await supabase
          .from(SB_TABLES.rapor_program)
          .upsert(legacySlice, {onConflict: 'siswa_id,kategori'});
        if (legacyErr) throw new Error(legacyErr.message);
        continue;
      }
      if (isMissingRelationError(error.message)) {
        throw new Error(
          'Tabel rapor (smf_rapor_program) belum dibuat di database. Jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
        );
      }
      throw new Error(error.message);
    }
  }
}

// ================== FASE 2: TUJUAN PEMBELAJARAN (TP) & CAPAIAN KOMPETENSI MAPEL ==================

const FASE2_MIGRATION_HINT =
  'Tabel TP / Capaian Kompetensi belum dibuat di database. Jalankan supabase/migrations/20261209_rapor_fase2_tp.sql di Supabase SQL Editor.';

export async function dbListTujuanPembelajaran(params: {
  kelas: string;
  mapelId: string;
  activeOnly?: boolean;
}): Promise<{rows: TujuanPembelajaranItem[]; migration_required: boolean}> {
  const supabase = requireSupabase();
  let q = supabase
    .from(SB_TABLES.tujuan_pembelajaran)
    .select('id, kelas, mapel_id, urutan, deskripsi, aktif, created_at, updated_at')
    .eq('kelas', params.kelas)
    .eq('mapel_id', params.mapelId);
  if (params.activeOnly !== false) {
    q = q.eq('aktif', true);
  }
  const {data, error} = await q
    .order('urutan', {ascending: true})
    .order('created_at', {ascending: true});
  if (error) {
    if (isMissingRelationError(error.message)) {
      return {rows: [], migration_required: true};
    }
    throw new Error(error.message);
  }
  return {rows: (data || []) as TujuanPembelajaranItem[], migration_required: false};
}

export async function dbGetTujuanPembelajaranById(
  id: string
): Promise<TujuanPembelajaranItem | null> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.tujuan_pembelajaran)
    .select('id, kelas, mapel_id, urutan, deskripsi, aktif, created_at, updated_at')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    if (isMissingRelationError(error.message)) {
      throw new Error(FASE2_MIGRATION_HINT);
    }
    throw new Error(error.message);
  }
  return (data as TujuanPembelajaranItem) || null;
}

export async function dbListOtherKelasWithTp(
  mapelId: string,
  excludeKelas: string
): Promise<{rows: Array<{kelas: string; count: number}>; migration_required: boolean}> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.tujuan_pembelajaran)
    .select('kelas')
    .eq('mapel_id', mapelId)
    .eq('aktif', true)
    .neq('kelas', excludeKelas);
  if (error) {
    if (isMissingRelationError(error.message)) {
      return {rows: [], migration_required: true};
    }
    throw new Error(error.message);
  }
  const countMap = new Map<string, number>();
  for (const r of (data || []) as Array<{kelas: string}>) {
    countMap.set(r.kelas, (countMap.get(r.kelas) || 0) + 1);
  }
  const rows = Array.from(countMap.entries())
    .map(([kelas, count]) => ({kelas, count}))
    .sort((a, b) => a.kelas.localeCompare(b.kelas));
  return {rows, migration_required: false};
}

export async function dbCreateTujuanPembelajaran(params: {
  kelas: string;
  mapelId: string;
  deskripsi: string;
  urutan?: number;
  userId: string;
}): Promise<TujuanPembelajaranItem> {
  const supabase = requireSupabase();
  let nextUrutan = params.urutan;
  if (typeof nextUrutan !== 'number' || !Number.isFinite(nextUrutan)) {
    const existing = await dbListTujuanPembelajaran({
      kelas: params.kelas,
      mapelId: params.mapelId,
      activeOnly: false,
    });
    const maxUrutan = existing.rows.reduce((max, r) => Math.max(max, r.urutan), 0);
    nextUrutan = maxUrutan + 1;
  }

  const nowIso = new Date().toISOString();
  const {data, error} = await supabase
    .from(SB_TABLES.tujuan_pembelajaran)
    .insert({
      kelas: params.kelas,
      mapel_id: params.mapelId,
      urutan: Math.max(1, Math.round(nextUrutan)),
      deskripsi: params.deskripsi.trim(),
      aktif: true,
      dibuat_oleh: params.userId,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('id, kelas, mapel_id, urutan, deskripsi, aktif, created_at, updated_at')
    .single();
  if (error) {
    if (isMissingRelationError(error.message)) {
      throw new Error(FASE2_MIGRATION_HINT);
    }
    throw new Error(error.message);
  }
  return data as TujuanPembelajaranItem;
}

export async function dbUpdateTujuanPembelajaran(
  id: string,
  updates: {deskripsi?: string; urutan?: number; aktif?: boolean}
): Promise<TujuanPembelajaranItem> {
  const supabase = requireSupabase();
  const payload: Record<string, unknown> = {updated_at: new Date().toISOString()};
  if (updates.deskripsi !== undefined) payload.deskripsi = updates.deskripsi.trim();
  if (updates.urutan !== undefined) payload.urutan = Math.max(1, Math.round(updates.urutan));
  if (updates.aktif !== undefined) payload.aktif = updates.aktif;

  const {data, error} = await supabase
    .from(SB_TABLES.tujuan_pembelajaran)
    .update(payload)
    .eq('id', id)
    .select('id, kelas, mapel_id, urutan, deskripsi, aktif, created_at, updated_at')
    .single();
  if (error) {
    if (isMissingRelationError(error.message)) {
      throw new Error(FASE2_MIGRATION_HINT);
    }
    throw new Error(error.message);
  }
  return data as TujuanPembelajaranItem;
}

export async function dbDeleteOrArchiveTujuanPembelajaran(
  id: string
): Promise<{archived?: boolean; deleted?: boolean}> {
  const supabase = requireSupabase();
  const jsonIdFilter = JSON.stringify([id]);
  const [tercapaiRef, bimbinganRef] = await Promise.all([
    supabase
      .from(SB_TABLES.rapor_capaian_mapel)
      .select('id', {count: 'exact', head: true})
      .contains('tp_tercapai_ids', jsonIdFilter),
    supabase
      .from(SB_TABLES.rapor_capaian_mapel)
      .select('id', {count: 'exact', head: true})
      .contains('tp_bimbingan_ids', jsonIdFilter),
  ]);

  if (tercapaiRef.error || bimbinganRef.error) {
    const msg = (tercapaiRef.error || bimbinganRef.error)!.message;
    if (isMissingRelationError(msg)) {
      throw new Error(FASE2_MIGRATION_HINT);
    }
    throw new Error(msg);
  }

  const isUsed = (tercapaiRef.count ?? 0) > 0 || (bimbinganRef.count ?? 0) > 0;
  if (isUsed) {
    const {error} = await supabase
      .from(SB_TABLES.tujuan_pembelajaran)
      .update({aktif: false, updated_at: new Date().toISOString()})
      .eq('id', id);
    if (error) throw new Error(error.message);
    return {archived: true};
  }

  const {error} = await supabase.from(SB_TABLES.tujuan_pembelajaran).delete().eq('id', id);
  if (error) throw new Error(error.message);
  return {deleted: true};
}

export async function dbReorderTujuanPembelajaran(
  kelas: string,
  mapelId: string,
  orderedIds: string[]
): Promise<void> {
  const supabase = requireSupabase();
  const uniqueIds = Array.from(new Set(orderedIds.map((id) => id.trim()).filter(Boolean)));
  const nowIso = new Date().toISOString();
  await Promise.all(
    uniqueIds.map(async (id, idx) => {
      const {error} = await supabase
        .from(SB_TABLES.tujuan_pembelajaran)
        .update({urutan: idx + 1, updated_at: nowIso})
        .eq('id', id)
        .eq('kelas', kelas)
        .eq('mapel_id', mapelId);
      if (error) {
        if (isMissingRelationError(error.message)) {
          throw new Error(FASE2_MIGRATION_HINT);
        }
        throw new Error(error.message);
      }
    })
  );
}

export async function dbCopyTujuanPembelajaranFromKelas(params: {
  sourceKelas: string;
  targetKelas: string;
  mapelId: string;
  userId: string;
}): Promise<{copied: number; skipped: number; rows: TujuanPembelajaranItem[]}> {
  const supabase = requireSupabase();
  const [srcRes, dstRes] = await Promise.all([
    dbListTujuanPembelajaran({
      kelas: params.sourceKelas,
      mapelId: params.mapelId,
      activeOnly: true,
    }),
    dbListTujuanPembelajaran({
      kelas: params.targetKelas,
      mapelId: params.mapelId,
      activeOnly: true,
    }),
  ]);

  if (srcRes.migration_required || dstRes.migration_required) {
    throw new Error(FASE2_MIGRATION_HINT);
  }

  const existingSet = new Set(dstRes.rows.map((r) => r.deskripsi.trim().toLowerCase()));
  let maxUrutan = dstRes.rows.reduce((max, r) => Math.max(max, r.urutan), 0);
  const nowIso = new Date().toISOString();

  const toInsert: Array<{
    kelas: string;
    mapel_id: string;
    urutan: number;
    deskripsi: string;
    aktif: boolean;
    dibuat_oleh: string;
    created_at: string;
    updated_at: string;
  }> = [];
  let skipped = 0;

  for (const src of srcRes.rows) {
    const normalized = src.deskripsi.trim().toLowerCase();
    if (!normalized || existingSet.has(normalized)) {
      skipped++;
      continue;
    }
    existingSet.add(normalized);
    maxUrutan++;
    toInsert.push({
      kelas: params.targetKelas,
      mapel_id: params.mapelId,
      urutan: maxUrutan,
      deskripsi: src.deskripsi.trim(),
      aktif: true,
      dibuat_oleh: params.userId,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  if (toInsert.length === 0) {
    return {copied: 0, skipped, rows: []};
  }

  const {data, error} = await supabase
    .from(SB_TABLES.tujuan_pembelajaran)
    .insert(toInsert)
    .select('id, kelas, mapel_id, urutan, deskripsi, aktif, created_at, updated_at');
  if (error) throw new Error(error.message);
  return {
    copied: toInsert.length,
    skipped,
    rows: (data || []) as TujuanPembelajaranItem[],
  };
}

export async function dbListRaporCapaianMapel(params: {
  siswaIds: string[];
  mapelId?: string;
}): Promise<{rows: RaporCapaianMapelItem[]; migration_required: boolean}> {
  if (params.siswaIds.length === 0) {
    return {rows: [], migration_required: false};
  }
  const supabase = requireSupabase();
  const results: RaporCapaianMapelItem[] = [];
  const CHUNK_SIZE = 250;

  for (let i = 0; i < params.siswaIds.length; i += CHUNK_SIZE) {
    const slice = params.siswaIds.slice(i, i + CHUNK_SIZE);
    let q = supabase
      .from(SB_TABLES.rapor_capaian_mapel)
      .select('id, siswa_id, mapel_id, tp_tercapai_ids, tp_bimbingan_ids, deskripsi_capaian, updated_at')
      .in('siswa_id', slice);
    if (params.mapelId) {
      q = q.eq('mapel_id', params.mapelId);
    }
    const {data, error} = await q;
    if (error) {
      if (isMissingRelationError(error.message)) {
        return {rows: [], migration_required: true};
      }
      throw new Error(error.message);
    }
    for (const raw of data || []) {
      const r = raw as Record<string, unknown>;
      results.push({
        id: String(r.id || ''),
        siswa_id: String(r.siswa_id || ''),
        mapel_id: String(r.mapel_id || ''),
        tp_tercapai_ids: Array.isArray(r.tp_tercapai_ids)
          ? r.tp_tercapai_ids.map((id) => String(id))
          : [],
        tp_bimbingan_ids: Array.isArray(r.tp_bimbingan_ids)
          ? r.tp_bimbingan_ids.map((id) => String(id))
          : [],
        deskripsi_capaian: String(r.deskripsi_capaian || ''),
        updated_at: typeof r.updated_at === 'string' ? r.updated_at : undefined,
      });
    }
  }

  return {rows: results, migration_required: false};
}

export async function dbBatchSaveRaporCapaianMapel(params: {
  mapelId: string;
  rows: Array<{
    siswa_id: string;
    tp_tercapai_ids: string[];
    tp_bimbingan_ids: string[];
    deskripsi_capaian: string;
  }>;
  userId: string;
}): Promise<RaporCapaianMapelItem[]> {
  if (params.rows.length === 0) return [];
  const supabase = requireSupabase();
  const nowIso = new Date().toISOString();

  const payload = params.rows.map((r) => {
    const tercapaiSet = new Set(r.tp_tercapai_ids);
    const bimbinganClean = r.tp_bimbingan_ids.filter((id) => !tercapaiSet.has(id));
    return {
      siswa_id: r.siswa_id,
      mapel_id: params.mapelId,
      tp_tercapai_ids: Array.from(tercapaiSet),
      tp_bimbingan_ids: Array.from(new Set(bimbinganClean)),
      deskripsi_capaian: (r.deskripsi_capaian || '').trim(),
      diubah_oleh: params.userId,
      updated_at: nowIso,
    };
  });

  const saved: RaporCapaianMapelItem[] = [];
  const CHUNK_SIZE = 200;
  for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
    const {data, error} = await supabase
      .from(SB_TABLES.rapor_capaian_mapel)
      .upsert(payload.slice(i, i + CHUNK_SIZE), {onConflict: 'siswa_id,mapel_id'})
      .select('id, siswa_id, mapel_id, tp_tercapai_ids, tp_bimbingan_ids, deskripsi_capaian, updated_at');
    if (error) {
      if (isMissingRelationError(error.message)) {
        throw new Error(FASE2_MIGRATION_HINT);
      }
      throw new Error(error.message);
    }
    for (const raw of data || []) {
      const r = raw as Record<string, unknown>;
      saved.push({
        id: String(r.id || ''),
        siswa_id: String(r.siswa_id || ''),
        mapel_id: String(r.mapel_id || ''),
        tp_tercapai_ids: Array.isArray(r.tp_tercapai_ids)
          ? r.tp_tercapai_ids.map((id) => String(id))
          : [],
        tp_bimbingan_ids: Array.isArray(r.tp_bimbingan_ids)
          ? r.tp_bimbingan_ids.map((id) => String(id))
          : [],
        deskripsi_capaian: String(r.deskripsi_capaian || ''),
        updated_at: typeof r.updated_at === 'string' ? r.updated_at : undefined,
      });
    }
  }

  return saved;
}

export async function dbListAllTpSummary(): Promise<{
  counts: Map<string, number>;
  migration_required: boolean;
}> {
  const supabase = requireSupabase();
  try {
    const rows = await fetchAllSupabaseRows<{kelas: string; mapel_id: string}>((from, to) =>
      supabase
        .from(SB_TABLES.tujuan_pembelajaran)
        .select('kelas, mapel_id')
        .eq('aktif', true)
        .range(from, to)
    );
    const counts = new Map<string, number>();
    for (const r of rows) {
      const key = `${r.kelas}|${r.mapel_id}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return {counts, migration_required: false};
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isMissingRelationError(msg)) {
      return {counts: new Map(), migration_required: true};
    }
    throw err;
  }
}

export async function dbListCapaianSummary(params?: {
  siswaIds?: string[];
}): Promise<{
  rows: Array<{siswa_id: string; mapel_id: string; deskripsi_capaian: string}>;
  migration_required: boolean;
}> {
  const supabase = requireSupabase();
  if (params?.siswaIds) {
    if (params.siswaIds.length === 0) {
      return {rows: [], migration_required: false};
    }
    const results: Array<{siswa_id: string; mapel_id: string; deskripsi_capaian: string}> = [];
    const CHUNK_SIZE = 250;
    for (let i = 0; i < params.siswaIds.length; i += CHUNK_SIZE) {
      const slice = params.siswaIds.slice(i, i + CHUNK_SIZE);
      const {data, error} = await supabase
        .from(SB_TABLES.rapor_capaian_mapel)
        .select('siswa_id, mapel_id, deskripsi_capaian')
        .in('siswa_id', slice);
      if (error) {
        if (isMissingRelationError(error.message)) {
          return {rows: [], migration_required: true};
        }
        throw new Error(error.message);
      }
      for (const raw of data || []) {
        const r = raw as Record<string, unknown>;
        results.push({
          siswa_id: String(r.siswa_id || ''),
          mapel_id: String(r.mapel_id || ''),
          deskripsi_capaian: String(r.deskripsi_capaian || ''),
        });
      }
    }
    return {rows: results, migration_required: false};
  }

  try {
    const rows = await fetchAllSupabaseRows<{
      siswa_id: string;
      mapel_id: string;
      deskripsi_capaian: string;
    }>((from, to) =>
      supabase
        .from(SB_TABLES.rapor_capaian_mapel)
        .select('siswa_id, mapel_id, deskripsi_capaian')
        .order('siswa_id', {ascending: true})
        .range(from, to)
    );
    return {rows, migration_required: false};
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isMissingRelationError(msg)) {
      return {rows: [], migration_required: true};
    }
    throw err;
  }
}



