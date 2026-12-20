/**
 * Cycle amounts and payments: Adjust (half/custom + reason), reset, notes, record a payment
 * (full or partial, idempotent), pay several months at once, undo one payment, mark unpaid.
 */
import { halfOf } from '../../shared/billing';
import { formatMoney } from '../../shared/format';
import type { CyclePatchInput, PaymentInput } from '../../shared/schemas';
import { nowIso } from '../lib/clock';
import { badRequest, conflict, notFound } from '../lib/errors';

interface CycleState {
  id: number;
  tuition_id: number;
  student_id: number;
  name: string;
  base_amount: number;
  amount_due: number;
  paid: number;
}

async function cycleState(db: D1Database, id: number): Promise<CycleState> {
  const row = await db
    .prepare(
      `SELECT c.id, c.tuition_id, t.student_id, s.name, c.base_amount, c.amount_due,
              COALESCE((SELECT SUM(amount) FROM payments WHERE cycle_id = c.id), 0) AS paid
       FROM cycles c JOIN tuitions t ON t.id = c.tuition_id JOIN students s ON s.id = t.student_id
       WHERE c.id = ?`,
    )
    .bind(id)
    .first<CycleState>();
  if (!row) throw notFound('Cycle');
  return row;
}

export async function patchCycle(db: D1Database, id: number, input: CyclePatchInput) {
  const c = await cycleState(db, id);
  if (input.action === 'note') {
    await db.prepare('UPDATE cycles SET note = ? WHERE id = ?').bind(input.note ?? null, id).run();
    return;
  }
  if (c.paid >= c.amount_due && c.amount_due > 0) {
    throw conflict(`This month is already paid. Mark it unpaid first to change the amount.`);
  }
  if (input.action === 'reset') {
    if (c.base_amount < c.paid) throw conflict(`${formatMoney(c.paid)} was already received`);
    await db
      .prepare('UPDATE cycles SET amount_due = base_amount, adjust_reason = NULL, adjust_note = NULL WHERE id = ?')
      .bind(id)
      .run();
    return;
  }
  let amount: number;
  if (input.kind === 'half') amount = halfOf(c.base_amount);
  else {
    if (input.amount === undefined) throw badRequest('Enter an amount', { fields: { amount: 'Enter an amount' } });
    amount = input.amount;
  }
  if (amount > c.base_amount) {
    throw badRequest(`An adjusted amount can't be more than the regular ${formatMoney(c.base_amount)}`, {
      fields: { amount: `At most ${formatMoney(c.base_amount)}` },
    });
  }
  if (amount < c.paid) {
    throw badRequest(`${formatMoney(c.paid)} was already received for this month`, {
      fields: { amount: `At least ${formatMoney(c.paid)}` },
    });
  }
  if (input.reason === 'other' && !input.note) {
    throw badRequest('Add a short note for "Other"', { fields: { note: 'Add a note' } });
  }
  await db
    .prepare('UPDATE cycles SET amount_due = ?, adjust_reason = ?, adjust_note = ? WHERE id = ?')
    .bind(amount, input.reason, input.note ?? null, id)
    .run();
}

/**
 * Records money received for a cycle. Defaults: the full amount still owed, received today.
 * Idempotent twice over: a repeated `client_key` is ignored, and the insert only happens while the
 * cycle still owes at least that amount, so a double press can never count money twice.
 */
