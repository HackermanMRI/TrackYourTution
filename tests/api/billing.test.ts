import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { addStudent, login } from './helpers';

describe('adding students', () => {
  it('validation rejects bad input with field messages', async () => {
    const c = await login();
    const res = await c.json('POST', '/api/students', {
      name: '',
      gender: 'other',
      start_date: '2027-02-30',
      monthly_salary: -5,
    });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields)).toEqual(
      expect.arrayContaining(['name', 'gender', 'start_date', 'monthly_salary']),
    );
  });

  it('rejects fractional salary and unknown fields types', async () => {
    const c = await login();
    const res = await c.json('POST', '/api/students', {
      name: 'A', gender: 'male', start_date: '2026-12-01', monthly_salary: 10.5,
    });
    expect(res.status).toBe(400);
  });

  it('a start today creates exactly one cycle with the start day as anchor', async () => {
    const c = await login('2026-12-21');
    await addStudent(c, { name: 'Mim', start_date: '2026-12-21', monthly_salary: 2500 });
    const m = await c.json('GET', '/api/months/2026-12');
    const row = m.body.rows.find((r: any) => r.name === 'Mim');
    expect(row.state).toBe('running');
    expect(row.cycle).toMatchObject({ cycle_start: '2026-12-21', cycle_end: '2027-01-20', due_date: '2027-01-21' });
  });

  it('D1: a past start date backfills every cycle up to today, all unpaid', async () => {
    const c = await login('2026-12-21');
    const { tuition_id } = await addStudent(c, { name: 'Back', start_date: '2026-09-14' });
    const { results } = await env.DB.prepare('SELECT period_month FROM cycles WHERE tuition_id = ? ORDER BY period_month')
      .bind(tuition_id)
      .all<{ period_month: string }>();
    expect(results.map((r) => r.period_month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    const unpaid = await c.json('GET', '/api/unpaid');
    expect(unpaid.body.cycles.filter((x: any) => x.name === 'Back')).toHaveLength(4);
  });

  it('rejects a start date more than 60 days ahead', async () => {
    const c = await login('2026-12-21');
    const res = await c.json('POST', '/api/students', {
      name: 'Far', gender: 'female', start_date: '2027-03-01', monthly_salary: 1000,
    });
    expect(res.status).toBe(400);
  });
});

