import type {MapelDeadlineStatus, MapelItem} from '../types.js';

const BULAN_INDO = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function normalizeDateInput(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return '';
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return '';
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function normalizeDeadlineInput(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';

  const dateTimeMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (dateTimeMatch) {
    const datePart = normalizeDateInput(dateTimeMatch[1]);
    if (!datePart) return '';
    const hh = Number(dateTimeMatch[2]);
    const mm = Number(dateTimeMatch[3]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
    return `${datePart}T${dateTimeMatch[2]}:${dateTimeMatch[3]}`;
  }

  const dateOnly = normalizeDateInput(s);
  if (dateOnly) {
    return `${dateOnly}T23:59`;
  }
  return '';
}

export function parseWibDeadlineMs(deadlineRaw?: string | null): number | null {
  const normalized = normalizeDeadlineInput(deadlineRaw);
  if (!normalized) return null;
  const ms = Date.parse(`${normalized}:59+07:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function suggestDeadlineFromExamDate(
  examDateRaw: string,
  offsetDays: number,
  timeStr = '23:59'
): string {
  const datePart = normalizeDateInput(examDateRaw);
  if (!datePart) return '';
  const [y, m, d] = datePart.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  const cleanTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '23:59';
  return `${yy}-${mm}-${dd}T${cleanTime}`;
}

export function formatShortWibDate(dateStr?: string | null): string {
  const clean = normalizeDateInput(dateStr);
  if (!clean) return '';
  const [, m, d] = clean.split('-');
  const monthIdx = Number(m) - 1;
  return `${Number(d)} ${BULAN_INDO[monthIdx] || m}`;
}

export function formatShortWibDateTime(deadlineStr?: string | null): string {
  const clean = normalizeDeadlineInput(deadlineStr);
  if (!clean) return '';
  const [datePart, timePart] = clean.split('T');
  const shortDate = formatShortWibDate(datePart);
  return timePart ? `${shortDate} ${timePart} WIB` : shortDate;
}

function getWibCalendarDayIndex(ms: number): number {
  const shifted = new Date(ms + WIB_OFFSET_MS);
  return Math.floor(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 86_400_000
  );
}

export function getMapelDeadlineStatus(
  mapel: Pick<MapelItem, 'tanggal_ujian' | 'deadline_rt_rph' | 'hanya_sas'>,
  nowMs = Date.now()
): MapelDeadlineStatus {
  const tanggalUjian = normalizeDateInput(mapel.tanggal_ujian);
  const deadlineRaw = normalizeDeadlineInput(mapel.deadline_rt_rph);
  const tanggalUjianLabel = formatShortWibDate(tanggalUjian);
  const deadlineLabel = formatShortWibDateTime(deadlineRaw);

  if (mapel.hanya_sas || !deadlineRaw) {
    return {
      has_deadline: false,
      is_expired: false,
      is_urgent: false,
      tanggal_ujian_label: tanggalUjianLabel,
      deadline_label: deadlineLabel,
      short_badge: tanggalUjianLabel ? `Ujian ${tanggalUjianLabel}` : '',
      detail_text: tanggalUjianLabel ? `Jadwal ujian ${tanggalUjianLabel}` : '',
      tone: 'neutral',
    };
  }

  const deadlineMs = parseWibDeadlineMs(deadlineRaw);
  if (deadlineMs === null) {
    return {
      has_deadline: false,
      is_expired: false,
      is_urgent: false,
      tanggal_ujian_label: tanggalUjianLabel,
      deadline_label: deadlineLabel,
      short_badge: '',
      detail_text: '',
      tone: 'neutral',
    };
  }

  const diffMs = deadlineMs - nowMs;
  if (diffMs < 0) {
    return {
      has_deadline: true,
      is_expired: true,
      is_urgent: false,
      tanggal_ujian_label: tanggalUjianLabel,
      deadline_label: deadlineLabel,
      short_badge: 'Deadline Lewat',
      detail_text: `Batas input RT/RPH telah lewat (${deadlineLabel})`,
      tone: 'rose',
    };
  }

  const nowDayIdx = getWibCalendarDayIndex(nowMs);
  const deadlineDayIdx = getWibCalendarDayIndex(deadlineMs);
  const dayDiff = deadlineDayIdx - nowDayIdx;

  if (dayDiff === 0) {
    const hoursLeft = Math.max(0, Math.floor(diffMs / 3_600_000));
    const minsLeft = Math.max(1, Math.floor((diffMs % 3_600_000) / 60_000));
    const badge =
      hoursLeft >= 1 ? `Hari Ini · ${hoursLeft}j` : `Hari Ini · ${minsLeft}m`;
    return {
      has_deadline: true,
      is_expired: false,
      is_urgent: true,
      tanggal_ujian_label: tanggalUjianLabel,
      deadline_label: deadlineLabel,
      short_badge: badge,
      detail_text: `Tenggat RT/RPH hari ini pukul ${deadlineRaw.slice(11)} WIB`,
      tone: 'amber',
    };
  }

  if (dayDiff === 1) {
    return {
      has_deadline: true,
      is_expired: false,
      is_urgent: true,
      tanggal_ujian_label: tanggalUjianLabel,
      deadline_label: deadlineLabel,
      short_badge: 'Besok Deadline',
      detail_text: `Tenggat RT/RPH besok (${deadlineLabel})`,
      tone: 'amber',
    };
  }

  return {
    has_deadline: true,
    is_expired: false,
    is_urgent: false,
    tanggal_ujian_label: tanggalUjianLabel,
    deadline_label: deadlineLabel,
    short_badge: `Sisa ${dayDiff} Hari`,
    detail_text: `Batas input RT/RPH: ${deadlineLabel}`,
    tone: 'emerald',
  };
}
