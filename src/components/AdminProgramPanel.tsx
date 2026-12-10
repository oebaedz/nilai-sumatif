import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  Check,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {apiFetch, apiFetchCached} from '../lib/api';
import {
  convertNilaiToPredikat,
  DEFAULT_KONVERSI_PROGRAM,
  findKonversiSourceMapel,
  normalizeKonversiConfig,
} from '../lib/programKonversi';
import type {
  KelasItem,
  KonversiAturanRow,
  KonversiProgramConfig,
  MapelItem,
  MentorKanvasMapping,
  PengaturanData,
  ProfilePublic,
  ProgramKelasItem,
  RaporProgramItem,
  RaporProgramNama,
  SiswaIdentitas,
} from '../types';
import {AdminImportPanel} from './AdminImportPanel';
import {useToast} from './ToastProvider';

interface Props {
  pengaturan: PengaturanData;
  readOnly?: boolean;
  activeKelasList: KelasItem[];
  activeMapelList: MapelItem[];
  allSiswa: SiswaIdentitas[];
  profiles: ProfilePublic[];
  onPengaturanChanged?: (next: PengaturanData) => void;
  onDataChanged?: () => void;
}

type ProgramSubMode =
  | 'kelas_program'
  | 'pemetaan_siswa'
  | 'mentor_kanvas'
  | 'konversi'
  | 'impor_kelas'
  | 'impor_siswa';

const PROGRAM_OPTIONS: RaporProgramNama[] = ['Kitab Kuning', 'Tahfizh', 'KANVAS'];

interface StudentProgramDraft {
  utamaProgram: 'Kitab Kuning' | 'Tahfizh';
  utamaKelas: string;
  kanvasKelas: string;
}

