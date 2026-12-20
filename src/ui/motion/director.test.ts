import { describe, expect, it } from 'vitest';
import { acquireParticles, enqueue, isBusy, MAX_PARTICLES, releaseParticles, skip, wait } from './director';

describe('MotionDirector', () => {
  it('runs one heavy sequence at a time, by priority (pressed → replay → ambient)', async () => {
    const log: string[] = [];
    let active = 0;
    let maxActive = 0;
    const seq = (name: string, priority: 0 | 1 | 2) => ({
      name,
      priority,
      run: async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        log.push(name);
        await wait(5);
        active--;
      },
    });
    const first = enqueue(seq('replay-1', 1)); // starts immediately (queue empty)
    const all = Promise.all([first, enqueue(seq('ambient', 2)), enqueue(seq('replay-2', 1)), enqueue(seq('pressed', 0))]);
    await all;
    expect(maxActive).toBe(1);
    expect(log).toEqual(['replay-1', 'pressed', 'replay-2', 'ambient']);
    expect(isBusy()).toBe(false);
  });

  it('caps live particles at 40 across the app', () => {
    const a = acquireParticles(30);
    const b = acquireParticles(30);
    expect(a).toBe(30);
    expect(b).toBe(MAX_PARTICLES - 30);
    expect(acquireParticles(5)).toBe(0);
    releaseParticles(a + b);
    expect(acquireParticles(5)).toBe(5);
    releaseParticles(5);
  });

  it('skip aborts the running sequence and finalizes queued ones without playing them', async () => {
    const played: string[] = [];
    const finalized: string[] = [];
    let aborted = false;
    const long = enqueue({
      name: 'long',
      priority: 1,
      run: async ({ signal }) => {
        played.push('long');
        await wait(10_000, signal);
        aborted = signal.aborted;
      },
    });
    const queued = enqueue({
      name: 'queued',
      priority: 1,
      run: async () => void played.push('queued'),
      finalize: () => finalized.push('queued'),
    });
    skip();
    await Promise.all([long, queued]);
    expect(aborted).toBe(true);
    expect(played).toEqual(['long']);
    expect(finalized).toEqual(['queued']);
  });
});