describe('Continue / End / auto-end', () => {
  it('Continue is refused while the cycle runs, allowed within 5 days after, and idempotent', async () => {
    const c = await login('2026-12-10');
    const { tuition_id } = await addStudent(c, { name: 'Cont', start_date: '2026-11-14' });
    expect((await c.json('POST', `/api/tuitions/${tuition_id}/continue`, {})).status).toBe(409);
    c.today = '2026-12-16';
    const m = await c.json('GET', '/api/months/2026-12');
    const row = m.body.rows.find((r: any) => r.name === 'Cont');
    expect(row.state).toBe('awaiting');
    expect(row.decision).toMatchObject({ deadline: '2026-12-18', daysLeft: 2, nextMonth: '2026-12' });
    const ok = await c.json('POST', `/api/tuitions/${tuition_id}/continue`, {});
    expect(ok.body.period_month).toBe('2026-12');
    await c.json('POST', `/api/tuitions/${tuition_id}/continue`, {}); // double press
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM cycles WHERE tuition_id = ?').bind(tuition_id).first<{ n: number }>();
    expect(n?.n).toBe(2);
  });

  it('auto-ends after 5 days with no choice; Continue is then refused with a clear message', async () => {
    const c = await login('2026-12-19');
    const { tuition_id } = await addStudent(c, { name: 'Auto', start_date: '2026-11-14' });
    // addStudent backfilled: 14 Nov cycle ended 13 Dec, but backfill also created Dec. Remove Dec to simulate no Continue.
    await env.DB.prepare("DELETE FROM cycles WHERE tuition_id = ? AND period_month = '2026-12'").bind(tuition_id).run();
    const d = await c.json('GET', '/api/dashboard');
    expect(d.body.autoEnded.map((a: any) => a.name)).toContain('Auto');
    const t = await env.DB.prepare('SELECT status, end_date, end_reason FROM tuitions WHERE id = ?').bind(tuition_id).first();
    expect(t).toMatchObject({ status: 'ended', end_date: '2026-12-13', end_reason: 'auto' });
    const cont = await c.json('POST', `/api/tuitions/${tuition_id}/continue`, {});
    expect(cont.status).toBe(409);
    expect(cont.body.error.message).toBe('Auto was auto-ended on 13 Dec · Bring back');
  });

  it('auto-end run twice in parallel ends the tuition once and writes one event', async () => {
    const c = await login('2026-12-19');
    const { tuition_id } = await addStudent(c, { name: 'Twice', start_date: '2026-11-14' });
    await env.DB.prepare("DELETE FROM cycles WHERE tuition_id = ? AND period_month = '2026-12'").bind(tuition_id).run();
    const [a, b] = await Promise.all([c.json('GET', '/api/dashboard'), c.json('GET', '/api/students')]);
    const names = [...a.body.autoEnded, ...b.body.autoEnded].filter((x: any) => x.name === 'Twice');
    expect(names).toHaveLength(1);
    const ev = await env.DB.prepare("SELECT COUNT(*) AS n FROM tuition_events WHERE tuition_id = ? AND type = 'end'")
      .bind(tuition_id)
      .first<{ n: number }>();
    expect(ev?.n).toBe(1);
  });

  it('End after a completed cycle ends on its last day, nothing partial', async () => {
    const c = await login('2026-12-15');
    const { tuition_id } = await addStudent(c, { name: 'EndA', start_date: '2026-11-14' });
    await env.DB.prepare("DELETE FROM cycles WHERE tuition_id = ? AND period_month = '2026-12'").bind(tuition_id).run();
    const res = await c.json('POST', `/api/tuitions/${tuition_id}/end`, { mode: 'after_cycle' });
    expect(res.body.end_date).toBe('2026-12-13');
    const old = await c.json('GET', '/api/students');
    expect(old.body.old.find((o: any) => o.name === 'EndA')).toMatchObject({ canUndoEnd: true, last_salary: 3000 });
  });

  it('End after cycle is refused while the cycle still runs', async () => {
    const c = await login('2026-12-10');
    const { tuition_id } = await addStudent(c, { name: 'EndRun', start_date: '2026-11-14' });
    expect((await c.json('POST', `/api/tuitions/${tuition_id}/end`, { mode: 'after_cycle' })).status).toBe(409);
  });

  it('D2: end partway with an amount received shortens the cycle and records the payment', async () => {
    const c = await login('2026-12-20');
    const { tuition_id } = await addStudent(c, { name: 'Part', start_date: '2026-12-14', monthly_salary: 3100 });
    const res = await c.json('POST', `/api/tuitions/${tuition_id}/end`, {
      mode: 'partway',
      end_date: '2026-12-20',
      take: { kind: 'amount', amount: 700, received: true },
    });
    expect(res.status).toBe(200);
    const m = await c.json('GET', '/api/months/2026-12');
    const row = m.body.rows.find((r: any) => r.name === 'Part');
    expect(row.state).toBe('ending'); // end date is today → still shown, with Undo
    expect(row.end.canUndo).toBe(true);
    expect(row.cycle).toMatchObject({
      cycle_end: '2026-12-20',
      due_date: '2026-12-21',
      amount_due: 700,
      paid: 700,
      status: 'paid',
      ended_early: true,
    });
    const d = await c.json('GET', '/api/dashboard');
    expect(d.body.income.thisMonth).toBe(700);
  });

  it('D2: let go free → ৳0, Waived', async () => {
    const c = await login('2026-12-20');
    const { tuition_id } = await addStudent(c, { name: 'Free', start_date: '2026-12-14' });
    await c.json('POST', `/api/tuitions/${tuition_id}/end`, { mode: 'partway', end_date: '2026-12-18', take: { kind: 'free' } });
    const m = await c.json('GET', '/api/months/2026-12');
    // end date has passed → off the running month's list, but its cycle is Waived
    expect(m.body.rows.find((r: any) => r.name === 'Free')).toBeUndefined();
    expect(m.body.cycles.find((x: any) => x.name === 'Free')).toMatchObject({ status: 'waived', amount_due: 0 });
  });

  it('D2: the end date must fall inside the latest cycle', async () => {
    const c = await login('2026-12-20');
    const { tuition_id } = await addStudent(c, { name: 'Out', start_date: '2026-12-14' });
    const res = await c.json('POST', `/api/tuitions/${tuition_id}/end`, { mode: 'partway', end_date: '2026-12-01', take: { kind: 'free' } });
    expect(res.status).toBe(400);
  });

  it('D3: undo end restores the tuition, the full cycle and removes the end payment', async () => {
    const c = await login('2026-12-20');
    const { tuition_id, cycle_id } = await addStudent(c, { name: 'Undo', start_date: '2026-12-14', monthly_salary: 3100 });
    await c.json('POST', `/api/tuitions/${tuition_id}/end`, {
      mode: 'partway', end_date: '2026-12-25', take: { kind: 'amount', amount: 1200, received: true },
    });
    const undo = await c.json('POST', `/api/tuitions/${tuition_id}/end/undo`, {});
    expect(undo.status).toBe(200);
    const cyc = await env.DB.prepare('SELECT cycle_end, amount_due FROM cycles WHERE id = ?').bind(cycle_id).first();
    expect(cyc).toMatchObject({ cycle_end: '2027-01-13', amount_due: 3100 });
    const pays = await env.DB.prepare('SELECT COUNT(*) AS n FROM payments WHERE cycle_id = ?').bind(cycle_id).first<{ n: number }>();
    expect(pays?.n).toBe(0);
    const t = await env.DB.prepare('SELECT status FROM tuitions WHERE id = ?').bind(tuition_id).first();
    expect(t).toMatchObject({ status: 'active' });
  });

  it('D3: undo is refused once the end date has passed', async () => {
    const c = await login('2026-12-20');
    const { tuition_id } = await addStudent(c, { name: 'Late', start_date: '2026-12-14' });
    await c.json('POST', `/api/tuitions/${tuition_id}/end`, { mode: 'partway', end_date: '2026-12-20', take: { kind: 'free' } });
    c.today = '2026-12-21';
    expect((await c.json('POST', `/api/tuitions/${tuition_id}/end/undo`, {})).status).toBe(409);
  });
});

