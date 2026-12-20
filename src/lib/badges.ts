/** Tab badges (Students = waiting for Continue/End, Salary = overdue students), fed by any read that includes them. */
import { useSyncExternalStore } from 'react';

let badges = { students: 0, salary: 0 };
const listeners = new Set<() => void>();

export function setBadges(next: { students: number; salary: number } | undefined) {
  if (!next || (next.students === badges.students && next.salary === badges.salary)) return;
  badges = { students: next.students, salary: next.salary };
  listeners.forEach((l) => l());
}

export const useBadges = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => badges,
  );
