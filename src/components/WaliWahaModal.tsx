import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {apiFetch} from '../lib/api';
import {generateKelengkapanRekapPng, generateRemidiRekapPng} from '../lib/rekapImageCanvas';
import type {
  CompletenessCell,
  CompletenessResponse,
  PengaturanData,
  RemidiItem,
  SessionUser,
  WahaGroupItem,
  WaliReminderPreviewResponse,
  WaliReminderTeacherItem,
} from '../types';
import {useToast} from './ToastProvider';

export type WaliWahaModalMode = 'reminder' | 'image';
export type RekapImageTemplate = 'kelengkapan' | 'remidi';

interface ReminderSendResult {
  penerima_id: string | null;
  penerima_nama: string;
  nomor_wa: string;
  status: 'terkirim' | 'gagal';
  error_detail: string | null;
}

interface Props {
  open: boolean;
  initialMode: WaliWahaModalMode;
  initialImageTemplate?: RekapImageTemplate;
  kelas: string;
  user: SessionUser;
  pengaturan?: PengaturanData;
  completenessCells?: CompletenessCell[];
  remidiItems?: RemidiItem[];
  onClose: () => void;
}

function buildFilteredTeacherMessage(
  teacher: WaliReminderTeacherItem,
  kelas: string,
  pengaturan: PengaturanData | undefined,
  senderLabel: string,
  includeRtRph: boolean,
  includeCapaian: boolean
): string {
  const lines: string[] = [];
  for (const it of teacher.items) {
    const parts: string[] = [];
    if (includeRtRph && it.kurang_rt_rph > 0) {
      parts.push(`RT/RPH (${it.rt_rph_terisi}/${it.total_siswa})`);
    }
    if (includeCapaian && it.kurang_capaian > 0) {
      parts.push(`Capaian TP (${it.capaian_terisi}/${it.total_siswa})`);
    }
    if (parts.length > 0) {
      lines.push(`• *${it.mapel_nama}*: belum lengkap ${parts.join(' & ')}`);
    }
  }
  if (lines.length === 0) return '';
  const judul = pengaturan?.judul_sumatif || 'Asesmen Sumatif Akhir Semester';
  const sekolah = pengaturan?.nama_sekolah || 'Sekolah';
  const appName = pengaturan?.nama_app || 'Nilai Sumatif';
  return (
    `Assalamu'alaikum ${teacher.penerima_nama},\n` +
    `Mohon izin mengingatkan kelengkapan nilai kelas *${kelas}* (${judul} - ${sekolah}):\n\n` +
    `${lines.join('\n')}\n\n` +
    `Mohon bantuannya segera dilengkapi di aplikasi ${appName}. Terima kasih.\n` +
    `— ${senderLabel}`
  );
}

