import { env } from '../env';
import { ApiError } from './query-client';

const TOKEN_KEY = 'otel.demo.token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json');
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);

  // fetch instrumentation injects W3C traceparent automatically.
  const res = await fetch(`${env.apiBaseUrl}${path}`, { ...init, headers });
  const body = await res.text();
  const parsed = body ? (JSON.parse(body) as unknown) : undefined;

  if (!res.ok) {
    const payload = parsed as { message?: string; traceId?: string } | undefined;
    throw new ApiError(payload?.message ?? res.statusText, res.status, payload?.traceId);
  }
  return parsed as T;
}
