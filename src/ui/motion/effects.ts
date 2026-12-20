/**
 * Loads the heavy effect code (particles, spirits paths, celebrations) with dynamic import() once
 * you're logged in and the browser is idle, so the first load stays small. If an effect is
 * triggered before it has loaded (rare), its Reduced version plays that one time instead.
 */
import type * as ParticlesModule from './effects/particles';

type Particles = typeof ParticlesModule;

let mod: Particles | null = null;
let loading: Promise<Particles> | null = null;

export function loadEffects(): Promise<Particles> {
  loading ??= import('./effects/particles').then((m) => (mod = m));
  return loading;
}

export function preloadEffectsWhenIdle() {
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (ric) ric(() => void loadEffects(), { timeout: 3000 });
  else setTimeout(() => void loadEffects(), 1200);
}

/** The particle module if it's loaded, else null (caller plays its reduced fallback). */
export const fx = () => mod;

export const centerOf = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

export function haptic(pattern: number | number[] = [10, 30, 20]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* iOS Safari: no vibration; the visual carries it */
  }
}
