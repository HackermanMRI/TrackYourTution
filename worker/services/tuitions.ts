/**
 * Tuition lifecycle: add a new student, re-add an old one, Continue, End (after a completed cycle or
 * partway), Undo end, and permanent salary changes. Multi-statement writes go through `db.batch`,
 * which D1 runs as one transaction.
 */
import {
  backfillCycles,
  canUndoEnd,
  decisionInfo,
  nextCycle,
  type CyclePlan,
} from '../../shared/billing';
import { addDays, diffDays, minDate, parseDate } from '../../shared/dates';
import { formatDayMonth, monthName } from '../../shared/format';
import type { EndInput } from '../../shared/schemas';
import { nowIso } from '../lib/clock';
import { badRequest, conflict, notFound } from '../lib/errors';

/** How far ahead a start date may be. */
export const MAX_FUTURE_START_DAYS = 60;

interface TuitionRow {
  id: number;
  student_id: number;
  start_date: string;
  anchor_day: number;
  monthly_salary: number;
  status: 'active' | 'ended';
  end_date: string | null;
  end_reason: string | null;
  end_mode: string | null;
  source: string;
  name: string;
}

interface LatestCycle {
  id: number;
  period_month: string;
  cycle_start: string;
  cycle_end: string;
  due_date: string;
  base_amount: number;
  amount_due: number;
  adjust_reason: string | null;
  adjust_note: string | null;
  paid: number;
}

export async function getTuition(db: D1Database, id: number): Promise<TuitionRow> {
  const row = await db
    .prepare(
      `SELECT t.*, s.name FROM tuitions t JOIN students s ON s.id = t.student_id WHERE t.id = ?`,
    )
    .bind(id)
    .first<TuitionRow>();
  if (!row) throw notFound('Tuition');
  return row;
}

export async function getLatestCycle(db: D1Database, tuitionId: number): Promise<LatestCycle> {
  const row = await db
    .prepare(
      `SELECT c.id, c.period_month, c.cycle_start, c.cycle_end, c.due_date, c.base_amount,
              c.amount_due, c.adjust_reason, c.adjust_note,
              COALESCE((SELECT SUM(amount) FROM payments WHERE cycle_id = c.id), 0) AS paid
       FROM cycles c WHERE c.tuition_id = ? ORDER BY c.period_month DESC LIMIT 1`,
    )
    .bind(tuitionId)
    .first<LatestCycle>();
  if (!row) throw notFound('Cycle');
  return row;
}

function checkStartDate(start: string, today: string) {
  if (diffDays(today, start) > MAX_FUTURE_START_DAYS) {
    throw badRequest(`Start date can be at most ${MAX_FUTURE_START_DAYS} days ahead`, {
      fields: { start_date: `At most ${MAX_FUTURE_START_DAYS} days ahead` },
    });
  }
}

