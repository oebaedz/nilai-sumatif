import {AlertTriangle, CheckCircle2, FileSpreadsheet, Upload} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {apiFetch} from '../lib/api';
import {getExamShortCode} from '../lib/examLabel';
import type {PengaturanData, SiswaIdentitas} from '../types';
import {useToast} from './ToastProvider';

export type ImportKind =
  | 'siswa_sas'
  | 'guru'
  | 'pemetaan'
  | 'mapel'
  | 'identitas_siswa'
  | 'program_kelas'
  | 'program_siswa';

interface Props {
  pengaturan?: PengaturanData;
  readOnly?: boolean;
  fixedKind?: ImportKind;
  existingSiswa?: SiswaIdentitas[];
  onImported: () => void;
}

type MatchStatus = 'nisn' | 'nama' | 'baru' | 'tidak_ditemukan';

function parseTsvLines(raw: string): string[][] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.trim().length > 0)
    .map((line) => line.split('\t').map((cell) => cell.trim()));
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeNameClient(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizeNisnClient(raw?: string): string {
  return String(raw ?? '')
    .replace(/\s+/g, '')
    .trim();
}

export function AdminImportPanel({
  pengaturan,
  readOnly,
  fixedKind,
  existingSiswa = [],
  onImported,
}: Props) {
  const toast = useToast();
  const examCode = getExamShortCode(pengaturan?.judul_sumatif);
  const [kindState, setKindState] = useState<ImportKind>(fixedKind || 'siswa_sas');
  const kind = fixedKind ?? kindState;

  const [rawText, setRawText] = useState('');
  const [autoCreateKelas, setAutoCreateKelas] = useState(true);
  const [autoCreateKelasProgram, setAutoCreateKelasProgram] = useState(true);
  const [overwritePin, setOverwritePin] = useState(false);
  const [replaceMappings, setReplaceMappings] = useState(false);
  const [updateExistingMapel, setUpdateExistingMapel] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errorList, setErrorList] = useState<string[]>([]);

  useEffect(() => {
    setRawText('');
    setResultMsg('');
    setErrorList([]);
  }, [fixedKind]);

  const parsed = useMemo(() => {
    const grid = parseTsvLines(rawText);
    if (grid.length < 2) {
      return {headers: [] as string[], rows: [] as string[][]};
    }
    return {
      headers: grid[0],
      rows: grid.slice(1),
    };
  }, [rawText]);

  const studentLookup = useMemo(() => {
    const byNisn = new Map<string, SiswaIdentitas>();
    const byKelasNama = new Map<string, SiswaIdentitas>();
    for (const s of existingSiswa) {
      const nisn = normalizeNisnClient(s.nisn);
      if (nisn && !byNisn.has(nisn)) {
        byNisn.set(nisn, s);
      }
      byKelasNama.set(`${s.kelas}|${normalizeNameClient(s.nama)}`, s);
    }
    return {byNisn, byKelasNama};
  }, [existingSiswa]);

  const siswaSasColumnLayout = useMemo(() => {
    if (parsed.headers.length === 0) {
      return {nisnIdx: -1, kelasIdx: 0, namaIdx: 1, mapelIndices: [] as number[]};
    }
    const normHeaders = parsed.headers.map(normalizeHeader);
    let nisnIdx = normHeaders.findIndex((h) => h === 'nisn');
    let kelasIdx = normHeaders.findIndex((h) => h === 'kelas' || h === 'rombel');
    let namaIdx = normHeaders.findIndex(
      (h) => h === 'nama' || h === 'nama siswa' || h === 'nama peserta didik'
    );

    if (kelasIdx === -1 && namaIdx === -1) {
      if (nisnIdx === 0) {
        kelasIdx = 1;
        namaIdx = 2;
      } else {
        kelasIdx = 0;
        namaIdx = 1;
      }
    } else {
      if (kelasIdx === -1) kelasIdx = nisnIdx === 0 ? 1 : 0;
      if (namaIdx === -1) namaIdx = kelasIdx === 0 ? 1 : 2;
    }

    const reserved = new Set([nisnIdx, kelasIdx, namaIdx].filter((i) => i >= 0));
    const mapelIndices = parsed.headers.map((_, idx) => idx).filter((idx) => !reserved.has(idx));
    return {nisnIdx, kelasIdx, namaIdx, mapelIndices};
  }, [parsed.headers]);

  const identitasColumnLayout = useMemo(() => {
    const normHeaders = parsed.headers.map(normalizeHeader);
    const find = (aliases: string[], fallback: number) => {
      if (normHeaders.length === 0) return fallback;
      const idx = normHeaders.findIndex((h) => aliases.includes(h));
      return idx >= 0 ? idx : fallback;
    };
    return {
      kelas: find(['kelas', 'rombel'], 0),
      nama: find(['nama siswa', 'nama', 'nama peserta didik'], 1),
      nis: find(['nis'], 2),
      nisn: find(['nisn'], 3),
      jenis_kelamin: find(['jenis kelamin', 'jk', 'kelamin'], 4),
      tempat_lahir: find(['tempat lahir', 'tmp lahir'], 5),
      tanggal_lahir: find(['tanggal lahir', 'tgl lahir'], 6),
      agama: find(['agama'], 7),
      status_keluarga: find(['status dalam keluarga', 'status keluarga'], 8),
      anak_ke: find(['anak ke'], 9),
      alamat: find(['alamat', 'alamat peserta didik'], 10),
      sekolah_asal: find(['sekolah asal', 'asal sekolah'], 11),
      diterima_kelas: find(['di kelas', 'diterima kelas', 'diterima di kelas'], 12),
      diterima_tanggal: find(['pada tanggal', 'tgl diterima', 'diterima pada tanggal'], 13),
      nama_ayah: find(['nama ayah', 'ayah'], 14),
      nama_ibu: find(['nama ibu', 'ibu'], 15),
      pekerjaan_ayah: find(['pekerjaan ayah'], 16),
      pekerjaan_ibu: find(['pekerjaan ibu'], 17),
    };
  }, [parsed.headers]);

  const programKelasColumnLayout = useMemo(() => {
    const normHeaders = parsed.headers.map(normalizeHeader);
    const find = (aliases: string[], fallback: number) => {
      if (normHeaders.length === 0) return fallback;
      const idx = normHeaders.findIndex((h) => aliases.includes(h));
      return idx >= 0 ? idx : fallback;
    };
    return {
      program: find(['program', 'program unggulan', 'jenis program'], 0),
      nama: find(['nama kelas program', 'kelas program', 'nama kelas', 'kelas', 'tingkatan'], 1),
      urutan: find(['urutan', 'urut', 'no'], 2),
    };
  }, [parsed.headers]);

  const programSiswaColumnLayout = useMemo(() => {
    const normHeaders = parsed.headers.map(normalizeHeader);
    const findOpt = (aliases: string[]) =>
      normHeaders.length === 0 ? -1 : normHeaders.findIndex((h) => aliases.includes(h));

    const nisnNamed = findOpt(['nisn']);
    const kelasNamed = findOpt(['kelas', 'kelas reguler', 'rombel']);
    const namaNamed = findOpt(['nama siswa', 'nama', 'nama peserta didik']);

    if (nisnNamed === -1 && kelasNamed === -1 && namaNamed === -1) {
      return {
        nisn: 0,
        kelas: 1,
        nama: 2,
        program_utama: 3,
        kelas_utama: 4,
        kelas_kanvas: 5,
        predikat_utama: 6,
        keterangan_utama: 7,
        predikat_kanvas: 8,
        keterangan_kanvas: 9,
      };
    }

    return {
      nisn: nisnNamed,
      kelas: kelasNamed,
      nama: namaNamed,
      program_utama: findOpt(['program utama', 'program 1', 'program', 'pilihan program']),
      kelas_utama: findOpt(['kelas program utama', 'kelas utama', 'kelas program 1', 'tingkatan utama']),
      kelas_kanvas: findOpt(['kelas kanvas', 'kelas program kanvas', 'kanvas', 'peminatan kanvas']),
      predikat_utama: findOpt(['predikat utama', 'predikat program utama']),
      keterangan_utama: findOpt(['keterangan utama', 'keterangan program utama']),
      predikat_kanvas: findOpt(['predikat kanvas', 'predikat program kanvas']),
      keterangan_kanvas: findOpt(['keterangan kanvas', 'keterangan program kanvas']),
    };
  }, [parsed.headers]);

  const mapelColumnLayout = useMemo(() => {
    const normHeaders = parsed.headers.map(normalizeHeader);
    const findOpt = (aliases: string[]) =>
      normHeaders.length === 0 ? -1 : normHeaders.findIndex((h) => aliases.includes(h));

    const namaNamed = findOpt(['nama mapel', 'nama', 'mapel', 'nama di aplikasi', 'nama app']);
    const namaRaporNamed = findOpt([
      'nama cetak rapor',
      'nama rapor',
      'nama resmi',
      'cetak rapor',
    ]);
    const kkmNamed = findOpt(['kkm']);
    const hanyaSasNamed = findOpt([
      'hanya asas',
      'hanya sas',
      'hanya sat',
      'hanya asts',
      'hanya asat',
      'hanya ujian',
    ]);
    const urutanNamed = findOpt(['urutan', 'urut', 'no']);

    if (namaRaporNamed >= 0) {
      return {
        nama: namaNamed >= 0 ? namaNamed : 0,
        nama_rapor: namaRaporNamed,
        kkm: kkmNamed >= 0 ? kkmNamed : namaRaporNamed === 1 ? 2 : 1,
        hanya_sas: hanyaSasNamed >= 0 ? hanyaSasNamed : namaRaporNamed === 1 ? 3 : 2,
        urutan: urutanNamed >= 0 ? urutanNamed : namaRaporNamed === 1 ? 4 : 3,
      };
    }

    return {
      nama: namaNamed >= 0 ? namaNamed : 0,
      nama_rapor: -1,
      kkm: kkmNamed >= 0 ? kkmNamed : 1,
      hanya_sas: hanyaSasNamed >= 0 ? hanyaSasNamed : 2,
      urutan: urutanNamed >= 0 ? urutanNamed : 3,
    };
  }, [parsed.headers]);

  const guruColumnLayout = useMemo(() => {
    const normHeaders = parsed.headers.map(normalizeHeader);
    const findOpt = (aliases: string[]) =>
      normHeaders.length === 0 ? -1 : normHeaders.findIndex((h) => aliases.includes(h));

    const namaNamed = findOpt(['nama', 'nama guru', 'nama lengkap']);
    const nipNamed = findOpt(['nip']);
    const waNamed = findOpt(['nomor wa', 'no wa', 'wa', 'hp', 'no hp']);
    const pinNamed = findOpt(['pin awal', 'pin']);
    const roleNamed = findOpt(['peran', 'role']);
    const waliNamed = findOpt(['kelas wali', 'wali kelas', 'wali']);

    if (nipNamed >= 0) {
      return {
        nama: namaNamed >= 0 ? namaNamed : 0,
        nip: nipNamed,
        nomor_wa: waNamed >= 0 ? waNamed : nipNamed === 1 ? 2 : 1,
        pin_awal: pinNamed >= 0 ? pinNamed : nipNamed === 1 ? 3 : 2,
        role: roleNamed >= 0 ? roleNamed : nipNamed === 1 ? 4 : 3,
        kelas_wali: waliNamed >= 0 ? waliNamed : nipNamed === 1 ? 5 : 4,
      };
    }

    return {
      nama: namaNamed >= 0 ? namaNamed : 0,
      nip: -1,
      nomor_wa: waNamed >= 0 ? waNamed : 1,
      pin_awal: pinNamed >= 0 ? pinNamed : 2,
      role: roleNamed >= 0 ? roleNamed : 3,
      kelas_wali: waliNamed >= 0 ? waliNamed : 4,
    };
  }, [parsed.headers]);

  const studentMatchPreview = useMemo(() => {
    if (kind !== 'siswa_sas' && kind !== 'identitas_siswa' && kind !== 'program_siswa') return null;
    if (parsed.rows.length === 0) return null;

    let countNisn = 0;
    let countNama = 0;
    let countBaru = 0;
    let countNotFound = 0;

    const rowStatuses: Array<{status: MatchStatus; matchedName?: string}> = parsed.rows.map(
      (cells) => {
        const nisnVal =
          kind === 'siswa_sas'
            ? siswaSasColumnLayout.nisnIdx >= 0
              ? normalizeNisnClient(cells[siswaSasColumnLayout.nisnIdx])
              : ''
            : kind === 'program_siswa'
              ? programSiswaColumnLayout.nisn >= 0
                ? normalizeNisnClient(cells[programSiswaColumnLayout.nisn])
                : ''
              : normalizeNisnClient(cells[identitasColumnLayout.nisn]);
        const kelasVal =
          kind === 'siswa_sas'
            ? (cells[siswaSasColumnLayout.kelasIdx] || '').trim()
            : kind === 'program_siswa'
              ? programSiswaColumnLayout.kelas >= 0
                ? (cells[programSiswaColumnLayout.kelas] || '').trim()
                : ''
              : (cells[identitasColumnLayout.kelas] || '').trim();
        const namaVal =
          kind === 'siswa_sas'
            ? (cells[siswaSasColumnLayout.namaIdx] || '').trim()
            : kind === 'program_siswa'
              ? programSiswaColumnLayout.nama >= 0
                ? (cells[programSiswaColumnLayout.nama] || '').trim()
                : ''
              : (cells[identitasColumnLayout.nama] || '').trim();

        const byNisn = nisnVal ? studentLookup.byNisn.get(nisnVal) : undefined;
        if (byNisn) {
          countNisn++;
          return {status: 'nisn', matchedName: `${byNisn.nama} (${byNisn.kelas})`};
        }
        const byNama =
          kelasVal && namaVal
            ? studentLookup.byKelasNama.get(`${kelasVal}|${normalizeNameClient(namaVal)}`)
            : undefined;
        if (byNama) {
          countNama++;
          return {status: 'nama', matchedName: `${byNama.nama} (${byNama.kelas})`};
        }
        if (kind === 'program_siswa') {
          countNotFound++;
          return {status: 'tidak_ditemukan'};
        }
        countBaru++;
        return {status: 'baru'};
      }
    );

    return {countNisn, countNama, countBaru, countNotFound, rowStatuses};
  }, [
    kind,
    parsed.rows,
    siswaSasColumnLayout,
    identitasColumnLayout,
    programSiswaColumnLayout,
    studentLookup,
  ]);

  const handleLoadSample = () => {
    setResultMsg('');
    setErrorList([]);
    if (kind === 'siswa_sas') {
      setRawText(
        [
          'NISN\tKelas\tNama Siswa\tPAI\tMatematika\tB. Indonesia\tP2AT',
          '0123456789\t7A\tAhmad Fauzi\t84\t78\t82\t88',
          '0123456790\t7A\tSiti Aminah\t90\t72\t85\t91',
          '0123456791\t7B\tMuhammad Rizky\t76\t80\t79\t84',
        ].join('\n')
      );
    } else if (kind === 'guru') {
      setRawText(
        [
          'Nama\tNomor WA\tPIN Awal\tPeran\tKelas Wali',
          'Ust. Budi Santoso\t081234567890\t1234\tguru\t7A',
          'Ustd. Siti Rahma\t081298765432\t4321\tguru\t7B',
        ].join('\n')
      );
    } else if (kind === 'pemetaan') {
      setRawText(
        [
          'Guru\tKelas\tMapel',
          'Ust. Budi Santoso\t7A\tMatematika',
          'Ust. Budi Santoso\t7B\tMatematika',
          'Ustd. Siti Rahma\t7A\tB. Indonesia',
        ].join('\n')
      );
    } else if (kind === 'mapel') {
      setRawText(
        [
          `Nama Mapel\tNama Cetak Rapor\tKKM\tHanya ${examCode}\tUrutan`,
          'PAI\tPendidikan Agama Islam dan Budi Pekerti\t75\tTidak\t1',
          'Matematika\tMatematika\t72\tTidak\t2',
          'B. Indonesia\tBahasa Indonesia\t75\tTidak\t3',
          'P2AT\tP2AT\t75\tYa\t4',
        ].join('\n')
      );
    } else if (kind === 'program_kelas') {
      setRawText(
        [
          'Program\tNama Kelas Program\tUrutan',
          'Kitab Kuning\tTahsin\t1',
          'Kitab Kuning\tTashil\t2',
          'Kitab Kuning\tNubdatul Bayan\t3',
          'Tahfizh\tJuz 30\t1',
          'Tahfizh\tJuz 29\t2',
          'KANVAS\tDasar\t1',
          'KANVAS\tLanjutan\t2',
        ].join('\n')
      );
    } else if (kind === 'program_siswa') {
      setRawText(
        [
          'NISN\tKelas\tNama Siswa\tProgram Utama\tKelas Program Utama\tKelas KANVAS',
          '0123456789\t7A\tAhmad Fauzi\tKitab Kuning\tTahsin\tDasar',
          '0123456790\t7A\tSiti Aminah\tTahfizh\tJuz 30\tLanjutan',
        ].join('\n')
      );
    } else {
      setRawText(
        [
          'Kelas\tNama Siswa\tNIS\tNISN\tJenis Kelamin\tTempat Lahir\tTanggal Lahir\tAgama\tStatus Dalam Keluarga\tAnak Ke\tAlamat\tSekolah Asal\tDi Kelas\tPada Tanggal\tNama Ayah\tNama Ibu\tPekerjaan Ayah\tPekerjaan Ibu',
          '7A\tAhmad Fauzi\t26001\t0123456789\tLaki-laki\tProbolinggo\t2013-05-14\tIslam\tAnak Kandung\t1\tJl. Raya Kraksaan No. 12\tSDN Kraksaan 1\tVII A\t2026-07-14\tH. Mansur\tHj. Aminah\tWiraswasta\tIbu Rumah Tangga',
        ].join('\n')
      );
    }
  };

  const handleConfirmImport = async () => {
    if (parsed.rows.length === 0) return;
    setSubmitting(true);
    setResultMsg('');
    setErrorList([]);

    try {
      if (kind === 'siswa_sas') {
        const {nisnIdx, kelasIdx, namaIdx, mapelIndices} = siswaSasColumnLayout;
        const payloadRows = parsed.rows.map((cells) => {
          const scores: Record<string, string> = {};
          mapelIndices.forEach((colIdx) => {
            const mName = parsed.headers[colIdx];
            if (mName) {
              scores[mName] = cells[colIdx] ?? '';
            }
          });
          return {
            nisn: nisnIdx >= 0 ? cells[nisnIdx] || '' : '',
            kelas: cells[kelasIdx] || '',
            nama: cells[namaIdx] || '',
            scores,
          };
        });
        const res = await apiFetch<{
          inserted_students: number;
          updated_students: number;
          matched_by_nisn?: number;
          matched_by_name?: number;
          updated_sas: number;
          errors: string[];
        }>('/api/admin/import/siswa-sas', {
          method: 'POST',
          body: JSON.stringify({rows: payloadRows, auto_create_kelas: autoCreateKelas}),
        });
        const matchDetail =
          (res.matched_by_nisn ?? 0) > 0
            ? ` (${res.matched_by_nisn} via NISN, ${res.matched_by_name ?? 0} via Nama)`
            : '';
        const msg = `Selesai: ${res.inserted_students} siswa baru, ${res.updated_students} siswa cocok${matchDetail}, ${res.updated_sas} nilai ${examCode} tersimpan (RT/RPH tetap aman).`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else if (kind === 'guru') {
        const cols = guruColumnLayout;
        const payloadRows = parsed.rows.map((cells) => ({
          nama: cells[cols.nama] || '',
          ...(cols.nip >= 0 ? {nip: cells[cols.nip] || ''} : {}),
          nomor_wa: cells[cols.nomor_wa] || '',
          pin_awal: cells[cols.pin_awal] || '',
          role: cells[cols.role] || 'guru',
          kelas_wali: cells[cols.kelas_wali] || '',
        }));
        const res = await apiFetch<{created: number; updated: number; errors: string[]}>(
          '/api/admin/import/guru',
          {
            method: 'POST',
            body: JSON.stringify({rows: payloadRows, overwrite_pin: overwritePin}),
          }
        );
        const msg = `Selesai: ${res.created} akun dibuat, ${res.updated} akun diperbarui.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else if (kind === 'pemetaan') {
        const payloadRows = parsed.rows.map((cells) => ({
          guru_nama: cells[0] || '',
          kelas: cells[1] || '',
          mapel_nama: cells[2] || '',
        }));
        const res = await apiFetch<{inserted: number; errors: string[]}>(
          '/api/admin/import/pemetaan',
          {
            method: 'POST',
            body: JSON.stringify({rows: payloadRows, replace_existing: replaceMappings}),
          }
        );
        const msg = `Selesai: ${res.inserted} pemetaan guru-kelas-mapel tersimpan.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else if (kind === 'mapel') {
        const cols = mapelColumnLayout;
        const payloadRows = parsed.rows.map((cells) => ({
          nama: cells[cols.nama] || '',
          ...(cols.nama_rapor >= 0 ? {nama_rapor: cells[cols.nama_rapor] || ''} : {}),
          kkm: cells[cols.kkm] || '',
          hanya_sas: cells[cols.hanya_sas] || '',
          urutan: cells[cols.urutan] || '',
        }));
        const res = await apiFetch<{
          created: number;
          updated: number;
          skipped: number;
          errors: string[];
        }>('/api/admin/import/mapel', {
          method: 'POST',
          body: JSON.stringify({rows: payloadRows, update_existing: updateExistingMapel}),
        });
        const msg = `Selesai: ${res.created} mapel baru, ${res.updated} mapel diperbarui, ${res.skipped} dilewati.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else if (kind === 'program_kelas') {
        const cols = programKelasColumnLayout;
        const payloadRows = parsed.rows.map((cells) => ({
          program: cells[cols.program] || '',
          nama: cells[cols.nama] || '',
          urutan: cells[cols.urutan] || '',
        }));
        const res = await apiFetch<{upserted: number; errors: string[]}>(
          '/api/admin/import/program-kelas',
          {
            method: 'POST',
            body: JSON.stringify({rows: payloadRows}),
          }
        );
        const msg = `Selesai: ${res.upserted} kelas program unggulan tersimpan.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else if (kind === 'program_siswa') {
        const cols = programSiswaColumnLayout;
        const getCol = (cells: string[], idx: number) => (idx >= 0 ? cells[idx] || '' : '');
        const payloadRows = parsed.rows.map((cells) => ({
          nisn: getCol(cells, cols.nisn),
          kelas: getCol(cells, cols.kelas),
          nama: getCol(cells, cols.nama),
          program_utama: getCol(cells, cols.program_utama),
          kelas_utama: getCol(cells, cols.kelas_utama),
          kelas_kanvas: getCol(cells, cols.kelas_kanvas),
          predikat_utama: getCol(cells, cols.predikat_utama),
          keterangan_utama: getCol(cells, cols.keterangan_utama),
          predikat_kanvas: getCol(cells, cols.predikat_kanvas),
          keterangan_kanvas: getCol(cells, cols.keterangan_kanvas),
        }));
        const res = await apiFetch<{
          matched_by_nisn: number;
          matched_by_name: number;
          updated_students: number;
          created_program_classes: number;
          errors: string[];
        }>('/api/admin/import/program-siswa', {
          method: 'POST',
          body: JSON.stringify({
            rows: payloadRows,
            auto_create_kelas_program: autoCreateKelasProgram,
          }),
        });
        const extraPk =
          res.created_program_classes > 0
            ? `, ${res.created_program_classes} kelas program baru ditambahkan`
            : '';
        const msg = `Selesai: ${res.updated_students} siswa diperbarui (${res.matched_by_nisn} via NISN, ${res.matched_by_name} via Nama)${extraPk}.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else {
        const cols = identitasColumnLayout;
        const payloadRows = parsed.rows.map((cells) => ({
          kelas: cells[cols.kelas] || '',
          nama: cells[cols.nama] || '',
          nis: cells[cols.nis] || '',
          nisn: cells[cols.nisn] || '',
          jenis_kelamin: cells[cols.jenis_kelamin] || '',
          tempat_lahir: cells[cols.tempat_lahir] || '',
          tanggal_lahir: cells[cols.tanggal_lahir] || '',
          agama: cells[cols.agama] || '',
          status_keluarga: cells[cols.status_keluarga] || '',
          anak_ke: cells[cols.anak_ke] || '',
          alamat: cells[cols.alamat] || '',
          sekolah_asal: cells[cols.sekolah_asal] || '',
          diterima_kelas: cells[cols.diterima_kelas] || '',
          diterima_tanggal: cells[cols.diterima_tanggal] || '',
          nama_ayah: cells[cols.nama_ayah] || '',
          nama_ibu: cells[cols.nama_ibu] || '',
          pekerjaan_ayah: cells[cols.pekerjaan_ayah] || '',
          pekerjaan_ibu: cells[cols.pekerjaan_ibu] || '',
        }));
        const res = await apiFetch<{
          created: number;
          updated: number;
          matched_by_nisn?: number;
          matched_by_name?: number;
          errors: string[];
        }>('/api/admin/import/identitas-siswa', {
          method: 'POST',
          body: JSON.stringify({rows: payloadRows, auto_create_kelas: autoCreateKelas}),
        });
        const matchDetail =
          (res.matched_by_nisn ?? 0) > 0
            ? ` (${res.matched_by_nisn} via NISN, ${res.matched_by_name ?? 0} via Nama)`
            : '';
        const msg = `Selesai: ${res.created} siswa baru ditambahkan, ${res.updated} identitas diperbarui${matchDetail}.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      }
      onImported();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengimpor data.';
      setErrorList([msg]);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const titleByKind: Record<ImportKind, string> = {
    siswa_sas: `Impor TSV Siswa & Nilai ${examCode}`,
    identitas_siswa: 'Impor TSV Identitas Rapor (Halaman 1)',
    mapel: 'Impor TSV Daftar Mata Pelajaran',
    guru: 'Impor TSV Daftar Akun Guru & Panitia',
    pemetaan: 'Impor TSV Pemetaan Guru - Kelas - Mapel',
    program_kelas: 'Impor TSV Daftar Kelas Program Unggulan',
    program_siswa: 'Impor TSV Pemetaan Program Unggulan Siswa',
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
              {titleByKind[kind]}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
              Salin tabel langsung dari Excel (beserta baris judul kolom), lalu tempel di bawah.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadSample}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 self-start shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Isi Contoh Format</span>
          </button>
        </div>

        {!fixedKind && (
          <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl max-w-full">
            {(
              [
                {id: 'siswa_sas', label: `1. Siswa & ${examCode}`},
                {id: 'guru', label: '2. Daftar Guru'},
                {id: 'pemetaan', label: '3. Pemetaan Guru'},
                {id: 'mapel', label: '4. Daftar Mapel'},
                {id: 'identitas_siswa', label: '5. Identitas Rapor'},
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setKindState(t.id);
                  setRawText('');
                  setResultMsg('');
                  setErrorList([]);
                }}
                className={`min-h-[36px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  kind === t.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        <div className="text-[11px] sm:text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
          {kind === 'siswa_sas' && (
            <span>
              <strong>Format Kolom (Disarankan Pakai NISN):</strong>{' '}
              <code className="font-mono">
                NISN [Tab] Kelas [Tab] Nama Siswa [Tab] Mapel 1 [Tab] Mapel 2 ...
              </code>
              <span className="block mt-1 text-slate-500">
                Pencocokan otomatis memprioritaskan <strong>NISN</strong> agar aman dari salah ketik ejaan nama (tetap mendukung format lama tanpa kolom NISN dengan patokan Kelas + Nama). Nilai RT/RPH guru tetap aman.
              </span>
            </span>
          )}
          {kind === 'guru' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">
                Nama [Tab] Nomor WA [Tab] PIN Awal [Tab] Peran (guru/panitia/admin) [Tab] Kelas Wali
              </code>
              <span className="block mt-1 text-slate-500">
                Kolom opsional <code className="font-mono">NIP</code> juga didukung jika disertakan pada baris judul.
              </span>
            </span>
          )}
          {kind === 'pemetaan' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">Guru [Tab] Kelas [Tab] Mapel</code>
            </span>
          )}
          {kind === 'mapel' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">
                Nama Mapel [Tab] Nama Cetak Rapor [Tab] KKM (0-100) [Tab] Hanya {examCode} (Ya/Tidak) [Tab] Urutan
              </code>
              <span className="block mt-1 text-slate-500">
                Kolom Nama Cetak Rapor (opsional, otomatis ikut Nama Mapel jika kosong), KKM (default 75), Hanya {examCode} (default Tidak), dan Urutan bersifat opsional. Format 4 kolom lama tanpa Nama Cetak Rapor juga tetap didukung.
              </span>
            </span>
          )}
          {kind === 'identitas_siswa' && (
            <span>
              <strong>Format 18 Kolom (Rapor Hal. 1):</strong>{' '}
              <code className="font-mono">
                Kelas | Nama Siswa | NIS | NISN | Jenis Kelamin | Tempat Lahir | Tanggal Lahir | Agama | Status Keluarga | Anak Ke | Alamat | Sekolah Asal | Diterima Kelas | Tgl Diterima | Nama Ayah | Nama Ibu | Pekerjaan Ayah | Pekerjaan Ibu
              </code>
              <span className="block mt-1 text-slate-500">
                Pencocokan otomatis memprioritaskan <strong>NISN</strong> terlebih dahulu, lalu fallback ke <strong>Kelas + Nama Siswa</strong> jika NISN kosong.
              </span>
            </span>
          )}
          {kind === 'program_kelas' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">Program [Tab] Nama Kelas Program [Tab] Urutan</code>
              <span className="block mt-1 text-slate-500">
                Nilai kolom Program: <strong>Kitab Kuning</strong>, <strong>Tahfizh</strong>, atau <strong>KANVAS</strong>. Kolom Urutan opsional.
              </span>
            </span>
          )}
          {kind === 'program_siswa' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">
                NISN [Tab] Kelas [Tab] Nama Siswa [Tab] Program Utama [Tab] Kelas Program Utama [Tab] Kelas KANVAS
              </code>
              <span className="block mt-1 text-slate-500">
                Pencocokan memprioritaskan <strong>NISN</strong> (fallback Kelas + Nama). Predikat &amp; keterangan yang sudah diisi Wali Kelas tetap dipertahankan jika kolom predikat/keterangan tidak disertakan.
              </span>
            </span>
          )}
        </div>

        <textarea
          rows={5}
          disabled={readOnly}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={
            readOnly
              ? 'Mode Panitia (Hanya Baca) — impor TSV hanya tersedia untuk Admin.'
              : 'Tempel (Ctrl+V) data salinan dari Excel di sini...'
          }
          className="w-full rounded-xl border border-slate-300 p-3 font-mono text-[11px] sm:text-xs bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100 disabled:text-slate-500"
        />

        <div className="flex flex-wrap items-center gap-3 text-[11px] sm:text-xs text-slate-700">
          {(kind === 'siswa_sas' || kind === 'identitas_siswa') && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoCreateKelas}
                onChange={(e) => setAutoCreateKelas(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Buat kelas otomatis jika kelas di TSV belum terdaftar</span>
            </label>
          )}
          {kind === 'program_siswa' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoCreateKelasProgram}
                onChange={(e) => setAutoCreateKelasProgram(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Daftarkan otomatis kelas program yang belum ada ke master Program Unggulan</span>
            </label>
          )}
          {kind === 'guru' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={overwritePin}
                onChange={(e) => setOverwritePin(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Timpa PIN lama jika nama guru sudah ada</span>
            </label>
          )}
          {kind === 'pemetaan' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={replaceMappings}
                onChange={(e) => setReplaceMappings(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Hapus seluruh pemetaan lama sebelum menyimpan pemetaan baru</span>
            </label>
          )}
          {kind === 'mapel' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={updateExistingMapel}
                onChange={(e) => setUpdateExistingMapel(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Perbarui nama cetak rapor, KKM, mode, dan urutan jika nama mapel sudah ada</span>
            </label>
          )}
        </div>
      </div>

      {parsed.headers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="space-y-1">
              <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                Pratinjau Data ({parsed.rows.length} baris terdeteksi)
              </h3>
              {studentMatchPreview ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 tabular-nums">
                  <span className="font-medium text-emerald-700">
                    Cocok NISN: {studentMatchPreview.countNisn}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="font-medium text-teal-700">
                    Cocok Nama: {studentMatchPreview.countNama}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  {kind === 'program_siswa' ? (
                    <span className="font-medium text-red-700">
                      Tidak Ditemukan: {studentMatchPreview.countNotFound}
                    </span>
                  ) : (
                    <span className="font-medium text-amber-700">
                      Siswa Baru: {studentMatchPreview.countBaru}
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Menampilkan maksimal 20 baris pertama sebelum disimpan.
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={readOnly || submitting || parsed.rows.length === 0}
              onClick={handleConfirmImport}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[44px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{submitting ? 'Mengimpor...' : 'Konfirmasi Impor'}</span>
            </button>
          </div>

          {studentMatchPreview && kind === 'program_siswa' && studentMatchPreview.countNotFound > 0 && (
            <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Terdapat <strong>{studentMatchPreview.countNotFound} baris</strong> yang tidak cocok dengan siswa terdaftar (via NISN maupun Kelas+Nama) dan akan dilewati saat impor.
              </span>
            </div>
          )}

          {studentMatchPreview && kind !== 'program_siswa' && studentMatchPreview.countBaru > 0 && existingSiswa.length > 0 && (
            <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Terdapat <strong>{studentMatchPreview.countBaru} baris</strong> yang tidak ditemukan berdasarkan NISN maupun Kelas+Nama dan akan ditambahkan sebagai siswa baru. Periksa kembali jika hanya ingin memperbarui data siswa lama.
              </span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px] sm:text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <th className="py-2 px-3 w-10">#</th>
                  {studentMatchPreview && (
                    <th className="py-2 px-3 whitespace-nowrap">Kecocokan</th>
                  )}
                  {parsed.headers.map((h, i) => (
                    <th key={i} className="py-2 px-3 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsed.rows.slice(0, 20).map((row, rIdx) => {
                  const matchInfo = studentMatchPreview?.rowStatuses[rIdx];
                  return (
                    <tr key={rIdx} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono text-slate-400 tabular-nums">
                        {rIdx + 1}
                      </td>
                      {matchInfo && (
                        <td className="py-2 px-3 whitespace-nowrap">
                          {matchInfo.status === 'nisn' ? (
                            <span
                              title={matchInfo.matchedName}
                              className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold"
                            >
                              Cocok NISN
                            </span>
                          ) : matchInfo.status === 'nama' ? (
                            <span
                              title={matchInfo.matchedName}
                              className="inline-flex items-center px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-semibold"
                            >
                              Cocok Nama
                            </span>
                          ) : matchInfo.status === 'tidak_ditemukan' ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-50 text-red-800 border border-red-200 text-[10px] font-semibold">
                              Tidak Ditemukan
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                              Siswa Baru
                            </span>
                          )}
                        </td>
                      )}
                      {parsed.headers.map((_, cIdx) => (
                        <td key={cIdx} className="py-2 px-3 whitespace-nowrap text-slate-800">
                          {row[cIdx] ?? ''}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {resultMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-700 shrink-0 mt-0.5" />
          <span>{resultMsg}</span>
        </div>
      )}

      {errorList.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] sm:text-xs text-amber-900 space-y-1">
          <div className="font-semibold">Catatan / Baris Bermasalah:</div>
          {errorList.map((e, i) => (
            <div key={i}>• {e}</div>
          ))}
        </div>
      )}
    </div>
  );
}
