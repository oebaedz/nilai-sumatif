import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  FileText,
  Lock,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiFetch, apiFetchCached, getApiCache} from '../lib/api';
import {formatTanggalIndo} from '../lib/dateFormat';
import {hasPermission} from '../lib/permissions';
import type {
  PengaturanData,
  RaporCatatanItem,
  RaporCetakDataResponse,
  RaporEkskulItem,
  RaporKelasResponse,
  RaporProfilLulusanItem,
  RaporProgramItem,
  SessionUser,
  SiswaIdentitas,
} from '../types';
import {ConfirmDialog} from './ConfirmDialog';
import {RaporPrintSheets, type RaporPrintSections} from './RaporPrintSheets';
import {useToast} from './ToastProvider';

interface Props {
  user: SessionUser;
  pengaturan?: PengaturanData;
  initialKelas?: string;
  initialPageMode?: 'isian' | 'cetak';
  onPageModeChange?: (mode: 'isian' | 'cetak') => void;
  onUnsavedChange?: (dirty: boolean) => void;
}

type RaporPageMode = 'isian' | 'cetak';
type RaporSubTab = 'profil' | 'program_ekskul' | 'absensi_catatan';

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
  kanvasKelas: string;
  kanvasPredikat: string;
  kanvasKeterangan: string;
  ekskul: EkskulFormRow[];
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

  return {
    profil,
    utamaProgram:
      utama?.program === 'Kitab Kuning' || utama?.program === 'Tahfizh'
        ? utama.program
        : '',
    utamaKelas: utama?.kelas_program || '',
    utamaPredikat: utama?.predikat || '',
    utamaKeterangan: utama?.keterangan || '',
    kanvasKelas: kanvas?.kelas_program || '',
    kanvasPredikat: kanvas?.predikat || '',
    kanvasKeterangan: kanvas?.keterangan || '',
    ekskul: ekskulRows,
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

export function RaporWaliView({
  user,
  pengaturan: pengaturanProp,
  initialKelas,
  initialPageMode = 'isian',
  onPageModeChange,
  onUnsavedChange,
}: Props) {
  const toast = useToast();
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

  const [pageMode, setPageMode] = useState<RaporPageMode>(initialPageMode);
  const [subTab, setSubTab] = useState<RaporSubTab>('profil');
  const [selectedSiswaId, setSelectedSiswaId] = useState<string>('');
  const [draft, setDraft] = useState<StudentDraft>(() => buildStudentDraft('', null));
  const [dirty, setDirty] = useState(false);
  const [savingStudent, setSavingStudent] = useState(false);

  const [batchRows, setBatchRows] = useState<Record<string, BatchCatatanRow>>({});
  const [savingBatch, setSavingBatch] = useState(false);
  const [cetakData, setCetakData] = useState<RaporCetakDataResponse | null>(null);
  const [loadingCetak, setLoadingCetak] = useState(false);
  const [cetakError, setCetakError] = useState('');
  const [printPreviewStudentIds, setPrintPreviewStudentIds] = useState<string[] | null>(null);
  const [printSections, setPrintSections] = useState<RaporPrintSections>({
    cover: true,
    identitas: true,
    rapor: true,
  });
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const effectivePengaturan = data?.pengaturan || pengaturanProp;
  const hasMonitoringAll =
    user.role === 'admin' || hasPermission(user, effectivePengaturan, 'monitoring.kelengkapan_all');
  const activeKelasName = data?.kelas || selectedKelas || user.kelas_wali || '';
  const canIsiRapor =
    hasPermission(user, effectivePengaturan, 'rapor.isi_non_mapel') &&
    (hasMonitoringAll || (Boolean(user.kelas_wali) && user.kelas_wali === activeKelasName));
  const canCetakRapor = hasPermission(user, effectivePengaturan, 'rapor.cetak');
  const readOnly = !canIsiRapor;

  useEffect(() => {
    const nextMode = !canCetakRapor && initialPageMode === 'cetak' ? 'isian' : initialPageMode;
    setPageMode(nextMode);
  }, [initialPageMode, canCetakRapor]);

  useEffect(() => {
    setPrintPreviewStudentIds(null);
    setCetakData(null);
    setCetakError('');
  }, [data?.kelas]);

  const loadCetakData = useCallback(async (kelasName: string, force = false) => {
    if (!kelasName) return null;
    setLoadingCetak(true);
    setCetakError('');
    try {
      const url = `/api/rapor/cetak-data?kelas=${encodeURIComponent(kelasName)}`;
      const res = await apiFetchCached<RaporCetakDataResponse>(url, {
        force,
        onRevalidated: (fresh) => setCetakData(fresh),
      });
      setCetakData(res);
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat data nilai & capaian cetak rapor.';
      setCetakError(msg);
      return null;
    } finally {
      setLoadingCetak(false);
    }
  }, []);

  useEffect(() => {
    if (pageMode === 'cetak' && canCetakRapor && data?.kelas) {
      void loadCetakData(data.kelas, true);
    }
  }, [pageMode, canCetakRapor, data?.kelas, loadCetakData]);

  const savedCatatanById = useMemo(
    () => new Map((data?.catatan || []).map((c) => [c.siswa_id, c])),
    [data?.catatan]
  );

  const changedBatchRows = useMemo(() => {
    const result: BatchCatatanRow[] = [];
    for (const s of data?.students || []) {
      const row = batchRows[s.id];
      if (!row) continue;
      const prev = savedCatatanById.get(s.id);
      const prevSakit = prev?.sakit ?? 0;
      const prevIzin = prev?.izin ?? 0;
      const prevAlpha = prev?.tanpa_keterangan ?? 0;
      const prevCatatan = (prev?.catatan_wali || '').trim();
      if (
        row.sakit !== prevSakit ||
        row.izin !== prevIzin ||
        row.tanpa_keterangan !== prevAlpha ||
        row.catatan_wali.trim() !== prevCatatan
      ) {
        result.push(row);
      }
    }
    return result;
  }, [data?.students, batchRows, savedCatatanById]);

  const batchDirty = changedBatchRows.length > 0;

  const hasUnsavedRef = useRef(false);
  useEffect(() => {
    const isDirty = (dirty || batchDirty) && !readOnly;
    hasUnsavedRef.current = isDirty;
    onUnsavedChange?.(isDirty);
  }, [dirty, batchDirty, readOnly, onUnsavedChange]);

  useEffect(() => {
    return () => {
      onUnsavedChange?.(false);
    };
  }, [onUnsavedChange]);

  const applyBundle = useCallback(
    (bundle: RaporKelasResponse, preserveSelection = true) => {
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
    },
    [selectedKelas]
  );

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
        if (!active || hasUnsavedRef.current) return;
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

  useEffect(() => {
    if (!selectedSiswaId || !data) return;
    setDraft(buildStudentDraft(selectedSiswaId, data));
    setDirty(false);
  }, [selectedSiswaId, data]);

  const students = data?.students || [];
  const selectedIndex = students.findIndex((s) => s.id === selectedSiswaId);
  const currentStudent = selectedIndex >= 0 ? students[selectedIndex] : null;
  const templateMassalAktif = Boolean(data?.pengaturan?.template_massal_aktif);

  const programKelasOptions = useMemo(() => {
    const kitab: string[] = [];
    const tahfizh: string[] = [];
    const kanvas: string[] = [];
    for (const pk of data?.program_kelas || []) {
      if (!pk.aktif) continue;
      if (pk.program === 'Kitab Kuning') kitab.push(pk.nama);
      else if (pk.program === 'Tahfizh') tahfizh.push(pk.nama);
      else if (pk.program === 'KANVAS') kanvas.push(pk.nama);
    }
    return {kitab, tahfizh, kanvas};
  }, [data?.program_kelas]);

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

    const progBySiswa = new Map<string, {utama?: RaporProgramItem; kanvas?: RaporProgramItem}>();
    for (const pr of data.program_unggulan) {
      const entry = progBySiswa.get(pr.siswa_id) || {};
      if (pr.kategori === 'utama') entry.utama = pr;
      if (pr.kategori === 'kanvas') entry.kanvas = pr;
      progBySiswa.set(pr.siswa_id, entry);
    }

    const ekskulCountBySiswa = new Map<string, number>();
    for (const e of data.ekskul) {
      ekskulCountBySiswa.set(e.siswa_id, (ekskulCountBySiswa.get(e.siswa_id) || 0) + 1);
    }

    const catatanSet = new Set<string>();
    for (const c of data.catatan) {
      if (c.catatan_wali.trim()) {
        catatanSet.add(c.siswa_id);
      }
    }

    const konversiSource = data.program_konversi_source || null;

    for (const s of data.students) {
      const progEntry = progBySiswa.get(s.id);
      const effectiveUtamaPredikat = konversiSource
        ? konversiSource.by_siswa[s.id]?.predikat || ''
        : progEntry?.utama?.predikat || '';
      const hasUtamaOk = Boolean(
        progEntry?.utama &&
          (progEntry.utama.program === 'Kitab Kuning' || progEntry.utama.program === 'Tahfizh') &&
          progEntry.utama.kelas_program.trim() &&
          effectiveUtamaPredikat.trim()
      );
      const hasKanvasOk = Boolean(
        progEntry?.kanvas &&
          progEntry.kanvas.kelas_program.trim() &&
          progEntry.kanvas.predikat.trim()
      );
      map.set(s.id, {
        profilCount: profilCountBySiswa.get(s.id) || 0,
        hasProgram: hasUtamaOk && hasKanvasOk,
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

  const academicProgressInfo = useMemo(() => {
    if (!cetakData || cetakData.kelas !== data?.kelas) {
      return {totalMapel: 0, filledBySiswa: new Map<string, number>(), loaded: false};
    }
    const academicMapels = cetakData.excluded_konversi_mapel_id
      ? cetakData.mapel_list.filter((m) => m.id !== cetakData.excluded_konversi_mapel_id)
      : cetakData.mapel_list;
    const academicIds = new Set(academicMapels.map((m) => m.id));
    const filledBySiswa = new Map<string, number>();
    for (const n of cetakData.nilai) {
      if (!academicIds.has(n.mapel_id)) continue;
      if (n.nilai_akhir !== null) {
        filledBySiswa.set(n.siswa_id, (filledBySiswa.get(n.siswa_id) || 0) + 1);
      }
    }
    return {totalMapel: academicMapels.length, filledBySiswa, loaded: true};
  }, [cetakData, data?.kelas]);

  const previewStudents = useMemo(() => {
    if (!printPreviewStudentIds || !data?.students) return null;
    const idSet = new Set(printPreviewStudentIds);
    return data.students.filter((s) => idSet.has(s.id));
  }, [printPreviewStudentIds, data?.students]);

  const updateDraft = (updater: (prev: StudentDraft) => StudentDraft) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
  };

  const applyAllProfilTemplate = (overwriteFilled: boolean) => {
    if (!templateMassalAktif) return;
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
    if (!templateMassalAktif) return;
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
    if (!currentStudent || readOnly || subTab === 'absensi_catatan') return false;

    if (
      subTab === 'program_ekskul' &&
      !draft.utamaProgram &&
      (draft.utamaKelas.trim() || draft.utamaPredikat.trim() || draft.utamaKeterangan.trim())
    ) {
      toast.error('Pilih Program Utama (Kitab Kuning atau Tahfizh) pada Baris 1 terlebih dahulu.');
      return false;
    }

    setSavingStudent(true);
    try {
      const konversiLockedPredikat =
        data?.program_konversi_source
          ? data.program_konversi_source.by_siswa[currentStudent.id]?.predikat || ''
          : null;

      const mentorsMap = data?.kanvas_mentors_by_kelas || {};
      const savedKanvasKelas = (currentKanvasSavedRow?.kelas_program || '').trim().toLowerCase();
      const draftKanvasKelas = draft.kanvasKelas.trim().toLowerCase();
      const hasMentoredSaved = Object.entries(mentorsMap).some(
        ([kName, names]) => kName.trim().toLowerCase() === savedKanvasKelas && names.length > 0
      );
      const hasMentoredDraft = Object.entries(mentorsMap).some(
        ([kName, names]) => kName.trim().toLowerCase() === draftKanvasKelas && names.length > 0
      );
      const kanvasLockedByMentor =
        user.role !== 'admin' && (hasMentoredSaved || hasMentoredDraft);

      const payload =
        subTab === 'profil'
          ? {
              profil_lulusan: draft.profil.map((p) => ({
                dimensi_kode: p.dimensi_kode,
                predikat: p.predikat,
                deskripsi: p.deskripsi,
              })),
            }
          : {
              program_unggulan: {
                utama: draft.utamaProgram
                  ? {
                      program: draft.utamaProgram,
                      kelas_program: draft.utamaKelas,
                      predikat:
                        konversiLockedPredikat !== null
                          ? konversiLockedPredikat
                          : draft.utamaPredikat,
                      keterangan: draft.utamaKeterangan,
                    }
                  : null,
                ...(kanvasLockedByMentor
                  ? {}
                  : {
                      kanvas:
                        draft.kanvasKelas.trim() ||
                        draft.kanvasPredikat.trim() ||
                        draft.kanvasKeterangan.trim()
                          ? {
                              kelas_program: draft.kanvasKelas,
                              predikat: draft.kanvasPredikat,
                              keterangan: draft.kanvasKeterangan,
                            }
                          : null,
                    }),
              },
              ekskul: draft.ekskul.filter((e) => e.nama_ekskul.trim().length > 0),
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
        return {
          ...prev,
          ...(subTab === 'profil'
            ? {
                profil_lulusan: [
                  ...prev.profil_lulusan.filter((p) => p.siswa_id !== currentStudent.id),
                  ...saved.profil_lulusan,
                ],
              }
            : {
                program_unggulan: [
                  ...prev.program_unggulan.filter((p) => p.siswa_id !== currentStudent.id),
                  ...saved.program_unggulan,
                ],
                ekskul: [
                  ...prev.ekskul.filter((e) => e.siswa_id !== currentStudent.id),
                  ...saved.ekskul,
                ],
              }),
        };
      });

      setDirty(false);
      toast.success(
        subTab === 'profil'
          ? `Dimensi Profil ${currentStudent.nama} disimpan.`
          : `Program & Ekskul ${currentStudent.nama} disimpan.`
      );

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

  const currentKanvasSavedRow = useMemo(() => {
    if (!currentStudent || !data) return null;
    return (
      data.program_unggulan.find(
        (p) => p.siswa_id === currentStudent.id && p.kategori === 'kanvas'
      ) || null
    );
  }, [currentStudent, data]);

  const savedKanvasMentors = useMemo(() => {
    const map = data?.kanvas_mentors_by_kelas || {};
    const target = (currentKanvasSavedRow?.kelas_program || '').trim().toLowerCase();
    if (!target) return [];
    const found = Object.entries(map).find(([k]) => k.trim().toLowerCase() === target);
    return found ? found[1] : [];
  }, [data?.kanvas_mentors_by_kelas, currentKanvasSavedRow?.kelas_program]);

  const currentKanvasMentors = useMemo(() => {
    if (savedKanvasMentors.length > 0) return savedKanvasMentors;
    const map = data?.kanvas_mentors_by_kelas || {};
    const target = draft.kanvasKelas.trim().toLowerCase();
    if (!target) return [];
    const found = Object.entries(map).find(([k]) => k.trim().toLowerCase() === target);
    return found ? found[1] : [];
  }, [savedKanvasMentors, data?.kanvas_mentors_by_kelas, draft.kanvasKelas]);

  const handleSelectStudent = (nextId: string) => {
    if (nextId === selectedSiswaId) return;
    if (dirty && !readOnly) {
      setConfirmState({
        title: 'Perubahan Siswa Belum Disimpan',
        message:
          'Ada perubahan isian rapor siswa ini yang belum disimpan. Batalkan untuk tetap mengedit, atau buang perubahan dan pindah ke siswa lain.',
        confirmLabel: 'Buang & Pindah Siswa',
        onConfirm: () => {
          setConfirmState(null);
          setSelectedSiswaId(nextId);
        },
      });
      return;
    }
    setSelectedSiswaId(nextId);
  };

  const resetUnsavedDrafts = () => {
    if (selectedSiswaId && data) {
      setDraft(buildStudentDraft(selectedSiswaId, data));
      setDirty(false);
    }
    if (data) {
      setBatchRows(buildBatchMap(data.students, data.catatan));
    }
  };

  const handleSwitchPageMode = (nextMode: RaporPageMode) => {
    if (nextMode === pageMode) return;
    if ((dirty || batchDirty) && !readOnly) {
      setConfirmState({
        title: 'Perubahan Belum Disimpan',
        message:
          'Ada perubahan isian rapor yang belum disimpan. Batalkan untuk kembali menyimpan, atau buang perubahan dan pindah sub-tab.',
        confirmLabel: 'Buang & Pindah',
        onConfirm: () => {
          setConfirmState(null);
          resetUnsavedDrafts();
          setPageMode(nextMode);
          onPageModeChange?.(nextMode);
        },
      });
      return;
    }
    setPageMode(nextMode);
    onPageModeChange?.(nextMode);
  };

  const handleSwitchSubTab = (nextTab: RaporSubTab) => {
    if (nextTab === subTab) return;
    if ((dirty || batchDirty) && !readOnly) {
      setConfirmState({
        title: 'Perubahan Tab Belum Disimpan',
        message:
          'Ada perubahan yang belum disimpan di tab ini. Batalkan untuk kembali menyimpan, atau buang perubahan dan pindah tab.',
        confirmLabel: 'Buang & Pindah Tab',
        onConfirm: () => {
          setConfirmState(null);
          resetUnsavedDrafts();
          setSubTab(nextTab);
        },
      });
      return;
    }
    setSubTab(nextTab);
  };

  const handleOpenStudentProfil = (siswaId: string) => {
    if ((dirty || batchDirty) && !readOnly) {
      setConfirmState({
        title: 'Perubahan Absensi & Catatan Belum Disimpan',
        message:
          'Ada perubahan absensi atau catatan kelas yang belum disimpan. Batalkan untuk kembali menyimpan, atau buang perubahan dan buka profil siswa.',
        confirmLabel: 'Buang & Buka Profil',
        onConfirm: () => {
          setConfirmState(null);
          resetUnsavedDrafts();
          setPageMode('isian');
          onPageModeChange?.('isian');
          setSelectedSiswaId(siswaId);
          setSubTab('profil');
        },
      });
      return;
    }
    setPageMode('isian');
    onPageModeChange?.('isian');
    setSelectedSiswaId(siswaId);
    setSubTab('profil');
  };

  const handleSelectKelas = (nextKelas: string) => {
    if (nextKelas === selectedKelas) return;
    if ((dirty || batchDirty) && !readOnly) {
      setConfirmState({
        title: 'Perubahan Belum Disimpan',
        message:
          'Ada perubahan rapor yang belum disimpan di kelas ini. Batalkan untuk tetap mengedit, atau buang perubahan dan pindah kelas.',
        confirmLabel: 'Buang & Pindah Kelas',
        onConfirm: () => {
          setConfirmState(null);
          setDirty(false);
          setSelectedKelas(nextKelas);
        },
      });
      return;
    }
    setSelectedKelas(nextKelas);
  };

  const handleSaveBatch = async () => {
    if (!data?.kelas || readOnly) return;
    if (changedBatchRows.length === 0) {
      toast.info('Tidak ada perubahan absensi atau catatan untuk disimpan.');
      return;
    }
    setSavingBatch(true);
    try {
      const res = await apiFetch<{saved: number}>('/api/rapor/kelas/batch-catatan', {
        method: 'POST',
        body: JSON.stringify({kelas: data.kelas, rows: changedBatchRows}),
      });
      setData((prev) => {
        if (!prev) return prev;
        const merged = new Map(prev.catatan.map((c) => [c.siswa_id, c]));
        for (const r of changedBatchRows) {
          merged.set(r.siswa_id, {
            siswa_id: r.siswa_id,
            sakit: r.sakit,
            izin: r.izin,
            tanpa_keterangan: r.tanpa_keterangan,
            catatan_wali: r.catatan_wali.trim(),
          });
        }
        return {...prev, catatan: Array.from(merged.values())};
      });
      toast.success(`Absensi & catatan wali untuk ${res.saved} siswa yang diubah berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data kelas.');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleFillEmptySampleCatatan = () => {
    if (!templateMassalAktif || readOnly) return;
    const sample =
      'Pertahankan semangat belajar, kedisiplinan, dan akhlak baik di sekolah maupun di rumah.';
    let updatedCount = 0;
    setBatchRows((prev) => {
      const next = {...prev};
      for (const s of students) {
        const cur = next[s.id] || {
          siswa_id: s.id,
          sakit: 0,
          izin: 0,
          tanpa_keterangan: 0,
          catatan_wali: '',
        };
        if (!cur.catatan_wali.trim()) {
          next[s.id] = {...cur, catatan_wali: sample};
          updatedCount++;
        }
      }
      return next;
    });
    if (updatedCount > 0) {
      toast.info(`Contoh catatan diterapkan ke ${updatedCount} siswa yang masih kosong.`);
    } else {
      toast.info('Semua siswa sudah memiliki catatan wali.');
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
  const activeUtamaClassOptions =
    draft.utamaProgram === 'Kitab Kuning'
      ? programKelasOptions.kitab
      : draft.utamaProgram === 'Tahfizh'
        ? programKelasOptions.tahfizh
        : [];
  const activeKanvasClassOptions = programKelasOptions.kanvas;
  const konversiSource = data.program_konversi_source || null;
  const currentKonversiInfo =
    konversiSource && currentStudent ? konversiSource.by_siswa[currentStudent.id] || null : null;
  const isKanvasLockedByMentor = user.role !== 'admin' && savedKanvasMentors.length > 0;

  const hasAnySectionChecked =
    printSections.cover || printSections.identitas || printSections.rapor;

  const handleOpenPrintPreview = async (targetIds: string[]) => {
    if (!hasAnySectionChecked) {
      toast.info('Pilih minimal satu bagian cetakan (Cover, Identitas, atau Rapor A–G).');
      return;
    }
    if (!data?.kelas) return;
    const loaded = await loadCetakData(data.kelas, true);
    if (!loaded) {
      toast.error('Data nilai rapor belum dapat dimuat untuk pratinjau cetak.');
      return;
    }
    setPrintPreviewStudentIds(targetIds);
  };

  return (
    <div className="space-y-4 sm:space-y-5 print:space-y-0">
      {/* Header Toolbar + Page Sub-Tabs (Isian Rapor / Cetak Rapor) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-2xl font-bold text-slate-900">
              Rapor Siswa {data.kelas ? `— Kelas ${data.kelas}` : ''}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>{classSummary.total} siswa aktif</span>
              <span aria-hidden="true">·</span>
              <span>Dimensi Profil 8/8: {classSummary.profilComplete}/{classSummary.total}</span>
              <span aria-hidden="true">·</span>
              <span>Program Unggulan: {classSummary.programCount}/{classSummary.total}</span>
              <span aria-hidden="true">·</span>
              <span>Absensi &amp; Catatan: {classSummary.catatanCount}/{classSummary.total}</span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto shrink-0">
            {canSwitchKelas && (
              <select
                value={data.kelas}
                onChange={(e) => handleSelectKelas(e.target.value)}
                aria-label="Pilih Kelas"
                className="w-full sm:w-auto min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {data.accessible_kelas.map((k) => (
                  <option key={k.id} value={k.nama}>
                    Kelas {k.nama}
                  </option>
                ))}
              </select>
            )}

            {canCetakRapor && (
              <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                {(
                  [
                    {id: 'isian', label: 'Isian Rapor', icon: FileText},
                    {id: 'cetak', label: 'Cetak Rapor', icon: Printer},
                  ] as const
                ).map((mode) => {
                  const Icon = mode.icon;
                  const active = pageMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => handleSwitchPageMode(mode.id)}
                      className={`min-h-[38px] sm:min-h-[36px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white text-teal-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-teal-700' : 'text-slate-500'}`} />
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {pageMode === 'isian' && (
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <div className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  {id: 'profil', label: 'Dimensi Profil'},
                  {id: 'program_ekskul', label: 'Program & Ekskul'},
                  {id: 'absensi_catatan', label: 'Absensi & Catatan'},
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSwitchSubTab(t.id)}
                  className={`min-h-[38px] sm:min-h-[34px] px-1.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-sm font-semibold leading-tight transition-colors inline-flex items-center justify-center text-center cursor-pointer ${
                    subTab === t.id
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {data.migration_required && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Migrasi tabel rapor diperlukan di Supabase:</span>{' '}
              Jalankan file <code className="font-mono bg-amber-100 px-1 rounded">supabase/migrations/20261208_rapor_fase1_fase3.sql</code> di SQL Editor Supabase agar data Profil Lulusan, Program Unggulan, Ekstrakurikuler, dan Absensi dapat disimpan.
            </div>
          </div>
        )}

        {user.role === 'admin' && !data.pengaturan.menu_rapor_aktif && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Mode Persiapan Admin:</span> Menu Rapor saat ini masih dinonaktifkan untuk Wali Kelas &amp; Panitia agar tetap fokus input nilai. Anda tetap dapat mengisi atau menguji data rapor dari sini.
          </div>
        )}

        {readOnly && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Mode <span className="font-semibold text-slate-800">Hanya-Baca</span>. Anda dapat memantau{canCetakRapor ? ' atau mencetak' : ''} data rapor ini, namun izin ubah isian non-mapel belum diaktifkan untuk akun Anda.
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
            Tambahkan atau impor data siswa melalui menu Admin &rarr; Master Akademik &rarr; Data Siswa terlebih dahulu.
          </p>
        </div>
      ) : pageMode === 'cetak' && canCetakRapor ? (
        /* PAGE MODE: CETAK RAPOR (KESIAPAN & CETAK A4 PER SISWA / PER KELAS) */
        previewStudents && cetakData ? (
          <div className="space-y-4 print:space-y-0">
            <div className="sticky top-16 z-20 bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3 print:hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPrintPreviewStudentIds(null)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Kembali</span>
                  </button>
                  <div className="min-w-0">
                    <div className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                      {previewStudents.length === 1
                        ? `Pratinjau Rapor A4 — ${previewStudents[0].nama}`
                        : `Pratinjau Cetak Kelas ${data.kelas} (${previewStudents.length} Siswa)`}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Gunakan ukuran kertas A4 Portrait saat mencetak atau menyimpan PDF.
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!hasAnySectionChecked}
                  onClick={() => window.print()}
                  className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak / Simpan PDF</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-slate-100 text-xs text-slate-700">
                <span className="font-semibold text-slate-500">Bagian Dicetak:</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printSections.cover}
                    onChange={(e) =>
                      setPrintSections((prev) => ({...prev, cover: e.target.checked}))
                    }
                    className="w-4 h-4 accent-teal-700"
                  />
                  <span>Cover Rapor</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printSections.identitas}
                    onChange={(e) =>
                      setPrintSections((prev) => ({...prev, identitas: e.target.checked}))
                    }
                    className="w-4 h-4 accent-teal-700"
                  />
                  <span>Identitas Siswa (Hal. 1)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printSections.rapor}
                    onChange={(e) =>
                      setPrintSections((prev) => ({...prev, rapor: e.target.checked}))
                    }
                    className="w-4 h-4 accent-teal-700"
                  />
                  <span>Rapor Nilai &amp; Capaian (A–G)</span>
                </label>
              </div>
            </div>

            {!hasAnySectionChecked ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500 print:hidden">
                Centang minimal satu bagian cetakan di atas untuk menampilkan pratinjau A4.
              </div>
            ) : (
              <div className="bg-slate-200/70 p-2.5 sm:p-6 rounded-2xl overflow-x-auto print:bg-white print:p-0 print:rounded-none print:overflow-visible">
                <RaporPrintSheets
                  students={previewStudents}
                  raporData={data}
                  cetakData={cetakData}
                  dimensiMeta={DIMENSI_PROFIL_LULUSAN}
                  sections={printSections}
                />
              </div>
            )}
          </div>
        ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">
                Siap Cetak Penuh
              </div>
              <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-teal-700 tabular-nums">
                {
                  students.filter((s) => {
                    const p = studentProgressMap.get(s.id);
                    const nilaiOk =
                      !academicProgressInfo.loaded ||
                      academicProgressInfo.totalMapel === 0 ||
                      (academicProgressInfo.filledBySiswa.get(s.id) || 0) ===
                        academicProgressInfo.totalMapel;
                    return Boolean(p && p.profilCount === 8 && p.hasProgram && p.hasCatatan && nilaiOk);
                  }).length
                }
                <span className="text-sm font-normal text-slate-400">/{students.length}</span>
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500">
                Nilai mapel, profil, program &amp; catatan lengkap
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">
                Identitas Siswa Lengkap
              </div>
              <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {students.filter((s) => Boolean((s.nisn || '').trim() || (s.nis || '').trim())).length}
                <span className="text-sm font-normal text-slate-400">/{students.length}</span>
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500">
                Memiliki NIS / NISN terdaftar
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">
                Semester &amp; Tahun Ajaran
              </div>
              <div className="mt-1 text-sm sm:text-base font-bold text-slate-900 truncate">
                {data.pengaturan.semester || 'Ganjil'} · {data.pengaturan.tahun_ajaran || '2026/2027'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 truncate">
                Tgl Rapor:{' '}
                {formatTanggalIndo(data.pengaturan.tanggal_rapor) ||
                  data.pengaturan.tanggal_rapor ||
                  '—'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">
                Penandatangan Sekolah
              </div>
              <div className="mt-1 text-xs sm:text-sm font-bold text-slate-900 truncate">
                {data.pengaturan.nama_kepsek || 'Belum diatur'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 truncate">
                Wali:{' '}
                {loadingCetak && !cetakData
                  ? 'Memuat...'
                  : cetakData?.wali_kelas?.nama || 'Belum dipetakan'}{' '}
                · {data.pengaturan.kota_ttd || 'Kraksaan'}
              </div>
            </div>
          </div>

          {cetakError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 flex items-center justify-between gap-2">
              <span>{cetakError}</span>
              <button
                type="button"
                onClick={() => void loadCetakData(data.kelas, true)}
                className="text-xs font-semibold underline shrink-0 cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Print Configuration & Batch Action Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Cetak Rapor A4 / PDF — Kelas {data.kelas}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih bagian dokumen yang ingin dicetak, lalu pratinjau seluruh kelas atau per siswa.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => handleSwitchPageMode('isian')}
                  className="w-full sm:w-auto min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>Kembali ke Isian</span>
                </button>
                <button
                  type="button"
                  disabled={loadingCetak || !hasAnySectionChecked || students.length === 0}
                  onClick={() => void handleOpenPrintPreview(students.map((s) => s.id))}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>
                    {loadingCetak
                      ? 'Memuat Data Cetak...'
                      : `Pratinjau & Cetak Semua (${students.length} Siswa)`}
                  </span>
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-700">
              <span className="text-xs font-semibold text-slate-500">Komponen Cetakan:</span>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printSections.cover}
                  onChange={(e) =>
                    setPrintSections((prev) => ({...prev, cover: e.target.checked}))
                  }
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Cover Rapor</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printSections.identitas}
                  onChange={(e) =>
                    setPrintSections((prev) => ({...prev, identitas: e.target.checked}))
                  }
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Identitas Peserta Didik (Hal. 1)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printSections.rapor}
                  onChange={(e) =>
                    setPrintSections((prev) => ({...prev, rapor: e.target.checked}))
                  }
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Rapor Nilai &amp; Capaian (A–G)</span>
              </label>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Daftar Siswa &amp; Kesiapan Cetak
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Anda tetap dapat mencetak rapor per siswa meskipun sebagian isian belum lengkap.
              </p>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {students.map((s, idx) => {
                const p = studentProgressMap.get(s.id);
                const nilaiFilled = academicProgressInfo.filledBySiswa.get(s.id) || 0;
                const totalMapel = academicProgressInfo.totalMapel;
                const nilaiOk = !academicProgressInfo.loaded || totalMapel === 0 || nilaiFilled === totalMapel;
                const ready = Boolean(p && p.profilCount === 8 && p.hasProgram && p.hasCatatan && nilaiOk);
                return (
                  <div key={s.id} className="p-3.5 flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        <span className="font-mono text-xs text-slate-400 mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {s.nama}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-600">
                        {academicProgressInfo.loaded && (
                          <>
                            <span>Mapel {nilaiFilled}/{totalMapel}</span>
                            <span>·</span>
                          </>
                        )}
                        <span>Profil {p?.profilCount ?? 0}/8</span>
                        <span>·</span>
                        <span>{p?.hasProgram ? 'Program OK' : 'Program —'}</span>
                        <span>·</span>
                        <span>{p?.hasCatatan ? 'Catatan OK' : 'Catatan —'}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!ready && (
                        <button
                          type="button"
                          onClick={() => handleOpenStudentProfil(s.id)}
                          className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold border border-amber-200 bg-amber-50 text-amber-800 cursor-pointer"
                        >
                          {readOnly ? 'Lihat' : 'Lengkapi'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={loadingCetak || !hasAnySectionChecked}
                        onClick={() => void handleOpenPrintPreview([s.id])}
                        className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Cetak</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3 w-12 text-center">No</th>
                    <th className="py-2.5 px-3">Nama Siswa</th>
                    <th className="py-2.5 px-3">NIS / NISN</th>
                    <th className="py-2.5 px-3 text-center">Nilai Mapel</th>
                    <th className="py-2.5 px-3 text-center">Profil Lulusan</th>
                    <th className="py-2.5 px-3 text-center">Program Unggulan</th>
                    <th className="py-2.5 px-3 text-center">Ekskul</th>
                    <th className="py-2.5 px-3 text-center">Catatan Wali</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-4 text-right">Cetak A4</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {students.map((s, idx) => {
                    const p = studentProgressMap.get(s.id);
                    const nilaiFilled = academicProgressInfo.filledBySiswa.get(s.id) || 0;
                    const totalMapel = academicProgressInfo.totalMapel;
                    const nilaiOk = !academicProgressInfo.loaded || totalMapel === 0 || nilaiFilled === totalMapel;
                    const ready = Boolean(p && p.profilCount === 8 && p.hasProgram && p.hasCatatan && nilaiOk);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-center font-mono text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{s.nama}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500 tabular-nums">
                          {s.nis || s.nisn ? [s.nis, s.nisn].filter(Boolean).join(' / ') : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                          {academicProgressInfo.loaded ? (
                            <span
                              className={
                                totalMapel > 0 && nilaiFilled === totalMapel
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-amber-700'
                              }
                            >
                              {nilaiFilled}/{totalMapel}
                            </span>
                          ) : (
                            <span className="text-slate-400">...</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                          <span
                            className={
                              p?.profilCount === 8
                                ? 'text-emerald-700 font-semibold'
                                : 'text-amber-700'
                            }
                          >
                            {p?.profilCount ?? 0}/8
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={
                              p?.hasProgram ? 'text-emerald-700 font-semibold' : 'text-amber-700'
                            }
                          >
                            {p?.hasProgram ? 'Lengkap' : 'Belum'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-600">
                          {p?.ekskulCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={
                              p?.hasCatatan ? 'text-emerald-700 font-semibold' : 'text-amber-700'
                            }
                          >
                            {p?.hasCatatan ? 'Terisi' : 'Kosong'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {ready ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4" />
                              Siap
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenStudentProfil(s.id)}
                              className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
                            >
                              {readOnly ? 'Lihat' : 'Lengkapi'}
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            disabled={loadingCetak || !hasAnySectionChecked}
                            onClick={() => void handleOpenPrintPreview([s.id])}
                            className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg border border-teal-700 text-teal-800 hover:bg-teal-50 disabled:opacity-50 text-xs font-semibold cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Pratinjau / Cetak</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
        )
      ) : subTab === 'absensi_catatan' ? (
        /* SUB-TAB 3: ABSENSI & CATATAN WALI KELAS (PER KELAS) */
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ClipboardCheck className="w-4 h-4 text-teal-700 shrink-0 mt-1" />
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Ketidakhadiran dan Catatan Wali Kelas
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Isi jumlah hari ketidakhadiran dan catatan pembinaan untuk seluruh siswa di kelas sekaligus.
                </p>
              </div>
            </div>

            {!readOnly && (
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                {templateMassalAktif && (
                  <button
                    type="button"
                    onClick={handleFillEmptySampleCatatan}
                    className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-teal-700" />
                    <span>Isi Contoh Catatan (Kosong)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSaveBatch}
                  disabled={savingBatch}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {savingBatch
                      ? 'Menyimpan...'
                      : batchDirty
                        ? `Simpan Perubahan (${changedBatchRows.length} Siswa)*`
                        : 'Simpan Absensi & Catatan'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Mobile Cards (< md) for Absensi & Catatan */}
          <div className="md:hidden divide-y divide-slate-200">
            {students.map((s, idx) => {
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
              };

              return (
                <div key={s.id} className="p-3.5 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => handleOpenStudentProfil(s.id)}
                        className="text-left font-semibold text-sm text-teal-800 hover:underline cursor-pointer"
                      >
                        <span className="text-slate-400 font-mono text-xs mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {s.nama}
                      </button>
                      {s.nisn && (
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          NISN {s.nisn}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-medium text-slate-600 mb-1">
                        Sakit
                      </label>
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
                        className="w-full min-h-[38px] px-2 rounded-lg border border-slate-200 text-center text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-slate-600 mb-1">
                        Izin
                      </label>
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
                        className="w-full min-h-[38px] px-2 rounded-lg border border-slate-200 text-center text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-slate-600 mb-1">
                        Alpha
                      </label>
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
                        className="w-full min-h-[38px] px-2 rounded-lg border border-slate-200 text-center text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-medium text-slate-600 mb-1">
                      Catatan Wali Kelas
                    </label>
                    <textarea
                      rows={2}
                      disabled={readOnly}
                      value={row.catatan_wali}
                      onChange={(e) => updateRow({catatan_wali: e.target.value})}
                      placeholder="Tulis catatan perkembangan siswa..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-2.5 w-10 text-center">No</th>
                  <th className="py-2.5 px-3 min-w-[160px]">Nama Siswa</th>
                  <th className="py-2.5 px-1.5 w-16 text-center">Sakit</th>
                  <th className="py-2.5 px-1.5 w-16 text-center">Izin</th>
                  <th className="py-2.5 px-1.5 w-16 text-center">Alpha</th>
                  <th className="py-2.5 px-3 min-w-[340px] sm:min-w-[400px] lg:min-w-[460px]">
                    Catatan Wali Kelas
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {students.map((s, idx) => {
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
                  };

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/80 align-top">
                      <td className="py-2.5 px-2.5 text-center text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleOpenStudentProfil(s.id)}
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
                      <td className="py-2 px-1.5">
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
                          className="w-14 mx-auto block px-1.5 py-1.5 rounded-lg border border-slate-200 text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-1.5">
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
                          className="w-14 mx-auto block px-1.5 py-1.5 rounded-lg border border-slate-200 text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-1.5">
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
                          className="w-14 mx-auto block px-1.5 py-1.5 rounded-lg border border-slate-200 text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <textarea
                          rows={2}
                          disabled={readOnly}
                          value={row.catatan_wali}
                          onChange={(e) => updateRow({catatan_wali: e.target.value})}
                          placeholder="Tulis catatan perkembangan siswa..."
                          className="w-full min-w-[340px] sm:min-w-[400px] lg:min-w-[460px] px-3 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!readOnly && students.length > 0 && (
            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-end gap-2">
              {templateMassalAktif && (
                <button
                  type="button"
                  onClick={handleFillEmptySampleCatatan}
                  className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-teal-700" />
                  <span>Isi Contoh Catatan (Kosong)</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveBatch}
                disabled={savingBatch}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>
                  {savingBatch
                    ? 'Menyimpan...'
                    : batchDirty
                      ? `Simpan Perubahan (${changedBatchRows.length} Siswa)*`
                      : 'Simpan Absensi & Catatan'}
                </span>
              </button>
            </div>
          )}
        </div>
      ) : (
        /* SUB-TAB 1 (DIMENSI PROFIL) & SUB-TAB 2 (PROGRAM & EKSKUL) */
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
                  const suffix =
                    subTab === 'profil'
                      ? `${p?.profilCount ?? 0}/8`
                      : `${p?.hasProgram ? 'Prog OK' : 'Prog —'}`;
                  return (
                    <option key={s.id} value={s.id}>
                      {i + 1}. {s.nama} ({suffix})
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
                const complete =
                  subTab === 'profil'
                    ? Boolean(p && p.profilCount === 8)
                    : Boolean(p && p.hasProgram);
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
                        {subTab === 'profil' ? (
                          <span>Profil {p?.profilCount ?? 0}/8</span>
                        ) : (
                          <>
                            <span>{p?.hasProgram ? 'Program OK' : 'Program —'}</span>
                            <span aria-hidden="true" className="mx-1 text-slate-300">
                              ·
                            </span>
                            <span>Ekskul {p?.ekskulCount ?? 0}</span>
                          </>
                        )}
                      </div>
                    </div>
                    {complete && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Focused Editor */}
          {currentStudent && (
            <div className="lg:col-span-8 xl:col-span-9 space-y-4">
              {/* Student Action Header */}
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
                  <div
                    className={`grid ${
                      selectedIndex < students.length - 1 ? 'grid-cols-2' : 'grid-cols-1'
                    } sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0`}
                  >
                    <button
                      type="button"
                      disabled={savingStudent}
                      onClick={() => void handleSaveStudent(false)}
                      className="w-full sm:w-auto min-h-[40px] px-3 sm:px-4 py-2 rounded-xl border border-teal-700 text-teal-800 hover:bg-teal-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-4 h-4 shrink-0" />
                      <span>
                        {savingStudent
                          ? 'Menyimpan...'
                          : subTab === 'profil'
                            ? dirty
                              ? 'Simpan Profil*'
                              : 'Simpan Profil'
                            : dirty
                              ? 'Simpan Program*'
                              : 'Simpan Program'}
                      </span>
                    </button>
                    {selectedIndex < students.length - 1 && (
                      <button
                        type="button"
                        disabled={savingStudent}
                        onClick={() => void handleSaveStudent(true)}
                        className="w-full sm:w-auto min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <span>Simpan &amp; Lanjut</span>
                        <ChevronRight className="w-4 h-4 shrink-0" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {subTab === 'profil' ? (
                /* SUB-TAB 1: DIMENSI PROFIL LULUSAN (8 DIMENSI) */
                <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div>
                      <h3 className="font-display text-base font-bold text-slate-900">
                        Dimensi Profil Lulusan
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        Terisi {filledProfilInDraft}/8 dimensi profil lulusan · Deskripsi boleh dikosongkan jika cukup memilih predikat.
                      </p>
                    </div>
                    {!readOnly && templateMassalAktif && (
                      <button
                        type="button"
                        onClick={() => applyAllProfilTemplate(false)}
                        className="w-full sm:w-auto min-h-[38px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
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

                            <div className="grid grid-cols-[1fr_auto] sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
                              <select
                                disabled={readOnly}
                                value={row.predikat}
                                onChange={(e) => updateProfilRow({predikat: e.target.value})}
                                aria-label={`Predikat ${meta.nama}`}
                                className="w-full sm:w-auto min-h-[38px] sm:min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                              >
                                <option value="">-- Pilih Predikat --</option>
                                {PROFIL_PREDIKAT_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>

                              {!readOnly && templateMassalAktif && (
                                <button
                                  type="button"
                                  onClick={() => applySingleProfilTemplate(meta.kode)}
                                  title="Isi teks template standar untuk dimensi ini"
                                  className="min-h-[38px] sm:min-h-[36px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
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
                            placeholder={`Capaian / deskripsi perkembangan ${meta.nama.toLowerCase()} (opsional, boleh dikosongkan)...`}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                          />
                        </div>
                      );
                    })}
                  </div>

                  {!readOnly && (
                    <div
                      className={`px-4 sm:px-5 py-3.5 border-t border-slate-200 grid ${
                        selectedIndex < students.length - 1 ? 'grid-cols-2' : 'grid-cols-1'
                      } sm:flex sm:flex-wrap items-center justify-end gap-2`}
                    >
                      <button
                        type="button"
                        disabled={savingStudent}
                        onClick={() => void handleSaveStudent(false)}
                        className="w-full sm:w-auto min-h-[40px] px-3 sm:px-4 py-2 rounded-xl border border-teal-700 text-teal-800 hover:bg-teal-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <Save className="w-4 h-4 shrink-0" />
                        <span>{savingStudent ? 'Menyimpan...' : 'Simpan Profil'}</span>
                      </button>
                      {selectedIndex < students.length - 1 && (
                        <button
                          type="button"
                          disabled={savingStudent}
                          onClick={() => void handleSaveStudent(true)}
                          className="w-full sm:w-auto min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          <span>Simpan &amp; Lanjut</span>
                          <ChevronRight className="w-4 h-4 shrink-0" />
                        </button>
                      )}
                    </div>
                  )}
                </section>
              ) : (
                /* SUB-TAB 2: PROGRAM UNGGULAN (2 BARIS WAJIB) & EKSTRAKURIKULER */
                <div className="space-y-4">
                  {/* PROGRAM UNGGULAN */}
                  <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
                      <h3 className="font-display text-base font-bold text-slate-900">
                        Program Unggulan
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Terdiri dari 2 baris utama yang wajib diisi: pilihan antara Kitab Kuning atau Tahfizh pada Baris 1, serta KANVAS pada Baris 2.
                      </p>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {/* Baris 1: Utama (Kitab Kuning / Tahfizh — wajib pilih salah satu) */}
                      <div className="p-4 sm:px-5 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <Award className="w-4 h-4 text-teal-700 shrink-0" />
                            <span>Baris 1 · Program Utama (Kitab Kuning / Tahfizh)</span>
                          </div>

                          <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto shrink-0">
                            {(['Kitab Kuning', 'Tahfizh'] as const).map((prog) => (
                              <button
                                key={prog}
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    utamaProgram: prog,
                                    utamaKelas:
                                      prev.utamaProgram !== prog ? '' : prev.utamaKelas,
                                  }))
                                }
                                className={`min-h-[34px] sm:min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center justify-center cursor-pointer disabled:cursor-not-allowed ${
                                  draft.utamaProgram === prog
                                    ? 'bg-white text-teal-800 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {prog}
                              </button>
                            ))}
                          </div>
                        </div>

                        {!draft.utamaProgram && (
                          <p className="text-xs text-slate-500">
                            Pilih <strong>Kitab Kuning</strong> atau <strong>Tahfizh</strong> di atas untuk mengisi kelas dan capaian Baris 1.
                          </p>
                        )}

                        {draft.utamaProgram && (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                            <div className="sm:col-span-4">
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Kelas {draft.utamaProgram}
                              </label>
                              {activeUtamaClassOptions.length > 0 ? (
                                <select
                                  disabled={readOnly}
                                  value={draft.utamaKelas}
                                  onChange={(e) =>
                                    updateDraft((prev) => ({...prev, utamaKelas: e.target.value}))
                                  }
                                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                                >
                                  <option value="">-- Pilih Kelas --</option>
                                  {draft.utamaKelas &&
                                    !activeUtamaClassOptions.includes(draft.utamaKelas) && (
                                      <option value={draft.utamaKelas}>{draft.utamaKelas}</option>
                                    )}
                                  {activeUtamaClassOptions.map((cls) => (
                                    <option key={cls} value={cls}>
                                      {cls}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <>
                                  <input
                                    type="text"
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
                                  <p className="mt-1 text-[11px] text-slate-400">
                                    Daftar kelas dapat diatur oleh Admin di menu Program Unggulan.
                                  </p>
                                </>
                              )}
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Predikat {konversiSource ? `(${konversiSource.mapel_nama})` : ''}
                              </label>
                              {konversiSource ? (
                                <div className="space-y-1">
                                  <div className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm flex items-center justify-between gap-2 text-slate-800">
                                    <span
                                      className={`font-semibold truncate ${
                                        currentKonversiInfo?.predikat
                                          ? 'text-teal-900'
                                          : 'text-amber-700 font-normal'
                                      }`}
                                    >
                                      {currentKonversiInfo?.predikat || 'Belum ada nilai'}
                                    </span>
                                    <Lock
                                      className="w-3.5 h-3.5 text-slate-400 shrink-0"
                                      aria-label="Terkunci otomatis"
                                    />
                                  </div>
                                  <p className="text-[11px] text-slate-500 tabular-nums">
                                    {currentKonversiInfo?.nilai !== null &&
                                    currentKonversiInfo?.nilai !== undefined
                                      ? `Nilai ${konversiSource.mapel_nama}: ${currentKonversiInfo.nilai} (otomatis · terkunci)`
                                      : `Menunggu input nilai ${konversiSource.mapel_nama} oleh Admin`}
                                  </p>
                                </div>
                              ) : (
                                <select
                                  disabled={readOnly}
                                  value={draft.utamaPredikat}
                                  onChange={(e) =>
                                    updateDraft((prev) => ({
                                      ...prev,
                                      utamaPredikat: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                                >
                                  <option value="">-- Pilih Predikat --</option>
                                  {PROGRAM_PREDIKAT_OPTIONS.map((p) => (
                                    <option key={p} value={p}>
                                      {p}
                                    </option>
                                  ))}
                                </select>
                              )}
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
                                  updateDraft((prev) => ({
                                    ...prev,
                                    utamaKeterangan: e.target.value,
                                  }))
                                }
                                placeholder="Catatan singkat capaian..."
                                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Baris 2: KANVAS (Wajib / Utama) */}
                      <div className="p-4 sm:px-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <Award className="w-4 h-4 text-teal-700 shrink-0" />
                            <span>Baris 2 · Program KANVAS</span>
                          </div>
                          {currentKanvasMentors.length > 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800">
                              <Lock className="w-3 h-3" />
                              <span>
                                Diisi Mentor ({currentKanvasMentors.join(', ')})
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Wajib diisi</span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                          <div className="sm:col-span-4">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Kelas KANVAS
                            </label>
                            {isKanvasLockedByMentor ? (
                              <div className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm flex items-center justify-between gap-2 text-slate-800">
                                <span className="font-medium truncate">
                                  {draft.kanvasKelas || '—'}
                                </span>
                                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              </div>
                            ) : activeKanvasClassOptions.length > 0 ? (
                              <select
                                disabled={readOnly}
                                value={draft.kanvasKelas}
                                onChange={(e) =>
                                  updateDraft((prev) => ({...prev, kanvasKelas: e.target.value}))
                                }
                                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                              >
                                <option value="">-- Pilih Kelas --</option>
                                {draft.kanvasKelas &&
                                  !activeKanvasClassOptions.includes(draft.kanvasKelas) && (
                                    <option value={draft.kanvasKelas}>{draft.kanvasKelas}</option>
                                  )}
                                {activeKanvasClassOptions.map((cls) => {
                                  const mentors =
                                    Object.entries(data.kanvas_mentors_by_kelas || {}).find(
                                      ([k]) => k.trim().toLowerCase() === cls.trim().toLowerCase()
                                    )?.[1] || [];
                                  const disabledForWali = user.role !== 'admin' && mentors.length > 0;
                                  return (
                                    <option key={cls} value={cls} disabled={disabledForWali}>
                                      {cls}
                                      {disabledForWali
                                        ? ` (Dikelola Mentor: ${mentors.join(', ')})`
                                        : ''}
                                    </option>
                                  );
                                })}
                              </select>
                            ) : (
                              <>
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
                                <p className="mt-1 text-[11px] text-slate-400">
                                  Daftar kelas KANVAS dapat diatur oleh Admin di menu Program Unggulan.
                                </p>
                              </>
                            )}
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Predikat
                            </label>
                            {isKanvasLockedByMentor ? (
                              <div className="space-y-1">
                                <div className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm flex items-center justify-between gap-2 text-slate-800">
                                  <span
                                    className={`font-semibold truncate ${
                                      draft.kanvasPredikat
                                        ? 'text-teal-900'
                                        : 'text-amber-700 font-normal'
                                    }`}
                                  >
                                    {draft.kanvasPredikat || 'Belum diisi mentor'}
                                  </span>
                                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                </div>
                                {currentKanvasSavedRow?.nilai_angka !== null &&
                                  currentKanvasSavedRow?.nilai_angka !== undefined && (
                                    <p className="text-[11px] text-slate-500 tabular-nums">
                                      Nilai angka mentor: {currentKanvasSavedRow.nilai_angka}
                                    </p>
                                  )}
                              </div>
                            ) : (
                              <select
                                disabled={readOnly}
                                value={draft.kanvasPredikat}
                                onChange={(e) =>
                                  updateDraft((prev) => ({...prev, kanvasPredikat: e.target.value}))
                                }
                                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                              >
                                <option value="">-- Pilih Predikat --</option>
                                {PROGRAM_PREDIKAT_OPTIONS.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          <div className="sm:col-span-5">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Keterangan Capaian
                            </label>
                            {isKanvasLockedByMentor ? (
                              <div className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm text-slate-700 flex items-center justify-between gap-2">
                                <span className="truncate">
                                  {draft.kanvasKeterangan || 'Belum ada keterangan dari mentor'}
                                </span>
                                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              </div>
                            ) : (
                              <input
                                type="text"
                                disabled={readOnly}
                                value={draft.kanvasKeterangan}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    kanvasKeterangan: e.target.value,
                                  }))
                                }
                                placeholder="Catatan singkat capaian KANVAS..."
                                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50"
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* EKSTRAKURIKULER */}
                  <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div>
                        <h3 className="font-display text-base font-bold text-slate-900">
                          Ekstrakurikuler
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Daftar kegiatan ekstrakurikuler yang diikuti siswa (maksimal 10 baris).
                        </p>
                      </div>

                      {!readOnly && (
                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                          {templateMassalAktif &&
                            !draft.ekskul.some(
                              (e) => e.nama_ekskul.toLowerCase() === 'pramuka'
                            ) && (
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
                                className="w-full sm:w-auto min-h-[38px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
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
                                    {nama_ekskul: '', predikat: '', keterangan: ''},
                                  ],
                                }))
                              }
                              className={`w-full sm:w-auto min-h-[38px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                                !(
                                  templateMassalAktif &&
                                  !draft.ekskul.some((e) => e.nama_ekskul.toLowerCase() === 'pramuka')
                                )
                                  ? 'col-span-2'
                                  : ''
                              }`}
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
                                  <option value="">-- Pilih Predikat --</option>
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
                                    className="w-full sm:w-auto min-h-[38px] sm:min-w-[38px] px-3 sm:px-0 rounded-xl border border-slate-200 hover:bg-red-50 hover:border-red-200 text-slate-600 hover:text-red-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    <span className="sm:hidden text-xs font-medium">
                                      Hapus Baris
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                  </section>

                  {!readOnly && (
                    <div
                      className={`bg-white border border-slate-200 rounded-2xl px-4 sm:px-5 py-3.5 grid ${
                        selectedIndex < students.length - 1 ? 'grid-cols-2' : 'grid-cols-1'
                      } sm:flex sm:flex-wrap items-center justify-end gap-2`}
                    >
                      <button
                        type="button"
                        disabled={savingStudent}
                        onClick={() => void handleSaveStudent(false)}
                        className="w-full sm:w-auto min-h-[40px] px-3 sm:px-4 py-2 rounded-xl border border-teal-700 text-teal-800 hover:bg-teal-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <Save className="w-4 h-4 shrink-0" />
                        <span>{savingStudent ? 'Menyimpan...' : 'Simpan Program'}</span>
                      </button>

                      {selectedIndex < students.length - 1 && (
                        <button
                          type="button"
                          disabled={savingStudent}
                          onClick={() => void handleSaveStudent(true)}
                          className="w-full sm:w-auto min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          <span>Simpan &amp; Lanjut</span>
                          <ChevronRight className="w-4 h-4 shrink-0" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Buang & Lanjutkan'}
        cancelLabel="Batal (Tetap Edit)"
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
