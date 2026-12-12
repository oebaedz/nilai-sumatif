import type {
  AccessGroupKey,
  AccountPermissionOverride,
  PengaturanData,
  PermissionKey,
  RoleAccessMatrix,
  SessionUser,
  UserRole,
} from '../types.js';

export const PERMISSION_KEYS: PermissionKey[] = [
  'nilai.edit_own',
  'nilai.edit_asas',
  'nilai.edit_wali_all',
  'nilai.bypass_deadline',
  'wa.reminder_kelas',
  'wa.share_rekap_image',
  'wa.admin_broadcast',
  'rapor.isi_non_mapel',
  'rapor.cetak',
  'rapor.edit_identitas',
  'monitoring.kelengkapan_all',
  'admin.kelola_deadline',
];

export const ACCESS_GROUPS: Array<{
  key: AccessGroupKey;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    key: 'guru',
    label: 'Guru Mapel',
    shortLabel: 'Guru',
    description: 'Guru mata pelajaran tanpa tugas tambahan sebagai Wali Kelas.',
  },
  {
    key: 'wali_kelas',
    label: 'Wali Kelas',
    shortLabel: 'Wali Kelas',
    description: 'Guru yang ditetapkan sebagai Wali Kelas pada salah satu rombel.',
  },
  {
    key: 'panitia',
    label: 'Panitia ASAS',
    shortLabel: 'Panitia',
    description: 'Tim panitia ujian/evaluasi (bawaan fokus pemantauan & cetak).',
  },
];

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
}

export interface PermissionGroupDefinition {
  id: string;
  title: string;
  items: PermissionDefinition[];
}

export const PERMISSION_GROUPS: PermissionGroupDefinition[] = [
  {
    id: 'nilai',
    title: 'Input Nilai & Tenggat Mapel',
    items: [
      {
        key: 'nilai.edit_own',
        label: 'Edit Nilai RT & RPH Mapel Diampu',
        description: 'Mengisi dan mengubah nilai RT dan RPH pada kelas & mapel yang diampu.',
      },
      {
        key: 'nilai.edit_asas',
        label: 'Edit Nilai ASAS (SAS)',
        description: 'Mengisi atau memperbarui kolom nilai ASAS pada sheet Input Nilai & Leger.',
      },
      {
        key: 'nilai.edit_wali_all',
        label: 'Edit Semua Mapel Kelas Wali',
        description: 'Mengubah nilai RT & RPH semua mapel di kelas perwalian (termasuk saat input ditutup).',
      },
      {
        key: 'nilai.bypass_deadline',
        label: 'Abaikan Kunci & Deadline Mapel',
        description: 'Tetap dapat mengisi nilai RT/RPH meski input global ditutup atau melewati tenggat mapel.',
      },
    ],
  },
  {
    id: 'wa',
    title: 'WhatsApp & Notifikasi (WAHA)',
    items: [
      {
        key: 'wa.reminder_kelas',
        label: 'Kirim Pengingat WA Kelas',
        description: 'Mengirim pengingat WA ke guru pengampu yang nilainya belum lengkap di kelas.',
      },
      {
        key: 'wa.share_rekap_image',
        label: 'Share Gambar Rekap Leger WA',
        description: 'Mengirim gambar tabel rekap/peringkat kelas ke grup atau nomor WhatsApp.',
      },
      {
        key: 'wa.admin_broadcast',
        label: 'Kirim WA Massal (Tab Kirim WA)',
        description: 'Mengakses pratinjau dan pengiriman WA massal/broadcast dari panel Admin.',
      },
    ],
  },
  {
    id: 'rapor',
    title: 'Rapor & Identitas Siswa',
    items: [
      {
        key: 'rapor.isi_non_mapel',
        label: 'Isi Data Rapor Wali Kelas',
        description: 'Mengisi 8 Dimensi Profil, Program Unggulan, Ekskul, Absensi & Catatan Wali.',
      },
      {
        key: 'rapor.cetak',
        label: 'Pratinjau & Cetak Rapor A4',
        description: 'Membuka halaman pratinjau cetak A4 dan mencetak rapor siswa.',
      },
      {
        key: 'rapor.edit_identitas',
        label: 'Edit Identitas Siswa (Hal. 1)',
        description: 'Mengubah NIS, NISN, alamat, dan data orang tua siswa untuk halaman 1 rapor.',
      },
    ],
  },
  {
    id: 'monitoring',
    title: 'Monitoring & Jadwal Mapel',
    items: [
      {
        key: 'monitoring.kelengkapan_all',
        label: 'Monitoring Kelengkapan Semua Kelas',
        description: 'Melihat progres kelengkapan nilai seluruh kelas & mapel (lintas kelas).',
      },
      {
        key: 'admin.kelola_deadline',
        label: 'Atur Jadwal Ujian & Deadline Mapel',
        description: 'Mengatur tanggal ujian dan tenggat pengisian RT/RPH tiap mata pelajaran.',
      },
    ],
  },
];

