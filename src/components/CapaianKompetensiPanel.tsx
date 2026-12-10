import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Edit3,
  GripVertical,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiFetch, apiFetchCached, getApiCache, invalidateApiCache} from '../lib/api';
import type {
  CapaianMapelResponse,
  RaporCapaianMapelItem,
  TujuanPembelajaranItem,
} from '../types';
import {useToast} from './ToastProvider';

interface Props {
  kelas: string;
  mapelId: string;
  onDirtyChange?: (dirty: boolean) => void;
  onSummaryChange?: (summary: {tpCount: number; filledCount: number; totalStudents: number}) => void;
}

interface StudentCapaianDraft {
  siswa_id: string;
  tp_tercapai_ids: string[];
  tp_bimbingan_ids: string[];
  deskripsi_capaian: string;
}

function normalizeClause(text: string): string {
  const trimmed = text.trim().replace(/[.。]+$/g, '').trim();
  if (!trimmed) return '';
  if (trimmed.length >= 2 && trimmed[0] === trimmed[0].toUpperCase() && trimmed[1] === trimmed[1].toUpperCase()) {
    return trimmed;
  }
  return trimmed[0].toLowerCase() + trimmed.slice(1);
}

function joinIndonesianList(items: string[]): string {
  const clean = items.map(normalizeClause).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} serta ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')}, serta ${clean[clean.length - 1]}`;
}

export function composeCapaianDeskripsi(
  tpList: TujuanPembelajaranItem[],
  tercapaiIds: string[],
  bimbinganIds: string[]
): string {
  const byId = new Map(tpList.map((tp) => [tp.id, tp.deskripsi]));
  const tercapaiTexts = tercapaiIds.map((id) => byId.get(id) || '').filter(Boolean);
  const bimbinganTexts = bimbinganIds.map((id) => byId.get(id) || '').filter(Boolean);

  const parts: string[] = [];
  if (tercapaiTexts.length > 0) {
    parts.push(`Menunjukkan penguasaan yang baik dalam ${joinIndonesianList(tercapaiTexts)}.`);
  }
  if (bimbinganTexts.length > 0) {
    parts.push(`Perlu bimbingan dalam ${joinIndonesianList(bimbinganTexts)}.`);
  }
  return parts.join(' ');
}

