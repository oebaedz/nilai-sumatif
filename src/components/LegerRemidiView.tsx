import {AlertTriangle, Download, Edit3, Image as ImageIcon, Lock, X} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {apiFetch, apiFetchCached, getApiCache} from '../lib/api';
import {getExamShortCode} from '../lib/examLabel';
import {exportLegerToExcel} from '../lib/excelExport';
import {hasPermission} from '../lib/permissions';
import type {
  KelasItem,
  LegerCell,
  LegerResponse,
  MapelItem,
  PengaturanData,
  RemidiItem,
  SessionUser,
} from '../types';
import {useToast} from './ToastProvider';
import {WaliWahaModal} from './WaliWahaModal';

interface Props {
  user: SessionUser;
  pengaturan?: PengaturanData;
  initialKelas?: string;
}

interface SelectedCellModal {
  siswaId: string;
  siswaNama: string;
  mapel: MapelItem;
  cell: LegerCell;
}

export function LegerRemidiView({user, pengaturan, initialKelas}: Props) {
  const toast = useToast();
  const initialTargetKelas = initialKelas || user.kelas_wali || '';
  const initialLegerUrl = initialTargetKelas
    ? `/api/leger?kelas=${encodeURIComponent(initialTargetKelas)}`
    : '/api/leger';
  const initialLegerCache = getApiCache<LegerResponse>(initialLegerUrl);
  const initialRemidiCache = initialTargetKelas
    ? getApiCache<{items: RemidiItem[]}>(`/api/remidi?kelas=${encodeURIComponent(initialTargetKelas)}`)
    : undefined;

  const [subTab, setSubTab] = useState<'leger' | 'remidi'>('leger');
  const [kelasList, setKelasList] = useState<KelasItem[]>(
    () => initialLegerCache?.accessible_kelas ?? []
  );
  const [selectedKelas, setSelectedKelas] = useState<string>(initialTargetKelas);
  const [leger, setLeger] = useState<LegerResponse | null>(() => initialLegerCache ?? null);
  const [remidiList, setRemidiList] = useState<RemidiItem[]>(
    () => initialRemidiCache?.items ?? []
  );
  const [filterRemidiMapel, setFilterRemidiMapel] = useState<string>('');
  const [loading, setLoading] = useState(() => !initialLegerCache);
  const [error, setError] = useState('');

  // Modal state for cell inspect/edit
  const [selectedCell, setSelectedCell] = useState<SelectedCellModal | null>(null);
  const [editSas, setEditSas] = useState('');
  const [editRt, setEditRt] = useState('');
  const [editRph, setEditRph] = useState('');
  const [savingCell, setSavingCell] = useState(false);
  const [cellSaveError, setCellSaveError] = useState('');
  const [showShareWahaModal, setShowShareWahaModal] = useState(false);

  useEffect(() => {
    if (initialKelas) {
      setSelectedKelas(initialKelas);
    }
  }, [initialKelas]);

  const loadData = useCallback(async (kelasName?: string, force = false) => {
    const legerUrl = kelasName ? `/api/leger?kelas=${encodeURIComponent(kelasName)}` : '/api/leger';
    const remidiUrlKnown = kelasName
      ? `/api/remidi?kelas=${encodeURIComponent(kelasName)}`
      : null;

    const cachedLeger = !force ? getApiCache<LegerResponse>(legerUrl) : undefined;
    const cachedRemidi =
      !force && remidiUrlKnown ? getApiCache<{items: RemidiItem[]}>(remidiUrlKnown) : undefined;

    if (cachedLeger) {
      setLeger(cachedLeger);
      setKelasList(cachedLeger.accessible_kelas || []);
      if (cachedRemidi) setRemidiList(cachedRemidi.items);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');

    try {
      if (remidiUrlKnown) {
        const [legerRes, remidiRes] = await Promise.all([
          apiFetchCached<LegerResponse>(legerUrl, {
            force,
            onRevalidated: (fresh) => {
              setLeger(fresh);
              setKelasList(fresh.accessible_kelas || []);
            },
          }),
          apiFetchCached<{items: RemidiItem[]}>(remidiUrlKnown, {
            force,
            onRevalidated: (fresh) => setRemidiList(fresh.items),
          }),
        ]);
        setLeger(legerRes);
        setKelasList(legerRes.accessible_kelas || []);
        setSelectedKelas(legerRes.kelas);
        setRemidiList(remidiRes.items);
      } else {
        const legerRes = await apiFetchCached<LegerResponse>(legerUrl, {
          force,
          onRevalidated: (fresh) => {
            setLeger(fresh);
            setKelasList(fresh.accessible_kelas || []);
          },
        });
        const resolvedKelas = legerRes.kelas;
        const remidiUrl = `/api/remidi?kelas=${encodeURIComponent(resolvedKelas)}`;
        const remidiRes = await apiFetchCached<{items: RemidiItem[]}>(remidiUrl, {
          force,
          onRevalidated: (fresh) => setRemidiList(fresh.items),
        });
        setLeger(legerRes);
        setKelasList(legerRes.accessible_kelas || []);
        setSelectedKelas(resolvedKelas);
        setRemidiList(remidiRes.items);
      }
    } catch (err) {
      if (!cachedLeger) {
        setLeger(null);
        setError(err instanceof Error ? err.message : 'Gagal memuat leger kelas.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(selectedKelas || undefined, false);
  }, [selectedKelas, loadData]);

  const openCellModal = (siswaId: string, siswaNama: string, mapel: MapelItem, cell: LegerCell) => {
    setSelectedCell({siswaId, siswaNama, mapel, cell});
    setEditSas(cell.sas !== null ? String(cell.sas) : '');
    setEditRt(cell.rt !== null ? String(cell.rt) : '');
    setEditRph(cell.rph !== null ? String(cell.rph) : '');
    setCellSaveError('');
  };

  const canEditSelectedCellRtRph = useMemo(() => {
    if (!leger || !selectedCell) return false;
    if (selectedCell.mapel.hanya_sas) return false;
    return leger.editable_mapel_ids.includes(selectedCell.mapel.id);
  }, [leger, selectedCell]);

  const handleSaveCell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell || !leger) return;
    setSavingCell(true);
    setCellSaveError('');
    try {
      const body: Record<string, unknown> = {
        siswa_id: selectedCell.siswaId,
        mapel_id: selectedCell.mapel.id,
      };
      if (leger.can_edit_sas) {
        body.sas = editSas.trim() === '' ? null : Number(editSas.trim());
      }
      if (canEditSelectedCellRtRph) {
        body.rt = editRt.trim() === '' ? null : Number(editRt.trim());
        body.rph = editRph.trim() === '' ? null : Number(editRph.trim());
      }
      await apiFetch('/api/nilai', {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      toast.success(`Nilai ${selectedCell.siswaNama} (${selectedCell.mapel.nama}) diperbarui.`);
      setSelectedCell(null);
      await loadData(selectedKelas, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan perubahan nilai.';
      setCellSaveError(msg);
      toast.error(msg);
    } finally {
      setSavingCell(false);
    }
  };

  const handleExportExcel = async () => {
    if (!leger) return;
    await exportLegerToExcel(leger, remidiList);
    toast.success(`File Excel Leger Kelas ${leger.kelas} berhasil diunduh.`);
  };

  const filteredRemidi = useMemo(() => {
    if (!filterRemidiMapel) return remidiList;
    return remidiList.filter((r) => r.mapel_id === filterRemidiMapel);
  }, [remidiList, filterRemidiMapel]);

  const effectivePengaturan = useMemo(() => {
    if (!leger?.pengaturan && !pengaturan) return undefined;
    return {
      ...(leger?.pengaturan || pengaturan!),
      ...(pengaturan?.waha_groups ? {waha_groups: pengaturan.waha_groups} : {}),
    };
  }, [leger?.pengaturan, pengaturan]);
  const canSeeAllMonitoring = hasPermission(user, effectivePengaturan, 'monitoring.kelengkapan_all');
  const isTeacherViewingOwnMapelsOnly =
    !canSeeAllMonitoring && user.role === 'guru' && leger && user.kelas_wali !== leger.kelas;
  const examCode = getExamShortCode(effectivePengaturan?.judul_sumatif);
  const effectiveKelasForWa = leger?.kelas || selectedKelas;
  const canSendClassWa =
    Boolean(effectiveKelasForWa) &&
    hasPermission(user, effectivePengaturan, 'wa.share_rekap_image') &&
    (canSeeAllMonitoring || user.kelas_wali === effectiveKelasForWa);
  const panitiaHasEditableMapels =
    user.role === 'panitia' && Boolean(leger && leger.editable_mapel_ids.length > 0);

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* Top Control Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-base sm:text-2xl font-bold text-slate-900">
            Leger & Daftar Remidi
          </h1>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              {isTeacherViewingOwnMapelsOnly
                ? 'Menampilkan mata pelajaran yang Anda ampu di kelas ini'
                : `Ketuk sel nilai untuk melihat rincian ${examCode}, RT, dan RPH`}
            </span>
            {leger && (
              <>
                <span aria-hidden="true">·</span>
                {user.role === 'panitia' ? (
                  <span className="text-slate-600 font-medium">
                    {panitiaHasEditableMapels
                      ? 'Mode Panitia (Edit Mapel Diampu · Pantau Lainnya)'
                      : 'Mode Panitia (Hanya Baca)'}
                  </span>
                ) : leger.can_edit_all_rt_rph ? (
                  <span className="text-teal-700 font-semibold">
                    {user.role === 'admin'
                      ? 'Mode Edit Admin Aktif'
                      : 'Input Ditutup — Hak Edit Wali Kelas Aktif'}
                  </span>
                ) : !leger.pengaturan.input_dibuka ? (
                  <span className="text-amber-700 font-medium inline-flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5" />
                    Input Ditutup
                  </span>
                ) : (
                  <span>Input Sedang Dibuka</span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          {kelasList.length > 0 && (
            <select
              value={selectedKelas}
              onChange={(e) => setSelectedKelas(e.target.value)}
              aria-label="Pilih Kelas"
              className="flex-1 sm:flex-none min-h-[40px] sm:min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              {kelasList.map((k) => (
                <option key={k.id} value={k.nama}>
                  Kelas {k.nama}
                  {user.kelas_wali === k.nama ? ' (Wali Anda)' : ''}
                </option>
              ))}
            </select>
          )}

          {canSendClassWa && (
            <button
              type="button"
              disabled={!leger}
              onClick={() => setShowShareWahaModal(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-xl border border-teal-700 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs sm:text-sm font-semibold disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4" />
              <span>Share WA</span>
            </button>
          )}

          <button
            type="button"
            disabled={!leger || leger.students.length === 0}
            onClick={handleExportExcel}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor Excel</span>
          </button>
        </div>
      </div>

      {/* Sub-view Switcher */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('leger')}
            className={`min-h-[36px] sm:min-h-[38px] px-3 sm:px-4 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'leger'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tabel Leger
          </button>
          <button
            type="button"
            onClick={() => setSubTab('remidi')}
            className={`min-h-[36px] sm:min-h-[38px] px-3 sm:px-4 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'remidi'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daftar Remidi ({remidiList.length})
          </button>
        </div>

        {subTab === 'leger' && (
          <div className="flex items-center gap-3.5 text-[11px] sm:text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded bg-red-100 border border-red-300 inline-block" />
              Di bawah KKM (Remidi)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded bg-amber-100 border border-amber-300 inline-block" />
              Belum Lengkap
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : !leger ? null : subTab === 'leger' ? (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {leger.students.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
              Belum ada siswa terdaftar di kelas {leger.kelas}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] sm:text-xs font-semibold text-slate-700">
                    <th className="py-2.5 px-3 sticky left-0 z-10 bg-slate-50 border-r border-slate-200 min-w-[145px] sm:min-w-[165px]">
                      Nama Siswa
                    </th>
                    {leger.mapel_list.map((m) => (
                      <th
                        key={m.id}
                        className="py-2.5 px-2 text-center whitespace-nowrap min-w-[68px] sm:min-w-[74px]"
                      >
                        <div>{m.nama}</div>
                        <div className="text-[10px] font-normal text-slate-400 font-mono">
                          KKM {m.kkm}
                        </div>
                      </th>
                    ))}
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Terisi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px] sm:text-sm">
                  {leger.students.map((st, idx) => (
                    <tr key={st.siswa_id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 sticky left-0 z-10 bg-white border-r border-slate-200 font-medium text-slate-900">
                        <div className="flex items-baseline gap-1.5 max-w-[155px] sm:max-w-[190px]">
                          <span className="font-mono text-[10px] sm:text-[11px] text-slate-400 tabular-nums shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="truncate">{st.nama}</span>
                        </div>
                      </td>
                      {leger.mapel_list.map((m) => {
                        const cell = st.nilai_by_mapel[m.id];
                        const isEmpty = !cell || cell.nilai_akhir === null;
                        const isCellRemidi = Boolean(cell && cell.remidi);

                        return (
                          <td key={m.id} className="p-1 text-center">
                            <button
                              type="button"
                              onClick={() => cell && openCellModal(st.siswa_id, st.nama, m, cell)}
                              className={`w-full min-h-[36px] sm:min-h-[40px] px-1.5 rounded-lg font-mono text-xs sm:text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                                isCellRemidi
                                  ? 'bg-red-50 text-red-800 border border-red-200 hover:bg-red-100'
                                  : isEmpty
                                    ? 'bg-amber-50/70 text-slate-400 border border-amber-200/70 hover:bg-amber-100/70'
                                    : 'text-slate-900 hover:bg-slate-100'
                              }`}
                              title={`${st.nama} — ${m.nama}`}
                            >
                              {isEmpty ? '—' : cell.nilai_akhir}
                              {isCellRemidi ? '*' : ''}
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-2 px-2.5 text-center font-mono text-[11px] sm:text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {st.terisi_mapel}/{st.total_mapel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Daftar Remidi */
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <select
              value={filterRemidiMapel}
              onChange={(e) => setFilterRemidiMapel(e.target.value)}
              aria-label="Filter Mata Pelajaran Remidi"
              className="w-full sm:w-auto min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              <option value="">Semua Mata Pelajaran</option>
              {leger.mapel_list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nama} (KKM {m.kkm})
                </option>
              ))}
            </select>
          </div>

          {filteredRemidi.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs sm:text-sm text-slate-500">
              Tidak ada siswa yang masuk daftar remidi pada filter ini.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="divide-y divide-slate-100">
                {filteredRemidi.map((item, i) => (
                  <div
                    key={`${item.siswa_id}|${item.mapel_id}`}
                    className="p-3.5 sm:p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-xs sm:text-sm text-slate-900 truncate">
                        {i + 1}. {item.siswa_nama}
                      </div>
                      <div className="mt-0.5 text-[11px] sm:text-xs text-slate-500">
                        <span>{item.mapel_nama}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">KKM {item.kkm}</span>
                        {!item.hanya_sas && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {examCode} {item.sas ?? '—'} / RT {item.rt ?? '—'} / RPH {item.rph ?? '—'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-base sm:text-lg font-bold text-red-700 tabular-nums">
                        {item.nilai_akhir}
                      </div>
                      <div className="text-[10px] sm:text-[11px] font-semibold text-red-700 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        Remidi
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cell Detail & Quick Edit Sheet / Modal */}
      {selectedCell && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xl">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] sm:text-xs text-slate-500">
                  Kelas {selectedKelas} · {selectedCell.mapel.nama} · KKM {selectedCell.mapel.kkm}
                </div>
                <h3 className="mt-0.5 font-display text-base sm:text-lg font-bold text-slate-900">
                  {selectedCell.siswaNama}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="min-h-[38px] min-w-[38px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Tutup detail nilai"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCell} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] sm:text-[11px] text-slate-500 mb-1">{examCode}</div>
                  {leger?.can_edit_sas ? (
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editSas}
                      onChange={(e) => setEditSas(e.target.value.replace(/\D/g, '').slice(0, 3))}
                      className="w-full min-h-[36px] text-center font-mono font-bold text-sm sm:text-base bg-white border border-slate-300 rounded-lg tabular-nums"
                    />
                  ) : (
                    <div className="font-mono font-bold text-base sm:text-lg text-slate-900 tabular-nums">
                      {selectedCell.cell.sas ?? '—'}
                    </div>
                  )}
                </div>

                {!selectedCell.mapel.hanya_sas && (
                  <>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] sm:text-[11px] text-slate-500 mb-1 whitespace-nowrap">
                        RT
                      </div>
                      {canEditSelectedCellRtRph ? (
                        <input
                          type="text"
                          inputMode="numeric"
                          value={editRt}
                          onChange={(e) => setEditRt(e.target.value.replace(/\D/g, '').slice(0, 3))}
                          className="w-full min-h-[36px] text-center font-mono font-bold text-sm sm:text-base bg-white border border-slate-300 rounded-lg tabular-nums"
                        />
                      ) : (
                        <div className="font-mono font-bold text-base sm:text-lg text-slate-900 tabular-nums">
                          {selectedCell.cell.rt ?? '—'}
                        </div>
                      )}
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] sm:text-[11px] text-slate-500 mb-1 whitespace-nowrap">
                        RPH
                      </div>
                      {canEditSelectedCellRtRph ? (
                        <input
                          type="text"
                          inputMode="numeric"
                          value={editRph}
                          onChange={(e) =>
                            setEditRph(e.target.value.replace(/\D/g, '').slice(0, 3))
                          }
                          className="w-full min-h-[36px] text-center font-mono font-bold text-sm sm:text-base bg-white border border-slate-300 rounded-lg tabular-nums"
                        />
                      ) : (
                        <div className="font-mono font-bold text-base sm:text-lg text-slate-900 tabular-nums">
                          {selectedCell.cell.rph ?? '—'}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs sm:text-sm">
                <span className="text-slate-600 font-medium">Nilai Akhir</span>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span className="text-base sm:text-lg font-bold text-slate-900">
                    {selectedCell.cell.nilai_akhir ?? '—'}
                  </span>
                  {selectedCell.cell.remidi && (
                    <span className="font-sans text-xs font-semibold text-red-700">· Remidi</span>
                  )}
                </div>
              </div>

              {cellSaveError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">
                  {cellSaveError}
                </p>
              )}

              {(leger?.can_edit_sas || canEditSelectedCellRtRph) ? (
                <button
                  type="submit"
                  disabled={savingCell}
                  className="w-full min-h-[44px] rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>{savingCell ? 'Menyimpan...' : 'Simpan Perubahan Nilai'}</span>
                </button>
              ) : (
                <p className="text-[11px] sm:text-xs text-slate-500 text-center">
                  {selectedCell.mapel.hanya_sas
                    ? `Mapel ini hanya menggunakan ${examCode} yang dikelola sesuai izin ${examCode}.`
                    : user.role === 'panitia' && !leger?.can_edit_all_rt_rph
                      ? 'Peran Panitia hanya dapat mengubah mapel yang Anda ampu sesuai izin dan jadwal mapel.'
                      : leger?.pengaturan.input_dibuka
                        ? 'Nilai ini terkunci oleh batas waktu mapel atau izin akun Anda.'
                        : 'Anda tidak memiliki hak ubah pada sel nilai ini.'}
                </p>
              )}
            </form>
          </div>
        </div>
      )}

      {canSendClassWa && (
        <WaliWahaModal
          open={showShareWahaModal}
          initialMode="image"
          initialImageTemplate={subTab === 'remidi' ? 'remidi' : 'kelengkapan'}
          kelas={effectiveKelasForWa}
          user={user}
          pengaturan={effectivePengaturan}
          remidiItems={remidiList}
          onClose={() => setShowShareWahaModal(false)}
        />
      )}
    </div>
  );
}
