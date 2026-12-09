/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Award,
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
const RaporWaliView = lazy(() =>
  import('./components/RaporWaliView').then((m) => ({default: m.RaporWaliView}))
);

type MainNavTab = 'dasbor' | 'input' | 'leger' | 'kelengkapan' | 'rapor_wali' | 'admin';

interface RouteState {
  tab: MainNavTab;
  inputTarget: {kelas: string; mapelId: string} | null;
  legerKelas?: string;
  raporKelas?: string;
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
  if (path === '/rapor-wali') {
    return {
      tab: 'rapor_wali',
      inputTarget: null,
      raporKelas: params.get('kelas') || undefined,
    };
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
  if (route.tab === 'rapor_wali') {
    if (route.raporKelas) {
      const q = new URLSearchParams({kelas: route.raporKelas});
      return `/rapor-wali?${q.toString()}`;
    }
    return '/rapor-wali';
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

const BRANDING_STORAGE_KEY = 'ns_branding_v1';
const SESSION_HINT_STORAGE_KEY = 'ns_session_hint_v1';

function readCachedBranding(): PengaturanData | null {
  try {
    const raw = window.localStorage.getItem(BRANDING_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PengaturanData) : null;
  } catch {
    return null;
  }
}

function writeCachedBranding(branding: PengaturanData): void {
  try {
    window.localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(branding));
  } catch {
    // ignore storage quota errors
  }
}

function readSessionHint(): boolean {
  try {
    return window.localStorage.getItem(SESSION_HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionHint(loggedIn: boolean): void {
  try {
    if (loggedIn) {
      window.localStorage.setItem(SESSION_HINT_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(SESSION_HINT_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function applyDocumentBranding(branding: PengaturanData): void {
  const appTitle = branding.nama_app || 'Nilai Sumatif';
  const schoolTitle = branding.nama_sekolah || 'SMP Darul Lughah Wal Karomah';
  document.title = `${appTitle} — ${schoolTitle}`;

  const appleTitle = document.querySelector<HTMLMetaElement>(
    "meta[name='apple-mobile-web-app-title']"
  );
  if (appleTitle) {
    appleTitle.content = appTitle;
  }

  const iconHref = branding.logo_url || '/icon.svg';
  const isSvg =
    iconHref === '/icon.svg' ||
    /\.svg(\?.*)?$/i.test(iconHref) ||
    /^data:image\/svg\+xml/i.test(iconHref);

  const upsertIconLink = (rel: string, href: string, includeSvgType: boolean) => {
    let link = document.querySelector<HTMLLinkElement>(`link[rel='${rel}']`);
    if (!link) {
      link = document.createElement('link');
      link.rel = rel;
      document.head.appendChild(link);
    }
    if (includeSvgType) {
      link.type = 'image/svg+xml';
    } else {
      link.removeAttribute('type');
    }
    link.href = href;
  };

  upsertIconLink('icon', iconHref, isSvg);
  upsertIconLink('shortcut icon', iconHref, isSvg);
  upsertIconLink('apple-touch-icon', branding.logo_url || '/apple-touch-icon.png', false);
}

function BootShellSkeleton({
  branding,
  expectLoggedIn,
}: {
  branding: PengaturanData | null;
  expectLoggedIn: boolean;
}) {
  const appName = branding?.nama_app || 'Nilai Sumatif';
  const schoolName = branding?.nama_sekolah || 'SMP Darul Lughah Wal Karomah';

  if (expectLoggedIn) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 min-h-screen">
          <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
            {branding?.logo_url ? (
              <img
                src={branding.logo_url}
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
          <div className="p-4 space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-11 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0">
          <header className="bg-white border-b border-slate-200 h-14 lg:h-16 px-3 sm:px-6 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 lg:hidden">
              {branding?.logo_url ? (
                <img
                  src={branding.logo_url}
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
            <div className="hidden lg:block h-4 w-48 rounded-md bg-slate-100 animate-pulse" />
            <div className="h-7 w-24 rounded-lg bg-slate-100 animate-pulse" />
          </header>

          <main className="flex-1 w-full max-w-7xl mx-auto p-3 sm:p-6 lg:p-8 space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200 p-4">
                  <div className="h-3 w-20 rounded bg-slate-100 animate-pulse" />
                  <div className="mt-3 h-7 w-14 rounded bg-slate-100 animate-pulse" />
                </div>
              ))}
            </div>
            <div className="h-56 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-3.5 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {branding?.logo_url ? (
              <img
                src={branding.logo_url}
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
          <div className="h-8 w-20 rounded-lg bg-slate-100 animate-pulse" />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-3 sm:p-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3">
            <div className="h-3.5 w-32 rounded bg-slate-100 animate-pulse" />
            <div className="h-7 w-52 rounded-lg bg-slate-100 animate-pulse" />
            <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
            <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
          </div>
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="h-6 w-36 rounded bg-slate-100 animate-pulse" />
            <div className="flex justify-center gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="w-11 h-12 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {Array.from({length: 12}).map((_, i) => (
                <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function App() {
  const toast = useToast();
  const [cachedBranding, setCachedBranding] = useState<PengaturanData | null>(() =>
    readCachedBranding()
  );
  const [expectLoggedIn] = useState<boolean>(() => readSessionHint());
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

  // Guard restricted routes when user role or feature switch doesn't allow them
  useEffect(() => {
    if (!user) return;
    const isAdminOrPanitia = user.role === 'admin' || user.role === 'panitia';
    const canSeeKelengkapan = isAdminOrPanitia || Boolean(user.kelas_wali);
    const raporMenuAktif = Boolean(pengaturan?.menu_rapor_aktif);
    if (route.tab === 'admin' && !isAdminOrPanitia) {
      navigate({tab: 'dasbor', inputTarget: null}, true);
    } else if (route.tab === 'kelengkapan' && !canSeeKelengkapan) {
      navigate({tab: 'dasbor', inputTarget: null}, true);
    } else if (route.tab === 'rapor_wali' && (!canSeeKelengkapan || !raporMenuAktif)) {
      navigate({tab: 'dasbor', inputTarget: null}, true);
    }
  }, [user, pengaturan?.menu_rapor_aktif, route.tab, navigate]);

  const activeBranding = pengaturan || systemStatus?.pengaturan || cachedBranding;

  // Sync browser tab title & favicon with Sekolah/App branding and persist for instant reloads
  useEffect(() => {
    if (!activeBranding) return;
    applyDocumentBranding(activeBranding);
    writeCachedBranding(activeBranding);
  }, [activeBranding]);

  const checkSystem = useCallback(async () => {
    setCheckingSystem(true);
    try {
      const [statusResult, meResult] = await Promise.allSettled([
        apiFetch<SystemStatus & {schema_sql?: string}>('/api/system/status'),
        apiFetch<{user: SessionUser; pengaturan: PengaturanData}>('/api/me'),
      ]);

      if (statusResult.status === 'fulfilled') {
        const res = statusResult.value;
        setSystemStatus(res);
        if (res.pengaturan) {
          setCachedBranding(res.pengaturan);
        }

        if (
          res.supabase_configured &&
          res.schema_ready &&
          res.has_admin &&
          meResult.status === 'fulfilled' &&
          meResult.value?.user
        ) {
          setUser(meResult.value.user);
          setPengaturan(meResult.value.pengaturan);
          setCachedBranding(meResult.value.pengaturan);
          writeSessionHint(true);
        } else {
          writeSessionHint(false);
        }
      } else {
        setSystemStatus({
          supabase_configured: false,
          schema_ready: false,
          has_admin: false,
          waha_function_name: 'waha',
          error_message: 'Gagal memeriksa status server.',
        });
      }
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
    setCachedBranding(nextPengaturan);
    writeCachedBranding(nextPengaturan);
    writeSessionHint(true);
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
    writeSessionHint(false);
    navigate({tab: 'dasbor', inputTarget: null}, true);
    toast.info('Anda telah keluar dari aplikasi.');
  };

  if (checkingSystem || !systemStatus) {
    return (
      <BootShellSkeleton branding={cachedBranding} expectLoggedIn={expectLoggedIn} />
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
  const isRaporMenuAktif = Boolean(pengaturan.menu_rapor_aktif);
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
          ...(isRaporMenuAktif
            ? [
                {
                  id: 'rapor_wali' as const,
                  label: 'Data Rapor',
                  mobileLabel: 'Rapor',
                  icon: Award,
                },
              ]
            : []),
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
  const raporInitialKelas = route.raporKelas;

  const formatUserRole = (role: SessionUser['role'], kelasWali: string | null) => {
    const base = role === 'admin' ? 'Admin' : role === 'panitia' ? 'Panitia' : 'Guru';
    return kelasWali ? `${base} · Wali ${kelasWali}` : base;
  };

  const navGridColsClass =
    navItems.length === 6
      ? 'grid-cols-6'
      : navItems.length === 5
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

          {activeTab === 'rapor_wali' && canSeeKelengkapan && isRaporMenuAktif && (
            <Suspense fallback={<LazyViewFallback />}>
              <RaporWaliView key={user.id} user={user} initialKelas={raporInitialKelas} />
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