function sameIdSet(a: string[], b: string[]): boolean {
  const sa = Array.from(new Set(a)).sort();
  const sb = Array.from(new Set(b)).sort();
  if (sa.length !== sb.length) return false;
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

function buildDraftMap(
  students: CapaianMapelResponse['students'],
  rows: RaporCapaianMapelItem[]
): Record<string, StudentCapaianDraft> {
  const bySiswa = new Map(rows.map((r) => [r.siswa_id, r]));
  const map: Record<string, StudentCapaianDraft> = {};
  for (const s of students) {
    const existing = bySiswa.get(s.siswa_id);
    map[s.siswa_id] = {
      siswa_id: s.siswa_id,
      tp_tercapai_ids: existing?.tp_tercapai_ids || [],
      tp_bimbingan_ids: existing?.tp_bimbingan_ids || [],
      deskripsi_capaian: existing?.deskripsi_capaian || '',
    };
  }
  return map;
}

export function CapaianKompetensiPanel({kelas, mapelId, onDirtyChange, onSummaryChange}: Props) {
  const toast = useToast();
  const url = `/api/capaian-kompetensi?kelas=${encodeURIComponent(kelas)}&mapelId=${encodeURIComponent(mapelId)}`;

  const [data, setData] = useState<CapaianMapelResponse | null>(
    () => getApiCache<CapaianMapelResponse>(url) ?? null
  );
  const [loading, setLoading] = useState(() => !getApiCache<CapaianMapelResponse>(url));
  const [error, setError] = useState('');

  // TP master management
  const [newTpText, setNewTpText] = useState('');
  const [addingTp, setAddingTp] = useState(false);
  const [editingTpId, setEditingTpId] = useState<string | null>(null);
  const [editingTpText, setEditingTpText] = useState('');
  const [savingTpEdit, setSavingTpEdit] = useState(false);
  const [deletingTpId, setDeletingTpId] = useState<string | null>(null);
  const [reorderingTp, setReorderingTp] = useState(false);
  const [dragTpId, setDragTpId] = useState<string | null>(null);
  const [dragOverTpId, setDragOverTpId] = useState<string | null>(null);
  const [copySourceKelas, setCopySourceKelas] = useState('');
  const [copyingTp, setCopyingTp] = useState(false);

  // Per-student capaian state
  const [drafts, setDrafts] = useState<Record<string, StudentCapaianDraft>>({});
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [savingCapaian, setSavingCapaian] = useState(false);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'semua' | 'kosong'>('semua');

  const savedCapaianBySiswa = useMemo(() => {
    const map = new Map<string, RaporCapaianMapelItem>();
    for (const r of data?.capaian_rows || []) {
      map.set(r.siswa_id, r);
    }
    return map;
  }, [data?.capaian_rows]);

  const changedCapaianRows = useMemo(() => {
    const list: Array<{
      siswa_id: string;
      tp_tercapai_ids: string[];
      tp_bimbingan_ids: string[];
      deskripsi_capaian: string;
    }> = [];
    for (const s of data?.students || []) {
      const d = drafts[s.siswa_id];
      if (!d) continue;
      const saved = savedCapaianBySiswa.get(s.siswa_id);
      const savedTercapai = saved?.tp_tercapai_ids || [];
      const savedBimbingan = saved?.tp_bimbingan_ids || [];
      const savedDesc = (saved?.deskripsi_capaian || '').trim();
      const draftDesc = d.deskripsi_capaian.trim();
      if (
        draftDesc !== savedDesc ||
        !sameIdSet(d.tp_tercapai_ids, savedTercapai) ||
        !sameIdSet(d.tp_bimbingan_ids, savedBimbingan)
      ) {
        list.push({
          siswa_id: s.siswa_id,
          tp_tercapai_ids: d.tp_tercapai_ids,
          tp_bimbingan_ids: d.tp_bimbingan_ids,
          deskripsi_capaian: d.deskripsi_capaian,
        });
      }
    }
    return list;
  }, [data?.students, drafts, savedCapaianBySiswa]);

  const hasChanges = changedCapaianRows.length > 0;

  useEffect(() => {
    setDirty(hasChanges);
    dirtyRef.current = hasChanges;
    onDirtyChange?.(hasChanges);
  }, [hasChanges, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const applyResponse = useCallback(
    (res: CapaianMapelResponse, preserveDirty: boolean) => {
      setData(res);
      if (res.other_kelas_with_tp.length > 0) {
        setCopySourceKelas((prev) =>
          res.other_kelas_with_tp.some((o) => o.kelas === prev)
            ? prev
            : res.other_kelas_with_tp[0].kelas
        );
      } else {
        setCopySourceKelas('');
      }
      if (!preserveDirty) {
        setDrafts(buildDraftMap(res.students, res.capaian_rows));
        setDirty(false);
      }
    },
    []
  );

  const reloadFresh = useCallback(
    async (preserveDirty = false) => {
      invalidateApiCache([url]);
      const fresh = await apiFetch<CapaianMapelResponse>(url);
      applyResponse(fresh, preserveDirty);
    },
    [url, applyResponse]
  );

  useEffect(() => {
    let active = true;
    const cached = getApiCache<CapaianMapelResponse>(url);
    if (cached) {
      applyResponse(cached, false);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');

    apiFetchCached<CapaianMapelResponse>(url, {
      onRevalidated: (fresh) => {
        if (active) applyResponse(fresh, dirtyRef.current);
      },
    })
      .then((res) => {
        if (!active) return;
        applyResponse(res, Boolean(cached) && dirtyRef.current);
      })
      .catch((err) => {
        if (!active || cached) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data TP & Capaian Kompetensi.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const canEdit = Boolean(data?.can_edit);
  const templateMassalAktif = Boolean(data?.pengaturan?.template_massal_aktif);
  const tpList = useMemo(() => data?.tp_list || [], [data?.tp_list]);
  const students = useMemo(() => data?.students || [], [data?.students]);

  const filledCount = useMemo(() => {
    let count = 0;
    for (const s of students) {
      const d = drafts[s.siswa_id];
      if (d && d.deskripsi_capaian.trim().length > 0) count++;
    }
    return count;
  }, [students, drafts]);

  useEffect(() => {
    if (!data) return;
    onSummaryChange?.({
      tpCount: tpList.length,
      filledCount,
      totalStudents: students.length,
    });
  }, [data, tpList.length, filledCount, students.length, onSummaryChange]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (q && !s.nama.toLowerCase().includes(q) && !s.nisn.toLowerCase().includes(q)) {
        return false;
      }
      if (filterMode === 'kosong') {
        const d = drafts[s.siswa_id];
        if (d && d.deskripsi_capaian.trim().length > 0) return false;
      }
      return true;
    });
  }, [students, search, filterMode, drafts]);

  const handleAddTp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTpText.trim();
    if (!cleaned || !canEdit) return;
    setAddingTp(true);
    try {
      await apiFetch<{tp: TujuanPembelajaranItem}>('/api/tp', {
        method: 'POST',
        body: JSON.stringify({kelas, mapel_id: mapelId, deskripsi: cleaned}),
      });
      setNewTpText('');
      await reloadFresh(dirtyRef.current);
      toast.success('Tujuan Pembelajaran ditambahkan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah Tujuan Pembelajaran.');
    } finally {
      setAddingTp(false);
    }
  };

  const handleSaveTpEdit = async (id: string) => {
    const cleaned = editingTpText.trim();
    if (!cleaned || !canEdit) return;
    setSavingTpEdit(true);
    try {
      await apiFetch<{tp: TujuanPembelajaranItem}>(`/api/tp/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({deskripsi: cleaned}),
      });
      setEditingTpId(null);
      setEditingTpText('');
      await reloadFresh(dirtyRef.current);
      toast.success('Tujuan Pembelajaran diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui TP.');
    } finally {
      setSavingTpEdit(false);
    }
  };

  const handleDeleteTp = async (id: string) => {
    if (!canEdit) return;
    setDeletingTpId(id);
    try {
      const res = await apiFetch<{archived?: boolean; deleted?: boolean}>(
        `/api/tp/${encodeURIComponent(id)}`,
        {method: 'DELETE'}
      );
      setDrafts((prev) => {
        const next: Record<string, StudentCapaianDraft> = {};
        for (const [siswaId, d] of Object.entries(prev)) {
          next[siswaId] = {
            ...d,
            tp_tercapai_ids: d.tp_tercapai_ids.filter((tpId) => tpId !== id),
            tp_bimbingan_ids: d.tp_bimbingan_ids.filter((tpId) => tpId !== id),
          };
        }
        return next;
      });
      await reloadFresh(dirtyRef.current);
      toast.success(
        res.archived
          ? 'TP diarsipkan karena sudah dipakai pada capaian siswa.'
          : 'Tujuan Pembelajaran dihapus.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus TP.');
    } finally {
      setDeletingTpId(null);
    }
  };

  const commitReorderTp = async (nextList: TujuanPembelajaranItem[]) => {
    if (!canEdit || nextList.length < 2) return;
    const prevList = tpList;
    const normalized = nextList.map((item, index) => ({...item, urutan: index + 1}));
    setData((prev) => (prev ? {...prev, tp_list: normalized} : prev));
    setReorderingTp(true);
    try {
      await apiFetch('/api/tp/reorder', {
        method: 'POST',
        body: JSON.stringify({
          kelas,
          mapel_id: mapelId,
          ordered_ids: normalized.map((item) => item.id),
        }),
      });
    } catch (err) {
      setData((prev) => (prev ? {...prev, tp_list: prevList} : prev));
      toast.error(err instanceof Error ? err.message : 'Gagal mengurutkan Tujuan Pembelajaran.');
    } finally {
      setReorderingTp(false);
    }
  };

  const handleMoveTp = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= tpList.length || reorderingTp) return;
    const next = [...tpList];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    void commitReorderTp(next);
  };

  const handleDropTp = (targetId: string) => {
    const sourceId = dragTpId;
    setDragTpId(null);
    setDragOverTpId(null);
    if (!sourceId || sourceId === targetId || reorderingTp) return;
    const fromIdx = tpList.findIndex((t) => t.id === sourceId);
    const toIdx = tpList.findIndex((t) => t.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...tpList];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void commitReorderTp(next);
  };

  const handleCopyTpFromKelas = async () => {
    if (!copySourceKelas || !canEdit) return;
    setCopyingTp(true);
    try {
      const res = await apiFetch<{copied: number; skipped: number}>('/api/tp/copy', {
        method: 'POST',
        body: JSON.stringify({
          source_kelas: copySourceKelas,
          target_kelas: kelas,
          mapel_id: mapelId,
        }),
      });
      await reloadFresh(dirtyRef.current);
      if (res.copied > 0) {
        toast.success(`${res.copied} TP berhasil disalin dari Kelas ${copySourceKelas}.`);
      } else {
        toast.info('Semua TP dari kelas tersebut sudah ada di daftar.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyalin TP.');
    } finally {
      setCopyingTp(false);
    }
  };

  const handleToggleTpForStudent = (
    siswaId: string,
    tpId: string,
    targetState: 'tercapai' | 'bimbingan'
  ) => {
    if (!canEdit) return;
    setDrafts((prev) => {
      const current = prev[siswaId] || {
        siswa_id: siswaId,
        tp_tercapai_ids: [],
        tp_bimbingan_ids: [],
        deskripsi_capaian: '',
      };

      const prevAutoText = composeCapaianDeskripsi(
        tpList,
        current.tp_tercapai_ids,
        current.tp_bimbingan_ids
      );
      const shouldAutoUpdate =
        current.deskripsi_capaian.trim() === '' ||
        current.deskripsi_capaian.trim() === prevAutoText.trim();

      const wasInTarget =
        targetState === 'tercapai'
          ? current.tp_tercapai_ids.includes(tpId)
          : current.tp_bimbingan_ids.includes(tpId);

      let nextTercapai = current.tp_tercapai_ids.filter((id) => id !== tpId);
      let nextBimbingan = current.tp_bimbingan_ids.filter((id) => id !== tpId);

      if (!wasInTarget) {
        if (targetState === 'tercapai') nextTercapai = [...nextTercapai, tpId];
        else nextBimbingan = [...nextBimbingan, tpId];
      }

      const nextDeskripsi = shouldAutoUpdate
        ? composeCapaianDeskripsi(tpList, nextTercapai, nextBimbingan)
        : current.deskripsi_capaian;

      return {
        ...prev,
        [siswaId]: {
          ...current,
          tp_tercapai_ids: nextTercapai,
          tp_bimbingan_ids: nextBimbingan,
          deskripsi_capaian: nextDeskripsi,
        },
      };
    });
    setDirty(true);
  };

  const handleManualDeskripsiChange = (siswaId: string, value: string) => {
    if (!canEdit) return;
    setDrafts((prev) => {
      const current = prev[siswaId] || {
        siswa_id: siswaId,
        tp_tercapai_ids: [],
        tp_bimbingan_ids: [],
        deskripsi_capaian: '',
      };
      const isCleared = value.trim().length === 0;
      return {
        ...prev,
        [siswaId]: {
          ...current,
          tp_tercapai_ids: isCleared ? [] : current.tp_tercapai_ids,
          tp_bimbingan_ids: isCleared ? [] : current.tp_bimbingan_ids,
          deskripsi_capaian: value,
        },
      };
    });
  };

  const handleRegenerateSingleRow = (siswaId: string) => {
    if (!canEdit) return;
    setDrafts((prev) => {
      const current = prev[siswaId];
      if (!current) return prev;
      const generated = composeCapaianDeskripsi(
        tpList,
        current.tp_tercapai_ids,
        current.tp_bimbingan_ids
      );
      if (!generated) {
        toast.info('Pilih minimal satu TP (Baik / Bimbingan) untuk menyusun kalimat.');
        return prev;
      }
      return {
        ...prev,
        [siswaId]: {...current, deskripsi_capaian: generated},
      };
    });
    setDirty(true);
  };

  const handleBulkApplyTemplateToEmpty = () => {
    if (!templateMassalAktif || !canEdit || tpList.length === 0) return;
    let updatedCount = 0;
    setDrafts((prev) => {
      const next = {...prev};
      for (const s of students) {
        const cur = next[s.siswa_id] || {
          siswa_id: s.siswa_id,
          tp_tercapai_ids: [],
          tp_bimbingan_ids: [],
          deskripsi_capaian: '',
        };
        if (cur.deskripsi_capaian.trim().length > 0) continue;

        let tercapaiIds: string[];
        let bimbinganIds: string[];
        if (s.remidi && tpList.length >= 2) {
          tercapaiIds = tpList.slice(0, tpList.length - 1).map((t) => t.id);
          bimbinganIds = [tpList[tpList.length - 1].id];
        } else if (s.remidi && tpList.length === 1) {
          tercapaiIds = [];
          bimbinganIds = [tpList[0].id];
        } else {
          tercapaiIds = tpList.map((t) => t.id);
          bimbinganIds = [];
        }

        next[s.siswa_id] = {
          siswa_id: s.siswa_id,
          tp_tercapai_ids: tercapaiIds,
          tp_bimbingan_ids: bimbinganIds,
          deskripsi_capaian: composeCapaianDeskripsi(tpList, tercapaiIds, bimbinganIds),
        };
        updatedCount++;
      }
      return next;
    });

    if (updatedCount > 0) {
      setDirty(true);
      toast.info(`Capaian otomatis disusun untuk ${updatedCount} siswa yang masih kosong.`);
    } else {
      toast.info('Semua siswa sudah memiliki deskripsi capaian kompetensi.');
    }
  };

  const handleSaveCapaian = async () => {
    if (!canEdit) return;
    if (changedCapaianRows.length === 0) {
      setDirty(false);
      toast.info('Tidak ada perubahan capaian kompetensi untuk disimpan.');
      return;
    }
    setSavingCapaian(true);
    try {
      const res = await apiFetch<{saved: number; rows: RaporCapaianMapelItem[]}>(
        '/api/capaian-kompetensi',
        {
          method: 'PUT',
          body: JSON.stringify({
            kelas,
            mapel_id: mapelId,
            rows: changedCapaianRows,
          }),
        }
      );

      invalidateApiCache([url]);
      setData((prev) => {
        if (!prev) return prev;
        const merged = new Map(prev.capaian_rows.map((r) => [r.siswa_id, r]));
        for (const r of res.rows) {
          merged.set(r.siswa_id, r);
        }
        return {...prev, capaian_rows: Array.from(merged.values())};
      });
      setDirty(false);
      toast.success(`Capaian kompetensi untuk ${res.saved} siswa yang diubah berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan capaian kompetensi.');
    } finally {
      setSavingCapaian(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3">
        <div className="h-8 w-64 rounded-lg bg-slate-100 animate-pulse" />
        <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
        <div className="h-48 rounded-xl bg-slate-100 animate-pulse" />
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

  if (!data) return null;

  return (
    <div className="space-y-4">
      {data.migration_required && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Migrasi tabel Fase 2 diperlukan di Supabase:</span>{' '}
            Jalankan file{' '}
            <code className="font-mono bg-amber-100 px-1 rounded">
              supabase/migrations/20261209_rapor_fase2_tp.sql
            </code>{' '}
            di SQL Editor Supabase agar daftar Tujuan Pembelajaran dan Capaian Kompetensi dapat disimpan.
          </div>
        </div>
      )}

      {!(data.pengaturan?.input_cp_tp_dibuka ?? true) && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Menu CP/TP Disembunyikan:</span>{' '}
            Tab TP &amp; Capaian Kompetensi saat ini disembunyikan dari Guru dan Wali Kelas. Anda tetap dapat mengelola data ini sebagai Admin.
          </div>
        </div>
      )}

      {!canEdit && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Mode Baca Saja:</span>{' '}
            {data.edit_reason || 'Anda hanya dapat melihat daftar TP dan capaian kompetensi ini.'}
          </div>
        </div>
      )}

      {/* BAGIAN 1: BANK TUJUAN PEMBELAJARAN (TP) */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <BookOpen className="w-4 h-4 text-teal-700 shrink-0 mt-1" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Daftar Tujuan Pembelajaran (TP) · {tpList.length} TP aktif
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tulis frasa setelah kata <em>&ldquo;...baik dalam&rdquo;</em> atau{' '}
                <em>&ldquo;...bimbingan dalam&rdquo;</em> (contoh:{' '}
                <span className="text-slate-700">
                  memahami makna iman kepada malaikat dan menerapkan perilaku jujur
                </span>
                ).
              </p>
            </div>
          </div>

          {canEdit && data.other_kelas_with_tp.length > 0 && (
            <div className="grid grid-cols-[1fr_auto] sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
              <select
                value={copySourceKelas}
                onChange={(e) => setCopySourceKelas(e.target.value)}
                aria-label="Pilih kelas sumber TP"
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {data.other_kelas_with_tp.map((o) => (
                  <option key={o.kelas} value={o.kelas}>
                    Kelas {o.kelas} ({o.count} TP)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={copyingTp || !copySourceKelas}
                onClick={() => void handleCopyTpFromKelas()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <Copy className="w-3.5 h-3.5 text-teal-700" />
                <span>{copyingTp ? 'Menyalin...' : 'Salin TP'}</span>
              </button>
            </div>
          )}
        </div>

        <div className="p-4 sm:px-5 space-y-3">
          {canEdit && (
            <form onSubmit={handleAddTp} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                maxLength={400}
                value={newTpText}
                onChange={(e) => setNewTpText(e.target.value)}
                placeholder="Tambah TP baru, mis. mengidentifikasi sejarah perumusan Pancasila..."
                className="flex-1 min-h-[40px] px-3.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="submit"
                disabled={addingTp || !newTpText.trim()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {addingTp ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Tambah TP</span>
              </button>
            </form>
          )}

          {tpList.length === 0 ? (
            <div className="py-4 text-center text-xs text-slate-500">
              Belum ada Tujuan Pembelajaran untuk {data.mapel.nama} di Kelas {kelas}. Tambahkan TP di atas atau ketik deskripsi capaian secara langsung pada tabel siswa.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {tpList.map((tp, idx) => {
                const isEditing = editingTpId === tp.id;
                const canDrag = canEdit && !isEditing && tpList.length > 1 && !reorderingTp;
                const isDragTarget = dragOverTpId === tp.id && dragTpId !== tp.id;
                return (
                  <div
                    key={tp.id}
                    draggable={canDrag}
                    onDragStart={() => setDragTpId(tp.id)}
                    onDragOver={(e) => {
                      if (!canDrag || !dragTpId) return;
                      e.preventDefault();
                      if (dragOverTpId !== tp.id) setDragOverTpId(tp.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverTpId === tp.id) setDragOverTpId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropTp(tp.id);
                    }}
                    onDragEnd={() => {
                      setDragTpId(null);
                      setDragOverTpId(null);
                    }}
                    className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                      dragTpId === tp.id
                        ? 'opacity-50 bg-slate-50'
                        : isDragTarget
                          ? 'bg-teal-50/70 ring-1 ring-inset ring-teal-500'
                          : 'bg-white'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex-1 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={400}
                          value={editingTpText}
                          onChange={(e) => setEditingTpText(e.target.value)}
                          className="flex-1 min-h-[36px] px-3 rounded-lg border border-teal-500 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={savingTpEdit || !editingTpText.trim()}
                            onClick={() => void handleSaveTpEdit(tp.id)}
                            className="min-h-[34px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Simpan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTpId(null);
                              setEditingTpText('');
                            }}
                            className="min-h-[34px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start gap-2 text-xs sm:text-sm text-slate-800 leading-relaxed min-w-0">
                          {canEdit && tpList.length > 1 && (
                            <span
                              title="Seret untuk mengurutkan"
                              className="mt-0.5 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0 hidden sm:inline-flex"
                            >
                              <GripVertical className="w-4 h-4" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-teal-800 mr-2 tabular-nums">
                              TP {idx + 1}.
                            </span>
                            <span>{tp.deskripsi}</span>
                          </div>
                        </div>
                        {canEdit && (
                          <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                            {tpList.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0 || reorderingTp}
                                  onClick={() => handleMoveTp(idx, -1)}
                                  aria-label={`Naikkan TP ${idx + 1}`}
                                  title="Geser ke atas"
                                  className="min-h-[34px] min-w-[32px] rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-teal-700 inline-flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === tpList.length - 1 || reorderingTp}
                                  onClick={() => handleMoveTp(idx, 1)}
                                  aria-label={`Turunkan TP ${idx + 1}`}
                                  title="Geser ke bawah"
                                  className="min-h-[34px] min-w-[32px] rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-teal-700 inline-flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTpId(tp.id);
                                setEditingTpText(tp.deskripsi);
                              }}
                              aria-label={`Edit TP ${idx + 1}`}
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={deletingTpId === tp.id}
                              onClick={() => void handleDeleteTp(tp.id)}
                              aria-label={`Hapus TP ${idx + 1}`}
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:bg-red-50 hover:border-red-200 text-slate-500 hover:text-red-700 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                            >
                              {deletingTpId === tp.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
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
      </section>

      {/* BAGIAN 2: CAPAIAN KOMPETENSI PER SISWA */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Capaian Kompetensi per Siswa
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Terisi {filledCount}/{students.length} siswa · Pilih TP{' '}
                <span className="text-emerald-700 font-medium">Baik</span> /{' '}
                <span className="text-amber-700 font-medium">Bimbingan</span> atau sesuaikan deskripsi langsung.
              </p>
            </div>

            {canEdit && (
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
                {templateMassalAktif && tpList.length > 0 && (
                  <button
                    type="button"
                    onClick={handleBulkApplyTemplateToEmpty}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-teal-700" />
                    <span>Susun Otomatis (Siswa Kosong)</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={savingCapaian}
                  onClick={() => void handleSaveCapaian()}
                  className="w-full sm:w-auto min-h-[42px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingCapaian ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>
                    {savingCapaian
                      ? 'Menyimpan...'
                      : dirty
                        ? `Simpan Perubahan (${changedCapaianRows.length} Siswa)*`
                        : 'Simpan Capaian Kompetensi'}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau NISN siswa..."
                className="w-full min-h-[40px] sm:min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  {id: 'semua', label: `Semua (${students.length})`},
                  {id: 'kosong', label: `Belum Diisi (${Math.max(0, students.length - filledCount)})`},
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`min-h-[34px] sm:min-h-[32px] px-3 rounded-lg text-xs font-semibold text-center whitespace-nowrap cursor-pointer transition-colors ${
                    filterMode === f.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            Tidak ada siswa yang sesuai dengan filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredStudents.map((s, idx) => {
              const row = drafts[s.siswa_id] || {
                siswa_id: s.siswa_id,
                tp_tercapai_ids: [],
                tp_bimbingan_ids: [],
                deskripsi_capaian: '',
              };

              return (
                <div
                  key={s.siswa_id}
                  className={`p-4 sm:px-5 space-y-3 ${s.remidi ? 'bg-red-50/25' : 'bg-white'}`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {idx + 1}.
                        </span>
                        <span className="font-semibold text-sm text-slate-900">{s.nama}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                        {s.nisn && <span className="font-mono">NISN {s.nisn}</span>}
                        {s.nisn && <span aria-hidden="true">·</span>}
                        <span>
                          Nilai Akhir:{' '}
                          <strong
                            className={`font-mono ${
                              s.remidi
                                ? 'text-red-700'
                                : s.nilai_akhir !== null
                                  ? 'text-slate-900'
                                  : 'text-slate-400'
                            }`}
                          >
                            {s.nilai_akhir !== null ? s.nilai_akhir : '—'}
                          </strong>
                        </span>
                        {s.nilai_akhir !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                s.remidi
                                  ? 'font-semibold text-red-700'
                                  : 'font-medium text-emerald-700'
                              }
                            >
                              {s.remidi ? 'Remidi' : 'Tuntas'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {canEdit && tpList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleRegenerateSingleRow(s.siswa_id)}
                        className="self-start sm:self-center min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-teal-700" />
                        <span>Susun Kalimat</span>
                      </button>
                    )}
                  </div>

                  {/* TP Per-Student Selection Grid */}
                  {tpList.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {tpList.map((tp, tpIdx) => {
                        const isBaik = row.tp_tercapai_ids.includes(tp.id);
                        const isBimbingan = row.tp_bimbingan_ids.includes(tp.id);
                        return (
                          <div
                            key={tp.id}
                            className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="text-xs text-slate-700 min-w-0 leading-relaxed sm:leading-snug">
                              <span className="font-mono font-semibold text-slate-500 mr-1.5 tabular-nums">
                                TP {tpIdx + 1}:
                              </span>
                              <span className="sm:line-clamp-2" title={tp.deskripsi}>
                                {tp.deskripsi}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:flex items-center gap-1.5 w-full sm:w-auto shrink-0">
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() =>
                                  handleToggleTpForStudent(s.siswa_id, tp.id, 'tercapai')
                                }
                                className={`min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                                  isBaik
                                    ? 'bg-emerald-700 border-emerald-700 text-white'
                                    : 'bg-white border-slate-200 text-slate-600 hover:border-emerald-400 hover:text-emerald-800'
                                }`}
                              >
                                Baik
                              </button>
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() =>
                                  handleToggleTpForStudent(s.siswa_id, tp.id, 'bimbingan')
                                }
                                className={`min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                                  isBimbingan
                                    ? 'bg-amber-600 border-amber-600 text-white'
                                    : 'bg-white border-slate-200 text-slate-600 hover:border-amber-400 hover:text-amber-800'
                                }`}
                              >
                                Bimbingan
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Final Narrative Textarea */}
                  <div>
                    <textarea
                      rows={2}
                      disabled={!canEdit}
                      value={row.deskripsi_capaian}
                      onChange={(e) => handleManualDeskripsiChange(s.siswa_id, e.target.value)}
                      placeholder="Menunjukkan penguasaan yang baik dalam ... Perlu bimbingan dalam ..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:bg-slate-100"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {canEdit && filteredStudents.length > 0 && (
          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 flex justify-end">
            <button
              type="button"
              disabled={savingCapaian}
              onClick={() => void handleSaveCapaian()}
              className="w-full sm:w-auto min-h-[42px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {savingCapaian ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {savingCapaian
                  ? 'Menyimpan...'
                  : dirty
                    ? `Simpan Perubahan (${changedCapaianRows.length} Siswa)*`
                    : 'Simpan Capaian Kompetensi'}
              </span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
