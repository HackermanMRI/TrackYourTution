/**
 * Layout freeze (animation 6, safety rule): lists that hold buttons never move rows while a finger
 * is on them, or for 800 ms after the last touch. A paid row keeps its (empty) slot until then;
 * several payments in a row close up together in one move. Leaving the page closes them at once.
 *
 * The controller is plain logic with an injectable clock so it can be unit-tested; the React hook
 * wraps it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { onLeave } from '../lib/router';

export const FREEZE_MS = 800;

export interface Scheduler {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export class FreezeController {
  /** Rows erased but still holding their slot. */
  held = new Set<string>();
  /** Rows whose slot has collapsed. */
  gone = new Set<string>();
  private handle: unknown = null;
  private touching = false;

  constructor(
    private onChange: () => void,
    private scheduler: Scheduler = { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as number) },
    private delay = FREEZE_MS,
  ) {}

  /** A row was paid: it keeps its slot for now. */
  hold(id: string) {
    this.gone.delete(id);
    this.held.add(id);
    this.schedule();
    this.onChange();
  }

  /** Undo / Mark unpaid: the row comes back. */
  restore(id: string) {
    this.held.delete(id);
    this.gone.delete(id);
    this.onChange();
  }

  touchStart() {
    this.touching = true;
    this.scheduler.clear(this.handle);
    this.handle = null;
  }

  touchEnd() {
    this.touching = false;
    this.schedule();
  }

  /** Any touch or pointer movement restarts the 800 ms wait. */
  touched() {
    if (!this.touching) this.schedule();
  }

  private schedule() {
    this.scheduler.clear(this.handle);
    this.handle = null;
    if (this.held.size === 0 || this.touching) return;
    this.handle = this.scheduler.set(() => this.flush(), this.delay);
  }

  /** Collapse every held slot together (also called when you leave the page). */
  flush() {
    this.scheduler.clear(this.handle);
    this.handle = null;
    if (this.held.size === 0) return;
    for (const id of this.held) this.gone.add(id);
    this.held.clear();
    this.onChange();
  }

  dispose() {
    this.scheduler.clear(this.handle);
  }
}

export function useLayoutFreeze() {
  const [, setTick] = useState(0);
  const ctrl = useMemo(() => new FreezeController(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const off = onLeave(() => ctrl.flush());
    return () => {
      off();
      ctrl.dispose();
    };
  }, [ctrl]);

  const listProps = useMemo(
    () => ({
      onPointerDown: () => ctrl.touchStart(),
      onPointerUp: () => ctrl.touchEnd(),
      onPointerCancel: () => ctrl.touchEnd(),
      onPointerLeave: () => ctrl.touchEnd(),
      onPointerMove: () => ctrl.touched(),
      onScroll: () => ctrl.touched(),
    }),
    [ctrl],
  );

  return {
    listProps,
    hold: useCallback((id: string) => ctrl.hold(id), [ctrl]),
    restore: useCallback((id: string) => ctrl.restore(id), [ctrl]),
    flush: useCallback(() => ctrl.flush(), [ctrl]),
    isHeld: (id: string) => ctrl.held.has(id),
    isGone: (id: string) => ctrl.gone.has(id),
  };
}