/** Statements that insert a tuition (as the newest row) and its backfilled cycles (D1). */
function tuitionInsertStatements(
  db: D1Database,
  studentIdSql: string,
  studentIdBinds: unknown[],
  start: string,
  salary: number,
  today: string,
  note: string,
) {
  const anchor = parseDate(start).d;
  const cycles = backfillCycles(start, anchor, today);
  const now = nowIso();
  // Inside one batch (a single SQLite write transaction) the newest tuition is MAX(id).
  const newTuition = '(SELECT MAX(id) FROM tuitions)';
  return [
    db
      .prepare(
        `INSERT INTO tuitions (student_id, start_date, anchor_day, monthly_salary, status, source, created_at)
         VALUES (${studentIdSql}, ?, ?, ?, 'active', 'app', ?)`,
      )
      .bind(...studentIdBinds, start, anchor, salary, now),
    ...cycles.map((c) =>
      db
        .prepare(
          `INSERT INTO cycles (tuition_id, period_month, cycle_start, cycle_end, due_date, base_amount, amount_due)
           VALUES (${newTuition}, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(c.period_month, c.cycle_start, c.cycle_end, c.due_date, salary, salary),
    ),
    db
      .prepare(
        `INSERT INTO tuition_events (tuition_id, type, effective_date, amount, note, data, created_at)
         VALUES (${newTuition}, 'start', ?, ?, ?, ?, ?)`,
      )
      .bind(start, salary, note, JSON.stringify({ backfilled: cycles.length }), now),
  ];
}

export async function createStudent(
  db: D1Database,
  input: {
    name: string;
    gender: 'male' | 'female';
    class_label?: string | null;
    address?: string | null;
    start_date: string;
    monthly_salary: number;
  },
  today: string,
) {
  checkStartDate(input.start_date, today);
  const results = await db.batch([
    db
      .prepare(`INSERT INTO students (name, gender, class_label, address, created_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(input.name, input.gender, input.class_label ?? null, input.address ?? null, nowIso()),
    ...tuitionInsertStatements(
      db,
      '(SELECT MAX(id) FROM students)',
      [],
      input.start_date,
      input.monthly_salary,
      today,
      'new student',
    ),
  ]);
  const studentId = Number(results[0]?.meta.last_row_id);
  return { student_id: studentId };
}

/** Old student → a new tuition from `start` (default today). Its day becomes the new billing day. */
export async function readdStudent(
  db: D1Database,
  studentId: number,
  input: { start_date?: string | undefined; monthly_salary: number },
  today: string,
) {
  const student = await db
    .prepare('SELECT id, name FROM students WHERE id = ?')
    .bind(studentId)
    .first<{ id: number; name: string }>();
  if (!student) throw notFound('Student');
  const start = input.start_date ?? today;
  checkStartDate(start, today);

  const last = await db
    .prepare(
      `SELECT status, end_date FROM tuitions WHERE student_id = ?
       ORDER BY start_date DESC, id DESC LIMIT 1`,
    )
    .bind(studentId)
    .first<{ status: string; end_date: string | null }>();
  if (last?.status === 'active') throw conflict(`${student.name} is still active`);
  if (last?.end_date && start <= last.end_date) {
    throw conflict(`${student.name}'s last tuition ends ${formatDayMonth(last.end_date)}. Start after that.`, {
      fields: { start_date: `Must be after ${formatDayMonth(last.end_date)}` },
    });
  }
  await db.batch(
    tuitionInsertStatements(db, '?', [studentId], start, input.monthly_salary, today, 'returning student'),
  );
  return { student_id: studentId };
}

/** Continue: creates the next cycle once the latest one has completed, within the 5-day window. */
export async function continueTuition(db: D1Database, tuitionId: number, today: string) {
  const t = await getTuition(db, tuitionId);
  const latest = await getLatestCycle(db, tuitionId);
  if (t.status !== 'active') {
    if (t.end_reason === 'auto') {
      throw conflict(`${t.name} was auto-ended on ${formatDayMonth(t.end_date!)} · Bring back`, {
        auto_ended: true,
        student_id: t.student_id,
      });
    }
    throw conflict(`${t.name} has ended`);
  }
  const d = decisionInfo(latest.cycle_end, today);
  if (!d.awaiting) throw conflict(`${t.name}'s ${monthName(latest.period_month)} cycle is still running`);
  if (d.expired) {
    throw conflict(`${t.name} was auto-ended on ${formatDayMonth(latest.cycle_end)} · Bring back`, {
      auto_ended: true,
      student_id: t.student_id,
    });
  }
  const next: CyclePlan = nextCycle(latest, t.anchor_day);
  const now = nowIso();
  // INSERT OR IGNORE + UNIQUE(tuition_id, period_month): a double Continue creates one cycle.
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO cycles (tuition_id, period_month, cycle_start, cycle_end, due_date, base_amount, amount_due)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM tuitions WHERE id = ? AND status = 'active')`,
      )
      .bind(
        tuitionId,
        next.period_month,
        next.cycle_start,
        next.cycle_end,
        next.due_date,
        t.monthly_salary,
        t.monthly_salary,
        tuitionId,
      ),
    db
      .prepare(
        `INSERT INTO tuition_events (tuition_id, type, effective_date, amount, created_at)
         SELECT ?, 'continue', ?, ?, ? WHERE changes() = 1`,
      )
      .bind(tuitionId, next.cycle_start, t.monthly_salary, now),
  ]);
  return { period_month: next.period_month };
}

/** End a tuition: after a completed cycle, or partway through the latest cycle (D2). */
export async function endTuition(db: D1Database, tuitionId: number, input: EndInput, today: string) {
  const t = await getTuition(db, tuitionId);
  if (t.status !== 'active') throw conflict(`${t.name} has already ended`);
  const latest = await getLatestCycle(db, tuitionId);
  const d = decisionInfo(latest.cycle_end, today);
  if (d.expired) throw conflict(`${t.name} was auto-ended on ${formatDayMonth(latest.cycle_end)}`);
  const now = nowIso();

  if (input.mode === 'after_cycle') {
    if (!d.awaiting) {
      throw conflict(`${t.name}'s cycle is still running. Choose an end date to end partway.`);
    }
    await db.batch([
      db
        .prepare(
          `UPDATE tuitions SET status = 'ended', end_date = ?, end_reason = 'manual', end_mode = 'after_cycle'
           WHERE id = ? AND status = 'active'`,
        )
        .bind(latest.cycle_end, tuitionId),
      db
        .prepare(
          `INSERT INTO tuition_events (tuition_id, type, effective_date, data, created_at)
           SELECT ?, 'end', ?, ?, ? WHERE changes() = 1`,
        )
        .bind(tuitionId, latest.cycle_end, JSON.stringify({ mode: 'after_cycle', cycle_id: latest.id }), now),
    ]);
    return { end_date: latest.cycle_end };
  }

  // Partway: the latest cycle is shortened to the end date and owes the amount taken (or ৳0).
  const endDate = input.end_date;
  if (endDate < latest.cycle_start || endDate > latest.cycle_end) {
    throw badRequest(
      `End date must be within the ${monthName(latest.period_month)} cycle (${formatDayMonth(latest.cycle_start)} – ${formatDayMonth(latest.cycle_end)})`,
      { fields: { end_date: 'Outside the current cycle' } },
    );
  }
  const amount = input.take.kind === 'amount' ? input.take.amount : 0;
  if (amount < latest.paid) {
    throw badRequest(`৳${latest.paid} was already received for this cycle. Take at least that.`, {
      fields: { amount: `At least ৳${latest.paid}` },
    });
  }
  const receivedNow =
    input.take.kind === 'amount' && input.take.received ? amount - latest.paid : 0;
  const paidOn = minDate(endDate, today);
  const mode = input.take.kind === 'amount' ? 'partway_amount' : 'partway_free';
  const undoData = {
    mode,
    cycle_id: latest.id,
    prev: {
      cycle_end: latest.cycle_end,
      due_date: latest.due_date,
      amount_due: latest.amount_due,
      adjust_reason: latest.adjust_reason,
      adjust_note: latest.adjust_note,
    },
    payment_client_key: receivedNow > 0 ? `end-${tuitionId}-${now}` : null,
  };

  const stmts = [
    db
      .prepare(
        `UPDATE tuitions SET status = 'ended', end_date = ?, end_reason = 'manual', end_mode = ?
         WHERE id = ? AND status = 'active'`,
      )
      .bind(endDate, mode, tuitionId),
    db
      .prepare(`UPDATE cycles SET cycle_end = ?, due_date = ?, amount_due = ?, adjust_reason = NULL, adjust_note = NULL WHERE id = ?`)
      .bind(endDate, addDays(endDate, 1), amount, latest.id),
    db
      .prepare(
        `INSERT INTO tuition_events (tuition_id, type, effective_date, amount, data, created_at)
         VALUES (?, 'end', ?, ?, ?, ?)`,
      )
      .bind(tuitionId, endDate, amount, JSON.stringify(undoData), now),
  ];
  if (receivedNow > 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO payments (cycle_id, amount, paid_on, note, client_key, created_at)
           VALUES (?, ?, ?, 'taken when ended', ?, ?)`,
        )
        .bind(latest.id, receivedNow, paidOn, undoData.payment_client_key, now),
    );
  }
  await db.batch(stmts);
  return { end_date: endDate };
}

/** D3 · Undo end: restores the tuition (and the shortened cycle) while still allowed. */
export async function undoEnd(db: D1Database, tuitionId: number, today: string) {
  const t = await getTuition(db, tuitionId);
  if (t.status !== 'ended') throw conflict(`${t.name} hasn't ended`);
  const latest = await getLatestCycle(db, tuitionId);
  if (!canUndoEnd(t, latest.cycle_end, today)) {
    throw conflict(`It's too late to undo ${t.name}'s end. Bring them back with Old instead.`);
  }
  const newer = await db
    .prepare('SELECT 1 FROM tuitions WHERE student_id = ? AND id > ? LIMIT 1')
    .bind(t.student_id, tuitionId)
    .first();
  if (newer) throw conflict(`${t.name} has been added again since`);

  const ev = await db
    .prepare(
      `SELECT data FROM tuition_events WHERE tuition_id = ? AND type = 'end' ORDER BY id DESC LIMIT 1`,
    )
    .bind(tuitionId)
    .first<{ data: string | null }>();
  const data = ev?.data ? (JSON.parse(ev.data) as Record<string, unknown>) : {};
  const now = nowIso();
  const stmts = [
    db
      .prepare(
        `UPDATE tuitions SET status = 'active', end_date = NULL, end_reason = NULL, end_mode = NULL
         WHERE id = ? AND status = 'ended'`,
      )
      .bind(tuitionId),
    db
      .prepare(`INSERT INTO tuition_events (tuition_id, type, effective_date, created_at) VALUES (?, 'end_undo', ?, ?)`)
      .bind(tuitionId, today, now),
  ];
  const prev = data.prev as
    | { cycle_end: string; due_date: string; amount_due: number; adjust_reason: string | null; adjust_note: string | null }
    | undefined;
  if (prev && typeof data.cycle_id === 'number') {
    stmts.push(
      db
        .prepare(
          `UPDATE cycles SET cycle_end = ?, due_date = ?, amount_due = ?, adjust_reason = ?, adjust_note = ? WHERE id = ?`,
        )
        .bind(prev.cycle_end, prev.due_date, prev.amount_due, prev.adjust_reason, prev.adjust_note, data.cycle_id),
    );
  }
  if (typeof data.payment_client_key === 'string') {
    stmts.push(db.prepare('DELETE FROM payments WHERE client_key = ?').bind(data.payment_client_key));
  }
  await db.batch(stmts);
  return { ok: true };
}

