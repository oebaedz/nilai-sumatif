let inMemoryToken: string | null = null;
let inMemoryPreviewUserId: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setPreviewUserId(userId: string | null): void {
  inMemoryPreviewUserId = userId;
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

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (inMemoryPreviewUserId) {
    headers.set('X-Preview-User-Id', inMemoryPreviewUserId);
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
  return data as T;
}
