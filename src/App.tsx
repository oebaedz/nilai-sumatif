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
import {lazy, Suspense, useCallback, useEffect, useState} from 'react';
import {DashboardView} from './components/DashboardView';
import {GradeInputView} from './components/GradeInputView';
import {LoginScreen} from './components/LoginScreen';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {SetupGuideScreen} from './components/SetupGuideScreen';
import {TeacherHomeView} from './components/TeacherHomeView';
import {useToast} from './components/ToastProvider';
import {apiFetch, clearApiCache, setAuthToken} from './lib/api';
import type {PengaturanData, SessionUser, SystemStatus} from './types';

const LegerRemidiView = lazy(() =>
  import('./components/LegerRemidiView').then((m) => ({default: m.LegerRemidiView}))
);
const CompletenessView = lazy(() =>
  import('./components/CompletenessView').then((m) => ({default: m.CompletenessView}))
);
const AdminHubView = lazy(() =>
  import('./components/AdminHubView').then((m) => ({default: m.AdminHubView}))
);

type MainNavTab = 'dasbor' | 'input' | 'leger' | 'kelengkapan' | 'admin';

interface RouteState {
  tab: MainNavTab;
  inputTarget: {kelas: string; mapelId: string} | null;
  legerKelas?: string;
}

function parseRouteFromLocation(): RouteState {
  const path = window.location.pathname.replace(/\/+$/, '') || '/dasbor';
  const params = new URLSearchParams(window.location.search);

  if (path === '/input') {
    const kelas = params.get('kelas');
    const mapelId = params.get('mapelId');
    return {
      tab: 'input',
      inputTarget: kelas && mapelId ? {kelas, mapelId} : null,
    };
  }
  if (path === '/leger') {
    return {
      tab: 'leger',
      inputTarget: null,
      legerKelas: params.get('kelas') || undefined,
    };
  }
  if (path === '/kelengkapan') {
    return {tab: 'kelengkapan', inputTarget: null};
  }
  if (path === '/admin') {
    return {tab: 'admin', inputTarget: null};
  }
  return {tab: 'dasbor', inputTarget: null};
}

function buildUrlFromRoute(route: RouteState): string {
  if (route.tab === 'input') {
    if (route.inputTarget) {
      const q = new URLSearchParams({
        kelas: route.inputTarget.kelas,
        mapelId: route.inputTarget.mapelId,
      });
      return `/input?${q.toString()}`;
    }
    return '/input';
  }
  if (route.tab === 'leger') {
    if (route.legerKelas) {
      const q = new URLSearchParams({kelas: route.legerKelas});
      return `/leger?${q.toString()}`;
    }
    return '/leger';
  }
  return `/${route.tab}`;
}

function LazyViewFallback() {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-2.5">
      <div className="h-7 w-48 rounded-lg bg-slate-100 animate-pulse" />
      <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
      <div className="h-32 rounded-xl bg-slate-100 animate-pulse" />
    </div>
  );
}