export async function recordPayment(db: D1Database, cycleId: number, input: PaymentInput, today: string) {
  const c = await cycleState(db, cycleId);
  if (input.client_key) {
    const seen = await db
      .prepare('SELECT id FROM payments WHERE client_key = ?')
      .bind(input.client_key)
      .first<{ id: number }>();
    if (seen) return { payment_id: seen.id, noop: true };
  }
  const remaining = c.amount_due - c.paid;
  if (remaining <= 0) return { payment_id: null, noop: true };
  const amount = input.amount ?? remaining;
  if (amount > remaining) {
    throw badRequest(`Only ${formatMoney(remaining)} is owed for this month`, {
      fields: { amount: `At most ${formatMoney(remaining)}` },
    });
  }
  const paidOn = input.paid_on ?? today;
  if (paidOn > today) throw badRequest("The date received can't be in the future", { fields: { paid_on: 'Not in the future' } });

  const res = await db
    .prepare(
      `INSERT INTO payments (cycle_id, amount, paid_on, note, client_key, created_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE (SELECT amount_due FROM cycles WHERE id = ?)
           - COALESCE((SELECT SUM(amount) FROM payments WHERE cycle_id = ?), 0) >= ?
       ON CONFLICT (client_key) DO NOTHING`,
    )
    .bind(cycleId, amount, paidOn, input.note ?? null, input.client_key ?? null, nowIso(), cycleId, cycleId, amount)
    .run();
  if ((res.meta.changes ?? 0) === 0) return { payment_id: null, noop: true };
  return { payment_id: Number(res.meta.last_row_id), noop: false };
}

/** "Mark 3 paid": pays what's left on several months of one student, in one transaction. */
export async function recordPaymentBatch(
  db: D1Database,
  cycleIds: number[],
  paidOn: string | undefined,
  clientKey: string | undefined,
  today: string,
) {
  const unique = [...new Set(cycleIds)];
  const { results } = await db
    .prepare(
      `SELECT c.id, t.student_id, c.amount_due,
              COALESCE((SELECT SUM(amount) FROM payments WHERE cycle_id = c.id), 0) AS paid
       FROM cycles c JOIN tuitions t ON t.id = c.tuition_id
       WHERE c.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(unique))
    .all<{ id: number; student_id: number; amount_due: number; paid: number }>();
  if (results.length !== unique.length) throw notFound('Cycle');
  if (new Set(results.map((r) => r.student_id)).size > 1) {
    throw badRequest('Select months for one student at a time');
  }
  const date = paidOn ?? today;
  if (date > today) throw badRequest("The date received can't be in the future");
  const now = nowIso();
  const stmts = results
    .filter((r) => r.amount_due - r.paid > 0)
    .map((r) => {
      const owed = r.amount_due - r.paid;
      return db
        .prepare(
          `INSERT INTO payments (cycle_id, amount, paid_on, client_key, created_at)
           SELECT ?, ?, ?, ?, ?
           WHERE (SELECT amount_due FROM cycles WHERE id = ?)
               - COALESCE((SELECT SUM(amount) FROM payments WHERE cycle_id = ?), 0) >= ?
           ON CONFLICT (client_key) DO NOTHING`,
        )
        .bind(r.id, owed, date, clientKey ? `${clientKey}-${r.id}` : null, now, r.id, r.id, owed);
    });
  if (stmts.length === 0) return { paid: 0, payment_ids: [] as number[] };
  const out = await db.batch(stmts);
  const inserted = out.filter((r) => (r.meta.changes ?? 0) > 0);
  // ids let the client undo exactly these payments (not earlier partial ones)
  return { paid: inserted.length, payment_ids: inserted.map((r) => Number(r.meta.last_row_id)) };
}

/** Undo: deletes one payment (the newest one the client just made). */
export async function deletePayment(db: D1Database, paymentId: number) {
  const row = await db.prepare('SELECT cycle_id FROM payments WHERE id = ?').bind(paymentId).first<{ cycle_id: number }>();
  if (!row) throw notFound('Payment');
  await db.prepare('DELETE FROM payments WHERE id = ?').bind(paymentId).run();
  return { cycle_id: row.cycle_id };
}

/** Mark unpaid: deletes all of a cycle's payments. */
export async function clearPayments(db: D1Database, cycleId: number) {
  await cycleState(db, cycleId);
  const res = await db.prepare('DELETE FROM payments WHERE cycle_id = ?').bind(cycleId).run();
  return { deleted: res.meta.changes ?? 0 };
}
