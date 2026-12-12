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
  KanvasAssignmentCard,
  KanvasSheetResponse,
  KanvasSheetStudentRow,
  LegerCell,
  LegerStudentRow,
  MapelItem,
  MentorKanvasMapping,
  ProgramKelasItem,
  RaporProgramNama,
  RemidiItem,
  SessionUser,
  TeachingAssignmentCard,
  UserRole,
  WahaPreviewRecipient,
  WahaTargetType,
  WaliReminderMapelItem,
  WaliReminderPreviewResponse,
  WaliReminderTeacherItem,
} from '../src/types.js';
import {
  convertNilaiToPredikat,
  findKonversiSourceMapel,
  normalizeKonversiConfig,
} from '../src/lib/programKonversi.js';
import {
  hasPermission,
  normalizeAccountOverride,
  normalizeRoleAccessMatrix,
} from '../src/lib/permissions.js';
import {
  getMapelDeadlineStatus,
  normalizeDateInput,
  normalizeDeadlineInput,
} from '../src/lib/deadline.js';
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
  dbBatchSaveKanvasScores,
  dbBatchSaveRaporAbsensiCatatan,
  dbBatchSaveRaporCapaianMapel,
  dbBatchUpsertNilai,
  dbBatchUpsertProgramKelas,
  dbBatchUpsertRaporProgramMappings,
  dbBatchUpsertSiswaIdentitas,
  dbClearAllGuruMapel,
  dbCopyTujuanPembelajaranFromKelas,
  dbCreateMentorKanvas,
  dbCreateProfile,
  dbCreateTujuanPembelajaran,
  dbDeleteGuruMapel,
  dbDeleteMentorKanvas,
  dbDeleteOrArchiveKelas,
  dbDeleteOrArchiveMapel,
  dbDeleteOrArchiveProgramKelas,
  dbDeleteOrArchiveSiswa,
  dbDeleteOrArchiveTujuanPembelajaran,
  dbDeleteProfile,
  dbFindProfileById,
  dbFindProfileByIdCached,
  dbFindSiswaById,
  dbGetMapelById,
  dbGetNilaiOne,
  dbGetPengaturan,
  dbGetRaporKelasBundle,
  dbGetTujuanPembelajaranById,
  dbInsertSiswa,
  dbInsertWaLog,
  dbListAllRaporProgram,
  dbListAllTpSummary,
  dbListCapaianSummary,
  dbListGuruMapel,
  dbListKelas,
  dbListMapel,
  dbListMapelWithMeta,
  dbListMappingsWithNames,
  dbListMentorKanvas,
  dbListNilai,
  dbListOtherKelasWithTp,
  dbListProfiles,
  dbListProfilesWithMeta,
  dbListProgramKelas,
  dbListRaporCapaianMapel,
  dbListSiswa,
  dbListSiswaByKelasList,
  dbListSiswaIdentitas,
  dbListTujuanPembelajaran,
  dbListWaLogs,
  dbReactivateSiswaByIds,
  dbReorderKelas,
  dbReorderMapel,
  dbReorderProgramKelas,
  dbReorderTujuanPembelajaran,
  dbSaveRaporSiswa,
  dbUpdateGuruMapel,
  dbUpdateKelas,
  dbUpdateMapel,
  dbUpdatePengaturan,
  dbUpdateProfile,
  dbUpdateProgramKelas,
  dbUpdateSiswa,
  dbUpdateSiswaIdentitas,
  dbUpdateTujuanPembelajaran,
  dbUpsertGuruMapel,
  dbUpsertKelas,
  dbUpsertMapel,
  dbUpsertNilai,
  dbUpsertProgramKelas,
  normalizeWahaGroups,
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
const DEFAULT_MAPEL: Array<{nama: string; nama_rapor: string; kkm: number; hanya_sas: boolean}> = [
  {nama: 'PAI', nama_rapor: 'Pendidikan Agama Islam dan Budi Pekerti', kkm: 75, hanya_sas: false},
  {nama: 'Aswaja', nama_rapor: 'Pendidikan Aswaja dan Ke-NU-an', kkm: 75, hanya_sas: false},
  {nama: 'B. Arab', nama_rapor: 'Bahasa Arab', kkm: 75, hanya_sas: false},
  {nama: 'PKn', nama_rapor: 'Pendidikan Pancasila', kkm: 75, hanya_sas: false},
  {nama: 'PJOK', nama_rapor: 'Pendidikan Jasmani, Olahraga, dan Kesehatan', kkm: 75, hanya_sas: false},
  {nama: 'B. Inggris', nama_rapor: 'Bahasa Inggris', kkm: 75, hanya_sas: false},
  {nama: 'B. Indonesia', nama_rapor: 'Bahasa Indonesia', kkm: 75, hanya_sas: false},
  {nama: 'IPS', nama_rapor: 'Ilmu Pengetahuan Sosial', kkm: 75, hanya_sas: false},
  {nama: 'Matematika', nama_rapor: 'Matematika', kkm: 75, hanya_sas: false},
  {nama: 'IPA', nama_rapor: 'Ilmu Pengetahuan Alam', kkm: 75, hanya_sas: false},
  {nama: 'Bahasa Daerah', nama_rapor: 'Bahasa Daerah', kkm: 75, hanya_sas: false},
  {nama: 'P2AT', nama_rapor: 'P2AT', kkm: 75, hanya_sas: true},
];

interface AuthedRequest extends Request {
  user?: SessionUser;
}

