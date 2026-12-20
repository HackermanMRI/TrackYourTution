/**
 * Payment replay by diff (PROJECT_PLAN §3.1, UI_PLAN animation 15).
 * Home keeps the last dashboard it showed in memory. On return it compares that with the fresh one:
 * each student whose received-this-month total went up gets one wave carrying exactly the
 * difference. An undone payment, a payment marked unpaid, or one dated to an earlier month doesn't
 * change "Income this month", so it plays nothing, and nothing can be counted twice.
 */
import type { Dashboard } from '../../shared/api-types';

export interface Wave {
  student_id: number;
  name: string;
  /** Positive: money arrived (spirits). Negative: undo (grey wisp, roll down). */
  amount: number;
  /** Merged tail wave ("+3 more"). */
  merged?: number;
}

export const MAX_WAVES = 6;

let lastShown: Dashboard | null = null;

export const getLastShown = () => lastShown;
export const setLastShown = (d: Dashboard | null) => {
  lastShown = d;
};

/** Oldest due date per student in a dashboard (for "oldest due first" ordering). */
function oldestDue(d: Dashboard): Map<number, string> {
  const out = new Map<number, string>();
  const rows = [...d.lastMonth.rows, ...d.thisMonth.rows];
  for (const r of rows) {
    const cur = out.get(r.student_id);
    if (!cur || r.due_date < cur) out.set(r.student_id, r.due_date);
  }
  for (const o of d.overdue) out.set(o.student_id, '0000-00-00'); // overdue students first
  return out;
}

function nameOf(d: Dashboard, id: number): string {
  const all = [...d.lastMonth.rows, ...d.thisMonth.rows];
  return all.find((r) => r.student_id === id)?.name ?? d.overdue.find((o) => o.student_id === id)?.name ?? 'Payment';
}

export function diffWaves(prev: Dashboard | null, next: Dashboard): Wave[] {
  if (!prev) return [];
  // a new month (or test clock jump) isn't a payment
  if (prev.month !== next.month) return [];
  const ids = new Set([...Object.keys(prev.income.byStudent), ...Object.keys(next.income.byStudent)]);
  const order = oldestDue(prev);
  const waves: Wave[] = [];
  for (const key of ids) {
    const before = prev.income.byStudent[key] ?? 0;
    const after = next.income.byStudent[key] ?? 0;
    if (after === before) continue;
    const id = Number(key);
    waves.push({ student_id: id, name: nameOf(next, id) || nameOf(prev, id), amount: after - before });
  }
  waves.sort((a, b) => {
    if (a.amount > 0 !== b.amount > 0) return a.amount > 0 ? -1 : 1; // arrivals before undos
    const da = order.get(a.student_id) ?? '9999';
    const db = order.get(b.student_id) ?? '9999';
    return da.localeCompare(db) || a.name.localeCompare(b.name);
  });
  const up = waves.filter((w) => w.amount > 0);
  const down = waves.filter((w) => w.amount < 0);
  if (up.length > MAX_WAVES) {
    const keep = up.slice(0, MAX_WAVES - 1);
    const rest = up.slice(MAX_WAVES - 1);
    keep.push({
      student_id: -1,
      name: `${rest.length} more`,
      amount: rest.reduce((s, w) => s + w.amount, 0),
      merged: rest.length,
    });
    return [...keep, ...down];
  }
  return [...up, ...down];
}
