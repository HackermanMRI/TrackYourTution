/**
 * API client. Same-origin JSON only (the Worker's CSRF guard requires it). A 401 anywhere means the
 * session ended: a `session-expired` event sends the app back to Login, which then returns you to
 * the page you were on.
 */
import type { ApiErrorBody } from '../../shared/api-types';
import { todayDhaka } from '../../shared/dates';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public body: ApiErrorBody['error'] | null,
  ) {
    super(message);
  }
  get fields(): Record<string, string> {
    return (this.body?.fields as Record<string, string>) ?? {};
  }
}

export const sessionEvents = new EventTarget();

/** Test clock: only honoured by the Worker when ALLOW_TEST_CLOCK=1 (local dev / E2E). */
function testToday(): string | null {
  try {
    return import.meta.env.DEV ? localStorage.getItem('tyt:test-today') : null;
  } catch {
    return null;
  }
}

export async function api<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (method !== 'GET') headers['content-type'] = 'application/json';
  const today = testToday();
  if (today) headers['x-test-today'] = today;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'You seem to be offline', null);
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error ?? null;
    if (res.status === 401 && !path.startsWith('/auth/login')) {
      sessionEvents.dispatchEvent(new Event('session-expired'));
    }
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? 'Something went wrong', err);
  }
  return data as T;
}

/** Random id so a retried payment request is applied once on the server. */
export function clientKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
}

export const get = <T>(path: string, signal?: AbortSignal) => api<T>('GET', path, undefined, signal);
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, body ?? {});
export const patch = <T>(path: string, body: unknown) => api<T>('PATCH', path, body);
export const del = <T>(path: string) => api<T>('DELETE', path, {});

/** Today in Dhaka as the app sees it (the dev/E2E test clock when set). */
export const clientToday = () => testToday() ?? todayDhaka();
