import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {type FormEvent, useCallback, useEffect, useRef, useState} from 'react';
import {apiFetch, apiFetchCached, getApiCache} from '../lib/api';
import type {
  KelasItem,
  PengaturanData,
  WahaGroupItem,
  WahaLogItem,
  WahaPreviewRecipient,
  WahaTargetType,
} from '../types';
import {useToast} from './ToastProvider';

interface SendResultItem {
  penerima_id: string | null;
  penerima_nama: string;
  nomor_wa: string;
  status: 'terkirim' | 'gagal';
  error_detail: string | null;
}

interface Props {
  pengaturan?: PengaturanData;
  activeKelasList?: KelasItem[];
  readOnly?: boolean;
  canBroadcast?: boolean;
  onPengaturanChanged?: (next: PengaturanData) => void;
}

function buildDefaultBroadcastTemplate(pengaturan?: PengaturanData): string {
  const judul = (pengaturan?.judul_sumatif || 'Asesmen Sumatif Akhir Semester').trim();
  const appName = (pengaturan?.nama_app || 'Nilai Sumatif').trim();
  return `Assalamu'alaikum {nama},\nMohon memperhatikan pengisian nilai ${judul.toLowerCase()} di aplikasi ${appName}. Terima kasih.`;
}

export function AdminWahaPanel({
  pengaturan,
  activeKelasList = [],
  readOnly,
  canBroadcast,
  onPengaturanChanged,
}: Props) {
  const allowBroadcast = canBroadcast ?? !readOnly;
  const toast = useToast();
  const [tipe, setTipe] = useState<WahaTargetType>('pengingat');
  const [broadcastFilter, setBroadcastFilter] = useState('semua_guru');
  const [manualMessage, setManualMessage] = useState(() =>
    buildDefaultBroadcastTemplate(pengaturan)
  );
  const [messageEdited, setMessageEdited] = useState(false);
  const [edgeFnName, setEdgeFnName] = useState(pengaturan?.waha_function_name || 'waha');
  const [savingFn, setSavingFn] = useState(false);

  // WA Group List state (Admin-configured groups for Wali Kelas image sharing)
  const [wahaGroups, setWahaGroups] = useState<WahaGroupItem[]>(
    () => pengaturan?.waha_groups ?? []
  );
  const [newGroupNama, setNewGroupNama] = useState('');
  const [newGroupChatId, setNewGroupChatId] = useState('');
  const [newGroupKelas, setNewGroupKelas] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupNama, setEditGroupNama] = useState('');
  const [editGroupChatId, setEditGroupChatId] = useState('');
  const [editGroupKelas, setEditGroupKelas] = useState('');
  const [savingGroups, setSavingGroups] = useState(false);

  useEffect(() => {
    setWahaGroups(pengaturan?.waha_groups ?? []);
    if (pengaturan?.waha_function_name) {
      setEdgeFnName(pengaturan.waha_function_name);
    }
  }, [pengaturan]);

  useEffect(() => {
    if (!messageEdited) {
      setManualMessage(buildDefaultBroadcastTemplate(pengaturan));
    }
  }, [pengaturan, messageEdited]);

  const [recipients, setRecipients] = useState<WahaPreviewRecipient[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResults, setSendResults] = useState<SendResultItem[]>([]);
  const [logs, setLogs] = useState<WahaLogItem[]>(
    () => getApiCache<{logs: WahaLogItem[]}>('/api/admin/waha/logs')?.logs ?? []
  );
  const [error, setError] = useState('');
  const manualMessageRef = useRef(manualMessage);
  manualMessageRef.current = manualMessage;

  const loadLogs = useCallback(async (force = false) => {
    try {
      const res = await apiFetchCached<{logs: WahaLogItem[]}>('/api/admin/waha/logs', {
        force,
        onRevalidated: (fresh) => setLogs(fresh.logs),
      });
      setLogs(res.logs);
    } catch {
      // ignore log error silently
    }
  }, []);

  const loadPreview = useCallback(async () => {
    setLoadingPreview(true);
    setError('');
    setSendResults([]);
    try {
      const res = await apiFetch<{
        waha_function_name: string;
        recipients: WahaPreviewRecipient[];
      }>('/api/admin/waha/preview', {
        method: 'POST',
        body: JSON.stringify({
          tipe,
          manual_message: manualMessageRef.current,
          target_filter: broadcastFilter,
        }),
      });
      if (res.waha_function_name) {
        setEdgeFnName(res.waha_function_name);
      }
      setRecipients(res.recipients);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyusun pratinjau pesan.');
    } finally {
      setLoadingPreview(false);
    }
  }, [tipe, broadcastFilter]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  useEffect(() => {
    void loadLogs(false);
  }, [loadLogs]);

  const handleSaveEdgeFnName = async () => {
    const clean = edgeFnName.trim();
    if (!clean) return;
    setSavingFn(true);
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({waha_function_name: clean}),
      });
      onPengaturanChanged?.(res.pengaturan);
      toast.success(`Nama Edge Function "${clean}" berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan nama fungsi.');
    } finally {
      setSavingFn(false);
    }
  };

  const persistWahaGroups = async (nextGroups: WahaGroupItem[], successMsg: string) => {
    setSavingGroups(true);
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({waha_groups: nextGroups}),
      });
      setWahaGroups(res.pengaturan.waha_groups ?? nextGroups);
      onPengaturanChanged?.(res.pengaturan);
      toast.success(successMsg);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan daftar grup WA.');
      return false;
    } finally {
      setSavingGroups(false);
    }
  };

  const handleAddWahaGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || savingGroups) return;
    const nama = newGroupNama.trim();
    const chatId = newGroupChatId.trim();
    const kelas = newGroupKelas.trim();
    if (!nama || !chatId) {
      toast.error('Nama grup dan ID Grup WA wajib diisi.');
      return;
    }
    if (wahaGroups.some((g) => g.chat_id.toLowerCase() === chatId.toLowerCase())) {
      toast.error('ID Grup WA tersebut sudah ada dalam daftar.');
      return;
    }
    const nextItem: WahaGroupItem = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nama,
      chat_id: chatId,
      ...(kelas ? {kelas} : {}),
    };
    const ok = await persistWahaGroups(
      [...wahaGroups, nextItem],
      `Grup "${nama}" berhasil ditambahkan.`
    );
    if (ok) {
      setNewGroupNama('');
      setNewGroupChatId('');
      setNewGroupKelas('');
    }
  };

  const handleSaveEditWahaGroup = async (id: string) => {
    if (readOnly || savingGroups) return;
    const nama = editGroupNama.trim();
    const chatId = editGroupChatId.trim();
    const kelas = editGroupKelas.trim();
    if (!nama || !chatId) {
      toast.error('Nama grup dan ID Grup WA wajib diisi.');
      return;
    }
    if (wahaGroups.some((g) => g.id !== id && g.chat_id.toLowerCase() === chatId.toLowerCase())) {
      toast.error('ID Grup WA tersebut sudah dipakai grup lain.');
      return;
    }
    const nextGroups = wahaGroups.map((g) =>
      g.id === id ? {id: g.id, nama, chat_id: chatId, ...(kelas ? {kelas} : {})} : g
    );
    const ok = await persistWahaGroups(nextGroups, `Grup "${nama}" berhasil diperbarui.`);
    if (ok) {
      setEditingGroupId(null);
    }
  };

  const handleDeleteWahaGroup = async (group: WahaGroupItem) => {
    if (readOnly || savingGroups) return;
    const nextGroups = wahaGroups.filter((g) => g.id !== group.id);
    await persistWahaGroups(nextGroups, `Grup "${group.nama}" dihapus.`);
  };

  const toggleRecipient = (idx: number) => {
    setRecipients((prev) =>
      prev.map((r, i) => (i === idx ? {...r, selected: !r.selected} : r))
    );
  };

  const updateRecipientMessage = (idx: number, nextMsg: string) => {
    setRecipients((prev) =>
      prev.map((r, i) => (i === idx ? {...r, pesan: nextMsg} : r))
    );
  };

  const toggleAll = (checked: boolean) => {
    setRecipients((prev) =>
      prev.map((r) => ({...r, selected: checked && Boolean(r.nomor_wa)}))
    );
  };

  const selectedRecipients = recipients.filter((r) => r.selected);

  const handleSend = async (customList?: WahaPreviewRecipient[]) => {
    const targets = customList || selectedRecipients;
    if (targets.length === 0) return;
    setSending(true);
    setError('');
    try {
      const res = await apiFetch<{results: SendResultItem[]}>('/api/admin/waha/send', {
        method: 'POST',
        body: JSON.stringify({
          tipe,
          waha_function_name: edgeFnName.trim() || 'waha',
          recipients: targets.map((t) => ({
            penerima_id: t.penerima_id,
            penerima_nama: t.penerima_nama,
            nomor_wa: t.nomor_wa,
            pesan: t.pesan,
          })),
        }),
      });
      setSendResults(res.results);
      const okCount = res.results.filter((r) => r.status === 'terkirim').length;
      const failCount = res.results.length - okCount;
      if (failCount === 0) {
        toast.success(`${okCount} pesan berhasil dikirim.`);
      } else {
        toast.warning(`${okCount} terkirim, ${failCount} gagal dikirim.`);
      }
      await loadLogs();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim pesan WhatsApp.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  const failedItems = sendResults.filter((r) => r.status === 'gagal');

  const handleRetryFailed = () => {
    const failedKeys = new Set(failedItems.map((f) => `${f.penerima_nama}|${f.nomor_wa}`));
    const retryTargets = recipients.filter((r) =>
      failedKeys.has(`${r.penerima_nama}|${r.nomor_wa}`)
    );
    if (retryTargets.length > 0) {
      void handleSend(retryTargets);
    }
  };

  return (
    <div className="space-y-4">
      {/* Supabase Edge Function Status & Config */}
      <div className="p-3.5 sm:p-4 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Info className="w-4 h-4 sm:w-5 sm:h-5 text-teal-700 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-900">
              {`Terhubung ke Supabase Edge Function "${edgeFnName}"`}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
              Pengiriman pesan memanggil Edge Function WAHA langsung di proyek Supabase Anda.
            </p>
          </div>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
            <label className="text-[11px] sm:text-xs text-slate-600 whitespace-nowrap">
              Edge Function:
            </label>
            <input
              type="text"
              value={edgeFnName}
              onChange={(e) => setEdgeFnName(e.target.value)}
              className="flex-1 min-w-0 sm:flex-none sm:w-32 min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
              placeholder="waha"
            />
            <button
              type="button"
              disabled={savingFn}
              onClick={() => void handleSaveEdgeFnName()}
              className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingFn ? '...' : 'Simpan'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Admin WA Groups List for Wali Kelas Image Sharing */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Users className="w-4 h-4 sm:w-5 sm:h-5 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Daftar Grup WhatsApp (Share Rekap Wali Kelas)
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                Daftarkan ID grup WA sekolah/kelas agar Wali Kelas dapat langsung memilih tujuan saat membagikan gambar rekap progres atau remidi kelas. Format ID grup WAHA: <code className="font-mono bg-slate-100 px-1 rounded">120363xxxxxx@g.us</code>.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
            {wahaGroups.length} grup
          </span>
        </div>

        {pengaturan?.waha_groups_migration_required && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Kolom daftar grup belum aktif di Supabase:</span>{' '}
              Jalankan file{' '}
              <code className="font-mono bg-amber-100 px-1 rounded">
                supabase/migrations/20261210_waha_groups.sql
              </code>{' '}
              di Supabase SQL Editor terlebih dahulu sebelum menyimpan grup WA.
            </div>
          </div>
        )}

        {!readOnly && (
          <form onSubmit={handleAddWahaGroup} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              required
              value={newGroupNama}
              onChange={(e) => setNewGroupNama(e.target.value)}
              placeholder="Nama grup (mis. Grup Dewan Guru)"
              className="sm:col-span-4 min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
            />
            <input
              type="text"
              required
              value={newGroupChatId}
              onChange={(e) => setNewGroupChatId(e.target.value)}
              placeholder="ID Grup (120363...@g.us)"
              className="sm:col-span-4 min-h-[38px] px-3 rounded-xl border border-slate-300 font-mono text-xs sm:text-sm"
            />
            <select
              value={newGroupKelas}
              onChange={(e) => setNewGroupKelas(e.target.value)}
              aria-label="Tag kelas grup WA"
              className="sm:col-span-2 min-h-[38px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm"
            >
              <option value="">Umum / Semua</option>
              {activeKelasList.map((k) => (
                <option key={k.id} value={k.nama}>
                  Kelas {k.nama}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={savingGroups}
              className="sm:col-span-2 min-h-[38px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah</span>
            </button>
          </form>
        )}

        {wahaGroups.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
            Belum ada grup WhatsApp yang didaftarkan. Tambahkan di atas agar muncul di pilihan Wali Kelas.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {wahaGroups.map((g) => {
              const isEditing = editingGroupId === g.id;
              return (
                <div
                  key={g.id}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm bg-white"
                >
                  {isEditing ? (
                    <div className="w-full grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={editGroupNama}
                        onChange={(e) => setEditGroupNama(e.target.value)}
                        className="sm:col-span-4 min-h-[36px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
                      />
                      <input
                        type="text"
                        value={editGroupChatId}
                        onChange={(e) => setEditGroupChatId(e.target.value)}
                        className="sm:col-span-4 min-h-[36px] px-2.5 rounded-lg border border-slate-300 font-mono text-xs"
                      />
                      <select
                        value={editGroupKelas}
                        onChange={(e) => setEditGroupKelas(e.target.value)}
                        className="sm:col-span-2 min-h-[36px] px-2 rounded-lg border border-slate-300 bg-white text-xs"
                      >
                        <option value="">Umum</option>
                        {activeKelasList.map((k) => (
                          <option key={k.id} value={k.nama}>
                            Kelas {k.nama}
                          </option>
                        ))}
                      </select>
                      <div className="sm:col-span-2 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={savingGroups}
                          onClick={() => void handleSaveEditWahaGroup(g.id)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingGroupId(null)}
                          className="min-h-[34px] min-w-[30px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
                          aria-label="Batal edit grup"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {g.nama}
                          {g.kelas && (
                            <span className="ml-1.5 text-[11px] font-medium text-teal-700">
                              · Khusus Kelas {g.kelas}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 truncate mt-0.5">
                          {g.chat_id}
                        </div>
                      </div>
                      {!readOnly && (
                        <div className="flex items-center justify-end gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroupId(g.id);
                              setEditGroupNama(g.nama);
                              setEditGroupChatId(g.chat_id);
                              setEditGroupKelas(g.kelas || '');
                            }}
                            aria-label={`Edit grup ${g.nama}`}
                            className="min-h-[32px] min-w-[32px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={savingGroups}
                            onClick={() => void handleDeleteWahaGroup(g)}
                            aria-label={`Hapus grup ${g.nama}`}
                            className="min-h-[32px] min-w-[32px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* Mode Switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 space-y-3.5">
        <div>
          <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
            Notifikasi & Broadcast WhatsApp (WAHA)
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
            Semua pesan ditampilkan dalam pratinjau terlebih dahulu sebelum dikirim.
          </p>
        </div>

        <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl max-w-full">
          {(
            [
              {id: 'pengingat', label: 'Pengingat Guru'},
              {id: 'wali_lengkap', label: 'Kabar Wali Kelas'},
              {id: 'ringkasan', label: 'Ringkasan Admin'},
              {id: 'broadcast', label: 'Broadcast Manual'},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTipe(t.id)}
              className={`min-h-[36px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tipe === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tipe === 'broadcast' && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <label className="text-xs font-semibold text-slate-700">
                Kelompok Penerima Broadcast
              </label>
              <select
                value={broadcastFilter}
                onChange={(e) => setBroadcastFilter(e.target.value)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
              >
                <option value="semua_guru">Semua Akun Aktif (Guru & Admin)</option>
                <option value="guru_saja">Hanya Guru</option>
                <option value="wali_kelas">Hanya Wali Kelas</option>
                <option value="belum_lengkap">Guru Belum Lengkap Input</option>
              </select>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-xs font-semibold text-slate-700">Isi Pesan Manual</label>
                <div className="flex items-center gap-2.5 text-[10px] sm:text-[11px] text-slate-500">
                  <span>
                    Variabel: <code className="font-mono">{'{nama}'}</code>,{' '}
                    <code className="font-mono">{'{kelas_wali}'}</code>
                  </span>
                  {messageEdited && (
                    <button
                      type="button"
                      onClick={() => {
                        setMessageEdited(false);
                        setManualMessage(buildDefaultBroadcastTemplate(pengaturan));
                      }}
                      className="text-teal-700 font-semibold hover:underline cursor-pointer"
                    >
                      Reset Templat
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={4}
                value={manualMessage}
                onChange={(e) => {
                  setMessageEdited(true);
                  setManualMessage(e.target.value);
                }}
                placeholder="Ketik pengumuman atau instruksi untuk guru..."
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <button
              type="button"
              onClick={loadPreview}
              className="inline-flex items-center gap-2 min-h-[38px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Terapkan ke Pratinjau Penerima</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Preview List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
              Pratinjau Penerima ({selectedRecipients.length}/{recipients.length} dipilih)
            </h3>
            {recipients.length > 0 && (
              <div className="flex items-center gap-2 text-[11px] sm:text-xs">
                <button
                  type="button"
                  onClick={() => toggleAll(true)}
                  className="text-teal-700 font-medium hover:underline cursor-pointer"
                >
                  Pilih Semua
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => toggleAll(false)}
                  className="text-slate-600 hover:underline cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!allowBroadcast || sending || selectedRecipients.length === 0}
            onClick={() => void handleSend()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[44px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>
              {readOnly
                ? 'Hanya Baca (Panitia)'
                : sending
                  ? 'Mengirim...'
                  : `Kirim Sekarang (${selectedRecipients.length})`}
            </span>
          </button>
        </div>

        {loadingPreview ? (
          <div className="p-5 text-center text-xs sm:text-sm text-slate-500">
            Menyusun pratinjau...
          </div>
        ) : recipients.length === 0 ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            {tipe === 'pengingat'
              ? 'Semua guru sudah melengkapi nilainya.'
              : tipe === 'wali_lengkap'
                ? 'Belum ada kelas yang lengkap 100% seluruh mapelnya.'
                : 'Tidak ada penerima yang memenuhi kriteria.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recipients.map((rec, idx) => (
              <div key={`${rec.penerima_id}-${idx}`} className="p-3.5 sm:p-4 space-y-2">
                <div className="flex items-start justify-between gap-2.5">
                  <label className="flex items-start gap-2.5 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      disabled={!rec.nomor_wa}
                      checked={rec.selected}
                      onChange={() => toggleRecipient(idx)}
                      className="mt-1 w-4 h-4 accent-teal-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-xs sm:text-sm text-slate-900">
                        {rec.penerima_nama}
                      </div>
                      <div className="text-[11px] sm:text-xs text-slate-500">
                        <span className="font-mono tabular-nums">
                          {rec.nomor_wa || 'Nomor WA kosong'}
                        </span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>{rec.detail_ringkas}</span>
                      </div>
                    </div>
                  </label>
                </div>

                <textarea
                  rows={3}
                  value={rec.pesan}
                  onChange={(e) => updateRecipientMessage(idx, e.target.value)}
                  aria-label={`Pratinjau pesan untuk ${rec.penerima_nama}`}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white p-2.5 text-[11px] sm:text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Send Result Feedback */}
      {sendResults.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
              Hasil Pengiriman Terbaru
            </h3>
            {failedItems.length > 0 && (
              <button
                type="button"
                disabled={sending}
                onClick={handleRetryFailed}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Kirim Ulang yang Gagal ({failedItems.length})</span>
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 text-[11px] sm:text-xs">
            {sendResults.map((res, i) => (
              <div key={i} className="py-2 flex items-center justify-between gap-3">
                <div>
                  <span className="font-semibold text-slate-900">{res.penerima_nama}</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="font-mono text-slate-600">{res.nomor_wa}</span>
                  {res.error_detail && (
                    <div className="text-slate-500 mt-0.5">{res.error_detail}</div>
                  )}
                </div>
                {res.status === 'terkirim' ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                    Terkirim
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-semibold text-red-700 shrink-0">
                    <XCircle className="w-4 h-4" />
                    Gagal
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Logs */}
      {logs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 sm:px-5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
              Riwayat Notifikasi Terakhir
            </h3>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="text-xs text-teal-700 font-medium hover:underline cursor-pointer"
            >
              Segarkan
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-[11px] sm:text-xs">
            {logs.slice(0, 15).map((log) => (
              <div key={log.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">
                    {log.penerima_nama} · <span className="font-mono">{log.nomor_wa}</span>
                  </div>
                  <div className="text-slate-500 truncate mt-0.5">
                    {log.tipe} · {new Date(log.dikirim_pada).toLocaleString('id-ID')}
                    {log.error_detail ? ` · ${log.error_detail}` : ''}
                  </div>
                </div>
                <span
                  className={`font-semibold shrink-0 ${
                    log.status === 'terkirim' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {log.status === 'terkirim' ? 'Terkirim' : 'Gagal'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
