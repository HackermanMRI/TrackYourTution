import { describe, expect, it, vi } from 'vitest';
import type { Dashboard } from '../../shared/api-types';
import { diffWaves, MAX_WAVES } from './dashboardDiff';
import { FreezeController } from './layoutFreeze';

vi.mock('../lib/router', () => ({ onLeave: () => () => {} }));

function dash(byStudent: Record<string, number>, month = '2026-12', names: Record<string, string> = {}): Dashboard {
  const rows = Object.keys({ ...byStudent, ...names }).map((id, i) => ({
    student_id: Number(id),
    name: names[id] ?? `S${id}`,
    due_date: `2026-12-${String(10 + i).padStart(2, '0')}`,
  }));
  return {
    month,
    income: { thisMonth: 0, leftToCollect: 0, byStudent },
    lastMonth: { rows, expected: 0, collected: 0, remaining: 0 },
    thisMonth: { rows: [], expected: 0 },
    overdue: [],
  } as unknown as Dashboard;
}

describe('diffWaves (useDashboardDiff)', () => {
  it('no old dashboard (first open / reload) → no waves', () => {
    expect(diffWaves(null, dash({ 1: 3000 }))).toEqual([]);
  });
  it('one wave per student whose received total went up, carrying exactly the difference', () => {
    const waves = diffWaves(dash({ 1: 1000 }, '2026-12', { 2: 'Mim' }), dash({ 1: 3000, 2: 2500 }, '2026-12', { 2: 'Mim' }));
    expect(waves.map((w) => [w.student_id, w.amount])).toEqual([
      [1, 2000],
      [2, 2500],
    ]);
  });
  it('no change (undone payment, backdated payment) → nothing plays', () => {
    expect(diffWaves(dash({ 1: 3000 }), dash({ 1: 3000 }))).toEqual([]);
  });
  it('a decrease becomes a reverse wave, after the arrivals', () => {
    const waves = diffWaves(dash({ 1: 3000, 2: 0 }), dash({ 1: 0, 2: 1000 }));
    expect(waves.map((w) => w.amount)).toEqual([1000, -3000]);
  });
  it('more than 6 arrivals: the last ones merge into one big wave', () => {
    const before: Record<string, number> = {};
    const after: Record<string, number> = {};
    for (let i = 1; i <= 9; i++) after[i] = 100 * i;
    const waves = diffWaves(dash(before, '2026-12', Object.fromEntries(Object.keys(after).map((k) => [k, `S${k}`]))), dash(after));
    expect(waves).toHaveLength(MAX_WAVES);
    expect(waves.at(-1)!.merged).toBe(4);
    expect(waves.reduce((s, w) => s + w.amount, 0)).toBe(4500);
  });
  it('a new month is not a payment', () => {
    expect(diffWaves(dash({ 1: 3000 }, '2026-12'), dash({ 1: 500 }, '2027-01'))).toEqual([]);
  });
});

describe('FreezeController (useLayoutFreeze)', () => {
  function fakeScheduler() {
    let now = 0;
    const timers: { at: number; fn: () => void; id: number }[] = [];
    let id = 0;
    return {
      scheduler: {
        set: (fn: () => void, ms: number) => {
          timers.push({ at: now + ms, fn, id: ++id });
          return id;
        },
        clear: (h: unknown) => {
          const i = timers.findIndex((t) => t.id === h);
          if (i >= 0) timers.splice(i, 1);
        },
      },
      advance(ms: number) {
        now += ms;
        for (const t of [...timers].sort((a, b) => a.at - b.at)) {
          if (t.at <= now) {
            timers.splice(timers.indexOf(t), 1);
            t.fn();
          }
        }
      },
    };
  }

  it('holds a paid row’s slot until 800 ms pass with no touch', () => {
    const s = fakeScheduler();
    const c = new FreezeController(() => {}, s.scheduler);
    c.hold('a');
    s.advance(799);
    expect(c.held.has('a')).toBe(true);
    s.advance(1);
    expect(c.gone.has('a')).toBe(true);
  });

  it('a finger on the list keeps everything frozen; release restarts the 800 ms', () => {
    const s = fakeScheduler();
    const c = new FreezeController(() => {}, s.scheduler);
    c.hold('a');
    c.touchStart();
    s.advance(5000);
    expect(c.gone.size).toBe(0);
    c.touchEnd();
    s.advance(700);
    c.hold('b'); // second payment within the window
    s.advance(799);
    expect(c.gone.size).toBe(0);
    s.advance(1);
    expect([...c.gone].sort()).toEqual(['a', 'b']); // close up together
  });

  it('leaving the page flushes at once; undo restores', () => {
    const s = fakeScheduler();
    const c = new FreezeController(() => {}, s.scheduler);
    c.hold('a');
    c.flush();
    expect(c.gone.has('a')).toBe(true);
    c.restore('a');
    expect(c.gone.has('a')).toBe(false);
    expect(c.held.has('a')).toBe(false);
  });
});
