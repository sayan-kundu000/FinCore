export const API_BASE =
  typeof window !== 'undefined'
    ? '/api/v1'
    : process.env.NEXT_PUBLIC_API_BASE_URL || 'http://127.0.0.1:4000/api/v1';

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error: { code: string; message: string; details?: unknown } | null;
  meta: { requestId: string; timestamp: string; pagination?: Record<string, unknown> };
}

export interface AuthSessionUser {
  id: string;
  email: string;
  fullName: string;
  role: 'customer' | 'support_agent' | 'operations_analyst' | 'finance_admin' | 'platform_admin';
  mfaEnabled: boolean;
}

const TOKEN_STORAGE_KEY = 'fincore_auth_tokens';

export function getStoredAuth(): {
  accessToken: string;
  refreshToken: string;
  user: AuthSessionUser;
  mfaRequired?: boolean;
} | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(TOKEN_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setStoredAuth(payload: {
  accessToken: string;
  refreshToken: string;
  user: AuthSessionUser;
  mfaRequired?: boolean;
} | null): void {
  if (typeof window === 'undefined') return;
  if (!payload) {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } else {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(payload));
  }
}

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string
  ) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const auth = getStoredAuth();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (auth?.accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${auth.accessToken}`);
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  let res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (res.status === 401 && auth?.refreshToken && !path.includes('/auth/refresh') && !path.includes('/auth/login')) {
    const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: auth.refreshToken }),
    });
    if (refreshRes.ok) {
      const refBody = (await refreshRes.json()) as ApiEnvelope<{
        accessToken: string;
        refreshToken: string;
        user: AuthSessionUser;
      }>;
      setStoredAuth({
        accessToken: refBody.data.accessToken,
        refreshToken: refBody.data.refreshToken,
        user: refBody.data.user,
      });
      headers.set('Authorization', `Bearer ${refBody.data.accessToken}`);
      res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    } else {
      setStoredAuth(null);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!res.ok) throw new ApiClientError(res.status, 'ERR_EXPORT', 'Failed to export CSV');
    return (await res.text()) as unknown as T;
  }

  const json = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || !json.success) {
    throw new ApiClientError(
      res.status,
      json?.error?.code ?? 'ERR_UNKNOWN',
      json?.error?.message ?? 'Request failed',
      json?.meta?.requestId
    );
  }

  return json.data;
}
