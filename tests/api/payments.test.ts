import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { addStudent, login } from './helpers';

describe('payments', () => {
  it('full payment → Paid; repeating it is a no-op', async () => {
    const c = await login('2026-12-15');
    const { cycle_id } = await addStudent(c, { name: 'Pay1', start_date: '2026-11-14' });
    const first = await c.json('POST', `/api/cycles/${cycle_id}/payments`, {});
    expect(first.status).toBe(201);
    expect(first.body.cycle).toMatchObject({ status: 'paid', paid: 3000, remaining: 0 });
    const again = await c.json('POST', `/api/cycles/${cycle_id}/payments`, {});
    expect(again.status).toBe(200);
    expect(again.body.noop).toBe(true);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM payments WHERE cycle_id = ?').bind(cycle_id).first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it('double press in parallel records one payment', async () => {
    const c = await login('2026-12-15');
    const { cycle_id } = await addStudent(c, { name: 'Dbl', start_date: '2026-11-14' });
    await Promise.all([
      c.json('POST', `/api/cycles/${cycle_id}/payments`, {}),
      c.json('POST', `/api/cycles/${cycle_id}/payments`, {}),
      c.json('POST', `/api/cycles/${cycle_id}/payments`, {}),
    ]);
    const s = await env.DB.prepare('SELECT SUM(amount) AS t FROM payments WHERE cycle_id = ?').bind(cycle_id).first<{ t: number }>();
    expect(s?.t).toBe(3000);
  });

  it('a retried request with the same client_key is applied once', async () => {
    const c = await login('2026-12-15');
    const { cycle_id } = await addStudent(c, { name: 'Key', start_date: '2026-11-14' });
    const body = { amount: 1000, client_key: 'abc12345key' };
    await c.json('POST', `/api/cycles/${cycle_id}/payments`, body);
    const retry = await c.json('POST', `/api/cycles/${cycle_id}/payments`, body);
    expect(retry.body.noop).toBe(true);
    expect(retry.body.cycle.paid).toBe(1000);
  });

  it('partial now, remainder next month: income splits across both months', async () => {
    const c = await login('2026-12-20');
    const { cycle_id } = await addStudent(c, { name: 'Split', start_date: '2026-11-14' });
    const part = await c.json('POST', `/api/cycles/${cycle_id}/payments`, { amount: 1000 });
    expect(part.body.cycle).toMatchObject({ status: 'partial', remaining: 2000, timing: 'due' });
    expect((await c.json('GET', '/api/dashboard')).body.income.thisMonth).toBe(1000);
    c.today = '2027-01-05';
    const rest = await c.json('POST', `/api/cycles/${cycle_id}/payments`, {});
    expect(rest.body.cycle).toMatchObject({ status: 'paid', paid: 3000 });
    const jan = await c.json('GET', '/api/dashboard');
    expect(jan.body.income.thisMonth).toBe(2000);
    expect(Object.values(jan.body.income.byStudent)).toEqual([2000]);
  });

  it('a payment dated to an earlier month counts there, not this month', async () => {
    const c = await login('2026-12-20');
    const { cycle_id } = await addStudent(c, { name: 'Backdate', start_date: '2026-10-14' });
    await c.json('POST', `/api/cycles/${cycle_id}/payments`, { paid_on: '2026-11-20' });
    expect((await c.json('GET', '/api/dashboard')).body.income.thisMonth).toBe(0);
  });

  it('refuses more than what is owed, and future dates', async () => {
    const c = await login('2026-12-20');
    const { cycle_id } = await addStudent(c, { name: 'Over', start_date: '2026-11-14' });
    expect((await c.json('POST', `/api/cycles/${cycle_id}/payments`, { amount: 3001 })).status).toBe(400);
    expect((await c.json('POST', `/api/cycles/${cycle_id}/payments`, { paid_on: '2026-12-25' })).status).toBe(400);
  });

  it('Undo removes only the newest payment; Mark unpaid removes all', async () => {
    const c = await login('2026-12-20');
    const { cycle_id } = await addStudent(c, { name: 'Undo1', start_date: '2026-11-14' });
    await c.json('POST', `/api/cycles/${cycle_id}/payments`, { amount: 1000 });
    const second = await c.json('POST', `/api/cycles/${cycle_id}/payments`, { amount: 500 });
    const undo = await c.json('DELETE', `/api/payments/${second.body.payment_id}`);
    expect(undo.body.cycle).toMatchObject({ paid: 1000, status: 'partial' });
    const unpaid = await c.json('DELETE', `/api/cycles/${cycle_id}/payments`);
    expect(unpaid.body.cycle).toMatchObject({ paid: 0, status: 'due' });
  });

  it('adjusted to ৳0 → Waived, no payment needed; reset brings it back', async () => {
    const c = await login('2026-12-20');
    const { cycle_id } = await addStudent(c, { name: 'Waive', start_date: '2026-11-14' });
    const w = await c.json('PATCH', `/api/cycles/${cycle_id}`, { action: 'adjust', kind: 'custom', amount: 0, reason: 'absent' });
    expect(w.body.cycle).toMatchObject({ status: 'waived', amount_due: 0, base_amount: 3000, adjust_reason: 'absent' });
    const r = await c.json('PATCH', `/api/cycles/${cycle_id}`, { action: 'reset' });
    expect(r.body.cycle).toMatchObject({ amount_due: 3000, adjust_reason: null });
  });

  it('adjust half pays the adjusted amount; Other needs a note; paid months cannot be adjusted', async () => {
    const c = await login('2026-12-20');
    const { cycle_id } = await addStudent(c, { name: 'Half', start_date: '2026-11-14' });
    expect((await c.json('PATCH', `/api/cycles/${cycle_id}`, { action: 'adjust', kind: 'half', reason: 'other' })).status).toBe(400);
    await c.json('PATCH', `/api/cycles/${cycle_id}`, { action: 'adjust', kind: 'half', reason: 'exams' });
    const paid = await c.json('POST', `/api/cycles/${cycle_id}/payments`, {});
    expect(paid.body.cycle).toMatchObject({ paid: 1500, status: 'paid' });
    expect((await c.json('PATCH', `/api/cycles/${cycle_id}`, { action: 'reset' })).status).toBe(409);
  });

  it('pays several months for one student at once, and refuses mixing students', async () => {
    const c = await login('2026-12-21');
    await addStudent(c, { name: 'Multi', start_date: '2026-09-14' });
    const other = await addStudent(c, { name: 'Other', start_date: '2026-11-14' });
    const unpaid = (await c.json('GET', '/api/unpaid')).body.cycles.filter((x: any) => x.name === 'Multi');
    const ids = unpaid.slice(0, 3).map((x: any) => x.id);
    const mixed = await c.json('POST', '/api/payments/batch', { cycle_ids: [ids[0], other.cycle_id] });
    expect(mixed.status).toBe(400);
    const res = await c.json('POST', '/api/payments/batch', { cycle_ids: ids });
    expect(res.body.paid).toBe(3);
    expect(res.body.payment_ids).toHaveLength(3);
    expect((await c.json('GET', '/api/dashboard')).body.income.thisMonth).toBe(9000);
    // Undo deletes exactly those payments
    for (const id of res.body.payment_ids) expect((await c.json('DELETE', `/api/payments/${id}`)).status).toBe(200);
    expect((await c.json('GET', '/api/dashboard')).body.income.thisMonth).toBe(0);
  });
});

