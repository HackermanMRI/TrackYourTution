/**
 * Device preferences (Settings): Reduce motion, Reduce transparency (Follow system / On / Off) and
 * Animation quality (Auto / Full / Lite). Stored in localStorage: they hold no personal data.
 * iPhone Safari doesn't expose the OS Reduce Transparency setting, hence the in-app switch.
 */
import { useSyncExternalStore } from 'react';

export type TriState = 'system' | 'on' | 'off';
export type QualityPref = 'auto' | 'full' | 'lite';

export interface Prefs {
  reduceMotion: TriState;
  reduceTransparency: TriState;
  quality: QualityPref;
}

const KEY = 'tyt:prefs';
const DEFAULTS: Prefs = { reduceMotion: 'system', reduceTransparency: 'system', quality: 'auto' };

function load(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return DEFAULTS;
  }
}

let prefs = load();
const listeners = new Set<() => void>();

const mq = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
const motionMq = mq('(prefers-reduced-motion: reduce)');
const transparencyMq = mq('(prefers-reduced-transparency: reduce)');
const contrastMq = mq('(prefers-contrast: more)');
for (const m of [motionMq, transparencyMq, contrastMq]) m?.addEventListener('change', () => notify());

function notify() {
  applyToDocument();
  for (const l of listeners) l();
}

export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* private mode: keep in memory */
  }
  notify();
}

export const getPrefs = () => prefs;

const resolve = (v: TriState, mql: MediaQueryList | null) => (v === 'system' ? !!mql?.matches : v === 'on');
export const reducedMotion = () => resolve(prefs.reduceMotion, motionMq);
export const reducedTransparency = () => resolve(prefs.reduceTransparency, transparencyMq);

/** Reflects the effective preferences as data attributes the CSS keys off. */
export function applyToDocument() {
  const root = document.documentElement;
  root.dataset.motion = reducedMotion() ? 'reduced' : 'full';
  root.dataset.transparency = reducedTransparency() ? 'reduced' : 'full';
  root.dataset.contrast = contrastMq?.matches ? 'more' : 'normal';
}

let snapshot = { ...prefs, motionReduced: reducedMotion(), transparencyReduced: reducedTransparency() };
listeners.add(() => {
  snapshot = { ...prefs, motionReduced: reducedMotion(), transparencyReduced: reducedTransparency() };
});

export function usePrefs() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
}
