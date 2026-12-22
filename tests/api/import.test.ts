import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { addStudent, login } from './helpers';

const HEADER = 'name,class_range,gender,address,from_month,to_month,monthly_salary,unpaid_months,note';

describe('history import', () => {
  it('previews, commits in one batch, and counts in lifetime', async () => {
    const c = await login('2026-12-21');
    const csv = [
      HEADER,
      'Sadia,Class 6–7,Female,Dhanmondi,2022-01,2022-12,2500,2022-11;2022-12,',
      'Sadia,Class 8,Female,Dhanmondi,2023-01,2023-06,3000,,raise',
      '"Imran, Jr",Class 9,M,"Road 4, Uttara",2023-03,2023-05,2000,,',
    ].join('\n');
    const p = await c.json('POST', '/api/import/preview', { csv });
    expect(p.body).toMatchObject({ ok: true, students: 2, periods: 3, months: 21, unpaidMonths: 2, from: '2022-01' });
    expect(p.body.income).toBe(10 * 2500 + 6 * 3000 + 3 * 2000);
    const commit = await c.json('POST', '/api/import/commit', { csv });
    expect(commit.status).toBe(201);
    expect(commit.body).toMatchObject({ students: 2, tuitions: 3, months: 21, payments: 19 });

    const life = await c.json('GET', '/api/lifetime');
    expect(life.body.total).toBe(49000);
    expect(life.body.importedFrom).toBe('2022-01');
    expect(life.body.perStudent[0]).toMatchObject({ name: 'Sadia', total: 43000 });

    const pay = await env.DB.prepare(
      `SELECT p.paid_on FROM payments p JOIN cycles c ON c.id = p.cycle_id WHERE c.period_month = '2022-01'`,
    ).first<{ paid_on: string }>();
    expect(pay?.paid_on).toBe('2022-02-01');
    // unpaid imported months show in the Unpaid list
    const unpaid = await c.json('GET', '/api/unpaid');
    expect(unpaid.body.cycles.filter((x: any) => x.name === 'Sadia')).toHaveLength(2);
  });

  it('reports row errors and refuses to commit', async () => {
    const c = await login('2026-12-21');
    const csv = [
      HEADER,
      'A,,Other,,2022-01,2022-02,100,,',
      'B,,Male,,2022-05,2022-01,100,,',
      'C,,Male,,2026-10,2026-12,100,,',
      'D,,Male,,2022-01,2022-03,12.5,,',
      'E,,Male,X,2022-01,2022-06,100,,',
      'E,,Male,X,2022-04,2022-08,100,,',
    ].join('\n');
    const p = await c.json('POST', '/api/import/preview', { csv });
    expect(p.body.ok).toBe(false);
    const rows = p.body.errors.map((e: any) => e.row);
    expect(rows).toEqual(expect.arrayContaining([2, 3, 4, 5, 7]));
    expect((await c.json('POST', '/api/import/commit', { csv })).status).toBe(400);
  });

  it('a period may not overlap a tuition already in the tracker', async () => {
    const c = await login('2026-12-21');
    await addStudent(c, { name: 'Live', address: 'Banani', start_date: '2026-09-01' });
    const csv = `${HEADER}\nLive,,Male,Banani,2026-06,2026-09,3000,,`;
    const p = await c.json('POST', '/api/import/preview', { csv });
    expect(p.body.ok).toBe(false);
  });

  it('a running student: import the paid past, then Bring back from the current cycle', async () => {
    const c = await login('2026-12-21');
    // Taught since March 2025 on the 5th of each month; every month up to November paid.
    await c.json('POST', '/api/import/commit', { csv: `${HEADER}\nRafi,Class 7,Male,Mirpur,2025-03,2026-11,3000,,` });

    const old = await c.json('GET', '/api/students');
    const rafi = old.body.old.find((o: any) => o.name === 'Rafi');
    expect(rafi).toMatchObject({ ended_on: '2026-11-30', last_salary: 3000 });

    const back = await c.json('POST', `/api/students/${rafi.student_id}/readd`, { monthly_salary: 3000, start_date: '2026-12-05' });
    expect(back.status).toBe(201);

    // Running again in December with one unpaid cycle, no backfilled clutter, history on one student.
    const month = await c.json('GET', '/api/months/2026-12');
    expect(month.body.rows.find((r: any) => r.name === 'Rafi')).toMatchObject({ state: 'running' });
    const unpaid = await c.json('GET', '/api/unpaid');
    expect(unpaid.body.cycles.filter((x: any) => x.name === 'Rafi').map((x: any) => x.period_month)).toEqual(['2026-12']);
    const detail = await c.json('GET', `/api/students/${rafi.student_id}`);
    expect(detail.body.tuitions.map((t: any) => t.status)).toEqual(['active', 'ended']);
    const life = await c.json('GET', '/api/lifetime');
    expect(life.body.perStudent.find((p: any) => p.name === 'Rafi')?.total).toBe(21 * 3000);
  });

  it('remove imported data deletes only imported records', async () => {
    const c = await login('2026-12-21');
    await addStudent(c, { name: 'Keeper', start_date: '2026-12-01' });
    await c.json('POST', '/api/import/commit', { csv: `${HEADER}\nGone,,Female,,2023-01,2023-03,1000,,` });
    const s = await c.json('GET', '/api/settings');
    expect(s.body.imported).toMatchObject({ tuitions: 1, cycles: 3, payments: 3 });
    const del = await c.json('DELETE', '/api/import');
    expect(del.body).toMatchObject({ tuitions: 1, cycles: 3, payments: 3 });
    const names = (await env.DB.prepare('SELECT name FROM students').all<{ name: string }>()).results.map((r) => r.name);
    expect(names).toContain('Keeper');
    expect(names).not.toContain('Gone');
  });
});

describe('export', () => {
  it('exports every table except secrets and sessions', async () => {
    const c = await login('2026-12-21');
    await addStudent(c, { name: 'Exp', start_date: '2026-12-01' });
    const res = await c.req('GET', '/api/export');
    expect(res.headers.get('content-disposition')).toContain('attachment');
    const body = (await res.json()) as any;
    expect(body.students.length).toBeGreaterThan(0);
    expect(body.sessions).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('pbkdf2');
  });
});
