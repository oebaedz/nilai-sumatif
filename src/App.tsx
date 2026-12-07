/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BookOpenCheck,
  CheckSquare,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Shield,
  Table2,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {AdminHubView} from './components/AdminHubView';
import {CompletenessView} from './components/CompletenessView';
import {DashboardView} from './components/DashboardView';
import {GradeInputView} from './components/GradeInputView';
import {LegerRemidiView} from './components/LegerRemidiView';
import {LoginScreen} from './components/LoginScreen';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {SetupGuideScreen} from './components/SetupGuideScreen';
import {TeacherHomeView} from './components/TeacherHomeView';
import {useToast} from './components/ToastProvider';
import {apiFetch, setAuthToken, setPreviewUserId} from './lib/api';
import type {LoginCandidate, PengaturanData, SessionUser, SystemStatus} from './types';

type MainNavTab = 'dasbor' | 'input' | 'leger' | 'kelengkapan' | 'admin';

export default function App() {
  const toast = useToast();
  const [systemStatus, setSystemStatus] = useState<(SystemStatus & {schema_sql?: string}) | null>(
    null
  );
  const [checkingSystem, setCheckingSystem] = useState(true);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [pengaturan, setPengaturan] = useState<PengaturanData | null>(null);
  const [previewCandidates, setPreviewCandidates] = useState<LoginCandidate[]>([]);

  const [activeTab, setActiveTab] = useState<MainNavTab>('dasbor');
  const [selectedInputTarget, setSelectedInputTarget] = useState<{
    kelas: string;
    mapelId: string;
  } | null>(null);
  const [legerInitialKelas, setLegerInitialKelas] = useState<string | undefined>(undefined);

  const activeBranding = pengaturan || systemStatus?.pengaturan;

  // Sync browser tab title & favicon with Sekolah/App branding
  useEffect(() => {
    if (!activeBranding) return;
    const appTitle = activeBranding.nama_app || 'Nilai Sumatif';
    const schoolTitle = activeBranding.nama_sekolah || 'SMP Darul Lughah Wal Karomah';
    document.title = `${appTitle} — ${schoolTitle}`;

    const iconHref = activeBranding.logo_url || '/icon.svg';
    let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = iconHref;
  }, [activeBranding]);

  const loadPreviewSession = useCallback(async (userId?: string) => {
    setPreviewUserId(userId || null);
    const previewRes = await apiFetch<{
      user: SessionUser | null;
      pengaturan: PengaturanData;
      candidates: LoginCandidate[];
    }>(`/api/preview/session${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`);
    if (previewRes.user) {
      const nextUser = previewRes.user;
      setPreviewUserId(nextUser.id);
      setUser(nextUser);
      setPengaturan(previewRes.pengaturan);
      setPreviewCandidates(previewRes.candidates);
      setSelectedInputTarget(null);
      setLegerInitialKelas(undefined);
      setActiveTab((prev) => {
        if (!userId) return 'dasbor';
        if (nextUser.role !== 'admin' && nextUser.role !== 'panitia' && prev === 'admin') {
          return 'dasbor';
        }
        if (nextUser.role === 'guru' && !nextUser.kelas_wali && prev === 'kelengkapan') {
          return 'dasbor';
        }
        return prev;
      });
    }
  }, []);

  const checkSystem = useCallback(async () => {
    setCheckingSystem(true);
    try {
      const res = await apiFetch<SystemStatus & {schema_sql?: string}>('/api/system/status');
      setSystemStatus(res);

      // When login is disabled (pre-production local or preview mode), bypass login directly
      if (res.login_disabled && (res.local_mode || (res.schema_ready && res.has_admin))) {
        await loadPreviewSession();
      } else if (!res.login_disabled && (res.local_mode || (res.schema_ready && res.has_admin))) {
        try {
          const meRes = await apiFetch<{user: SessionUser; pengaturan: PengaturanData}>('/api/me');
          if (meRes.user) {
            setUser(meRes.user);
            setPengaturan(meRes.pengaturan);
          }
        } catch {
          // No active cookie session — show login screen
        }
      }
    } catch {
      setSystemStatus({
        supabase_configured: false,
        schema_ready: false,
        has_admin: false,
        local_mode: true,
        login_disabled: true,
        waha_function_name: 'waha',
        error_message: 'Gagal memeriksa status server.',
      });
    } finally {
      setCheckingSystem(false);
    }
  }, [loadPreviewSession]);

  useEffect(() => {
    void checkSystem();
  }, [checkSystem]);

  const handleAuthenticated = (
    token: string,
    loggedUser: SessionUser,
    nextPengaturan: PengaturanData
  ) => {
    setAuthToken(token);
    setUser(loggedUser);
    setPengaturan(nextPengaturan);
    setActiveTab('dasbor');
    setSelectedInputTarget(null);
    setLegerInitialKelas(undefined);
    setSystemStatus((prev) => (prev ? {...prev, has_admin: true} : prev));
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', {method: 'POST'});
    } catch {
      // ignore logout network errors
    }
    setAuthToken(null);
    setUser(null);
    setSelectedInputTarget(null);
    setLegerInitialKelas(undefined);
    toast.info('Anda telah keluar dari aplikasi.');
  };

  if (checkingSystem || !systemStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-xs sm:text-sm font-medium text-slate-600">
          Memuat aplikasi...
        </div>
      </div>
    );
  }

  // Only show Supabase schema / admin bootstrap screen if NOT in local mode and Supabase setup is incomplete
  if (
    !systemStatus.local_mode &&
    (!systemStatus.supabase_configured || !systemStatus.schema_ready || !systemStatus.has_admin)
  ) {
    return (
      <>
        <SetupGuideScreen
          status={systemStatus}
          onRetry={() => void checkSystem()}
          onBootstrapped={handleAuthenticated}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (!user || !pengaturan) {
    return (
      <>
        <LoginScreen
          pengaturan={systemStatus.pengaturan}
          localMode={systemStatus.local_mode}
          onSuccess={handleAuthenticated}
        />
        <OfflineIndicator />
      </>
    );
  }

  const isAdminOrPanitia = user.role === 'admin' || user.role === 'panitia';
  const canSeeKelengkapan = isAdminOrPanitia || Boolean(user.kelas_wali);
  const navItems: Array<{id: MainNavTab; label: string; mobileLabel: string; icon: typeof LayoutDashboard}> = [
    {id: 'dasbor', label: 'Dasbor', mobileLabel: 'Dasbor', icon: LayoutDashboard},
    {id: 'input', label: 'Input Nilai', mobileLabel: 'Input', icon: ClipboardList},
    {id: 'leger', label: 'Leger', mobileLabel: 'Leger', icon: Table2},
    ...(canSeeKelengkapan
      ? [
          {
            id: 'kelengkapan' as const,
            label: 'Kelengkapan',
            mobileLabel: 'Cek Nilai',
            icon: CheckSquare,
          },
        ]
      : []),
    ...(isAdminOrPanitia
      ? [{id: 'admin' as const, label: 'Admin', mobileLabel: 'Admin', icon: Shield}]
      : []),
  ];

  const isPreviewNoLogin = systemStatus.login_disabled;
  const appName = pengaturan.nama_app || 'Nilai Sumatif';
  const schoolName = pengaturan.nama_sekolah || 'SMP Darul Lughah Wal Karomah';

  const formatUserRole = (role: SessionUser['role'], kelasWali: string | null) => {
    const base = role === 'admin' ? 'Admin' : role === 'panitia' ? 'Panitia' : 'Guru';
    return kelasWali ? `${base} · Wali ${kelasWali}` : base;
  };

  const navGridColsClass =
    navItems.length === 5
      ? 'grid-cols-5'
      : navItems.length === 4
        ? 'grid-cols-4'
        : 'grid-cols-3';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 min-h-screen sticky top-0 h-screen">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
          {pengaturan.logo_url ? (
            <img
              src={pengaturan.logo_url}
              alt={appName}
              className="w-8 h-8 rounded-lg object-contain shrink-0"
            />
          ) : (
            <BookOpenCheck className="w-5 h-5 text-teal-700 shrink-0" />
          )}
          <div className="min-w-0 leading-tight">
            <div className="font-display font-bold text-base text-slate-900 truncate">
              {appName}
            </div>
            <div className="text-[11px] text-slate-500 truncate">{schoolName}</div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'input') setSelectedInputTarget(null);
                }}
                className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-50 text-teal-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          {isPreviewNoLogin && previewCandidates.length > 0 ? (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Peran Preview ({systemStatus.local_mode ? 'Data Lokal' : 'Tanpa Login'})
              </label>
              <select
                value={user.id}
                onChange={(e) => void loadPreviewSession(e.target.value)}
                aria-label="Ganti peran pengguna preview"
                className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                {previewCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nama} ({formatUserRole(c.role, c.kelas_wali)})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <div className="text-sm font-semibold text-slate-900 truncate">{user.nama}</div>
              <div className="text-xs text-slate-500 mt-0.5">
                {formatUserRole(user.role, user.kelas_wali)}
              </div>
            </div>
          )}

          <PWAInstallButton compact />

          {!isPreviewNoLogin && (
            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract (Mobile compact <= 56px, Desktop 3-zone) */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 h-14 lg:h-16 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 lg:hidden">
            {pengaturan.logo_url ? (
              <img
                src={pengaturan.logo_url}
                alt={appName}
                className="w-6 h-6 rounded-md object-contain shrink-0"
              />
            ) : (
              <BookOpenCheck className="w-4 h-4 text-teal-700 shrink-0" />
            )}
            <div className="min-w-0 leading-tight">
              <div className="font-display font-bold text-xs sm:text-sm text-slate-900 truncate">
                {appName}
              </div>
              <div className="text-[10px] text-slate-500 truncate">{schoolName}</div>
            </div>
          </div>

          <div className="hidden lg:block text-sm font-medium text-slate-700 truncate">
            {pengaturan.judul_sumatif}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {isPreviewNoLogin && previewCandidates.length > 0 && (
              <select
                value={user.id}
                onChange={(e) => void loadPreviewSession(e.target.value)}
                aria-label="Pilih peran preview"
                className="lg:hidden max-w-[125px] min-h-[32px] px-2 rounded-lg border border-slate-300 bg-slate-50 text-[10px] font-semibold text-slate-900 truncate"
              >
                {previewCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatUserRole(c.role, c.kelas_wali)}: {c.nama}
                  </option>
                ))}
              </select>
            )}

            <span
              className={`inline-flex items-center rounded-lg border px-2 py-1 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-semibold whitespace-nowrap ${
                pengaturan.input_dibuka
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-amber-50 border-amber-300 text-amber-800'
              }`}
            >
              {pengaturan.input_dibuka ? 'Input Dibuka' : 'Input Ditutup'}
            </span>

            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>

            {!isPreviewNoLogin && (
              <button
                type="button"
                onClick={handleLogout}
                className="lg:hidden min-h-[36px] min-w-[36px] rounded-xl text-slate-600 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Keluar"
                title="Keluar"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto p-3 sm:p-6 lg:p-8 pb-20 lg:pb-10">
          {activeTab === 'dasbor' && (
            <DashboardView
              key={user.id}
              user={user}
              onGoToInput={() => setActiveTab('input')}
              onOpenLegerKelas={(kelas) => {
                setLegerInitialKelas(kelas);
                setActiveTab('leger');
              }}
              onOpenKelengkapan={() => setActiveTab('kelengkapan')}
              onOpenAdmin={isAdminOrPanitia ? () => setActiveTab('admin') : undefined}
            />
          )}

          {activeTab === 'input' &&
            (selectedInputTarget ? (
              <GradeInputView
                key={`${user.id}-${selectedInputTarget.kelas}-${selectedInputTarget.mapelId}`}
                kelas={selectedInputTarget.kelas}
                mapelId={selectedInputTarget.mapelId}
                onBack={() => setSelectedInputTarget(null)}
              />
            ) : (
              <TeacherHomeView
                key={user.id}
                user={user}
                pengaturan={pengaturan}
                onSelectAssignment={(kelas, mapelId) =>
                  setSelectedInputTarget({kelas, mapelId})
                }
                onOpenLegerKelas={(kelas) => {
                  setLegerInitialKelas(kelas);
                  setActiveTab('leger');
                }}
                onOpenDashboard={() => setActiveTab('dasbor')}
                onOpenAdmin={isAdminOrPanitia ? () => setActiveTab('admin') : undefined}
              />
            ))}

          {activeTab === 'leger' && (
            <LegerRemidiView key={user.id} user={user} initialKelas={legerInitialKelas} />
          )}

          {activeTab === 'kelengkapan' && canSeeKelengkapan && (
            <CompletenessView
              key={user.id}
              user={user}
              pengaturan={pengaturan}
              onOpenLegerKelas={(kelas) => {
                setLegerInitialKelas(kelas);
                setActiveTab('leger');
              }}
            />
          )}

          {activeTab === 'admin' && isAdminOrPanitia && (
            <AdminHubView
              pengaturan={pengaturan}
              currentUserId={user.id}
              readOnly={user.role === 'panitia'}
              onPengaturanChanged={(next) => setPengaturan(next)}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation (Thumb Zone) */}
      <nav
        aria-label="Navigasi utama"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className={`grid ${navGridColsClass} items-center h-13`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'input') setSelectedInputTarget(null);
                }}
                className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-teal-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="whitespace-nowrap">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
