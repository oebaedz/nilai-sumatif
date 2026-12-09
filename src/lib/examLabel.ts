/**
 * Derives a concise exam column code (e.g. "ASAT", "ASAS", "ASTS")
 * from the configured assessment title in Profil Sekolah.
 */
export function getExamShortCode(judulSumatif?: string | null): string {
  const raw = (judulSumatif || '').trim();
  if (!raw) return 'ASAS';

  // Explicit prefix like "ASAT - Asesmen Sumatif Akhir Tahun" or parenthetical "(ASAT)"
  const parenMatch = raw.match(/\(([A-Z0-9]{2,6})\)/);
  if (parenMatch) return parenMatch[1];

  const prefixMatch = raw.match(/^([A-Z0-9]{2,6})\s*[-–:|]/);
  if (prefixMatch) return prefixMatch[1];

  const standaloneCode = raw.match(/\b(ASAT|ASAS|ASTS|ASTT|PSAT|PSAS|SAT|SAS|STS|PAT|PAS|PTS|UAS|UTS)\b/);
  if (standaloneCode) return standaloneCode[1];

  const lower = raw.toLowerCase();
  if (lower.includes('penilaian akhir tahun')) return 'PAT';
  if (lower.includes('penilaian akhir semester')) return 'PAS';
  if (lower.includes('penilaian tengah semester')) return 'PTS';
  if (lower.includes('akhir tahun')) return 'ASAT';
  if (lower.includes('akhir semester')) return 'ASAS';
  if (lower.includes('tengah semester')) return 'ASTS';
  if (lower.includes('tengah tahun')) return 'ASTT';

  const words = raw
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^\d+$/.test(w));

  if (words.length >= 2) {
    const initials = words
      .slice(0, 5)
      .map((w) => w[0].toUpperCase())
      .join('');
    if (initials.length >= 2) return initials;
  }

  return 'ASAS';
}
