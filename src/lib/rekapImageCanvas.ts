import {getExamShortCode} from './examLabel';
import type {CompletenessCell, PengaturanData, RemidiItem} from '../types';

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function formatNowWib(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 16);
  }
}

export interface KelengkapanImageInput {
  kelas: string;
  pengaturan: PengaturanData;
  cells: CompletenessCell[];
  waliNama?: string;
  includeCapaian?: boolean;
}

export function generateKelengkapanRekapPng({
  kelas,
  pengaturan,
  cells,
  waliNama,
  includeCapaian = true,
}: KelengkapanImageInput): string {
  const logicalWidth = 920;
  const padX = 32;
  const headerH = 128;
  const summaryH = 88;
  const tableHeaderH = 40;
  const rowH = 42;
  const footerH = 48;

  const rows = cells;
  const totalHeight =
    headerH + 20 + summaryH + 20 + tableHeaderH + Math.max(rows.length, 1) * rowH + footerH + 20;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = logicalWidth * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.scale(scale, scale);

  const fontSans = '"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif';
  const fontMono = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
  const examCode = getExamShortCode(pengaturan.judul_sumatif);

  // Page Background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, logicalWidth, totalHeight);

  // Header Band
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(0, 0, logicalWidth, headerH);
  ctx.fillStyle = '#115e59';
  ctx.fillRect(0, headerH - 6, logicalWidth, 6);

  ctx.fillStyle = '#ccfbf1';
  ctx.font = `600 13px ${fontSans}`;
  ctx.fillText(
    fitText(ctx, (pengaturan.nama_sekolah || 'Sekolah').toUpperCase(), 620),
    padX,
    34
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 25px ${fontSans}`;
  ctx.fillText(`REKAP KELENGKAPAN NILAI — KELAS ${kelas}`, padX, 68);

  const semesterLabel = [pengaturan.semester, pengaturan.tahun_ajaran].filter(Boolean).join(' ');
  const totalSiswa = rows[0]?.total_siswa ?? 0;
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `500 13px ${fontSans}`;
  ctx.fillText(
    fitText(
      ctx,
      `${pengaturan.judul_sumatif}${semesterLabel ? ` · ${semesterLabel}` : ''} · ${totalSiswa} Siswa`,
      600
    ),
    padX,
    96
  );

  // Header Right Metadata
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ccfbf1';
  ctx.font = `600 12px ${fontSans}`;
  if (waliNama) {
    ctx.fillText(fitText(ctx, `Wali Kelas: ${waliNama}`, 250), logicalWidth - padX, 36);
  }
  ctx.fillStyle = '#f1f5f9';
  ctx.font = `500 12px ${fontMono}`;
  ctx.fillText(formatNowWib(), logicalWidth - padX, 96);
  ctx.textAlign = 'left';

  // KPI Cards
  const totalMapel = rows.length;
  const mapelLengkap = rows.filter((r) => r.lengkap).length;

  let rtTarget = 0;
  let rtDone = 0;
  let sasTarget = 0;
  let sasDone = 0;
  let capTarget = 0;
  let capDone = 0;

  for (const r of rows) {
    sasTarget += r.total_siswa;
    sasDone += r.sas_terisi;
    if (!r.hanya_sas) {
      rtTarget += r.total_siswa;
      rtDone += r.rt_rph_terisi;
      capTarget += r.total_siswa;
      capDone += r.capaian_terisi ?? 0;
    }
  }

  const rtPct = rtTarget > 0 ? Math.round((rtDone / rtTarget) * 100) : 0;
  const sasPct = sasTarget > 0 ? Math.round((sasDone / sasTarget) * 100) : 0;
  const capPct = capTarget > 0 ? Math.round((capDone / capTarget) * 100) : 0;

  const kpis = [
    {
      label: 'Mapel Lengkap',
      value: `${mapelLengkap}/${totalMapel}`,
      accent: mapelLengkap === totalMapel && totalMapel > 0 ? '#047857' : '#0f172a',
    },
    {
      label: 'Input RT / RPH',
      value: `${rtPct}%`,
      accent: rtPct === 100 ? '#047857' : '#0f766e',
    },
    {
      label: `Nilai ${examCode}`,
      value: `${sasPct}%`,
      accent: sasPct === 100 ? '#047857' : '#334155',
    },
    ...(includeCapaian
      ? [
          {
            label: 'Capaian TP',
            value: `${capPct}%`,
            accent: capPct === 100 ? '#047857' : '#b45309',
          },
        ]
      : []),
  ];

  const kpiY = headerH + 20;
  const kpiGap = 14;
  const kpiW = (logicalWidth - padX * 2 - kpiGap * (kpis.length - 1)) / kpis.length;

  kpis.forEach((k, idx) => {
    const kx = padX + idx * (kpiW + kpiGap);
    ctx.fillStyle = '#ffffff';
    drawRoundRect(ctx, kx, kpiY, kpiW, summaryH, 12);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = `600 12px ${fontSans}`;
    ctx.fillText(k.label, kx + 16, kpiY + 30);

    ctx.fillStyle = k.accent;
    ctx.font = `700 26px ${fontMono}`;
    ctx.fillText(k.value, kx + 16, kpiY + 66);
  });

  // Table Container
  const tableY = kpiY + summaryH + 20;
  const tableW = logicalWidth - padX * 2;
  const tableBodyH = Math.max(rows.length, 1) * rowH;
  const tableTotalH = tableHeaderH + tableBodyH;

  ctx.fillStyle = '#ffffff';
  drawRoundRect(ctx, padX, tableY, tableW, tableTotalH, 12);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Table Header Background
  ctx.save();
  drawRoundRect(ctx, padX, tableY, tableW, tableHeaderH, 12);
  ctx.clip();
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(padX, tableY, tableW, tableHeaderH);
  ctx.restore();

  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(padX, tableY + tableHeaderH);
  ctx.lineTo(padX + tableW, tableY + tableHeaderH);
  ctx.stroke();

  // Column x offsets
  const colNo = padX + 16;
  const colMapel = padX + 50;
  const colGuru = includeCapaian ? padX + 275 : padX + 295;
  const colRt = includeCapaian ? padX + 515 : padX + 555;
  const colSas = includeCapaian ? padX + 605 : padX + 660;
  const colCap = padX + 685;
  const colStatus = padX + tableW - 16;

  ctx.fillStyle = '#475569';
  ctx.font = `700 12px ${fontSans}`;
  const thBaseY = tableY + 25;
  ctx.fillText('No', colNo, thBaseY);
  ctx.fillText('Mata Pelajaran', colMapel, thBaseY);
  ctx.fillText('Guru Pengampu', colGuru, thBaseY);
  ctx.textAlign = 'center';
  ctx.fillText('RT/RPH', colRt + 25, thBaseY);
  ctx.fillText(examCode, colSas + 20, thBaseY);
  if (includeCapaian) {
    ctx.fillText('Capaian', colCap + 24, thBaseY);
  }
  ctx.textAlign = 'right';
  ctx.fillText('Status Nilai', colStatus, thBaseY);
  ctx.textAlign = 'left';

  if (rows.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = `500 13px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText('Belum ada data mata pelajaran.', padX + tableW / 2, tableY + tableHeaderH + 26);
    ctx.textAlign = 'left';
  } else {
    rows.forEach((r, idx) => {
      const ry = tableY + tableHeaderH + idx * rowH;
      if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(padX + 1, ry, tableW - 2, rowH);
      }
      if (idx > 0) {
        ctx.strokeStyle = '#f1f5f9';
        ctx.beginPath();
        ctx.moveTo(padX, ry);
        ctx.lineTo(padX + tableW, ry);
        ctx.stroke();
      }

      const textY = ry + 26;
      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 12px ${fontMono}`;
      ctx.fillText(String(idx + 1), colNo, textY);

      ctx.fillStyle = '#0f172a';
      ctx.font = `700 13px ${fontSans}`;
      ctx.fillText(fitText(ctx, r.mapel_nama, 215), colMapel, textY);

      const guruLabel = r.hanya_sas
        ? `Admin (Hanya ${examCode})`
        : r.guru_names.length > 0
          ? r.guru_names.join(', ')
          : 'Belum dipetakan';
      ctx.fillStyle = r.guru_names.length > 0 || r.hanya_sas ? '#475569' : '#b45309';
      ctx.font = `500 12px ${fontSans}`;
      ctx.fillText(fitText(ctx, guruLabel, 225), colGuru, textY);

      ctx.textAlign = 'center';
      ctx.font = `600 12px ${fontMono}`;
      ctx.fillStyle = r.hanya_sas
        ? '#94a3b8'
        : r.rt_rph_terisi === r.total_siswa && r.total_siswa > 0
          ? '#047857'
          : '#b45309';
      ctx.fillText(
        r.hanya_sas ? '—' : `${r.rt_rph_terisi}/${r.total_siswa}`,
        colRt + 25,
        textY
      );

      ctx.fillStyle =
        r.sas_terisi === r.total_siswa && r.total_siswa > 0 ? '#047857' : '#475569';
      ctx.fillText(`${r.sas_terisi}/${r.total_siswa}`, colSas + 20, textY);

      if (includeCapaian) {
        const capCount = r.capaian_terisi ?? 0;
        ctx.fillStyle = r.hanya_sas
          ? '#94a3b8'
          : capCount === r.total_siswa && r.total_siswa > 0
            ? '#047857'
            : '#b45309';
        ctx.fillText(r.hanya_sas ? '—' : `${capCount}/${r.total_siswa}`, colCap + 24, textY);
      }

      // Status badge
      const isLengkap = r.lengkap;
      const badgeText = isLengkap ? 'Lengkap' : `Kurang ${r.belum}`;
      const badgeW = 94;
      const badgeH = 24;
      const badgeX = colStatus - badgeW;
      const badgeY = ry + (rowH - badgeH) / 2;

      ctx.fillStyle = isLengkap ? '#ecfdf5' : '#fffbeb';
      drawRoundRect(ctx, badgeX, badgeY, badgeW, badgeH, 6);
      ctx.fill();
      ctx.strokeStyle = isLengkap ? '#a7f3d0' : '#fde68a';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = isLengkap ? '#047857' : '#b45309';
      ctx.font = `700 11px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText(badgeText, badgeX + badgeW / 2, ry + 25);
      ctx.textAlign = 'left';
    });
  }

  // Footer
  const footerY = tableY + tableTotalH + 28;
  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${fontSans}`;
  ctx.fillText(
    `${pengaturan.nama_app || 'Nilai Sumatif'} · ${pengaturan.nama_sekolah}`,
    padX,
    footerY
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    'Laporan otomatis progres nilai kelas (tanpa nilai individual siswa)',
    logicalWidth - padX,
    footerY
  );
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}

export interface RemidiImageInput {
  kelas: string;
  pengaturan: PengaturanData;
  remidiItems: RemidiItem[];
  waliNama?: string;
}

const MAX_REMIDI_IMAGE_ROWS = 36;

export function generateRemidiRekapPng({
  kelas,
  pengaturan,
  remidiItems,
  waliNama,
}: RemidiImageInput): string {
  const logicalWidth = 920;
  const padX = 32;
  const headerH = 128;
  const summaryH = 62;
  const tableHeaderH = 40;
  const rowH = 40;
  const visibleRows = remidiItems.slice(0, MAX_REMIDI_IMAGE_ROWS);
  const hasOverflow = remidiItems.length > MAX_REMIDI_IMAGE_ROWS;
  const overflowH = hasOverflow ? 38 : 0;
  const footerH = 48;

  const totalHeight =
    headerH +
    20 +
    summaryH +
    18 +
    tableHeaderH +
    Math.max(visibleRows.length, 1) * rowH +
    overflowH +
    footerH +
    20;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = logicalWidth * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.scale(scale, scale);

  const fontSans = '"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif';
  const fontMono = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
  const examCode = getExamShortCode(pengaturan.judul_sumatif);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, logicalWidth, totalHeight);

  // Header
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, logicalWidth, headerH);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, headerH - 6, logicalWidth, 6);

  ctx.fillStyle = '#fde68a';
  ctx.font = `600 13px ${fontSans}`;
  ctx.fillText(
    fitText(ctx, (pengaturan.nama_sekolah || 'Sekolah').toUpperCase(), 620),
    padX,
    34
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 25px ${fontSans}`;
  ctx.fillText(`DAFTAR REMIDI SISWA — KELAS ${kelas}`, padX, 68);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `500 13px ${fontSans}`;
  ctx.fillText(
    fitText(
      ctx,
      `${pengaturan.judul_sumatif} · Nilai Akhir di bawah KKM`,
      600
    ),
    padX,
    96
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#fde68a';
  ctx.font = `600 12px ${fontSans}`;
  if (waliNama) {
    ctx.fillText(fitText(ctx, `Wali Kelas: ${waliNama}`, 250), logicalWidth - padX, 36);
  }
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `500 12px ${fontMono}`;
  ctx.fillText(formatNowWib(), logicalWidth - padX, 96);
  ctx.textAlign = 'left';

  // Summary strip
  const uniqueStudents = new Set(remidiItems.map((i) => i.siswa_id)).size;
  const uniqueMapels = new Set(remidiItems.map((i) => i.mapel_id)).size;
  const sumY = headerH + 20;
  const sumW = logicalWidth - padX * 2;

  ctx.fillStyle = '#ffffff';
  drawRoundRect(ctx, padX, sumY, sumW, summaryH, 12);
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = `600 13px ${fontSans}`;
  ctx.fillText('Total Remidi:', padX + 20, sumY + 36);
  ctx.fillStyle = remidiItems.length > 0 ? '#b91c1c' : '#047857';
  ctx.font = `700 18px ${fontMono}`;
  ctx.fillText(`${remidiItems.length} item`, padX + 115, sumY + 37);

  ctx.fillStyle = '#64748b';
  ctx.font = `500 13px ${fontSans}`;
  ctx.fillText(`·   ${uniqueStudents} siswa   ·   ${uniqueMapels} mata pelajaran`, padX + 225, sumY + 36);

  // Table
  const tableY = sumY + summaryH + 18;
  const tableBodyH = Math.max(visibleRows.length, 1) * rowH + overflowH;
  const tableTotalH = tableHeaderH + tableBodyH;

  ctx.fillStyle = '#ffffff';
  drawRoundRect(ctx, padX, tableY, sumW, tableTotalH, 12);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  drawRoundRect(ctx, padX, tableY, sumW, tableHeaderH, 12);
  ctx.clip();
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(padX, tableY, sumW, tableHeaderH);
  ctx.restore();

  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(padX, tableY + tableHeaderH);
  ctx.lineTo(padX + sumW, tableY + tableHeaderH);
  ctx.stroke();

  const colNo = padX + 16;
  const colNama = padX + 52;
  const colMapel = padX + 335;
  const colRincian = padX + 545;
  const colKkm = padX + 755;
  const colNilai = padX + sumW - 22;

  ctx.fillStyle = '#475569';
  ctx.font = `700 12px ${fontSans}`;
  const thBaseY = tableY + 25;
  ctx.fillText('No', colNo, thBaseY);
  ctx.fillText('Nama Siswa', colNama, thBaseY);
  ctx.fillText('Mata Pelajaran', colMapel, thBaseY);
  ctx.fillText('Komponen Nilai', colRincian, thBaseY);
  ctx.textAlign = 'center';
  ctx.fillText('KKM', colKkm, thBaseY);
  ctx.textAlign = 'right';
  ctx.fillText('Nilai Akhir', colNilai, thBaseY);
  ctx.textAlign = 'left';

  if (visibleRows.length === 0) {
    ctx.fillStyle = '#047857';
    ctx.font = `600 14px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      `Alhamdulillah, belum ada siswa Kelas ${kelas} yang masuk daftar remidi.`,
      padX + sumW / 2,
      tableY + tableHeaderH + 25
    );
    ctx.textAlign = 'left';
  } else {
    visibleRows.forEach((item, idx) => {
      const ry = tableY + tableHeaderH + idx * rowH;
      if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(padX + 1, ry, sumW - 2, rowH);
      }
      if (idx > 0) {
        ctx.strokeStyle = '#f1f5f9';
        ctx.beginPath();
        ctx.moveTo(padX, ry);
        ctx.lineTo(padX + sumW, ry);
        ctx.stroke();
      }

      const textY = ry + 25;
      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 12px ${fontMono}`;
      ctx.fillText(String(idx + 1), colNo, textY);

      ctx.fillStyle = '#0f172a';
      ctx.font = `600 13px ${fontSans}`;
      ctx.fillText(fitText(ctx, item.siswa_nama, 270), colNama, textY);

      ctx.fillStyle = '#334155';
      ctx.font = `600 12px ${fontSans}`;
      ctx.fillText(fitText(ctx, item.mapel_nama, 195), colMapel, textY);

      ctx.fillStyle = '#64748b';
      ctx.font = `500 11px ${fontMono}`;
      const rincian = item.hanya_sas
        ? `${examCode} ${item.sas ?? '—'}`
        : `${examCode} ${item.sas ?? '—'} · RT ${item.rt ?? '—'} · RPH ${item.rph ?? '—'}`;
      ctx.fillText(fitText(ctx, rincian, 180), colRincian, textY);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748b';
      ctx.font = `600 12px ${fontMono}`;
      ctx.fillText(String(item.kkm), colKkm, textY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#b91c1c';
      ctx.font = `700 14px ${fontMono}`;
      ctx.fillText(String(item.nilai_akhir), colNilai, textY);
      ctx.textAlign = 'left';
    });

    if (hasOverflow) {
      const ovY = tableY + tableHeaderH + visibleRows.length * rowH;
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(padX + 1, ovY, sumW - 2, overflowH - 2);
      ctx.fillStyle = '#92400e';
      ctx.font = `600 12px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `+ ${remidiItems.length - MAX_REMIDI_IMAGE_ROWS} daftar remidi lainnya — lihat rincian lengkap di menu Leger & Remidi`,
        padX + sumW / 2,
        ovY + 23
      );
      ctx.textAlign = 'left';
    }
  }

  const footerY = tableY + tableTotalH + 28;
  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${fontSans}`;
  ctx.fillText(
    `${pengaturan.nama_app || 'Nilai Sumatif'} · ${pengaturan.nama_sekolah}`,
    padX,
    footerY
  );
  ctx.textAlign = 'right';
  ctx.fillText('Rekap Daftar Remidi Kelas', logicalWidth - padX, footerY);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}
