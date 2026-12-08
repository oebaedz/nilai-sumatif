import type {
  GuruMapelMapping,
  KelasItem,
  MapelItem,
  PengaturanData,
  ProfilePublic,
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

export async function dbGetPengaturan(): Promise<PengaturanData> {
  const now = Date.now();
  if (pengaturanCache && pengaturanCache.expiresAt > now) {
    return pengaturanCache.data;
  }

  const supabase = requireSupabase();
  const {data, error} = await supabase.from(SB_TABLES.pengaturan).select('*').eq('id', 1).maybeSingle();
  if (error || !data) {
    return {
      id: 1,
      input_dibuka: true,
      nama_sekolah: 'SMP Darul Lughah Wal Karomah',
      judul_sumatif: 'Sumatif Akhir Tahun',
      nama_app: 'Nilai Sumatif',
      logo_url: '',
      waha_function_name: getDefaultWahaFunctionName(),
    };
  }
  const row = data as PengaturanData;
  const normalized: PengaturanData = {
    ...row,
    nama_app: row.nama_app || 'Nilai Sumatif',
    logo_url: row.logo_url || '',
    waha_function_name: row.waha_function_name || getDefaultWahaFunctionName(),
  };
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
  if (error) throw new Error(error.message);
  invalidatePengaturanCache();
  return data as PengaturanData;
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

export async function dbInsertSiswa(nama: string, kelas: string): Promise<DbSiswaRow> {
  const supabase = requireSupabase();
  const {data, error} = await supabase
    .from(SB_TABLES.siswa)
    .insert({nama, kelas, aktif: true})
    .select('id, nama, kelas, aktif')
    .single();
  if (error) throw new Error(error.message);
  return data as DbSiswaRow;
}

export async function dbBatchInsertSiswa(
  items: Array<{nama: string; kelas: string}>
): Promise<DbSiswaRow[]> {
  if (items.length === 0) return [];
  const supabase = requireSupabase();
  const results: DbSiswaRow[] = [];
  const CHUNK_SIZE = 300;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE).map((it) => ({
      nama: it.nama,
      kelas: it.kelas,
      aktif: true,
    }));
    const {data, error} = await supabase
      .from(SB_TABLES.siswa)
      .upsert(chunk, {onConflict: 'kelas,nama'})
      .select('id, nama, kelas, aktif');
    if (error) throw new Error(error.message);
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
