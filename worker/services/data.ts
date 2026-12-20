/**
 * Shared data access: settings, the cycle-view loader and the lazy auto-end sweep.
 * Every query uses bound parameters; no SQL is ever built from user input.
 */
import { cycleStatus, DECISION_DAYS, DEFAULT_GRACE_DAYS } from '../../shared/billing';
import { addDays } from '../../shared/dates';
import type { AutoEnded, CycleView, PaymentView } from '../../shared/api-types';
import { nowIso } from '../lib/clock';

export interface AppSettings {
  graceDays: number;
  currency: string;
}

export async function getSettings(db: D1Database): Promise<AppSettings> {
  const { results } = await db
    .prepare("SELECT key, value FROM settings WHERE key IN ('grace_days', 'currency')")
    .all<{ key: string; value: string }>();
  const map = new Map(results.map((r) => [r.key, r.value]));
  const grace = Number(map.get('grace_days'));
  return {
    graceDays: Number.isInteger(grace) && grace > 0 ? grace : DEFAULT_GRACE_DAYS,
    currency: map.get('currency') || '৳',
  };
}

export interface CycleRow {
  id: number;
  tuition_id: number;
  student_id: number;
  name: string;
  gender: 'male' | 'female';
  class_label: string | null;
  period_month: string;
  cycle_start: string;
  cycle_end: string;
  due_date: string;
  base_amount: number;
  amount_due: number;
  adjust_reason: 'absent' | 'exams' | 'other' | null;
  adjust_note: string | null;
  note: string | null;
  paid: number;
  last_paid_on: string | null;
  t_end_date: string | null;
  t_end_mode: string | null;
}

const CYCLE_SELECT = `
  SELECT c.id, c.tuition_id, t.student_id, s.name, s.gender, s.class_label,
         c.period_month, c.cycle_start, c.cycle_end, c.due_date, c.base_amount, c.amount_due,
         c.adjust_reason, c.adjust_note, c.note,
         COALESCE(p.paid, 0) AS paid, p.last_paid_on,
         t.end_date AS t_end_date, t.end_mode AS t_end_mode
  FROM cycles c
  JOIN tuitions t ON t.id = c.tuition_id
  JOIN students s ON s.id = t.student_id
  LEFT JOIN (SELECT cycle_id, SUM(amount) AS paid, MAX(paid_on) AS last_paid_on
             FROM payments GROUP BY cycle_id) p ON p.cycle_id = c.id`;

/** Fixed WHERE clauses (never user text); values are always bound. */
export const CYCLE_FILTERS = {
  byId: 'c.id = ?',
  byIds: 'c.id IN (SELECT value FROM json_each(?))',
  byMonth: 'c.period_month = ?',
  byTuition: 'c.tuition_id = ?',
  byStudent: 't.student_id = ?',
  unpaid: 'c.amount_due > COALESCE(p.paid, 0)',
  all: '1 = 1',
} as const;

export async function loadCycles(
  db: D1Database,
  filter: keyof typeof CYCLE_FILTERS,
  binds: unknown[],
  today: string,
  graceDays: number,
  orderBy = 'c.due_date, s.name',
): Promise<CycleView[]> {
  const { results } = await db
    .prepare(`${CYCLE_SELECT} WHERE ${CYCLE_FILTERS[filter]} ORDER BY ${orderBy}`)
    .bind(...binds)
    .all<CycleRow>();
  if (results.length === 0) return [];

  const ids = results.map((r) => r.id);
  const { results: pays } = await db
    .prepare(
      `SELECT id, cycle_id, amount, paid_on, note FROM payments
       WHERE cycle_id IN (SELECT value FROM json_each(?)) ORDER BY paid_on, id`,
    )
    .bind(JSON.stringify(ids))
    .all<PaymentView & { cycle_id: number }>();
  const byCycle = new Map<number, PaymentView[]>();
  for (const p of pays) {
    const list = byCycle.get(p.cycle_id) ?? [];
    list.push({ id: p.id, amount: p.amount, paid_on: p.paid_on, note: p.note });
    byCycle.set(p.cycle_id, list);
  }
  return results.map((r) => toView(r, byCycle.get(r.id) ?? [], today, graceDays));
}

