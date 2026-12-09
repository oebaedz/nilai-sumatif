import 'dotenv/config';
import express, {type NextFunction, type Request, type Response} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {
  CompletenessCell,
  DashboardData,
  DashboardMapelProgress,
  GradeRow,
  LegerCell,
  LegerStudentRow,
  MapelItem,
  RemidiItem,
  SessionUser,
  TeachingAssignmentCard,
  UserRole,
  WahaPreviewRecipient,
  WahaTargetType,
} from '../src/types.js';
import {
  computeNilaiAkhir,
  isInputLengkap,
  isRemidi,
  normalizeName,
  parseScoreValue,
} from './calculations.js';
import {hashPin, signSessionToken, verifyPin, verifySessionToken} from './crypto.js';
import {
  dbBatchInsertSiswa,
  dbBatchSaveRaporAbsensiCatatan,
  dbBatchUpsertNilai,
  dbBatchUpsertSiswaIdentitas,
  dbClearAllGuruMapel,
  dbCreateProfile,
  dbDeleteGuruMapel,
  dbDeleteOrArchiveKelas,
  dbDeleteOrArchiveMapel,
  dbDeleteOrArchiveSiswa,
  dbDeleteProfile,
  dbFindProfileById,
  dbFindProfileByIdCached,
  dbFindSiswaById,
  dbGetMapelById,
  dbGetNilaiOne,
  dbGetPengaturan,
  dbGetRaporKelasBundle,
  dbInsertSiswa,
  dbInsertWaLog,
  dbListGuruMapel,
  dbListKelas,
  dbListMapel,
  dbListMappingsWithNames,
  dbListNilai,
  dbListProfiles,
  dbListSiswa,
  dbListSiswaByKelasList,
  dbListSiswaIdentitas,
  dbListWaLogs,
  dbSaveRaporSiswa,
  dbUpdateGuruMapel,
  dbUpdateKelas,
  dbUpdateMapel,
  dbUpdatePengaturan,
  dbUpdateProfile,
  dbUpdateSiswa,
  dbUpdateSiswaIdentitas,
  dbUpsertGuruMapel,
  dbUpsertKelas,
  dbUpsertMapel,
  dbUpsertNilai,
} from './dataBridge.js';
import {
  checkSystemStatus,
  getDefaultWahaFunctionName,
  getSupabaseAdmin,
} from './supabaseClient.js';
import {normalizeWaNumber, sendWahaViaSupabaseEdge} from './waha.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_KELAS = ['7A', '7B', '8A', '8B', '9A', '9B'];
const DEFAULT_MAPEL: Array<{nama: string; kkm: number; hanya_sas: boolean}> = [
  {nama: 'PAI', kkm: 75, hanya_sas: false},
  {nama: 'Aswaja', kkm: 75, hanya_sas: false},
  {nama: 'B. Arab', kkm: 75, hanya_sas: false},
  {nama: 'PKn', kkm: 75, hanya_sas: false},
  {nama: 'PJOK', kkm: 75, hanya_sas: false},
  {nama: 'B. Inggris', kkm: 75, hanya_sas: false},
  {nama: 'B. Indonesia', kkm: 75, hanya_sas: false},
  {nama: 'IPS', kkm: 75, hanya_sas: false},
  {nama: 'Matematika', kkm: 75, hanya_sas: false},
  {nama: 'IPA', kkm: 75, hanya_sas: false},
  {nama: 'Bahasa Daerah', kkm: 75, hanya_sas: false},
  {nama: 'P2AT', kkm: 75, hanya_sas: true},
];

interface AuthedRequest extends Request {
  user?: SessionUser;
}

async function seedDefaultKelasAndMapel() {
  for (let i = 0; i < DEFAULT_KELAS.length; i++) {
    await dbUpsertKelas(DEFAULT_KELAS[i], i + 1);
  }
  for (let i = 0; i < DEFAULT_MAPEL.length; i++) {
    const m = DEFAULT_MAPEL[i];
    await dbUpsertMapel({
      nama: m.nama,
      urutan: i + 1,
      kkm: m.kkm,
      hanya_sas: m.hanya_sas,
    });
  }
}

const SESSION_COOKIE_NAME = 'ns_session';

function extractCookieToken(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = part.slice(eqIdx + 1).trim();
      return decodeURIComponent(val) || null;
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || forwarded.split(',')[0]?.trim() === 'https';
}

function buildCookieHeader(req: Request, value: string, maxAgeSeconds: number): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttpsRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  res.append('Set-Cookie', buildCookieHeader(req, token, 60 * 60 * 12));
}

function clearSessionCookie(req: Request, res: Response): void {
  res.append('Set-Cookie', buildCookieHeader(req, '', 0));
}

function passesCookieCsrfCheck(req: Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let authViaCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    token = extractCookieToken(req);
    authViaCookie = Boolean(token);
  }

  if (!token) {
    res.status(401).json({error: 'Sesi tidak ditemukan. Silakan masuk kembali.'});
    return;
  }

  if (
    authViaCookie &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !passesCookieCsrfCheck(req)
  ) {
    res.status(403).json({error: 'Permintaan lintas sumber ditolak.'});
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({error: 'Sesi sudah berakhir. Silakan login ulang.'});
    return;
  }

  const profile = await dbFindProfileByIdCached(payload.sub);
  if (!profile || !profile.aktif || profile.terkunci) {
    res.status(401).json({error: 'Akun tidak aktif atau terkunci.'});
    return;
  }

  req.user = {
    id: profile.id,
    nama: profile.nama,
    role: profile.role,
    kelas_wali: profile.kelas_wali,
    nomor_wa: profile.nomor_wa || '',
  };
  next();
}

function isAdminOrPanitia(user?: SessionUser): boolean {
  return user?.role === 'admin' || user?.role === 'panitia';
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({error: 'Hanya Admin yang diizinkan mengubah fitur ini.'});
    return;
  }
  next();
}

function requireAdminRead(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!isAdminOrPanitia(req.user)) {
    res.status(403).json({error: 'Hanya Admin atau Panitia yang diizinkan melihat data ini.'});
    return;
  }
  next();
}

function isValidPinFormat(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

function normalizeNisn(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s+/g, '')
    .trim();
}

function installApiAsyncBoundary(app: express.Express) {
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const orig = app[method].bind(app);
    (app as unknown as Record<string, unknown>)[method] = (
      pathArg: unknown,
      ...handlers: unknown[]
    ) => {
      if (typeof pathArg === 'string' && pathArg.startsWith('/api')) {
        const wrapped = handlers.map((h) => {
          if (typeof h === 'function' && h.length < 4) {
            return (req: Request, res: Response, next: NextFunction) => {
              try {
                const out = (h as (...args: unknown[]) => unknown)(req, res, next);
                if (out && typeof (out as Promise<unknown>).catch === 'function') {
                  (out as Promise<unknown>).catch(next);
                }
              } catch (err) {
                next(err);
              }
            };
          }
          return h;
        });
        return (orig as (...args: unknown[]) => unknown)(pathArg, ...wrapped);
      }
      return (orig as (...args: unknown[]) => unknown)(pathArg, ...handlers);
    };
  }
}

