import {ArrowRight, CalendarClock, CheckCircle2, ClipboardList, Lock, Table2} from 'lucide-react';
import {useEffect, useState} from 'react';
import {apiFetchCached, getApiCache} from '../lib/api';
import {getMapelDeadlineStatus} from '../lib/deadline';
import {getExamShortCode} from '../lib/examLabel';
import {hasPermission} from '../lib/permissions';
import type {DashboardData, PengaturanData, SessionUser} from '../types';

interface Props {
  user: SessionUser;
  pengaturan?: PengaturanData;
  onGoToInput: () => void;
  onOpenLegerKelas: (kelas: string) => void;
  onOpenKelengkapan: () => void;
  onOpenAdmin?: () => void;
}

export function DashboardView({
  user,
  pengaturan: pengaturanProp,
  onGoToInput,
  onOpenLegerKelas,
  onOpenKelengkapan,
  onOpenAdmin,
}: Props) {
  const [data, setData] = useState<DashboardData | null>(
    () => getApiCache<DashboardData>('/api/dasbor') ?? null
  );
  const [loading, setLoading] = useState(() => !getApiCache('/api/dasbor'));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const cached = getApiCache<DashboardData>('/api/dasbor');
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');
    apiFetchCached<DashboardData>('/api/dasbor', {
      onRevalidated: (fresh) => {
        if (active) setData(fresh);
      },
    })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active && !cached) {
          setError(err instanceof Error ? err.message : 'Gagal memuat dasbor.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-3 sm:space-y-4">
        <div className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-56 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
        {error || 'Data dasbor tidak tersedia.'}
      </div>
    );
  }

  const {pengaturan: fetchedPengaturan, summary, mapel_progress, wali_kelas_summary} = data;
  const pengaturan = fetchedPengaturan || pengaturanProp;
  const examCode = getExamShortCode(pengaturan.judul_sumatif);
  const cpTpAktif = pengaturan.input_cp_tp_dibuka ?? true;
  const showCpTp = user.role === 'admin' || cpTpAktif;
  const canOpenAdminArea =
    user.role === 'admin' ||
    user.role === 'panitia' ||
    hasPermission(user, pengaturan, 'wa.admin_broadcast') ||
    hasPermission(user, pengaturan, 'admin.kelola_deadline');

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Welcome & Pre-SAS / H+1 Workflow Status */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-teal-700 truncate">
            {pengaturan.nama_sekolah} · {pengaturan.judul_sumatif}
          </div>
          <h1 className="mt-0.5 font-display text-base sm:text-2xl font-bold text-slate-900 truncate">
            Dasbor Progres Penilaian
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-600">
            <span>{summary.total_siswa} siswa</span>
            <span aria-hidden="true">·</span>
            <span>{summary.total_pasangan} kelas×mapel</span>
            {showCpTp && (
              <>
                <span aria-hidden="true">·</span>
                <span>Capaian {summary.capaian_persen ?? 0}%</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            {pengaturan.input_dibuka ? (
              <span className="text-teal-700 font-semibold">Input RT & RPH Dibuka</span>
            ) : (
              <span className="text-amber-700 font-semibold inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Input Ditutup
              </span>
            )}
            {cpTpAktif ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-teal-700 font-semibold">Menu CP/TP Aktif</span>
              </>
            ) : user.role === 'admin' ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500 font-medium">CP/TP Tersembunyi</span>
              </>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={onGoToInput}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[42px] px-3.5 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <ClipboardList className="w-4 h-4" />
            <span>Buka Input Nilai</span>
          </button>
          {canOpenAdminArea && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <span>
                {user.role === 'admin'
                  ? `Kelola Impor & ${examCode}`
                  : user.role === 'panitia'
                    ? 'Lihat Data Admin'
                    : 'Panel Jadwal & WA'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* H+1 Workflow Guide Strip */}
      <div className="bg-slate-100/80 border border-slate-200 rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-[11px] sm:text-xs text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold text-slate-900">Alur H+1 Ujian:</span>
        <span>1. Data siswa & pemetaan siap</span>
        <span className="text-slate-400" aria-hidden="true">→</span>
        <span className="font-medium text-teal-800">
          2. Guru lengkapi RT & RPH sebelum ujian
        </span>
        <span className="text-slate-400" aria-hidden="true">→</span>
        <span>3. Admin impor {examCode} harian agar Nilai Akhir langsung terbit</span>
      </div>

      {/* 4 Core KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            Kesiapan RT & RPH
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-teal-700 tabular-nums">
            {summary.rt_rph_persen}%
          </div>
          <div className="mt-1.5 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-teal-700 transition-all"
              style={{width: `${summary.rt_rph_persen}%`}}
            />
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500">
            Rata-rata Tugas & Harian
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            Nilai {examCode} Masuk
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {summary.sas_persen}%
          </div>
          <div className="mt-1.5 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-slate-700 transition-all"
              style={{width: `${summary.sas_persen}%`}}
            />
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500">
            Diinput Admin per jadwal {examCode}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            Nilai Akhir Terbit
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums">
            {summary.nilai_akhir_persen}%
          </div>
          <div className="mt-1.5 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all"
              style={{width: `${summary.nilai_akhir_persen}%`}}
            />
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500">
            RT, RPH & {examCode} terpenuhi
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">Perlu Remidi</div>
          <div
            className={`mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums ${
              summary.total_remidi > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {summary.total_remidi}
          </div>
          <div className="mt-2 text-[10px] sm:text-[11px] text-slate-500 leading-snug">
            Nilai akhir di bawah KKM dari data yang sudah terbit
          </div>
        </div>
      </div>

      {/* Wali Kelas Highlight */}
      {wali_kelas_summary && (
        <div className="bg-white border border-teal-200 rounded-2xl p-3.5 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="text-[11px] sm:text-xs font-semibold text-teal-800">
              Ringkasan Wali Kelas {wali_kelas_summary.kelas}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-700 font-mono tabular-nums">
              <span>{wali_kelas_summary.total_siswa} siswa</span>
              <span className="text-slate-300">·</span>
              <span>RT/RPH {wali_kelas_summary.rt_rph_persen}%</span>
              <span className="text-slate-300">·</span>
              <span>{examCode} {wali_kelas_summary.sas_persen}%</span>
              {showCpTp && (
                <>
                  <span className="text-slate-300">·</span>
                  <span>Capaian {wali_kelas_summary.capaian_persen ?? 0}%</span>
                </>
              )}
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-emerald-700">
                Nilai Akhir {wali_kelas_summary.nilai_akhir_persen}%
              </span>
              {wali_kelas_summary.remidi_count > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-red-700 font-semibold">
                    {wali_kelas_summary.remidi_count} remidi
                  </span>
                </>
              )}
            </div>
            {wali_kelas_summary.rapor_wali_summary && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] sm:text-xs text-slate-600 font-mono tabular-nums">
                <span className="font-sans font-semibold text-slate-700">Data Rapor:</span>
                <span>
                  Profil {wali_kelas_summary.rapor_wali_summary.profil_lengkap}/
                  {wali_kelas_summary.rapor_wali_summary.total_siswa}
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  Program {wali_kelas_summary.rapor_wali_summary.program_lengkap}/
                  {wali_kelas_summary.rapor_wali_summary.total_siswa}
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  Catatan {wali_kelas_summary.rapor_wali_summary.catatan_lengkap}/
                  {wali_kelas_summary.rapor_wali_summary.total_siswa}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full md:w-auto shrink-0">
            <button
              type="button"
              onClick={onOpenKelengkapan}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>Cek Kelengkapan {wali_kelas_summary.kelas}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenLegerKelas(wali_kelas_summary.kelas)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-teal-50 border border-teal-200 hover:bg-teal-100 text-xs font-semibold text-teal-900 cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5 shrink-0" />
              <span>Leger {wali_kelas_summary.kelas}</span>
            </button>
          </div>
        </div>
      )}

      {/* Per-Mapel Readiness Breakdown */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
              Progres Per Mata Pelajaran
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500">
              Memantau kesiapan RT & RPH guru sebelum {examCode} serta keterisian {examCode} harian
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToInput}
            className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-teal-700 hover:underline shrink-0 cursor-pointer"
          >
            <span>Input</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {mapel_progress.length === 0 ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            Belum ada penugasan mata pelajaran yang aktif.
          </div>
        ) : (
          <>
            {/* Mobile Compact List */}
            <div className="md:hidden divide-y divide-slate-100">
              {mapel_progress.map((m) => {
                const rtPct =
                  m.hanya_sas || m.total_siswa === 0
                    ? null
                    : Math.round((m.rt_rph_terisi / m.total_siswa) * 100);
                const sasPct =
                  m.total_siswa === 0 ? 0 : Math.round((m.sas_terisi / m.total_siswa) * 100);
                const naPct =
                  m.total_siswa === 0
                    ? 0
                    : Math.round((m.nilai_akhir_terisi / m.total_siswa) * 100);
                const dl = getMapelDeadlineStatus({
                  tanggal_ujian: m.tanggal_ujian,
                  deadline_rt_rph: m.deadline_rt_rph,
                  hanya_sas: m.hanya_sas,
                });
                const dlClass =
                  dl.tone === 'rose'
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : dl.tone === 'amber'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : dl.tone === 'emerald'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600';

                return (
                  <div key={m.mapel_id} className="p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-slate-900 truncate">
                        {m.mapel_nama}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                        KKM {m.kkm}
                      </span>
                    </div>
                    {(dl.short_badge || dl.detail_text) && (
                      <div>
                        <span
                          title={dl.detail_text}
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${dlClass}`}
                        >
                          <CalendarClock className="w-2.5 h-2.5 shrink-0" />
                          <span>{dl.detail_text || dl.short_badge}</span>
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600">
                      <span>
                        RT/RPH:{' '}
                        <strong className="text-teal-800">
                          {rtPct === null ? `Hanya ${examCode}` : `${m.rt_rph_terisi}/${m.total_siswa} (${rtPct}%)`}
                        </strong>
                      </span>
                      <span>
                        {examCode}: <strong>{m.sas_terisi}/{m.total_siswa} ({sasPct}%)</strong>
                      </span>
                      <span>
                        Akhir: <strong className="text-emerald-700">{naPct}%</strong>
                      </span>
                      {showCpTp && (!m.hanya_sas || (m.capaian_terisi ?? 0) > 0) && (
                        <span>
                          Capaian:{' '}
                          <strong>
                            {m.capaian_terisi ?? 0}/{m.total_siswa}
                          </strong>{' '}
                          ({m.tp_count ?? 0} TP)
                        </span>
                      )}
                      {m.remidi_count > 0 && (
                        <span className="text-red-700 font-semibold">{m.remidi_count} remidi</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Mata Pelajaran</th>
                    <th className="py-3 px-4 text-center">KKM</th>
                    <th className="py-3 px-4 text-center">RT & RPH (Guru)</th>
                    <th className="py-3 px-4 text-center">{examCode} (Admin)</th>
                    <th className="py-3 px-4 text-center">Nilai Akhir Terbit</th>
                    {showCpTp && <th className="py-3 px-4 text-center">Capaian</th>}
                    <th className="py-3 px-4 text-center">Remidi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {mapel_progress.map((m) => {
                    const rtPct =
                      m.hanya_sas || m.total_siswa === 0
                        ? null
                        : Math.round((m.rt_rph_terisi / m.total_siswa) * 100);
                    const sasPct =
                      m.total_siswa === 0 ? 0 : Math.round((m.sas_terisi / m.total_siswa) * 100);
                    const naPct =
                      m.total_siswa === 0
                        ? 0
                        : Math.round((m.nilai_akhir_terisi / m.total_siswa) * 100);
                    const capDone = m.capaian_terisi ?? 0;
                    const dl = getMapelDeadlineStatus({
                      tanggal_ujian: m.tanggal_ujian,
                      deadline_rt_rph: m.deadline_rt_rph,
                      hanya_sas: m.hanya_sas,
                    });
                    const dlClass =
                      dl.tone === 'rose'
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : dl.tone === 'amber'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : dl.tone === 'emerald'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600';

                    return (
                      <tr key={m.mapel_id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{m.mapel_nama}</div>
                          {(dl.short_badge || dl.detail_text) && (
                            <span
                              title={dl.detail_text}
                              className={`mt-1 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${dlClass}`}
                            >
                              <CalendarClock className="w-2.5 h-2.5 shrink-0" />
                              <span>{dl.detail_text || dl.short_badge}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center font-mono text-xs text-slate-600 tabular-nums">
                          {m.kkm}
                        </td>
                        <td className="py-2.5 px-4 text-center font-mono text-xs tabular-nums">
                          {rtPct === null ? (
                            <span className="text-slate-400">Hanya {examCode}</span>
                          ) : (
                            <span className={rtPct === 100 ? 'text-emerald-700 font-semibold' : 'text-teal-800'}>
                              {m.rt_rph_terisi}/{m.total_siswa} ({rtPct}%)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center font-mono text-xs tabular-nums text-slate-700">
                          {m.sas_terisi}/{m.total_siswa} ({sasPct}%)
                        </td>
                        <td className="py-2.5 px-4 text-center font-mono text-xs font-semibold tabular-nums">
                          <span className={naPct === 100 ? 'text-emerald-700' : 'text-slate-800'}>
                            {m.nilai_akhir_terisi}/{m.total_siswa} ({naPct}%)
                          </span>
                        </td>
                        {showCpTp && (
                          <td className="py-2.5 px-4 text-center font-mono text-xs tabular-nums text-slate-600">
                            {m.hanya_sas && capDone === 0 ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <span>
                                {capDone}/{m.total_siswa} · {m.tp_count ?? 0} TP
                              </span>
                            )}
                          </td>
                        )}
                        <td className="py-2.5 px-4 text-center font-mono text-xs tabular-nums">
                          {m.remidi_count > 0 ? (
                            <span className="font-semibold text-red-700">{m.remidi_count}</span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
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
