import crypto from 'node:crypto';
import type {
  GuruMapelMapping,
  KelasItem,
  MapelItem,
  PengaturanData,
  ProfilePublic,
  WahaLogItem,
} from '../src/types.ts';
import {hashPin} from './crypto.ts';

export interface LocalProfile extends ProfilePublic {
  pin_hash: string;
}

export interface LocalSiswa {
  id: string;
  nama: string;
  kelas: string;
  aktif: boolean;
}

export interface LocalGuruMapel {
  id: string;
  guru_id: string;
  kelas: string;
  mapel_id: string;
}

export interface LocalNilai {
  id: string;
  siswa_id: string;
  mapel_id: string;
  sas: number | null;
  rt: number | null;
  rph: number | null;
  diubah_pada: string;
  diubah_oleh: string | null;
}

export interface LocalDatabase {
  pengaturan: PengaturanData;
  kelas: KelasItem[];
  mapel: MapelItem[];
  profiles: LocalProfile[];
  siswa: LocalSiswa[];
  guru_mapel: LocalGuruMapel[];
  nilai: LocalNilai[];
  wa_logs: WahaLogItem[];
}

function uid(): string {
  return crypto.randomUUID();
}

function createSeedDatabase(): LocalDatabase {
  const defaultPinHash = hashPin('1234');

  const kelasNames = ['7A', '7B', '8A', '8B', '9A', '9B'];
  const kelas: KelasItem[] = kelasNames.map((nama, idx) => ({
    id: `k-${nama.toLowerCase()}`,
    nama,
    urutan: idx + 1,
    aktif: true,
  }));

  const rawMapels: Array<{nama: string; kkm: number; hanya_sas: boolean}> = [
    {nama: 'PAI', kkm: 75, hanya_sas: false},
    {nama: 'Aswaja', kkm: 75, hanya_sas: false},
    {nama: 'B. Arab', kkm: 75, hanya_sas: false},
    {nama: 'PKn', kkm: 75, hanya_sas: false},
    {nama: 'PJOK', kkm: 75, hanya_sas: false},
    {nama: 'B. Inggris', kkm: 75, hanya_sas: false},
    {nama: 'B. Indonesia', kkm: 75, hanya_sas: false},
    {nama: 'IPS', kkm: 75, hanya_sas: false},
    {nama: 'Matematika', kkm: 72, hanya_sas: false},
    {nama: 'IPA', kkm: 75, hanya_sas: false},
    {nama: 'Bahasa Daerah', kkm: 75, hanya_sas: false},
    {nama: 'P2AT', kkm: 75, hanya_sas: true},
  ];

  const mapel: MapelItem[] = rawMapels.map((m, idx) => ({
    id: `m-${idx + 1}`,
    nama: m.nama,
    urutan: idx + 1,
    kkm: m.kkm,
    hanya_sas: m.hanya_sas,
    aktif: true,
  }));

  const profiles: LocalProfile[] = [
    {
      id: 'p-admin',
      nama: 'Ust. Abdullah (Admin Kurikulum)',
      role: 'admin',
      kelas_wali: null,
      nomor_wa: '6281230001001',
      pin_hash: defaultPinHash,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    },
    {
      id: 'p-guru-1',
      nama: 'Ust. Ahmad Fauzi, S.Pd',
      role: 'guru',
      kelas_wali: '7A',
      nomor_wa: '6281230001002',
      pin_hash: defaultPinHash,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    },
    {
      id: 'p-guru-2',
      nama: 'Ustd. Siti Rahma, S.Pd',
      role: 'guru',
      kelas_wali: '7B',
      nomor_wa: '6281230001003',
      pin_hash: defaultPinHash,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    },
    {
      id: 'p-guru-3',
      nama: 'Ust. Hasan Basri, M.Pd',
      role: 'guru',
      kelas_wali: '8A',
      nomor_wa: '6281230001004',
      pin_hash: defaultPinHash,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    },
    {
      id: 'p-guru-4',
      nama: 'Ustd. Nurul Hidayah, S.Si',
      role: 'guru',
      kelas_wali: '9B',
      nomor_wa: '6281230001005',
      pin_hash: defaultPinHash,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    },
    {
      id: 'p-guru-5',
      nama: 'Ust. Ridwan, S.PdI',
      role: 'guru',
      kelas_wali: null,
      nomor_wa: '6281230001006',
      pin_hash: defaultPinHash,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    },
    {
      id: 'p-panitia',
      nama: 'Ust. Fathurrahman (Panitia Ujian)',
      role: 'panitia',
      kelas_wali: null,
      nomor_wa: '6281230001007',
      pin_hash: defaultPinHash,
      gagal_login: 0,
      terkunci: false,
      aktif: true,
    },
  ];

  const studentsByClass: Record<string, string[]> = {
    '7A': [
      'Ahmad Zaki Mubarak',
      'Aisyah Putri Ramadhani',
      'Fajar Maulana',
      'Hafizah Azzahra',
      'Muhammad Iqbal Pratama',
      'Naila Khoirunnisa',
      'Rafi Al-Ghifari',
      'Zahra Salsabila',
    ],
    '7B': [
      'Bagas Dwi Putra',
      'Citra Lestari',
      'Dimas Kurniawan',
      'Fatimah Az-Zahra',
      'Ilham Akbar',
      'Salma Nur Azizah',
    ],
    '8A': [
      'Alif Rizky Ramadhan',
      'Dewi Kartika Sari',
      'Farhan Maulana',
      'Khansa Nabila',
      'Naufal Hakim',
    ],
    '8B': [
      'Aditya Pratama',
      'Balqis Humaira',
      'Fikri Hidayat',
      'Mutiara Syifa',
      'Reza Pahlevi',
    ],
    '9A': [
      'Arif Rahman Hakim',
      'Dina Maulida',
      'Galih Saputra',
      'Indah Permata',
      'Yusuf Mansur',
    ],
    '9B': [
      'Akmal Firdaus',
      'Hannah Safitri',
      'Luthfi Alamsyah',
      'Qonita Rahmawati',
      'Zaidan Al-Farisi',
    ],
  };

  const siswa: LocalSiswa[] = [];
  for (const [kelasName, names] of Object.entries(studentsByClass)) {
    names.forEach((nama, idx) => {
      siswa.push({
        id: `s-${kelasName.toLowerCase()}-${idx + 1}`,
        nama,
        kelas: kelasName,
        aktif: true,
      });
    });
  }

  const guru_mapel: LocalGuruMapel[] = [
    // Ust. Ahmad Fauzi (Wali 7A): PAI & Aswaja di 7A, 7B
    {id: uid(), guru_id: 'p-guru-1', kelas: '7A', mapel_id: 'm-1'},
    {id: uid(), guru_id: 'p-guru-1', kelas: '7B', mapel_id: 'm-1'},
    {id: uid(), guru_id: 'p-guru-1', kelas: '7A', mapel_id: 'm-2'},
    {id: uid(), guru_id: 'p-guru-1', kelas: '7B', mapel_id: 'm-2'},
    // Ustd. Siti Rahma (Wali 7B): Matematika & B. Indonesia di 7A, 7B, 8A
    {id: uid(), guru_id: 'p-guru-2', kelas: '7A', mapel_id: 'm-9'},
    {id: uid(), guru_id: 'p-guru-2', kelas: '7B', mapel_id: 'm-9'},
    {id: uid(), guru_id: 'p-guru-2', kelas: '8A', mapel_id: 'm-9'},
    {id: uid(), guru_id: 'p-guru-2', kelas: '7A', mapel_id: 'm-7'},
    // Ust. Hasan Basri (Wali 8A): IPA & IPS
    {id: uid(), guru_id: 'p-guru-3', kelas: '7A', mapel_id: 'm-10'},
    {id: uid(), guru_id: 'p-guru-3', kelas: '8A', mapel_id: 'm-10'},
    {id: uid(), guru_id: 'p-guru-3', kelas: '8A', mapel_id: 'm-8'},
    // Ustd. Nurul Hidayah (Wali 9B): B. Inggris & IPA 9B
    {id: uid(), guru_id: 'p-guru-4', kelas: '9B', mapel_id: 'm-6'},
    {id: uid(), guru_id: 'p-guru-4', kelas: '9B', mapel_id: 'm-10'},
    // Ust. Ridwan (Guru Biasa): B. Arab 7A, 7B
    {id: uid(), guru_id: 'p-guru-5', kelas: '7A', mapel_id: 'm-3'},
    {id: uid(), guru_id: 'p-guru-5', kelas: '7B', mapel_id: 'm-3'},
  ];

  // Populate realistic pre-SAS & mid-SAS workflow:
  // - Teachers have filled RT & RPH for most subjects even when SAS isn't entered yet
  // - Admin has entered SAS for Day 1-2 subjects (PAI, Aswaja, B. Indonesia, P2AT) + all of 9B
  const nilai: LocalNilai[] = [];
  const nowIso = new Date().toISOString();
  const sasEnteredMapelIds = new Set(['m-1', 'm-2', 'm-7', 'm-12']);

  siswa.forEach((s, sIdx) => {
    mapel.forEach((m, mIdx) => {
      const baseScore = 72 + ((sIdx * 7 + mIdx * 5) % 23);
      const lowScore = sIdx % 4 === 2 && mIdx % 3 === 0 ? 64 : baseScore;
      const hasSas = s.kelas === '9B' || sasEnteredMapelIds.has(m.id);

      if (m.hanya_sas) {
        nilai.push({
          id: uid(),
          siswa_id: s.id,
          mapel_id: m.id,
          sas: hasSas ? lowScore : null,
          rt: null,
          rph: null,
          diubah_pada: nowIso,
          diubah_oleh: hasSas ? 'p-admin' : null,
        });
        return;
      }

      // Class 9B is 100% complete (RT, RPH, SAS all filled)
      if (s.kelas === '9B') {
        nilai.push({
          id: uid(),
          siswa_id: s.id,
          mapel_id: m.id,
          sas: lowScore,
          rt: Math.min(98, lowScore + 4),
          rph: Math.min(97, lowScore + 2),
          diubah_pada: nowIso,
          diubah_oleh: 'p-guru-4',
        });
        return;
      }

      // 7A PAI (m-1): SAS + RT + RPH complete
      if (s.kelas === '7A' && m.id === 'm-1') {
        nilai.push({
          id: uid(),
          siswa_id: s.id,
          mapel_id: m.id,
          sas: lowScore,
          rt: lowScore === 64 ? 66 : Math.min(96, lowScore + 3),
          rph: lowScore === 64 ? 68 : Math.min(95, lowScore + 2),
          diubah_pada: nowIso,
          diubah_oleh: 'p-guru-1',
        });
        return;
      }

      // 7A Matematika (m-9): SAS NOT started yet, teacher filled RT & RPH for 6 of 8 students!
      if (s.kelas === '7A' && m.id === 'm-9') {
        const rtRphFilled = sIdx < 6;
        nilai.push({
          id: uid(),
          siswa_id: s.id,
          mapel_id: m.id,
          sas: null,
          rt: rtRphFilled ? Math.min(95, lowScore + 2) : null,
          rph: rtRphFilled ? Math.min(94, lowScore + 4) : null,
          diubah_pada: nowIso,
          diubah_oleh: rtRphFilled ? 'p-guru-2' : null,
        });
        return;
      }

      // Other cells: mixed RT/RPH readiness before SAS arrives
      const rtRphReady = sIdx % 2 === 0 || mIdx < 5;
      nilai.push({
        id: uid(),
        siswa_id: s.id,
        mapel_id: m.id,
        sas: hasSas ? lowScore : null,
        rt: rtRphReady ? Math.min(94, lowScore + 3) : null,
        rph: rtRphReady ? Math.min(93, lowScore + 1) : null,
        diubah_pada: nowIso,
        diubah_oleh: null,
      });
    });
  });

  return {
    pengaturan: {
      id: 1,
      input_dibuka: true,
      nama_sekolah: 'SMP Darul Lughah Wal Karomah',
      judul_sumatif: 'Sumatif Akhir Tahun',
      nama_app: 'Nilai Sumatif',
      logo_url: '',
      waha_function_name: 'waha',
      updated_at: nowIso,
    },
    kelas,
    mapel,
    profiles,
    siswa,
    guru_mapel,
    nilai,
    wa_logs: [],
  };
}

export const localDb: LocalDatabase = createSeedDatabase();

export function getLocalMappingsWithNames(): GuruMapelMapping[] {
  const pMap = new Map(localDb.profiles.map((p) => [p.id, p.nama]));
  const mMap = new Map(localDb.mapel.map((m) => [m.id, m.nama]));
  return localDb.guru_mapel.map((gm) => ({
    id: gm.id,
    guru_id: gm.guru_id,
    guru_nama: pMap.get(gm.guru_id) || 'Guru',
    kelas: gm.kelas,
    mapel_id: gm.mapel_id,
    mapel_nama: mMap.get(gm.mapel_id) || 'Mapel',
  }));
}