function readSchemaSql(): string {
  const candidates = [
    path.join(process.cwd(), 'supabase', 'schema.sql'),
    path.join(__dirname, '..', 'supabase', 'schema.sql'),
    path.join(__dirname, 'supabase', 'schema.sql'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf8');
      }
    } catch {
      // try next path
    }
  }
  return '';
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '5mb'}));
  installApiAsyncBoundary(app);

  // Health & System readiness
  app.get('/api/system/status', async (_req, res) => {
    const status = await checkSystemStatus();
    let schemaSql = '';
    let pengaturanSummary = undefined;
    if (!status.schema_ready) {
      schemaSql = readSchemaSql();
    } else {
      try {
        const p = await dbGetPengaturan();
        pengaturanSummary = {
          id: p.id,
          input_dibuka: p.input_dibuka,
          nama_sekolah: p.nama_sekolah,
          judul_sumatif: p.judul_sumatif,
          nama_app: p.nama_app || 'Nilai Sumatif',
          logo_url: p.logo_url || '',
        };
      } catch {
        pengaturanSummary = undefined;
      }
    }
    res.json({
      ...status,
      pengaturan: pengaturanSummary,
      schema_sql: schemaSql || undefined,
    });
  });

  // One-time Admin bootstrap when Supabase database has 0 active admins
  app.post('/api/system/bootstrap-admin', async (req, res) => {
    const status = await checkSystemStatus();
    if (!status.schema_ready) {
      res.status(400).json({error: 'Skema database Supabase belum dijalankan.'});
      return;
    }
    if (status.has_admin) {
      res.status(403).json({error: 'Admin sudah terdaftar. Gunakan halaman login biasa.'});
      return;
    }

    const nama = String(req.body?.nama || '').trim();
    const nomorWa = normalizeWaNumber(String(req.body?.nomor_wa || ''));
    const pin = String(req.body?.pin || '').trim();
    const seedDefaults = Boolean(req.body?.seed_defaults);

    if (!nama || nama.length < 2) {
      res.status(400).json({error: 'Nama admin minimal 2 karakter.'});
      return;
    }
    if (!isValidPinFormat(pin)) {
      res.status(400).json({error: 'PIN harus berupa 4 digit angka.'});
      return;
    }

    if (seedDefaults) {
      await seedDefaultKelasAndMapel();
    }

    const created = await dbCreateProfile({
      nama,
      role: 'admin',
      kelas_wali: null,
      nomor_wa: nomorWa,
      pin_hash: hashPin(pin),
    });

    const token = signSessionToken(created.id, 'admin');
    const pengaturan = await dbGetPengaturan();
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: {
        id: created.id,
        nama: created.nama,
        role: created.role,
        kelas_wali: created.kelas_wali,
        nomor_wa: created.nomor_wa,
      } satisfies SessionUser,
      pengaturan,
    });
  });

  // Public list of active accounts for login name selector (no secrets)
  app.get('/api/auth/users', async (_req, res) => {
    const profiles = await dbListProfiles(true);
    res.json({
      users: profiles.map((p) => ({
        id: p.id,
        nama: p.nama,
        role: p.role,
        kelas_wali: p.kelas_wali,
        terkunci: p.terkunci,
      })),
    });
  });

  // Server-side 4-digit PIN login with 5-attempt lockout
  app.post('/api/auth/login', async (req, res) => {
    const userId = String(req.body?.userId || '').trim();
    const pin = String(req.body?.pin || '').trim();

    if (!userId || !isValidPinFormat(pin)) {
      res.status(400).json({error: 'Pilih nama pengguna dan masukkan PIN 4 digit.'});
      return;
    }

    const profile = await dbFindProfileById(userId);
    if (!profile || !profile.aktif) {
      res.status(401).json({error: 'Akun tidak ditemukan atau tidak aktif.'});
      return;
    }

    if (profile.terkunci) {
      res.status(423).json({
        locked: true,
        error: 'Akun terkunci karena salah PIN 5 kali. Silakan hubungi Admin untuk membuka kunci dan mereset PIN.',
      });
      return;
    }

    const ok = verifyPin(pin, profile.pin_hash);
    if (!ok) {
      const nextFailures = (profile.gagal_login || 0) + 1;
      const shouldLock = nextFailures >= 5;
      await dbUpdateProfile(profile.id, {
        gagal_login: nextFailures,
        terkunci: shouldLock,
      });

      if (shouldLock) {
        res.status(423).json({
          locked: true,
          error: 'Akun terkunci setelah 5 kali salah PIN. Silakan hubungi Admin untuk membuka kunci dan mereset PIN.',
        });
        return;
      }

      const remaining = 5 - nextFailures;
      res.status(401).json({
        locked: false,
        remaining_attempts: remaining,
        error: `PIN salah. Sisa percobaan ${remaining} kali sebelum akun terkunci.`,
      });
      return;
    }

    if (profile.gagal_login > 0) {
      await dbUpdateProfile(profile.id, {gagal_login: 0});
    }

    const token = signSessionToken(profile.id, profile.role);
    const pengaturan = await dbGetPengaturan();
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: {
        id: profile.id,
        nama: profile.nama,
        role: profile.role,
        kelas_wali: profile.kelas_wali,
        nomor_wa: profile.nomor_wa || '',
      } satisfies SessionUser,
      pengaturan,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ok: true});
  });

  app.get('/api/me', requireAuth, async (req: AuthedRequest, res) => {
    const pengaturan = await dbGetPengaturan();
    res.json({
      user: req.user,
      pengaturan,
    });
  });

  // Shared lists (Kelas & Mapel active)
  app.get('/api/kelas', requireAuth, async (_req: AuthedRequest, res) => {
    const kelas = await dbListKelas(true);
    res.json({kelas});
  });

  app.get('/api/mapel', requireAuth, async (_req: AuthedRequest, res) => {
    const mapel = await dbListMapel(true);
    res.json({mapel});
  });

  // Dashboard overview (tracks RT/RPH readiness independently from SAS & Nilai Akhir)
  app.get('/api/dasbor', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const [pengaturan, kelasRows, mapelRows, mappings, profiles] = await Promise.all([
      dbGetPengaturan(),
      dbListKelas(true),
      dbListMapel(true),
      dbListGuruMapel(),
      dbListProfiles(true),
    ]);

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    let nilaiRows: Awaited<ReturnType<typeof dbListNilai>> = [];
    if (isAdminOrPanitia(user)) {
      [siswaRows, nilaiRows] = await Promise.all([dbListSiswa(), dbListNilai()]);
    } else {
      const relevantKelas = Array.from(
        new Set([
          ...mappings.filter((m) => m.guru_id === user.id).map((m) => m.kelas),
          ...(user.kelas_wali ? [user.kelas_wali] : []),
        ])
      );
      if (relevantKelas.length > 0) {
        siswaRows = await dbListSiswaByKelasList(relevantKelas);
        if (siswaRows.length > 0) {
          nilaiRows = await dbListNilai({siswaIds: siswaRows.map((s) => s.id)});
        }
      }
    }

    const siswaByKelas = new Map<string, string[]>();
    for (const s of siswaRows) {
      const list = siswaByKelas.get(s.kelas) || [];
      list.push(s.id);
      siswaByKelas.set(s.kelas, list);
    }

    const nilaiIndex = new Map<string, {sas: number | null; rt: number | null; rph: number | null}>();
    for (const n of nilaiRows) {
      nilaiIndex.set(`${n.siswa_id}|${n.mapel_id}`, {sas: n.sas, rt: n.rt, rph: n.rph});
    }

    const userTaughtPairs = new Set(
      mappings.filter((m) => m.guru_id === user.id).map((m) => `${m.kelas}|${m.mapel_id}`)
    );

    const activePairs: Array<{kelas: string; mapel: MapelItem}> = [];
    for (const k of kelasRows) {
      for (const m of mapelRows) {
        const key = `${k.nama}|${m.id}`;
        if (isAdminOrPanitia(user) || userTaughtPairs.has(key)) {
          activePairs.push({kelas: k.nama, mapel: m});
        }
      }
    }

    let rtRphDoneTotal = 0;
    let rtRphEligibleTotal = 0;
    let sasDoneTotal = 0;
    let naDoneTotal = 0;
    let slotTotal = 0;
    let totalRemidi = 0;
    const distinctStudentsInScope = new Set<string>();

    const mapelAgg = new Map<string, DashboardMapelProgress>();
    for (const m of mapelRows) {
      mapelAgg.set(m.id, {
        mapel_id: m.id,
        mapel_nama: m.nama,
        hanya_sas: m.hanya_sas,
        kkm: m.kkm,
        total_siswa: 0,
        rt_rph_terisi: 0,
        sas_terisi: 0,
        nilai_akhir_terisi: 0,
        remidi_count: 0,
      });
    }

    for (const pair of activePairs) {
      const sIds = siswaByKelas.get(pair.kelas) || [];
      if (sIds.length === 0) continue;
      const m = pair.mapel;
      const agg = mapelAgg.get(m.id)!;
      agg.total_siswa += sIds.length;

      for (const sid of sIds) {
        distinctStudentsInScope.add(sid);
        slotTotal++;
        const v = nilaiIndex.get(`${sid}|${m.id}`);
        const sas = v?.sas ?? null;
        const rt = v?.rt ?? null;
        const rph = v?.rph ?? null;

        if (!m.hanya_sas) {
          rtRphEligibleTotal++;
          if (rt !== null && rph !== null) {
            rtRphDoneTotal++;
            agg.rt_rph_terisi++;
          }
        }
        if (sas !== null) {
          sasDoneTotal++;
          agg.sas_terisi++;
        }
        const na = computeNilaiAkhir(sas, rt, rph, m.hanya_sas);
        if (na !== null) {
          naDoneTotal++;
          agg.nilai_akhir_terisi++;
          if (isRemidi(na, m.kkm)) {
            totalRemidi++;
            agg.remidi_count++;
          }
        }
      }
    }

    const mapelProgress = Array.from(mapelAgg.values()).filter((item) => item.total_siswa > 0);

    let waliKelasSummary: DashboardData['wali_kelas_summary'] = null;
    if (user.kelas_wali) {
      const waliSIds = siswaByKelas.get(user.kelas_wali) || [];
      let wRtDone = 0;
      let wRtEligible = 0;
      let wSasDone = 0;
      let wNaDone = 0;
      let wSlot = 0;
      let wRemidi = 0;
      for (const m of mapelRows) {
        for (const sid of waliSIds) {
          wSlot++;
          const v = nilaiIndex.get(`${sid}|${m.id}`);
          const sas = v?.sas ?? null;
          const rt = v?.rt ?? null;
          const rph = v?.rph ?? null;
          if (!m.hanya_sas) {
            wRtEligible++;
            if (rt !== null && rph !== null) wRtDone++;
          }
          if (sas !== null) wSasDone++;
          const na = computeNilaiAkhir(sas, rt, rph, m.hanya_sas);
          if (na !== null) {
            wNaDone++;
            if (isRemidi(na, m.kkm)) wRemidi++;
          }
        }
      }
      waliKelasSummary = {
        kelas: user.kelas_wali,
        total_siswa: waliSIds.length,
        total_mapel: mapelRows.length,
        rt_rph_persen: wRtEligible > 0 ? Math.round((wRtDone / wRtEligible) * 100) : 0,
        sas_persen: wSlot > 0 ? Math.round((wSasDone / wSlot) * 100) : 0,
        nilai_akhir_persen: wSlot > 0 ? Math.round((wNaDone / wSlot) * 100) : 0,
        remidi_count: wRemidi,
      };
    }

    const payload: DashboardData = {
      pengaturan,
      summary: {
        total_siswa: isAdminOrPanitia(user) ? siswaRows.length : distinctStudentsInScope.size,
        total_guru: profiles.filter((p) => p.aktif && p.role === 'guru').length,
        total_pasangan: activePairs.filter((p) => (siswaByKelas.get(p.kelas) || []).length > 0).length,
        rt_rph_persen: rtRphEligibleTotal > 0 ? Math.round((rtRphDoneTotal / rtRphEligibleTotal) * 100) : 0,
        sas_persen: slotTotal > 0 ? Math.round((sasDoneTotal / slotTotal) * 100) : 0,
        nilai_akhir_persen: slotTotal > 0 ? Math.round((naDoneTotal / slotTotal) * 100) : 0,
        total_remidi: totalRemidi,
      },
      mapel_progress: mapelProgress,
      wali_kelas_summary: waliKelasSummary,
    };

    res.json(payload);
  });

  // F2: Teacher teaching cards (Kelas + Mapel)
  app.get('/api/guru/assignments', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const [pengaturan, allMappings, profiles, kelasRows, mapelRows] = await Promise.all([
      dbGetPengaturan(),
      dbListGuruMapel(),
      dbListProfiles(true),
      dbListKelas(true),
      dbListMapel(true),
    ]);

    const kelasMap = new Map(kelasRows.map((k) => [k.nama, k]));

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    let nilaiRows: Awaited<ReturnType<typeof dbListNilai>> = [];
    if (isAdminOrPanitia(user)) {
      [siswaRows, nilaiRows] = await Promise.all([dbListSiswa(), dbListNilai()]);
    } else {
      const relevantKelas = Array.from(
        new Set([
          ...allMappings.filter((m) => m.guru_id === user.id).map((m) => m.kelas),
          ...(user.kelas_wali && kelasMap.has(user.kelas_wali) ? [user.kelas_wali] : []),
        ])
      );
      if (relevantKelas.length > 0) {
        siswaRows = await dbListSiswaByKelasList(relevantKelas);
        if (siswaRows.length > 0) {
          nilaiRows = await dbListNilai({siswaIds: siswaRows.map((s) => s.id)});
        }
      }
    }
    const mapelMap = new Map(mapelRows.map((m) => [m.id, m]));
    const profileMap = new Map(profiles.map((p) => [p.id, p]));

    const guruByPair = new Map<string, Array<{id: string; nama: string}>>();
    const userTaughtSet = new Set<string>();
    for (const gm of allMappings) {
      const key = `${gm.kelas}|${gm.mapel_id}`;
      const prof = profileMap.get(gm.guru_id);
      if (prof) {
        const arr = guruByPair.get(key) || [];
        if (!arr.some((item) => item.id === prof.id)) {
          arr.push({id: prof.id, nama: prof.nama});
        }
        guruByPair.set(key, arr);
      }
      if (gm.guru_id === user.id) {
        userTaughtSet.add(key);
      }
    }

    const siswaByKelas = new Map<string, string[]>();
    for (const s of siswaRows) {
      const list = siswaByKelas.get(s.kelas) || [];
      list.push(s.id);
      siswaByKelas.set(s.kelas, list);
    }

    const nilaiIndex = new Map<string, {sas: number | null; rt: number | null; rph: number | null}>();
    for (const n of nilaiRows) {
      nilaiIndex.set(`${n.siswa_id}|${n.mapel_id}`, {sas: n.sas, rt: n.rt, rph: n.rph});
    }

    const pairKeys = new Set<string>();
    const pairs: Array<{kelas: string; mapel_id: string}> = [];

    if (isAdminOrPanitia(user)) {
      for (const k of kelasRows) {
        for (const m of mapelRows) {
          const key = `${k.nama}|${m.id}`;
          if (!pairKeys.has(key)) {
            pairKeys.add(key);
            pairs.push({kelas: k.nama, mapel_id: m.id});
          }
        }
      }
    } else {
      for (const m of allMappings) {
        if (m.guru_id !== user.id) continue;
        const key = `${m.kelas}|${m.mapel_id}`;
        if (!pairKeys.has(key)) {
          pairKeys.add(key);
          pairs.push({kelas: m.kelas, mapel_id: m.mapel_id});
        }
      }
      // For Wali Kelas, also include all other active subjects in their own kelas_wali
      if (user.kelas_wali && kelasMap.has(user.kelas_wali)) {
        for (const m of mapelRows) {
          const key = `${user.kelas_wali}|${m.id}`;
          if (!pairKeys.has(key)) {
            pairKeys.add(key);
            pairs.push({kelas: user.kelas_wali, mapel_id: m.id});
          }
        }
      }
    }

    const cards: TeachingAssignmentCard[] = [];
    for (const p of pairs) {
      const kInfo = kelasMap.get(p.kelas);
      const mInfo = mapelMap.get(p.mapel_id);
      if (!kInfo || !mInfo) continue;

      const sIds = siswaByKelas.get(p.kelas) || [];
      let rtRphTerisi = 0;
      let sasTerisi = 0;
      let nilaiAkhirTerisi = 0;
      let terisi = 0;
      let remidiCount = 0;
      for (const sid of sIds) {
        const val = nilaiIndex.get(`${sid}|${mInfo.id}`);
        const sas = val?.sas ?? null;
        const rt = val?.rt ?? null;
        const rph = val?.rph ?? null;
        if (!mInfo.hanya_sas && rt !== null && rph !== null) {
          rtRphTerisi++;
        }
        if (sas !== null) {
          sasTerisi++;
        }
        if (isInputLengkap(sas, rt, rph, mInfo.hanya_sas)) {
          terisi++;
        }
        const na = computeNilaiAkhir(sas, rt, rph, mInfo.hanya_sas);
        if (na !== null) {
          nilaiAkhirTerisi++;
          if (isRemidi(na, mInfo.kkm)) {
            remidiCount++;
          }
        }
      }

      const key = `${kInfo.nama}|${mInfo.id}`;
      const assignedGurus = guruByPair.get(key) || [];
      const isOwnSubject = isAdminOrPanitia(user) ? true : userTaughtSet.has(key);
      const isWaliOfClass = user.kelas_wali === kInfo.nama;
      const canEdit =
        user.role === 'admin'
          ? true
          : user.role === 'panitia'
            ? false
            : !mInfo.hanya_sas &&
              ((pengaturan.input_dibuka && isOwnSubject) ||
                (!pengaturan.input_dibuka && isWaliOfClass));

      cards.push({
        kelas: kInfo.nama,
        kelas_urutan: kInfo.urutan,
        mapel_id: mInfo.id,
        mapel_nama: mInfo.nama,
        mapel_urutan: mInfo.urutan,
        kkm: mInfo.kkm,
        hanya_sas: mInfo.hanya_sas,
        total_siswa: sIds.length,
        rt_rph_terisi: rtRphTerisi,
        sas_terisi: sasTerisi,
        nilai_akhir_terisi: nilaiAkhirTerisi,
        terisi,
        lengkap: sIds.length > 0 && terisi === sIds.length,
        remidi_count: remidiCount,
        guru_id: assignedGurus[0]?.id ?? null,
        guru_nama:
          assignedGurus.length > 0
            ? assignedGurus.map((g) => g.nama).join(', ')
            : mInfo.hanya_sas
              ? 'Admin (Hanya ASAS)'
              : 'Belum ada pengampu',
        is_own_subject: isOwnSubject,
        can_edit: canEdit,
      });
    }

    cards.sort(
      (a, b) =>
        a.kelas_urutan - b.kelas_urutan ||
        a.kelas.localeCompare(b.kelas) ||
        a.mapel_urutan - b.mapel_urutan
    );

    res.json({pengaturan, cards});
  });

  // F3: Get grade input sheet for (kelas, mapelId)
  app.get('/api/nilai', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kelas = String(req.query.kelas || '').trim();
    const mapelId = String(req.query.mapelId || '').trim();

    if (!kelas || !mapelId) {
      res.status(400).json({error: 'Parameter kelas dan mapelId wajib diisi.'});
      return;
    }

    const [mapel, pengaturan, userMappings, siswaList] = await Promise.all([
      dbGetMapelById(mapelId),
      dbGetPengaturan(),
      user.role === 'guru' ? dbListGuruMapel(user.id) : Promise.resolve([]),
      dbListSiswa(kelas),
    ]);

    if (!mapel) {
      res.status(404).json({error: 'Mata pelajaran tidak ditemukan.'});
      return;
    }

    const hasAssignment = userMappings.some((m) => m.kelas === kelas && m.mapel_id === mapelId);
    const isWaliOfClass = user.kelas_wali === kelas;

    if (!isAdminOrPanitia(user) && !hasAssignment && !isWaliOfClass) {
      res.status(403).json({error: 'Anda tidak memiliki akses ke kelas dan mata pelajaran ini.'});
      return;
    }

    const canEditSas = user.role === 'admin';
    const canEditRtRph =
      user.role !== 'panitia' &&
      !mapel.hanya_sas &&
      (user.role === 'admin' ||
        (pengaturan.input_dibuka && hasAssignment) ||
        (!pengaturan.input_dibuka && isWaliOfClass));

    const siswaIds = siswaList.map((s) => s.id);
    const nilaiList = await dbListNilai({mapelId, siswaIds});
    const nilaiMap = new Map(nilaiList.map((n) => [n.siswa_id, n]));

    const rows: GradeRow[] = siswaList.map((s) => {
      const val = nilaiMap.get(s.id);
      const sas = val?.sas ?? null;
      const rt = val?.rt ?? null;
      const rph = val?.rph ?? null;
      const nilaiAkhir = computeNilaiAkhir(sas, rt, rph, mapel.hanya_sas);
      return {
        siswa_id: s.id,
        nama: s.nama,
        kelas: s.kelas,
        mapel_id: mapel.id,
        sas,
        rt,
        rph,
        nilai_akhir: nilaiAkhir,
        remidi: isRemidi(nilaiAkhir, mapel.kkm),
        input_lengkap: isInputLengkap(sas, rt, rph, mapel.hanya_sas),
        diubah_pada: val?.diubah_pada ?? null,
      };
    });

    res.json({
      kelas,
      mapel,
      pengaturan,
      can_edit_sas: canEditSas,
      can_edit_rt_rph: canEditRtRph,
      rows,
    });
  });

  // F3: Auto-save grade cell
  app.patch('/api/nilai', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role === 'panitia') {
      res.status(403).json({error: 'Peran Panitia bersifat hanya-baca dan tidak dapat mengubah nilai.'});
      return;
    }
    const siswaId = String(req.body?.siswa_id || '').trim();
    const mapelId = String(req.body?.mapel_id || '').trim();

    if (!siswaId || !mapelId) {
      res.status(400).json({error: 'siswa_id dan mapel_id wajib diisi.'});
      return;
    }

    const hasSas = Object.prototype.hasOwnProperty.call(req.body || {}, 'sas');
    const hasRt = Object.prototype.hasOwnProperty.call(req.body || {}, 'rt');
    const hasRph = Object.prototype.hasOwnProperty.call(req.body || {}, 'rph');

    if (!hasSas && !hasRt && !hasRph) {
      res.status(400).json({error: 'Tidak ada kolom nilai yang dikirim.'});
      return;
    }

    const [siswa, mapel, pengaturan] = await Promise.all([
      dbFindSiswaById(siswaId),
      dbGetMapelById(mapelId),
      dbGetPengaturan(),
    ]);

    if (!siswa || !mapel) {
      res.status(404).json({error: 'Siswa atau mata pelajaran tidak ditemukan.'});
      return;
    }

    if (hasSas && user.role !== 'admin') {
      res.status(403).json({error: 'Hanya Admin yang boleh mengubah nilai ASAS.'});
      return;
    }

    if ((hasRt || hasRph) && mapel.hanya_sas) {
      res.status(400).json({error: `Mata pelajaran ${mapel.nama} hanya menggunakan nilai ASAS.`});
      return;
    }

    if (hasRt || hasRph) {
      if (user.role !== 'admin') {
        if (pengaturan.input_dibuka) {
          const mappings = await dbListGuruMapel(user.id);
          const hasAssign = mappings.some((m) => m.kelas === siswa.kelas && m.mapel_id === mapelId);
          if (!hasAssign) {
            res.status(403).json({error: 'Anda hanya dapat mengedit RT/RPH untuk kelas dan mapel yang Anda ampu.'});
            return;
          }
        } else if (user.kelas_wali !== siswa.kelas) {
          res.status(403).json({
            error: 'Input sudah ditutup. Hanya Wali Kelas yang bersangkutan atau Admin yang dapat mengedit nilai.',
          });
          return;
        }
      }
    }

    const existing = await dbGetNilaiOne(siswaId, mapelId);
    let nextSas = existing?.sas ?? null;
    let nextRt = existing?.rt ?? null;
    let nextRph = existing?.rph ?? null;

    if (hasSas) {
      const parsed = parseScoreValue(req.body.sas);
      if (!parsed.valid) {
        res.status(400).json({error: 'Nilai ASAS harus bilangan bulat antara 0 sampai 100.'});
        return;
      }
      nextSas = parsed.value;
    }
    if (hasRt) {
      const parsed = parseScoreValue(req.body.rt);
      if (!parsed.valid) {
        res.status(400).json({error: 'Nilai RT harus bilangan bulat antara 0 sampai 100.'});
        return;
      }
      nextRt = parsed.value;
    }
    if (hasRph) {
      const parsed = parseScoreValue(req.body.rph);
      if (!parsed.valid) {
        res.status(400).json({error: 'Nilai RPH harus bilangan bulat antara 0 sampai 100.'});
        return;
      }
      nextRph = parsed.value;
    }

    const nowIso = new Date().toISOString();
    await dbUpsertNilai({
      siswa_id: siswaId,
      mapel_id: mapelId,
      sas: nextSas,
      rt: nextRt,
      rph: nextRph,
      diubah_pada: nowIso,
      diubah_oleh: user.id,
    });

    const nilaiAkhir = computeNilaiAkhir(nextSas, nextRt, nextRph, mapel.hanya_sas);
    const updatedRow: GradeRow = {
      siswa_id: siswa.id,
      nama: siswa.nama,
      kelas: siswa.kelas,
      mapel_id: mapel.id,
      sas: nextSas,
      rt: nextRt,
      rph: nextRph,
      nilai_akhir: nilaiAkhir,
      remidi: isRemidi(nilaiAkhir, mapel.kkm),
      input_lengkap: isInputLengkap(nextSas, nextRt, nextRph, mapel.hanya_sas),
      diubah_pada: nowIso,
    };

    res.json({row: updatedRow});
  });

  // F4: Leger for a class (regular teacher only sees their own assigned subjects)
  app.get('/api/leger', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const requestedKelas = String(req.query.kelas || '').trim();

    const [userMappings, pengaturan, allKelas, activeMapel] = await Promise.all([
      isAdminOrPanitia(user) ? Promise.resolve([]) : dbListGuruMapel(user.id),
      dbGetPengaturan(),
      dbListKelas(true),
      dbListMapel(true),
    ]);

    const taughtClassSet = new Set(userMappings.map((m) => m.kelas));
    const accessibleKelas =
      isAdminOrPanitia(user)
        ? allKelas
        : allKelas.filter((k) => user.kelas_wali === k.nama || taughtClassSet.has(k.nama));

    if (accessibleKelas.length === 0) {
      res.status(403).json({error: 'Belum ada kelas yang terhubung dengan akun Anda.'});
      return;
    }

    const kelas =
      requestedKelas && accessibleKelas.some((k) => k.nama === requestedKelas)
        ? requestedKelas
        : requestedKelas
          ? ''
          : accessibleKelas[0].nama;

    if (!kelas) {
      res.status(403).json({error: 'Anda tidak memiliki akses leger untuk kelas ini.'});
      return;
    }

    const taughtMapelIds = userMappings.filter((m) => m.kelas === kelas).map((m) => m.mapel_id);
    const isWaliOfClass = user.kelas_wali === kelas;

    if (!isAdminOrPanitia(user) && !isWaliOfClass && taughtMapelIds.length === 0) {
      res.status(403).json({error: 'Anda tidak memiliki akses leger untuk kelas ini.'});
      return;
    }

    const visibleMapel =
      isAdminOrPanitia(user) || isWaliOfClass
        ? activeMapel
        : activeMapel.filter((m) => taughtMapelIds.includes(m.id));

    const siswaRows = await dbListSiswa(kelas);
    const siswaIds = siswaRows.map((s) => s.id);
    const nilaiRows = await dbListNilai({siswaIds});
    const nilaiByKey = new Map<string, {sas: number | null; rt: number | null; rph: number | null}>();
    for (const n of nilaiRows) {
      nilaiByKey.set(`${n.siswa_id}|${n.mapel_id}`, {sas: n.sas, rt: n.rt, rph: n.rph});
    }

    const students: LegerStudentRow[] = siswaRows.map((s) => {
      const byMapel: Record<string, LegerCell> = {};
      let terisiMapel = 0;

      for (const m of visibleMapel) {
        const raw = nilaiByKey.get(`${s.id}|${m.id}`);
        const sas = raw?.sas ?? null;
        const rt = raw?.rt ?? null;
        const rph = raw?.rph ?? null;
        const nilaiAkhir = computeNilaiAkhir(sas, rt, rph, m.hanya_sas);
        const lengkap = isInputLengkap(sas, rt, rph, m.hanya_sas);
        if (lengkap) terisiMapel++;
        byMapel[m.id] = {
          sas,
          rt,
          rph,
          nilai_akhir: nilaiAkhir,
          remidi: isRemidi(nilaiAkhir, m.kkm),
          input_lengkap: lengkap,
        };
      }

      return {
        siswa_id: s.id,
        nama: s.nama,
        kelas: s.kelas,
        terisi_mapel: terisiMapel,
        total_mapel: visibleMapel.length,
        nilai_by_mapel: byMapel,
      };
    });

    const canEditAllRtRph =
      user.role !== 'panitia' &&
      (user.role === 'admin' || (!pengaturan.input_dibuka && isWaliOfClass));
    const editableMapelIds =
      user.role === 'panitia'
        ? []
        : canEditAllRtRph
          ? visibleMapel.filter((m) => !m.hanya_sas).map((m) => m.id)
          : pengaturan.input_dibuka
            ? taughtMapelIds
            : [];

    res.json({
      kelas,
      pengaturan,
      mapel_list: visibleMapel,
      students,
      can_edit_all_rt_rph: canEditAllRtRph,
      can_edit_sas: user.role === 'admin',
      editable_mapel_ids: editableMapelIds,
      accessible_kelas: accessibleKelas,
    });
  });

  // F4: Remidi list scoped to accessible classes/mapels
  app.get('/api/remidi', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const filterKelas = String(req.query.kelas || '').trim();
    const filterMapelId = String(req.query.mapelId || '').trim();

    const [userMappings, mapelRows] = await Promise.all([
      isAdminOrPanitia(user) ? Promise.resolve([]) : dbListGuruMapel(user.id),
      dbListMapel(true),
    ]);

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    if (filterKelas) {
      siswaRows = await dbListSiswa(filterKelas);
    } else if (isAdminOrPanitia(user)) {
      siswaRows = await dbListSiswa();
    } else {
      const relevantKelas = Array.from(
        new Set([
          ...userMappings.map((m) => m.kelas),
          ...(user.kelas_wali ? [user.kelas_wali] : []),
        ])
      );
      siswaRows = await dbListSiswaByKelasList(relevantKelas);
    }

    const nilaiRows =
      siswaRows.length > 0
        ? await dbListNilai({
            mapelId: filterMapelId || undefined,
            siswaIds: siswaRows.map((s) => s.id),
          })
        : [];

    const taughtPairs = new Set(userMappings.map((m) => `${m.kelas}|${m.mapel_id}`));
    const nilaiMap = new Map<string, {sas: number | null; rt: number | null; rph: number | null}>();
    for (const n of nilaiRows) {
      nilaiMap.set(`${n.siswa_id}|${n.mapel_id}`, {sas: n.sas, rt: n.rt, rph: n.rph});
    }

    const items: RemidiItem[] = [];
    for (const s of siswaRows) {
      for (const m of mapelRows) {
        if (filterMapelId && m.id !== filterMapelId) continue;
        if (!isAdminOrPanitia(user)) {
          const allowed = user.kelas_wali === s.kelas || taughtPairs.has(`${s.kelas}|${m.id}`);
          if (!allowed) continue;
        }
        const raw = nilaiMap.get(`${s.id}|${m.id}`);
        const sas = raw?.sas ?? null;
        const rt = raw?.rt ?? null;
        const rph = raw?.rph ?? null;
        const na = computeNilaiAkhir(sas, rt, rph, m.hanya_sas);
        if (na !== null && isRemidi(na, m.kkm)) {
          items.push({
            siswa_id: s.id,
            siswa_nama: s.nama,
            kelas: s.kelas,
            mapel_id: m.id,
            mapel_nama: m.nama,
            kkm: m.kkm,
            hanya_sas: m.hanya_sas,
            sas,
            rt,
            rph,
            nilai_akhir: na,
          });
        }
      }
    }

    res.json({items});
  });

  // F5: Completeness Matrix (Admin = all classes, Wali Kelas = own kelas_wali only, Regular Guru = 403)
  app.get('/api/kelengkapan', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;

    if (user.role === 'guru' && !user.kelas_wali) {
      res.status(403).json({
        error: 'Menu Kelengkapan hanya tersedia untuk Wali Kelas, Panitia, dan Admin.',
      });
      return;
    }

    const [pengaturan, kelasRows, mapelRows, mappings, profiles] = await Promise.all([
      dbGetPengaturan(),
      dbListKelas(true),
      dbListMapel(true),
      dbListGuruMapel(),
      dbListProfiles(true),
    ]);

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    let nilaiRows: Awaited<ReturnType<typeof dbListNilai>> = [];
    if (isAdminOrPanitia(user)) {
      [siswaRows, nilaiRows] = await Promise.all([dbListSiswa(), dbListNilai()]);
    } else if (user.kelas_wali) {
      siswaRows = await dbListSiswa(user.kelas_wali);
      if (siswaRows.length > 0) {
        nilaiRows = await dbListNilai({siswaIds: siswaRows.map((s) => s.id)});
      }
    }

    const profileNameMap = new Map(profiles.map((p) => [p.id, p.nama]));
    const guruByCell = new Map<string, string[]>();

    for (const gm of mappings) {
      const key = `${gm.kelas}|${gm.mapel_id}`;
      const list = guruByCell.get(key) || [];
      const gName = profileNameMap.get(gm.guru_id);
      if (gName && !list.includes(gName)) list.push(gName);
      guruByCell.set(key, list);
    }

    const visibleKelas = kelasRows.filter((k) => {
      if (isAdminOrPanitia(user)) return true;
      return user.kelas_wali === k.nama;
    });

    const siswaByKelas = new Map<string, string[]>();
    for (const s of siswaRows) {
      const list = siswaByKelas.get(s.kelas) || [];
      list.push(s.id);
      siswaByKelas.set(s.kelas, list);
    }

    const nilaiIndex = new Map<string, {sas: number | null; rt: number | null; rph: number | null}>();
    for (const n of nilaiRows) {
      nilaiIndex.set(`${n.siswa_id}|${n.mapel_id}`, {sas: n.sas, rt: n.rt, rph: n.rph});
    }

    const cells: CompletenessCell[] = [];
    for (const k of visibleKelas) {
      const sIds = siswaByKelas.get(k.nama) || [];
      for (const m of mapelRows) {
        let rtRphTerisi = 0;
        let sasTerisi = 0;
        let nilaiAkhirTerisi = 0;
        let terisi = 0;
        for (const sid of sIds) {
          const val = nilaiIndex.get(`${sid}|${m.id}`);
          const sas = val?.sas ?? null;
          const rt = val?.rt ?? null;
          const rph = val?.rph ?? null;
          if (!m.hanya_sas && rt !== null && rph !== null) {
            rtRphTerisi++;
          }
          if (sas !== null) {
            sasTerisi++;
          }
          if (computeNilaiAkhir(sas, rt, rph, m.hanya_sas) !== null) {
            nilaiAkhirTerisi++;
          }
          if (isInputLengkap(sas, rt, rph, m.hanya_sas)) {
            terisi++;
          }
        }
        cells.push({
          kelas: k.nama,
          mapel_id: m.id,
          mapel_nama: m.nama,
          hanya_sas: m.hanya_sas,
          total_siswa: sIds.length,
          rt_rph_terisi: rtRphTerisi,
          sas_terisi: sasTerisi,
          nilai_akhir_terisi: nilaiAkhirTerisi,
          terisi,
          belum: Math.max(0, sIds.length - terisi),
          lengkap: sIds.length > 0 && terisi === sIds.length,
          guru_names: guruByCell.get(`${k.nama}|${m.id}`) || [],
        });
      }
    }

    res.json({
      pengaturan,
      kelas_list: visibleKelas,
      mapel_list: mapelRows,
      cells,
    });
  });

  // ================== ADMIN ROUTES ==================

  app.patch('/api/admin/pengaturan', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const updates: Record<string, unknown> = {};
    if (typeof req.body?.input_dibuka === 'boolean') {
      updates.input_dibuka = req.body.input_dibuka;
    }
    if (typeof req.body?.menu_rapor_aktif === 'boolean') {
      updates.menu_rapor_aktif = req.body.menu_rapor_aktif;
    }
    if (typeof req.body?.nama_sekolah === 'string' && req.body.nama_sekolah.trim()) {
      updates.nama_sekolah = req.body.nama_sekolah.trim().slice(0, 120);
    }
    if (typeof req.body?.judul_sumatif === 'string' && req.body.judul_sumatif.trim()) {
      updates.judul_sumatif = req.body.judul_sumatif.trim().slice(0, 120);
    }
    if (typeof req.body?.nama_app === 'string' && req.body.nama_app.trim()) {
      updates.nama_app = req.body.nama_app.trim().slice(0, 60);
    }
    if (typeof req.body?.logo_url === 'string') {
      const trimmedLogo = req.body.logo_url.trim();
      if (trimmedLogo === '') {
        updates.logo_url = '';
      } else {
        const isSafePath = trimmedLogo.startsWith('/') && !trimmedLogo.startsWith('//');
        const isSafeHttp = /^https?:\/\/.+/i.test(trimmedLogo);
        const isSafeRasterDataUri =
          /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmedLogo);
        if (!isSafePath && !isSafeHttp && !isSafeRasterDataUri) {
          res.status(400).json({
            error: 'Format logo tidak valid. Gunakan URL http/https atau unggah gambar PNG/JPG/WebP.',
          });
          return;
        }
        if (trimmedLogo.length > 450_000) {
          res.status(400).json({
            error: 'Ukuran gambar logo terlalu besar. Gunakan gambar di bawah 300 KB.',
          });
          return;
        }
        updates.logo_url = trimmedLogo;
      }
    }
    if (typeof req.body?.waha_function_name === 'string' && req.body.waha_function_name.trim()) {
      updates.waha_function_name = req.body.waha_function_name.trim();
    }
    if (typeof req.body?.npsn === 'string') {
      updates.npsn = req.body.npsn.trim().slice(0, 30);
    }
    if (typeof req.body?.alamat_sekolah === 'string') {
      updates.alamat_sekolah = req.body.alamat_sekolah.trim().slice(0, 200);
    }
    if (typeof req.body?.semester === 'string' && req.body.semester.trim()) {
      updates.semester = req.body.semester.trim().slice(0, 30);
    }
    if (typeof req.body?.tahun_ajaran === 'string' && req.body.tahun_ajaran.trim()) {
      updates.tahun_ajaran = req.body.tahun_ajaran.trim().slice(0, 30);
    }
    if (typeof req.body?.kota_ttd === 'string' && req.body.kota_ttd.trim()) {
      updates.kota_ttd = req.body.kota_ttd.trim().slice(0, 60);
    }
    if (typeof req.body?.tanggal_rapor === 'string' && req.body.tanggal_rapor.trim()) {
      updates.tanggal_rapor = req.body.tanggal_rapor.trim().slice(0, 60);
    }
    if (typeof req.body?.nama_kepsek === 'string' && req.body.nama_kepsek.trim()) {
      updates.nama_kepsek = req.body.nama_kepsek.trim().slice(0, 120);
    }
    if (typeof req.body?.nip_kepsek === 'string') {
      updates.nip_kepsek = req.body.nip_kepsek.trim().slice(0, 60);
    }

    const updated = await dbUpdatePengaturan(updates);
    res.json({pengaturan: updated});
  });

  app.post('/api/admin/seed-defaults', requireAuth, requireAdmin, async (_req: AuthedRequest, res) => {
    await seedDefaultKelasAndMapel();
    res.json({ok: true});
  });

  // Dynamic Kelas CRUD
  app.get('/api/admin/kelas', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const kelas = await dbListKelas(false);
    res.json({kelas});
  });

  app.post('/api/admin/kelas', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const nama = String(req.body?.nama || '').trim();
    const urutan = Number.isFinite(Number(req.body?.urutan)) ? Number(req.body.urutan) : 99;
    if (!nama) {
      res.status(400).json({error: 'Nama kelas wajib diisi.'});
      return;
    }
    const kelas = await dbUpsertKelas(nama, urutan);
    res.json({kelas});
  });

  app.patch('/api/admin/kelas/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const updates: Record<string, unknown> = {};
    if (typeof req.body?.nama === 'string' && req.body.nama.trim()) {
      updates.nama = req.body.nama.trim();
    }
    if (Number.isFinite(Number(req.body?.urutan))) {
      updates.urutan = Number(req.body.urutan);
    }
    if (typeof req.body?.aktif === 'boolean') {
      updates.aktif = req.body.aktif;
    }
    const kelas = await dbUpdateKelas(req.params.id, updates);
    res.json({kelas});
  });

  app.delete('/api/admin/kelas/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const result = await dbDeleteOrArchiveKelas(req.params.id);
    res.json(result);
  });

  // Dynamic Mapel CRUD & KKM
  app.get('/api/admin/mapel', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const mapel = await dbListMapel(false);
    res.json({mapel});
  });

  app.post('/api/admin/mapel', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const nama = String(req.body?.nama || '').trim();
    const urutan = Number.isFinite(Number(req.body?.urutan)) ? Number(req.body.urutan) : 99;
    const kkmParsed = parseScoreValue(req.body?.kkm ?? 75);
    const hanyaSas = Boolean(req.body?.hanya_sas);

    if (!nama) {
      res.status(400).json({error: 'Nama mapel wajib diisi.'});
      return;
    }
    if (!kkmParsed.valid || kkmParsed.value === null) {
      res.status(400).json({error: 'KKM harus angka 0 sampai 100.'});
      return;
    }

    const mapel = await dbUpsertMapel({
      nama,
      urutan,
      kkm: kkmParsed.value,
      hanya_sas: hanyaSas,
    });
    res.json({mapel});
  });

  app.patch('/api/admin/mapel/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const updates: Partial<MapelItem> = {};
    if (typeof req.body?.nama === 'string' && req.body.nama.trim()) {
      updates.nama = req.body.nama.trim();
    }
    if (Number.isFinite(Number(req.body?.urutan))) {
      updates.urutan = Number(req.body.urutan);
    }
    if (req.body?.kkm !== undefined) {
      const kkmParsed = parseScoreValue(req.body.kkm);
      if (!kkmParsed.valid || kkmParsed.value === null) {
        res.status(400).json({error: 'KKM harus bilangan bulat 0 sampai 100.'});
        return;
      }
      updates.kkm = kkmParsed.value;
    }
    if (typeof req.body?.hanya_sas === 'boolean') {
      updates.hanya_sas = req.body.hanya_sas;
    }
    if (typeof req.body?.aktif === 'boolean') {
      updates.aktif = req.body.aktif;
    }
    const mapel = await dbUpdateMapel(req.params.id, updates);
    res.json({mapel});
  });

  app.delete('/api/admin/mapel/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const result = await dbDeleteOrArchiveMapel(req.params.id);
    res.json(result);
  });

  // Admin: Manage Guru, Panitia & Admin Profiles
  app.get('/api/admin/profiles', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const all = await dbListProfiles(false);
    res.json({
      profiles: all.map(({pin_hash: _ignored, ...rest}) => rest),
    });
  });

  app.post('/api/admin/profiles', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const nama = String(req.body?.nama || '').trim();
    const rawRole = String(req.body?.role || '').trim().toLowerCase();
    const role: UserRole = rawRole === 'admin' ? 'admin' : rawRole === 'panitia' ? 'panitia' : 'guru';
    const kelasWali = req.body?.kelas_wali ? String(req.body.kelas_wali).trim() : null;
    const nomorWa = normalizeWaNumber(String(req.body?.nomor_wa || ''));
    const pin = String(req.body?.pin || '').trim();

    if (!nama) {
      res.status(400).json({error: 'Nama wajib diisi.'});
      return;
    }
    if (!isValidPinFormat(pin)) {
      res.status(400).json({error: 'PIN awal harus 4 digit angka.'});
      return;
    }

    const profile = await dbCreateProfile({
      nama,
      role,
      kelas_wali: kelasWali || null,
      nomor_wa: nomorWa,
      pin_hash: hashPin(pin),
    });
    res.json({profile});
  });

  app.patch('/api/admin/profiles/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const updates: Record<string, unknown> = {};

    if (typeof req.body?.nama === 'string' && req.body.nama.trim()) {
      updates.nama = req.body.nama.trim();
    }
    if (req.body?.role === 'admin' || req.body?.role === 'guru' || req.body?.role === 'panitia') {
      updates.role = req.body.role;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'kelas_wali')) {
      updates.kelas_wali = req.body.kelas_wali ? String(req.body.kelas_wali).trim() : null;
    }
    if (typeof req.body?.nomor_wa === 'string') {
      updates.nomor_wa = normalizeWaNumber(req.body.nomor_wa);
    }
    if (typeof req.body?.aktif === 'boolean') {
      updates.aktif = req.body.aktif;
    }
    if (req.body?.unlock === true) {
      updates.terkunci = false;
      updates.gagal_login = 0;
    }
    if (typeof req.body?.reset_pin === 'string' && req.body.reset_pin.trim()) {
      const newPin = req.body.reset_pin.trim();
      if (!isValidPinFormat(newPin)) {
        res.status(400).json({error: 'PIN baru harus 4 digit angka.'});
        return;
      }
      updates.pin_hash = hashPin(newPin);
      updates.terkunci = false;
      updates.gagal_login = 0;
    }

    const profile = await dbUpdateProfile(req.params.id, updates);
    res.json({profile});
  });

  app.delete('/api/admin/profiles/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const targetId = req.params.id;
    if (targetId === req.user!.id) {
      res.status(400).json({error: 'Tidak dapat menghapus akun yang sedang Anda gunakan.'});
      return;
    }

    const target = await dbFindProfileById(targetId);
    if (!target) {
      res.status(404).json({error: 'Akun tidak ditemukan.'});
      return;
    }

    if (target.role === 'admin') {
      const allProfiles = await dbListProfiles(false);
      const otherAdmins = allProfiles.filter(
        (p) => p.id !== targetId && p.role === 'admin' && p.aktif
      );
      if (otherAdmins.length === 0) {
        res.status(400).json({error: 'Minimal harus tersisa satu akun Admin aktif.'});
        return;
      }
    }

    const result = await dbDeleteProfile(targetId);
    res.json(result);
  });

  // Admin: Manage Guru-Mapel Mappings
  app.get('/api/admin/mappings', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const mappings = await dbListMappingsWithNames();
    res.json({mappings});
  });

  app.post('/api/admin/mappings', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const guruId = String(req.body?.guru_id || '').trim();
    const kelas = String(req.body?.kelas || '').trim();
    const mapelId = String(req.body?.mapel_id || '').trim();
    if (!guruId || !kelas || !mapelId) {
      res.status(400).json({error: 'Guru, kelas, dan mapel wajib dipilih.'});
      return;
    }
    const mapping = await dbUpsertGuruMapel(guruId, kelas, mapelId);
    res.json({mapping});
  });

  app.patch('/api/admin/mappings/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const allMappings = await dbListGuruMapel();
    const existing = allMappings.find((m) => m.id === req.params.id);
    if (!existing) {
      res.status(404).json({error: 'Pemetaan tidak ditemukan.'});
      return;
    }

    const guruId =
      typeof req.body?.guru_id === 'string' && req.body.guru_id.trim()
        ? req.body.guru_id.trim()
        : existing.guru_id;
    const kelas =
      typeof req.body?.kelas === 'string' && req.body.kelas.trim()
        ? req.body.kelas.trim()
        : existing.kelas;
    const mapelId =
      typeof req.body?.mapel_id === 'string' && req.body.mapel_id.trim()
        ? req.body.mapel_id.trim()
        : existing.mapel_id;

    const mapping = await dbUpdateGuruMapel(req.params.id, {
      guru_id: guruId,
      kelas,
      mapel_id: mapelId,
    });
    res.json({mapping});
  });

  app.delete('/api/admin/mappings/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    await dbDeleteGuruMapel(req.params.id);
    res.json({deleted: true});
  });

  // Admin: Manage Siswa (CRUD for imported/manual students)
  app.get('/api/admin/siswa', requireAuth, requireAdminRead, async (req: AuthedRequest, res) => {
    const filterKelas = typeof req.query.kelas === 'string' ? req.query.kelas.trim() : undefined;
    const includeInactive = req.query.include_inactive === 'true';
    const siswa = await dbListSiswa(filterKelas || undefined, !includeInactive);
    res.json({siswa});
  });

  app.post('/api/admin/siswa', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const nama = String(req.body?.nama || '').trim();
    const kelas = String(req.body?.kelas || '').trim();
    const nisn = normalizeNisn(req.body?.nisn);
    if (!nama || !kelas) {
      res.status(400).json({error: 'Nama siswa dan kelas wajib diisi.'});
      return;
    }
    const existingKelas = await dbListKelas(false);
    if (!existingKelas.some((k) => k.nama === kelas)) {
      const nextOrder = existingKelas.reduce((max, k) => Math.max(max, k.urutan), 0) + 1;
      await dbUpsertKelas(kelas, nextOrder);
    }
    const siswa = await dbInsertSiswa(nama, kelas, nisn || undefined);
    res.json({siswa});
  });

  app.patch('/api/admin/siswa/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const updates: Record<string, unknown> = {};
    if (typeof req.body?.nama === 'string' && req.body.nama.trim()) {
      updates.nama = req.body.nama.trim();
    }
    if (typeof req.body?.kelas === 'string' && req.body.kelas.trim()) {
      updates.kelas = req.body.kelas.trim();
    }
    if (typeof req.body?.aktif === 'boolean') {
      updates.aktif = req.body.aktif;
    }
    if (Object.keys(updates).length === 0) {
      res.status(400).json({error: 'Tidak ada data siswa yang diubah.'});
      return;
    }
    const siswa = await dbUpdateSiswa(req.params.id, updates);
    res.json({siswa});
  });

  app.delete('/api/admin/siswa/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const result = await dbDeleteOrArchiveSiswa(req.params.id);
    res.json(result);
  });

  // Admin & Wali Kelas: Student Identity for Rapor Halaman 1
  app.get('/api/admin/siswa-identitas', requireAuth, requireAdminRead, async (req: AuthedRequest, res) => {
    const filterKelas = typeof req.query.kelas === 'string' ? req.query.kelas.trim() : undefined;
    const includeInactive = req.query.include_inactive === 'true';
    const result = await dbListSiswaIdentitas(filterKelas || undefined, !includeInactive);
    res.json({
      siswa: result.rows,
      migration_required: result.migration_required,
    });
  });

  app.patch('/api/admin/siswa/:id/identitas', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role === 'panitia') {
      res.status(403).json({error: 'Peran Panitia bersifat hanya-baca.'});
      return;
    }

    const existing = await dbFindSiswaById(req.params.id);
    if (!existing) {
      res.status(404).json({error: 'Siswa tidak ditemukan.'});
      return;
    }

    if (user.role !== 'admin' && user.kelas_wali !== existing.kelas) {
      res.status(403).json({error: 'Anda tidak memiliki akses mengubah identitas siswa kelas ini.'});
      return;
    }

    const identityKeys = [
      'nis',
      'nisn',
      'jenis_kelamin',
      'tempat_lahir',
      'tanggal_lahir',
      'agama',
      'status_keluarga',
      'anak_ke',
      'alamat',
      'sekolah_asal',
      'diterima_kelas',
      'diterima_tanggal',
      'nama_ayah',
      'nama_ibu',
      'pekerjaan_ayah',
      'pekerjaan_ibu',
    ] as const;

    const updates: Record<string, string> = {};
    for (const k of identityKeys) {
      if (typeof req.body?.[k] === 'string') {
        updates[k] = req.body[k].trim().slice(0, k === 'alamat' ? 250 : 120);
      }
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({error: 'Tidak ada data identitas yang diperbarui.'});
      return;
    }

    const siswa = await dbUpdateSiswaIdentitas(req.params.id, updates);
    res.json({siswa});
  });

  // Admin TSV Import: Identitas Siswa (Rapor Halaman 1, NISN-first matching)
  app.post('/api/admin/import/identitas-siswa', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const autoCreateKelas = Boolean(req.body?.auto_create_kelas ?? true);

    if (rows.length === 0) {
      res.status(400).json({error: 'Tidak ada baris identitas siswa untuk diimpor.'});
      return;
    }

    const [existingKelas, existingSiswaBundle] = await Promise.all([
      dbListKelas(false),
      dbListSiswaIdentitas(undefined, false),
    ]);
    const existingSiswa = existingSiswaBundle.rows;

    const kelasMap = new Map(existingKelas.map((k) => [k.nama, k]));
    let nextKelasOrder = existingKelas.reduce((max, k) => Math.max(max, k.urutan), 0) + 1;

    const existingByNisn = new Map<string, {id: string; nama: string; kelas: string}>();
    const existingByKelasNama = new Map<string, {id: string; nama: string; kelas: string}>();
    for (const s of existingSiswa) {
      const cleanNisn = normalizeNisn(s.nisn);
      if (cleanNisn && !existingByNisn.has(cleanNisn)) {
        existingByNisn.set(cleanNisn, {id: s.id, nama: s.nama, kelas: s.kelas});
      }
      existingByKelasNama.set(`${s.kelas}|${normalizeName(s.nama)}`, {
        id: s.id,
        nama: s.nama,
        kelas: s.kelas,
      });
    }

    const upsertMap = new Map<
      string,
      {
        id?: string;
        nama: string;
        kelas: string;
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
    >();

    let created = 0;
    let updated = 0;
    let matchedByNisn = 0;
    let matchedByName = 0;
    const errors: string[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const kelas = String(r?.kelas || '').trim();
      const rawNama = String(r?.nama || '').trim();
      const cleanNisn = normalizeNisn(r?.nisn);

      if (!kelas || !rawNama) {
        errors.push(`Baris ${idx + 1}: Kelas atau Nama Siswa kosong.`);
        continue;
      }

      const existingK = kelasMap.get(kelas);
      if (!existingK) {
        if (!autoCreateKelas) {
          errors.push(`Baris ${idx + 1}: Kelas "${kelas}" belum terdaftar.`);
          continue;
        }
        const createdK = await dbUpsertKelas(kelas, nextKelasOrder++);
        kelasMap.set(kelas, createdK);
      } else if (!existingK.aktif) {
        const reactivated = await dbUpsertKelas(kelas, existingK.urutan);
        kelasMap.set(kelas, reactivated);
      }

      const byNisn = cleanNisn ? existingByNisn.get(cleanNisn) : undefined;
      const byNameKey = `${kelas}|${normalizeName(rawNama)}`;
      const byName = existingByKelasNama.get(byNameKey);
      const matched = byNisn || byName;

      const dedupKey = matched ? `id:${matched.id}` : cleanNisn ? `nisn:${cleanNisn}` : `kn:${byNameKey}`;

      if (matched) {
        if (!upsertMap.has(dedupKey)) {
          updated++;
          if (byNisn) {
            matchedByNisn++;
          } else {
            matchedByName++;
          }
        }
      } else if (!upsertMap.has(dedupKey)) {
        created++;
      }

      const clean = (v: unknown, maxLen = 120) => String(v ?? '').trim().slice(0, maxLen);

      upsertMap.set(dedupKey, {
        ...(matched ? {id: matched.id} : {}),
        kelas: matched ? matched.kelas : kelas,
        nama: matched ? matched.nama : rawNama,
        nis: clean(r?.nis),
        nisn: cleanNisn.slice(0, 40),
        jenis_kelamin: clean(r?.jenis_kelamin),
        tempat_lahir: clean(r?.tempat_lahir),
        tanggal_lahir: clean(r?.tanggal_lahir),
        agama: clean(r?.agama) || 'Islam',
        status_keluarga: clean(r?.status_keluarga),
        anak_ke: clean(r?.anak_ke),
        alamat: clean(r?.alamat, 250),
        sekolah_asal: clean(r?.sekolah_asal),
        diterima_kelas: clean(r?.diterima_kelas),
        diterima_tanggal: clean(r?.diterima_tanggal),
        nama_ayah: clean(r?.nama_ayah),
        nama_ibu: clean(r?.nama_ibu),
        pekerjaan_ayah: clean(r?.pekerjaan_ayah),
        pekerjaan_ibu: clean(r?.pekerjaan_ibu),
      });
    }

    const payloads = Array.from(upsertMap.values());
    if (payloads.length > 0) {
      await dbBatchUpsertSiswaIdentitas(payloads);
    }

    res.json({
      created,
      updated,
      matched_by_nisn: matchedByNisn,
      matched_by_name: matchedByName,
      errors,
    });
  });

  // Admin TSV Import 1: Siswa + ASAS (wide format, NISN-first matching, preserves existing RT & RPH)
  app.post('/api/admin/import/siswa-sas', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const autoCreateKelas = Boolean(req.body?.auto_create_kelas ?? true);

    if (rows.length === 0) {
      res.status(400).json({error: 'Tidak ada baris data siswa untuk diimpor.'});
      return;
    }

    const [existingKelas, existingMapel, existingSiswaBundle, existingNilai] = await Promise.all([
      dbListKelas(false),
      dbListMapel(true),
      dbListSiswaIdentitas(undefined, false),
      dbListNilai(),
    ]);
    const existingSiswa = existingSiswaBundle.rows;

    const kelasMap = new Map(existingKelas.map((k) => [k.nama, k]));
    let nextKelasOrder = existingKelas.reduce((max, k) => Math.max(max, k.urutan), 0) + 1;

    const mapelByNormalizedName = new Map<string, string>();
    for (const m of existingMapel) {
      mapelByNormalizedName.set(normalizeName(m.nama), m.id);
    }

    const siswaByNisn = new Map<string, {id: string; aktif: boolean; nama: string; kelas: string; nisn: string}>();
    const siswaByKey = new Map<string, {id: string; aktif: boolean; nama: string; kelas: string; nisn: string}>();
    for (const s of existingSiswa) {
      const cleanNisn = normalizeNisn(s.nisn);
      if (cleanNisn && !siswaByNisn.has(cleanNisn)) {
        siswaByNisn.set(cleanNisn, s);
      }
      siswaByKey.set(`${s.kelas}|${normalizeName(s.nama)}`, s);
    }

    const nilaiMap = new Map(
      existingNilai.map((n) => [`${n.siswa_id}|${n.mapel_id}`, n])
    );

    let insertedStudents = 0;
    let updatedStudents = 0;
    let matchedByNisn = 0;
    let matchedByName = 0;
    const errors: string[] = [];

    const validRows: Array<{
      rowIdx: number;
      kelas: string;
      nama: string;
      nisn: string;
      matchedId?: string;
      key: string;
      scores: Record<string, unknown>;
    }> = [];
    const studentsToUpsert = new Map<string, {nama: string; kelas: string; nisn?: string}>();
    const matchedSiswaIdsToUpdateNisn = new Map<string, {nisn?: string; reactivate?: boolean}>();

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const kelas = String(r?.kelas || '').trim();
      const nama = String(r?.nama || '').trim();
      const nisn = normalizeNisn(r?.nisn);
      const scores = (r?.scores && typeof r.scores === 'object' ? r.scores : {}) as Record<string, unknown>;

      if (!kelas && !nama && !nisn) {
        errors.push(`Baris ${idx + 1}: Data siswa kosong.`);
        continue;
      }

      if (kelas) {
        const existingK = kelasMap.get(kelas);
        if (!existingK) {
          if (!autoCreateKelas) {
            errors.push(`Baris ${idx + 1}: Kelas "${kelas}" belum terdaftar.`);
            continue;
          }
          const createdK = await dbUpsertKelas(kelas, nextKelasOrder++);
          kelasMap.set(kelas, createdK);
        } else if (!existingK.aktif) {
          const reactivated = await dbUpsertKelas(kelas, existingK.urutan);
          kelasMap.set(kelas, reactivated);
        }
      }

      const byNisn = nisn ? siswaByNisn.get(nisn) : undefined;
      const key = `${kelas}|${normalizeName(nama)}`;
      const byName = kelas && nama ? siswaByKey.get(key) : undefined;
      const existingS = byNisn || byName;

      if (!existingS) {
        if (!kelas || !nama) {
          errors.push(`Baris ${idx + 1}: NISN "${nisn || '-'}" belum terdaftar dan Kelas/Nama kosong.`);
          continue;
        }
        const upsertKey = nisn ? `nisn:${nisn}` : key;
        if (!studentsToUpsert.has(upsertKey)) {
          studentsToUpsert.set(upsertKey, {nama, kelas, ...(nisn ? {nisn} : {})});
          insertedStudents++;
        }
        validRows.push({rowIdx: idx, kelas, nama, nisn, key: upsertKey, scores});
      } else {
        if (byNisn) {
          matchedByNisn++;
        } else {
          matchedByName++;
        }
        if (!existingS.aktif) {
          matchedSiswaIdsToUpdateNisn.set(existingS.id, {
            ...(matchedSiswaIdsToUpdateNisn.get(existingS.id) || {}),
            reactivate: true,
          });
        }
        if (nisn && !existingS.nisn) {
          matchedSiswaIdsToUpdateNisn.set(existingS.id, {
            ...(matchedSiswaIdsToUpdateNisn.get(existingS.id) || {}),
            nisn,
          });
        }
        updatedStudents++;
        validRows.push({
          rowIdx: idx,
          kelas: existingS.kelas,
          nama: existingS.nama,
          nisn: nisn || existingS.nisn,
          matchedId: existingS.id,
          key,
          scores,
        });
      }
    }

    if (matchedSiswaIdsToUpdateNisn.size > 0) {
      await Promise.all(
        Array.from(matchedSiswaIdsToUpdateNisn.entries()).map(async ([sid, patch]) => {
          if (patch.reactivate) {
            await dbUpdateSiswa(sid, {aktif: true});
          }
          if (patch.nisn) {
            try {
              await dbUpdateSiswaIdentitas(sid, {nisn: patch.nisn});
            } catch {
              // ignore if schema not migrated yet
            }
          }
        })
      );
    }

    const newlyInsertedByKey = new Map<string, string>();
    if (studentsToUpsert.size > 0) {
      const savedStudents = await dbBatchInsertSiswa(Array.from(studentsToUpsert.values()));
      for (const s of savedStudents) {
        const knKey = `${s.kelas}|${normalizeName(s.nama)}`;
        siswaByKey.set(knKey, {...s, nisn: ''});
        newlyInsertedByKey.set(knKey, s.id);
      }
    }

    const nowIso = new Date().toISOString();
    const nilaiUpsertMap = new Map<
      string,
      {
        siswa_id: string;
        mapel_id: string;
        sas: number | null;
        rt: number | null;
        rph: number | null;
        diubah_pada: string;
        diubah_oleh: string | null;
      }
    >();

    for (const vr of validRows) {
      const siswaId =
        vr.matchedId ||
        (vr.nisn ? siswaByNisn.get(vr.nisn)?.id : undefined) ||
        newlyInsertedByKey.get(`${vr.kelas}|${normalizeName(vr.nama)}`) ||
        siswaByKey.get(`${vr.kelas}|${normalizeName(vr.nama)}`)?.id;
      if (!siswaId) continue;

      for (const [colName, rawScore] of Object.entries(vr.scores)) {
        const mapelId = mapelByNormalizedName.get(normalizeName(colName));
        if (!mapelId) continue;
        const parsed = parseScoreValue(rawScore);
        if (!parsed.valid) {
          errors.push(`Baris ${vr.rowIdx + 1} (${vr.nama || vr.nisn} - ${colName}): Nilai tidak valid.`);
          continue;
        }
        if (parsed.value === null) continue;

        const nKey = `${siswaId}|${mapelId}`;
        const prev = nilaiUpsertMap.get(nKey) || nilaiMap.get(nKey);
        nilaiUpsertMap.set(nKey, {
          siswa_id: siswaId,
          mapel_id: mapelId,
          sas: parsed.value,
          rt: prev?.rt ?? null,
          rph: prev?.rph ?? null,
          diubah_pada: nowIso,
          diubah_oleh: req.user!.id,
        });
      }
    }

    const nilaiPayloads = Array.from(nilaiUpsertMap.values());
    if (nilaiPayloads.length > 0) {
      await dbBatchUpsertNilai(nilaiPayloads);
    }

    res.json({
      inserted_students: insertedStudents,
      updated_students: updatedStudents,
      matched_by_nisn: matchedByNisn,
      matched_by_name: matchedByName,
      updated_sas: nilaiPayloads.length,
      errors,
    });
  });

  // Admin TSV Import 2: Daftar Guru
  app.post('/api/admin/import/guru', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const overwritePin = Boolean(req.body?.overwrite_pin);

    if (rows.length === 0) {
      res.status(400).json({error: 'Tidak ada data guru untuk diimpor.'});
      return;
    }

    const [existingProfiles, existingKelas] = await Promise.all([
      dbListProfiles(false),
      dbListKelas(false),
    ]);

    const profileByName = new Map(existingProfiles.map((p) => [normalizeName(p.nama), p.id]));
    const kelasSet = new Set(existingKelas.map((k) => k.nama));
    let nextKelasOrder = existingKelas.reduce((max, k) => Math.max(max, k.urutan), 0) + 1;

    let created = 0;
    let updated = 0;
    const errors: string[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const nama = String(r?.nama || '').trim();
      const nomorWa = normalizeWaNumber(String(r?.nomor_wa || ''));
      const pinAwal = String(r?.pin_awal || '').trim();
      const rawRole = String(r?.role || '').trim().toLowerCase();
      const role: UserRole = rawRole === 'admin' ? 'admin' : rawRole === 'panitia' ? 'panitia' : 'guru';
      const kelasWali = String(r?.kelas_wali || '').trim() || null;

      if (!nama) {
        errors.push(`Baris ${idx + 1}: Nama guru kosong.`);
        continue;
      }

      if (kelasWali && !kelasSet.has(kelasWali)) {
        await dbUpsertKelas(kelasWali, nextKelasOrder++);
        kelasSet.add(kelasWali);
      }

      const existingId = profileByName.get(normalizeName(nama));
      if (!existingId) {
        if (!isValidPinFormat(pinAwal)) {
          errors.push(`Baris ${idx + 1} (${nama}): Akun baru wajib memiliki PIN awal 4 digit.`);
          continue;
        }
        const inserted = await dbCreateProfile({
          nama,
          role,
          kelas_wali: kelasWali,
          nomor_wa: nomorWa,
          pin_hash: hashPin(pinAwal),
        });
        profileByName.set(normalizeName(nama), inserted.id);
        created++;
      } else {
        const updatePayload: Record<string, unknown> = {
          role,
          kelas_wali: kelasWali,
          nomor_wa: nomorWa,
          aktif: true,
        };
        if (overwritePin && isValidPinFormat(pinAwal)) {
          updatePayload.pin_hash = hashPin(pinAwal);
          updatePayload.terkunci = false;
          updatePayload.gagal_login = 0;
        }
        await dbUpdateProfile(existingId, updatePayload);
        updated++;
      }
    }

    res.json({created, updated, errors});
  });

  // Admin TSV Import 3: Pemetaan Guru, Kelas & Mapel
  app.post('/api/admin/import/pemetaan', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const replaceExisting = Boolean(req.body?.replace_existing);

    if (rows.length === 0) {
      res.status(400).json({error: 'Tidak ada data pemetaan untuk diimpor.'});
      return;
    }

    const [profiles, kelasRows, mapelRows] = await Promise.all([
      dbListProfiles(true),
      dbListKelas(true),
      dbListMapel(true),
    ]);

    const guruByName = new Map(profiles.map((p) => [normalizeName(p.nama), p.id]));
    const kelasByName = new Map(kelasRows.map((k) => [normalizeName(k.nama), k.nama]));
    const mapelByName = new Map(mapelRows.map((m) => [normalizeName(m.nama), m.id]));

    const validPairs: Array<{guru_id: string; kelas: string; mapel_id: string}> = [];
    const errors: string[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const guruNama = String(r?.guru_nama || '').trim();
      const kelasNama = String(r?.kelas || '').trim();
      const mapelNama = String(r?.mapel_nama || '').trim();

      const guruId = guruByName.get(normalizeName(guruNama));
      const kelas = kelasByName.get(normalizeName(kelasNama));
      const mapelId = mapelByName.get(normalizeName(mapelNama));

      if (!guruId) {
        errors.push(`Baris ${idx + 1}: Guru "${guruNama}" tidak ditemukan.`);
        continue;
      }
      if (!kelas) {
        errors.push(`Baris ${idx + 1}: Kelas "${kelasNama}" tidak terdaftar.`);
        continue;
      }
      if (!mapelId) {
        errors.push(`Baris ${idx + 1}: Mapel "${mapelNama}" tidak terdaftar.`);
        continue;
      }
      validPairs.push({guru_id: guruId, kelas, mapel_id: mapelId});
    }

    if (replaceExisting && validPairs.length > 0) {
      await dbClearAllGuruMapel();
    }

    let inserted = 0;
    for (const pair of validPairs) {
      await dbUpsertGuruMapel(pair.guru_id, pair.kelas, pair.mapel_id);
      inserted++;
    }

    res.json({inserted, errors});
  });

  // Admin TSV Import 4: Daftar Mata Pelajaran
  app.post('/api/admin/import/mapel', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const updateExisting = Boolean(req.body?.update_existing ?? true);

    if (rows.length === 0) {
      res.status(400).json({error: 'Tidak ada data mata pelajaran untuk diimpor.'});
      return;
    }

    const existingMapel = await dbListMapel(false);
    const mapelByName = new Map(existingMapel.map((m) => [normalizeName(m.nama), m]));
    let nextOrder = existingMapel.reduce((max, m) => Math.max(max, m.urutan), 0) + 1;

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const nama = String(r?.nama || '').trim();
      if (!nama) {
        errors.push(`Baris ${idx + 1}: Nama mata pelajaran kosong.`);
        continue;
      }

      const rawKkm = r?.kkm !== undefined && String(r.kkm).trim() !== '' ? r.kkm : 75;
      const kkmParsed = parseScoreValue(rawKkm);
      if (!kkmParsed.valid || kkmParsed.value === null) {
        errors.push(`Baris ${idx + 1} (${nama}): KKM harus bilangan bulat 0 sampai 100.`);
        continue;
      }

      const rawHanya = String(r?.hanya_sas ?? '').trim().toLowerCase();
      const hanyaSas =
        rawHanya === 'ya' ||
        rawHanya === 'yes' ||
        rawHanya === 'true' ||
        rawHanya === '1' ||
        rawHanya === 'sas' ||
        rawHanya === 'sat' ||
        rawHanya === 'asas' ||
        rawHanya === 'asat' ||
        rawHanya === 'asts' ||
        rawHanya.startsWith('hanya');

      const rawUrutan = String(r?.urutan ?? '').trim();
      const urutan =
        rawUrutan !== '' && Number.isFinite(Number(rawUrutan))
          ? Math.max(1, Math.round(Number(rawUrutan)))
          : nextOrder++;

      const existing = mapelByName.get(normalizeName(nama));
      if (existing) {
        if (!updateExisting) {
          skipped++;
          continue;
        }
        const saved = await dbUpdateMapel(existing.id, {
          kkm: kkmParsed.value,
          hanya_sas: hanyaSas,
          urutan,
          aktif: true,
        });
        mapelByName.set(normalizeName(nama), saved);
        updated++;
      } else {
        const saved = await dbUpsertMapel({
          nama,
          urutan,
          kkm: kkmParsed.value,
          hanya_sas: hanyaSas,
        });
        mapelByName.set(normalizeName(nama), saved);
        created++;
      }
    }

    res.json({created, updated, skipped, errors});
  });

  // Admin: WAHA Preview (via Supabase Edge Function)
  app.post('/api/admin/waha/preview', requireAuth, requireAdminRead, async (req: AuthedRequest, res) => {
    const tipe = String(req.body?.tipe || 'pengingat') as WahaTargetType;
    const manualMessage = String(req.body?.manual_message || '').trim();
    const broadcastFilter = String(req.body?.target_filter || 'semua_guru');

    const [pengaturan, profiles, kelasRows, mapelRows, siswaRows, nilaiRows, mappings] =
      await Promise.all([
        dbGetPengaturan(),
        dbListProfiles(true),
        dbListKelas(true),
        dbListMapel(true),
        dbListSiswa(),
        dbListNilai(),
        dbListGuruMapel(),
      ]);

    const mapelMap = new Map(mapelRows.map((m) => [m.id, m]));
    const siswaByKelas = new Map<string, string[]>();
    for (const s of siswaRows) {
      const list = siswaByKelas.get(s.kelas) || [];
      list.push(s.id);
      siswaByKelas.set(s.kelas, list);
    }

    const nilaiIndex = new Map<string, {sas: number | null; rt: number | null; rph: number | null}>();
    for (const n of nilaiRows) {
      nilaiIndex.set(`${n.siswa_id}|${n.mapel_id}`, {sas: n.sas, rt: n.rt, rph: n.rph});
    }

    const cellStatus = new Map<string, {total: number; terisi: number; lengkap: boolean}>();
    for (const k of kelasRows) {
      const sIds = siswaByKelas.get(k.nama) || [];
      for (const m of mapelRows) {
        let terisi = 0;
        for (const sid of sIds) {
          const v = nilaiIndex.get(`${sid}|${m.id}`);
          if (isInputLengkap(v?.sas ?? null, v?.rt ?? null, v?.rph ?? null, m.hanya_sas)) {
            terisi++;
          }
        }
        cellStatus.set(`${k.nama}|${m.id}`, {
          total: sIds.length,
          terisi,
          lengkap: sIds.length > 0 && terisi === sIds.length,
        });
      }
    }

    const recipients: WahaPreviewRecipient[] = [];

    if (tipe === 'pengingat') {
      const incompleteByGuru = new Map<string, string[]>();
      for (const gm of mappings) {
        const st = cellStatus.get(`${gm.kelas}|${gm.mapel_id}`);
        const mInfo = mapelMap.get(gm.mapel_id);
        if (!st || !mInfo || mInfo.hanya_sas) continue;
        if (!st.lengkap && st.total > 0) {
          const list = incompleteByGuru.get(gm.guru_id) || [];
          list.push(`• ${gm.kelas} - ${mInfo.nama} (${st.terisi}/${st.total} siswa)`);
          incompleteByGuru.set(gm.guru_id, list);
        }
      }

      for (const p of profiles) {
        const items = incompleteByGuru.get(p.id);
        if (!items || items.length === 0) continue;
        const pesan =
          `Assalamu'alaikum ${p.nama},\n` +
          `Pengingat pengisian nilai ${pengaturan.judul_sumatif} (${pengaturan.nama_sekolah}).\n\n` +
          `Kelas & mapel yang belum lengkap:\n${items.join('\n')}\n\n` +
          `Mohon segera dilengkapi melalui aplikasi Nilai Sumatif. Terima kasih.`;
        recipients.push({
          penerima_id: p.id,
          penerima_nama: p.nama,
          role: p.role,
          kelas_wali: p.kelas_wali,
          nomor_wa: p.nomor_wa || '',
          pesan,
          detail_ringkas: `${items.length} mapel belum lengkap`,
          selected: Boolean(p.nomor_wa),
        });
      }
    } else if (tipe === 'wali_lengkap') {
      for (const p of profiles) {
        if (!p.kelas_wali) continue;
        const sIds = siswaByKelas.get(p.kelas_wali) || [];
        if (sIds.length === 0) continue;
        let allDone = true;
        for (const m of mapelRows) {
          const st = cellStatus.get(`${p.kelas_wali}|${m.id}`);
          if (!st || !st.lengkap) {
            allDone = false;
            break;
          }
        }
        if (!allDone) continue;
        const pesan =
          `Assalamu'alaikum ${p.nama},\n` +
          `Kabar baik: seluruh nilai mata pelajaran untuk kelas *${p.kelas_wali}* (${sIds.length} siswa) sudah lengkap 100%.\n\n` +
          `Silakan cek leger dan daftar remidi di aplikasi ${pengaturan.nama_sekolah}.`;
        recipients.push({
          penerima_id: p.id,
          penerima_nama: p.nama,
          role: p.role,
          kelas_wali: p.kelas_wali,
          nomor_wa: p.nomor_wa || '',
          pesan,
          detail_ringkas: `Wali kelas ${p.kelas_wali} · Lengkap 100%`,
          selected: Boolean(p.nomor_wa),
        });
      }
    } else if (tipe === 'ringkasan') {
      const lines: string[] = [];
      let totalCells = 0;
      let completeCells = 0;
      for (const k of kelasRows) {
        let kDone = 0;
        for (const m of mapelRows) {
          totalCells++;
          const st = cellStatus.get(`${k.nama}|${m.id}`);
          if (st?.lengkap) {
            kDone++;
            completeCells++;
          }
        }
        lines.push(`• Kelas ${k.nama}: ${kDone}/${mapelRows.length} mapel lengkap`);
      }
      const summaryMsg =
        `Ringkasan Kelengkapan ${pengaturan.judul_sumatif}\n${pengaturan.nama_sekolah}\n\n` +
        `Total lengkap: ${completeCells}/${totalCells} sel mapel\n\n` +
        `${lines.join('\n')}`;

      for (const p of profiles) {
        if (p.role !== 'admin') continue;
        recipients.push({
          penerima_id: p.id,
          penerima_nama: p.nama,
          role: 'admin',
          kelas_wali: p.kelas_wali,
          nomor_wa: p.nomor_wa || '',
          pesan: summaryMsg,
          detail_ringkas: 'Admin sekolah',
          selected: Boolean(p.nomor_wa),
        });
      }
    } else if (tipe === 'broadcast') {
      const incompleteGuruIds = new Set<string>();
      for (const gm of mappings) {
        const st = cellStatus.get(`${gm.kelas}|${gm.mapel_id}`);
        const mInfo = mapelMap.get(gm.mapel_id);
        if (st && mInfo && !mInfo.hanya_sas && !st.lengkap && st.total > 0) {
          incompleteGuruIds.add(gm.guru_id);
        }
      }

      for (const p of profiles) {
        if (broadcastFilter === 'wali_kelas' && !p.kelas_wali) continue;
        if (broadcastFilter === 'belum_lengkap' && !incompleteGuruIds.has(p.id)) continue;
        if (broadcastFilter === 'guru_saja' && p.role !== 'guru') continue;

        const template =
          manualMessage ||
          `Assalamu'alaikum {nama}, mohon memeriksa informasi terbaru terkait ${pengaturan.judul_sumatif} di aplikasi Nilai Sumatif.`;

        const rendered = template
          .replace(/\{nama\}/gi, p.nama)
          .replace(/\{kelas_wali\}/gi, p.kelas_wali || '-');

        recipients.push({
          penerima_id: p.id,
          penerima_nama: p.nama,
          role: p.role,
          kelas_wali: p.kelas_wali,
          nomor_wa: p.nomor_wa || '',
          pesan: rendered,
          detail_ringkas: p.kelas_wali ? `Wali ${p.kelas_wali}` : p.role === 'admin' ? 'Admin' : 'Guru',
          selected: Boolean(p.nomor_wa),
        });
      }
    }

    res.json({
      waha_function_name: pengaturan.waha_function_name || getDefaultWahaFunctionName(),
      recipients,
    });
  });

  // Admin: Send WAHA messages via Supabase Edge Function
  app.post('/api/admin/waha/send', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const tipe = String(req.body?.tipe || 'broadcast') as WahaTargetType;
    const recipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
    const pengaturan = await dbGetPengaturan();
    const fnName =
      typeof req.body?.waha_function_name === 'string' && req.body.waha_function_name.trim()
        ? req.body.waha_function_name.trim()
        : pengaturan.waha_function_name || getDefaultWahaFunctionName();

    if (recipients.length === 0) {
      res.status(400).json({error: 'Pilih minimal satu penerima sebelum mengirim.'});
      return;
    }

    const supabase = getSupabaseAdmin();
    const results: Array<{
      penerima_id: string | null;
      penerima_nama: string;
      nomor_wa: string;
      status: 'terkirim' | 'gagal';
      error_detail: string | null;
    }> = [];

    for (const item of recipients) {
      const penerimaId = item?.penerima_id || null;
      const penerimaNama = String(item?.penerima_nama || 'Penerima');
      const nomorWa = String(item?.nomor_wa || '');
      const pesan = String(item?.pesan || '').trim();

      if (!pesan) {
        results.push({
          penerima_id: penerimaId,
          penerima_nama: penerimaNama,
          nomor_wa: nomorWa,
          status: 'gagal',
          error_detail: 'Isi pesan kosong.',
        });
        continue;
      }

      const sent = await sendWahaViaSupabaseEdge(supabase, nomorWa, pesan, fnName);
      const status = sent.ok ? 'terkirim' : 'gagal';
      const errorDetail = sent.ok ? null : sent.error || 'Gagal mengirim pesan';

      await dbInsertWaLog({
        tipe,
        penerima_id: penerimaId,
        penerima_nama: penerimaNama,
        nomor_wa: normalizeWaNumber(nomorWa) || nomorWa,
        pesan,
        status,
        error_detail: errorDetail,
        dikirim_oleh: req.user!.id,
      });

      results.push({
        penerima_id: penerimaId,
        penerima_nama: penerimaNama,
        nomor_wa: normalizeWaNumber(nomorWa) || nomorWa,
        status,
        error_detail: errorDetail,
      });
    }

    res.json({results});
  });

  app.get('/api/admin/waha/logs', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const logs = await dbListWaLogs();
    res.json({logs});
  });

  // ================== FASE 3: RAPOR WALI KELAS (NON-MAPEL) ==================

  app.get('/api/rapor/kelas-data', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const isAdminRead = isAdminOrPanitia(user);
    if (!isAdminRead && !user.kelas_wali) {
      res.status(403).json({error: 'Hanya Wali Kelas, Admin, atau Panitia yang memiliki akses data rapor.'});
      return;
    }

    const [pengaturan, allKelas] = await Promise.all([dbGetPengaturan(), dbListKelas(true)]);
    if (!pengaturan.menu_rapor_aktif) {
      res.status(403).json({error: 'Menu Rapor saat ini dinonaktifkan oleh Admin.'});
      return;
    }
    const accessibleKelas = isAdminRead
      ? allKelas
      : allKelas.filter((k) => k.nama === user.kelas_wali);

    const requestedKelas = typeof req.query.kelas === 'string' ? req.query.kelas.trim() : '';
    const targetKelas = isAdminRead
      ? requestedKelas || accessibleKelas[0]?.nama || ''
      : user.kelas_wali || '';

    if (requestedKelas && !isAdminRead && requestedKelas !== user.kelas_wali) {
      res.status(403).json({error: 'Anda hanya dapat mengakses data rapor kelas perwalian Anda.'});
      return;
    }

    if (!targetKelas) {
      res.json({
        kelas: '',
        accessible_kelas: accessibleKelas,
        pengaturan,
        students: [],
        profil_lulusan: [],
        program_unggulan: [],
        ekskul: [],
        catatan: [],
        migration_required: false,
      });
      return;
    }

    const studentBundle = await dbListSiswaIdentitas(targetKelas, true);
    const students = studentBundle.rows;
    const raporBundle = await dbGetRaporKelasBundle(students.map((s) => s.id));

    res.json({
      kelas: targetKelas,
      accessible_kelas: accessibleKelas,
      pengaturan,
      students,
      profil_lulusan: raporBundle.profil_lulusan,
      program_unggulan: raporBundle.program_unggulan,
      ekskul: raporBundle.ekskul,
      catatan: raporBundle.catatan,
      migration_required: studentBundle.migration_required || raporBundle.migration_required,
    });
  });

  app.put('/api/rapor/siswa/:siswaId', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role === 'panitia') {
      res.status(403).json({error: 'Peran Panitia bersifat hanya-baca.'});
      return;
    }
    const pengaturan = await dbGetPengaturan();
    if (!pengaturan.menu_rapor_aktif) {
      res.status(403).json({error: 'Menu Rapor saat ini dinonaktifkan oleh Admin.'});
      return;
    }

    const siswa = await dbFindSiswaById(req.params.siswaId);
    if (!siswa) {
      res.status(404).json({error: 'Siswa tidak ditemukan.'});
      return;
    }

    if (user.role !== 'admin' && user.kelas_wali !== siswa.kelas) {
      res.status(403).json({error: 'Anda tidak memiliki akses mengubah rapor siswa kelas ini.'});
      return;
    }

    const rawProfil = Array.isArray(req.body?.profil_lulusan)
      ? req.body.profil_lulusan.map((p: Record<string, unknown>) => ({
          dimensi_kode: Number(p?.dimensi_kode),
          predikat: String(p?.predikat ?? '').slice(0, 80),
          deskripsi: String(p?.deskripsi ?? '').slice(0, 1000),
        }))
      : undefined;

    let programPayload:
      | {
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
        }
      | undefined;

    if (req.body?.program_unggulan && typeof req.body.program_unggulan === 'object') {
      const rawProg = req.body.program_unggulan as Record<string, unknown>;
      const rawUtama = rawProg.utama as Record<string, unknown> | null | undefined;
      const rawKanvas = rawProg.kanvas as Record<string, unknown> | null | undefined;

      let utama: {
        program: 'Kitab Kuning' | 'Tahfizh';
        kelas_program: string;
        predikat: string;
        keterangan: string;
      } | null = null;

      if (rawUtama && typeof rawUtama === 'object') {
        const progName = String(rawUtama.program || '').trim();
        if (progName !== 'Kitab Kuning' && progName !== 'Tahfizh') {
          res.status(400).json({error: 'Program utama hanya boleh Kitab Kuning atau Tahfizh.'});
          return;
        }
        utama = {
          program: progName,
          kelas_program: String(rawUtama.kelas_program ?? '').slice(0, 80),
          predikat: String(rawUtama.predikat ?? '').slice(0, 80),
          keterangan: String(rawUtama.keterangan ?? '').slice(0, 500),
        };
      }

      const kanvas =
        rawKanvas && typeof rawKanvas === 'object'
          ? {
              kelas_program: String(rawKanvas.kelas_program ?? '').slice(0, 80),
              predikat: String(rawKanvas.predikat ?? '').slice(0, 80),
              keterangan: String(rawKanvas.keterangan ?? '').slice(0, 500),
            }
          : null;

      programPayload = {utama, kanvas};
    }

    const rawEkskul = Array.isArray(req.body?.ekskul)
      ? req.body.ekskul.slice(0, 10).map((e: Record<string, unknown>) => ({
          nama_ekskul: String(e?.nama_ekskul ?? '').slice(0, 120),
          predikat: String(e?.predikat ?? '').slice(0, 60),
          keterangan: String(e?.keterangan ?? '').slice(0, 500),
        }))
      : undefined;

    let catatanPayload:
      | {sakit: number; izin: number; tanpa_keterangan: number; catatan_wali: string}
      | undefined;

    if (req.body?.catatan && typeof req.body.catatan === 'object') {
      const c = req.body.catatan as Record<string, unknown>;
      const parseDays = (v: unknown) => {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) return 0;
        return Math.min(365, Math.round(n));
      };
      catatanPayload = {
        sakit: parseDays(c.sakit),
        izin: parseDays(c.izin),
        tanpa_keterangan: parseDays(c.tanpa_keterangan),
        catatan_wali: String(c.catatan_wali ?? '').slice(0, 1500),
      };
    }

    const saved = await dbSaveRaporSiswa({
      siswaId: siswa.id,
      userId: user.id,
      profil_lulusan: rawProfil,
      program_unggulan: programPayload,
      ekskul: rawEkskul,
      catatan: catatanPayload,
    });

    res.json({siswa_id: siswa.id, ...saved});
  });

  app.post('/api/rapor/kelas/batch-catatan', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role === 'panitia') {
      res.status(403).json({error: 'Peran Panitia bersifat hanya-baca.'});
      return;
    }
    const pengaturan = await dbGetPengaturan();
    if (!pengaturan.menu_rapor_aktif) {
      res.status(403).json({error: 'Menu Rapor saat ini dinonaktifkan oleh Admin.'});
      return;
    }

    const kelas = String(req.body?.kelas || '').trim();
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!kelas || rows.length === 0) {
      res.status(400).json({error: 'Kelas dan daftar catatan siswa wajib diisi.'});
      return;
    }
    if (user.role !== 'admin' && user.kelas_wali !== kelas) {
      res.status(403).json({error: 'Anda tidak memiliki akses menyimpan data kelas ini.'});
      return;
    }

    const classStudents = await dbListSiswa(kelas, true);
    const allowedIds = new Set(classStudents.map((s) => s.id));
    const parseDays = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.min(365, Math.round(n)) : 0;
    };

    const validRows = rows
      .filter((r: Record<string, unknown>) => allowedIds.has(String(r?.siswa_id || '')))
      .map((r: Record<string, unknown>) => ({
        siswa_id: String(r.siswa_id),
        sakit: parseDays(r.sakit),
        izin: parseDays(r.izin),
        tanpa_keterangan: parseDays(r.tanpa_keterangan),
        catatan_wali: String(r.catatan_wali ?? '').slice(0, 1500),
      }));

    await dbBatchSaveRaporAbsensiCatatan(validRows, user.id);
    res.json({saved: validRows.length});
  });

  // Global API error fallback
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const rawMessage = err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
    if (rawMessage.toLowerCase().includes('row-level security policy')) {
      res.status(500).json({
        error: `${rawMessage} — Pastikan SUPABASE_SERVICE_ROLE_KEY diisi dengan kunci service_role (atau sb_secret_...), bukan kunci anon / sb_publishable_.`,
      });
      return;
    }
    res.status(500).json({error: rawMessage});
  });

  return app;
}

const app = createApiApp();
export default app;