export default function App() {
  const toast = useToast();
  const [systemStatus, setSystemStatus] = useState<(SystemStatus & {schema_sql?: string}) | null>(
    null
  );
  const [checkingSystem, setCheckingSystem] = useState(true);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [pengaturan, setPengaturan] = useState<PengaturanData | null>(null);

  const [route, setRoute] = useState<RouteState>(() => parseRouteFromLocation());

  const navigate = useCallback((next: RouteState, replace = false) => {
    setRoute(next);
    const nextUrl = buildUrlFromRoute(next);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currentUrl) {
      if (replace) {
        window.history.replaceState(next, '', nextUrl);
      } else {
        window.history.pushState(next, '', nextUrl);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Guard restricted routes when user role doesn't allow them
  useEffect(() => {
    if (!user) return;
    const isAdminOrPanitia = user.role === 'admin' || user.role === 'panitia';
    const canSeeKelengkapan = isAdminOrPanitia || Boolean(user.kelas_wali);
    if (route.tab === 'admin' && !isAdminOrPanitia) {
      navigate({tab: 'dasbor', inputTarget: null}, true);
    } else if (route.tab === 'kelengkapan' && !canSeeKelengkapan) {
      navigate({tab: 'dasbor', inputTarget: null}, true);
    }
  }, [user, route.tab, navigate]);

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

  const checkSystem = useCallback(async () => {
    setCheckingSystem(true);
    try {
      const res = await apiFetch<SystemStatus & {schema_sql?: string}>('/api/system/status');
      setSystemStatus(res);

      if (res.supabase_configured && res.schema_ready && res.has_admin) {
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
        waha_function_name: 'waha',
        error_message: 'Gagal memeriksa status server.',
      });
    } finally {
      setCheckingSystem(false);
    }
  }, []);

  useEffect(() => {
    void checkSystem();
  }, [checkSystem]);

  const handleAuthenticated = (
    token: string,
    loggedUser: SessionUser,
    nextPengaturan: PengaturanData
  ) => {
    clearApiCache();
    setAuthToken(token);
    setUser(loggedUser);
    setPengaturan(nextPengaturan);
    navigate({tab: 'dasbor', inputTarget: null}, true);
    setSystemStatus((prev) => (prev ? {...prev, has_admin: true} : prev));
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', {method: 'POST'});
    } catch {
      // ignore logout network errors
    }
    clearApiCache();
    setAuthToken(null);
    setUser(null);
    navigate({tab: 'dasbor', inputTarget: null}, true);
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

  if (!systemStatus.supabase_configured || !systemStatus.schema_ready || !systemStatus.has_admin) {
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

  const appName = pengaturan.nama_app || 'Nilai Sumatif';
  const schoolName = pengaturan.nama_sekolah || 'SMP Darul Lughah Wal Karomah';
  const activeTab = route.tab;
  const selectedInputTarget = route.inputTarget;
  const legerInitialKelas = route.legerKelas;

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
                onClick={() => navigate({tab: item.id, inputTarget: null})}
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
          <div>
            <div className="text-sm font-semibold text-slate-900 truncate">{user.nama}</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {formatUserRole(user.role, user.kelas_wali)}
            </div>
          </div>

          <PWAInstallButton compact />

          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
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

            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden min-h-[36px] min-w-[36px] rounded-xl text-slate-600 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              aria-label="Keluar"
              title="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto p-3 sm:p-6 lg:p-8 pb-20 lg:pb-10">
          {activeTab === 'dasbor' && (
            <DashboardView
              key={user.id}
              user={user}
              onGoToInput={() => navigate({tab: 'input', inputTarget: null})}
              onOpenLegerKelas={(kelas) =>
                navigate({tab: 'leger', inputTarget: null, legerKelas: kelas})
              }
              onOpenKelengkapan={() => navigate({tab: 'kelengkapan', inputTarget: null})}
              onOpenAdmin={
                isAdminOrPanitia ? () => navigate({tab: 'admin', inputTarget: null}) : undefined
              }
            />
          )}

          {activeTab === 'input' &&
            (selectedInputTarget ? (
              <GradeInputView
                key={`${user.id}-${selectedInputTarget.kelas}-${selectedInputTarget.mapelId}`}
                kelas={selectedInputTarget.kelas}
                mapelId={selectedInputTarget.mapelId}
                onBack={() => navigate({tab: 'input', inputTarget: null})}
              />
            ) : (
              <TeacherHomeView
                key={user.id}
                user={user}
                pengaturan={pengaturan}
                onSelectAssignment={(kelas, mapelId) =>
                  navigate({tab: 'input', inputTarget: {kelas, mapelId}})
                }
                onOpenLegerKelas={(kelas) =>
                  navigate({tab: 'leger', inputTarget: null, legerKelas: kelas})
                }
                onOpenDashboard={() => navigate({tab: 'dasbor', inputTarget: null})}
                onOpenAdmin={
                  isAdminOrPanitia ? () => navigate({tab: 'admin', inputTarget: null}) : undefined
                }
              />
            ))}

          {activeTab === 'leger' && (
            <Suspense fallback={<LazyViewFallback />}>
              <LegerRemidiView key={user.id} user={user} initialKelas={legerInitialKelas} />
            </Suspense>
          )}

          {activeTab === 'kelengkapan' && canSeeKelengkapan && (
            <Suspense fallback={<LazyViewFallback />}>
              <CompletenessView
                key={user.id}
                user={user}
                pengaturan={pengaturan}
                onOpenLegerKelas={(kelas) =>
                  navigate({tab: 'leger', inputTarget: null, legerKelas: kelas})
                }
              />
            </Suspense>
          )}

          {activeTab === 'admin' && isAdminOrPanitia && (
            <Suspense fallback={<LazyViewFallback />}>
              <AdminHubView
                pengaturan={pengaturan}
                currentUserId={user.id}
                readOnly={user.role === 'panitia'}
                onPengaturanChanged={(next) => setPengaturan(next)}
              />
            </Suspense>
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
                onClick={() => navigate({tab: item.id, inputTarget: null})}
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
