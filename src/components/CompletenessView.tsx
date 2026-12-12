import {CheckCircle2, Image as ImageIcon, MessageSquareText, XCircle} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {apiFetchCached, getApiCache} from '../lib/api';
import {getExamShortCode} from '../lib/examLabel';
import {hasPermission} from '../lib/permissions';
import type {CompletenessResponse, PengaturanData, SessionUser} from '../types';
import {WaliWahaModal, type WaliWahaModalMode} from './WaliWahaModal';

interface Props {
  user: SessionUser;
  pengaturan?: PengaturanData;
  onOpenLegerKelas: (kelas: string) => void;
}

function resolveInitialKelas(res: CompletenessResponse | undefined, kelasWali: string | null): string {
  if (!res || res.kelas_list.length === 0) return '';
  return kelasWali && res.kelas_list.some((k) => k.nama === kelasWali)
    ? kelasWali
    : res.kelas_list[0].nama;
}

export function CompletenessView({user, pengaturan, onOpenLegerKelas}: Props) {
  const [data, setData] = useState<CompletenessResponse | null>(
    () => getApiCache<CompletenessResponse>('/api/kelengkapan') ?? null
  );
  const [selectedKelas, setSelectedKelas] = useState<string>(() =>
    resolveInitialKelas(getApiCache<CompletenessResponse>('/api/kelengkapan'), user.kelas_wali)
  );
  const [loading, setLoading] = useState(() => !getApiCache('/api/kelengkapan'));
  const [error, setError] = useState('');
  const [wahaModalMode, setWahaModalMode] = useState<WaliWahaModalMode | null>(null);

  useEffect(() => {
    let active = true;
    const cached = getApiCache<CompletenessResponse>('/api/kelengkapan');
    if (cached) {
      setData(cached);
      setSelectedKelas((prev) => prev || resolveInitialKelas(cached, user.kelas_wali));
      setLoading(false);
    } else {
      setLoading(true);
    }
    apiFetchCached<CompletenessResponse>('/api/kelengkapan', {
      onRevalidated: (fresh) => {
        if (!active) return;
        setData(fresh);
        setSelectedKelas((prev) => prev || resolveInitialKelas(fresh, user.kelas_wali));
      },
    })
      .then((res) => {
        if (!active) return;
        setData(res);
        setSelectedKelas((prev) => prev || resolveInitialKelas(res, user.kelas_wali));
      })
      .catch((err) => {
        if (!active || cached) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat rekap kelengkapan.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.kelas_wali]);

  const cellMap = useMemo(() => {
    const map = new Map<string, CompletenessResponse['cells'][number]>();
    for (const c of data?.cells || []) {
      map.set(`${c.kelas}|${c.mapel_id}`, c);
    }
    return map;
  }, [data]);

  const classDetails = useMemo(() => {
    if (!data || !selectedKelas) return [];
    return data.cells.filter((c) => c.kelas === selectedKelas);
  }, [data, selectedKelas]);

  const summaryStats = useMemo(() => {
    const total = data?.cells.length || 0;
    const lengkap = data?.cells.filter((c) => c.lengkap).length || 0;
    return {total, lengkap, belum: total - lengkap};
  }, [data]);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-2.5">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!data || data.kelas_list.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs sm:text-sm text-slate-500">
        Belum ada kelas yang tersedia untuk dipantau.
      </div>
    );
  }

  const effectivePengaturan = data.pengaturan || pengaturan;
  const canSeeAllMonitoring = hasPermission(user, effectivePengaturan, 'monitoring.kelengkapan_all');
  const isWaliOnly = !canSeeAllMonitoring && Boolean(user.kelas_wali);
  const showCpTp = user.role === 'admin' || (effectivePengaturan?.input_cp_tp_dibuka ?? true);
  const examCode = getExamShortCode(effectivePengaturan?.judul_sumatif);
  const inScopeForWa =
    Boolean(selectedKelas) &&
    (canSeeAllMonitoring || user.kelas_wali === selectedKelas);
  const canSendReminderWa =
    inScopeForWa && hasPermission(user, effectivePengaturan, 'wa.reminder_kelas');
  const canShareImageWa =
    inScopeForWa && hasPermission(user, effectivePengaturan, 'wa.share_rekap_image');

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-base sm:text-2xl font-bold text-slate-900">
            {isWaliOnly
              ? `Kelengkapan Nilai Kelas ${user.kelas_wali}`
              : 'Rekap Kelengkapan Nilai'}
          </h1>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-600 font-mono tabular-nums">
            {summaryStats.lengkap} dari {summaryStats.total}{' '}
            {isWaliOnly ? 'mapel siap' : 'kombinasi kelas × mapel lengkap'}
            {summaryStats.belum > 0 && ` · ${summaryStats.belum} belum lengkap`}
          </div>
        </div>

        {!isWaliOnly && data.kelas_list.length > 1 && (
          <select
            value={selectedKelas}
            onChange={(e) => setSelectedKelas(e.target.value)}
            aria-label="Pilih kelas untuk detail kelengkapan"
            className="w-full sm:w-auto min-h-[40px] sm:min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
          >
            {data.kelas_list.map((k) => (
              <option key={k.id} value={k.nama}>
                Detail Kelas {k.nama}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* School-wide Matrix for Admin */}
      {!isWaliOnly && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap truncate">
              Matriks Kelengkapan<span className="hidden sm:inline"> (Kelas × Mapel)</span>
            </h2>
            <span className="text-[10px] sm:text-xs text-slate-500 whitespace-nowrap shrink-0">
              <span className="sm:hidden">Ketuk kelas → leger</span>
              <span className="hidden sm:inline">Ketuk kelas untuk membuka leger</span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] sm:text-xs font-semibold text-slate-700">
                  <th className="py-2.5 px-3 sm:px-4 sticky left-0 z-10 bg-slate-50 border-r border-slate-200">
                    Kelas
                  </th>
                  {data.mapel_list.map((m) => (
                    <th key={m.id} className="py-2.5 px-2 text-center whitespace-nowrap">
                      {m.nama}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px] sm:text-xs">
                {data.kelas_list.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 sm:px-4 sticky left-0 z-10 bg-white border-r border-slate-200 font-semibold">
                      <button
                        type="button"
                        onClick={() => onOpenLegerKelas(k.nama)}
                        className="text-teal-800 hover:underline cursor-pointer"
                      >
                        {k.nama}
                      </button>
                    </td>
                    {data.mapel_list.map((m) => {
                      const cell = cellMap.get(`${k.nama}|${m.id}`);
                      if (!cell || cell.total_siswa === 0) {
                        return (
                          <td key={m.id} className="py-2 px-2 text-center text-slate-300">
                            —
                          </td>
                        );
                      }
                      return (
                        <td key={m.id} className="py-2 px-2 text-center">
                          {cell.lengkap ? (
                            <span
                              className="inline-flex items-center justify-center text-emerald-700"
                              title={`${k.nama} - ${m.nama}: Lengkap (${cell.terisi}/${cell.total_siswa})`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-700 font-semibold"
                              title={`${k.nama} - ${m.nama}: Kurang ${cell.belum} siswa`}
                            >
                              <XCircle className="w-3.5 h-3.5 text-red-600" />
                              <span>-{cell.belum}</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Per-Class Subject Breakdown with RT/RPH & SAS */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xs sm:text-sm font-bold text-slate-900">
              Status Per Mapel — Kelas {selectedKelas}
            </h2>
            <button
              type="button"
              onClick={() => onOpenLegerKelas(selectedKelas)}
              className="sm:hidden text-[11px] font-semibold text-teal-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              Buka Leger {selectedKelas}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(canSendReminderWa || canShareImageWa) && (
              <>
                {canSendReminderWa && (
                  <button
                    type="button"
                    onClick={() => setWahaModalMode('reminder')}
                    className="flex-1 sm:flex-none min-h-[36px] px-3 rounded-xl border border-teal-700 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                    <span>Ingatkan Guru (WA)</span>
                  </button>
                )}
                {canShareImageWa && (
                  <button
                    type="button"
                    onClick={() => setWahaModalMode('image')}
                    className="flex-1 sm:flex-none min-h-[36px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Share Gambar WA</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => onOpenLegerKelas(selectedKelas)}
              className="hidden sm:inline-block text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              Buka Leger {selectedKelas}
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {classDetails.map((item) => (
            <div
              key={item.mapel_id}
              className="px-4 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="font-semibold text-xs sm:text-sm text-slate-900">
                  {item.mapel_nama}
                </div>
                <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5 truncate">
                  {item.hanya_sas
                    ? `Hanya ${examCode} (diimpor Admin)`
                    : item.guru_names.length > 0
                      ? `Pengampu: ${item.guru_names.join(', ')}`
                      : 'Belum ada guru pengampu'}
                </div>
                <div className="text-[10px] sm:text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                  {!item.hanya_sas && (
                    <span>
                      RT/RPH {item.rt_rph_terisi}/{item.total_siswa} ·{' '}
                    </span>
                  )}
                  <span>
                    {examCode} {item.sas_terisi}/{item.total_siswa} · Akhir {item.nilai_akhir_terisi}/
                    {item.total_siswa}
                  </span>
                  {showCpTp &&
                    (!item.hanya_sas || (item.tp_count ?? 0) > 0 || (item.capaian_terisi ?? 0) > 0) && (
                      <span>
                        {' '}· TP {item.tp_count ?? 0} · Capaian {item.capaian_terisi ?? 0}/{item.total_siswa}
                      </span>
                    )}
                </div>
              </div>

              <div className="text-right shrink-0">
                {item.lengkap ? (
                  <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Lengkap
                  </span>
                ) : (
                  <div>
                    <div className="text-[11px] sm:text-xs font-semibold text-amber-700">
                      Kurang {item.belum}
                    </div>
                    <div className="text-[10px] sm:text-[11px] font-mono text-slate-500 tabular-nums">
                      {item.terisi}/{item.total_siswa}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {(canSendReminderWa || canShareImageWa) && (
        <WaliWahaModal
          open={wahaModalMode !== null}
          initialMode={wahaModalMode || (canSendReminderWa ? 'reminder' : 'image')}
          initialImageTemplate="kelengkapan"
          kelas={selectedKelas}
          user={user}
          pengaturan={effectivePengaturan}
          completenessCells={classDetails}
          onClose={() => setWahaModalMode(null)}
        />
      )}
    </div>
  );
}
