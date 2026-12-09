const BULAN_INDO = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

const BULAN_INDEX = new Map<string, number>([
  ['januari', 1],
  ['jan', 1],
  ['februari', 2],
  ['feb', 2],
  ['pebruari', 2],
  ['maret', 3],
  ['mar', 3],
  ['april', 4],
  ['apr', 4],
  ['mei', 5],
  ['may', 5],
  ['juni', 6],
  ['jun', 6],
  ['juli', 7],
  ['jul', 7],
  ['agustus', 8],
  ['agu', 8],
  ['ags', 8],
  ['aug', 8],
  ['september', 9],
  ['sep', 9],
  ['oktober', 10],
  ['okt', 10],
  ['oct', 10],
  ['november', 11],
  ['nov', 11],
  ['nopember', 11],
  ['desember', 12],
  ['des', 12],
  ['dec', 12],
]);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Converts ISO dates, DD/MM/YYYY, DD-MM-YYYY, or Indonesian text dates (e.g. "26 Desember 2026")
 * into "YYYY-MM-DD" for HTML <input type="date">. Returns "" if unparseable.
 */
export function toDateInputValue(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  const dmySlash = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmySlash) {
    const d = Number(dmySlash[1]);
    const m = Number(dmySlash[2]);
    const y = Number(dmySlash[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  const indoMatch = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (indoMatch) {
    const d = Number(indoMatch[1]);
    const monthNum = BULAN_INDEX.get(indoMatch[2].toLowerCase());
    const y = Number(indoMatch[3]);
    if (monthNum && d >= 1 && d <= 31) {
      return `${y}-${pad2(monthNum)}-${pad2(d)}`;
    }
  }

  return '';
}

/**
 * Formats a stored date (especially YYYY-MM-DD) into "26 Desember 2026" for display/print.
 */
export function formatTanggalIndo(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const iso = toDateInputValue(s);
  if (!iso) return s;
  const [y, m, d] = iso.split('-').map(Number);
  const bulan = BULAN_INDO[m - 1];
  if (!bulan) return s;
  return `${d} ${bulan} ${y}`;
}
