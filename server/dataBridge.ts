import crypto from 'node:crypto';
import type {
  GuruMapelMapping,
  KelasItem,
  MapelItem,
  PengaturanData,
  ProfilePublic,
  UserRole,
  WahaLogItem,
} from '../src/types.ts';
import {
  getLocalMappingsWithNames,
  localDb,
  type LocalProfile,
} from './localStore.ts';
import {
  getDefaultWahaFunctionName,
  getSupabaseAdmin,
  isLocalMode,
  SB_TABLES,
} from './supabaseClient.ts';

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
  if (isLocalMode()) {
    return localDb.pengaturan;
  }
  const supabase = getSupabaseAdmin()!;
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
  return {
    ...row,
    nama_app: row.nama_app || 'Nilai Sumatif',
    logo_url: row.logo_url || '',
    waha_function_name: row.waha_function_name || getDefaultWahaFunctionName(),
  };
}

export async function dbUpdatePengaturan(updates: Partial<PengaturanData>): Promise<PengaturanData> {
  if (isLocalMode()) {
    localDb.pengaturan = {
      ...localDb.pengaturan,
      ...updates,
      updated_at: new Date().toISOString(),
    };
    return localDb.pengaturan;
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase
    .from(SB_TABLES.pengaturan)
    .upsert({id: 1, ...updates, updated_at: new Date().toISOString()})
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as PengaturanData;
}

export async function dbListKelas(activeOnly = true): Promise<KelasItem[]> {
  if (isLocalMode()) {
    return localDb.kelas
      .filter((k) => !activeOnly || k.aktif)
      .slice()
      .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama));
  }
  const supabase = getSupabaseAdmin()!;
  let q = supabase.from(SB_TABLES.kelas).select('id, nama, urutan, aktif');
  if (activeOnly) q = q.eq('aktif', true);
  const {data, error} = await q.order('urutan', {ascending: true}).order('nama', {ascending: true});
  if (error) throw new Error(error.message);
  return (data || []) as KelasItem[];
}

export async function dbUpsertKelas(nama: string, urutan: number): Promise<KelasItem> {
  if (isLocalMode()) {
    const existing = localDb.kelas.find((k) => k.nama === nama);
    if (existing) {
      existing.urutan = urutan;
      existing.aktif = true;
      return existing;
    }
    const created: KelasItem = {id: crypto.randomUUID(), nama, urutan, aktif: true};
    localDb.kelas.push(created);
    return created;
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase
    .from(SB_TABLES.kelas)
    .upsert({nama, urutan, aktif: true}, {onConflict: 'nama'})
    .select('id, nama, urutan, aktif')
    .single();
  if (error) throw new Error(error.message);
  return data as KelasItem;
}

export async function dbUpdateKelas(id: string, updates: Partial<KelasItem>): Promise<KelasItem> {
  if (isLocalMode()) {
    const item = localDb.kelas.find((k) => k.id === id);
    if (!item) throw new Error('Kelas tidak ditemukan.');
    const oldName = item.nama;
    Object.assign(item, updates);
    if (updates.nama && updates.nama !== oldName) {
      localDb.siswa.forEach((s) => {
        if (s.kelas === oldName) s.kelas = updates.nama!;
      });
      localDb.profiles.forEach((p) => {
        if (p.kelas_wali === oldName) p.kelas_wali = updates.nama!;
      });
      localDb.guru_mapel.forEach((gm) => {
        if (gm.kelas === oldName) gm.kelas = updates.nama!;
      });
    }
    return item;
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase.from(SB_TABLES.kelas).update(updates).eq('id', id).select('*').single();
  if (error) throw new Error(error.message);
  return data as KelasItem;
}

export async function dbDeleteOrArchiveKelas(id: string): Promise<{archived?: boolean; deleted?: boolean}> {
  if (isLocalMode()) {
    const idx = localDb.kelas.findIndex((k) => k.id === id);
    if (idx === -1) throw new Error('Kelas tidak ditemukan.');
    const kelasObj = localDb.kelas[idx];
    const hasStudents = localDb.siswa.some((s) => s.kelas === kelasObj.nama);
    if (hasStudents) {
      kelasObj.aktif = false;
      return {archived: true};
    }
    localDb.kelas.splice(idx, 1);
    return {deleted: true};
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    return localDb.mapel
      .filter((m) => !activeOnly || m.aktif)
      .slice()
      .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama));
  }
  const supabase = getSupabaseAdmin()!;
  let q = supabase.from(SB_TABLES.mapel).select('id, nama, urutan, kkm, hanya_sas, aktif');
  if (activeOnly) q = q.eq('aktif', true);
  const {data, error} = await q.order('urutan', {ascending: true}).order('nama', {ascending: true});
  if (error) throw new Error(error.message);
  return (data || []) as MapelItem[];
}