describe('re-adding an old student', () => {
  it('re-add creates a new tuition with a new anchor and keeps one student', async () => {
    const c = await login('2026-12-20');
    const { tuition_id, student_id } = await addStudent(c, { name: 'Back2', start_date: '2026-12-01' });
    await c.json('POST', `/api/tuitions/${tuition_id}/end`, { mode: 'partway', end_date: '2026-12-05', take: { kind: 'free' } });
    const res = await c.json('POST', `/api/students/${student_id}/readd`, { monthly_salary: 3500 });
    expect(res.status).toBe(201);
    const t = await env.DB.prepare('SELECT start_date, anchor_day, monthly_salary FROM tuitions WHERE student_id = ? ORDER BY id DESC').bind(student_id).first();
    expect(t).toMatchObject({ start_date: '2026-12-20', anchor_day: 20, monthly_salary: 3500 });
    const s = await env.DB.prepare('SELECT COUNT(*) AS n FROM students WHERE name = ?').bind('Back2').first<{ n: number }>();
    expect(s?.n).toBe(1);
  });

  it('re-adding a student who is still active is rejected', async () => {
    const c = await login('2026-12-20');
    const { student_id } = await addStudent(c, { name: 'Active', start_date: '2026-12-01' });
    expect((await c.json('POST', `/api/students/${student_id}/readd`, { monthly_salary: 3000 })).status).toBe(409);
  });

  it('re-add may not overlap the old tuition', async () => {
    const c = await login('2026-12-20');
    const { tuition_id, student_id } = await addStudent(c, { name: 'Overlap', start_date: '2026-12-01' });
    await c.json('POST', `/api/tuitions/${tuition_id}/end`, { mode: 'partway', end_date: '2026-12-10', take: { kind: 'free' } });
    const res = await c.json('POST', `/api/students/${student_id}/readd`, { monthly_salary: 3000, start_date: '2026-12-10' });
    expect(res.status).toBe(409);
  });
});

describe('D4: salary change', () => {
  it('updates future cycles and unpaid, unadjusted cycles from the chosen month only', async () => {
    const c = await login('2026-12-21');
    const { tuition_id } = await addStudent(c, { name: 'Raise', start_date: '2026-09-14', monthly_salary: 3000 });
    const ids = (await env.DB.prepare('SELECT id, period_month FROM cycles WHERE tuition_id = ? ORDER BY period_month').bind(tuition_id).all<{ id: number; period_month: string }>()).results;
    const [sep, oct, nov, dec] = ids;
    await c.json('POST', `/api/cycles/${oct!.id}/payments`, { amount: 1000 }); // partly paid → untouched
    await c.json('PATCH', `/api/cycles/${nov!.id}`, { action: 'adjust', kind: 'half', reason: 'exams' }); // adjusted → untouched
    const res = await c.json('POST', `/api/tuitions/${tuition_id}/salary`, { monthly_salary: 3500, from_month: '2026-10' });
    expect(res.body.updated_cycles).toBe(1); // only December
    const after = (await env.DB.prepare('SELECT id, amount_due FROM cycles WHERE tuition_id = ? ORDER BY period_month').bind(tuition_id).all<{ amount_due: number }>()).results;
    expect(after.map((r) => r.amount_due)).toEqual([3000, 3000, 1500, 3500]);
    void sep;
    void dec;
  });
});

describe('student detail', () => {
  it('returns the student, every period and cycle newest first, with totals', async () => {
    const c = await login('2026-12-21');
    const { student_id, cycle_id } = await addStudent(c, { start_date: '2026-10-14' });
    await c.json('POST', `/api/cycles/${cycle_id}/payments`, {});
    const res = await c.json('GET', `/api/students/${student_id}`);
    expect(res.status).toBe(200);
    expect(res.body.student.name).toBe('Rafi');
    expect(res.body.tuitions).toHaveLength(1);
    expect(res.body.cycles.map((x: any) => x.period_month)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(res.body.totals).toEqual({ paid: 3000, outstanding: 6000, months: 3 });
    expect((await c.json('GET', '/api/students/99999')).status).toBe(404);
    expect((await c.json('GET', '/api/students/abc')).status).toBe(400);
  });
});
