let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  locked?: boolean;

  constructor(message: string, status: number, locked?: boolean) {
    super(message);
    this.status = status;
    this.locked = locked;
  }
}

interface CacheEntry {
  data: unknown;
  timestamp: number;
}

const DEFAULT_STALE_MS = 5_000;
const responseCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function getApiCache<T>(url: string): T | undefined {
  return responseCache.get(url)?.data as T | undefined;
}

export function setApiCache<T>(url: string, data: T): void {
  responseCache.set(url, {data, timestamp: Date.now()});
}

export function invalidateApiCache(prefixes: string[]): void {
  if (prefixes.length === 0) return;
  for (const key of responseCache.keys()) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      responseCache.delete(key);
    }
  }
}

export function clearApiCache(): void {
  responseCache.clear();
  inFlightGets.clear();
}

function invalidateAfterMutation(url: string): void {
  const path = url.split('?')[0];
  if (path.startsWith('/api/auth/') || path.startsWith('/api/system/bootstrap-admin')) {
    clearApiCache();
    return;
  }
  if (path.startsWith('/api/nilai')) {
    invalidateApiCache([
      '/api/nilai',
      '/api/dasbor',
      '/api/guru/assignments',
      '/api/leger',
      '/api/remidi',
      '/api/kelengkapan',
      '/api/capaian-kompetensi',
      '/api/rapor/',
    ]);
    return;
  }
  if (path === '/api/admin/waha/preview') {
    return;
  }
  if (path.startsWith('/api/admin/waha/')) {
    invalidateApiCache(['/api/admin/waha/logs']);
    return;
  }
  if (path.startsWith('/api/admin/')) {
    clearApiCache();
    return;
  }
  if (path.startsWith('/api/rapor/')) {
    invalidateApiCache(['/api/rapor/', '/api/dasbor']);
    return;
  }
  if (path.startsWith('/api/kanvas/')) {
    invalidateApiCache([
      '/api/kanvas/',
      '/api/guru/assignments',
      '/api/rapor/',
      '/api/dasbor',
    ]);
    return;
  }
  if (path.startsWith('/api/tp') || path.startsWith('/api/capaian-kompetensi')) {
    invalidateApiCache([
      '/api/capaian-kompetensi',
      '/api/dasbor',
      '/api/guru/assignments',
      '/api/kelengkapan',
    ]);
    return;
  }
  invalidateApiCache([path]);
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data?.error || `Permintaan gagal (${res.status})`,
      res.status,
      Boolean(data?.locked)
    );
  }

  if (method !== 'GET') {
    invalidateAfterMutation(url);
  }

  return data as T;
}

function fetchGetDeduplicated<T>(url: string): Promise<T> {
  const existing = inFlightGets.get(url);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = apiFetch<T>(url)
    .then((data) => {
      setApiCache(url, data);
      return data;
    })
    .finally(() => {
      inFlightGets.delete(url);
    });
  inFlightGets.set(url, promise);
  return promise;
}

export async function apiFetchCached<T>(
  url: string,
  options: {
    force?: boolean;
    staleMs?: number;
    onRevalidated?: (data: T) => void;
    onRevalidateError?: (err: unknown) => void;
  } = {}
): Promise<T> {
  const {force = false, staleMs = DEFAULT_STALE_MS, onRevalidated, onRevalidateError} = options;

  if (!force) {
    const cached = responseCache.get(url);
    if (cached) {
      const age = Date.now() - cached.timestamp;
      if (age > staleMs) {
        void fetchGetDeduplicated<T>(url)
          .then((fresh) => {
            onRevalidated?.(fresh);
          })
          .catch((err) => {
            onRevalidateError?.(err);
          });
      }
      return cached.data as T;
    }
  }

  return fetchGetDeduplicated<T>(url);
}