export const DEFAULT_ROLE_ACCESS: RoleAccessMatrix = {
  guru: {
    'nilai.edit_own': true,
    'nilai.edit_asas': false,
    'nilai.edit_wali_all': false,
    'nilai.bypass_deadline': false,
    'wa.reminder_kelas': false,
    'wa.share_rekap_image': false,
    'wa.admin_broadcast': false,
    'rapor.isi_non_mapel': false,
    'rapor.cetak': false,
    'rapor.edit_identitas': false,
    'monitoring.kelengkapan_all': false,
    'admin.kelola_deadline': false,
  },
  wali_kelas: {
    'nilai.edit_own': true,
    'nilai.edit_asas': false,
    'nilai.edit_wali_all': true,
    'nilai.bypass_deadline': false,
    'wa.reminder_kelas': true,
    'wa.share_rekap_image': true,
    'wa.admin_broadcast': false,
    'rapor.isi_non_mapel': true,
    'rapor.cetak': true,
    'rapor.edit_identitas': true,
    'monitoring.kelengkapan_all': false,
    'admin.kelola_deadline': false,
  },
  panitia: {
    'nilai.edit_own': true,
    'nilai.edit_asas': false,
    'nilai.edit_wali_all': false,
    'nilai.bypass_deadline': false,
    'wa.reminder_kelas': false,
    'wa.share_rekap_image': false,
    'wa.admin_broadcast': false,
    'rapor.isi_non_mapel': false,
    'rapor.cetak': true,
    'rapor.edit_identitas': false,
    'monitoring.kelengkapan_all': true,
    'admin.kelola_deadline': false,
  },
};

export function normalizeRoleAccessMatrix(raw: unknown): RoleAccessMatrix {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result: RoleAccessMatrix = {
    guru: {...DEFAULT_ROLE_ACCESS.guru},
    wali_kelas: {...DEFAULT_ROLE_ACCESS.wali_kelas},
    panitia: {...DEFAULT_ROLE_ACCESS.panitia},
  };

  for (const group of ACCESS_GROUPS) {
    const rawGroup = rec[group.key];
    if (!rawGroup || typeof rawGroup !== 'object') continue;
    const gRec = rawGroup as Record<string, unknown>;
    for (const key of PERMISSION_KEYS) {
      if (typeof gRec[key] === 'boolean') {
        result[group.key][key] = gRec[key] as boolean;
      }
    }
  }
  return result;
}

export function normalizeAccountOverride(raw: unknown): AccountPermissionOverride {
  if (!raw || typeof raw !== 'object') return {};
  const rec = raw as Record<string, unknown>;
  const out: AccountPermissionOverride = {};
  for (const key of PERMISSION_KEYS) {
    if (typeof rec[key] === 'boolean') {
      out[key] = rec[key] as boolean;
    }
  }
  return out;
}

export function resolveAccessGroup(user: {
  role: UserRole;
  kelas_wali?: string | null;
}): AccessGroupKey | 'admin' {
  if (user.role === 'admin') return 'admin';
  if (user.role === 'panitia') return 'panitia';
  return user.kelas_wali ? 'wali_kelas' : 'guru';
}

export function hasPermission(
  user: Pick<SessionUser, 'role' | 'kelas_wali' | 'akses_override'> | null | undefined,
  pengaturan: Pick<PengaturanData, 'akses_peran'> | null | undefined,
  key: PermissionKey
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.akses_override && typeof user.akses_override[key] === 'boolean') {
    return user.akses_override[key] as boolean;
  }
  const matrix = normalizeRoleAccessMatrix(pengaturan?.akses_peran);
  const group = resolveAccessGroup(user);
  if (group === 'admin') return true;
  return Boolean(matrix[group]?.[key]);
}

export function getEffectivePermissions(
  user: Pick<SessionUser, 'role' | 'kelas_wali' | 'akses_override'> | null | undefined,
  pengaturan: Pick<PengaturanData, 'akses_peran'> | null | undefined
): Record<PermissionKey, boolean> {
  const map = {} as Record<PermissionKey, boolean>;
  for (const key of PERMISSION_KEYS) {
    map[key] = hasPermission(user, pengaturan, key);
  }
  return map;
}

export function countActiveOverrides(override?: AccountPermissionOverride | null): number {
  if (!override) return 0;
  let count = 0;
  for (const key of PERMISSION_KEYS) {
    if (typeof override[key] === 'boolean') count++;
  }
  return count;
}

export function getPermissionLabel(key: PermissionKey): string {
  for (const group of PERMISSION_GROUPS) {
    const found = group.items.find((item) => item.key === key);
    if (found) return found.label;
  }
  return key;
}
