/**
 * ParticleLayer engine (lazy-loaded on idle after login).
 * One fixed overlay with a pool of reusable DOM nodes, created once, so nothing is allocated
 * mid-animation. Everything moves with translate3d/scale/opacity through the Web Animations API,
 * so React never re-renders per frame. Every effect asks the MotionDirector for particles first
 * (40 alive at most across the app) and gives them back when done.
 *
 * Powers: Paid sparkles + shockwave (6), money spirits (15), celebrations, the Lifetime crown
 * sparkle, "Welcome back", the Add-student / End fly-ins, the Undo grey wisp.
 */
import { acquireParticles, getTier, MAX_PARTICLES, releaseParticles } from '../director';

type Pt = { x: number; y: number };

let layer: HTMLDivElement | null = null;
const free: HTMLDivElement[] = [];

function ensureLayer() {
  if (layer) return;
  layer = document.createElement('div');
  layer.className = 'particle-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const n = document.createElement('div');
    n.className = 'p';
    layer.appendChild(n);
    free.push(n);
  }
}

function take(kind: string): HTMLDivElement | null {
  const n = free.pop();
  if (!n) return null;
  n.className = `p ${kind}`;
  n.textContent = '';
  n.style.cssText = '';
  return n;
}

function give(n: HTMLDivElement) {
  n.className = 'p';
  n.textContent = '';
  n.style.cssText = '';
  free.push(n);
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Runs `count` particle animations within the budget; resolves when all finish. */
async function withParticles(wanted: number, make: (granted: number) => Promise<unknown>[]) {
  ensureLayer();
  const granted = acquireParticles(wanted);
  if (granted === 0) return;
  try {
    await Promise.all(make(granted));
  } finally {
    releaseParticles(granted);
  }
}

function play(n: HTMLDivElement, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
  n.style.willChange = 'transform, opacity';
  const anim = n.animate(frames, { fill: 'forwards', ...options });
  return anim.finished
    .catch(() => {})
    .then(() => {
      anim.cancel();
      give(n);
    });
}

const at = (p: Pt, extra = '') => `translate3d(${p.x}px, ${p.y}px, 0) ${extra}`;

// ── Paid button: 16 sparkles + a shockwave ring (Lite: 8) ──
export function sparkleBurst(origin: Pt, opts: { count?: number; colors?: string[] } = {}) {
  const tier = getTier();
  if (tier === 'reduced') return Promise.resolve();
  const want = Math.round((opts.count ?? 16) * (tier === 'lite' ? 0.5 : 1));
  const colors = opts.colors ?? ['#34d399', '#22d3ee', '#ffd36e', '#f5f3ff'];
  return withParticles(want + 1, (granted) => {
    const out: Promise<void>[] = [];
    const ring = take('p-ring');
    if (ring) {
      out.push(
        play(ring, [
          { transform: at(origin, 'scale(0.2)'), opacity: 0.9 },
          { transform: at(origin, 'scale(2.6)'), opacity: 0 },
        ], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' }),
      );
    }
    for (let i = 0; i < granted - 1; i++) {
      const n = take('p-spark');
      if (!n) break;
      n.style.background = n.style.color = colors[i % colors.length]!;
      const angle = (i / (granted - 1)) * Math.PI * 2 + rand(-0.2, 0.2);
      const dist = rand(34, 70);
      const end = { x: origin.x + Math.cos(angle) * dist, y: origin.y + Math.sin(angle) * dist };
      out.push(
        play(n, [
          { transform: at(origin, 'scale(1)'), opacity: 1 },
          { transform: at(end, 'scale(0.2)'), opacity: 0 },
        ], { duration: rand(420, 560), easing: 'cubic-bezier(.15,.75,.3,1)' }),
      );
    }
    return out;
  });
}

// ── Money spirits (animation 15) ──
function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

export interface SpiritOptions {
  /** How many spirits (8–12 full, 6 lite). */
  count?: number;
  /** Called as each spirit lands (index, total). */
  onHit?: (index: number, total: number) => void;
  /** ms between launches (40–60). */
  gap?: number;
  /** grey reverse wisp (undo / mark unpaid). */
  reverse?: boolean;
}

/**
 * A wave of glowing wisps (each with a tiny ৳) from `from` to `getTarget()` on randomised Bézier
 * arcs, accelerating as they near the target. The arc of each spirit is computed once at launch;
 * the target is measured once per wave.
 */
export function spirits(from: Pt, target: Pt, opts: SpiritOptions = {}) {
  const tier = getTier();
  const want = opts.reverse ? 1 : tier === 'lite' ? 6 : (opts.count ?? 10);
  return withParticles(want, (granted) => {
    const out: Promise<void>[] = [];
    for (let i = 0; i < granted; i++) {
      const n = take(opts.reverse ? 'p-wisp' : 'p-spirit');
      if (!n) break;
      if (!opts.reverse) n.textContent = '৳';
      const start = { x: from.x + rand(-18, 18), y: from.y + rand(-6, 6) };
      const dx = target.x - start.x;
      const dy = target.y - start.y;
      const side = i % 2 === 0 ? 1 : -1;
      const bend = rand(60, 140) * side;
      const c1 = { x: start.x + dx * 0.15 + bend, y: start.y + dy * 0.1 - rand(40, 90) };
      const c2 = { x: start.x + dx * 0.75 - bend * 0.4, y: start.y + dy * 0.7 };
      const frames: Keyframe[] = [];
      const steps = 14;
      for (let s = 0; s <= steps; s++) {
        const lin = s / steps;
        const t = Math.pow(lin, 1.55); // speeds up near the hero, as if pulled in
        const p = bezier(start, c1, c2, target, t);
        const wobble = Math.sin(lin * Math.PI * 3 + i) * 4 * (1 - lin);
        const scale = s === 0 ? 0.4 : s === steps ? 0.5 : 1 - lin * 0.25;
        frames.push({
          transform: at({ x: p.x + wobble, y: p.y }, `scale(${scale.toFixed(3)})`),
          opacity: s === 0 ? 0 : s === steps ? 0.2 : 1,
          offset: lin,
        });
      }
      const delay = i * (opts.gap ?? 50);
      const flight = opts.reverse ? 900 : 700;
      out.push(
        play(n, frames, { duration: flight, delay, easing: 'linear' }).then(() => opts.onHit?.(i, granted)),
      );
    }
    return out;
  });
}

// ── Full-screen celebration: sparkles rain from the top (once per month) ──
export function celebrate() {
  const tier = getTier();
  if (tier === 'reduced') return Promise.resolve();
  const want = tier === 'lite' ? 14 : 28;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const colors = ['#34d399', '#22d3ee', '#7c5cff', '#f472b6', '#ffd36e'];
  return withParticles(want, (granted) => {
    const out: Promise<void>[] = [];
    for (let i = 0; i < granted; i++) {
      const n = take(i % 3 === 0 ? 'p-confetti' : 'p-spark');
      if (!n) break;
      n.style.background = colors[i % colors.length]!;
      const x = rand(0, w);
      out.push(
        play(n, [
          { transform: at({ x, y: -20 }, `rotate(0deg) scale(${rand(0.8, 1.4)})`), opacity: 1 },
          { transform: at({ x: x + rand(-60, 60), y: h * rand(0.55, 1.05) }, `rotate(${rand(180, 540)}deg) scale(0.6)`), opacity: 0 },
        ], { duration: rand(1400, 2200), delay: rand(0, 500), easing: 'cubic-bezier(.3,.6,.4,1)' }),
      );
    }
    return out;
  });
}

/** A small avatar/card arcs from one rect to another (Add student fly-in, End → Old button). */
export function flyChip(from: DOMRect, to: DOMRect, label: string) {
  if (getTier() === 'reduced') return Promise.resolve();
  return withParticles(1, () => {
    const n = take('p-chip');
    if (!n) return [];
    n.textContent = label.slice(0, 1).toUpperCase();
    const a = { x: from.left + from.width / 2 - 18, y: from.top + from.height / 2 - 18 };
    const b = { x: to.left + to.width / 2 - 18, y: to.top + to.height / 2 - 18 };
    const mid = { x: (a.x + b.x) / 2 + 30, y: Math.min(a.y, b.y) - 60 };
    return [
      play(n, [
        { transform: at(a, 'scale(1)'), opacity: 1 },
        { transform: at(mid, 'scale(1.1)'), opacity: 1, offset: 0.45 },
        { transform: at(b, 'scale(0.4)'), opacity: 0.2 },
      ], { duration: 650, easing: 'cubic-bezier(.5,0,.5,1)' }),
    ];
  });
}

/** A few sparkles around a point (crown landing, "Welcome back"). */
export function twinkle(origin: Pt, count = 6) {
  return sparkleBurst(origin, { count, colors: ['#ffd36e', '#f5f3ff', '#22d3ee'] });
}
