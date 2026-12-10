import type {KonversiAturanRow, KonversiProgramConfig, MapelItem} from '../types.js';

export const DEFAULT_KONVERSI_PROGRAM: KonversiProgramConfig = {
  aktif: true,
  sumber_mapel_nama: 'P2AT',
  aturan: [
    {min: 90, predikat: 'Sangat Baik'},
    {min: 75, predikat: 'Baik'},
    {min: 0, predikat: 'Cukup'},
  ],
};

export function normalizeKonversiAturan(rawAturan: unknown): KonversiAturanRow[] {
  if (!Array.isArray(rawAturan)) {
    return DEFAULT_KONVERSI_PROGRAM.aturan.map((r) => ({...r}));
  }

  const byMin = new Map<number, string>();
  for (const item of rawAturan) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawMin = Number(rec.min);
    const predikat = String(rec.predikat ?? '').trim().slice(0, 60);
    if (!Number.isFinite(rawMin) || !predikat) continue;
    const clampedMin = Math.max(0, Math.min(100, Math.round(rawMin)));
    byMin.set(clampedMin, predikat);
  }

  if (byMin.size === 0) {
    return DEFAULT_KONVERSI_PROGRAM.aturan.map((r) => ({...r}));
  }

  return Array.from(byMin.entries())
    .map(([min, predikat]) => ({min, predikat}))
    .sort((a, b) => b.min - a.min);
}

export function normalizeKonversiConfig(raw: unknown): KonversiProgramConfig {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = null;
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }

  if (!obj) {
    return {
      aktif: DEFAULT_KONVERSI_PROGRAM.aktif,
      sumber_mapel_nama: DEFAULT_KONVERSI_PROGRAM.sumber_mapel_nama,
      aturan: DEFAULT_KONVERSI_PROGRAM.aturan.map((r) => ({...r})),
    };
  }

  const sumberMapelId =
    typeof obj.sumber_mapel_id === 'string' && obj.sumber_mapel_id.trim()
      ? obj.sumber_mapel_id.trim()
      : undefined;
  const rawName = typeof obj.sumber_mapel_nama === 'string' ? obj.sumber_mapel_nama.trim() : '';

  return {
    aktif: typeof obj.aktif === 'boolean' ? obj.aktif : true,
    ...(sumberMapelId ? {sumber_mapel_id: sumberMapelId} : {}),
    sumber_mapel_nama: rawName || (sumberMapelId ? '' : DEFAULT_KONVERSI_PROGRAM.sumber_mapel_nama),
    aturan: normalizeKonversiAturan(obj.aturan),
  };
}

export function findKonversiSourceMapel(
  mapels: MapelItem[],
  config: KonversiProgramConfig
): MapelItem | null {
  if (!config.aktif) return null;
  const active = mapels.filter((m) => m.aktif);

  if (config.sumber_mapel_id) {
    const byId = active.find((m) => m.id === config.sumber_mapel_id);
    if (byId) return byId;
  }

  const targetName = (config.sumber_mapel_nama || '').trim().toLowerCase();
  if (targetName) {
    const byName = active.find((m) => m.nama.trim().toLowerCase() === targetName);
    if (byName) return byName;
  }

  return null;
}

export function convertNilaiToPredikat(
  nilai: number | null | undefined,
  config: KonversiProgramConfig
): string {
  if (!config.aktif) return '';
  if (nilai === null || nilai === undefined || !Number.isFinite(nilai)) return '';
  const sorted = normalizeKonversiAturan(config.aturan);
  for (const rule of sorted) {
    if (nilai >= rule.min) {
      return rule.predikat;
    }
  }
  return '';
}
