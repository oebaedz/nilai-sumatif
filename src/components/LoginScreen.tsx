import {BookOpenCheck, Delete, Lock, Search, Shield, UserCheck, X} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {ApiError, apiFetch} from '../lib/api';
import type {LoginCandidate, PengaturanData, SessionUser} from '../types';
import {PWAInstallButton} from './PWAInstallButton';
import {useToast} from './ToastProvider';

interface Props {
  pengaturan?: PengaturanData;
  onSuccess: (token: string, user: SessionUser, pengaturan: PengaturanData) => void;
}

export function LoginScreen({pengaturan, onSuccess}: Props) {
  const toast = useToast();
  const [candidates, setCandidates] = useState<LoginCandidate[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lockedMessage, setLockedMessage] = useState('');

  // Admin modal state (moved out of main user list into navbar)
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [selectedAdminId, setSelectedAdminId] = useState<string>('');
  const [adminPin, setAdminPin] = useState('');
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminLockedMessage, setAdminLockedMessage] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch<{users?: LoginCandidate[]}>('/api/auth/users')
      .then((res) => {
        if (!active) return;
        setCandidates(Array.isArray(res?.users) ? res.users : []);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Gagal memuat daftar guru.';
        setError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (active) setLoadingUsers(false);
      });
    return () => {
      active = false;
    };
  }, [toast]);

  const safeCandidates = useMemo(
    () => (Array.isArray(candidates) ? candidates : []),
    [candidates]
  );

  const nonAdminCandidates = useMemo(
    () => safeCandidates.filter((c) => c.role !== 'admin'),
    [safeCandidates]
  );

  const adminCandidates = useMemo(
    () => safeCandidates.filter((c) => c.role === 'admin'),
    [safeCandidates]
  );

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return nonAdminCandidates;
    return nonAdminCandidates.filter(
      (c) =>
        c.nama.toLowerCase().includes(q) ||
        (c.kelas_wali && c.kelas_wali.toLowerCase().includes(q))
    );
  }, [nonAdminCandidates, search]);

  const selectedUser = useMemo(
    () => nonAdminCandidates.find((c) => c.id === selectedId) || null,
    [nonAdminCandidates, selectedId]
  );

  const selectedAdmin = useMemo(
    () => adminCandidates.find((c) => c.id === selectedAdminId) || null,
    [adminCandidates, selectedAdminId]
  );

  const submitLoginFor = async (
    targetUser: LoginCandidate | null,
    pinValue: string,
    mode: 'regular' | 'admin'
  ) => {
    const setErr = mode === 'admin' ? setAdminError : setError;
    const setLocked = mode === 'admin' ? setAdminLockedMessage : setLockedMessage;
    const setPinFn = mode === 'admin' ? setAdminPin : setPin;
    const setSubFn = mode === 'admin' ? setAdminSubmitting : setSubmitting;

    if (!targetUser) {
      setErr(
        mode === 'admin'
          ? 'Silakan pilih akun Admin terlebih dahulu.'
          : 'Silakan pilih nama Anda terlebih dahulu.'
      );
      return;
    }
    if (!/^\d{4}$/.test(pinValue)) return;

    setSubFn(true);
    setErr('');
    setLocked('');
    try {
      const res = await apiFetch<{
        token: string;
        user: SessionUser;
        pengaturan: PengaturanData;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({userId: targetUser.id, pin: pinValue}),
      });
      toast.success(`Selamat datang, ${res.user.nama}`);
      onSuccess(res.token, res.user, res.pengaturan);
    } catch (err) {
      setPinFn('');
      const msg = err instanceof Error ? err.message : 'PIN tidak sesuai.';
      if (err instanceof ApiError && err.locked) {
        setLocked(msg);
        setCandidates((prev) =>
          prev.map((c) => (c.id === targetUser.id ? {...c, terkunci: true} : c))
        );
      } else {
        setErr(msg);
      }
      toast.error(msg);
    } finally {
      setSubFn(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (!selectedUser || selectedUser.terkunci || submitting) return;
    if (pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError('');
    if (next.length === 4) {
      void submitLoginFor(selectedUser, next, 'regular');
    }
  };

  const handleBackspace = () => {
    if (submitting) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleAdminDigit = (digit: string) => {
    if (!selectedAdmin || selectedAdmin.terkunci || adminSubmitting) return;
    if (adminPin.length >= 4) return;
    const next = adminPin + digit;
    setAdminPin(next);
    setAdminError('');
    if (next.length === 4) {
      void submitLoginFor(selectedAdmin, next, 'admin');
    }
  };

  const handleAdminBackspace = () => {
    if (adminSubmitting) return;
    setAdminPin((prev) => prev.slice(0, -1));
  };

  const openAdminModal = () => {
    setAdminPin('');
    setAdminError('');
    let initialId = selectedAdminId;
    if (!initialId && adminCandidates.length === 1) {
      initialId = adminCandidates[0].id;
      setSelectedAdminId(initialId);
    }
    const found = adminCandidates.find((c) => c.id === initialId);
    setAdminLockedMessage(
      found?.terkunci
        ? 'Akun Admin ini sedang terkunci karena salah PIN 5 kali.'
        : ''
    );
    setShowAdminModal(true);
  };

  const closeAdminModal = () => {
    if (adminSubmitting) return;
    setShowAdminModal(false);
    setAdminPin('');
    setAdminError('');
    setAdminLockedMessage('');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (showAdminModal) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (adminPin.length > 0) {
            setAdminPin('');
          } else {
            closeAdminModal();
          }
          return;
        }
        if (!selectedAdmin || selectedAdmin.terkunci || adminSubmitting) return;
        if (/^\d$/.test(e.key)) {
          e.preventDefault();
          if (adminPin.length >= 4) return;
          const next = adminPin + e.key;
          setAdminPin(next);
          setAdminError('');
          if (next.length === 4) {
            void submitLoginFor(selectedAdmin, next, 'admin');
          }
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          setAdminPin((prev) => prev.slice(0, -1));
        }
        return;
      }

      if (!selectedUser || selectedUser.terkunci || submitting) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        if (pin.length >= 4) return;
        const next = pin + e.key;
        setPin(next);
        setError('');
        if (next.length === 4) {
          void submitLoginFor(selectedUser, next, 'regular');
        }
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        setPin('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const appName = pengaturan?.nama_app || 'Nilai Sumatif';
  const schoolName = pengaturan?.nama_sekolah || 'SMP Darul Lughah Wal Karomah';

  const formatRoleLabel = (item: LoginCandidate) => {
    const base = item.role === 'admin' ? 'Admin' : item.role === 'panitia' ? 'Panitia' : 'Guru';
    return item.kelas_wali ? `${base} · Wali ${item.kelas_wali}` : base;
  };

  const handleSelectCandidate = (nextId: string) => {
    setSelectedId(nextId);
    setPin('');
    setError('');
    const found = nonAdminCandidates.find((c) => c.id === nextId);
    setLockedMessage(
      found?.terkunci
        ? 'Akun ini sedang terkunci karena salah PIN 5 kali. Hubungi Admin untuk membuka kunci dan mereset PIN.'
        : ''
    );
  };

  const handleSelectAdmin = (nextId: string) => {
    setSelectedAdminId(nextId);
    setAdminPin('');
    setAdminError('');
    const found = adminCandidates.find((c) => c.id === nextId);
    setAdminLockedMessage(
      found?.terkunci ? 'Akun Admin ini sedang terkunci karena salah PIN 5 kali.' : ''
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-3.5 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {pengaturan?.logo_url ? (
              <img
                src={pengaturan.logo_url}
                alt={appName}
                className="w-7 h-7 rounded-md object-contain shrink-0"
              />
            ) : (
              <BookOpenCheck className="w-5 h-5 text-teal-700 shrink-0" />
            )}
            <div className="min-w-0 leading-tight">
              <div className="font-display font-bold text-sm sm:text-base text-slate-900 truncate">
                {appName}
              </div>
              <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                {schoolName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={openAdminModal}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>Admin</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-3 sm:p-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-stretch">
          {/* Step 1: Select Name (Guru & Panitia only) */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col">
            <div className="text-[11px] sm:text-xs font-medium text-teal-700 truncate">
              {schoolName}
            </div>
            <h1 className="mt-0.5 font-display text-lg sm:text-2xl font-bold text-slate-900">
              Masuk Guru & Panitia
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
              Pilih nama Anda, lalu masukkan PIN 4 digit.
            </p>

            {/* Mobile Mode: Native Select Dropdown */}
            <div className="mt-3 lg:hidden">
              <label
                htmlFor="mobile-login-user-select"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Pilih Nama Pengguna
              </label>
              <select
                id="mobile-login-user-select"
                value={selectedId}
                disabled={loadingUsers}
                onChange={(e) => handleSelectCandidate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-teal-700"
              >
                <option value="">
                  {loadingUsers ? 'Memuat daftar nama...' : '— Pilih nama guru / panitia —'}
                </option>
                {nonAdminCandidates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nama} ({formatRoleLabel(item)}){item.terkunci ? ' [Terkunci]' : ''}
                  </option>
                ))}
              </select>
              {selectedUser && (
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 px-1">
                  <span>{formatRoleLabel(selectedUser)}</span>
                  {selectedUser.terkunci && (
                    <span className="text-red-600 font-medium">Terkunci</span>
                  )}
                </div>
              )}
            </div>

            {/* Desktop Mode: Search + Scrollable List */}
            <div className="hidden lg:flex lg:flex-col lg:flex-1">
              <div className="mt-4 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  autoComplete="off"
                  name="search-guru-nocred"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama guru, panitia, atau kelas wali..."
                  className="w-full min-h-[44px] pl-9 pr-3.5 rounded-xl border border-slate-300 text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-teal-700"
                />
              </div>

              <div className="mt-3 flex-1 min-h-[200px] max-h-[320px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {loadingUsers ? (
                  <div className="p-5 text-center text-sm text-slate-500">
                    Memuat daftar nama...
                  </div>
                ) : filteredCandidates.length === 0 ? (
                  <div className="p-5 text-center text-sm text-slate-500">
                    Tidak ada nama yang cocok dengan pencarian.
                  </div>
                ) : (
                  filteredCandidates.map((item) => {
                    const isSelected = item.id === selectedId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectCandidate(item.id)}
                        className={`w-full min-h-[48px] px-3.5 py-2 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-teal-50 text-teal-950'
                            : 'bg-white hover:bg-slate-50 text-slate-900'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-sm truncate">{item.nama}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            <span>{formatRoleLabel(item)}</span>
                            {item.terkunci && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="text-red-600 font-medium">Terkunci</span>
                              </>
                            )}
                          </div>
                        </div>
                        {item.terkunci ? (
                          <Lock className="w-4 h-4 text-red-600 shrink-0" />
                        ) : isSelected ? (
                          <UserCheck className="w-4 h-4 text-teal-700 shrink-0" />
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </section>

          {/* Step 2: 4-Digit PIN Keypad */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col justify-between">
            <div>
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">
                {selectedUser ? 'Nama terpilih' : 'Belum memilih nama'}
              </div>
              <div className="mt-0.5 font-display font-bold text-base sm:text-lg text-slate-900 truncate min-h-[26px]">
                {selectedUser ? selectedUser.nama : 'Pilih nama di sebelah'}
              </div>

              {/* 4-dot PIN display */}
              <div className="mt-4 flex items-center justify-center gap-2.5 sm:gap-3">
                {[0, 1, 2, 3].map((idx) => {
                  const filled = idx < pin.length;
                  return (
                    <div
                      key={idx}
                      className={`w-11 h-12 sm:w-12 sm:h-14 rounded-xl border flex items-center justify-center font-mono text-xl sm:text-2xl font-bold transition-colors ${
                        filled
                          ? 'border-teal-700 bg-teal-50 text-teal-900'
                          : 'border-slate-300 bg-slate-50 text-slate-300'
                      }`}
                    >
                      {filled ? '•' : ''}
                    </div>
                  );
                })}
              </div>

              <p className="mt-2.5 text-center text-[11px] sm:text-xs text-slate-400">
                Ketuk angka di bawah atau ketik di keyboard
              </p>

              {lockedMessage && (
                <div className="mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-[11px] sm:text-xs text-red-800 leading-relaxed">
                  {lockedMessage}
                </div>
              )}
              {error && (
                <div className="mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-[11px] sm:text-xs text-red-800 leading-relaxed">
                  {error}
                </div>
              )}
            </div>

            {/* Tactile Numeric Keypad */}
            <div className="mt-4 grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={!selectedUser || selectedUser.terkunci || submitting}
                  onClick={() => handleDigit(digit)}
                  className="min-h-[46px] sm:min-h-[50px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.97] text-base sm:text-lg font-mono font-semibold text-slate-900 disabled:opacity-40 transition cursor-pointer"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={!pin || submitting}
                onClick={() => setPin('')}
                className="min-h-[46px] sm:min-h-[50px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] sm:text-xs font-medium text-slate-600 disabled:opacity-40 transition cursor-pointer"
              >
                Bersihkan
              </button>
              <button
                type="button"
                disabled={!selectedUser || selectedUser.terkunci || submitting}
                onClick={() => handleDigit('0')}
                className="min-h-[46px] sm:min-h-[50px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.97] text-base sm:text-lg font-mono font-semibold text-slate-900 disabled:opacity-40 transition cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                disabled={!pin || submitting}
                onClick={handleBackspace}
                aria-label="Hapus satu digit"
                className="min-h-[46px] sm:min-h-[50px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 disabled:opacity-40 transition cursor-pointer"
              >
                <Delete className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </section>
        </div>
      </main>

      {/* Admin Login Modal triggered from Navbar */}
      {showAdminModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={closeAdminModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-login-title"
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl p-4 sm:p-6 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4 text-teal-700" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="admin-login-title"
                    className="font-display font-bold text-base text-slate-900 truncate"
                  >
                    Masuk Admin
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Pilih akun Admin lalu masukkan PIN 4 digit
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAdminModal}
                aria-label="Tutup dialog login admin"
                className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Admin List */}
            <div className="mt-4 max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {loadingUsers ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Memuat daftar admin...
                </div>
              ) : adminCandidates.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Belum ada akun Admin aktif.
                </div>
              ) : (
                adminCandidates.map((item) => {
                  const isSelected = item.id === selectedAdminId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectAdmin(item.id)}
                      className={`w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-teal-50 text-teal-950'
                          : 'bg-white hover:bg-slate-50 text-slate-900'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-xs sm:text-sm truncate">{item.nama}</div>
                        <div className="text-[11px] text-slate-500">
                          <span>Admin</span>
                          {item.terkunci && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span className="text-red-600 font-medium">Terkunci</span>
                            </>
                          )}
                        </div>
                      </div>
                      {item.terkunci ? (
                        <Lock className="w-4 h-4 text-red-600 shrink-0" />
                      ) : isSelected ? (
                        <UserCheck className="w-4 h-4 text-teal-700 shrink-0" />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            {/* Admin PIN Display & Keypad */}
            <div className="mt-4">
              <div className="text-center text-xs font-medium text-slate-600 truncate">
                {selectedAdmin ? `PIN untuk ${selectedAdmin.nama}` : 'Pilih akun Admin di atas'}
              </div>

              <div className="mt-2.5 flex items-center justify-center gap-2.5">
                {[0, 1, 2, 3].map((idx) => {
                  const filled = idx < adminPin.length;
                  return (
                    <div
                      key={idx}
                      className={`w-10 h-11 rounded-xl border flex items-center justify-center font-mono text-xl font-bold transition-colors ${
                        filled
                          ? 'border-teal-700 bg-teal-50 text-teal-900'
                          : 'border-slate-300 bg-slate-50 text-slate-300'
                      }`}
                    >
                      {filled ? '•' : ''}
                    </div>
                  );
                })}
              </div>

              {adminLockedMessage && (
                <div className="mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
                  {adminLockedMessage}
                </div>
              )}
              {adminError && (
                <div className="mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
                  {adminError}
                </div>
              )}

              <div className="mt-3.5 grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    disabled={!selectedAdmin || selectedAdmin.terkunci || adminSubmitting}
                    onClick={() => handleAdminDigit(digit)}
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.97] text-base font-mono font-semibold text-slate-900 disabled:opacity-40 transition cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!adminPin || adminSubmitting}
                  onClick={() => setAdminPin('')}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-600 disabled:opacity-40 transition cursor-pointer"
                >
                  Bersihkan
                </button>
                <button
                  type="button"
                  disabled={!selectedAdmin || selectedAdmin.terkunci || adminSubmitting}
                  onClick={() => handleAdminDigit('0')}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.97] text-base font-mono font-semibold text-slate-900 disabled:opacity-40 transition cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  disabled={!adminPin || adminSubmitting}
                  onClick={handleAdminBackspace}
                  aria-label="Hapus satu digit PIN Admin"
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 disabled:opacity-40 transition cursor-pointer"
                >
                  <Delete className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