async function seedDefaultKelasAndMapel() {
  for (let i = 0; i < DEFAULT_KELAS.length; i++) {
    await dbUpsertKelas(DEFAULT_KELAS[i], i + 1);
  }
  const {migration_required: mapelColMissing} = await dbListMapelWithMeta(false);
  for (let i = 0; i < DEFAULT_MAPEL.length; i++) {
    const m = DEFAULT_MAPEL[i];
    await dbUpsertMapel({
      nama: m.nama,
      ...(mapelColMissing ? {} : {nama_rapor: m.nama_rapor}),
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
    akses_override: profile.akses_override || {},
  };
  next();
}

function isAdminOrPanitia(user?: SessionUser): boolean {
  return user?.role === 'admin' || user?.role === 'panitia';
}

function evaluateRtRphEditAccess(params: {
  user: SessionUser;
  pengaturan: Awaited<ReturnType<typeof dbGetPengaturan>>;
  mapel: Pick<MapelItem, 'nama' | 'hanya_sas' | 'tanggal_ujian' | 'deadline_rt_rph'>;
  kelas: string;
  isAssignedTeacher: boolean;
  nowMs?: number;
}): {canEdit: boolean; reason?: string} {
  const {user, pengaturan, mapel, kelas, isAssignedTeacher, nowMs = Date.now()} = params;

  if (mapel.hanya_sas) {
    return {
      canEdit: false,
      reason: `Mata pelajaran ${mapel.nama} hanya menggunakan nilai ASAS.`,
    };
  }

  if (user.role === 'admin') {
    return {canEdit: true};
  }

  const canEditOwn = hasPermission(user, pengaturan, 'nilai.edit_own');
  const canEditWaliAll = hasPermission(user, pengaturan, 'nilai.edit_wali_all');
  const canBypassDeadline = hasPermission(user, pengaturan, 'nilai.bypass_deadline');
  const isWaliOfClass = Boolean(user.kelas_wali && user.kelas_wali === kelas);

  const allowedOwn = Boolean(isAssignedTeacher && canEditOwn);
  const allowedWali = Boolean(isWaliOfClass && canEditWaliAll);

  if (!allowedOwn && !allowedWali) {
    return {
      canEdit: false,
      reason:
        user.role === 'panitia'
          ? 'Akun Anda tidak memiliki izin mengedit nilai RT/RPH pada kelas dan mapel ini.'
          : 'Anda tidak memiliki izin mengedit nilai RT/RPH untuk kelas & mapel ini.',
    };
  }

  if (canBypassDeadline) {
    return {canEdit: true};
  }

  if (!pengaturan.input_dibuka) {
    if (allowedWali) {
      return {canEdit: true};
    }
    return {
      canEdit: false,
      reason:
        'Periode input nilai saat ini ditutup oleh Admin (hanya Wali Kelas berwenang atau akun dengan izin bypass yang dapat mengubah).',
    };
  }

  const deadlineInfo = getMapelDeadlineStatus(mapel, nowMs);
  if (deadlineInfo.has_deadline && deadlineInfo.is_expired) {
    return {
      canEdit: false,
      reason: `Tenggat pengisian nilai RT/RPH mapel ${mapel.nama} telah berakhir pada ${deadlineInfo.deadline_label}.`,
    };
  }

  return {canEdit: true};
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
          input_cp_tp_dibuka: p.input_cp_tp_dibuka ?? true,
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
        akses_override: created.akses_override || {},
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
        akses_override: profile.akses_override || {},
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

  // Dashboard overview (tracks RT/RPH readiness independently from SAS & Nilai Akhir + Fase 2/3)
  app.get('/api/dasbor', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const [pengaturan, kelasRows, mapelRows, mappings, profiles, tpRes] = await Promise.all([
      dbGetPengaturan(),
      dbListKelas(true),
      dbListMapel(true),
      dbListGuruMapel(),
      dbListProfiles(true),
      dbListAllTpSummary(),
    ]);

    const hasScopeAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    let nilaiRows: Awaited<ReturnType<typeof dbListNilai>> = [];
    let capaianRows: Array<{siswa_id: string; mapel_id: string; deskripsi_capaian: string}> = [];
    if (hasScopeAll) {
      const [sRows, nRows, cRes] = await Promise.all([
        dbListSiswa(),
        dbListNilai(),
        dbListCapaianSummary(),
      ]);
      siswaRows = sRows;
      nilaiRows = nRows;
      capaianRows = cRes.rows;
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
          const sIds = siswaRows.map((s) => s.id);
          const [nRows, cRes] = await Promise.all([
            dbListNilai({siswaIds: sIds}),
            dbListCapaianSummary({siswaIds: sIds}),
          ]);
          nilaiRows = nRows;
          capaianRows = cRes.rows;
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

    const capaianFilledSet = new Set<string>();
    for (const c of capaianRows) {
      if (c.deskripsi_capaian.trim().length > 0) {
        capaianFilledSet.add(`${c.siswa_id}|${c.mapel_id}`);
      }
    }

    const userTaughtPairs = new Set(
      mappings.filter((m) => m.guru_id === user.id).map((m) => `${m.kelas}|${m.mapel_id}`)
    );

    const activePairs: Array<{kelas: string; mapel: MapelItem}> = [];
    for (const k of kelasRows) {
      for (const m of mapelRows) {
        const key = `${k.nama}|${m.id}`;
        if (hasScopeAll || userTaughtPairs.has(key)) {
          activePairs.push({kelas: k.nama, mapel: m});
        }
      }
    }

    let rtRphDoneTotal = 0;
    let rtRphEligibleTotal = 0;
    let sasDoneTotal = 0;
    let naDoneTotal = 0;
    let capaianDoneTotal = 0;
    let capaianEligibleTotal = 0;
    let slotTotal = 0;
    let totalRemidi = 0;
    const distinctStudentsInScope = new Set<string>();

    const mapelAgg = new Map<string, DashboardMapelProgress>();
    for (const m of mapelRows) {
      mapelAgg.set(m.id, {
        mapel_id: m.id,
        mapel_nama: m.nama,
        hanya_sas: m.hanya_sas,
        tanggal_ujian: m.tanggal_ujian || '',
        deadline_rt_rph: m.deadline_rt_rph || '',
        kkm: m.kkm,
        total_siswa: 0,
        rt_rph_terisi: 0,
        sas_terisi: 0,
        nilai_akhir_terisi: 0,
        remidi_count: 0,
        tp_count: 0,
        capaian_terisi: 0,
      });
    }

    for (const pair of activePairs) {
      const sIds = siswaByKelas.get(pair.kelas) || [];
      if (sIds.length === 0) continue;
      const m = pair.mapel;
      const agg = mapelAgg.get(m.id)!;
      agg.total_siswa += sIds.length;
      agg.tp_count = (agg.tp_count || 0) + (tpRes.counts.get(`${pair.kelas}|${m.id}`) || 0);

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
          capaianEligibleTotal++;
          if (capaianFilledSet.has(`${sid}|${m.id}`)) {
            capaianDoneTotal++;
            agg.capaian_terisi = (agg.capaian_terisi || 0) + 1;
          }
        } else if (capaianFilledSet.has(`${sid}|${m.id}`)) {
          agg.capaian_terisi = (agg.capaian_terisi || 0) + 1;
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
      let wCapaianDone = 0;
      let wCapaianEligible = 0;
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
            wCapaianEligible++;
            if (capaianFilledSet.has(`${sid}|${m.id}`)) wCapaianDone++;
          }
          if (sas !== null) wSasDone++;
          const na = computeNilaiAkhir(sas, rt, rph, m.hanya_sas);
          if (na !== null) {
            wNaDone++;
            if (isRemidi(na, m.kkm)) wRemidi++;
          }
        }
      }

      let raporWaliSummary: NonNullable<DashboardData['wali_kelas_summary']>['rapor_wali_summary'] = null;
      if ((pengaturan.menu_rapor_aktif || user.role === 'admin') && waliSIds.length > 0) {
        const raporBundle = await dbGetRaporKelasBundle(waliSIds);
        if (!raporBundle.migration_required) {
          const profilCounts = new Map<string, Set<number>>();
          for (const p of raporBundle.profil_lulusan) {
            if (p.predikat.trim() || p.deskripsi.trim()) {
              const set = profilCounts.get(p.siswa_id) || new Set<number>();
              set.add(p.dimensi_kode);
              profilCounts.set(p.siswa_id, set);
            }
          }
          const progBySiswa = new Map<
            string,
            {utama?: (typeof raporBundle.program_unggulan)[number]; kanvas?: (typeof raporBundle.program_unggulan)[number]}
          >();
          for (const pr of raporBundle.program_unggulan) {
            const entry = progBySiswa.get(pr.siswa_id) || {};
            if (pr.kategori === 'utama') entry.utama = pr;
            if (pr.kategori === 'kanvas') entry.kanvas = pr;
            progBySiswa.set(pr.siswa_id, entry);
          }
          const catatanSet = new Set<string>();
          for (const c of raporBundle.catatan) {
            if (c.catatan_wali.trim().length > 0) {
              catatanSet.add(c.siswa_id);
            }
          }

          const konversiConfig = normalizeKonversiConfig(pengaturan.konversi_program);
          const konversiSourceMapel = konversiConfig.aktif
            ? findKonversiSourceMapel(mapelRows, konversiConfig)
            : null;
          const konversiScoreBySiswa = new Map<string, number | null>();
          if (konversiSourceMapel) {
            for (const sid of waliSIds) {
              const raw = nilaiIndex.get(`${sid}|${konversiSourceMapel.id}`);
              const na = computeNilaiAkhir(
                raw?.sas ?? null,
                raw?.rt ?? null,
                raw?.rph ?? null,
                konversiSourceMapel.hanya_sas
              );
              konversiScoreBySiswa.set(sid, na);
            }
          }

          let profilLengkap = 0;
          let programLengkap = 0;
          let catatanLengkap = 0;
          for (const sid of waliSIds) {
            if ((profilCounts.get(sid)?.size || 0) >= 8) profilLengkap++;
            const pr = progBySiswa.get(sid);
            const effectiveUtamaPredikat = konversiSourceMapel
              ? convertNilaiToPredikat(konversiScoreBySiswa.get(sid) ?? null, konversiConfig)
              : pr?.utama?.predikat || '';
            if (
              pr?.utama &&
              (pr.utama.program === 'Kitab Kuning' || pr.utama.program === 'Tahfizh') &&
              pr.utama.kelas_program.trim() &&
              effectiveUtamaPredikat.trim() &&
              pr.kanvas &&
              pr.kanvas.kelas_program.trim() &&
              pr.kanvas.predikat.trim()
            ) {
              programLengkap++;
            }
            if (catatanSet.has(sid)) catatanLengkap++;
          }
          raporWaliSummary = {
            total_siswa: waliSIds.length,
            profil_lengkap: profilLengkap,
            program_lengkap: programLengkap,
            catatan_lengkap: catatanLengkap,
          };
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
        capaian_persen: wCapaianEligible > 0 ? Math.round((wCapaianDone / wCapaianEligible) * 100) : 0,
        rapor_wali_summary: raporWaliSummary,
      };
    }

    const payload: DashboardData = {
      pengaturan,
      summary: {
        total_siswa: hasScopeAll ? siswaRows.length : distinctStudentsInScope.size,
        total_guru: profiles.filter((p) => p.aktif && p.role === 'guru').length,
        total_pasangan: activePairs.filter((p) => (siswaByKelas.get(p.kelas) || []).length > 0).length,
        rt_rph_persen: rtRphEligibleTotal > 0 ? Math.round((rtRphDoneTotal / rtRphEligibleTotal) * 100) : 0,
        sas_persen: slotTotal > 0 ? Math.round((sasDoneTotal / slotTotal) * 100) : 0,
        nilai_akhir_persen: slotTotal > 0 ? Math.round((naDoneTotal / slotTotal) * 100) : 0,
        total_remidi: totalRemidi,
        capaian_persen:
          capaianEligibleTotal > 0 ? Math.round((capaianDoneTotal / capaianEligibleTotal) * 100) : 0,
      },
      mapel_progress: mapelProgress,
      wali_kelas_summary: waliKelasSummary,
    };

    res.json(payload);
  });

  // F2: Teacher teaching cards (Kelas + Mapel) + Mentor KANVAS cards
  app.get('/api/guru/assignments', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const [pengaturan, allMappings, profiles, kelasRows, mapelRows, tpRes, pkBundle, mentorBundle] =
      await Promise.all([
        dbGetPengaturan(),
        dbListGuruMapel(),
        dbListProfiles(true),
        dbListKelas(true),
        dbListMapel(true),
        dbListAllTpSummary(),
        dbListProgramKelas(true),
        dbListMentorKanvas(),
      ]);

    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    const nowMs = Date.now();
    const kelasMap = new Map(kelasRows.map((k) => [k.nama, k]));
    const userMentoredPkIds = new Set(
      mentorBundle.rows.filter((m) => m.mentor_id === user.id).map((m) => m.program_kelas_id)
    );
    const activeKanvasClasses = pkBundle.rows.filter((pk) => pk.program === 'KANVAS');
    const needKanvasData =
      activeKanvasClasses.length > 0 && (hasMonitoringAll || userMentoredPkIds.size > 0);

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    let allActiveSiswaForKanvas: Awaited<ReturnType<typeof dbListSiswa>> = [];
    let allRaporProgramRows: Awaited<ReturnType<typeof dbListAllRaporProgram>>['rows'] = [];
    let nilaiRows: Awaited<ReturnType<typeof dbListNilai>> = [];
    let capaianRows: Array<{siswa_id: string; mapel_id: string; deskripsi_capaian: string}> = [];
    if (hasMonitoringAll) {
      const [sRows, nRows, cRes, progRes] = await Promise.all([
        dbListSiswa(),
        dbListNilai(),
        dbListCapaianSummary(),
        needKanvasData ? dbListAllRaporProgram() : Promise.resolve({rows: [], migration_required: false}),
      ]);
      siswaRows = sRows;
      allActiveSiswaForKanvas = sRows;
      nilaiRows = nRows;
      capaianRows = cRes.rows;
      allRaporProgramRows = progRes.rows;
    } else {
      const relevantKelas = Array.from(
        new Set([
          ...allMappings.filter((m) => m.guru_id === user.id).map((m) => m.kelas),
          ...(user.kelas_wali && kelasMap.has(user.kelas_wali) ? [user.kelas_wali] : []),
        ])
      );
      const [sRows, kanvasAllSiswa, progRes] = await Promise.all([
        relevantKelas.length > 0 ? dbListSiswaByKelasList(relevantKelas) : Promise.resolve([]),
        needKanvasData ? dbListSiswa() : Promise.resolve([]),
        needKanvasData ? dbListAllRaporProgram() : Promise.resolve({rows: [], migration_required: false}),
      ]);
      siswaRows = sRows;
      allActiveSiswaForKanvas = kanvasAllSiswa;
      allRaporProgramRows = progRes.rows;
      if (siswaRows.length > 0) {
        const sIds = siswaRows.map((s) => s.id);
        const [nRows, cRes] = await Promise.all([
          dbListNilai({siswaIds: sIds}),
          dbListCapaianSummary({siswaIds: sIds}),
        ]);
        nilaiRows = nRows;
        capaianRows = cRes.rows;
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

    const capaianFilledSet = new Set<string>();
    for (const c of capaianRows) {
      if (c.deskripsi_capaian.trim().length > 0) {
        capaianFilledSet.add(`${c.siswa_id}|${c.mapel_id}`);
      }
    }

    const pairKeys = new Set<string>();
    const pairs: Array<{kelas: string; mapel_id: string}> = [];

    if (hasMonitoringAll) {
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

    const canEditSasGlobal = hasPermission(user, pengaturan, 'nilai.edit_asas');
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
      let capaianTerisi = 0;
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
        if (capaianFilledSet.has(`${sid}|${mInfo.id}`)) {
          capaianTerisi++;
        }
      }

      const key = `${kInfo.nama}|${mInfo.id}`;
      const assignedGurus = guruByPair.get(key) || [];
      const isMappedTeacher = userTaughtSet.has(key);
      const isOwnSubject = user.role === 'admin' ? true : isMappedTeacher;
      const rtRphAccess = evaluateRtRphEditAccess({
        user,
        pengaturan,
        mapel: mInfo,
        kelas: kInfo.nama,
        isAssignedTeacher: isMappedTeacher,
        nowMs,
      });
      const canEdit = mInfo.hanya_sas
        ? canEditSasGlobal
        : rtRphAccess.canEdit || canEditSasGlobal;
      const deadlineStatus = getMapelDeadlineStatus(mInfo, nowMs);

      cards.push({
        kelas: kInfo.nama,
        kelas_urutan: kInfo.urutan,
        mapel_id: mInfo.id,
        mapel_nama: mInfo.nama,
        mapel_urutan: mInfo.urutan,
        kkm: mInfo.kkm,
        hanya_sas: mInfo.hanya_sas,
        tanggal_ujian: mInfo.tanggal_ujian || '',
        deadline_rt_rph: mInfo.deadline_rt_rph || '',
        deadline_status: deadlineStatus,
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
        edit_reason: canEdit ? undefined : rtRphAccess.reason,
        tp_count: tpRes.counts.get(key) || 0,
        capaian_terisi: capaianTerisi,
      });
    }

    cards.sort(
      (a, b) =>
        a.kelas_urutan - b.kelas_urutan ||
        a.kelas.localeCompare(b.kelas) ||
        a.mapel_urutan - b.mapel_urutan
    );

    const kanvasCards: KanvasAssignmentCard[] = [];
    if (needKanvasData) {
      const activeStudentIds = new Set(allActiveSiswaForKanvas.map((s) => s.id));
      const mentorsByPkId = new Map<string, string[]>();
      for (const mk of mentorBundle.rows) {
        const mentorProf = profileMap.get(mk.mentor_id);
        if (!mentorProf) continue;
        const list = mentorsByPkId.get(mk.program_kelas_id) || [];
        if (!list.includes(mentorProf.nama)) list.push(mentorProf.nama);
        mentorsByPkId.set(mk.program_kelas_id, list);
      }

      const kanvasRowsByKelas = new Map<string, {total: number; filled: number}>();
      for (const pr of allRaporProgramRows) {
        if (pr.kategori !== 'kanvas') continue;
        if (!activeStudentIds.has(pr.siswa_id)) continue;
        const kName = pr.kelas_program.trim().toLowerCase();
        if (!kName) continue;
        const entry = kanvasRowsByKelas.get(kName) || {total: 0, filled: 0};
        entry.total++;
        if (pr.predikat.trim().length > 0) {
          entry.filled++;
        }
        kanvasRowsByKelas.set(kName, entry);
      }

      const visibleKanvasClasses = hasMonitoringAll
        ? activeKanvasClasses
        : activeKanvasClasses.filter((pk) => userMentoredPkIds.has(pk.id));

      for (const pk of visibleKanvasClasses) {
        const stats = kanvasRowsByKelas.get(pk.nama.trim().toLowerCase()) || {total: 0, filled: 0};
        const mentorNames = mentorsByPkId.get(pk.id) || [];
        const canEditKanvas =
          user.role === 'admin'
            ? true
            : userMentoredPkIds.has(pk.id) &&
              Boolean(pengaturan.input_dibuka || pengaturan.menu_rapor_aktif);
        kanvasCards.push({
          program_kelas_id: pk.id,
          kelas_program: pk.nama,
          urutan: pk.urutan,
          total_siswa: stats.total,
          terisi: stats.filled,
          lengkap: stats.total > 0 && stats.filled === stats.total,
          mentor_names: mentorNames,
          can_edit: canEditKanvas,
        });
      }
      kanvasCards.sort(
        (a, b) => a.urutan - b.urutan || a.kelas_program.localeCompare(b.kelas_program)
      );
    }

    res.json({pengaturan, cards, kanvas_cards: kanvasCards});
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
      user.role === 'admin' ? Promise.resolve([]) : dbListGuruMapel(user.id),
      dbListSiswa(kelas),
    ]);

    if (!mapel) {
      res.status(404).json({error: 'Mata pelajaran tidak ditemukan.'});
      return;
    }

    const hasAssignment = userMappings.some((m) => m.kelas === kelas && m.mapel_id === mapelId);
    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    const isWaliOfClass = Boolean(user.kelas_wali && user.kelas_wali === kelas);

    if (!hasMonitoringAll && !hasAssignment && !isWaliOfClass) {
      res.status(403).json({error: 'Anda tidak memiliki akses ke kelas dan mata pelajaran ini.'});
      return;
    }

    const canEditSas = user.role === 'admin' || hasPermission(user, pengaturan, 'nilai.edit_asas');
    const rtRphAccess = evaluateRtRphEditAccess({
      user,
      pengaturan,
      mapel,
      kelas,
      isAssignedTeacher: hasAssignment,
    });
    const canEditRtRph = rtRphAccess.canEdit;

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
      rt_rph_edit_reason: rtRphAccess.reason,
      rows,
    });
  });

  // F3: Auto-save grade cell
  app.patch('/api/nilai', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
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

    if (hasSas && !hasPermission(user, pengaturan, 'nilai.edit_asas')) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengubah nilai ASAS.'});
      return;
    }

    if ((hasRt || hasRph) && mapel.hanya_sas) {
      res.status(400).json({error: `Mata pelajaran ${mapel.nama} hanya menggunakan nilai ASAS.`});
      return;
    }

    if (hasRt || hasRph) {
      const mappings = user.role === 'admin' ? [] : await dbListGuruMapel(user.id);
      const hasAssign = mappings.some((m) => m.kelas === siswa.kelas && m.mapel_id === mapelId);
      const rtRphAccess = evaluateRtRphEditAccess({
        user,
        pengaturan,
        mapel,
        kelas: siswa.kelas,
        isAssignedTeacher: hasAssign,
      });
      if (!rtRphAccess.canEdit) {
        res.status(403).json({
          error: rtRphAccess.reason || 'Anda tidak diizinkan mengubah nilai RT/RPH mapel ini.',
        });
        return;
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
      user.role === 'admin' ? Promise.resolve([]) : dbListGuruMapel(user.id),
      dbGetPengaturan(),
      dbListKelas(true),
      dbListMapel(true),
    ]);

    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    const taughtClassSet = new Set(userMappings.map((m) => m.kelas));
    const accessibleKelas = hasMonitoringAll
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

    if (!hasMonitoringAll && !isWaliOfClass && taughtMapelIds.length === 0) {
      res.status(403).json({error: 'Anda tidak memiliki akses leger untuk kelas ini.'});
      return;
    }

    const visibleMapel =
      hasMonitoringAll || isWaliOfClass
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

    const nowMs = Date.now();
    const editableMapelIds = visibleMapel
      .filter((m) => {
        const access = evaluateRtRphEditAccess({
          user,
          pengaturan,
          mapel: m,
          kelas,
          isAssignedTeacher: taughtMapelIds.includes(m.id),
          nowMs,
        });
        return access.canEdit;
      })
      .map((m) => m.id);

    const canEditWaliAll = hasPermission(user, pengaturan, 'nilai.edit_wali_all');
    const canEditAllRtRph =
      user.role === 'admin' ||
      (isWaliOfClass && canEditWaliAll && (!pengaturan.input_dibuka || editableMapelIds.length > 0));
    const canEditSas = user.role === 'admin' || hasPermission(user, pengaturan, 'nilai.edit_asas');

    res.json({
      kelas,
      pengaturan,
      mapel_list: visibleMapel,
      students,
      can_edit_all_rt_rph: canEditAllRtRph,
      can_edit_sas: canEditSas,
      editable_mapel_ids: editableMapelIds,
      accessible_kelas: accessibleKelas,
    });
  });

  // F4: Remidi list scoped to accessible classes/mapels
  app.get('/api/remidi', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const filterKelas = String(req.query.kelas || '').trim();
    const filterMapelId = String(req.query.mapelId || '').trim();

    const [pengaturan, userMappings, mapelRows] = await Promise.all([
      dbGetPengaturan(),
      user.role === 'admin' ? Promise.resolve([]) : dbListGuruMapel(user.id),
      dbListMapel(true),
    ]);
    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    if (filterKelas) {
      siswaRows = await dbListSiswa(filterKelas);
    } else if (hasMonitoringAll) {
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
        if (!hasMonitoringAll) {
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

  // F5: Completeness Matrix
  app.get('/api/kelengkapan', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const [pengaturan, kelasRows, mapelRows, mappings, profiles, tpRes] = await Promise.all([
      dbGetPengaturan(),
      dbListKelas(true),
      dbListMapel(true),
      dbListGuruMapel(),
      dbListProfiles(true),
      dbListAllTpSummary(),
    ]);

    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    if (!hasMonitoringAll && !user.kelas_wali) {
      res.status(403).json({
        error: 'Menu Kelengkapan hanya tersedia untuk Wali Kelas, Panitia, atau akun berizin monitoring.',
      });
      return;
    }

    let siswaRows: Awaited<ReturnType<typeof dbListSiswa>> = [];
    let nilaiRows: Awaited<ReturnType<typeof dbListNilai>> = [];
    let capaianRows: Array<{siswa_id: string; mapel_id: string; deskripsi_capaian: string}> = [];
    if (hasMonitoringAll) {
      const [sRows, nRows, cRes] = await Promise.all([
        dbListSiswa(),
        dbListNilai(),
        dbListCapaianSummary(),
      ]);
      siswaRows = sRows;
      nilaiRows = nRows;
      capaianRows = cRes.rows;
    } else if (user.kelas_wali) {
      siswaRows = await dbListSiswa(user.kelas_wali);
      if (siswaRows.length > 0) {
        const sIds = siswaRows.map((s) => s.id);
        const [nRows, cRes] = await Promise.all([
          dbListNilai({siswaIds: sIds}),
          dbListCapaianSummary({siswaIds: sIds}),
        ]);
        nilaiRows = nRows;
        capaianRows = cRes.rows;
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
      if (hasMonitoringAll) return true;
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

    const capaianFilledSet = new Set<string>();
    for (const c of capaianRows) {
      if (c.deskripsi_capaian.trim().length > 0) {
        capaianFilledSet.add(`${c.siswa_id}|${c.mapel_id}`);
      }
    }

    const cells: CompletenessCell[] = [];
    for (const k of visibleKelas) {
      const sIds = siswaByKelas.get(k.nama) || [];
      for (const m of mapelRows) {
        let rtRphTerisi = 0;
        let sasTerisi = 0;
        let nilaiAkhirTerisi = 0;
        let terisi = 0;
        let capaianTerisi = 0;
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
          if (capaianFilledSet.has(`${sid}|${m.id}`)) {
            capaianTerisi++;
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
          tp_count: tpRes.counts.get(`${k.nama}|${m.id}`) || 0,
          capaian_terisi: capaianTerisi,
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
    if (typeof req.body?.input_cp_tp_dibuka === 'boolean') {
      updates.input_cp_tp_dibuka = req.body.input_cp_tp_dibuka;
    }
    if (typeof req.body?.menu_rapor_aktif === 'boolean') {
      updates.menu_rapor_aktif = req.body.menu_rapor_aktif;
    }
    if (typeof req.body?.template_massal_aktif === 'boolean') {
      updates.template_massal_aktif = req.body.template_massal_aktif;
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
    if (req.body?.konversi_program && typeof req.body.konversi_program === 'object') {
      const rawK = req.body.konversi_program as Record<string, unknown>;
      const rawAturan = Array.isArray(rawK.aturan) ? rawK.aturan : [];
      const seenMin = new Set<number>();
      for (const item of rawAturan) {
        if (!item || typeof item !== 'object') {
          res.status(400).json({error: 'Format baris aturan konversi tidak valid.'});
          return;
        }
        const rec = item as Record<string, unknown>;
        const minNum = Number(rec.min);
        const pred = String(rec.predikat ?? '').trim();
        if (!Number.isFinite(minNum) || !Number.isInteger(minNum) || minNum < 0 || minNum > 100) {
          res.status(400).json({error: 'Nilai minimal konversi harus bilangan bulat 0 sampai 100.'});
          return;
        }
        if (!pred) {
          res.status(400).json({error: 'Nama predikat pada setiap baris aturan konversi wajib diisi.'});
          return;
        }
        if (seenMin.has(minNum)) {
          res.status(400).json({error: `Terdapat nilai minimal duplikat (${minNum}) pada aturan konversi.`});
          return;
        }
        seenMin.add(minNum);
      }
      if (rawAturan.length === 0) {
        res.status(400).json({error: 'Minimal harus ada 1 baris aturan konversi.'});
        return;
      }

      const normalized = normalizeKonversiConfig(rawK);
      if (normalized.sumber_mapel_id) {
        const mapelCheck = await dbGetMapelById(normalized.sumber_mapel_id);
        if (mapelCheck) {
          normalized.sumber_mapel_nama = mapelCheck.nama;
        } else {
          delete normalized.sumber_mapel_id;
        }
      }
      updates.konversi_program = normalized;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'waha_groups')) {
      const rawGroups = req.body?.waha_groups;
      if (!Array.isArray(rawGroups)) {
        res.status(400).json({error: 'Format daftar grup WA tidak valid.'});
        return;
      }
      if (rawGroups.length > 60) {
        res.status(400).json({error: 'Maksimal 60 grup WhatsApp dapat disimpan.'});
        return;
      }
      for (let idx = 0; idx < rawGroups.length; idx++) {
        const g = rawGroups[idx] as Record<string, unknown> | null;
        const nama = String(g?.nama ?? '').trim();
        const chatId = String(g?.chat_id ?? '').trim();
        if (!nama || !chatId) {
          res.status(400).json({
            error: `Baris grup ke-${idx + 1}: Nama grup dan ID Grup/Target WhatsApp wajib diisi.`,
          });
          return;
        }
      }
      updates.waha_groups = normalizeWahaGroups(rawGroups);
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'akses_peran')) {
      if (!req.body?.akses_peran || typeof req.body.akses_peran !== 'object') {
        res.status(400).json({error: 'Format matriks hak akses peran tidak valid.'});
        return;
      }
      updates.akses_peran = normalizeRoleAccessMatrix(req.body.akses_peran);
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

  app.post('/api/admin/kelas/reorder', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rawIds = req.body?.ordered_ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      res.status(400).json({error: 'Daftar urutan kelas tidak valid.'});
      return;
    }
    const orderedIds = rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean);
    await dbReorderKelas(orderedIds);
    res.json({ok: true});
  });

  app.delete('/api/admin/kelas/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const result = await dbDeleteOrArchiveKelas(req.params.id);
    res.json(result);
  });

  // Dynamic Mapel CRUD, KKM & Jadwal Deadline
  app.get('/api/admin/mapel', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const pengaturan = await dbGetPengaturan();
    if (!isAdminOrPanitia(user) && !hasPermission(user, pengaturan, 'admin.kelola_deadline')) {
      res.status(403).json({error: 'Anda tidak memiliki izin melihat daftar mata pelajaran.'});
      return;
    }
    const {rows, migration_required, deadline_migration_required} = await dbListMapelWithMeta(false);
    res.json({mapel: rows, migration_required, deadline_migration_required});
  });

  app.post('/api/admin/mapel', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const nama = String(req.body?.nama || '').trim();
    const namaRapor =
      typeof req.body?.nama_rapor === 'string' ? req.body.nama_rapor.trim() : undefined;
    const tanggalUjian =
      typeof req.body?.tanggal_ujian === 'string'
        ? normalizeDateInput(req.body.tanggal_ujian)
        : undefined;
    const deadlineRtRph =
      typeof req.body?.deadline_rt_rph === 'string'
        ? normalizeDeadlineInput(req.body.deadline_rt_rph)
        : undefined;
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
      ...(namaRapor !== undefined ? {nama_rapor: namaRapor} : {}),
      ...(tanggalUjian !== undefined ? {tanggal_ujian: tanggalUjian} : {}),
      ...(deadlineRtRph !== undefined ? {deadline_rt_rph: deadlineRtRph} : {}),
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
    if (typeof req.body?.nama_rapor === 'string') {
      updates.nama_rapor = req.body.nama_rapor.trim();
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'tanggal_ujian')) {
      const raw = String(req.body?.tanggal_ujian ?? '').trim();
      const norm = normalizeDateInput(raw);
      if (raw && !norm) {
        res.status(400).json({error: 'Format tanggal ujian tidak valid (gunakan YYYY-MM-DD).'});
        return;
      }
      updates.tanggal_ujian = norm;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'deadline_rt_rph')) {
      const raw = String(req.body?.deadline_rt_rph ?? '').trim();
      const norm = normalizeDeadlineInput(raw);
      if (raw && !norm) {
        res.status(400).json({error: 'Format batas waktu RT/RPH tidak valid.'});
        return;
      }
      updates.deadline_rt_rph = norm;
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

  // Bulk or delegated update for mapel exam dates & RT/RPH deadlines
  app.put('/api/admin/mapel-deadlines', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const pengaturan = await dbGetPengaturan();
    if (!hasPermission(user, pengaturan, 'admin.kelola_deadline')) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengelola jadwal ujian & deadline mapel.'});
      return;
    }
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      res.status(400).json({error: 'Tidak ada jadwal mapel yang dikirim.'});
      return;
    }

    const updated: MapelItem[] = [];
    for (const item of items) {
      const id = String(item?.id || '').trim();
      if (!id) continue;
      const rawTanggal = String(item?.tanggal_ujian ?? '').trim();
      const rawDeadline = String(item?.deadline_rt_rph ?? '').trim();
      const normTanggal = normalizeDateInput(rawTanggal);
      const normDeadline = normalizeDeadlineInput(rawDeadline);
      if (rawTanggal && !normTanggal) {
        res.status(400).json({error: `Format tanggal ujian tidak valid: "${rawTanggal}".`});
        return;
      }
      if (rawDeadline && !normDeadline) {
        res.status(400).json({error: `Format deadline RT/RPH tidak valid: "${rawDeadline}".`});
        return;
      }
      const saved = await dbUpdateMapel(id, {
        tanggal_ujian: normTanggal,
        deadline_rt_rph: normDeadline,
      });
      updated.push(saved);
    }

    res.json({mapel: updated, saved: updated.length});
  });

  app.post('/api/admin/mapel/reorder', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rawIds = req.body?.ordered_ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      res.status(400).json({error: 'Daftar urutan mata pelajaran tidak valid.'});
      return;
    }
    const orderedIds = rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean);
    await dbReorderMapel(orderedIds);
    res.json({ok: true});
  });

  app.delete('/api/admin/mapel/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const result = await dbDeleteOrArchiveMapel(req.params.id);
    res.json(result);
  });

  // Admin: Manage Guru, Panitia & Admin Profiles
  app.get('/api/admin/profiles', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const {rows, migration_required, override_migration_required} = await dbListProfilesWithMeta(false);
    res.json({
      profiles: rows.map(({pin_hash: _ignored, ...rest}) => rest),
      migration_required,
      override_migration_required,
    });
  });

  app.post('/api/admin/profiles', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const nama = String(req.body?.nama || '').trim();
    const nip = typeof req.body?.nip === 'string' ? req.body.nip.trim() : undefined;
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
      ...(nip !== undefined ? {nip} : {}),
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
    if (typeof req.body?.nip === 'string') {
      updates.nip = req.body.nip.trim();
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

    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'akses_override')) {
      if (req.body.akses_override !== null && typeof req.body.akses_override !== 'object') {
        res.status(400).json({error: 'Format override hak akses akun tidak valid.'});
        return;
      }
      updates.akses_override = normalizeAccountOverride(req.body.akses_override);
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
    if (typeof req.body?.nisn === 'string') {
      updates.nisn = normalizeNisn(req.body.nisn).slice(0, 40);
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
  app.get('/api/admin/siswa-identitas', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const pengaturan = await dbGetPengaturan();
    if (!isAdminOrPanitia(user) && !hasPermission(user, pengaturan, 'rapor.edit_identitas')) {
      res.status(403).json({error: 'Anda tidak memiliki izin melihat daftar identitas siswa.'});
      return;
    }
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
    const pengaturan = await dbGetPengaturan();
    const canEditIdentitas = hasPermission(user, pengaturan, 'rapor.edit_identitas');
    if (!canEditIdentitas) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengubah identitas siswa.'});
      return;
    }

    const existing = await dbFindSiswaById(req.params.id);
    if (!existing) {
      res.status(404).json({error: 'Siswa tidak ditemukan.'});
      return;
    }

    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    if (!hasMonitoringAll && user.kelas_wali !== existing.kelas) {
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
      const hasNip = typeof r?.nip === 'string';
      const nip = hasNip ? r.nip.trim() : undefined;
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
          ...(nip !== undefined ? {nip} : {}),
          role,
          kelas_wali: kelasWali,
          nomor_wa: nomorWa,
          pin_hash: hashPin(pinAwal),
        });
        profileByName.set(normalizeName(nama), inserted.id);
        created++;
      } else {
        const updatePayload: Record<string, unknown> = {
          ...(nip !== undefined ? {nip} : {}),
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
      const hasNamaRapor = typeof r?.nama_rapor === 'string';
      const namaRapor = hasNamaRapor ? r.nama_rapor.trim() : undefined;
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
          ...(namaRapor !== undefined ? {nama_rapor: namaRapor} : {}),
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
          ...(namaRapor !== undefined ? {nama_rapor: namaRapor} : {}),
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

  // Admin / Delegated: WAHA Preview (via Supabase Edge Function)
  app.post('/api/admin/waha/preview', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const pengaturanCheck = await dbGetPengaturan();
    if (!isAdminOrPanitia(user) && !hasPermission(user, pengaturanCheck, 'wa.admin_broadcast')) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengakses Kirim WA Massal.'});
      return;
    }
    const tipe = String(req.body?.tipe || 'pengingat') as WahaTargetType;
    const manualMessage = String(req.body?.manual_message || '').trim();
    const broadcastFilter = String(req.body?.target_filter || 'semua_guru');

    const [pengaturan, profiles, kelasRows, mapelRows, siswaRows, nilaiRows, mappings] =
      await Promise.all([
        Promise.resolve(pengaturanCheck),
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

  // Admin / Delegated: Send WAHA messages via Supabase Edge Function
  app.post('/api/admin/waha/send', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const pengaturan = await dbGetPengaturan();
    if (!hasPermission(user, pengaturan, 'wa.admin_broadcast')) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengirim WhatsApp broadcast.'});
      return;
    }
    const tipe = String(req.body?.tipe || 'broadcast') as WahaTargetType;
    const recipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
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

  app.get('/api/admin/waha/logs', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const pengaturan = await dbGetPengaturan();
    if (!isAdminOrPanitia(user) && !hasPermission(user, pengaturan, 'wa.admin_broadcast')) {
      res.status(403).json({error: 'Anda tidak memiliki izin melihat log WhatsApp.'});
      return;
    }
    const logs = await dbListWaLogs();
    res.json({logs});
  });

  // ================== WALI KELAS & ADMIN: WHATSAPP REMINDER & IMAGE SHARE ==================

  function canManageClassWa(
    user: SessionUser,
    pengaturan: Awaited<ReturnType<typeof dbGetPengaturan>>,
    kelas: string,
    permissionKey: 'wa.reminder_kelas' | 'wa.share_rekap_image'
  ): boolean {
    if (!kelas) return false;
    if (user.role === 'admin') return true;
    if (!hasPermission(user, pengaturan, permissionKey)) return false;
    if (hasPermission(user, pengaturan, 'monitoring.kelengkapan_all')) return true;
    return Boolean(user.kelas_wali && user.kelas_wali === kelas);
  }

  app.get('/api/wali/waha/reminder-preview', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const requestedKelas = String(req.query.kelas || user.kelas_wali || '').trim();
    const pengaturan = await dbGetPengaturan();
    if (!canManageClassWa(user, pengaturan, requestedKelas, 'wa.reminder_kelas')) {
      res.status(403).json({
        error: 'Anda tidak memiliki izin mengirim pengingat WhatsApp kelas ini.',
      });
      return;
    }

    const [profiles, mapelRows, siswaRows, mappings] = await Promise.all([
      dbListProfiles(true),
      dbListMapel(true),
      dbListSiswa(requestedKelas, true),
      dbListGuruMapel(),
    ]);

    const sIds = siswaRows.map((s) => s.id);
    const [nilaiRows, capaianRes] =
      sIds.length > 0
        ? await Promise.all([
            dbListNilai({siswaIds: sIds}),
            dbListCapaianSummary({siswaIds: sIds}),
          ])
        : [[], {rows: [], migration_required: false}];

    const nilaiIndex = new Map<string, {sas: number | null; rt: number | null; rph: number | null}>();
    for (const n of nilaiRows) {
      nilaiIndex.set(`${n.siswa_id}|${n.mapel_id}`, {sas: n.sas, rt: n.rt, rph: n.rph});
    }

    const capaianFilledSet = new Set<string>();
    for (const c of capaianRes.rows) {
      if (c.deskripsi_capaian.trim().length > 0) {
        capaianFilledSet.add(`${c.siswa_id}|${c.mapel_id}`);
      }
    }

    const mappingsForClass = new Map<string, string[]>();
    for (const gm of mappings) {
      if (gm.kelas !== requestedKelas) continue;
      const list = mappingsForClass.get(gm.mapel_id) || [];
      if (!list.includes(gm.guru_id)) list.push(gm.guru_id);
      mappingsForClass.set(gm.mapel_id, list);
    }

    const incompleteByGuru = new Map<string, WaliReminderMapelItem[]>();
    const unmappedMapels: WaliReminderPreviewResponse['unmapped_mapels'] = [];

    const cpTpAktif = pengaturan.input_cp_tp_dibuka ?? true;

    for (const m of mapelRows) {
      if (m.hanya_sas || sIds.length === 0) continue;
      let rtRphTerisi = 0;
      let capaianTerisi = 0;
      for (const sid of sIds) {
        const val = nilaiIndex.get(`${sid}|${m.id}`);
        if (val && val.rt !== null && val.rph !== null) {
          rtRphTerisi++;
        }
        if (cpTpAktif && capaianFilledSet.has(`${sid}|${m.id}`)) {
          capaianTerisi++;
        }
      }
      const kurangRtRph = Math.max(0, sIds.length - rtRphTerisi);
      const kurangCapaian = cpTpAktif ? Math.max(0, sIds.length - capaianTerisi) : 0;
      if (kurangRtRph === 0 && kurangCapaian === 0) continue;

      const guruIds = mappingsForClass.get(m.id) || [];
      if (guruIds.length === 0) {
        unmappedMapels.push({
          mapel_id: m.id,
          mapel_nama: m.nama,
          kurang_rt_rph: kurangRtRph,
          kurang_capaian: kurangCapaian,
        });
        continue;
      }

      const item: WaliReminderMapelItem = {
        mapel_id: m.id,
        mapel_nama: m.nama,
        total_siswa: sIds.length,
        rt_rph_terisi: rtRphTerisi,
        capaian_terisi: capaianTerisi,
        kurang_rt_rph: kurangRtRph,
        kurang_capaian: kurangCapaian,
      };
      for (const gid of guruIds) {
        const list = incompleteByGuru.get(gid) || [];
        list.push(item);
        incompleteByGuru.set(gid, list);
      }
    }

    const senderLabel =
      user.role === 'guru' && user.kelas_wali
        ? `Wali Kelas ${requestedKelas} (${user.nama})`
        : `Admin / Wali Kelas ${requestedKelas}`;

    const recipients: WaliReminderTeacherItem[] = [];
    for (const p of profiles) {
      const items = incompleteByGuru.get(p.id);
      if (!items || items.length === 0) continue;
      const lines = items.map((it) => {
        const parts: string[] = [];
        if (it.kurang_rt_rph > 0) {
          parts.push(`RT/RPH (${it.rt_rph_terisi}/${it.total_siswa})`);
        }
        if (it.kurang_capaian > 0) {
          parts.push(`Capaian TP (${it.capaian_terisi}/${it.total_siswa})`);
        }
        return `• *${it.mapel_nama}*: belum lengkap ${parts.join(' & ')}`;
      });

      const pesan =
        `Assalamu'alaikum ${p.nama},\n` +
        `Mohon izin mengingatkan kelengkapan nilai kelas *${requestedKelas}* (${pengaturan.judul_sumatif} - ${pengaturan.nama_sekolah}):\n\n` +
        `${lines.join('\n')}\n\n` +
        `Mohon bantuannya segera dilengkapi di aplikasi ${pengaturan.nama_app}. Terima kasih.\n` +
        `— ${senderLabel}`;

      recipients.push({
        penerima_id: p.id,
        penerima_nama: p.nama,
        role: p.role,
        nomor_wa: p.nomor_wa || '',
        has_rt_rph_kurang: items.some((it) => it.kurang_rt_rph > 0),
        has_capaian_kurang: items.some((it) => it.kurang_capaian > 0),
        items,
        pesan,
        selected: Boolean(p.nomor_wa),
      });
    }

    recipients.sort((a, b) => a.penerima_nama.localeCompare(b.penerima_nama));

    const payload: WaliReminderPreviewResponse = {
      kelas: requestedKelas,
      waha_function_name: pengaturan.waha_function_name || getDefaultWahaFunctionName(),
      waha_groups: pengaturan.waha_groups || [],
      recipients,
      unmapped_mapels: unmappedMapels,
    };

    res.json(payload);
  });

  app.post('/api/wali/waha/send-reminder', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kelas = String(req.body?.kelas || '').trim();
    const pengaturan = await dbGetPengaturan();
    if (!canManageClassWa(user, pengaturan, kelas, 'wa.reminder_kelas')) {
      res.status(403).json({
        error: 'Anda tidak memiliki izin mengirim pengingat kelas ini.',
      });
      return;
    }

    const rawRecipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
    if (rawRecipients.length === 0) {
      res.status(400).json({error: 'Pilih minimal satu guru penerima.'});
      return;
    }
    if (rawRecipients.length > 50) {
      res.status(400).json({error: 'Maksimal 50 penerima dalam satu kali pengiriman.'});
      return;
    }

    const fnName = pengaturan.waha_function_name || getDefaultWahaFunctionName();
    const supabase = getSupabaseAdmin();

    const results: Array<{
      penerima_id: string | null;
      penerima_nama: string;
      nomor_wa: string;
      status: 'terkirim' | 'gagal';
      error_detail: string | null;
    }> = [];

    for (const item of rawRecipients) {
      const penerimaId = item?.penerima_id ? String(item.penerima_id) : null;
      const penerimaNama = String(item?.penerima_nama || 'Guru').slice(0, 120);
      const nomorWa = String(item?.nomor_wa || '').trim();
      const pesan = String(item?.pesan || '').trim().slice(0, 4000);

      if (!nomorWa || !pesan) {
        results.push({
          penerima_id: penerimaId,
          penerima_nama: penerimaNama,
          nomor_wa: nomorWa,
          status: 'gagal',
          error_detail: !nomorWa ? 'Nomor WA guru masih kosong.' : 'Isi pesan kosong.',
        });
        continue;
      }

      const sent = await sendWahaViaSupabaseEdge(supabase, nomorWa, pesan, fnName);
      const status = sent.ok ? 'terkirim' : 'gagal';
      const errorDetail = sent.ok ? null : sent.error || 'Gagal mengirim pesan';

      await dbInsertWaLog({
        tipe: 'pengingat',
        penerima_id: penerimaId,
        penerima_nama: `${penerimaNama} (Kelas ${kelas})`,
        nomor_wa: normalizeWaNumber(nomorWa) || nomorWa,
        pesan,
        status,
        error_detail: errorDetail,
        dikirim_oleh: user.id,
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

  app.post('/api/wali/waha/send-image', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kelas = String(req.body?.kelas || '').trim();
    const pengaturan = await dbGetPengaturan();
    if (!canManageClassWa(user, pengaturan, kelas, 'wa.share_rekap_image')) {
      res.status(403).json({
        error: 'Anda tidak memiliki izin membagikan gambar rekap kelas ini ke WhatsApp.',
      });
      return;
    }

    const target = String(req.body?.target || '').trim();
    const targetNama = String(req.body?.target_nama || target).trim().slice(0, 120);
    const caption = String(req.body?.caption || '').trim().slice(0, 2000);
    const imageDataUrl = String(req.body?.image_data_url || '').trim();
    const rawFilename = String(req.body?.filename || `rekap-kelas-${kelas}.png`).trim();
    const safeFilename =
      rawFilename.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 80) || 'rekap-kelas.png';

    if (!target) {
      res.status(400).json({error: 'Pilih grup WhatsApp atau masukkan nomor/ID tujuan.'});
      return;
    }
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(imageDataUrl)) {
      res.status(400).json({error: 'Format gambar rekap tidak valid.'});
      return;
    }
    if (imageDataUrl.length > 3_500_000) {
      res.status(400).json({error: 'Ukuran gambar terlalu besar untuk dikirim via WhatsApp.'});
      return;
    }

    const fnName = pengaturan.waha_function_name || getDefaultWahaFunctionName();
    const supabase = getSupabaseAdmin();

    const sent = await sendWahaViaSupabaseEdge(supabase, target, caption, fnName, {
      file: {
        mimetype: 'image/png',
        filename: safeFilename,
        data: imageDataUrl,
      },
      filename: safeFilename,
    });

    const status = sent.ok ? 'terkirim' : 'gagal';
    const errorDetail = sent.ok ? null : sent.error || 'Gagal mengirim gambar ke WhatsApp';

    await dbInsertWaLog({
      tipe: 'ringkasan',
      penerima_id: null,
      penerima_nama: `${targetNama} (Kelas ${kelas})`,
      nomor_wa: normalizeWaNumber(target) || target,
      pesan: `[Gambar ${safeFilename}]${caption ? ` ${caption}` : ''}`.slice(0, 1500),
      status,
      error_detail: errorDetail,
      dikirim_oleh: user.id,
    });

    if (!sent.ok) {
      res.status(502).json({
        ok: false,
        target: normalizeWaNumber(target) || target,
        error: errorDetail,
      });
      return;
    }

    res.json({
      ok: true,
      target: normalizeWaNumber(target) || target,
    });
  });

  // ================== ADMIN: PROGRAM UNGGULAN & PEMETAAN KELAS ==================

  const normalizeProgramName = (raw: unknown): RaporProgramNama | null => {
    const val = String(raw ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!val) return null;
    if (val === 'kitab kuning' || val === 'kitab' || val === 'kk') return 'Kitab Kuning';
    if (val === 'tahfizh' || val === 'tahfidz' || val === 'tahfiz') return 'Tahfizh';
    if (val === 'kanvas' || val === 'canvas') return 'KANVAS';
    return null;
  };

  app.get('/api/admin/program-kelas', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const bundle = await dbListProgramKelas(false);
    res.json({program_kelas: bundle.rows, migration_required: bundle.migration_required});
  });

  app.post('/api/admin/program-kelas', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const program = normalizeProgramName(req.body?.program);
    const nama = String(req.body?.nama || '').trim().slice(0, 80);
    const urutan = Number.isFinite(Number(req.body?.urutan)) ? Math.max(1, Math.round(Number(req.body.urutan))) : 1;

    if (!program) {
      res.status(400).json({error: 'Program harus Kitab Kuning, Tahfizh, atau KANVAS.'});
      return;
    }
    if (!nama) {
      res.status(400).json({error: 'Nama kelas program wajib diisi.'});
      return;
    }

    const saved = await dbUpsertProgramKelas(program, nama, urutan);
    res.json({program_kelas: saved});
  });

  app.patch('/api/admin/program-kelas/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const updates: Partial<ProgramKelasItem> = {};
    if (req.body?.program !== undefined) {
      const program = normalizeProgramName(req.body.program);
      if (!program) {
        res.status(400).json({error: 'Program harus Kitab Kuning, Tahfizh, atau KANVAS.'});
        return;
      }
      updates.program = program;
    }
    if (typeof req.body?.nama === 'string' && req.body.nama.trim()) {
      updates.nama = req.body.nama.trim().slice(0, 80);
    }
    if (Number.isFinite(Number(req.body?.urutan))) {
      updates.urutan = Math.max(1, Math.round(Number(req.body.urutan)));
    }
    if (typeof req.body?.aktif === 'boolean') {
      updates.aktif = req.body.aktif;
    }

    const saved = await dbUpdateProgramKelas(req.params.id, updates);
    res.json({program_kelas: saved});
  });

  app.post(
    '/api/admin/program-kelas/reorder',
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res) => {
      const program = normalizeProgramName(req.body?.program);
      const rawIds = req.body?.ordered_ids;
      if (!program) {
        res.status(400).json({error: 'Program harus Kitab Kuning, Tahfizh, atau KANVAS.'});
        return;
      }
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        res.status(400).json({error: 'Daftar urutan kelas program tidak valid.'});
        return;
      }
      const orderedIds = rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean);
      await dbReorderProgramKelas(program, orderedIds);
      res.json({ok: true});
    }
  );

  app.delete('/api/admin/program-kelas/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const result = await dbDeleteOrArchiveProgramKelas(req.params.id);
    res.json(result);
  });

  app.get('/api/admin/mentor-kanvas', requireAuth, requireAdminRead, async (_req: AuthedRequest, res) => {
    const [mentorBundle, profiles, pkBundle] = await Promise.all([
      dbListMentorKanvas(),
      dbListProfiles(false),
      dbListProgramKelas(false),
    ]);
    const profMap = new Map(profiles.map((p) => [p.id, p]));
    const pkMap = new Map(pkBundle.rows.map((pk) => [pk.id, pk]));
    const mappings: MentorKanvasMapping[] = mentorBundle.rows
      .map((r) => ({
        id: r.id,
        mentor_id: r.mentor_id,
        mentor_nama: profMap.get(r.mentor_id)?.nama || 'Akun tidak ditemukan',
        program_kelas_id: r.program_kelas_id,
        kelas_program: pkMap.get(r.program_kelas_id)?.nama || 'Kelas dihapus',
      }))
      .sort(
        (a, b) =>
          a.kelas_program.localeCompare(b.kelas_program) ||
          a.mentor_nama.localeCompare(b.mentor_nama)
      );

    res.json({
      mappings,
      migration_required: mentorBundle.migration_required || pkBundle.migration_required,
    });
  });

  app.post('/api/admin/mentor-kanvas', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const mentorId = String(req.body?.mentor_id || '').trim();
    const programKelasId = String(req.body?.program_kelas_id || '').trim();
    if (!mentorId || !programKelasId) {
      res.status(400).json({error: 'Pilih akun mentor dan kelas KANVAS.'});
      return;
    }

    const [profile, pkBundle] = await Promise.all([
      dbFindProfileById(mentorId),
      dbListProgramKelas(true),
    ]);
    if (!profile || !profile.aktif) {
      res.status(400).json({error: 'Mentor harus berasal dari akun aktif (Guru, Panitia, atau Admin).'});
      return;
    }
    const pk = pkBundle.rows.find((item) => item.id === programKelasId && item.program === 'KANVAS');
    if (!pk) {
      res.status(400).json({error: 'Kelas KANVAS aktif tidak ditemukan.'});
      return;
    }

    const saved = await dbCreateMentorKanvas(mentorId, programKelasId);
    const mapping: MentorKanvasMapping = {
      id: saved.id,
      mentor_id: saved.mentor_id,
      mentor_nama: profile.nama,
      program_kelas_id: saved.program_kelas_id,
      kelas_program: pk.nama,
    };
    res.json({mapping});
  });

  app.delete('/api/admin/mentor-kanvas/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    await dbDeleteMentorKanvas(req.params.id);
    res.json({deleted: true});
  });

  app.post('/api/admin/import/program-kelas', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      res.status(400).json({error: 'Tidak ada baris kelas program untuk diimpor.'});
      return;
    }

    const dedup = new Map<string, {program: RaporProgramNama; nama: string; urutan: number}>();
    const errors: string[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const program = normalizeProgramName(r?.program);
      const nama = String(r?.nama || '').trim().slice(0, 80);
      const urutanNum = Number(r?.urutan);
      const urutan = Number.isFinite(urutanNum) && urutanNum > 0 ? Math.round(urutanNum) : idx + 1;

      if (!program) {
        errors.push(`Baris ${idx + 1}: Program "${String(r?.program || '')}" tidak dikenali (gunakan Kitab Kuning, Tahfizh, atau KANVAS).`);
        continue;
      }
      if (!nama) {
        errors.push(`Baris ${idx + 1}: Nama kelas program kosong.`);
        continue;
      }
      dedup.set(`${program}|${normalizeName(nama)}`, {program, nama, urutan});
    }

    const items = Array.from(dedup.values());
    const saved = await dbBatchUpsertProgramKelas(items);
    res.json({upserted: saved.length, errors});
  });

  app.get('/api/admin/program-siswa', requireAuth, requireAdminRead, async (req: AuthedRequest, res) => {
    const kelas = typeof req.query.kelas === 'string' ? req.query.kelas.trim() : '';
    const [studentBundle, progBundle, pkBundle] = await Promise.all([
      dbListSiswaIdentitas(kelas || undefined, true),
      dbListAllRaporProgram(),
      dbListProgramKelas(true),
    ]);

    const studentIds = new Set(studentBundle.rows.map((s) => s.id));
    res.json({
      students: studentBundle.rows,
      program_siswa: progBundle.rows.filter((p) => studentIds.has(p.siswa_id)),
      program_kelas: pkBundle.rows,
      migration_required:
        studentBundle.migration_required || progBundle.migration_required || pkBundle.migration_required,
    });
  });

  app.put('/api/admin/program-siswa/batch', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      res.status(400).json({error: 'Tidak ada perubahan pemetaan siswa untuk disimpan.'});
      return;
    }

    const activeSiswa = await dbListSiswa(undefined, true);
    const activeIds = new Set(activeSiswa.map((s) => s.id));

    const payloads: Array<{
      siswa_id: string;
      kategori: 'utama' | 'kanvas';
      program: RaporProgramNama;
      kelas_program: string;
    }> = [];
    const touchedSiswaIds = new Set<string>();

    for (const item of items) {
      const siswaId = String(item?.siswa_id || '').trim();
      if (!siswaId || !activeIds.has(siswaId)) continue;
      const rawUtamaProg = normalizeProgramName(item?.utama_program);
      if (rawUtamaProg !== 'Kitab Kuning' && rawUtamaProg !== 'Tahfizh') {
        res.status(400).json({error: 'Program utama siswa harus Kitab Kuning atau Tahfizh.'});
        return;
      }
      const utamaKelas = String(item?.utama_kelas ?? '').trim().slice(0, 80);
      const kanvasKelas = String(item?.kanvas_kelas ?? '').trim().slice(0, 80);
      payloads.push(
        {
          siswa_id: siswaId,
          kategori: 'utama',
          program: rawUtamaProg,
          kelas_program: utamaKelas,
        },
        {
          siswa_id: siswaId,
          kategori: 'kanvas',
          program: 'KANVAS',
          kelas_program: kanvasKelas,
        }
      );
      touchedSiswaIds.add(siswaId);
    }

    if (payloads.length === 0) {
      res.status(400).json({error: 'Tidak ada siswa aktif yang valid untuk disimpan.'});
      return;
    }

    await dbBatchUpsertRaporProgramMappings(payloads, req.user!.id);
    res.json({saved: touchedSiswaIds.size});
  });

  app.put('/api/admin/program-siswa/:siswaId', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const siswa = await dbFindSiswaById(req.params.siswaId);
    if (!siswa) {
      res.status(404).json({error: 'Siswa tidak ditemukan.'});
      return;
    }

    const rawUtamaProg = normalizeProgramName(req.body?.utama_program);
    if (rawUtamaProg !== 'Kitab Kuning' && rawUtamaProg !== 'Tahfizh') {
      res.status(400).json({error: 'Program utama siswa harus Kitab Kuning atau Tahfizh.'});
      return;
    }

    const utamaKelas = String(req.body?.utama_kelas ?? '').trim().slice(0, 80);
    const kanvasKelas = String(req.body?.kanvas_kelas ?? '').trim().slice(0, 80);

    await dbBatchUpsertRaporProgramMappings(
      [
        {
          siswa_id: siswa.id,
          kategori: 'utama',
          program: rawUtamaProg,
          kelas_program: utamaKelas,
        },
        {
          siswa_id: siswa.id,
          kategori: 'kanvas',
          program: 'KANVAS',
          kelas_program: kanvasKelas,
        },
      ],
      req.user!.id
    );

    const bundle = await dbGetRaporKelasBundle([siswa.id]);
    res.json({siswa_id: siswa.id, program_unggulan: bundle.program_unggulan});
  });

  app.post('/api/admin/import/program-siswa', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const autoCreateKelasProgram = Boolean(req.body?.auto_create_kelas_program ?? true);

    if (rows.length === 0) {
      res.status(400).json({error: 'Tidak ada baris pemetaan program siswa untuk diimpor.'});
      return;
    }

    const [siswaBundle, pkBundle] = await Promise.all([
      dbListSiswaIdentitas(undefined, false),
      dbListProgramKelas(false),
    ]);

    const siswaByNisn = new Map<string, {id: string; nama: string; kelas: string; aktif: boolean}>();
    const siswaByKelasNama = new Map<string, {id: string; nama: string; kelas: string; aktif: boolean}>();
    for (const s of siswaBundle.rows) {
      const cleanNisn = normalizeNisn(s.nisn);
      if (cleanNisn && !siswaByNisn.has(cleanNisn)) {
        siswaByNisn.set(cleanNisn, {id: s.id, nama: s.nama, kelas: s.kelas, aktif: s.aktif});
      }
      siswaByKelasNama.set(`${s.kelas}|${normalizeName(s.nama)}`, {
        id: s.id,
        nama: s.nama,
        kelas: s.kelas,
        aktif: s.aktif,
      });
    }

    const existingPkSet = new Set(
      pkBundle.rows.map((pk) => `${pk.program}|${normalizeName(pk.nama)}`)
    );
    const newProgramClasses = new Map<
      string,
      {program: RaporProgramNama; nama: string; urutan: number}
    >();
    const nextOrderByProgram: Record<RaporProgramNama, number> = {
      'Kitab Kuning':
        pkBundle.rows.filter((p) => p.program === 'Kitab Kuning').reduce((m, p) => Math.max(m, p.urutan), 0) + 1,
      Tahfizh:
        pkBundle.rows.filter((p) => p.program === 'Tahfizh').reduce((m, p) => Math.max(m, p.urutan), 0) + 1,
      KANVAS:
        pkBundle.rows.filter((p) => p.program === 'KANVAS').reduce((m, p) => Math.max(m, p.urutan), 0) + 1,
    };

    const upsertMap = new Map<
      string,
      {
        siswa_id: string;
        kategori: 'utama' | 'kanvas';
        program: RaporProgramNama;
        kelas_program: string;
        predikat?: string;
        keterangan?: string;
      }
    >();
    const touchedSiswaIds = new Set<string>();
    const reactivateIds = new Set<string>();
    let matchedByNisn = 0;
    let matchedByName = 0;
    const errors: string[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const cleanNisn = normalizeNisn(r?.nisn);
      const kelas = String(r?.kelas || '').trim();
      const nama = String(r?.nama || '').trim();

      const byNisn = cleanNisn ? siswaByNisn.get(cleanNisn) : undefined;
      const byName =
        kelas && nama ? siswaByKelasNama.get(`${kelas}|${normalizeName(nama)}`) : undefined;
      const matched = byNisn || byName;

      if (!matched) {
        errors.push(
          `Baris ${idx + 1}: Siswa "${nama || '-'}" (NISN: ${cleanNisn || '-'}, Kelas: ${kelas || '-'}) tidak ditemukan di database siswa.`
        );
        continue;
      }

      const rawUtama = String(r?.program_utama || '').trim();
      const utamaProgram = rawUtama ? normalizeProgramName(rawUtama) : null;
      if (rawUtama && utamaProgram !== 'Kitab Kuning' && utamaProgram !== 'Tahfizh') {
        errors.push(
          `Baris ${idx + 1} (${matched.nama}): Program utama "${rawUtama}" harus Kitab Kuning atau Tahfizh.`
        );
        continue;
      }

      if (byNisn) {
        matchedByNisn++;
      } else {
        matchedByName++;
      }

      const kelasUtama = String(r?.kelas_utama ?? '').trim().slice(0, 80);
      const predikatUtama = String(r?.predikat_utama ?? '').trim().slice(0, 80);
      const ketUtama = String(r?.keterangan_utama ?? '').trim().slice(0, 500);

      const kelasKanvas = String(r?.kelas_kanvas ?? '').trim().slice(0, 80);
      const predikatKanvas = String(r?.predikat_kanvas ?? '').trim().slice(0, 80);
      const ketKanvas = String(r?.keterangan_kanvas ?? '').trim().slice(0, 500);

      if (utamaProgram) {
        if (autoCreateKelasProgram && kelasUtama) {
          const pkKey = `${utamaProgram}|${normalizeName(kelasUtama)}`;
          if (!existingPkSet.has(pkKey) && !newProgramClasses.has(pkKey)) {
            newProgramClasses.set(pkKey, {
              program: utamaProgram,
              nama: kelasUtama,
              urutan: nextOrderByProgram[utamaProgram]++,
            });
          }
        }
        upsertMap.set(`${matched.id}|utama`, {
          siswa_id: matched.id,
          kategori: 'utama',
          program: utamaProgram,
          kelas_program: kelasUtama,
          predikat: predikatUtama || undefined,
          keterangan: ketUtama || undefined,
        });
        touchedSiswaIds.add(matched.id);
        if (!matched.aktif) reactivateIds.add(matched.id);
      }

      if (kelasKanvas || predikatKanvas || ketKanvas) {
        if (autoCreateKelasProgram && kelasKanvas) {
          const pkKey = `KANVAS|${normalizeName(kelasKanvas)}`;
          if (!existingPkSet.has(pkKey) && !newProgramClasses.has(pkKey)) {
            newProgramClasses.set(pkKey, {
              program: 'KANVAS',
              nama: kelasKanvas,
              urutan: nextOrderByProgram.KANVAS++,
            });
          }
        }
        upsertMap.set(`${matched.id}|kanvas`, {
          siswa_id: matched.id,
          kategori: 'kanvas',
          program: 'KANVAS',
          kelas_program: kelasKanvas,
          predikat: predikatKanvas || undefined,
          keterangan: ketKanvas || undefined,
        });
        touchedSiswaIds.add(matched.id);
        if (!matched.aktif) reactivateIds.add(matched.id);
      }
    }

    if (reactivateIds.size > 0) {
      await dbReactivateSiswaByIds(Array.from(reactivateIds));
    }

    let createdProgramClasses = 0;
    if (newProgramClasses.size > 0) {
      const savedPk = await dbBatchUpsertProgramKelas(Array.from(newProgramClasses.values()));
      createdProgramClasses = savedPk.length;
    }

    const payloads = Array.from(upsertMap.values());
    if (payloads.length > 0) {
      await dbBatchUpsertRaporProgramMappings(payloads, req.user!.id);
    }

    res.json({
      matched_by_nisn: matchedByNisn,
      matched_by_name: matchedByName,
      updated_students: touchedSiswaIds.size,
      created_program_classes: createdProgramClasses,
      errors,
    });
  });

  // ================== MENTOR KANVAS: SHEET INPUT NILAI ==================

  app.get('/api/kanvas/sheet', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const programKelasId = String(req.query.programKelasId || '').trim();
    if (!programKelasId) {
      res.status(400).json({error: 'Parameter programKelasId wajib diisi.'});
      return;
    }

    const [pengaturan, pkBundle, mentorBundle, profiles, kelasRows, allSiswaRes, progRes] =
      await Promise.all([
        dbGetPengaturan(),
        dbListProgramKelas(true),
        dbListMentorKanvas(),
        dbListProfiles(true),
        dbListKelas(true),
        dbListSiswaIdentitas(undefined, true),
        dbListAllRaporProgram(),
      ]);

    const pk = pkBundle.rows.find((item) => item.id === programKelasId && item.program === 'KANVAS');
    if (!pk) {
      res.status(404).json({error: 'Kelas program KANVAS tidak ditemukan.'});
      return;
    }

    const isAssignedMentor = mentorBundle.rows.some(
      (m) => m.program_kelas_id === pk.id && m.mentor_id === user.id
    );
    if (!isAdminOrPanitia(user) && !isAssignedMentor) {
      res.status(403).json({error: 'Anda tidak dipetakan sebagai Mentor untuk kelas KANVAS ini.'});
      return;
    }

    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    const mentorNames = mentorBundle.rows
      .filter((m) => m.program_kelas_id === pk.id)
      .map((m) => profileMap.get(m.mentor_id)?.nama)
      .filter((n): n is string => Boolean(n));

    const kelasOrderMap = new Map(kelasRows.map((k) => [k.nama, k.urutan]));
    const siswaById = new Map(allSiswaRes.rows.map((s) => [s.id, s]));
    const targetNameNorm = pk.nama.trim().toLowerCase();

    const rows: KanvasSheetStudentRow[] = [];
    for (const pr of progRes.rows) {
      if (pr.kategori !== 'kanvas') continue;
      if (pr.kelas_program.trim().toLowerCase() !== targetNameNorm) continue;
      const siswa = siswaById.get(pr.siswa_id);
      if (!siswa) continue;
      rows.push({
        siswa_id: siswa.id,
        nama: siswa.nama,
        kelas: siswa.kelas,
        nisn: siswa.nisn || '',
        kelas_program: pr.kelas_program,
        nilai_angka:
          typeof pr.nilai_angka === 'number' && Number.isFinite(pr.nilai_angka)
            ? pr.nilai_angka
            : null,
        predikat: pr.predikat || '',
        keterangan: pr.keterangan || '',
        updated_at: pr.updated_at || null,
      });
    }

    rows.sort(
      (a, b) =>
        (kelasOrderMap.get(a.kelas) ?? 999) - (kelasOrderMap.get(b.kelas) ?? 999) ||
        a.kelas.localeCompare(b.kelas) ||
        a.nama.localeCompare(b.nama)
    );

    const canEdit =
      user.role === 'admin'
        ? true
        : isAssignedMentor && Boolean(pengaturan.input_dibuka || pengaturan.menu_rapor_aktif);
    const editReason = canEdit
      ? undefined
      : user.role === 'panitia' && !isAssignedMentor
        ? 'Peran Panitia bersifat hanya-baca di kelas KANVAS yang tidak Anda ampu.'
        : !isAssignedMentor
          ? 'Anda tidak dipetakan sebagai Mentor kelas KANVAS ini.'
          : 'Periode input nilai dan menu rapor saat ini ditutup oleh Admin.';

    const payload: KanvasSheetResponse = {
      program_kelas_id: pk.id,
      kelas_program: pk.nama,
      pengaturan,
      mentor_names: mentorNames,
      can_edit: canEdit,
      edit_reason: editReason,
      rows,
      migration_required: mentorBundle.migration_required || progRes.migration_required,
    };

    res.json(payload);
  });

  app.put('/api/kanvas/sheet', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;

    const programKelasId = String(req.body?.program_kelas_id || '').trim();
    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!programKelasId) {
      res.status(400).json({error: 'program_kelas_id wajib diisi.'});
      return;
    }

    const [pengaturan, pkBundle, mentorBundle, allActiveSiswa, progRes] = await Promise.all([
      dbGetPengaturan(),
      dbListProgramKelas(true),
      dbListMentorKanvas(),
      dbListSiswa(),
      dbListAllRaporProgram(),
    ]);

    const pk = pkBundle.rows.find((item) => item.id === programKelasId && item.program === 'KANVAS');
    if (!pk) {
      res.status(404).json({error: 'Kelas program KANVAS tidak ditemukan.'});
      return;
    }

    const isAssignedMentor = mentorBundle.rows.some(
      (m) => m.program_kelas_id === pk.id && m.mentor_id === user.id
    );
    if (user.role !== 'admin') {
      if (!isAssignedMentor) {
        res.status(403).json({error: 'Anda tidak dipetakan sebagai Mentor kelas KANVAS ini.'});
        return;
      }
      if (!pengaturan.input_dibuka && !pengaturan.menu_rapor_aktif) {
        res.status(403).json({
          error: 'Periode input nilai dan menu rapor saat ini ditutup oleh Admin.',
          locked: true,
        });
        return;
      }
    }

    const activeStudentIds = new Set(allActiveSiswa.map((s) => s.id));
    const targetNameNorm = pk.nama.trim().toLowerCase();
    const memberIds = new Set<string>();
    for (const pr of progRes.rows) {
      if (
        pr.kategori === 'kanvas' &&
        pr.kelas_program.trim().toLowerCase() === targetNameNorm &&
        activeStudentIds.has(pr.siswa_id)
      ) {
        memberIds.add(pr.siswa_id);
      }
    }

    const konversiConfig = normalizeKonversiConfig(pengaturan.konversi_program);
    const effectiveKonversiConfig = {...konversiConfig, aktif: true};

    const sanitizedRows: Array<{
      siswa_id: string;
      nilai_angka: number | null;
      predikat: string;
      keterangan: string;
    }> = [];

    for (const item of rawRows as Array<Record<string, unknown>>) {
      const siswaId = String(item?.siswa_id || '').trim();
      if (!siswaId || !memberIds.has(siswaId)) continue;

      let nilaiAngka: number | null = null;
      const rawScore = item?.nilai_angka;
      if (rawScore !== null && rawScore !== undefined && String(rawScore).trim() !== '') {
        const parsed = parseScoreValue(rawScore);
        if (!parsed.valid || parsed.value === null) {
          res.status(400).json({error: 'Nilai angka harus bilangan bulat 0–100.'});
          return;
        }
        nilaiAngka = parsed.value;
      }

      const predikat =
        nilaiAngka !== null
          ? convertNilaiToPredikat(nilaiAngka, effectiveKonversiConfig)
          : String(item?.predikat ?? '').trim().slice(0, 80);

      sanitizedRows.push({
        siswa_id: siswaId,
        nilai_angka: nilaiAngka,
        predikat,
        keterangan: String(item?.keterangan ?? '').trim().slice(0, 500),
      });
    }

    await dbBatchSaveKanvasScores({
      kelasProgram: pk.nama,
      rows: sanitizedRows,
      userId: user.id,
    });

    res.json({saved: sanitizedRows.length, rows: sanitizedRows});
  });

  // ================== FASE 3: RAPOR WALI KELAS (NON-MAPEL) ==================

  app.get('/api/rapor/kelas-data', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const [pengaturan, allKelas, pkBundle, activeMapels, mentorBundle, profiles] = await Promise.all([
      dbGetPengaturan(),
      dbListKelas(true),
      dbListProgramKelas(true),
      dbListMapel(true),
      dbListMentorKanvas(),
      dbListProfiles(true),
    ]);
    if (!pengaturan.menu_rapor_aktif && user.role !== 'admin') {
      res.status(403).json({error: 'Menu Rapor saat ini dinonaktifkan oleh Admin.'});
      return;
    }

    const canIsiRapor = hasPermission(user, pengaturan, 'rapor.isi_non_mapel');
    const canCetakRapor = hasPermission(user, pengaturan, 'rapor.cetak');
    const canEditIdentitas = hasPermission(user, pengaturan, 'rapor.edit_identitas');
    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');

    if (!canIsiRapor && !canCetakRapor && !canEditIdentitas) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengakses menu Rapor.'});
      return;
    }

    const isClassBroadAccess = hasMonitoringAll || user.role === 'panitia';
    if (!isClassBroadAccess && !user.kelas_wali) {
      res.status(403).json({error: 'Menu Rapor tersedia untuk Wali Kelas atau akun berizin lintas kelas.'});
      return;
    }

    const profMap = new Map(profiles.map((p) => [p.id, p]));
    const pkMap = new Map(pkBundle.rows.map((pk) => [pk.id, pk]));
    const kanvasMentorsByKelas: Record<string, string[]> = {};
    for (const mk of mentorBundle.rows) {
      const pk = pkMap.get(mk.program_kelas_id);
      const prof = profMap.get(mk.mentor_id);
      if (!pk || pk.program !== 'KANVAS' || !prof) continue;
      const arr = kanvasMentorsByKelas[pk.nama] || [];
      if (!arr.includes(prof.nama)) arr.push(prof.nama);
      kanvasMentorsByKelas[pk.nama] = arr;
    }

    const accessibleKelas = isClassBroadAccess
      ? allKelas
      : allKelas.filter((k) => k.nama === user.kelas_wali);

    const requestedKelas = typeof req.query.kelas === 'string' ? req.query.kelas.trim() : '';
    const targetKelas = isClassBroadAccess
      ? requestedKelas || accessibleKelas[0]?.nama || ''
      : user.kelas_wali || '';

    if (requestedKelas && !isClassBroadAccess && requestedKelas !== user.kelas_wali) {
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
        program_kelas: pkBundle.rows,
        program_konversi_source: null,
        kanvas_mentors_by_kelas: kanvasMentorsByKelas,
        ekskul: [],
        catatan: [],
        migration_required: pkBundle.migration_required,
      });
      return;
    }

    const studentBundle = await dbListSiswaIdentitas(targetKelas, true);
    const students = studentBundle.rows;
    const studentIds = students.map((s) => s.id);
    const konversiConfig = normalizeKonversiConfig(pengaturan.konversi_program);
    const konversiMapel = konversiConfig.aktif
      ? findKonversiSourceMapel(activeMapels, konversiConfig)
      : null;

    const [raporBundle, konversiNilaiRows] = await Promise.all([
      dbGetRaporKelasBundle(studentIds),
      konversiMapel && studentIds.length > 0
        ? dbListNilai({mapelId: konversiMapel.id, siswaIds: studentIds})
        : Promise.resolve([]),
    ]);

    let programKonversiSource: {
      mapel_id: string;
      mapel_nama: string;
      by_siswa: Record<string, {nilai: number | null; predikat: string}>;
    } | null = null;

    if (konversiMapel) {
      const nilaiMap = new Map(konversiNilaiRows.map((n) => [n.siswa_id, n]));
      const bySiswa: Record<string, {nilai: number | null; predikat: string}> = {};
      for (const s of students) {
        const n = nilaiMap.get(s.id);
        const na = computeNilaiAkhir(
          n?.sas ?? null,
          n?.rt ?? null,
          n?.rph ?? null,
          konversiMapel.hanya_sas
        );
        bySiswa[s.id] = {
          nilai: na,
          predikat: convertNilaiToPredikat(na, konversiConfig),
        };
      }
      programKonversiSource = {
        mapel_id: konversiMapel.id,
        mapel_nama: konversiMapel.nama,
        by_siswa: bySiswa,
      };
    }

    res.json({
      kelas: targetKelas,
      accessible_kelas: accessibleKelas,
      pengaturan,
      students,
      profil_lulusan: raporBundle.profil_lulusan,
      program_unggulan: raporBundle.program_unggulan,
      program_kelas: pkBundle.rows,
      program_konversi_source: programKonversiSource,
      kanvas_mentors_by_kelas: kanvasMentorsByKelas,
      ekskul: raporBundle.ekskul,
      catatan: raporBundle.catatan,
      migration_required:
        studentBundle.migration_required || raporBundle.migration_required || pkBundle.migration_required,
    });
  });

  app.get('/api/rapor/cetak-data', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const [pengaturan, allKelas, activeMapels, profiles] = await Promise.all([
      dbGetPengaturan(),
      dbListKelas(true),
      dbListMapel(true),
      dbListProfiles(true),
    ]);
    if (!pengaturan.menu_rapor_aktif && user.role !== 'admin') {
      res.status(403).json({error: 'Menu Rapor saat ini dinonaktifkan oleh Admin.'});
      return;
    }
    if (!hasPermission(user, pengaturan, 'rapor.cetak')) {
      res.status(403).json({error: 'Anda tidak memiliki izin mencetak rapor.'});
      return;
    }

    const isClassBroadAccess =
      user.role === 'admin' ||
      user.role === 'panitia' ||
      hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    if (!isClassBroadAccess && !user.kelas_wali) {
      res.status(403).json({error: 'Hanya Wali Kelas, Panitia, atau Admin yang memiliki akses cetak rapor.'});
      return;
    }

    const requestedKelas = typeof req.query.kelas === 'string' ? req.query.kelas.trim() : '';
    const targetKelas = isClassBroadAccess
      ? requestedKelas || allKelas[0]?.nama || ''
      : user.kelas_wali || '';

    if (requestedKelas && !isClassBroadAccess && requestedKelas !== user.kelas_wali) {
      res.status(403).json({error: 'Anda hanya dapat mencetak rapor kelas perwalian Anda.'});
      return;
    }

    if (!targetKelas) {
      res.json({
        kelas: '',
        wali_kelas: null,
        excluded_konversi_mapel_id: null,
        mapel_list: activeMapels,
        nilai: [],
        capaian_mapel: [],
      });
      return;
    }

    const waliProfile =
      profiles.find((p) => p.aktif && p.role === 'guru' && p.kelas_wali === targetKelas) ||
      profiles.find((p) => p.aktif && p.kelas_wali === targetKelas) ||
      null;
    const students = await dbListSiswa(targetKelas, true);
    const studentIds = students.map((s) => s.id);
    const konversiConfig = normalizeKonversiConfig(pengaturan.konversi_program);
    const konversiMapel = konversiConfig.aktif
      ? findKonversiSourceMapel(activeMapels, konversiConfig)
      : null;

    const [nilaiRows, capaianRes] = await Promise.all([
      studentIds.length > 0 ? dbListNilai({siswaIds: studentIds}) : Promise.resolve([]),
      studentIds.length > 0
        ? dbListRaporCapaianMapel({siswaIds: studentIds})
        : Promise.resolve({rows: [], migration_required: false}),
    ]);

    const mapelById = new Map(activeMapels.map((m) => [m.id, m]));
    const formattedNilai = nilaiRows
      .filter((n) => mapelById.has(n.mapel_id))
      .map((n) => {
        const m = mapelById.get(n.mapel_id)!;
        const na = computeNilaiAkhir(n.sas ?? null, n.rt ?? null, n.rph ?? null, m.hanya_sas);
        return {
          siswa_id: n.siswa_id,
          mapel_id: n.mapel_id,
          sas: n.sas ?? null,
          rt: n.rt ?? null,
          rph: n.rph ?? null,
          nilai_akhir: na,
          remidi: isRemidi(na, m.kkm),
        };
      });

    const formattedCapaian = capaianRes.rows.map((c) => ({
      siswa_id: c.siswa_id,
      mapel_id: c.mapel_id,
      deskripsi_capaian: c.deskripsi_capaian || '',
    }));

    res.json({
      kelas: targetKelas,
      wali_kelas: waliProfile
        ? {
            nama: waliProfile.nama,
            nip: waliProfile.nip || '',
          }
        : null,
      excluded_konversi_mapel_id: konversiMapel?.id || null,
      mapel_list: activeMapels,
      nilai: formattedNilai,
      capaian_mapel: formattedCapaian,
    });
  });

  app.put('/api/rapor/siswa/:siswaId', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const pengaturan = await dbGetPengaturan();
    if (!pengaturan.menu_rapor_aktif && user.role !== 'admin') {
      res.status(403).json({error: 'Menu Rapor saat ini dinonaktifkan oleh Admin.'});
      return;
    }
    if (!hasPermission(user, pengaturan, 'rapor.isi_non_mapel')) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengisi atau mengubah data rapor non-mapel.'});
      return;
    }

    const siswa = await dbFindSiswaById(req.params.siswaId);
    if (!siswa) {
      res.status(404).json({error: 'Siswa tidak ditemukan.'});
      return;
    }

    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    if (!hasMonitoringAll && user.kelas_wali !== siswa.kelas) {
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
          kanvas?: {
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

      let lockedUtamaPredikat: string | null = null;
      const konversiConfig = normalizeKonversiConfig(pengaturan.konversi_program);
      if (konversiConfig.aktif && rawUtama && typeof rawUtama === 'object') {
        const activeMapels = await dbListMapel(true);
        const konversiMapel = findKonversiSourceMapel(activeMapels, konversiConfig);
        if (konversiMapel) {
          const nilaiOne = await dbGetNilaiOne(siswa.id, konversiMapel.id);
          const na = computeNilaiAkhir(
            nilaiOne?.sas ?? null,
            nilaiOne?.rt ?? null,
            nilaiOne?.rph ?? null,
            konversiMapel.hanya_sas
          );
          lockedUtamaPredikat = convertNilaiToPredikat(na, konversiConfig);
        }
      }

      if (rawUtama && typeof rawUtama === 'object') {
        const progName = String(rawUtama.program || '').trim();
        if (progName !== 'Kitab Kuning' && progName !== 'Tahfizh') {
          res.status(400).json({error: 'Program utama hanya boleh Kitab Kuning atau Tahfizh.'});
          return;
        }
        utama = {
          program: progName,
          kelas_program: String(rawUtama.kelas_program ?? '').slice(0, 80),
          predikat:
            lockedUtamaPredikat !== null
              ? lockedUtamaPredikat
              : String(rawUtama.predikat ?? '').slice(0, 80),
          keterangan: String(rawUtama.keterangan ?? '').slice(0, 500),
        };
      }

      let kanvasLockedByMentor = false;
      if (user.role !== 'admin') {
        const [pkBundle, mentorBundle, existingRapor] = await Promise.all([
          dbListProgramKelas(true),
          dbListMentorKanvas(),
          dbGetRaporKelasBundle([siswa.id]),
        ]);
        const existingKanvasKelas =
          existingRapor.program_unggulan.find((p) => p.kategori === 'kanvas')?.kelas_program || '';
        const submittedKanvasKelas =
          rawKanvas && typeof rawKanvas === 'object' ? String(rawKanvas.kelas_program ?? '') : '';
        const checkKelasNames = new Set(
          [existingKanvasKelas.trim().toLowerCase(), submittedKanvasKelas.trim().toLowerCase()].filter(
            Boolean
          )
        );
        const mentoredPkIds = new Set(mentorBundle.rows.map((m) => m.program_kelas_id));
        kanvasLockedByMentor = pkBundle.rows.some(
          (pk) =>
            pk.program === 'KANVAS' &&
            mentoredPkIds.has(pk.id) &&
            checkKelasNames.has(pk.nama.trim().toLowerCase())
        );
      }

      const kanvas = kanvasLockedByMentor
        ? undefined
        : rawKanvas && typeof rawKanvas === 'object'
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
    const pengaturan = await dbGetPengaturan();
    if (!pengaturan.menu_rapor_aktif && user.role !== 'admin') {
      res.status(403).json({error: 'Menu Rapor saat ini dinonaktifkan oleh Admin.'});
      return;
    }
    if (!hasPermission(user, pengaturan, 'rapor.isi_non_mapel')) {
      res.status(403).json({error: 'Anda tidak memiliki izin mengubah catatan & absensi rapor.'});
      return;
    }

    const kelas = String(req.body?.kelas || '').trim();
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!kelas || rows.length === 0) {
      res.status(400).json({error: 'Kelas dan daftar catatan siswa wajib diisi.'});
      return;
    }
    const hasMonitoringAll =
      user.role === 'admin' || hasPermission(user, pengaturan, 'monitoring.kelengkapan_all');
    if (!hasMonitoringAll && user.kelas_wali !== kelas) {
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

  // ================== FASE 2: TUJUAN PEMBELAJARAN (TP) & CAPAIAN KOMPETENSI MAPEL ==================

  async function resolveMapelEditPermission(
    user: SessionUser,
    kelas: string,
    mapelId: string,
    hanyaSas?: boolean
  ): Promise<{canView: boolean; canEdit: boolean; reason?: string}> {
    if (user.role === 'admin') return {canView: true, canEdit: true};

    const [pengaturan, userMappings] = await Promise.all([
      dbGetPengaturan(),
      dbListGuruMapel(user.id),
    ]);
    const hasAssignment = userMappings.some((m) => m.kelas === kelas && m.mapel_id === mapelId);
    const isWaliOfClass = user.role !== 'panitia' && user.kelas_wali === kelas;

    if (user.role !== 'panitia' && !hasAssignment && !isWaliOfClass) {
      return {
        canView: false,
        canEdit: false,
        reason: 'Anda tidak memiliki akses ke kelas dan mata pelajaran ini.',
      };
    }

    if (hanyaSas) {
      return {
        canView: true,
        canEdit: false,
        reason: 'Mata pelajaran Hanya ASAS dikelola oleh Admin (guru & wali kelas hanya melihat).',
      };
    }

    const cpTpAktif = pengaturan.input_cp_tp_dibuka ?? true;
    if (!cpTpAktif) {
      return {
        canView: false,
        canEdit: false,
        reason: 'Menu Input CP/TP & Capaian Kompetensi belum diaktifkan oleh Admin.',
      };
    }

    if (hasAssignment) {
      return {canView: true, canEdit: true};
    }
    if (!pengaturan.input_dibuka && isWaliOfClass) {
      return {canView: true, canEdit: true};
    }

    return {
      canView: true,
      canEdit: false,
      reason:
        user.role === 'panitia'
          ? 'Peran Panitia bersifat hanya-baca untuk mapel yang tidak Anda ampu.'
          : pengaturan.input_dibuka
            ? 'Hanya Guru Pengampu mapel ini (atau Admin) yang dapat mengubah TP dan Capaian saat input nilai dibuka.'
            : 'Hanya Guru Pengampu mapel ini, Wali Kelas yang bersangkutan, atau Admin yang dapat mengubah TP dan Capaian.',
    };
  }

  app.get('/api/capaian-kompetensi', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kelas = String(req.query.kelas || '').trim();
    const mapelId = String(req.query.mapelId || '').trim();

    if (!kelas || !mapelId) {
      res.status(400).json({error: 'Parameter kelas dan mapelId wajib diisi.'});
      return;
    }

    const mapel = await dbGetMapelById(mapelId);
    if (!mapel) {
      res.status(404).json({error: 'Mata pelajaran tidak ditemukan.'});
      return;
    }

    const [pengaturan, perm, studentBundle, tpRes, otherKelasRes] = await Promise.all([
      dbGetPengaturan(),
      resolveMapelEditPermission(user, kelas, mapelId, mapel.hanya_sas),
      dbListSiswaIdentitas(kelas, true),
      dbListTujuanPembelajaran({kelas, mapelId, activeOnly: true}),
      dbListOtherKelasWithTp(mapelId, kelas),
    ]);

    if (!perm.canView) {
      res.status(403).json({error: perm.reason || 'Akses ditolak.'});
      return;
    }

    const siswaIds = studentBundle.rows.map((s) => s.id);
    const [nilaiList, capaianRes] = await Promise.all([
      siswaIds.length > 0 ? dbListNilai({mapelId, siswaIds}) : Promise.resolve([]),
      dbListRaporCapaianMapel({siswaIds, mapelId}),
    ]);

    const nilaiBySiswa = new Map(nilaiList.map((n) => [n.siswa_id, n]));
    const students = studentBundle.rows.map((s) => {
      const n = nilaiBySiswa.get(s.id);
      const na = computeNilaiAkhir(n?.sas ?? null, n?.rt ?? null, n?.rph ?? null, mapel.hanya_sas);
      return {
        siswa_id: s.id,
        nama: s.nama,
        nisn: s.nisn || '',
        nilai_akhir: na,
        remidi: isRemidi(na, mapel.kkm),
      };
    });

    res.json({
      kelas,
      mapel,
      pengaturan,
      can_edit: perm.canEdit,
      edit_reason: perm.reason,
      tp_list: tpRes.rows,
      other_kelas_with_tp: otherKelasRes.rows,
      students,
      capaian_rows: capaianRes.rows,
      migration_required:
        tpRes.migration_required ||
        otherKelasRes.migration_required ||
        capaianRes.migration_required,
    });
  });

  app.post('/api/tp', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kelas = String(req.body?.kelas || '').trim();
    const mapelId = String(req.body?.mapel_id || '').trim();
    const deskripsi = String(req.body?.deskripsi || '').trim();
    const rawUrutan = req.body?.urutan;

    if (!kelas || !mapelId || !deskripsi) {
      res.status(400).json({error: 'Kelas, mata pelajaran, dan deskripsi TP wajib diisi.'});
      return;
    }
    if (deskripsi.length > 400) {
      res.status(400).json({error: 'Deskripsi TP maksimal 400 karakter.'});
      return;
    }

    const mapel = await dbGetMapelById(mapelId);
    if (!mapel) {
      res.status(404).json({error: 'Mata pelajaran tidak ditemukan.'});
      return;
    }

    const perm = await resolveMapelEditPermission(user, kelas, mapelId, mapel.hanya_sas);
    if (!perm.canEdit) {
      res.status(403).json({error: perm.reason || 'Anda tidak memiliki izin menambah TP.'});
      return;
    }

    const tp = await dbCreateTujuanPembelajaran({
      kelas,
      mapelId,
      deskripsi,
      urutan: typeof rawUrutan === 'number' ? rawUrutan : undefined,
      userId: user.id,
    });

    res.status(201).json({tp});
  });

  app.post('/api/tp/reorder', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kelas = String(req.body?.kelas || '').trim();
    const mapelId = String(req.body?.mapel_id || '').trim();
    const rawIds = req.body?.ordered_ids;

    if (!kelas || !mapelId || !Array.isArray(rawIds) || rawIds.length === 0) {
      res.status(400).json({error: 'Parameter kelas, mapel, dan urutan TP wajib valid.'});
      return;
    }

    const mapel = await dbGetMapelById(mapelId);
    if (!mapel) {
      res.status(404).json({error: 'Mata pelajaran tidak ditemukan.'});
      return;
    }

    const perm = await resolveMapelEditPermission(user, kelas, mapelId, mapel.hanya_sas);
    if (!perm.canEdit) {
      res.status(403).json({error: perm.reason || 'Anda tidak memiliki izin mengubah urutan TP.'});
      return;
    }

    const orderedIds = rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean);
    await dbReorderTujuanPembelajaran(kelas, mapelId, orderedIds);
    res.json({ok: true});
  });

  app.patch('/api/tp/:id', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const existing = await dbGetTujuanPembelajaranById(req.params.id);
    if (!existing) {
      res.status(404).json({error: 'Tujuan Pembelajaran tidak ditemukan.'});
      return;
    }

    const mapel = await dbGetMapelById(existing.mapel_id);
    const perm = await resolveMapelEditPermission(
      user,
      existing.kelas,
      existing.mapel_id,
      mapel?.hanya_sas
    );
    if (!perm.canEdit) {
      res.status(403).json({error: perm.reason || 'Anda tidak memiliki izin mengubah TP.'});
      return;
    }

    const updates: {deskripsi?: string; urutan?: number; aktif?: boolean} = {};
    if (typeof req.body?.deskripsi === 'string') {
      const cleaned = req.body.deskripsi.trim();
      if (!cleaned) {
        res.status(400).json({error: 'Deskripsi TP tidak boleh kosong.'});
        return;
      }
      if (cleaned.length > 400) {
        res.status(400).json({error: 'Deskripsi TP maksimal 400 karakter.'});
        return;
      }
      updates.deskripsi = cleaned;
    }
    if (typeof req.body?.urutan === 'number' && Number.isFinite(req.body.urutan)) {
      updates.urutan = req.body.urutan;
    }
    if (typeof req.body?.aktif === 'boolean') {
      updates.aktif = req.body.aktif;
    }

    const tp = await dbUpdateTujuanPembelajaran(existing.id, updates);
    res.json({tp});
  });

  app.delete('/api/tp/:id', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const existing = await dbGetTujuanPembelajaranById(req.params.id);
    if (!existing) {
      res.status(404).json({error: 'Tujuan Pembelajaran tidak ditemukan.'});
      return;
    }

    const mapel = await dbGetMapelById(existing.mapel_id);
    const perm = await resolveMapelEditPermission(
      user,
      existing.kelas,
      existing.mapel_id,
      mapel?.hanya_sas
    );
    if (!perm.canEdit) {
      res.status(403).json({error: perm.reason || 'Anda tidak memiliki izin menghapus TP.'});
      return;
    }

    const result = await dbDeleteOrArchiveTujuanPembelajaran(existing.id);
    res.json(result);
  });

  app.post('/api/tp/copy', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const sourceKelas = String(req.body?.source_kelas || '').trim();
    const targetKelas = String(req.body?.target_kelas || '').trim();
    const mapelId = String(req.body?.mapel_id || '').trim();

    if (!sourceKelas || !targetKelas || !mapelId) {
      res.status(400).json({error: 'Kelas asal, kelas tujuan, dan mapel wajib dipilih.'});
      return;
    }
    if (sourceKelas === targetKelas) {
      res.status(400).json({error: 'Kelas asal dan kelas tujuan tidak boleh sama.'});
      return;
    }

    const mapel = await dbGetMapelById(mapelId);
    if (!mapel) {
      res.status(404).json({error: 'Mata pelajaran tidak ditemukan.'});
      return;
    }

    const perm = await resolveMapelEditPermission(user, targetKelas, mapelId, mapel.hanya_sas);
    if (!perm.canEdit) {
      res.status(403).json({error: perm.reason || 'Anda tidak memiliki izin menyalin TP ke kelas ini.'});
      return;
    }

    const result = await dbCopyTujuanPembelajaranFromKelas({
      sourceKelas,
      targetKelas,
      mapelId,
      userId: user.id,
    });

    res.json(result);
  });

  app.put('/api/capaian-kompetensi', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kelas = String(req.body?.kelas || '').trim();
    const mapelId = String(req.body?.mapel_id || '').trim();
    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : [];

    if (!kelas || !mapelId || rawRows.length === 0) {
      res.status(400).json({error: 'Kelas, mata pelajaran, dan daftar capaian siswa wajib diisi.'});
      return;
    }

    const mapel = await dbGetMapelById(mapelId);
    if (!mapel) {
      res.status(404).json({error: 'Mata pelajaran tidak ditemukan.'});
      return;
    }

    const perm = await resolveMapelEditPermission(user, kelas, mapelId, mapel.hanya_sas);
    if (!perm.canEdit) {
      res.status(403).json({error: perm.reason || 'Anda tidak memiliki izin menyimpan capaian kompetensi.'});
      return;
    }

    const classStudents = await dbListSiswa(kelas, true);
    const allowedIds = new Set(classStudents.map((s) => s.id));

    const validRows = rawRows
      .filter((r: Record<string, unknown>) => allowedIds.has(String(r?.siswa_id || '')))
      .map((r: Record<string, unknown>) => ({
        siswa_id: String(r.siswa_id),
        tp_tercapai_ids: Array.isArray(r.tp_tercapai_ids)
          ? r.tp_tercapai_ids.slice(0, 50).map((id) => String(id))
          : [],
        tp_bimbingan_ids: Array.isArray(r.tp_bimbingan_ids)
          ? r.tp_bimbingan_ids.slice(0, 50).map((id) => String(id))
          : [],
        deskripsi_capaian: String(r.deskripsi_capaian ?? '').slice(0, 2000),
      }));

    if (validRows.length === 0) {
      res.status(400).json({error: 'Tidak ada baris siswa yang valid untuk kelas ini.'});
      return;
    }

    const saved = await dbBatchSaveRaporCapaianMapel({
      mapelId,
      rows: validRows,
      userId: user.id,
    });

    res.json({saved: saved.length, rows: saved});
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
