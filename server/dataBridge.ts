import type {
  GuruMapelMapping,
  KelasItem,
  MapelItem,
  PengaturanData,
  ProfilePublic,
  RaporCatatanItem,
  RaporEkskulItem,
  RaporProfilLulusanItem,
  RaporProgramItem,
  RaporProgramNama,
  SiswaIdentitas,
  UserRole,
  WahaLogItem,
} from '../src/types.js';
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

function normalizePengaturanRow(row?: Partial<PengaturanData> | null): PengaturanData {
  return {
    id: 1,
    input_dibuka: row?.input_dibuka ?? true,
    menu_rapor_aktif: row?.menu_rapor_aktif ?? false,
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
  const normalized = normalizePengaturanRow(data as Partial<PengaturanData>);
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
      throw new Error(
        'Kolom pengaturan rapor belum ada di database. Silakan jalankan supabase/migrations/20261208_rapor_fase1_fase3.sql di Supabase SQL Editor.'
      );
    }
    throw new Error(error.message);
  }
  invalidatePengaturanCache();
  return normalizePengaturanRow(data as Partial<PengaturanData>);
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

export async function dbListMapel(activeOnly = true): Promise<MapelItem[]> {
  const supabase = requireSupabase();
  let q = supabase.from(SB_TABLES.mapel).select('id, nama, urutan, kkm, hanya_sas, aktif');
  if (activeOnly) q = q.eq('aktif', true);
  const {data, error} = await q.order('urutan', {ascending: true}).order('nama', {ascending: true});
  if (error) throw new Error(error.message);
  return (data || []) as MapelItem[];
}

export async function dbGetMapelById(id: string): Promise<MapelItem | null> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.mapel)
    .select('id, nama, urutan, kkm, hanya_sas, aktif')
    .eq('id', id)
    .eq('aktif', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as MapelItem) || null;
}

export async function dbUpsertMapel(payload: {
  nama: string;
  urutan: number;
  kkm: number;
  hanya_sas: boolean;
}): Promise<MapelItem> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.mapel)
    .upsert({...payload, aktif: true}, {onConflict: 'nama'})
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as MapelItem;
}

export async function dbUpdateMapel(id: string, updates: Partial<MapelItem>): Promise<MapelItem> {
  const supabase = requireSupabase();
  const {data, error} = await supabase.from(SB_TABLES.mapel).update(updates).eq('id', id).select('*').single();
  if (error) throw new Error(error.message);
  return data as MapelItem;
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

export async function dbListProfiles(activeOnly = false): Promise<DbProfileRow[]> {
  const supabase = requireSupabase();
  return fetchAllSupabaseRows<DbProfileRow>((from, to) => {
    let q = supabase
      .from(SB_TABLES.profiles)
      .select('id, nama, role, kelas_wali, nomor_wa, pin_hash, gagal_login, terkunci, aktif');
    if (activeOnly) q = q.eq('aktif', true);
    return q
      .order('role', {ascending: true})
      .order('nama', {ascending: true})
      .range(from, to);
  });
}

export async function dbFindProfileById(id: string): Promise<DbProfileRow | null> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .select('id, nama, role, kelas_wali, nomor_wa, pin_hash, gagal_login, terkunci, aktif')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as DbProfileRow) || null;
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
  role: UserRole;
  kelas_wali: string | null;
  nomor_wa: string;
  pin_hash: string;
}): Promise<ProfilePublic> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .insert({
      ...payload,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    })
    .select('id, nama, role, kelas_wali, nomor_wa, gagal_login, terkunci, aktif')
    .single();
  if (error) throw new Error(error.message);
  return data as ProfilePublic;
}

export async function dbUpdateProfile(
  id: string,
  updates: Partial<DbProfileRow>
): Promise<ProfilePublic> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .update(updates)
    .eq('id', id)
    .select('id, nama, role, kelas_wali, nomor_wa, gagal_login, terkunci, aktif')
    .single();
  if (error) throw new Error(error.message);
  invalidateProfileCache(id);
  return data as ProfilePublic;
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
  updates: Partial<Pick<DbSiswaRow, 'nama' | 'kelas' | 'aktif'>>
): Promise<DbSiswaRow> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.siswa)
    .update(updates)
    .eq('id', id)
    .select('id, nama, kelas, aktif')
    .single();
  if (error) throw new Error(error.message);
  return data as DbSiswaRow;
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
    const [pRes, progRes, eksRes, catRes] = await Promise.all([
      supabase
        .from(SB_TABLES.rapor_profil_lulusan)
        .select('id, siswa_id, dimensi_kode, predikat, deskripsi, updated_at')
        .in('siswa_id', siswaIds)
        .order('dimensi_kode', {ascending: true}),
      supabase
        .from(SB_TABLES.rapor_program)
        .select('id, siswa_id, kategori, program, kelas_program, predikat, keterangan, updated_at')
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
    kanvas: {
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
    } else {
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

