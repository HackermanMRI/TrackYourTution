/**
 * A tiny query cache (no library): one entry per key, shared by every component that reads it.
 * - `useQuery(key, path)` returns cached data at once and refetches in the background.
 * - `invalidateAll()` after any change marks everything stale; visible queries refetch.
 * Money data lives only in memory for the session (never in localStorage or the service worker).
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { type ApiError, get } from './api';

interface Entry<T = unknown> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  stale: boolean;
  promise: Promise<T> | null;
  updatedAt: number;
}

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version++;
  for (const l of listeners) l();
}

function entry<T>(key: string): Entry<T> {
  let e = cache.get(key) as Entry<T> | undefined;
  if (!e) {
    e = { data: undefined, error: null, loading: false, stale: true, promise: null, updatedAt: 0 };
    cache.set(key, e as Entry);
  }
  return e;
}

export function fetchQuery<T>(key: string, path: string): Promise<T> {
  const e = entry<T>(key);
  if (e.promise) return e.promise;
  e.loading = true;
  e.promise = get<T>(path)
    .then((data) => {
      e.data = data;
      e.error = null;
      e.stale = false;
      e.updatedAt = Date.now();
      return data;
    })
    .catch((err: ApiError) => {
      e.error = err;
      throw err;
    })
    .finally(() => {
      e.loading = false;
      e.promise = null;
      emit();
    });
  emit();
  return e.promise;
}

export function getCached<T>(key: string): T | undefined {
  return cache.get(key)?.data as T | undefined;
}

export function setCached<T>(key: string, data: T) {
  const e = entry<T>(key);
  e.data = data;
  e.stale = false;
  emit();
}

/** Marks every query stale (after any write); mounted queries refetch. */
export function invalidateAll() {
  for (const e of cache.values()) e.stale = true;
  emit();
}

export function clearCache() {
  cache.clear();
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useQuery<T>(key: string | null, path: string | null) {
  useSyncExternalStore(subscribe, () => version);
  const e = key ? entry<T>(key) : null;
  useEffect(() => {
    if (key && path && e && e.stale && !e.promise) {
      fetchQuery<T>(key, path).catch(() => {});
    }
  });
  const refetch = useCallback(() => (key && path ? fetchQuery<T>(key, path) : Promise.resolve(undefined)), [key, path]);
  return {
    data: e?.data,
    error: e?.error ?? null,
    loading: e?.loading ?? false,
    /** First load with nothing cached: show skeletons. */
    initialLoading: !!e && e.data === undefined && !e.error,
    refetch,
  };
}

export const Q = {
  dashboard: ['dashboard', '/dashboard'] as const,
  students: ['students', '/students'] as const,
  unpaid: ['unpaid', '/unpaid'] as const,
  lifetime: ['lifetime', '/lifetime'] as const,
  settings: ['settings', '/settings'] as const,
  month: (m: string) => [`month:${m}`, `/months/${m}`] as const,
  student: (id: number) => [`student:${id}`, `/students/${id}`] as const,
};

/** Currency symbol from whichever cached read has it (dashboard or settings); ৳ by default. */
export function useCurrency(): string {
  useSyncExternalStore(subscribe, () => version);
  const d = getCached<{ currency?: string }>('dashboard');
  const s = getCached<{ currency?: string }>('settings');
  return d?.currency ?? s?.currency ?? '৳';
}
