import {AlertCircle, AlertTriangle, CheckCircle2, Info, X} from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  warning: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({children}: {children: ReactNode}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const clean = message.trim();
      if (!clean) return;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), {id, message: clean, variant}]);
      setTimeout(() => {
        removeToast(id);
      }, 3600);
    },
    [removeToast]
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      showToast,
      success: (msg) => showToast(msg, 'success'),
      error: (msg) => showToast(msg, 'error'),
      info: (msg) => showToast(msg, 'info'),
      warning: (msg) => showToast(msg, 'warning'),
    }),
    [showToast]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 sm:top-5 left-3 right-3 sm:left-auto sm:right-6 sm:w-96 z-50 flex flex-col gap-2 pointer-events-none"
        >
          {toasts.map((t) => {
            const styles =
              t.variant === 'success'
                ? 'bg-emerald-950 text-white border-emerald-800'
                : t.variant === 'error'
                  ? 'bg-red-950 text-white border-red-800'
                  : t.variant === 'warning'
                    ? 'bg-amber-950 text-white border-amber-800'
                    : 'bg-slate-900 text-white border-slate-700';

            const Icon =
              t.variant === 'success'
                ? CheckCircle2
                : t.variant === 'error'
                  ? AlertCircle
                  : t.variant === 'warning'
                    ? AlertTriangle
                    : Info;

            const iconColor =
              t.variant === 'success'
                ? 'text-emerald-300'
                : t.variant === 'error'
                  ? 'text-red-300'
                  : t.variant === 'warning'
                    ? 'text-amber-300'
                    : 'text-teal-300';

            return (
              <div
                key={t.id}
                role="status"
                className={`pointer-events-auto rounded-xl border px-3.5 py-2.5 shadow-lg flex items-start gap-2.5 text-xs sm:text-sm leading-snug transition-all ${styles}`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                <span className="flex-1">{t.message}</span>
                <button
                  type="button"
                  onClick={() => removeToast(t.id)}
                  aria-label="Tutup notifikasi"
                  className="text-white/70 hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast harus digunakan di dalam ToastProvider');
  }
  return ctx;
}