export async function dbGetMapelById(id: string): Promise<MapelItem | null> {
  if (isLocalMode()) {
    return localDb.mapel.find((m) => m.id === id && m.aktif) || null;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const existing = localDb.mapel.find((m) => m.nama === payload.nama);
    if (existing) {
      existing.urutan = payload.urutan;
      existing.kkm = payload.kkm;
      existing.hanya_sas = payload.hanya_sas;
      existing.aktif = true;
      return existing;
    }
    const created: MapelItem = {id: crypto.randomUUID(), ...payload, aktif: true};
    localDb.mapel.push(created);
    return created;
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase
    .from(SB_TABLES.mapel)
    .upsert({...payload, aktif: true}, {onConflict: 'nama'})
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as MapelItem;
}

export async function dbUpdateMapel(id: string, updates: Partial<MapelItem>): Promise<MapelItem> {
  if (isLocalMode()) {
    const item = localDb.mapel.find((m) => m.id === id);
    if (!item) throw new Error('Mapel tidak ditemukan.');
    Object.assign(item, updates);
    return item;
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase.from(SB_TABLES.mapel).update(updates).eq('id', id).select('*').single();
  if (error) throw new Error(error.message);
  return data as MapelItem;
}

export async function dbDeleteOrArchiveMapel(id: string): Promise<{archived?: boolean; deleted?: boolean}> {
  if (isLocalMode()) {
    const idx = localDb.mapel.findIndex((m) => m.id === id);
    if (idx === -1) throw new Error('Mapel tidak ditemukan.');
    const hasGrades = localDb.nilai.some((n) => n.mapel_id === id);
    if (hasGrades) {
      localDb.mapel[idx].aktif = false;
      return {archived: true};
    }
    localDb.mapel.splice(idx, 1);
    return {deleted: true};
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    return localDb.profiles
      .filter((p) => !activeOnly || p.aktif)
      .slice()
      .sort((a, b) => a.role.localeCompare(b.role) || a.nama.localeCompare(b.nama));
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    return localDb.profiles.find((p) => p.id === id) || null;
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .select('id, nama, role, kelas_wali, nomor_wa, pin_hash, gagal_login, terkunci, aktif')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as DbProfileRow) || null;
}

export async function dbCreateProfile(payload: {
  nama: string;
  role: UserRole;
  kelas_wali: string | null;
  nomor_wa: string;
  pin_hash: string;
}): Promise<ProfilePublic> {
  if (isLocalMode()) {
    if (localDb.profiles.some((p) => p.nama.toLowerCase() === payload.nama.toLowerCase())) {
      throw new Error(`Nama "${payload.nama}" sudah terdaftar.`);
    }
    const created: LocalProfile = {
      id: crypto.randomUUID(),
      ...payload,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    };
    localDb.profiles.push(created);
    const {pin_hash: _ignored, ...pub} = created;
    return pub;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const item = localDb.profiles.find((p) => p.id === id);
    if (!item) throw new Error('Profil tidak ditemukan.');
    Object.assign(item, updates);
    const {pin_hash: _ignored, ...pub} = item;
    return pub;
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase
    .from(SB_TABLES.profiles)
    .update(updates)
    .eq('id', id)
    .select('id, nama, role, kelas_wali, nomor_wa, gagal_login, terkunci, aktif')
    .single();
  if (error) throw new Error(error.message);
  return data as ProfilePublic;
}

export async function dbDeleteProfile(id: string): Promise<{deleted: boolean}> {
  if (isLocalMode()) {
    const idx = localDb.profiles.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Profil tidak ditemukan.');
    localDb.guru_mapel = localDb.guru_mapel.filter((gm) => gm.guru_id !== id);
    for (const n of localDb.nilai) {
      if (n.diubah_oleh === id) n.diubah_oleh = null;
    }
    for (const w of localDb.wa_logs) {
      if (w.penerima_id === id) w.penerima_id = null;
    }
    localDb.profiles.splice(idx, 1);
    return {deleted: true};
  }
  const supabase = getSupabaseAdmin()!;
  const {error} = await supabase.from(SB_TABLES.profiles).delete().eq('id', id);
  if (error) throw new Error(error.message);
  return {deleted: true};
}

export async function dbListSiswa(kelas?: string, activeOnly = true): Promise<DbSiswaRow[]> {
  if (isLocalMode()) {
    return localDb.siswa
      .filter((s) => (!activeOnly || s.aktif) && (!kelas || s.kelas === kelas))
      .slice()
      .sort((a, b) => a.kelas.localeCompare(b.kelas) || a.nama.localeCompare(b.nama));
  }
  const supabase = getSupabaseAdmin()!;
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

export async function dbFindSiswaById(id: string): Promise<DbSiswaRow | null> {
  if (isLocalMode()) {
    return localDb.siswa.find((s) => s.id === id && s.aktif) || null;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const created: DbSiswaRow = {id: crypto.randomUUID(), nama, kelas, aktif: true};
    localDb.siswa.push(created);
    return created;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const createdList: DbSiswaRow[] = [];
    for (const item of items) {
      const existing = localDb.siswa.find(
        (s) => s.kelas === item.kelas && s.nama.toLowerCase() === item.nama.toLowerCase()
      );
      if (existing) {
        existing.aktif = true;
        createdList.push(existing);
      } else {
        const created: DbSiswaRow = {
          id: crypto.randomUUID(),
          nama: item.nama,
          kelas: item.kelas,
          aktif: true,
        };
        localDb.siswa.push(created);
        createdList.push(created);
      }
    }
    return createdList;
  }

  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const item = localDb.siswa.find((s) => s.id === id);
    if (!item) throw new Error('Siswa tidak ditemukan.');
    Object.assign(item, updates);
    return item;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const idx = localDb.siswa.findIndex((s) => s.id === id);
    if (idx === -1) throw new Error('Siswa tidak ditemukan.');
    const hasGrades = localDb.nilai.some((n) => n.siswa_id === id);
    if (hasGrades) {
      localDb.siswa[idx].aktif = false;
      return {archived: true};
    }
    localDb.siswa.splice(idx, 1);
    return {deleted: true};
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    return localDb.guru_mapel.filter((gm) => !guruId || gm.guru_id === guruId);
  }
  const supabase = getSupabaseAdmin()!;
  return fetchAllSupabaseRows<DbGuruMapelRow>((from, to) => {
    let q = supabase.from(SB_TABLES.guru_mapel).select('id, guru_id, kelas, mapel_id');
    if (guruId) q = q.eq('guru_id', guruId);
    return q.order('kelas', {ascending: true}).range(from, to);
  });
}

export async function dbListMappingsWithNames(): Promise<GuruMapelMapping[]> {
  if (isLocalMode()) {
    return getLocalMappingsWithNames();
  }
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
  if (isLocalMode()) {
    const existing = localDb.guru_mapel.find(
      (gm) => gm.guru_id === guruId && gm.kelas === kelas && gm.mapel_id === mapelId
    );
    if (existing) return existing;
    const created: DbGuruMapelRow = {id: crypto.randomUUID(), guru_id: guruId, kelas, mapel_id: mapelId};
    localDb.guru_mapel.push(created);
    return created;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const item = localDb.guru_mapel.find((gm) => gm.id === id);
    if (!item) throw new Error('Pemetaan tidak ditemukan.');
    const duplicate = localDb.guru_mapel.find(
      (gm) =>
        gm.id !== id &&
        gm.guru_id === updates.guru_id &&
        gm.kelas === updates.kelas &&
        gm.mapel_id === updates.mapel_id
    );
    if (duplicate) throw new Error('Pemetaan guru, kelas, dan mapel tersebut sudah ada.');
    item.guru_id = updates.guru_id;
    item.kelas = updates.kelas;
    item.mapel_id = updates.mapel_id;
    return item;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const idx = localDb.guru_mapel.findIndex((gm) => gm.id === id);
    if (idx !== -1) localDb.guru_mapel.splice(idx, 1);
    return;
  }
  const supabase = getSupabaseAdmin()!;
  const {error} = await supabase.from(SB_TABLES.guru_mapel).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function dbClearAllGuruMapel(): Promise<void> {
  if (isLocalMode()) {
    localDb.guru_mapel = [];
    return;
  }
  const supabase = getSupabaseAdmin()!;
  await supabase.from(SB_TABLES.guru_mapel).delete().neq('id', '00000000-0000-0000-0000-000000000000');
}

export async function dbListNilai(filter?: {
  mapelId?: string;
  siswaIds?: string[];
}): Promise<DbNilaiRow[]> {
  if (isLocalMode()) {
    const idSet = filter?.siswaIds ? new Set(filter.siswaIds) : null;
    return localDb.nilai.filter((n) => {
      if (filter?.mapelId && n.mapel_id !== filter.mapelId) return false;
      if (idSet && !idSet.has(n.siswa_id)) return false;
      return true;
    });
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    return localDb.nilai.find((n) => n.siswa_id === siswaId && n.mapel_id === mapelId) || null;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const existing = localDb.nilai.find(
      (n) => n.siswa_id === payload.siswa_id && n.mapel_id === payload.mapel_id
    );
    if (existing) {
      Object.assign(existing, payload);
    } else {
      localDb.nilai.push({id: crypto.randomUUID(), ...payload});
    }
    return;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    const indexMap = new Map(
      localDb.nilai.map((n, idx) => [`${n.siswa_id}|${n.mapel_id}`, idx])
    );
    for (const p of payloads) {
      const key = `${p.siswa_id}|${p.mapel_id}`;
      const existingIdx = indexMap.get(key);
      if (existingIdx !== undefined) {
        Object.assign(localDb.nilai[existingIdx], p);
      } else {
        indexMap.set(key, localDb.nilai.length);
        localDb.nilai.push({id: crypto.randomUUID(), ...p});
      }
    }
    return;
  }
  const supabase = getSupabaseAdmin()!;
  const CHUNK_SIZE = 500;
  for (let i = 0; i < payloads.length; i += CHUNK_SIZE) {
    const chunk = payloads.slice(i, i + CHUNK_SIZE);
    const {error} = await supabase.from(SB_TABLES.nilai).upsert(chunk, {onConflict: 'siswa_id,mapel_id'});
    if (error) throw new Error(error.message);
  }
}

export async function dbInsertWaLog(entry: Omit<WahaLogItem, 'id' | 'dikirim_pada'> & {dikirim_oleh?: string | null}): Promise<void> {
  const nowIso = new Date().toISOString();
  if (isLocalMode()) {
    localDb.wa_logs.unshift({
      id: crypto.randomUUID(),
      tipe: entry.tipe,
      penerima_id: entry.penerima_id,
      penerima_nama: entry.penerima_nama,
      nomor_wa: entry.nomor_wa,
      pesan: entry.pesan,
      status: entry.status,
      error_detail: entry.error_detail,
      dikirim_pada: nowIso,
    });
    return;
  }
  const supabase = getSupabaseAdmin()!;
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
  if (isLocalMode()) {
    return localDb.wa_logs.slice(0, 50);
  }
  const supabase = getSupabaseAdmin()!;
  const {data, error} = await supabase
    .from(SB_TABLES.wa_logs)
    .select('id, tipe, penerima_id, penerima_nama, nomor_wa, pesan, status, error_detail, dikirim_pada')
    .order('dikirim_pada', {ascending: false})
    .limit(50);
  if (error) throw new Error(error.message);
  return (data || []) as WahaLogItem[];
}
