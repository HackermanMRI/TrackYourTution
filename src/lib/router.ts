/**
 * Minimal router for five screens (no library): History API paths, a direction for the slide
 * transition (moving to a tab on the right slides left), and query params for deep links such as
 * Salary → Unpaid with rows highlighted.
 */
import { useSyncExternalStore } from 'react';

export type RouteName = 'home' | 'students' | 'salary' | 'lifetime' | 'settings';

export const TABS: { name: Exclude<RouteName, 'settings'>; path: string; label: string }[] = [
  { name: 'home', path: '/', label: 'Home' },
  { name: 'students', path: '/students', label: 'Students' },
  { name: 'salary', path: '/salary', label: 'Salary' },
  { name: 'lifetime', path: '/lifetime', label: 'Lifetime' },
];

const ORDER: Record<RouteName, number> = { home: 0, students: 1, salary: 2, lifetime: 3, settings: 4 };

export interface Route {
  name: RouteName;
  params: URLSearchParams;
  /** +1 = moved right, −1 = moved left, 0 = first load. */
  direction: number;
  key: number;
}

function parse(): Omit<Route, 'direction' | 'key'> {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const name: RouteName =
    path === '/students' ? 'students'
    : path === '/salary' ? 'salary'
    : path === '/lifetime' ? 'lifetime'
    : path === '/settings' ? 'settings'
    : 'home';
  return { name, params: new URLSearchParams(window.location.search) };
}

let current: Route = { ...parse(), direction: 0, key: 0 };
const listeners = new Set<() => void>();
const leaveHandlers = new Set<() => void>();

let lastTab = '/';

function set(next: Omit<Route, 'direction' | 'key'>) {
  for (const h of leaveHandlers) h();
  if (current.name !== 'settings' && next.name === 'settings') lastTab = TABS.find((t) => t.name === current.name)?.path ?? '/';
  const direction = Math.sign(ORDER[next.name] - ORDER[current.name]);
  current = { ...next, direction, key: current.key + 1 };
  for (const l of listeners) l();
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => set(parse()));
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const url = new URL(path, window.location.origin);
  if (url.pathname + url.search === window.location.pathname + window.location.search) return;
  if (opts.replace) history.replaceState(null, '', url.pathname + url.search);
  else history.pushState(null, '', url.pathname + url.search);
  set(parse());
}

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Runs just before the route changes (e.g. close a frozen list's gaps when you leave the page). */
export function onLeave(handler: () => void) {
  leaveHandlers.add(handler);
  return () => leaveHandlers.delete(handler);
}

export const currentPath = () => window.location.pathname + window.location.search;

/** The tab you were on before opening Settings (its Back button returns there). */
export const lastTabPath = () => lastTab;