export function toView(r: CycleRow, payments: PaymentView[], today: string, graceDays: number): CycleView {
  const st = cycleStatus(r, r.paid, today, graceDays);
  return {
    id: r.id,
    tuition_id: r.tuition_id,
    student_id: r.student_id,
    name: r.name,
    gender: r.gender,
    class_label: r.class_label,
    period_month: r.period_month,
    cycle_start: r.cycle_start,
    cycle_end: r.cycle_end,
    due_date: r.due_date,
    base_amount: r.base_amount,
    amount_due: r.amount_due,
    adjust_reason: r.adjust_reason,
    adjust_note: r.adjust_note,
    note: r.note,
    paid: r.paid,
    remaining: st.remaining,
    status: st.status,
    timing: st.timing,
    daysUntilDue: st.daysUntilDue,
    graceDaysLeft: st.graceDaysLeft,
    daysOverdue: st.daysOverdue,
    last_paid_on: r.last_paid_on,
    payments,
    ended_early:
      (r.t_end_mode === 'partway_amount' || r.t_end_mode === 'partway_free') &&
      r.t_end_date === r.cycle_end,
  };
}

export async function loadCycle(db: D1Database, id: number, today: string, graceDays: number) {
  const [view] = await loadCycles(db, 'byId', [id], today, graceDays);
  return view ?? null;
}

/**
 * Lazy auto-end (PROJECT_PLAN §5): ends every active tuition whose latest cycle finished more than
 * DECISION_DAYS ago without a Continue/End. End date = the cycle's last day. Safe to run twice at
 * once: the UPDATE is conditional and its event is only inserted when the UPDATE changed a row.
 * Runs only inside authenticated reads.
 */
export async function sweepAutoEnd(db: D1Database, today: string): Promise<AutoEnded[]> {
  const lastAllowedEnd = addDays(today, -(DECISION_DAYS + 1)); // cycle_end ≤ this → expired
  const { results } = await db
    .prepare(
      `SELECT t.id AS tuition_id, t.student_id, s.name, c.cycle_end, c.period_month
       FROM tuitions t
       JOIN students s ON s.id = t.student_id
       JOIN cycles c ON c.tuition_id = t.id
        AND c.period_month = (SELECT MAX(period_month) FROM cycles WHERE tuition_id = t.id)
       WHERE t.status = 'active' AND c.cycle_end <= ?`,
    )
    .bind(lastAllowedEnd)
    .all<{ tuition_id: number; student_id: number; name: string; cycle_end: string; period_month: string }>();
  if (results.length === 0) return [];

  const ended: AutoEnded[] = [];
  const now = nowIso();
  for (const r of results) {
    const [upd] = await db.batch([
      db
        .prepare(
          `UPDATE tuitions SET status = 'ended', end_date = ?, end_reason = 'auto', end_mode = NULL
           WHERE id = ? AND status = 'active'
             AND NOT EXISTS (SELECT 1 FROM cycles WHERE tuition_id = ? AND period_month > ?)`,
        )
        .bind(r.cycle_end, r.tuition_id, r.tuition_id, r.period_month),
      db
        .prepare(
          `INSERT INTO tuition_events (tuition_id, type, effective_date, note, created_at)
           SELECT ?, 'end', ?, 'auto-ended: no Continue/End within ${DECISION_DAYS} days', ?
           WHERE changes() = 1`,
        )
        .bind(r.tuition_id, r.cycle_end, now),
    ]);
    if ((upd?.meta.changes ?? 0) > 0) {
      ended.push({ tuition_id: r.tuition_id, student_id: r.student_id, name: r.name, end_date: r.cycle_end });
    }
  }
  return ended;
}

/** Badge counts: students waiting for Continue/End, and overdue students. */
export async function badgeCounts(db: D1Database, today: string, graceDays: number) {
  const awaiting = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM tuitions t
       JOIN cycles c ON c.tuition_id = t.id
        AND c.period_month = (SELECT MAX(period_month) FROM cycles WHERE tuition_id = t.id)
       WHERE t.status = 'active' AND c.cycle_end < ?`,
    )
    .bind(today)
    .first<{ n: number }>();
  const overdueDueBefore = addDays(today, -graceDays + 1); // due_date + grace ≤ today
  const overdue = await db
    .prepare(
      `SELECT COUNT(DISTINCT t.student_id) AS n
       FROM cycles c JOIN tuitions t ON t.id = c.tuition_id
       LEFT JOIN (SELECT cycle_id, SUM(amount) AS paid FROM payments GROUP BY cycle_id) p ON p.cycle_id = c.id
       WHERE c.amount_due > COALESCE(p.paid, 0) AND c.due_date < ?`,
    )
    .bind(overdueDueBefore)
    .first<{ n: number }>();
  return { students: awaiting?.n ?? 0, salary: overdue?.n ?? 0 };
}