export function WaliWahaModal({
  open,
  initialMode,
  initialImageTemplate = 'kelengkapan',
  kelas,
  user,
  pengaturan,
  completenessCells,
  remidiItems,
  onClose,
}: Props) {
  const toast = useToast();
  const [mode, setMode] = useState<WaliWahaModalMode>(initialMode);
  const [imageTemplate, setImageTemplate] = useState<RekapImageTemplate>(initialImageTemplate);

  const cpTpAktif = pengaturan?.input_cp_tp_dibuka ?? true;

  // Reminder state
  const [loadingReminder, setLoadingReminder] = useState(false);
  const [reminderError, setReminderError] = useState('');
  const [previewData, setPreviewData] = useState<WaliReminderPreviewResponse | null>(null);
  const [includeRtRph, setIncludeRtRph] = useState(true);
  const [includeCapaian, setIncludeCapaian] = useState(cpTpAktif);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>({});
  const [manualEditedIds, setManualEditedIds] = useState<Record<string, boolean>>({});
  const [sendingReminder, setSendingReminder] = useState(false);
  const [reminderResults, setReminderResults] = useState<ReminderSendResult[]>([]);

  // Image sharing state
  const [loadedCells, setLoadedCells] = useState<CompletenessCell[]>(completenessCells || []);
  const [loadedRemidi, setLoadedRemidi] = useState<RemidiItem[]>(remidiItems || []);
  const [loadingImageData, setLoadingImageData] = useState(false);
  const [imageDataError, setImageDataError] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [manualTarget, setManualTarget] = useState('');
  const [caption, setCaption] = useState('');
  const [captionEdited, setCaptionEdited] = useState(false);
  const [sendingImage, setSendingImage] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setImageTemplate(initialImageTemplate);
    setIncludeCapaian(cpTpAktif);
    setReminderResults([]);
    setCaptionEdited(false);
  }, [open, initialMode, initialImageTemplate, kelas, cpTpAktif]);

  useEffect(() => {
    if (completenessCells && completenessCells.length > 0) {
      setLoadedCells(completenessCells);
    }
  }, [completenessCells]);

  useEffect(() => {
    if (remidiItems) {
      setLoadedRemidi(remidiItems);
    }
  }, [remidiItems]);

  const senderLabel = useMemo(() => {
    if (user.role === 'guru' && user.kelas_wali) {
      return `Wali Kelas ${kelas} (${user.nama})`;
    }
    return `Admin / Wali Kelas ${kelas}`;
  }, [user, kelas]);

  const loadReminderPreview = useCallback(async () => {
    if (!kelas) return;
    setLoadingReminder(true);
    setReminderError('');
    try {
      const res = await apiFetch<WaliReminderPreviewResponse>(
        `/api/wali/waha/reminder-preview?kelas=${encodeURIComponent(kelas)}`
      );
      setPreviewData(res);
      const nextSel: Record<string, boolean> = {};
      const nextMsgs: Record<string, string> = {};
      for (const r of res.recipients) {
        nextSel[r.penerima_id] = Boolean(r.nomor_wa);
        nextMsgs[r.penerima_id] = r.pesan;
      }
      setSelectedIds(nextSel);
      setMessageDrafts(nextMsgs);
      setManualEditedIds({});
    } catch (err) {
      setReminderError(err instanceof Error ? err.message : 'Gagal menyusun pratinjau pengingat.');
    } finally {
      setLoadingReminder(false);
    }
  }, [kelas]);

  useEffect(() => {
    if (!open || !kelas) return;
    void loadReminderPreview();
  }, [open, kelas, loadReminderPreview]);

  // Lazy-fetch missing data for selected image template
  useEffect(() => {
    if (!open || mode !== 'image' || !kelas) return;
    let active = true;

    const ensureData = async () => {
      setImageDataError('');
      if (imageTemplate === 'kelengkapan' && (!completenessCells || completenessCells.length === 0)) {
        setLoadingImageData(true);
        try {
          const res = await apiFetch<CompletenessResponse>('/api/kelengkapan');
          if (!active) return;
          setLoadedCells(res.cells.filter((c) => c.kelas === kelas));
        } catch (err) {
          if (!active) return;
          setImageDataError(
            err instanceof Error ? err.message : 'Gagal memuat data kelengkapan kelas.'
          );
        } finally {
          if (active) setLoadingImageData(false);
        }
      } else if (imageTemplate === 'remidi' && remidiItems === undefined) {
        setLoadingImageData(true);
        try {
          const res = await apiFetch<{items: RemidiItem[]}>(
            `/api/remidi?kelas=${encodeURIComponent(kelas)}`
          );
          if (!active) return;
          setLoadedRemidi(res.items);
        } catch (err) {
          if (!active) return;
          setImageDataError(
            err instanceof Error ? err.message : 'Gagal memuat daftar remidi kelas.'
          );
        } finally {
          if (active) setLoadingImageData(false);
        }
      }
    };

    void ensureData();
    return () => {
      active = false;
    };
  }, [open, mode, imageTemplate, kelas, completenessCells, remidiItems]);

  // Merge available WA groups (from preview or pengaturan)
  const wahaGroups: WahaGroupItem[] = useMemo(() => {
    const base =
      previewData?.waha_groups && previewData.waha_groups.length > 0
        ? previewData.waha_groups
        : pengaturan?.waha_groups || [];
    // Prioritize groups matching this kelas or general groups first
    return [...base].sort((a, b) => {
      const aMatch = a.kelas === kelas ? 0 : !a.kelas ? 1 : 2;
      const bMatch = b.kelas === kelas ? 0 : !b.kelas ? 1 : 2;
      return aMatch - bMatch || a.nama.localeCompare(b.nama);
    });
  }, [previewData?.waha_groups, pengaturan?.waha_groups, kelas]);

  useEffect(() => {
    if (!open) return;
    if (wahaGroups.length > 0) {
      setSelectedGroupId((prev) =>
        prev && (prev === '__manual__' || wahaGroups.some((g) => g.id === prev))
          ? prev
          : wahaGroups[0].id
      );
    } else {
      setSelectedGroupId('__manual__');
    }
  }, [open, wahaGroups]);

  // Keep unedited reminder drafts synced with checkboxes
  useEffect(() => {
    if (!previewData) return;
    setMessageDrafts((prev) => {
      const next = {...prev};
      for (const r of previewData.recipients) {
        if (manualEditedIds[r.penerima_id]) continue;
        const msg = buildFilteredTeacherMessage(
          r,
          kelas,
          pengaturan,
          senderLabel,
          includeRtRph,
          includeCapaian
        );
        if (msg) next[r.penerima_id] = msg;
      }
      return next;
    });
  }, [
    previewData,
    includeRtRph,
    includeCapaian,
    kelas,
    pengaturan,
    senderLabel,
    manualEditedIds,
  ]);

  const filteredRecipients = useMemo(() => {
    if (!previewData) return [];
    return previewData.recipients.filter(
      (r) => (includeRtRph && r.has_rt_rph_kurang) || (includeCapaian && r.has_capaian_kurang)
    );
  }, [previewData, includeRtRph, includeCapaian]);

  const selectedReminderTargets = useMemo(
    () =>
      filteredRecipients.filter(
        (r) =>
          Boolean(selectedIds[r.penerima_id]) &&
          Boolean(r.nomor_wa) &&
          Boolean((messageDrafts[r.penerima_id] || '').trim())
      ),
    [filteredRecipients, selectedIds, messageDrafts]
  );

  // Default caption for image sharing
  useEffect(() => {
    if (!open || captionEdited) return;
    const judul = pengaturan?.judul_sumatif || 'Penilaian Sumatif';
    if (imageTemplate === 'kelengkapan') {
      const total = loadedCells.length;
      const done = loadedCells.filter((c) => c.lengkap).length;
      setCaption(
        `Rekap Progres Kelengkapan Nilai Kelas *${kelas}* (${judul}).\nStatus saat ini: ${done}/${total} mapel lengkap.`
      );
    } else {
      setCaption(
        `Rekap Daftar Remidi Siswa Kelas *${kelas}* (${judul}). Total ${loadedRemidi.length} item di bawah KKM.`
      );
    }
  }, [open, imageTemplate, kelas, pengaturan?.judul_sumatif, loadedCells, loadedRemidi, captionEdited]);

  // Generate PNG data URL
  const previewImageUrl = useMemo(() => {
    if (!open || mode !== 'image' || loadingImageData || !pengaturan) return '';
    if (imageTemplate === 'kelengkapan') {
      if (loadedCells.length === 0) return '';
      return generateKelengkapanRekapPng({
        kelas,
        pengaturan,
        cells: loadedCells,
        waliNama: user.kelas_wali === kelas ? user.nama : undefined,
        includeCapaian: cpTpAktif,
      });
    }
    return generateRemidiRekapPng({
      kelas,
      pengaturan,
      remidiItems: loadedRemidi,
      waliNama: user.kelas_wali === kelas ? user.nama : undefined,
    });
  }, [open, mode, loadingImageData, imageTemplate, loadedCells, loadedRemidi, kelas, pengaturan, user, cpTpAktif]);

  if (!open) return null;

  const handleToggleAllReminders = (checked: boolean) => {
    const next: Record<string, boolean> = {...selectedIds};
    for (const r of filteredRecipients) {
      next[r.penerima_id] = checked && Boolean(r.nomor_wa);
    }
    setSelectedIds(next);
  };

  const handleSendReminders = async () => {
    if (selectedReminderTargets.length === 0 || sendingReminder) return;
    setSendingReminder(true);
    setReminderResults([]);
    try {
      const res = await apiFetch<{results: ReminderSendResult[]}>('/api/wali/waha/send-reminder', {
        method: 'POST',
        body: JSON.stringify({
          kelas,
          recipients: selectedReminderTargets.map((r) => ({
            penerima_id: r.penerima_id,
            penerima_nama: r.penerima_nama,
            nomor_wa: r.nomor_wa,
            pesan: (messageDrafts[r.penerima_id] || '').trim(),
          })),
        }),
      });
      setReminderResults(res.results);
      const okCount = res.results.filter((r) => r.status === 'terkirim').length;
      const failCount = res.results.length - okCount;
      if (failCount === 0) {
        toast.success(`${okCount} pengingat WhatsApp berhasil dikirim.`);
      } else {
        toast.warning(`${okCount} terkirim, ${failCount} gagal dikirim.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim pengingat WhatsApp.');
    } finally {
      setSendingReminder(false);
    }
  };

  const selectedGroupObj = wahaGroups.find((g) => g.id === selectedGroupId);
  const resolvedTarget =
    selectedGroupId === '__manual__' ? manualTarget.trim() : selectedGroupObj?.chat_id || '';
  const resolvedTargetName =
    selectedGroupId === '__manual__'
      ? manualTarget.trim() || 'Tujuan Manual'
      : selectedGroupObj?.nama || 'Grup WA';

  const downloadFilename =
    imageTemplate === 'kelengkapan'
      ? `rekap-kelengkapan-${kelas}.png`
      : `daftar-remidi-${kelas}.png`;

  const handleSendImage = async () => {
    if (!previewImageUrl || !resolvedTarget || sendingImage) return;
    setSendingImage(true);
    try {
      await apiFetch<{ok: boolean; target: string}>('/api/wali/waha/send-image', {
        method: 'POST',
        body: JSON.stringify({
          kelas,
          target: resolvedTarget,
          target_nama: resolvedTargetName,
          caption: caption.trim(),
          image_data_url: previewImageUrl,
          filename: downloadFilename,
        }),
      });
      toast.success(`Gambar rekap berhasil dikirim ke ${resolvedTargetName}.`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim gambar ke WhatsApp.');
    } finally {
      setSendingImage(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Kirim WhatsApp Kelas ${kelas}`}
    >
      <div className="w-full sm:max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div>
            <div className="text-[11px] font-semibold text-teal-700">
              WhatsApp Wali Kelas · Kelas {kelas}
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
              {mode === 'reminder'
                ? 'Ingatkan Guru Mapel Belum Lengkap'
                : 'Bagikan Gambar Rekap ke Grup WA'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal WhatsApp"
            className="min-h-[36px] min-w-[36px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 py-2.5 sm:px-6 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('reminder')}
              className={`min-h-[36px] px-3 sm:px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'reminder'
                  ? 'bg-white text-teal-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquareText className="w-4 h-4 shrink-0" />
              <span>Ingatkan Guru</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('image')}
              className={`min-h-[36px] px-3 sm:px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'image'
                  ? 'bg-white text-teal-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ImageIcon className="w-4 h-4 shrink-0" />
              <span>Share Gambar Rekap</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {mode === 'reminder' ? (
            <>
              {/* Filter Checkboxes */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeRtRph}
                      onChange={(e) => setIncludeRtRph(e.target.checked)}
                      className="w-4 h-4 accent-teal-700"
                    />
                    <span>Nilai RT / RPH Belum Lengkap</span>
                  </label>
                  {cpTpAktif && (
                    <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeCapaian}
                        onChange={(e) => setIncludeCapaian(e.target.checked)}
                        className="w-4 h-4 accent-teal-700"
                      />
                      <span>Capaian TP Belum Lengkap</span>
                    </label>
                  )}
                </div>

                {filteredRecipients.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleAllReminders(true)}
                      className="text-teal-700 font-semibold hover:underline cursor-pointer"
                    >
                      Pilih Semua
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => handleToggleAllReminders(false)}
                      className="text-slate-600 hover:underline cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                )}
              </div>

              {previewData && previewData.unmapped_mapels.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] sm:text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Mapel belum memiliki Guru Pengampu:</span>{' '}
                    {previewData.unmapped_mapels.map((m) => m.mapel_nama).join(', ')}. Minta Admin
                    memetakan pengampu agar pengingat dapat dikirim otomatis.
                  </div>
                </div>
              )}

              {reminderError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {reminderError}
                </div>
              )}

              {loadingReminder ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs sm:text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                  <span>Memeriksa kelengkapan per guru pengampu...</span>
                </div>
              ) : !includeRtRph && !includeCapaian ? (
                <div className="p-6 rounded-xl border border-slate-200 text-center text-xs sm:text-sm text-slate-500">
                  Centang minimal satu kategori (RT/RPH atau Capaian TP) di atas.
                </div>
              ) : filteredRecipients.length === 0 ? (
                <div className="p-6 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
                  <div className="font-semibold text-sm text-emerald-900">
                    Semua Guru Pengampu Kelas {kelas} Sudah Lengkap!
                  </div>
                  <p className="text-xs text-emerald-800">
                    Tidak ada kekurangan RT/RPH atau Capaian TP untuk kriteria yang dipilih.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredRecipients.map((r) => {
                    const checked = Boolean(selectedIds[r.penerima_id]);
                    return (
                      <div
                        key={r.penerima_id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2.5"
                      >
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!r.nomor_wa}
                            checked={checked && Boolean(r.nomor_wa)}
                            onChange={() =>
                              setSelectedIds((prev) => ({
                                ...prev,
                                [r.penerima_id]: !prev[r.penerima_id],
                              }))
                            }
                            className="mt-0.5 w-4 h-4 accent-teal-700 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-xs sm:text-sm text-slate-900">
                                {r.penerima_nama}
                              </span>
                              <span
                                className={`font-mono text-[11px] ${
                                  r.nomor_wa ? 'text-slate-600' : 'text-red-600 font-semibold'
                                }`}
                              >
                                {r.nomor_wa || 'Nomor WA belum diisi di Admin'}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-amber-800">
                              {r.items
                                .filter(
                                  (it) =>
                                    (includeRtRph && it.kurang_rt_rph > 0) ||
                                    (includeCapaian && it.kurang_capaian > 0)
                                )
                                .map((it) => (
                                  <span
                                    key={it.mapel_id}
                                    className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200"
                                  >
                                    {it.mapel_nama}:{' '}
                                    {includeRtRph && it.kurang_rt_rph > 0
                                      ? `RT/RPH ${it.rt_rph_terisi}/${it.total_siswa}`
                                      : ''}
                                    {includeRtRph &&
                                    it.kurang_rt_rph > 0 &&
                                    includeCapaian &&
                                    it.kurang_capaian > 0
                                      ? ' · '
                                      : ''}
                                    {includeCapaian && it.kurang_capaian > 0
                                      ? `Capaian ${it.capaian_terisi}/${it.total_siswa}`
                                      : ''}
                                  </span>
                                ))}
                            </div>
                          </div>
                        </label>

                        <textarea
                          rows={4}
                          value={messageDrafts[r.penerima_id] || ''}
                          onChange={(e) => {
                            setManualEditedIds((prev) => ({...prev, [r.penerima_id]: true}));
                            setMessageDrafts((prev) => ({
                              ...prev,
                              [r.penerima_id]: e.target.value,
                            }));
                          }}
                          aria-label={`Pesan pengingat untuk ${r.penerima_nama}`}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white p-2.5 text-[11px] sm:text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {reminderResults.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-900">Hasil Pengiriman</div>
                  <div className="divide-y divide-slate-200/70 text-[11px] sm:text-xs">
                    {reminderResults.map((res, idx) => (
                      <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900">{res.penerima_nama}</span>
                          {res.error_detail && (
                            <div className="text-red-700 truncate">{res.error_detail}</div>
                          )}
                        </div>
                        {res.status === 'terkirim' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Terkirim
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700 shrink-0">
                            <XCircle className="w-3.5 h-3.5" />
                            Gagal
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* MODE: SHARE GAMBAR REKAP KE GRUP WA */
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setCaptionEdited(false);
                      setImageTemplate('kelengkapan');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      imageTemplate === 'kelengkapan'
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Progres Kelengkapan Kelas
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCaptionEdited(false);
                      setImageTemplate('remidi');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      imageTemplate === 'remidi'
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Daftar Remidi Siswa
                  </button>
                </div>

                {previewImageUrl && (
                  <a
                    href={previewImageUrl}
                    download={downloadFilename}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh PNG</span>
                  </a>
                )}
              </div>

              {imageTemplate === 'remidi' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] sm:text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Gambar daftar remidi memuat nama siswa dan nilai akhir. Pastikan dikirim ke grup
                    internal guru/wali kelas yang sesuai.
                  </span>
                </div>
              )}

              {imageDataError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {imageDataError}
                </div>
              )}

              {/* Image Preview */}
              <div className="rounded-xl border border-slate-200 bg-slate-100 p-2 sm:p-3 flex items-center justify-center min-h-[180px]">
                {loadingImageData ? (
                  <div className="flex items-center gap-2 text-xs text-slate-600 py-8">
                    <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                    <span>Menyiapkan pratinjau gambar rekap...</span>
                  </div>
                ) : previewImageUrl ? (
                  <img
                    src={previewImageUrl}
                    alt={`Pratinjau gambar rekap kelas ${kelas}`}
                    className="w-full h-auto rounded-lg border border-slate-200 bg-white shadow-xs"
                  />
                ) : (
                  <div className="text-xs text-slate-500 py-8">
                    Data belum tersedia untuk membuat gambar rekap.
                  </div>
                )}
              </div>

              {/* Target WA Group Selector */}
              <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tujuan Pengiriman WhatsApp
                  </label>
                  <select
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-900"
                  >
                    {wahaGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.nama}
                        {g.kelas ? ` (Kelas ${g.kelas})` : ''} — {g.chat_id}
                      </option>
                    ))}
                    <option value="__manual__">
                      Masukkan ID Grup / Nomor WA secara manual...
                    </option>
                  </select>
                  {wahaGroups.length === 0 && (
                    <p className="mt-1 text-[11px] text-amber-800">
                      Belum ada daftar grup WA dari Admin. Anda tetap dapat memasukkan ID Grup
                      (<code className="font-mono">@g.us</code>) atau nomor WA secara manual di
                      bawah, atau minta Admin menambahkan daftar grup di menu{' '}
                      <strong>Admin → Pengaturan &amp; WAHA</strong>.
                    </p>
                  )}
                </div>

                {selectedGroupId === '__manual__' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      ID Grup WA (<code className="font-mono">@g.us</code>) atau Nomor WA Tujuan
                    </label>
                    <input
                      type="text"
                      value={manualTarget}
                      onChange={(e) => setManualTarget(e.target.value)}
                      placeholder="120363xxxxxx@g.us atau 081234567890"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-xs sm:text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Keterangan / Caption Gambar
                  </label>
                  <textarea
                    rows={2}
                    value={caption}
                    onChange={(e) => {
                      setCaptionEdited(true);
                      setCaption(e.target.value);
                    }}
                    placeholder="Tulis pengantar singkat yang menyertai gambar..."
                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-6 border-t border-slate-200 bg-white flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 cursor-pointer"
          >
            Tutup
          </button>

          {mode === 'reminder' ? (
            <button
              type="button"
              disabled={sendingReminder || selectedReminderTargets.length === 0}
              onClick={() => void handleSendReminders()}
              className="w-full sm:w-auto min-h-[42px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {sendingReminder
                  ? 'Mengirim Pengingat...'
                  : `Kirim Pengingat (${selectedReminderTargets.length})`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={sendingImage || !previewImageUrl || !resolvedTarget}
              onClick={() => void handleSendImage()}
              className="w-full sm:w-auto min-h-[42px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {sendingImage ? 'Mengirim Gambar...' : 'Kirim Gambar ke WhatsApp'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
