/**
 * MotionDirector (UI_PLAN §3, Animation control system): a tiny store (no library) that every heavy
 * sequence asks before it starts.
 *  - One heavy sequence at a time, queued by priority: 0 = something you just pressed,
 *    1 = the Home replay, 2 = ambient extras (celebrations, header shake).
 *  - Particle budget: at most 40 alive across the app.
 *  - Quality tier: full / lite / reduced. Auto-picked from ~60 timed frames (+ device hints), can
 *    step down mid-session when a heavy sequence drops frames, and stays down until restart.
 *  - Ambient loops (aurora, dot flashing, sweeps) pause while a heavy sequence plays.
 *  - "Tap to skip" aborts the running sequence and flushes the queue to final states.
 * Light animations (taps, toggles, sheets, page slides) never go through here.
 */
import { MotionGlobalConfig } from 'motion/react';
import { getPrefs, reducedMotion } from '../../lib/prefs';

export type Tier = 'full' | 'lite' | 'reduced';
export type Priority = 0 | 1 | 2;

export interface SequenceContext {
  tier: Tier;
  /** Aborted on skip: the sequence must jump to its final state. */
  signal: AbortSignal;
}

export interface Sequence {
  name: string;
  priority: Priority;
  run: (ctx: SequenceContext) => Promise<void>;
  /** Called instead of `run` when the sequence is skipped before it starts. */
  finalize?: () => void;
}

interface Queued extends Sequence {
  resolve: () => void;
  seq: number;
}

export const MAX_PARTICLES = 40;
const SLOW_FRAME_MS = 20;

let autoTier: 'full' | 'lite' = initialAutoTier();
let steppedDown = false;
let liveParticles = 0;
let running: (Queued & { controller: AbortController }) | null = null;
const queue: Queued[] = [];
let counter = 0;
const listeners = new Set<() => void>();
let skipAll = false;

function initialAutoTier(): 'full' | 'lite' {
  if (typeof navigator === 'undefined') return 'full';
  const cores = navigator.hardwareConcurrency ?? 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return cores <= 4 || memory <= 3 ? 'lite' : 'full';
}

function notify() {
  for (const l of listeners) l();
}

/** E2E tests: `?e2e=1` (or localStorage tyt:e2e) skips every animation so tests check results. */
export const e2eMode = (() => {
  try {
    const on = new URLSearchParams(location.search).has('e2e') || localStorage.getItem('tyt:e2e') === '1';
    if (on) localStorage.setItem('tyt:e2e', '1');
    return on;
  } catch {
    return false;
  }
})();
if (e2eMode) MotionGlobalConfig.skipAnimations = true;

export function getTier(): Tier {
  if (e2eMode || reducedMotion()) return 'reduced';
  const pref = getPrefs().quality;
  if (pref === 'full') return 'full';
  if (pref === 'lite') return 'lite';
  return steppedDown ? 'lite' : autoTier;
}

export function applyTierToDocument() {
  if (typeof document !== 'undefined') document.documentElement.dataset.quality = getTier();
}

// ── Heavy sequence queue ──

export function enqueue(sequence: Sequence): Promise<void> {
  return new Promise<void>((resolve) => {
    queue.push({ ...sequence, resolve, seq: counter++ });
    queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
    notify();
    pump();
  });
}

function pump() {
  if (running || queue.length === 0) return;
  const next = queue.shift()!;
  if (skipAll) {
    next.finalize?.();
    next.resolve();
    pump();
    return;
  }
  const controller = new AbortController();
  running = { ...next, controller };
  setAmbient(true);
  notify();
  const watch = startFrameWatch();
  next
    .run({ tier: getTier(), signal: controller.signal })
    .catch(() => {})
    .finally(() => {
      const median = watch();
      // one heavy sequence that drops frames steps the auto tier down for the session
      if (median > SLOW_FRAME_MS && getPrefs().quality === 'auto' && !steppedDown && autoTier === 'full') {
        steppedDown = true;
        applyTierToDocument();
      }
      running = null;
      next.resolve();
      if (queue.length === 0) {
        setAmbient(false);
        skipAll = false;
      }
      notify();
      pump();
    });
}

/** Tap to skip: the running sequence jumps to its end, queued ones finalize without playing. */
export function skip() {
  if (!running && queue.length === 0) return;
  skipAll = true;
  running?.controller.abort();
  if (!running) pump();
}

export const isBusy = () => !!running || queue.length > 0;

function setAmbient(paused: boolean) {
  if (typeof document !== 'undefined') document.documentElement.dataset.ambient = paused ? 'paused' : 'running';
}

// ── Particle budget ──

/** Asks for up to `wanted` particles; returns how many may be used (0–wanted). */
export function acquireParticles(wanted: number): number {
  const granted = Math.max(0, Math.min(wanted, MAX_PARTICLES - liveParticles));
  liveParticles += granted;
  notify();
  return granted;
}

export function releaseParticles(n: number) {
  liveParticles = Math.max(0, liveParticles - n);
  notify();
}

export const liveParticleCount = () => liveParticles;

// ── Frame timing ──

function startFrameWatch(): () => number {
  if (typeof requestAnimationFrame === 'undefined') return () => 0;
  const samples: number[] = [];
  let last = performance.now();
  let id = 0;
  const tick = (t: number) => {
    samples.push(t - last);
    last = t;
    if (samples.length < 240) id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(id);
    return median(samples.slice(2));
  };
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

/** Times ~60 frames of the first entrance animation and picks the auto tier. */
export function calibrate() {
  if (getPrefs().quality !== 'auto' || e2eMode) return;
  const samples: number[] = [];
  let last = performance.now();
  const tick = (t: number) => {
    samples.push(t - last);
    last = t;
    if (samples.length < 62) requestAnimationFrame(tick);
    else {
      if (median(samples.slice(2)) > SLOW_FRAME_MS) autoTier = 'lite';
      applyTierToDocument();
      notify();
    }
  };
  requestAnimationFrame(tick);
}

// ── Debug overlay subscription ──

export function subscribeDirector(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function directorSnapshot() {
  return {
    tier: getTier(),
    particles: liveParticles,
    running: running?.name ?? null,
    queue: queue.map((q) => q.name),
  };
}

/** Resolves after `ms`, or immediately when the signal aborts (skip). */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });
}
