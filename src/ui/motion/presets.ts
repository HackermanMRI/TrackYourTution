/**
 * Spring presets: the one source of truth for motion timing (UI_PLAN §3).
 * Under Reduce Motion every preset becomes a 150 ms fade (`fade`).
 */
import type { Transition } from 'motion/react';

export const snappy: Transition = { type: 'spring', stiffness: 500, damping: 30 };
export const smooth: Transition = { type: 'spring', stiffness: 260, damping: 28 };
export const bouncy: Transition = { type: 'spring', stiffness: 320, damping: 14 };
export const gentle: Transition = { duration: 0.6, ease: [0.22, 1, 0.36, 1] };
export const fade: Transition = { duration: 0.15, ease: 'linear' };
/** Page change: under 300 ms. */
export const page: Transition = { duration: 0.26, ease: [0.22, 1, 0.36, 1] };

export const presets = { snappy, smooth, bouncy, gentle, page } as const;
export type PresetName = keyof typeof presets;

/** Returns the preset, or the 150 ms fade when motion is reduced. */
export function tr(name: PresetName, reduced: boolean): Transition {
  return reduced ? fade : presets[name];
}

/** Staggered list entrance (animation 5): rows rise 12 px, 40 ms apart, max 10 staggered. */
export function staggerDelay(index: number) {
  return Math.min(index, 10) * 0.04;
}