/**
 * D4 · Permanent salary change from `fromMonth`: future cycles use it, and existing cycles from that
 * month on that are unpaid, not partly paid and not adjusted are updated too.
 */
export async function changeSalary(
  db: D1Database,
  tuitionId: number,
  input: { monthly_salary: number; from_month: string },
) {
  const t = await getTuition(db, tuitionId);
  if (t.status !== 'active') throw conflict(`${t.name} has ended. Bring them back with Old to set a new salary.`);
  const results = await db.batch([
    db.prepare('UPDATE tuitions SET monthly_salary = ? WHERE id = ?').bind(input.monthly_salary, tuitionId),
    db
      .prepare(
        `UPDATE cycles SET base_amount = ?, amount_due = ?
         WHERE tuition_id = ? AND period_month >= ?
           AND adjust_reason IS NULL AND amount_due = base_amount
           AND NOT EXISTS (SELECT 1 FROM payments WHERE cycle_id = cycles.id)`,
      )
      .bind(input.monthly_salary, input.monthly_salary, tuitionId, input.from_month),
    db
      .prepare(
        `INSERT INTO tuition_events (tuition_id, type, effective_date, amount, created_at) VALUES (?, 'salary_change', ?, ?, ?)`,
      )
      .bind(tuitionId, `${input.from_month}-01`, input.monthly_salary, nowIso()),
  ]);
  return { updated_cycles: results[1]?.meta.changes ?? 0 };
}
