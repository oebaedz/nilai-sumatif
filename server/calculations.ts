export function computeNilaiAkhir(
  sas: number | null,
  rt: number | null,
  rph: number | null,
  hanyaSas: boolean
): number | null {
  if (hanyaSas) {
    return sas !== null && sas !== undefined ? sas : null;
  }
  if (
    sas !== null &&
    sas !== undefined &&
    rt !== null &&
    rt !== undefined &&
    rph !== null &&
    rph !== undefined
  ) {
    return Math.round((sas + rt + rph) / 3);
  }
  return null;
}

export function isInputLengkap(
  sas: number | null,
  rt: number | null,
  rph: number | null,
  hanyaSas: boolean
): boolean {
  if (hanyaSas) {
    return sas !== null && sas !== undefined;
  }
  return rt !== null && rt !== undefined && rph !== null && rph !== undefined;
}

export function isRemidi(nilaiAkhir: number | null, kkm: number): boolean {
  return nilaiAkhir !== null && nilaiAkhir < kkm;
}

export function parseScoreValue(raw: unknown): {valid: boolean; value: number | null} {
  if (raw === null || raw === undefined || raw === '') {
    return {valid: true, value: null};
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    return {valid: true, value: null};
  }
  const str = String(raw).trim().replace(',', '.');
  const num = Number(str);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > 100) {
    return {valid: false, value: null};
  }
  return {valid: true, value: num};
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
