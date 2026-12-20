/**
 * Billing rules (PROJECT_PLAN §2, plus owner decisions D1–D4 in BUILD_PLAN §1).
 * Pure functions only: no I/O, so they're unit-tested exhaustively and shared by the
 * Worker and the React app.
 */
import {
  addDays,
  addMonths,
  anchorDateIn,
  diffDays,
  monthOf,
  type DateStr,
  type MonthStr,
} from './dates';

/** Days you have after a cycle completes to press Continue or End. */
export const DECISION_DAYS = 5;
export const DEFAULT_GRACE_DAYS = 10;

export interface CyclePlan {
  period_month: MonthStr;
  cycle_start: DateStr;
  cycle_end: DateStr;
  due_date: DateStr;
}

/**
 * The cycle that starts on `cycleStart` for a tuition billed on `anchor`.
 * It runs to the day before the anchor date next month, and is due the day after it ends.
 * Start 14 Jan → 14 Jan–13 Feb, due 14 Feb. Start 31 Jan → 31 Jan–27 Feb, due 28 Feb.
 */
export function planCycle(cycleStart: DateStr, anchor: number): CyclePlan {
  const nextStart = anchorDateIn(addMonths(monthOf(cycleStart), 1), anchor);
  return {
    period_month: monthOf(cycleStart),
    cycle_start: cycleStart,
    cycle_end: addDays(nextStart, -1),
    due_date: nextStart,
  };
}

/** The cycle after `prev` (Continue). It starts the day after `prev` ends, on the same billing day. */
export function nextCycle(prev: CyclePlan, anchor: number): CyclePlan {
  return planCycle(addDays(prev.cycle_end, 1), anchor);
}

/**
 * D1 · backfill: every cycle from `start` up to and including the one running `today`.
 * A start date in the future (or today) gives just the first cycle.
 */
export function backfillCycles(start: DateStr, anchor: number, today: DateStr): CyclePlan[] {
  const cycles = [planCycle(start, anchor)];
  // safety cap: 100 years of months
  while (cycles.length < 1200) {
    const last = cycles[cycles.length - 1]!;
    if (today <= last.cycle_end) break;
    cycles.push(nextCycle(last, anchor));
  }
  return cycles;
}

// ───────────────────────────── payment status ─────────────────────────────

export type PayStatus = 'upcoming' | 'due' | 'overdue' | 'partial' | 'paid' | 'waived';
export type Timing = 'upcoming' | 'due' | 'overdue';

export interface StatusInfo {
  status: PayStatus;
  /** Due/overdue timing of what's still owed (null once paid or waived). A partial payment keeps it. */
  timing: Timing | null;
  paid: number;
  remaining: number;
  /** Days until the due date (positive while upcoming). */
  daysUntilDue: number;
  /** While due: days left inside the grace window, counting today (1 on the last Due day). */
  graceDaysLeft: number;
  /** While overdue: days past the grace window (1 on the first Overdue day). */
  daysOverdue: number;
}

/**
 * Upcoming: today < due. Due: due ≤ today < due + grace. Overdue: today ≥ due + grace.
 * Partial: something paid but less than owed (keeps its timing). Paid: paid ≥ owed. Waived: owed is ৳0.
 */
export function cycleStatus(
  cycle: { amount_due: number; due_date: DateStr },
  paid: number,
  today: DateStr,
  graceDays: number = DEFAULT_GRACE_DAYS,
): StatusInfo {
  const daysUntilDue = diffDays(today, cycle.due_date);
  const base = { paid, daysUntilDue, graceDaysLeft: 0, daysOverdue: 0 };
  if (cycle.amount_due === 0) return { ...base, status: 'waived', timing: null, remaining: 0 };
  if (paid >= cycle.amount_due) return { ...base, status: 'paid', timing: null, remaining: 0 };

  const sinceDue = -daysUntilDue; // days since the due date
  let timing: Timing;
  if (sinceDue < 0) timing = 'upcoming';
  else if (sinceDue < graceDays) timing = 'due';
  else timing = 'overdue';

  return {
    ...base,
    status: paid > 0 ? 'partial' : timing,
    timing,
    remaining: cycle.amount_due - paid,
    graceDaysLeft: timing === 'due' ? graceDays - sinceDue : 0,
    daysOverdue: timing === 'overdue' ? sinceDue - graceDays + 1 : 0,
  };
}

/** Anything not fully paid and not waived. */
export const isUnpaid = (s: PayStatus) =>
  s === 'upcoming' || s === 'due' || s === 'overdue' || s === 'partial';

/** Sort order inside a month card: problems first. */
export const STATUS_ORDER: Record<PayStatus, number> = {
  overdue: 0,
  due: 1,
  partial: 2,
  upcoming: 3,
  paid: 4,
  waived: 5,
};

// ───────────────────────────── decisions (Continue / End) ─────────────────────────────

export interface DecisionInfo {
  /** The latest cycle has completed and has no next cycle yet. */
  awaiting: boolean;
  /** Last day to choose; the tuition is auto-ended the day after. */
  deadline: DateStr;
  /** Days left including today (0 = today is the last day). Negative = past the deadline. */
  daysLeft: number;
  expired: boolean;
}

export function decisionInfo(latestCycleEnd: DateStr, today: DateStr): DecisionInfo {
  const deadline = addDays(latestCycleEnd, DECISION_DAYS);
  const daysLeft = diffDays(today, deadline);
  return { awaiting: today > latestCycleEnd, deadline, daysLeft, expired: today > deadline };
}

// ───────────────────────────── ending ─────────────────────────────

/**
 * Pro-rated reference figure for ending partway: salary × days taught ÷ days in the full cycle,
 * counting both the first and the last day, rounded to whole taka. Shown, never forced.
 */
export function proRate(
  salary: number,
  cycleStart: DateStr,
  fullCycleEnd: DateStr,
  endDate: DateStr,
): number {
  const taught = diffDays(cycleStart, endDate) + 1;
  const total = diffDays(cycleStart, fullCycleEnd) + 1;
  if (taught <= 0 || total <= 0) return 0;
  return Math.round((salary * Math.min(taught, total)) / total);
}

export type EndMode = 'after_cycle' | 'partway_amount' | 'partway_free';

/**
 * D3 · undo end. A partway end can be undone while its end date hasn't passed. An end after a
 * completed cycle can be undone while the Continue/End window would still be open. Auto-ends
 * and imports can't (bring the student back with Old instead).
 */
export function canUndoEnd(
  t: { end_reason: string | null; end_mode: string | null; end_date: DateStr | null },
  lastCycleEnd: DateStr,
  today: DateStr,
): boolean {
  if (t.end_reason !== 'manual' || !t.end_date) return false;
  if (t.end_mode === 'after_cycle') return today <= addDays(lastCycleEnd, DECISION_DAYS);
  return today <= t.end_date;
}

/** Half of a salary, rounded to whole taka (Adjust → Half). */
export const halfOf = (amount: number) => Math.round(amount / 2);