export function AdminProgramPanel({
  pengaturan,
  readOnly = false,
  activeKelasList,
  activeMapelList,
  allSiswa,
  profiles,
  onPengaturanChanged,
  onDataChanged,
}: Props) {
  const toast = useToast();
  const [mode, setMode] = useState<ProgramSubMode>('kelas_program');
  const [programKelasList, setProgramKelasList] = useState<ProgramKelasItem[]>([]);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [loadingMaster, setLoadingMaster] = useState(true);

  // Mentor KANVAS state
  const [mentorMappings, setMentorMappings] = useState<MentorKanvasMapping[]>([]);
  const [mentorMigrationRequired, setMentorMigrationRequired] = useState(false);
  const [loadingMentors, setLoadingMentors] = useState(true);
  const [selectedMentorId, setSelectedMentorId] = useState('');
  const [selectedKanvasPkId, setSelectedKanvasPkId] = useState('');
  const [savingMentor, setSavingMentor] = useState(false);
  const [deletingMentorId, setDeletingMentorId] = useState<string | null>(null);

  // Add & Edit Kelas Program state
  const [newProgram, setNewProgram] = useState<RaporProgramNama>('Kitab Kuning');
  const [newNama, setNewNama] = useState('');
  const [editingPkId, setEditingPkId] = useState<string | null>(null);
  const [editPkProgram, setEditPkProgram] = useState<RaporProgramNama>('Kitab Kuning');
  const [editPkNama, setEditPkNama] = useState('');
  const [confirmDeletePkId, setConfirmDeletePkId] = useState<string | null>(null);
  const [reorderingProgram, setReorderingProgram] = useState<RaporProgramNama | null>(null);
  const [dragPk, setDragPk] = useState<{id: string; program: RaporProgramNama} | null>(null);
  const [dragOverPkId, setDragOverPkId] = useState<string | null>(null);

  // Pemetaan Siswa state
  const [filterKelas, setFilterKelas] = useState<string>(() => activeKelasList[0]?.nama || '');
  const [searchSiswa, setSearchSiswa] = useState('');
  const [mappedStudents, setMappedStudents] = useState<SiswaIdentitas[]>([]);
  const [programMappings, setProgramMappings] = useState<RaporProgramItem[]>([]);
  const [loadingMapping, setLoadingMapping] = useState(false);
  const [rowDrafts, setRowDrafts] = useState<Record<string, StudentProgramDraft>>({});
  const [dirtyRows, setDirtyRows] = useState<Record<string, boolean>>({});
  const [savingSiswaId, setSavingSiswaId] = useState<string | null>(null);
  const [savingBatch, setSavingBatch] = useState(false);

  // Konversi Nilai Program state
  const [konversiDraft, setKonversiDraft] = useState<KonversiProgramConfig>(() =>
    normalizeKonversiConfig(pengaturan.konversi_program)
  );
  const [konversiDirty, setKonversiDirty] = useState(false);
  const [savingKonversi, setSavingKonversi] = useState(false);
  const [testScoreInput, setTestScoreInput] = useState('85');

  useEffect(() => {
    if (!konversiDirty) {
      setKonversiDraft(normalizeKonversiConfig(pengaturan.konversi_program));
    }
  }, [pengaturan.konversi_program, konversiDirty]);

  useEffect(() => {
    if (!filterKelas && activeKelasList.length > 0) {
      setFilterKelas(activeKelasList[0].nama);
    }
  }, [activeKelasList, filterKelas]);

  const loadMasterProgramKelas = useCallback(
    async (force = true) => {
      try {
        const res = await apiFetchCached<{
          program_kelas: ProgramKelasItem[];
          migration_required?: boolean;
        }>('/api/admin/program-kelas', {
          force,
          onRevalidated: (fresh) => {
            setProgramKelasList(fresh.program_kelas);
            setMigrationRequired(Boolean(fresh.migration_required));
          },
        });
        setProgramKelasList(res.program_kelas);
        setMigrationRequired(Boolean(res.migration_required));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat kelas program unggulan.');
      } finally {
        setLoadingMaster(false);
      }
    },
    [toast]
  );

  const loadProgramSiswa = useCallback(
    async (kelasParam: string) => {
      setLoadingMapping(true);
      try {
        const qs = kelasParam ? `?kelas=${encodeURIComponent(kelasParam)}` : '';
        const res = await apiFetch<{
          students: SiswaIdentitas[];
          program_siswa: RaporProgramItem[];
          program_kelas: ProgramKelasItem[];
          migration_required?: boolean;
        }>(`/api/admin/program-siswa${qs}`);

        setMappedStudents(res.students);
        setProgramMappings(res.program_siswa);
        if (res.migration_required) setMigrationRequired(true);

        const bySiswa = new Map<string, {utama?: RaporProgramItem; kanvas?: RaporProgramItem}>();
        for (const row of res.program_siswa) {
          const prev = bySiswa.get(row.siswa_id) || {};
          if (row.kategori === 'utama') prev.utama = row;
          if (row.kategori === 'kanvas') prev.kanvas = row;
          bySiswa.set(row.siswa_id, prev);
        }

        const nextDrafts: Record<string, StudentProgramDraft> = {};
        for (const s of res.students) {
          const entry = bySiswa.get(s.id);
          nextDrafts[s.id] = {
            utamaProgram:
              entry?.utama?.program === 'Tahfizh' ? 'Tahfizh' : 'Kitab Kuning',
            utamaKelas: entry?.utama?.kelas_program || '',
            kanvasKelas: entry?.kanvas?.kelas_program || '',
          };
        }
        setRowDrafts(nextDrafts);
        setDirtyRows({});
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat pemetaan program siswa.');
      } finally {
        setLoadingMapping(false);
      }
    },
    [toast]
  );

  const loadMentorKanvas = useCallback(
    async (force = true) => {
      try {
        const res = await apiFetchCached<{
          mappings: MentorKanvasMapping[];
          migration_required?: boolean;
        }>('/api/admin/mentor-kanvas', {
          force,
          onRevalidated: (fresh) => {
            setMentorMappings(fresh.mappings);
            setMentorMigrationRequired(Boolean(fresh.migration_required));
          },
        });
        setMentorMappings(res.mappings);
        setMentorMigrationRequired(Boolean(res.migration_required));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat pemetaan Mentor KANVAS.');
      } finally {
        setLoadingMentors(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadMasterProgramKelas(false);
    void loadMentorKanvas(false);
  }, [loadMasterProgramKelas, loadMentorKanvas]);

  useEffect(() => {
    if (mode === 'pemetaan_siswa') {
      void loadProgramSiswa(filterKelas);
    }
  }, [mode, filterKelas, loadProgramSiswa]);

  const activePkByProgram = useMemo(() => {
    const map: Record<RaporProgramNama, ProgramKelasItem[]> = {
      'Kitab Kuning': [],
      Tahfizh: [],
      KANVAS: [],
    };
    for (const item of programKelasList) {
      if (item.aktif && map[item.program]) {
        map[item.program].push(item);
      }
    }
    return map;
  }, [programKelasList]);

  const archivedPkList = useMemo(
    () => programKelasList.filter((p) => !p.aktif),
    [programKelasList]
  );

  const filteredMappingStudents = useMemo(() => {
    const q = searchSiswa.trim().toLowerCase();
    if (!q) return mappedStudents;
    return mappedStudents.filter(
      (s) => s.nama.toLowerCase().includes(q) || s.nisn.toLowerCase().includes(q)
    );
  }, [mappedStudents, searchSiswa]);

  const savedMappingBySiswa = useMemo(() => {
    const map = new Map<string, {utama?: RaporProgramItem; kanvas?: RaporProgramItem}>();
    for (const p of programMappings) {
      const prev = map.get(p.siswa_id) || {};
      if (p.kategori === 'utama') prev.utama = p;
      if (p.kategori === 'kanvas') prev.kanvas = p;
      map.set(p.siswa_id, prev);
    }
    return map;
  }, [programMappings]);

  const handleAddProgramKelas = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !newNama.trim()) return;
    try {
      await apiFetch('/api/admin/program-kelas', {
        method: 'POST',
        body: JSON.stringify({
          program: newProgram,
          nama: newNama.trim(),
          urutan: activePkByProgram[newProgram].length + 1,
        }),
      });
      setNewNama('');
      await loadMasterProgramKelas(true);
      onDataChanged?.();
      toast.success(`Kelas program "${newNama.trim()}" berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah kelas program.');
    }
  };

  const handleSaveEditPk = async (id: string) => {
    if (readOnly || !editPkNama.trim()) return;
    try {
      await apiFetch(`/api/admin/program-kelas/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          program: editPkProgram,
          nama: editPkNama.trim(),
        }),
      });
      setEditingPkId(null);
      await loadMasterProgramKelas(true);
      onDataChanged?.();
      toast.success('Kelas program berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui kelas program.');
    }
  };

  const commitReorderProgramKelas = async (
    prog: RaporProgramNama,
    nextProgItems: ProgramKelasItem[]
  ) => {
    if (readOnly || nextProgItems.length < 2) return;
    const prevList = programKelasList;
    const orderById = new Map(nextProgItems.map((item, idx) => [item.id, idx + 1]));
    const updatedList = programKelasList
      .map((item) =>
        orderById.has(item.id) ? {...item, urutan: orderById.get(item.id)!} : item
      )
      .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama));
    setProgramKelasList(updatedList);
    setReorderingProgram(prog);
    try {
      await apiFetch('/api/admin/program-kelas/reorder', {
        method: 'POST',
        body: JSON.stringify({
          program: prog,
          ordered_ids: nextProgItems.map((item) => item.id),
        }),
      });
      onDataChanged?.();
    } catch (err) {
      setProgramKelasList(prevList);
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah urutan kelas program.');
    } finally {
      setReorderingProgram(null);
    }
  };

  const handleMovePk = (prog: RaporProgramNama, index: number, delta: -1 | 1) => {
    const list = activePkByProgram[prog];
    const target = index + delta;
    if (target < 0 || target >= list.length || reorderingProgram === prog) return;
    const next = [...list];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    void commitReorderProgramKelas(prog, next);
  };

  const handleDropPk = (prog: RaporProgramNama, targetId: string) => {
    const source = dragPk;
    setDragPk(null);
    setDragOverPkId(null);
    if (!source || source.program !== prog || source.id === targetId || reorderingProgram === prog) {
      return;
    }
    const list = activePkByProgram[prog];
    const fromIdx = list.findIndex((item) => item.id === source.id);
    const toIdx = list.findIndex((item) => item.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...list];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void commitReorderProgramKelas(prog, next);
  };

  const handleDeletePk = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/program-kelas/${id}`, {method: 'DELETE'});
      setConfirmDeletePkId(null);
      await loadMasterProgramKelas(true);
      onDataChanged?.();
      toast.info(`Kelas program "${nama}" dihapus/diarsipkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus kelas program.');
    }
  };

  const handleRestorePk = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/program-kelas/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({aktif: true}),
      });
      await loadMasterProgramKelas(true);
      onDataChanged?.();
      toast.success(`Kelas program "${nama}" dipulihkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memulihkan kelas program.');
    }
  };

  const dirtySiswaIds = useMemo(
    () => Object.keys(dirtyRows).filter((id) => dirtyRows[id]),
    [dirtyRows]
  );

  const handleSaveAllDirty = async () => {
    if (readOnly || dirtySiswaIds.length === 0) return;
    setSavingBatch(true);
    try {
      const items = dirtySiswaIds
        .map((id) => {
          const d = rowDrafts[id];
          if (!d) return null;
          return {
            siswa_id: id,
            utama_program: d.utamaProgram,
            utama_kelas: d.utamaKelas,
            kanvas_kelas: d.kanvasKelas,
          };
        })
        .filter(Boolean);

      const res = await apiFetch<{saved: number}>('/api/admin/program-siswa/batch', {
        method: 'PUT',
        body: JSON.stringify({items}),
      });

      await loadProgramSiswa(filterKelas);
      setDirtyRows({});
      onDataChanged?.();
      toast.success(`Pemetaan program untuk ${res.saved} siswa berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pemetaan massal.');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleSaveStudentMapping = async (siswa: SiswaIdentitas) => {
    if (readOnly) return;
    const d = rowDrafts[siswa.id];
    if (!d) return;
    setSavingSiswaId(siswa.id);
    try {
      const res = await apiFetch<{siswa_id: string; program_unggulan: RaporProgramItem[]}>(
        `/api/admin/program-siswa/${encodeURIComponent(siswa.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            utama_program: d.utamaProgram,
            utama_kelas: d.utamaKelas,
            kanvas_kelas: d.kanvasKelas,
          }),
        }
      );
      setProgramMappings((prev) => [
        ...prev.filter((p) => p.siswa_id !== siswa.id),
        ...res.program_unggulan,
      ]);
      setDirtyRows((prev) => ({...prev, [siswa.id]: false}));
      toast.success(`Pemetaan program ${siswa.nama} disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pemetaan siswa.');
    } finally {
      setSavingSiswaId(null);
    }
  };

  const matchedKonversiMapel = useMemo(
    () => findKonversiSourceMapel(activeMapelList, konversiDraft),
    [activeMapelList, konversiDraft]
  );

  const sortedKonversiPreviewAturan = useMemo(() => {
    const valid = konversiDraft.aturan
      .map((r, idx) => ({...r, idx}))
      .sort((a, b) => b.min - a.min);
    return valid.map((row, pos) => {
      const upper = pos === 0 ? 100 : valid[pos - 1].min - 1;
      const rangeLabel = upper >= row.min ? `${row.min} – ${upper}` : `${row.min}`;
      return {...row, rangeLabel};
    });
  }, [konversiDraft.aturan]);

  const simulatedPredikat = useMemo(() => {
    const raw = testScoreInput.trim();
    if (!raw) return '';
    const num = Number(raw);
    if (!Number.isFinite(num)) return '';
    return convertNilaiToPredikat(Math.max(0, Math.min(100, Math.round(num))), konversiDraft);
  }, [testScoreInput, konversiDraft]);

  const handleSaveKonversi = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;

    const seenMin = new Set<number>();
    const cleanedRows: KonversiAturanRow[] = [];
    for (const row of konversiDraft.aturan) {
      const minVal = Math.round(Number(row.min));
      const pred = row.predikat.trim();
      if (!Number.isFinite(minVal) || minVal < 0 || minVal > 100) {
        toast.error('Nilai minimal pada setiap baris harus antara 0 sampai 100.');
        return;
      }
      if (!pred) {
        toast.error('Nama predikat tidak boleh kosong.');
        return;
      }
      if (seenMin.has(minVal)) {
        toast.error(`Nilai minimal ${minVal} duplikat. Gunakan nilai minimal yang berbeda di setiap baris.`);
        return;
      }
      seenMin.add(minVal);
      cleanedRows.push({min: minVal, predikat: pred});
    }

    if (cleanedRows.length === 0) {
      toast.error('Tambahkan minimal 1 aturan konversi nilai.');
      return;
    }

    cleanedRows.sort((a, b) => b.min - a.min);

    setSavingKonversi(true);
    try {
      const payload: KonversiProgramConfig = {
        aktif: konversiDraft.aktif,
        ...(konversiDraft.sumber_mapel_id ? {sumber_mapel_id: konversiDraft.sumber_mapel_id} : {}),
        sumber_mapel_nama: konversiDraft.sumber_mapel_nama || 'P2AT',
        aturan: cleanedRows,
      };
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({konversi_program: payload}),
      });
      setKonversiDraft(normalizeKonversiConfig(res.pengaturan.konversi_program));
      setKonversiDirty(false);
      onPengaturanChanged?.(res.pengaturan);
      onDataChanged?.();
      toast.success('Aturan konversi nilai ke predikat berhasil disimpan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan aturan konversi.');
    } finally {
      setSavingKonversi(false);
    }
  };

  const eligibleMentors = useMemo(
    () =>
      profiles
        .filter((p) => p.aktif)
        .sort((a, b) => a.nama.localeCompare(b.nama)),
    [profiles]
  );

  const handleAssignMentor = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !selectedMentorId || !selectedKanvasPkId) return;
    setSavingMentor(true);
    try {
      await apiFetch('/api/admin/mentor-kanvas', {
        method: 'POST',
        body: JSON.stringify({
          mentor_id: selectedMentorId,
          program_kelas_id: selectedKanvasPkId,
        }),
      });
      await loadMentorKanvas(true);
      onDataChanged?.();
      toast.success('Mentor KANVAS berhasil ditambahkan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambahkan Mentor KANVAS.');
    } finally {
      setSavingMentor(false);
    }
  };

  const handleRemoveMentor = async (mapping: MentorKanvasMapping) => {
    if (readOnly) return;
    setDeletingMentorId(mapping.id);
    try {
      await apiFetch(`/api/admin/mentor-kanvas/${encodeURIComponent(mapping.id)}`, {
        method: 'DELETE',
      });
      await loadMentorKanvas(true);
      onDataChanged?.();
      toast.info(`${mapping.mentor_nama} dihapus dari Mentor ${mapping.kelas_program}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus pemetaan Mentor KANVAS.');
    } finally {
      setDeletingMentorId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl max-w-full">
        {(
          [
            {
              id: 'kelas_program',
              label: `Kelola Kelas Program (${programKelasList.filter((p) => p.aktif).length})`,
            },
            {id: 'pemetaan_siswa', label: 'Pemetaan Siswa'},
            {id: 'mentor_kanvas', label: `Mentor KANVAS (${mentorMappings.length})`},
            {id: 'konversi', label: 'Set Konversi Nilai'},
            ...(!readOnly
              ? ([
                  {id: 'impor_kelas', label: 'Impor Kelas Program (TSV)'},
                  {id: 'impor_siswa', label: 'Impor Pemetaan Siswa (TSV)'},
                ] as Array<{id: ProgramSubMode; label: string}>)
              : []),
          ] as Array<{id: ProgramSubMode; label: string}>
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === m.id
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {migrationRequired && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Migrasi tabel Program Unggulan diperlukan:</span>{' '}
            Jalankan ulang <code className="font-mono bg-amber-100 px-1 rounded">supabase/migrations/20261208_rapor_fase1_fase3.sql</code> di Supabase SQL Editor agar tabel <code className="font-mono">smf_program_kelas</code> dan pengaturan terbaru aktif.
          </div>
        </div>
      )}

      {mode === 'mentor_kanvas' ? (
        <div className="space-y-4 max-w-4xl">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <Users className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
                  Pemetaan Mentor Program KANVAS
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Tetapkan akun Guru atau Admin sebagai Mentor per kelompok kelas KANVAS. Mentor yang ditetapkan akan melihat kartu <strong>Program KANVAS</strong> di menu <strong>Input Nilai</strong> untuk mengisi nilai angka (konversi otomatis) atau predikat &amp; keterangan lintas kelas reguler. Baris 2 di Rapor Wali Kelas otomatis dikunci jika kelas KANVAS sudah memiliki Mentor.
                </p>
              </div>
            </div>

            {mentorMigrationRequired && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Tabel Mentor KANVAS belum aktif di Supabase:</span>{' '}
                  Jalankan file <code className="font-mono bg-amber-100 px-1 rounded">supabase/migrations/20261209_mentor_kanvas.sql</code> di SQL Editor Supabase.
                </div>
              </div>
            )}

            {!readOnly && (
              activePkByProgram.KANVAS.length === 0 ? (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  Belum ada kelas <strong>KANVAS</strong> aktif. Tambahkan kelas KANVAS terlebih dahulu di tab <strong>Kelola Kelas Program</strong>.
                </div>
              ) : (
                <form
                  onSubmit={handleAssignMentor}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-1"
                >
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Akun Mentor (Guru / Panitia / Admin)
                    </label>
                    <select
                      required
                      value={selectedMentorId}
                      onChange={(e) => setSelectedMentorId(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm"
                    >
                      <option value="">-- Pilih Mentor --</option>
                      {eligibleMentors.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nama} (
                          {p.role === 'admin' ? 'Admin' : p.role === 'panitia' ? 'Panitia' : 'Guru'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Kelas Program KANVAS
                    </label>
                    <select
                      required
                      value={selectedKanvasPkId}
                      onChange={(e) => setSelectedKanvasPkId(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm"
                    >
                      <option value="">-- Pilih Kelas KANVAS --</option>
                      {activePkByProgram.KANVAS.map((pk) => (
                        <option key={pk.id} value={pk.id}>
                          {pk.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3 flex items-end">
                    <button
                      type="submit"
                      disabled={savingMentor}
                      className="w-full min-h-[40px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{savingMentor ? 'Menyimpan...' : 'Tetapkan Mentor'}</span>
                    </button>
                  </div>
                </form>
              )
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Daftar Mentor KANVAS Aktif ({mentorMappings.length})
              </h3>
            </div>

            {loadingMentors ? (
              <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                Memuat daftar mentor KANVAS...
              </div>
            ) : mentorMappings.length === 0 ? (
              <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                Belum ada Mentor KANVAS yang dipetakan. Selama belum ada mentor untuk suatu kelas KANVAS, Wali Kelas tetap dapat mengisi Baris 2 di menu Data Rapor.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {mentorMappings.map((m) => (
                  <div
                    key={m.id}
                    className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{m.mentor_nama}</div>
                      <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                        Kelas KANVAS: <span className="font-semibold text-teal-800">{m.kelas_program}</span>
                      </div>
                    </div>

                    {!readOnly && (
                      <button
                        type="button"
                        disabled={deletingMentorId === m.id}
                        onClick={() => void handleRemoveMentor(m)}
                        aria-label={`Hapus mentor ${m.mentor_nama}`}
                        className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 hover:border-red-300 hover:bg-red-50 text-slate-600 hover:text-red-700 text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : mode === 'konversi' ? (
        <form
          onSubmit={handleSaveKonversi}
          className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5 max-w-3xl"
        >
          <div className="flex items-start gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
                Konversi Nilai Angka ke Predikat Program Utama (P2AT)
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
                Nilai angka dari mapel sumber (bawaan: <strong>P2AT</strong>) yang diinput Admin otomatis dikonversi menjadi predikat pada <strong>Baris 1 Program Unggulan (Kitab Kuning / Tahfizh)</strong> dan terkunci bagi Wali Kelas. Saat cetak Rapor A4, mapel sumber tidak dicetak ganda di daftar mapel akademik.
              </p>
            </div>
          </div>

          {pengaturan.konversi_migration_required && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Kolom konversi belum aktif di Supabase:</span>{' '}
                Jalankan file <code className="font-mono bg-amber-100 px-1 rounded">supabase/migrations/20261209_konversi_program.sql</code> di SQL Editor Supabase agar perubahan aturan konversi dapat disimpan ke database.
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-start gap-2.5 sm:col-span-2">
              <input
                id="konversi-aktif"
                type="checkbox"
                disabled={readOnly}
                checked={konversiDraft.aktif}
                onChange={(e) => {
                  setKonversiDraft((prev) => ({...prev, aktif: e.target.checked}));
                  setKonversiDirty(true);
                }}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
              />
              <label htmlFor="konversi-aktif" className="text-xs sm:text-sm text-slate-800 cursor-pointer">
                <span className="font-semibold block">
                  Aktifkan konversi otomatis nilai angka &rarr; predikat Baris 1
                </span>
                <span className="text-[11px] text-slate-500">
                  Jika aktif, Wali Kelas tidak dapat mengubah predikat Baris 1 secara manual.
                </span>
              </label>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                Mapel Sumber Nilai Angka
              </label>
              <select
                disabled={readOnly || !konversiDraft.aktif}
                value={matchedKonversiMapel?.id || ''}
                onChange={(e) => {
                  const chosen = activeMapelList.find((m) => m.id === e.target.value);
                  setKonversiDraft((prev) => ({
                    ...prev,
                    sumber_mapel_id: chosen?.id,
                    sumber_mapel_nama: chosen?.nama || 'P2AT',
                  }));
                  setKonversiDirty(true);
                }}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
              >
                <option value="">
                  {konversiDraft.sumber_mapel_nama
                    ? `-- Cari Otomatis "${konversiDraft.sumber_mapel_nama}" (belum ada di daftar mapel aktif) --`
                    : '-- Pilih Mapel Sumber --'}
                </option>
                {activeMapelList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nama} {m.hanya_sas ? '(Hanya ASAS)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  Aturan Rentang Nilai &rarr; Predikat
                </h3>
                <p className="text-[11px] text-slate-500">
                  Sistem mencocokkan nilai dari batas minimal tertinggi ke terendah (nilai 0–100).
                </p>
              </div>
              {!readOnly && (
                <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setKonversiDraft((prev) => ({
                        ...prev,
                        aturan: DEFAULT_KONVERSI_PROGRAM.aturan.map((r) => ({...r})),
                      }));
                      setKonversiDirty(true);
                    }}
                    className="w-full sm:w-auto min-h-[36px] sm:min-h-[34px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Standar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKonversiDraft((prev) => ({
                        ...prev,
                        aturan: [...prev.aturan, {min: 60, predikat: 'Perlu Bimbingan'}],
                      }));
                      setKonversiDirty(true);
                    }}
                    className="w-full sm:w-auto min-h-[36px] sm:min-h-[34px] px-3 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-800 inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Tingkat</span>
                  </button>
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full min-w-[460px] text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3 w-28 sm:w-32">Nilai Minimal</th>
                    <th className="py-2.5 px-3 w-28 sm:w-36">Rentang Nilai</th>
                    <th className="py-2.5 px-3 min-w-[150px]">Predikat Rapor</th>
                    {!readOnly && <th className="py-2.5 px-3 w-16 text-right">Hapus</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedKonversiPreviewAturan.map((row) => (
                    <tr key={row.idx}>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          disabled={readOnly}
                          value={row.min}
                          onChange={(e) => {
                            const val = Math.max(
                              0,
                              Math.min(100, Math.round(Number(e.target.value) || 0))
                            );
                            setKonversiDraft((prev) => ({
                              ...prev,
                              aturan: prev.aturan.map((item, i) =>
                                i === row.idx ? {...item, min: val} : item
                              ),
                            }));
                            setKonversiDirty(true);
                          }}
                          className="w-24 min-h-[36px] px-2.5 rounded-lg border border-slate-300 font-mono text-center tabular-nums disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-3 font-mono text-xs text-slate-500 tabular-nums">
                        {row.rangeLabel}
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          disabled={readOnly}
                          value={row.predikat}
                          onChange={(e) => {
                            const val = e.target.value;
                            setKonversiDraft((prev) => ({
                              ...prev,
                              aturan: prev.aturan.map((item, i) =>
                                i === row.idx ? {...item, predikat: val} : item
                              ),
                            }));
                            setKonversiDirty(true);
                          }}
                          placeholder="Mis. Sangat Baik / Baik / Cukup"
                          className="w-full min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs sm:text-sm disabled:bg-slate-100"
                        />
                      </td>
                      {!readOnly && (
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            disabled={konversiDraft.aturan.length <= 1}
                            onClick={() => {
                              setKonversiDraft((prev) => ({
                                ...prev,
                                aturan: prev.aturan.filter((_, i) => i !== row.idx),
                              }));
                              setKonversiDirty(true);
                            }}
                            aria-label="Hapus tingkat konversi"
                            className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 disabled:opacity-30 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!konversiDraft.aturan.some((r) => Number(r.min) === 0) && (
              <p className="text-[11px] text-amber-700">
                Catatan: Disarankan memiliki baris dengan nilai minimal <strong>0</strong> agar semua nilai di bawah batas lain tetap mendapat predikat.
              </p>
            )}
          </div>

          {/* Simulasi Uji Konversi */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <label htmlFor="uji-konversi" className="text-xs font-semibold text-slate-700">
                Uji Konversi Nilai:
              </label>
              <input
                id="uji-konversi"
                type="number"
                min={0}
                max={100}
                value={testScoreInput}
                onChange={(e) => setTestScoreInput(e.target.value)}
                className="w-20 min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-center text-xs sm:text-sm tabular-nums"
              />
              <span className="text-xs text-slate-500">&rarr;</span>
              <span className="text-xs sm:text-sm font-bold text-teal-800">
                {konversiDraft.aktif
                  ? simulatedPredikat || 'Tidak masuk rentang'
                  : 'Konversi nonaktif'}
              </span>
            </div>

            {!readOnly && (
              <button
                type="submit"
                disabled={savingKonversi}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>
                  {savingKonversi
                    ? 'Menyimpan...'
                    : konversiDirty
                      ? 'Simpan Aturan Konversi*'
                      : 'Simpan Aturan Konversi'}
                </span>
              </button>
            )}
          </div>
        </form>
      ) : !readOnly && mode === 'impor_kelas' ? (
        <AdminImportPanel
          pengaturan={pengaturan}
          readOnly={readOnly}
          fixedKind="program_kelas"
          onImported={() => {
            void loadMasterProgramKelas(true);
            onDataChanged?.();
          }}
        />
      ) : !readOnly && mode === 'impor_siswa' ? (
        <AdminImportPanel
          pengaturan={pengaturan}
          readOnly={readOnly}
          fixedKind="program_siswa"
          existingSiswa={allSiswa}
          onImported={() => {
            void loadMasterProgramKelas(true);
            if (mode === 'impor_siswa') {
              void loadProgramSiswa(filterKelas);
            }
            onDataChanged?.();
          }}
        />
      ) : mode === 'pemetaan_siswa' ? (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Pemetaan Program Unggulan per Siswa
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                Setiap siswa mengikuti 2 baris wajib di rapor: salah satu dari Kitab Kuning / Tahfizh pada Baris 1, serta KANVAS pada Baris 2.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full md:w-auto shrink-0">
              <div className="relative w-full sm:w-auto">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchSiswa}
                  onChange={(e) => setSearchSiswa(e.target.value)}
                  placeholder="Cari nama / NISN..."
                  className="w-full sm:w-52 min-h-[38px] pl-8 pr-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
              </div>

              <select
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                aria-label="Filter kelas siswa"
                className="w-full sm:w-auto min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white font-medium"
              >
                <option value="">Semua Kelas</option>
                {activeKelasList.map((k) => (
                  <option key={k.id} value={k.nama}>
                    Kelas {k.nama}
                  </option>
                ))}
              </select>

              {!readOnly && dirtySiswaIds.length > 0 && (
                <button
                  type="button"
                  disabled={savingBatch}
                  onClick={() => void handleSaveAllDirty()}
                  className="w-full sm:w-auto min-h-[38px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {savingBatch
                      ? 'Menyimpan...'
                      : `Simpan Semua Perubahan (${dirtySiswaIds.length})`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {loadingMapping ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
              Memuat pemetaan siswa...
            </div>
          ) : filteredMappingStudents.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
              Tidak ada siswa aktif yang cocok dengan filter.
            </div>
          ) : (
            <>
              {/* Mobile Cards (< md) */}
              <div className="md:hidden divide-y divide-slate-200">
                {filteredMappingStudents.map((s, idx) => {
                  const draft = rowDrafts[s.id] || {
                    utamaProgram: 'Kitab Kuning' as const,
                    utamaKelas: '',
                    kanvasKelas: '',
                  };
                  const utamaOptions = activePkByProgram[draft.utamaProgram] || [];
                  const kanvasOptions = activePkByProgram.KANVAS || [];
                  const isDirty = Boolean(dirtyRows[s.id]);
                  const isSaved = Boolean(savedMappingBySiswa.get(s.id)?.utama);

                  const updateRow = (patch: Partial<StudentProgramDraft>) => {
                    setRowDrafts((prev) => ({
                      ...prev,
                      [s.id]: {...draft, ...patch},
                    }));
                    setDirtyRows((prev) => ({...prev, [s.id]: true}));
                  };

                  return (
                    <div key={s.id} className="p-3.5 space-y-2.5 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900">
                            <span className="text-slate-400 font-mono text-xs mr-1.5 tabular-nums">
                              {idx + 1}.
                            </span>
                            {s.nama}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            Kelas {s.kelas}
                            {s.nisn ? ` · NISN ${s.nisn}` : ''}
                            {isSaved ? ' · Terpetakan' : ' · Belum disimpan'}
                          </div>
                        </div>

                        {!readOnly && (
                          <button
                            type="button"
                            disabled={savingSiswaId === s.id}
                            onClick={() => void handleSaveStudentMapping(s)}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                              isDirty
                                ? 'bg-teal-700 text-white hover:bg-teal-800'
                                : 'border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {isDirty ? (
                              <Save className="w-3.5 h-3.5" />
                            ) : (
                              <Check className="w-3.5 h-3.5 text-teal-700" />
                            )}
                            <span>{savingSiswaId === s.id ? 'Menyimpan' : 'Simpan'}</span>
                          </button>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div>
                          <div className="text-[10px] font-semibold text-slate-500 mb-1">
                            Baris 1 · Program Utama
                          </div>
                          <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                            {(['Kitab Kuning', 'Tahfizh'] as const).map((prog) => (
                              <button
                                key={prog}
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  updateRow({
                                    utamaProgram: prog,
                                    utamaKelas:
                                      prog !== draft.utamaProgram ? '' : draft.utamaKelas,
                                  })
                                }
                                className={`min-h-[30px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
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

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              Kelas {draft.utamaProgram}
                            </label>
                            {utamaOptions.length > 0 ? (
                              <select
                                disabled={readOnly}
                                value={draft.utamaKelas}
                                onChange={(e) => updateRow({utamaKelas: e.target.value})}
                                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs disabled:bg-slate-100"
                              >
                                <option value="">-- Pilih Kelas --</option>
                                {draft.utamaKelas &&
                                  !utamaOptions.some((o) => o.nama === draft.utamaKelas) && (
                                    <option value={draft.utamaKelas}>{draft.utamaKelas}</option>
                                  )}
                                {utamaOptions.map((o) => (
                                  <option key={o.id} value={o.nama}>
                                    {o.nama}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                disabled={readOnly}
                                value={draft.utamaKelas}
                                onChange={(e) => updateRow({utamaKelas: e.target.value})}
                                placeholder="Tulis kelas..."
                                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs disabled:bg-slate-100"
                              />
                            )}
                          </div>

                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              Baris 2 · Kelas KANVAS
                            </label>
                            {kanvasOptions.length > 0 ? (
                              <select
                                disabled={readOnly}
                                value={draft.kanvasKelas}
                                onChange={(e) => updateRow({kanvasKelas: e.target.value})}
                                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs disabled:bg-slate-100"
                              >
                                <option value="">-- Pilih Kelas --</option>
                                {draft.kanvasKelas &&
                                  !kanvasOptions.some((o) => o.nama === draft.kanvasKelas) && (
                                    <option value={draft.kanvasKelas}>{draft.kanvasKelas}</option>
                                  )}
                                {kanvasOptions.map((o) => (
                                  <option key={o.id} value={o.nama}>
                                    {o.nama}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                disabled={readOnly}
                                value={draft.kanvasKelas}
                                onChange={(e) => updateRow({kanvasKelas: e.target.value})}
                                placeholder="Tulis kelas KANVAS..."
                                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs disabled:bg-slate-100"
                              />
                            )}
                          </div>
                        </div>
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
                    <th className="py-2.5 px-3 w-10 text-center">No</th>
                    <th className="py-2.5 px-3 min-w-[180px]">Siswa</th>
                    <th className="py-2.5 px-3 min-w-[190px]">Baris 1 · Program Utama</th>
                    <th className="py-2.5 px-3 min-w-[170px]">Kelas Program Utama</th>
                    <th className="py-2.5 px-3 min-w-[170px]">Baris 2 · Kelas KANVAS</th>
                    {!readOnly && <th className="py-2.5 px-3 w-28 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {filteredMappingStudents.map((s, idx) => {
                    const draft = rowDrafts[s.id] || {
                      utamaProgram: 'Kitab Kuning' as const,
                      utamaKelas: '',
                      kanvasKelas: '',
                    };
                    const utamaOptions = activePkByProgram[draft.utamaProgram] || [];
                    const kanvasOptions = activePkByProgram.KANVAS || [];
                    const isDirty = Boolean(dirtyRows[s.id]);
                    const isSaved = Boolean(savedMappingBySiswa.get(s.id)?.utama);

                    const updateRow = (patch: Partial<StudentProgramDraft>) => {
                      setRowDrafts((prev) => ({
                        ...prev,
                        [s.id]: {...draft, ...patch},
                      }));
                      setDirtyRows((prev) => ({...prev, [s.id]: true}));
                    };

                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 text-center text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900">{s.nama}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            Kelas {s.kelas}
                            {s.nisn ? ` · NISN ${s.nisn}` : ''}
                            {isSaved ? ' · Terpetakan' : ' · Belum disimpan'}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                            {(['Kitab Kuning', 'Tahfizh'] as const).map((prog) => (
                              <button
                                key={prog}
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  updateRow({
                                    utamaProgram: prog,
                                    utamaKelas:
                                      prog !== draft.utamaProgram ? '' : draft.utamaKelas,
                                  })
                                }
                                className={`min-h-[30px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                                  draft.utamaProgram === prog
                                    ? 'bg-white text-teal-800 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {prog}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          {utamaOptions.length > 0 ? (
                            <select
                              disabled={readOnly}
                              value={draft.utamaKelas}
                              onChange={(e) => updateRow({utamaKelas: e.target.value})}
                              aria-label={`Kelas ${draft.utamaProgram} ${s.nama}`}
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                            >
                              <option value="">-- Pilih Kelas --</option>
                              {draft.utamaKelas &&
                                !utamaOptions.some((o) => o.nama === draft.utamaKelas) && (
                                  <option value={draft.utamaKelas}>{draft.utamaKelas}</option>
                                )}
                              {utamaOptions.map((o) => (
                                <option key={o.id} value={o.nama}>
                                  {o.nama}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              disabled={readOnly}
                              value={draft.utamaKelas}
                              onChange={(e) => updateRow({utamaKelas: e.target.value})}
                              placeholder="Tulis kelas..."
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs sm:text-sm disabled:bg-slate-100"
                            />
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {kanvasOptions.length > 0 ? (
                            <select
                              disabled={readOnly}
                              value={draft.kanvasKelas}
                              onChange={(e) => updateRow({kanvasKelas: e.target.value})}
                              aria-label={`Kelas KANVAS ${s.nama}`}
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                            >
                              <option value="">-- Pilih Kelas --</option>
                              {draft.kanvasKelas &&
                                !kanvasOptions.some((o) => o.nama === draft.kanvasKelas) && (
                                  <option value={draft.kanvasKelas}>{draft.kanvasKelas}</option>
                                )}
                              {kanvasOptions.map((o) => (
                                <option key={o.id} value={o.nama}>
                                  {o.nama}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              disabled={readOnly}
                              value={draft.kanvasKelas}
                              onChange={(e) => updateRow({kanvasKelas: e.target.value})}
                              placeholder="Tulis kelas KANVAS..."
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs sm:text-sm disabled:bg-slate-100"
                            />
                          )}
                        </td>
                        {!readOnly && (
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              disabled={savingSiswaId === s.id}
                              onClick={() => void handleSaveStudentMapping(s)}
                              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                                isDirty
                                  ? 'bg-teal-700 text-white hover:bg-teal-800'
                                  : 'border border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {isDirty ? (
                                <Save className="w-3.5 h-3.5" />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-teal-700" />
                              )}
                              <span>{savingSiswaId === s.id ? 'Menyimpan' : 'Simpan'}</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </>
          )}
        </div>
      ) : (
        /* MODE 1: KELOLA MASTER KELAS PROGRAM UNGGULAN */
        <div className="space-y-4">
          {!readOnly && (
            <form
              onSubmit={handleAddProgramKelas}
              className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-2.5"
            >
              <select
                value={newProgram}
                onChange={(e) => {
                  setNewProgram(e.target.value as RaporProgramNama);
                }}
                aria-label="Program Unggulan"
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white font-medium"
              >
                {PROGRAM_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <input
                type="text"
                required
                value={newNama}
                onChange={(e) => setNewNama(e.target.value)}
                placeholder={
                  newProgram === 'Kitab Kuning'
                    ? 'Nama kelas (mis. Tahsin / Tashil / Nubdatul Bayan)'
                    : newProgram === 'Tahfizh'
                      ? 'Nama kelas (mis. Juz 30 / Juz 29)'
                      : 'Nama kelas KANVAS (mis. Dasar / Lanjutan)'
                }
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
              />

              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Kelas</span>
              </button>
            </form>
          )}

          {loadingMaster ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs sm:text-sm text-slate-500">
              Memuat daftar kelas program unggulan...
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {PROGRAM_OPTIONS.map((prog) => {
                const items = activePkByProgram[prog];
                return (
                  <div
                    key={prog}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Award className="w-4 h-4 text-teal-700 shrink-0" />
                        <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                          {prog}
                        </h3>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                        {items.length} kelas
                      </span>
                    </div>

                    {items.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">
                        Belum ada kelas {prog}. Tambahkan di atas atau impor TSV.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {items.map((pk, idx) => {
                          const isEditing = editingPkId === pk.id;
                          const canDrag =
                            !readOnly &&
                            !isEditing &&
                            items.length > 1 &&
                            reorderingProgram !== prog;
                          const isDragTarget =
                            dragOverPkId === pk.id &&
                            dragPk?.program === prog &&
                            dragPk?.id !== pk.id;
                          return (
                            <div
                              key={pk.id}
                              draggable={canDrag}
                              onDragStart={() => setDragPk({id: pk.id, program: prog})}
                              onDragOver={(e) => {
                                if (!canDrag || !dragPk || dragPk.program !== prog) return;
                                e.preventDefault();
                                if (dragOverPkId !== pk.id) setDragOverPkId(pk.id);
                              }}
                              onDragLeave={() => {
                                if (dragOverPkId === pk.id) setDragOverPkId(null);
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                handleDropPk(prog, pk.id);
                              }}
                              onDragEnd={() => {
                                setDragPk(null);
                                setDragOverPkId(null);
                              }}
                              className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm transition-colors ${
                                dragPk?.id === pk.id
                                  ? 'opacity-50 bg-slate-50'
                                  : isDragTarget
                                    ? 'bg-teal-50/70 ring-1 ring-inset ring-teal-500'
                                    : 'bg-white'
                              }`}
                            >
                              {isEditing ? (
                                <div className="w-full space-y-2">
                                  <select
                                    value={editPkProgram}
                                    onChange={(e) =>
                                      setEditPkProgram(e.target.value as RaporProgramNama)
                                    }
                                    className="w-full min-h-[34px] px-2 rounded-lg border border-slate-300 text-xs bg-white"
                                  >
                                    {PROGRAM_OPTIONS.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={editPkNama}
                                      onChange={(e) => setEditPkNama(e.target.value)}
                                      className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void handleSaveEditPk(pk.id)}
                                      className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer shrink-0"
                                    >
                                      Simpan
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPkId(null)}
                                      className="min-h-[34px] min-w-[30px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
                                      aria-label="Batal"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {!readOnly && items.length > 1 && (
                                      <span
                                        title="Seret untuk mengurutkan"
                                        className="text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0 hidden sm:inline-flex"
                                      >
                                        <GripVertical className="w-4 h-4" />
                                      </span>
                                    )}
                                    <span className="text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
                                      #{idx + 1}
                                    </span>
                                    <span className="font-semibold text-slate-900 truncate">
                                      {pk.nama}
                                    </span>
                                  </div>
                                  {!readOnly && (
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      {items.length > 1 && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={idx === 0 || reorderingProgram === prog}
                                            onClick={() => handleMovePk(prog, idx, -1)}
                                            aria-label={`Naikkan kelas ${pk.nama}`}
                                            title="Geser ke atas"
                                            className="min-h-[32px] min-w-[28px] rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                          >
                                            <ArrowUp className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={
                                              idx === items.length - 1 || reorderingProgram === prog
                                            }
                                            onClick={() => handleMovePk(prog, idx, 1)}
                                            aria-label={`Turunkan kelas ${pk.nama}`}
                                            title="Geser ke bawah"
                                            className="min-h-[32px] min-w-[28px] rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                          >
                                            <ArrowDown className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeletePkId(null);
                                          setEditingPkId(pk.id);
                                          setEditPkProgram(pk.program);
                                          setEditPkNama(pk.nama);
                                        }}
                                        aria-label={`Edit kelas ${pk.nama}`}
                                        className="min-h-[32px] min-w-[30px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      {confirmDeletePkId === pk.id ? (
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => void handleDeletePk(pk.id, pk.nama)}
                                            className="min-h-[30px] px-2 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 cursor-pointer"
                                          >
                                            Hapus
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeletePkId(null)}
                                            className="min-h-[30px] px-2 rounded-lg border border-slate-200 text-[11px] text-slate-600 cursor-pointer"
                                          >
                                            Batal
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeletePkId(pk.id)}
                                          aria-label={`Hapus kelas ${pk.nama}`}
                                          className="min-h-[32px] min-w-[30px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {archivedPkList.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-amber-900">
                Arsip Kelas Program ({archivedPkList.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {archivedPkList.map((pk) => (
                  <div
                    key={pk.id}
                    className="flex items-center gap-2 text-xs text-slate-700 bg-white px-2.5 py-1.5 rounded-lg border border-amber-100"
                  >
                    <span className="line-through text-slate-500">
                      {pk.program} · {pk.nama}
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => void handleRestorePk(pk.id, pk.nama)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 hover:text-teal-900 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Pulihkan</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
