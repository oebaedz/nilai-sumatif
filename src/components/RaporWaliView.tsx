import {
  AlertTriangle,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {apiFetch, apiFetchCached, getApiCache} from '../lib/api';
import type {
  RaporCatatanItem,
  RaporEkskulItem,
  RaporKelasResponse,
  RaporProfilLulusanItem,
  RaporProgramItem,
  SessionUser,
  SiswaIdentitas,
} from '../types';
import {useToast} from './ToastProvider';

interface Props {
  user: SessionUser;
  initialKelas?: string;
}

type RaporViewMode = 'per_siswa' | 'batch_kelas';

interface DimensiMeta {
  kode: number;
  nama: string;
  templateBsh: string;
}

const DIMENSI_PROFIL_LULUSAN: DimensiMeta[] = [
  {
    kode: 1,
    nama: 'Keimanan dan Ketakwaan terhadap Tuhan YME',
    templateBsh:
      'Membiasakan berdoa sebelum dan sesudah kegiatan, menunjukkan sikap hormat terhadap perbedaan keyakinan, serta menjaga integritas dalam tugas sekolah.',
  },
  {
    kode: 2,
    nama: 'Kewargaan',
    templateBsh:
      'Menghargai aturan bersama di kelas dan lingkungan sekolah, peduli pada ketertiban umum, serta mengenal identitas budaya daerah dan nasional.',
  },
  {
    kode: 3,
    nama: 'Penalaran Kritis',
    templateBsh:
      'Mampu mengajukan pertanyaan relevan, membandingkan informasi dari beberapa sumber, dan menguji alasan sebelum menarik kesimpulan dalam pembelajaran.',
  },
  {
    kode: 4,
    nama: 'Kreativitas',
    templateBsh:
      'Mampu menghasilkan gagasan orisinal, mengolah bahan sederhana menjadi karya fungsional, dan mempresentasikan solusi alternatif saat mengerjakan proyek kelompok.',
  },
  {
    kode: 5,
    nama: 'Kolaborasi',
    templateBsh:
      'Berperan aktif dalam diskusi kelompok, mendengarkan pendapat teman secara terbuka, membagi tugas secara adil, dan membantu anggota tim menyelesaikan target.',
  },
  {
    kode: 6,
    nama: 'Kemandirian',
    templateBsh:
      'Mampu mengatur jadwal belajar, menyelesaikan tugas individu tepat waktu, dan mengevaluasi kesalahan sendiri dengan pendampingan minimal.',
  },
  {
    kode: 7,
    nama: 'Kesehatan',
    templateBsh:
      'Menjaga kebersihan diri dan lingkungan belajar, memilih konsumsi yang lebih seimbang, serta mengikuti aktivitas fisik dan manajemen waktu istirahat dengan cukup baik.',
  },
  {
    kode: 8,
    nama: 'Komunikasi',
    templateBsh:
      'Mampu menyampaikan gagasan secara jelas dalam tulisan dan percakapan sehari-hari; terus berlatih berbicara terstruktur di depan audiens yang lebih luas.',
  },
];

const PROFIL_PREDIKAT_OPTIONS = [
  'Mulai Berkembang',
  'Sedang Berkembang',
  'Berkembang Sesuai Harapan',
  'Sangat Berkembang',
];

const PROGRAM_PREDIKAT_OPTIONS = ['Sangat Baik', 'Baik', 'Cukup'];
const EKSKUL_PREDIKAT_OPTIONS = ['Sangat Baik', 'Baik', 'Cukup'];

interface ProfilFormRow {
  dimensi_kode: number;
  predikat: string;
  deskripsi: string;
}

interface EkskulFormRow {
  nama_ekskul: string;
  predikat: string;
  keterangan: string;
}

interface StudentDraft {
  profil: ProfilFormRow[];
  utamaProgram: '' | 'Kitab Kuning' | 'Tahfizh';
  utamaKelas: string;
  utamaPredikat: string;
  utamaKeterangan: string;
  kanvasAktif: boolean;
  kanvasKelas: string;
  kanvasPredikat: string;
  kanvasKeterangan: string;
  ekskul: EkskulFormRow[];
  sakit: number;
  izin: number;
  tanpaKeterangan: number;
  catatanWali: string;
}

interface BatchCatatanRow {
  siswa_id: string;
  sakit: number;
  izin: number;
  tanpa_keterangan: number;
  catatan_wali: string;
}

function buildStudentDraft(
  siswaId: string,
  bundle: RaporKelasResponse | null
): StudentDraft {
  const profilMap = new Map<number, RaporProfilLulusanItem>();
  for (const p of bundle?.profil_lulusan || []) {
    if (p.siswa_id === siswaId) profilMap.set(p.dimensi_kode, p);
  }

  const profil: ProfilFormRow[] = DIMENSI_PROFIL_LULUSAN.map((d) => {
    const existing = profilMap.get(d.kode);
    return {
      dimensi_kode: d.kode,
      predikat: existing?.predikat || '',
      deskripsi: existing?.deskripsi || '',
    };
  });

  const progRows = (bundle?.program_unggulan || []).filter((p) => p.siswa_id === siswaId);
  const utama = progRows.find((p) => p.kategori === 'utama');
  const kanvas = progRows.find((p) => p.kategori === 'kanvas');

  const ekskulRows = (bundle?.ekskul || [])
    .filter((e) => e.siswa_id === siswaId)
    .sort((a, b) => a.urutan - b.urutan)
    .map((e) => ({
      nama_ekskul: e.nama_ekskul,
      predikat: e.predikat,
      keterangan: e.keterangan,
    }));

  const catatan = (bundle?.catatan || []).find((c) => c.siswa_id === siswaId);

  return {
    profil,
    utamaProgram:
      utama?.program === 'Kitab Kuning' || utama?.program === 'Tahfizh'
        ? utama.program
        : '',
    utamaKelas: utama?.kelas_program || '',
    utamaPredikat: utama?.predikat || 'Baik',
    utamaKeterangan: utama?.keterangan || '',
    kanvasAktif: Boolean(kanvas),
    kanvasKelas: kanvas?.kelas_program || '',
    kanvasPredikat: kanvas?.predikat || 'Baik',
    kanvasKeterangan: kanvas?.keterangan || '',
    ekskul: ekskulRows,
    sakit: catatan?.sakit ?? 0,
    izin: catatan?.izin ?? 0,
    tanpaKeterangan: catatan?.tanpa_keterangan ?? 0,
    catatanWali: catatan?.catatan_wali || '',
  };
}

function buildBatchMap(
  students: SiswaIdentitas[],
  catatanList: RaporCatatanItem[]
): Record<string, BatchCatatanRow> {
  const byId = new Map(catatanList.map((c) => [c.siswa_id, c]));
  const result: Record<string, BatchCatatanRow> = {};
  for (const s of students) {
    const existing = byId.get(s.id);
    result[s.id] = {
      siswa_id: s.id,
      sakit: existing?.sakit ?? 0,
      izin: existing?.izin ?? 0,
      tanpa_keterangan: existing?.tanpa_keterangan ?? 0,
      catatan_wali: existing?.catatan_wali || '',
    };
  }
  return result;
}

export function RaporWaliView({user, initialKelas}: Props) {
  const toast = useToast();
  const readOnly = user.role === 'panitia';
  const defaultKelas = initialKelas || user.kelas_wali || '';

  const buildUrl = (kelas: string) =>
    `/api/rapor/kelas-data${kelas ? `?kelas=${encodeURIComponent(kelas)}` : ''}`;

  const [selectedKelas, setSelectedKelas] = useState<string>(defaultKelas);
  const [data, setData] = useState<RaporKelasResponse | null>(
    () => getApiCache<RaporKelasResponse>(buildUrl(defaultKelas)) ?? null
  );
  const [loading, setLoading] = useState(
    () => !getApiCache<RaporKelasResponse>(buildUrl(defaultKelas))
  );
  const [error, setError] = useState('');

  const [mode, setMode] = useState<RaporViewMode>('per_siswa');
  const [selectedSiswaId, setSelectedSiswaId] = useState<string>('');
  const [draft, setDraft] = useState<StudentDraft>(() => buildStudentDraft('', null));
  const [dirty, setDirty] = useState(false);
  const [savingStudent, setSavingStudent] = useState(false);

  const [batchRows, setBatchRows] = useState<Record<string, BatchCatatanRow>>({});
  const [batchDirty, setBatchDirty] = useState(false);
  const [savingBatch, setSavingBatch] = useState(false);

  const applyBundle = useCallback((bundle: RaporKelasResponse, preserveSelection = true) => {
    setData(bundle);
    if (bundle.kelas && bundle.kelas !== selectedKelas) {
      setSelectedKelas(bundle.kelas);
    }
    setSelectedSiswaId((prevId) => {
      if (preserveSelection && prevId && bundle.students.some((s) => s.id === prevId)) {
        return prevId;
      }
      return bundle.students[0]?.id || '';
    });
    setBatchRows(buildBatchMap(bundle.students, bundle.catatan));
    setBatchDirty(false);
  }, [selectedKelas]);

  useEffect(() => {
    let active = true;
    const url = buildUrl(selectedKelas);
    const cached = getApiCache<RaporKelasResponse>(url);
    if (cached) {
      applyBundle(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');

    apiFetchCached<RaporKelasResponse>(url, {
      onRevalidated: (fresh) => {
        if (!active) return;
        applyBundle(fresh);
      },
    })
      .then((res) => {
        if (!active) return;
        applyBundle(res);
      })
      .catch((err) => {
        if (!active || cached) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data rapor wali kelas.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKelas]);

  // Sync draft whenever selected student or loaded data changes (unless user currently has unsaved edits)
  useEffect(() => {
    if (!selectedSiswaId || !data) return;
    setDraft(buildStudentDraft(selectedSiswaId, data));
    setDirty(false);
  }, [selectedSiswaId, data]);

  const students = data?.students || [];
  const selectedIndex = students.findIndex((s) => s.id === selectedSiswaId);
  const currentStudent = selectedIndex >= 0 ? students[selectedIndex] : null;

  // Per-student completeness lookup
  const studentProgressMap = useMemo(() => {
    const map = new Map<
      string,
      {profilCount: number; hasProgram: boolean; ekskulCount: number; hasCatatan: boolean}
    >();
    if (!data) return map;

    const profilCountBySiswa = new Map<string, number>();
    for (const p of data.profil_lulusan) {
      if (p.predikat.trim() || p.deskripsi.trim()) {
        profilCountBySiswa.set(p.siswa_id, (profilCountBySiswa.get(p.siswa_id) || 0) + 1);
      }
    }

    const progSet = new Set<string>();
    for (const pr of data.program_unggulan) {
      progSet.add(pr.siswa_id);
    }

    const ekskulCountBySiswa = new Map<string, number>();
    for (const e of data.ekskul) {
      ekskulCountBySiswa.set(e.siswa_id, (ekskulCountBySiswa.get(e.siswa_id) || 0) + 1);
    }

    const catatanSet = new Set<string>();
    for (const c of data.catatan) {
      if (
        c.catatan_wali.trim() ||
        c.sakit > 0 ||
        c.izin > 0 ||
        c.tanpa_keterangan > 0
      ) {
        catatanSet.add(c.siswa_id);
      }
    }

    for (const s of data.students) {
      map.set(s.id, {
        profilCount: profilCountBySiswa.get(s.id) || 0,
        hasProgram: progSet.has(s.id),
        ekskulCount: ekskulCountBySiswa.get(s.id) || 0,
        hasCatatan: catatanSet.has(s.id),
      });
    }
    return map;
  }, [data]);

  const classSummary = useMemo(() => {
    let profilComplete = 0;
    let programCount = 0;
    let catatanCount = 0;
    for (const s of students) {
      const p = studentProgressMap.get(s.id);
      if (!p) continue;
      if (p.profilCount === 8) profilComplete++;
      if (p.hasProgram) programCount++;
      if (p.hasCatatan) catatanCount++;
    }
    return {
      total: students.length,
      profilComplete,
      programCount,
      catatanCount,
    };
  }, [students, studentProgressMap]);

  const updateDraft = (updater: (prev: StudentDraft) => StudentDraft) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
  };

  const applyAllProfilTemplate = (overwriteFilled: boolean) => {
    updateDraft((prev) => ({
      ...prev,
      profil: prev.profil.map((row) => {
        const meta = DIMENSI_PROFIL_LULUSAN.find((d) => d.kode === row.dimensi_kode)!;
        if (!overwriteFilled && row.predikat && row.deskripsi.trim()) {
          return row;
        }
        const predikat = row.predikat || 'Berkembang Sesuai Harapan';
        return {
          ...row,
          predikat,
          deskripsi: row.deskripsi.trim() ? row.deskripsi : meta.templateBsh,
        };
      }),
    }));
    toast.info('Template deskripsi Profil Lulusan diterapkan. Silakan sesuaikan bila perlu.');
  };

  const applySingleProfilTemplate = (kode: number) => {
    const meta = DIMENSI_PROFIL_LULUSAN.find((d) => d.kode === kode);
    if (!meta) return;
    updateDraft((prev) => ({
      ...prev,
      profil: prev.profil.map((r) =>
        r.dimensi_kode === kode
          ? {
              ...r,
              predikat: r.predikat || 'Berkembang Sesuai Harapan',
              deskripsi: meta.templateBsh,
            }
          : r
      ),
    }));
  };

  const handleSaveStudent = async (advanceNext = false): Promise<boolean> => {
    if (!currentStudent || readOnly) return false;
    setSavingStudent(true);
    try {
      const payload = {
        profil_lulusan: draft.profil.map((p) => ({
          dimensi_kode: p.dimensi_kode,
          predikat: p.predikat,
          deskripsi: p.deskripsi,
        })),
        program_unggulan: {
          utama: draft.utamaProgram
            ? {
                program: draft.utamaProgram,
                kelas_program: draft.utamaKelas,
                predikat: draft.utamaPredikat,
                keterangan: draft.utamaKeterangan,
              }
            : null,
          kanvas: draft.kanvasAktif
            ? {
                kelas_program: draft.kanvasKelas,
                predikat: draft.kanvasPredikat,
                keterangan: draft.kanvasKeterangan,
              }
            : null,
        },
        ekskul: draft.ekskul.filter((e) => e.nama_ekskul.trim().length > 0),
        catatan: {
          sakit: draft.sakit,
          izin: draft.izin,
          tanpa_keterangan: draft.tanpaKeterangan,
          catatan_wali: draft.catatanWali,
        },
      };

      const saved = await apiFetch<{
        siswa_id: string;
        profil_lulusan: RaporProfilLulusanItem[];
        program_unggulan: RaporProgramItem[];
        ekskul: RaporEkskulItem[];
        catatan: RaporCatatanItem | null;
      }>(`/api/rapor/siswa/${encodeURIComponent(currentStudent.id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      setData((prev) => {
        if (!prev) return prev;
        const nextProfil = [
          ...prev.profil_lulusan.filter((p) => p.siswa_id !== currentStudent.id),
          ...saved.profil_lulusan,
        ];
        const nextProgram = [
          ...prev.program_unggulan.filter((p) => p.siswa_id !== currentStudent.id),
          ...saved.program_unggulan,
        ];
        const nextEkskul = [
          ...prev.ekskul.filter((e) => e.siswa_id !== currentStudent.id),
          ...saved.ekskul,
        ];
        const nextCatatan = saved.catatan
          ? [
              ...prev.catatan.filter((c) => c.siswa_id !== currentStudent.id),
              saved.catatan,
            ]
          : prev.catatan.filter((c) => c.siswa_id !== currentStudent.id);

        return {
          ...prev,
          profil_lulusan: nextProfil,
          program_unggulan: nextProgram,
          ekskul: nextEkskul,
          catatan: nextCatatan,
        };
      });

      setBatchRows((prev) => ({
        ...prev,
        [currentStudent.id]: {
          siswa_id: currentStudent.id,
          sakit: payload.catatan.sakit,
          izin: payload.catatan.izin,
          tanpa_keterangan: payload.catatan.tanpa_keterangan,
          catatan_wali: payload.catatan.catatan_wali,
        },
      }));

      setDirty(false);
      toast.success(`Data rapor ${currentStudent.nama} berhasil disimpan.`);

      if (advanceNext && selectedIndex >= 0 && selectedIndex < students.length - 1) {
        setSelectedSiswaId(students[selectedIndex + 1].id);
      }
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data rapor siswa.');
      return false;
    } finally {
      setSavingStudent(false);
    }
  };

  const handleSelectStudent = (nextId: string) => {
    if (nextId === selectedSiswaId) return;
    if (dirty && !readOnly) {
      const ok = window.confirm(
        'Ada perubahan yang belum disimpan untuk siswa ini. Pindah tanpa menyimpan?'
      );
      if (!ok) return;
    }
    setSelectedSiswaId(nextId);
  };

  const handleSaveBatch = async () => {
    if (!data?.kelas || readOnly) return;
    setSavingBatch(true);
    try {
      const rows = students.map((s) => batchRows[s.id]).filter(Boolean);
      const res = await apiFetch<{saved: number}>('/api/rapor/kelas/batch-catatan', {
        method: 'POST',
        body: JSON.stringify({kelas: data.kelas, rows}),
      });
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          catatan: rows.map((r) => ({
            siswa_id: r.siswa_id,
            sakit: r.sakit,
            izin: r.izin,
            tanpa_keterangan: r.tanpa_keterangan,
            catatan_wali: r.catatan_wali,
          })),
        };
      });
      setBatchDirty(false);
      toast.success(`Absensi & catatan wali untuk ${res.saved} siswa berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data kelas.');
    } finally {
      setSavingBatch(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3">
        <div className="h-8 w-56 rounded-lg bg-slate-100 animate-pulse" />
        <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
        <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const canSwitchKelas = data.accessible_kelas.length > 1;
  const filledProfilInDraft = draft.profil.filter(
    (p) => p.predikat.trim() || p.deskripsi.trim()
  ).length;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-2xl font-bold text-slate-900">
              Data Rapor Wali Kelas {data.kelas ? `— Kelas ${data.kelas}` : ''}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>{classSummary.total} siswa aktif</span>
              <span aria-hidden="true">·</span>
              <span>Profil Lulusan 8/8: {classSummary.profilComplete}/{classSummary.total}</span>
              <span aria-hidden="true">·</span>
              <span>Program Unggulan: {classSummary.programCount}/{classSummary.total}</span>
              <span aria-hidden="true">·</span>
              <span>Absensi/Catatan: {classSummary.catatanCount}/{classSummary.total}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canSwitchKelas && (
              <select
                value={data.kelas}
                onChange={(e) => {
                  if (dirty && !readOnly) {
                    const ok = window.confirm(
                      'Ada perubahan yang belum disimpan. Pindah kelas tanpa menyimpan?'
                    );
                    if (!ok) return;
                  }
                  setSelectedKelas(e.target.value);
                }}
                aria-label="Pilih Kelas"
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {data.accessible_kelas.map((k) => (
                  <option key={k.id} value={k.nama}>
                    Kelas {k.nama}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setMode('per_siswa')}
                className={`min-h-[34px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'per_siswa'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Input Per Siswa
              </button>
              <button
                type="button"
                onClick={() => setMode('batch_kelas')}
                className={`min-h-[34px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'batch_kelas'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Rekap Absensi &amp; Catatan
              </button>
            </div>
          </div>
        </div>

        {data.migration_required && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Migrasi tabel rapor diperlukan di Supabase:</span>{' '}
              Jalankan file <code className="font-mono bg-amber-100 px-1 rounded">supabase/migrations/20261208_rapor_fase1_fase3.sql</code> di SQL Editor Supabase agar data Profil Lulusan, Program Unggulan, Ekstrakurikuler, dan Absensi dapat disimpan.
            </div>
          </div>
        )}

        {readOnly && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Anda masuk sebagai <span className="font-semibold text-slate-800">Panitia (Hanya-Baca)</span>. Data rapor dapat dilihat tetapi tidak dapat diubah.
          </div>
        )}
      </div>

      {students.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">
            Belum ada siswa aktif di Kelas {data.kelas || '-'}
          </p>
          <p className="text-xs text-slate-500">
            Tambahkan atau impor data siswa melalui menu Admin &rarr; Data Siswa terlebih dahulu.
          </p>
        </div>
      ) : mode === 'batch_kelas' ? (
        /* MODE 2: REKAP & INPUT CEPAT ABSENSI + CATATAN WALI KELAS */
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Rekap &amp; Input Cepat Absensi dan Catatan Wali Kelas
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Isi ketidakhadiran (hari) dan catatan untuk seluruh kelas sekaligus, atau klik nama siswa untuk membuka editor lengkap.
              </p>
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={handleSaveBatch}
                disabled={savingBatch}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>
                  {savingBatch
                    ? 'Menyimpan...'
                    : batchDirty
                      ? 'Simpan Perubahan Kelas'
                      : 'Simpan Semua Absensi & Catatan'}
                </span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3 w-10 text-center">No</th>
                  <th className="py-2.5 px-3 min-w-[180px]">Nama Siswa</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Kelengkapan</th>
                  <th className="py-2.5 px-2 w-20 text-center">Sakit</th>
                  <th className="py-2.5 px-2 w-20 text-center">Izin</th>
                  <th className="py-2.5 px-2 w-20 text-center">Alpha</th>
                  <th className="py-2.5 px-3 min-w-[260px]">Catatan Wali Kelas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {students.map((s, idx) => {
                  const prog = studentProgressMap.get(s.id);
                  const row = batchRows[s.id] || {
                    siswa_id: s.id,
                    sakit: 0,
                    izin: 0,
                    tanpa_keterangan: 0,
                    catatan_wali: '',
                  };

                  const updateRow = (patch: Partial<BatchCatatanRow>) => {
                    setBatchRows((prev) => ({
                      ...prev,
                      [s.id]: {...row, ...patch},
                    }));
                    setBatchDirty(true);
                  };

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/80">
                      <td className="py-2 px-3 text-center text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSiswaId(s.id);
                            setMode('per_siswa');
                          }}
                          className="text-left font-semibold text-teal-800 hover:underline cursor-pointer"
                        >
                          {s.nama}
                        </button>
                        {s.nisn && (
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            NISN {s.nisn}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        Profil {prog?.profilCount ?? 0}/8
                        <span aria-hidden="true" className="mx-1 text-slate-300">
                          ·
                        </span>
                        {prog?.hasProgram ? 'Program OK' : 'Program —'}
                        <span aria-hidden="true" className="mx-1 text-slate-300">
                          ·
                        </span>
                        Ekskul {prog?.ekskulCount ?? 0}
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          max={365}
                          disabled={readOnly}
                          value={row.sakit}
                          onChange={(e) =>
                            updateRow({sakit: Math.max(0, Math.round(Number(e.target.value) || 0))})
                          }
                          aria-label={`Sakit ${s.nama}`}
                          className="w-16 mx-auto block px-2 py-1.5 rounded-lg border border-slate-200 text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          max={365}
                          disabled={readOnly}
                          value={row.izin}
                          onChange={(e) =>
                            updateRow({izin: Math.max(0, Math.round(Number(e.target.value) || 0))})
                          }
                          aria-label={`Izin ${s.nama}`}
                          className="w-16 mx-auto block px-2 py-1.5 rounded-lg border border-slate-200 text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          max={365}
                          disabled={readOnly}
                          value={row.tanpa_keterangan}
                          onChange={(e) =>
                            updateRow({
                              tanpa_keterangan: Math.max(0, Math.round(Number(e.target.value) || 0)),
                            })
                          }
                          aria-label={`Tanpa keterangan ${s.nama}`}
                          className="w-16 mx-auto block px-2 py-1.5 rounded-lg border border-slate-200 text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          disabled={readOnly}
                          value={row.catatan_wali}
                          onChange={(e) => updateRow({catatan_wali: e.target.value})}
                          placeholder="Tulis catatan perkembangan siswa..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* MODE 1: EDITOR LENGKAP PER SISWA */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Student Selector Column */}
          <aside className="lg:col-span-4 xl:col-span-3 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Daftar Siswa ({students.length})
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {selectedIndex + 1}/{students.length}
              </span>
            </div>

            {/* Mobile compact selector */}
            <div className="p-3 border-b border-slate-100 lg:hidden flex items-center gap-2">
              <button
                type="button"
                disabled={selectedIndex <= 0}
                onClick={() =>
                  selectedIndex > 0 && handleSelectStudent(students[selectedIndex - 1].id)
                }
                aria-label="Siswa sebelumnya"
                className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={selectedSiswaId}
                onChange={(e) => handleSelectStudent(e.target.value)}
                aria-label="Pilih siswa"
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800"
              >
                {students.map((s, i) => {
                  const p = studentProgressMap.get(s.id);
                  return (
                    <option key={s.id} value={s.id}>
                      {i + 1}. {s.nama} ({p?.profilCount ?? 0}/8)
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={selectedIndex < 0 || selectedIndex >= students.length - 1}
                onClick={() =>
                  selectedIndex < students.length - 1 &&
                  handleSelectStudent(students[selectedIndex + 1].id)
                }
                aria-label="Siswa berikutnya"
                className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Desktop scrollable student list */}
            <div className="hidden lg:block max-h-[calc(100vh-260px)] overflow-y-auto divide-y divide-slate-100">
              {students.map((s, idx) => {
                const active = s.id === selectedSiswaId;
                const p = studentProgressMap.get(s.id);
                const complete = p && p.profilCount === 8 && p.hasCatatan;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSelectStudent(s.id)}
                    className={`w-full px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      active ? 'bg-teal-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div
                        className={`text-xs sm:text-sm truncate ${
                          active ? 'font-bold text-teal-900' : 'font-medium text-slate-800'
                        }`}
                      >
                        <span className="text-slate-400 tabular-nums mr-1.5">{idx + 1}.</span>
                        {s.nama}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        Profil {p?.profilCount ?? 0}/8
                        <span aria-hidden="true" className="mx-1 text-slate-300">
                          ·
                        </span>
                        {p?.hasProgram ? 'Prog OK' : 'Prog —'}
                        <span aria-hidden="true" className="mx-1 text-slate-300">
                          ·
                        </span>
                        Ekskul {p?.ekskulCount ?? 0}
                      </div>
                    </div>
                    {complete && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Student Rapor Editor */}
          {currentStudent && (
            <div className="lg:col-span-8 xl:col-span-9 space-y-4">
              {/* Student Sticky Action Header */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 tabular-nums">
                    Siswa ke-{selectedIndex + 1} dari {students.length}
                    {currentStudent.nisn ? ` · NISN ${currentStudent.nisn}` : ''}
                    {currentStudent.nis ? ` · NIS ${currentStudent.nis}` : ''}
                  </div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 truncate mt-0.5">
                    {currentStudent.nama}
                  </h2>
                </div>

                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={savingStudent}
                      onClick={() => void handleSaveStudent(false)}
                      className="min-h-[40px] px-4 py-2 rounded-xl border border-teal-700 text-teal-800 hover:bg-teal-50 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-4 h-4" />
                      <span>{savingStudent ? 'Menyimpan...' : dirty ? 'Simpan*' : 'Simpan'}</span>
                    </button>
                    {selectedIndex < students.length - 1 && (
                      <button
                        type="button"
                        disabled={savingStudent}
                        onClick={() => void handleSaveStudent(true)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <span>Simpan &amp; Lanjut</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* SECTION C: DIMENSI PROFIL LULUSAN (8 DIMENSI) */}
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      C. Dimensi Profil Lulusan
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Terisi {filledProfilInDraft}/8 dimensi sesuai format rapor halaman 3.
                    </p>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => applyAllProfilTemplate(false)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                      <span>Isi Template Kosong (BSH)</span>
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-100">
                  {DIMENSI_PROFIL_LULUSAN.map((meta) => {
                    const row = draft.profil.find((p) => p.dimensi_kode === meta.kode) || {
                      dimensi_kode: meta.kode,
                      predikat: '',
                      deskripsi: '',
                    };
                    const updateProfilRow = (patch: Partial<ProfilFormRow>) => {
                      updateDraft((prev) => ({
                        ...prev,
                        profil: prev.profil.map((r) =>
                          r.dimensi_kode === meta.kode ? {...r, ...patch} : r
                        ),
                      }));
                    };

                    return (
                      <div key={meta.kode} className="p-4 sm:px-5 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="text-sm font-semibold text-slate-900">
                            <span className="text-slate-400 tabular-nums mr-1.5">
                              {meta.kode}.
                            </span>
                            {meta.nama}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              disabled={readOnly}
                              value={row.predikat}
                              onChange={(e) => updateProfilRow({predikat: e.target.value})}
                              aria-label={`Predikat ${meta.nama}`}
                              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                            >
                              <option value="">-- Pilih Predikat --</option>
                              {PROFIL_PREDIKAT_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>

                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => applySingleProfilTemplate(meta.kode)}
                                title="Isi teks template standar untuk dimensi ini"
                                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Template
                              </button>
                            )}
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          disabled={readOnly}
                          value={row.deskripsi}
                          onChange={(e) => updateProfilRow({deskripsi: e.target.value})}
                          placeholder={`Capaian / deskripsi perkembangan ${meta.nama.toLowerCase()}...`}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                        />
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* SECTION D: PROGRAM UNGGULAN (MAX 2 BARIS) */}
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
                  <h3 className="font-display text-base font-bold text-slate-900">
                    D. Program Unggulan (2 Baris Rapor)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Baris 1 memilih salah satu antara Kitab Kuning atau Tahfizh. Baris 2 opsional untuk KANVAS.
                  </p>
                </div>

                <div className="divide-y divide-slate-100">
                  {/* Baris 1: Utama (Kitab Kuning / Tahfizh) */}
                  <div className="p-4 sm:px-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <Award className="w-4 h-4 text-teal-700 shrink-0" />
                        <span>Baris 1 — Program Utama (Kitab Kuning / Tahfizh)</span>
                      </div>

                      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
                        {(
                          [
                            {id: '', label: 'Tidak Ikut'},
                            {id: 'Kitab Kuning', label: 'Kitab Kuning'},
                            {id: 'Tahfizh', label: 'Tahfizh'},
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            disabled={readOnly}
                            onClick={() =>
                              updateDraft((prev) => ({...prev, utamaProgram: opt.id}))
                            }
                            className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                              draft.utamaProgram === opt.id
                                ? 'bg-white text-teal-800 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {draft.utamaProgram && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                        <div className="sm:col-span-4">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Kelas / Tingkatan Program
                          </label>
                          <input
                            type="text"
                            list="rapor-kelas-program-utama"
                            disabled={readOnly}
                            value={draft.utamaKelas}
                            onChange={(e) =>
                              updateDraft((prev) => ({...prev, utamaKelas: e.target.value}))
                            }
                            placeholder={
                              draft.utamaProgram === 'Kitab Kuning'
                                ? 'Mis. Tahsin / Tashil / Nubdatul Bayan'
                                : 'Mis. Juz 30 / Juz 29'
                            }
                            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                          />
                          <datalist id="rapor-kelas-program-utama">
                            <option value="Tahsin" />
                            <option value="Tashil" />
                            <option value="Nubdatul Bayan" />
                            <option value="Juz 30" />
                            <option value="Juz 29" />
                          </datalist>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Predikat
                          </label>
                          <select
                            disabled={readOnly}
                            value={draft.utamaPredikat}
                            onChange={(e) =>
                              updateDraft((prev) => ({...prev, utamaPredikat: e.target.value}))
                            }
                            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                          >
                            <option value="">-- Pilih --</option>
                            {PROGRAM_PREDIKAT_OPTIONS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-5">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Keterangan Capaian
                          </label>
                          <input
                            type="text"
                            disabled={readOnly}
                            value={draft.utamaKeterangan}
                            onChange={(e) =>
                              updateDraft((prev) => ({...prev, utamaKeterangan: e.target.value}))
                            }
                            placeholder="Catatan singkat capaian..."
                            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Baris 2: KANVAS */}
                  <div className="p-4 sm:px-5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-slate-900 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          checked={draft.kanvasAktif}
                          onChange={(e) =>
                            updateDraft((prev) => ({...prev, kanvasAktif: e.target.checked}))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-500"
                        />
                        <span>Baris 2 — Program KANVAS (Opsional)</span>
                      </label>
                      <span className="text-xs text-slate-400">
                        {draft.kanvasAktif ? 'Aktif di rapor' : 'Tidak ditampilkan'}
                      </span>
                    </div>

                    {draft.kanvasAktif && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                        <div className="sm:col-span-4">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Kelas / Peminatan KANVAS
                          </label>
                          <input
                            type="text"
                            disabled={readOnly}
                            value={draft.kanvasKelas}
                            onChange={(e) =>
                              updateDraft((prev) => ({...prev, kanvasKelas: e.target.value}))
                            }
                            placeholder="Mis. Dasar / Lanjutan / Karya"
                            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Predikat
                          </label>
                          <select
                            disabled={readOnly}
                            value={draft.kanvasPredikat}
                            onChange={(e) =>
                              updateDraft((prev) => ({...prev, kanvasPredikat: e.target.value}))
                            }
                            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                          >
                            <option value="">-- Pilih --</option>
                            {PROGRAM_PREDIKAT_OPTIONS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-5">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Keterangan Capaian
                          </label>
                          <input
                            type="text"
                            disabled={readOnly}
                            value={draft.kanvasKeterangan}
                            onChange={(e) =>
                              updateDraft((prev) => ({...prev, kanvasKeterangan: e.target.value}))
                            }
                            placeholder="Catatan singkat capaian KANVAS..."
                            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* SECTION E: EKSTRAKURIKULER */}
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      E. Ekstrakurikuler
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Daftar kegiatan ekstrakurikuler yang diikuti siswa (maksimal 10 baris).
                    </p>
                  </div>

                  {!readOnly && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!draft.ekskul.some((e) => e.nama_ekskul.toLowerCase() === 'pramuka') && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              ekskul: [
                                {
                                  nama_ekskul: 'Pramuka',
                                  predikat: 'Baik',
                                  keterangan:
                                    'Aktif mengikuti latihan rutin dan bekerja sama dalam kegiatan regu.',
                                },
                                ...prev.ekskul,
                              ],
                            }))
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Pramuka (Preset)</span>
                        </button>
                      )}
                      {draft.ekskul.length < 10 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              ekskul: [
                                ...prev.ekskul,
                                {nama_ekskul: '', predikat: 'Baik', keterangan: ''},
                              ],
                            }))
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tambah Ekskul</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {draft.ekskul.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500">
                    Belum ada kegiatan ekstrakurikuler ditambahkan untuk siswa ini.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {draft.ekskul.map((row, idx) => {
                      const updateEkskulRow = (patch: Partial<EkskulFormRow>) => {
                        updateDraft((prev) => ({
                          ...prev,
                          ekskul: prev.ekskul.map((item, i) =>
                            i === idx ? {...item, ...patch} : item
                          ),
                        }));
                      };
                      return (
                        <div
                          key={idx}
                          className="p-4 sm:px-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                        >
                          <div className="sm:col-span-4">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Kegiatan #{idx + 1}
                            </label>
                            <input
                              type="text"
                              disabled={readOnly}
                              value={row.nama_ekskul}
                              onChange={(e) => updateEkskulRow({nama_ekskul: e.target.value})}
                              placeholder="Mis. Pramuka / Futsal / Kaligrafi"
                              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Predikat
                            </label>
                            <select
                              disabled={readOnly}
                              value={row.predikat}
                              onChange={(e) => updateEkskulRow({predikat: e.target.value})}
                              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                            >
                              <option value="">-- Pilih --</option>
                              {EKSKUL_PREDIKAT_OPTIONS.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-4">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Keterangan
                            </label>
                            <input
                              type="text"
                              disabled={readOnly}
                              value={row.keterangan}
                              onChange={(e) => updateEkskulRow({keterangan: e.target.value})}
                              placeholder="Catatan partisipasi..."
                              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                            />
                          </div>

                          {!readOnly && (
                            <div className="sm:col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    ekskul: prev.ekskul.filter((_, i) => i !== idx),
                                  }))
                                }
                                aria-label={`Hapus ekskul ${idx + 1}`}
                                className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 hover:bg-red-50 hover:border-red-200 text-slate-500 hover:text-red-700 inline-flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* SECTION F & G: KETIDAKHADIRAN & CATATAN WALI KELAS */}
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-teal-700 shrink-0" />
                  <h3 className="font-display text-base font-bold text-slate-900">
                    F &amp; G. Ketidakhadiran dan Catatan Wali Kelas
                  </h3>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Sakit (hari)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={365}
                        disabled={readOnly}
                        value={draft.sakit}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            sakit: Math.max(0, Math.round(Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Izin (hari)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={365}
                        disabled={readOnly}
                        value={draft.izin}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            izin: Math.max(0, Math.round(Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Tanpa Keterangan (hari)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={365}
                        disabled={readOnly}
                        value={draft.tanpaKeterangan}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            tanpaKeterangan: Math.max(0, Math.round(Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-medium text-slate-600">
                        Catatan Wali Kelas
                      </label>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              catatanWali:
                                prev.catatanWali.trim() ||
                                'Pertahankan semangat belajar, kedisiplinan, dan akhlak baik di sekolah maupun di rumah.',
                            }))
                          }
                          className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                        >
                          Isi contoh catatan
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      disabled={readOnly}
                      value={draft.catatanWali}
                      onChange={(e) =>
                        updateDraft((prev) => ({...prev, catatanWali: e.target.value}))
                      }
                      placeholder="Tuliskan motivasi, apresiasi, atau catatan pembinaan untuk orang tua/wali..."
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                    />
                  </div>

                  {!readOnly && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingStudent}
                        onClick={() => void handleSaveStudent(false)}
                        className="min-h-[42px] px-4 py-2 rounded-xl border border-teal-700 text-teal-800 hover:bg-teal-50 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <Save className="w-4 h-4" />
                        <span>{savingStudent ? 'Menyimpan...' : 'Simpan Data Rapor Siswa'}</span>
                      </button>

                      {selectedIndex < students.length - 1 && (
                        <button
                          type="button"
                          disabled={savingStudent}
                          onClick={() => void handleSaveStudent(true)}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          <span>Simpan &amp; Lanjut Siswa Berikutnya</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