describe('dashboard', () => {
  it('groups overdue students with months owed, sorted by months then amount', async () => {
    const c = await login('2026-12-21');
    await addStudent(c, { name: 'Tanvir', start_date: '2026-08-10' }); // Aug, Sep, Oct, Nov overdue
    await addStudent(c, { name: 'Mim', start_date: '2026-11-14', monthly_salary: 2500 }); // Nov due 14 Dec, in grace
    const d = await c.json('GET', '/api/dashboard');
    const t = d.body.overdue.find((o: any) => o.name === 'Tanvir');
    // Nov cycle (10 Nov – 9 Dec) was due 10 Dec; grace ended 19 Dec → overdue on the 21st
    expect(t).toMatchObject({ count: 4, months: ['2026-08', '2026-09', '2026-10', '2026-11'], total: 12000 });
    expect(d.body.overdue.find((o: any) => o.name === 'Mim')).toBeUndefined();
    const mim = d.body.lastMonth.rows.find((r: any) => r.name === 'Mim');
    expect(mim.status).toBe('due');
    expect(d.body.badges.salary).toBeGreaterThanOrEqual(1);
    expect(d.body.mood).toBe('overdue');
  });

  it('status updates list students waiting for Continue/End with a countdown', async () => {
    const c = await login('2026-12-15');
    const { tuition_id } = await addStudent(c, { name: 'Wait', start_date: '2026-11-14' });
    await env.DB.prepare("DELETE FROM cycles WHERE tuition_id = ? AND period_month = '2026-12'").bind(tuition_id).run();
    const d = await c.json('GET', '/api/dashboard');
    expect(d.body.statusUpdates.find((s: any) => s.name === 'Wait')).toMatchObject({ deadline: '2026-12-18', daysLeft: 3 });
    expect(d.body.badges.students).toBeGreaterThanOrEqual(1);
  });
});
