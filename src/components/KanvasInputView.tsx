import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Lock,
  Save,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiFetch, apiFetchCached, getApiCache} from '../lib/api';
import {convertNilaiToPredikat, normalizeKonversiConfig} from '../lib/programKonversi';
import type {KanvasSheetResponse} from '../types';
import {useToast} from './ToastProvider';

interface Props {
  programKelasId: string;
  onBack: () => void;
  onUnsavedChange?: (dirty: boolean) => void;
}

interface DraftRow {
  siswa_id: string;
  nilai_angka: string;
  predikat: string;
  keterangan: string;
}

const DEFAULT_PREDIKAT_LIST = ['Sangat Baik', 'Baik', 'Cukup'];

export function KanvasInputView({programKelasId, onBack, onUnsavedChange}: Props) {
  const toast = useToast();
  const url = `/api/kanvas/sheet?programKelasId=${encodeURIComponent(programKelasId)}`;

  const [data, setData] = useState<KanvasSheetResponse | null>(
    () => getApiCache<KanvasSheetResponse>(url) ?? null
  );
  const [loading, setLoading] = useState(() => !getApiCache<KanvasSheetResponse>(url));
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const changedRows = useMemo(() => {
    const result: Array<{
      siswa_id: string;
      nilai_angka: number | null;
      predikat: string;
      keterangan: string;
    }> = [];
    for (const r of data?.rows || []) {
      const d = drafts[r.siswa_id];
      if (!d) continue;
      const rawScore = d.nilai_angka.trim();
      const scoreNum =
        rawScore !== '' ? Math.min(100, Math.max(0, Math.round(Number(rawScore)))) : null;
      const effConfig = {...normalizeKonversiConfig(data?.pengaturan?.konversi_program), aktif: true};
      const nextPred =
        scoreNum !== null
          ? convertNilaiToPredikat(scoreNum, effConfig)
          : d.predikat.trim();
      const nextKet = d.keterangan.trim();

      const prevScore = r.nilai_angka ?? null;
      const prevPred = (r.predikat || '').trim();
      const prevKet = (r.keterangan || '').trim();
      if (scoreNum !== prevScore || nextPred !== prevPred || nextKet !== prevKet) {
        result.push({
          siswa_id: r.siswa_id,
          nilai_angka: scoreNum,
          predikat: nextPred,
          keterangan: nextKet,
        });
      }
    }
    return result;
  }, [data?.rows, data?.pengaturan?.konversi_program, drafts]);

  const hasChanges = changedRows.length > 0;
  const hasUnsavedRef = useRef(false);
  useEffect(() => {
    const isDirty = (dirty || hasChanges) && Boolean(data?.can_edit);
    hasUnsavedRef.current = isDirty;
    onUnsavedChange?.(isDirty);
  }, [dirty, hasChanges, data?.can_edit, onUnsavedChange]);

  useEffect(() => {
    return () => {
      onUnsavedChange?.(false);
    };
  }, [onUnsavedChange]);

  const applySheet = useCallback((res: KanvasSheetResponse) => {
    setData(res);
    const nextDrafts: Record<string, DraftRow> = {};
    for (const r of res.rows) {
      nextDrafts[r.siswa_id] = {
        siswa_id: r.siswa_id,
        nilai_angka: r.nilai_angka !== null && r.nilai_angka !== undefined ? String(r.nilai_angka) : '',
        predikat: r.predikat || '',
        keterangan: r.keterangan || '',
      };
    }
    setDrafts(nextDrafts);
    setDirty(false);
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getApiCache<KanvasSheetResponse>(url);
    if (cached) {
      applySheet(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');

    apiFetchCached<KanvasSheetResponse>(url, {
      onRevalidated: (fresh) => {
        if (!active || hasUnsavedRef.current) return;
        applySheet(fresh);
      },
    })
      .then((res) => {
        if (!active) return;
        applySheet(res);
      })
      .catch((err) => {
        if (!active || cached) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat lembar nilai KANVAS.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [url, applySheet]);

  const konversiConfig = useMemo(
    () => normalizeKonversiConfig(data?.pengaturan?.konversi_program),
    [data?.pengaturan?.konversi_program]
  );

  const effectiveKonversiConfig = useMemo(
    () => ({...konversiConfig, aktif: true}),
    [konversiConfig]
  );

  const predikatOptions = useMemo(() => {
    const merged = [...DEFAULT_PREDIKAT_LIST];
    for (const row of konversiConfig.aturan) {
      if (row.predikat.trim() && !merged.includes(row.predikat.trim())) {
        merged.push(row.predikat.trim());
      }
    }
    return merged;
  }, [konversiConfig.aturan]);

  const rows = data?.rows || [];
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.nama.toLowerCase().includes(q) ||
        r.kelas.toLowerCase().includes(q) ||
        r.nisn.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const filledCount = useMemo(() => {
    let count = 0;
    for (const r of rows) {
      const d = drafts[r.siswa_id];
      if (d && d.predikat.trim().length > 0) count++;
    }
    return count;
  }, [rows, drafts]);

  const updateRowDraft = (siswaId: string, patch: Partial<DraftRow>) => {
    setDrafts((prev) => {
      const current = prev[siswaId] || {
        siswa_id: siswaId,
        nilai_angka: '',
        predikat: '',
        keterangan: '',
      };
      return {
        ...prev,
        [siswaId]: {...current, ...patch},
      };
    });
    setDirty(true);
  };

  const handleScoreChange = (siswaId: string, raw: string) => {
    const cleaned = raw.replace(/[^0-9]/g, '').slice(0, 3);
    if (cleaned === '') {
      updateRowDraft(siswaId, {nilai_angka: ''});
      return;
    }
    const num = Math.min(100, Math.max(0, Number(cleaned)));
    const converted = convertNilaiToPredikat(num, effectiveKonversiConfig);
    updateRowDraft(siswaId, {
      nilai_angka: String(num),
      predikat: converted,
    });
  };

  const handleFillSampleKeterangan = () => {
    if (!data?.can_edit) return;
    let updated = 0;
    setDrafts((prev) => {
      const next = {...prev};
      for (const r of rows) {
        const cur = next[r.siswa_id];
        if (!cur || cur.keterangan.trim()) continue;
        const pred = cur.predikat.trim();
        const sample =
          pred === 'Sangat Baik'
            ? 'Menunjukkan kreativitas, keaktifan, dan hasil karya KANVAS yang sangat baik.'
            : pred === 'Cukup'
              ? 'Sudah mengikuti kegiatan KANVAS dan terus didorong meningkatkan kualitas karya.'
              : 'Aktif mengikuti kegiatan KANVAS dan mampu menyelesaikan proyek sesuai arahan.';
        next[r.siswa_id] = {...cur, keterangan: sample};
        updated++;
      }
      return next;
    });
    if (updated > 0) {
      setDirty(true);
      toast.info(`Keterangan contoh diterapkan ke ${updated} siswa yang masih kosong.`);
    } else {
      toast.info('Semua siswa sudah memiliki keterangan capaian.');
    }
  };

  const handleSave = async () => {
    if (!data || !data.can_edit) return;
    if (changedRows.length === 0) {
      setDirty(false);
      toast.info('Tidak ada perubahan nilai KANVAS untuk disimpan.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{
        saved: number;
        rows: Array<{siswa_id: string; nilai_angka: number | null; predikat: string; keterangan: string}>;
      }>('/api/kanvas/sheet', {
        method: 'PUT',
        body: JSON.stringify({
          program_kelas_id: data.program_kelas_id,
          rows: changedRows,
        }),
      });

      const savedMap = new Map(res.rows.map((item) => [item.siswa_id, item]));
      setData((prev) =>
        prev
          ? {
              ...prev,
              rows: prev.rows.map((item) => {
                const s = savedMap.get(item.siswa_id);
                return s
                  ? {
                      ...item,
                      nilai_angka: s.nilai_angka,
                      predikat: s.predikat,
                      keterangan: s.keterangan,
                    }
                  : item;
              }),
            }
          : prev
      );
      setDirty(false);
      toast.success(`Nilai KANVAS untuk ${res.saved} siswa yang diubah berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan nilai KANVAS.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3">
        <div className="h-8 w-64 rounded-lg bg-slate-100 animate-pulse" />
        <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
        <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Daftar Tugas</span>
        </button>
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
          {error || 'Data kelas KANVAS tidak tersedia.'}
        </div>
      </div>
    );
  }

  const ruleSummary = [...konversiConfig.aturan]
    .sort((a, b) => b.min - a.min)
    .map((r) => `≥${r.min} ${r.predikat}`)
    .join(' · ');

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Input Nilai</span>
            </button>
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-teal-700 shrink-0" />
              <h1 className="font-display text-lg sm:text-2xl font-bold text-slate-900 truncate">
                Program KANVAS — {data.kelas_program}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5" />
                {rows.length} siswa peserta
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-teal-800">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Terisi {filledCount}/{rows.length}
              </span>
              {data.mentor_names.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Mentor: {data.mentor_names.join(', ')}</span>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
            {data.can_edit && data.pengaturan.template_massal_aktif && rows.length > 0 && (
              <button
                type="button"
                onClick={handleFillSampleKeterangan}
                className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-teal-700" />
                <span>Isi Keterangan Kosong</span>
              </button>
            )}

            {data.can_edit && rows.length > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Menyimpan...'
                    : hasChanges
                      ? `Simpan Perubahan (${changedRows.length} Siswa)*`
                      : 'Simpan Nilai KANVAS'}
                </span>
              </button>
            )}
          </div>
        </div>

        {!data.can_edit && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{data.edit_reason || 'Mode hanya baca.'}</span>
          </div>
        )}

        {data.migration_required && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Kolom <code className="font-mono">nilai_angka</code> / tabel Mentor KANVAS memerlukan migrasi{' '}
              <code className="font-mono bg-amber-100 px-1 rounded">supabase/migrations/20261209_mentor_kanvas.sql</code>.
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 border-t border-slate-100">
          <p className="text-[11px] sm:text-xs text-slate-600">
            Isi <strong>Nilai Angka (0–100)</strong> untuk konversi predikat otomatis (
            <span className="font-medium text-slate-800">{ruleSummary}</span>), atau kosongkan angka untuk memilih predikat secara langsung.
          </p>
          <div className="relative shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari siswa / kelas..."
              className="w-full sm:w-52 min-h-[36px] pl-8 pr-3 rounded-xl border border-slate-300 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Sheet Table / Cards */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-8 text-center text-xs sm:text-sm text-slate-500">
            Belum ada siswa yang dipetakan ke kelas KANVAS <strong>{data.kelas_program}</strong>. Minta Admin memetakan siswa di menu Admin &rarr; Program Unggulan.
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8 text-center text-xs sm:text-sm text-slate-500">
            Tidak ada siswa yang cocok dengan pencarian.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredRows.map((r, idx) => {
                const d = drafts[r.siswa_id] || {
                  siswa_id: r.siswa_id,
                  nilai_angka: '',
                  predikat: '',
                  keterangan: '',
                };
                const hasNumeric = d.nilai_angka.trim() !== '';

                return (
                  <div key={r.siswa_id} className="p-3.5 space-y-2.5 bg-white">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">
                        <span className="text-slate-400 font-mono text-xs mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {r.nama}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        Kelas {r.kelas}
                        {r.nisn ? ` · NISN ${r.nisn}` : ''}
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-2">
                      <div className="col-span-4">
                        <label className="block text-[10px] font-medium text-slate-600 mb-1">
                          Angka (0–100)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={!data.can_edit}
                          value={d.nilai_angka}
                          onChange={(e) => handleScoreChange(r.siswa_id, e.target.value)}
                          placeholder="—"
                          aria-label={`Nilai angka ${r.nama}`}
                          className="w-full min-h-[38px] px-2 rounded-lg border border-slate-200 text-center font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                        />
                      </div>

                      <div className="col-span-8">
                        <label className="block text-[10px] font-medium text-slate-600 mb-1">
                          Predikat {hasNumeric ? '(Otomatis)' : ''}
                        </label>
                        {hasNumeric ? (
                          <div className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-teal-900 flex items-center justify-between">
                            <span>{d.predikat || '—'}</span>
                            <Lock className="w-3 h-3 text-slate-400" />
                          </div>
                        ) : (
                          <select
                            disabled={!data.can_edit}
                            value={d.predikat}
                            onChange={(e) =>
                              updateRowDraft(r.siswa_id, {predikat: e.target.value})
                            }
                            aria-label={`Predikat ${r.nama}`}
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                          >
                            <option value="">-- Pilih Predikat --</option>
                            {d.predikat && !predikatOptions.includes(d.predikat) && (
                              <option value={d.predikat}>{d.predikat}</option>
                            )}
                            {predikatOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-medium text-slate-600 mb-1">
                        Keterangan Capaian
                      </label>
                      <input
                        type="text"
                        disabled={!data.can_edit}
                        value={d.keterangan}
                        onChange={(e) =>
                          updateRowDraft(r.siswa_id, {keterangan: e.target.value})
                        }
                        placeholder="Catatan singkat capaian KANVAS..."
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3 w-12 text-center">No</th>
                    <th className="py-2.5 px-3 min-w-[210px]">Siswa &amp; Kelas Asal</th>
                    <th className="py-2.5 px-3 w-32 text-center">Nilai Angka</th>
                    <th className="py-2.5 px-3 w-48">Predikat</th>
                    <th className="py-2.5 px-3 min-w-[300px]">Keterangan Capaian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {filteredRows.map((r, idx) => {
                    const d = drafts[r.siswa_id] || {
                      siswa_id: r.siswa_id,
                      nilai_angka: '',
                      predikat: '',
                      keterangan: '',
                    };
                    const hasNumeric = d.nilai_angka.trim() !== '';

                    return (
                      <tr key={r.siswa_id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-center text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{r.nama}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            Kelas {r.kelas}
                            {r.nisn ? ` · NISN ${r.nisn}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            inputMode="numeric"
                            disabled={!data.can_edit}
                            value={d.nilai_angka}
                            onChange={(e) => handleScoreChange(r.siswa_id, e.target.value)}
                            placeholder="Opsional"
                            aria-label={`Nilai angka ${r.nama}`}
                            className="w-24 mx-auto block min-h-[36px] px-2 rounded-lg border border-slate-200 text-center font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2 px-3">
                          {hasNumeric ? (
                            <div className="w-full min-h-[36px] px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm font-semibold text-teal-900 flex items-center justify-between gap-2">
                              <span className="truncate">{d.predikat || '—'}</span>
                              <Lock
                                className="w-3.5 h-3.5 text-slate-400 shrink-0"
                                aria-label="Dikonversi otomatis"
                              />
                            </div>
                          ) : (
                            <select
                              disabled={!data.can_edit}
                              value={d.predikat}
                              onChange={(e) =>
                                updateRowDraft(r.siswa_id, {predikat: e.target.value})
                              }
                              aria-label={`Predikat ${r.nama}`}
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                            >
                              <option value="">-- Pilih Predikat --</option>
                              {d.predikat && !predikatOptions.includes(d.predikat) && (
                                <option value={d.predikat}>{d.predikat}</option>
                              )}
                              {predikatOptions.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            disabled={!data.can_edit}
                            value={d.keterangan}
                            onChange={(e) =>
                              updateRowDraft(r.siswa_id, {keterangan: e.target.value})
                            }
                            placeholder="Catatan singkat capaian KANVAS..."
                            className="w-full min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
