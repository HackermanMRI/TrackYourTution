/** Authenticated API routes (PROJECT_PLAN §6). Every body and param is parsed with a shared zod schema. */
import { Hono } from 'hono';
import { isValidMonth } from '../../shared/dates';
import {
  cyclePatchBody,
  editStudentBody,
  endBody,
  importBody,
  newStudentBody,
  paymentBatchBody,
  paymentBody,
  readdBody,
  salaryBody,
  settingsBody,
} from '../../shared/schemas';
import type { SettingsView } from '../../shared/api-types';
import type { AppEnv } from '../env';
import { badRequest, notFound } from '../lib/errors';
import { paramId, readBody } from '../middleware';
import { getSettings, loadCycle } from '../services/data';
import {
  clearPayments,
  deletePayment,
  patchCycle,
  recordPayment,
  recordPaymentBatch,
} from '../services/cycles';
import { commitImport, importedCounts, previewImport, removeImported } from '../services/importer';
import {
  changeSalary,
  continueTuition,
  createStudent,
  endTuition,
  readdStudent,
  undoEnd,
} from '../services/tuitions';
import {
  buildDashboard,
  buildLifetime,
  buildMonth,
  buildStudentDetail,
  buildStudents,
  buildUnpaid,
} from '../services/views';

export const APP_VERSION = '1.0.0';

export const api = new Hono<AppEnv>();

const cycleResponse = async (c: { env: AppEnv['Bindings']; get: (k: 'today') => string }, id: number) => {
  const { graceDays } = await getSettings(c.env.DB);
  return loadCycle(c.env.DB, id, c.get('today'), graceDays);
};

// ── Reads ──
api.get('/dashboard', async (c) => c.json(await buildDashboard(c.env.DB, c.get('today'))));
api.get('/students', async (c) => c.json(await buildStudents(c.env.DB, c.get('today'))));
api.get('/students/:id', async (c) => c.json(await buildStudentDetail(c.env.DB, paramId(c), c.get('today'))));
api.get('/unpaid', async (c) => c.json(await buildUnpaid(c.env.DB, c.get('today'))));
api.get('/lifetime', async (c) => c.json(await buildLifetime(c.env.DB, c.get('today'))));
api.get('/months/:month', async (c) => {
  const month = c.req.param('month');
  if (!isValidMonth(month)) throw badRequest('Month must be YYYY-MM');
  return c.json(await buildMonth(c.env.DB, month, c.get('today')));
});

// ── Students and tuitions ──
api.post('/students', async (c) => {
  const body = await readBody(c, newStudentBody);
  return c.json(await createStudent(c.env.DB, body, c.get('today')), 201);
});

api.patch('/students/:id', async (c) => {
  const id = paramId(c);
  const body = await readBody(c, editStudentBody);
  const fields = Object.entries(body).filter(([, v]) => v !== undefined) as [string, unknown][];
  if (fields.length === 0) throw badRequest('Nothing to change');
  const allowed = new Set(['name', 'gender', 'class_label', 'address']);
  const sets = fields.filter(([k]) => allowed.has(k));
  const res = await c.env.DB
    .prepare(`UPDATE students SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .bind(...sets.map(([, v]) => v), id)
    .run();
  if ((res.meta.changes ?? 0) === 0) throw notFound('Student');
  return c.json({ ok: true });
});

api.post('/students/:id/readd', async (c) => {
  const id = paramId(c);
  const body = await readBody(c, readdBody);
  return c.json(await readdStudent(c.env.DB, id, body, c.get('today')), 201);
});

api.post('/tuitions/:id/continue', async (c) => c.json(await continueTuition(c.env.DB, paramId(c), c.get('today'))));
api.post('/tuitions/:id/end', async (c) => {
  const id = paramId(c);
  return c.json(await endTuition(c.env.DB, id, await readBody(c, endBody), c.get('today')));
});
api.post('/tuitions/:id/end/undo', async (c) => c.json(await undoEnd(c.env.DB, paramId(c), c.get('today'))));
api.post('/tuitions/:id/salary', async (c) => {
  const id = paramId(c);
  return c.json(await changeSalary(c.env.DB, id, await readBody(c, salaryBody)));
});

// ── Cycles and payments ──
api.patch('/cycles/:id', async (c) => {
  const id = paramId(c);
  await patchCycle(c.env.DB, id, await readBody(c, cyclePatchBody));
  return c.json({ cycle: await cycleResponse(c, id) });
});

api.post('/cycles/:id/payments', async (c) => {
  const id = paramId(c);
  const result = await recordPayment(c.env.DB, id, await readBody(c, paymentBody), c.get('today'));
  return c.json({ ...result, cycle: await cycleResponse(c, id) }, result.noop ? 200 : 201);
});

api.delete('/cycles/:id/payments', async (c) => {
  const id = paramId(c);
  const result = await clearPayments(c.env.DB, id);
  return c.json({ ...result, cycle: await cycleResponse(c, id) });
});

api.post('/payments/batch', async (c) => {
  const body = await readBody(c, paymentBatchBody);
  return c.json(await recordPaymentBatch(c.env.DB, body.cycle_ids, body.paid_on, body.client_key, c.get('today')));
});

api.delete('/payments/:id', async (c) => {
  const { cycle_id } = await deletePayment(c.env.DB, paramId(c));
  return c.json({ cycle: await cycleResponse(c, cycle_id) });
});

// ── Settings, export, import ──
api.get('/settings', async (c) => {
  const s = await getSettings(c.env.DB);
  const view: SettingsView = {
    grace_days: s.graceDays,
    currency: s.currency,
    imported: await importedCounts(c.env.DB),
    version: APP_VERSION,
  };
  return c.json(view);
});

api.patch('/settings', async (c) => {
  const body = await readBody(c, settingsBody);
  const stmts = [];
  const upsert = "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value";
  if (body.grace_days !== undefined) stmts.push(c.env.DB.prepare(upsert).bind('grace_days', String(body.grace_days)));
  if (body.currency !== undefined) stmts.push(c.env.DB.prepare(upsert).bind('currency', body.currency));
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

/** Full JSON backup. Sessions, login attempts and the password hash are never exported. */
api.get('/export', async (c) => {
  const db = c.env.DB;
  const all = async (sql: string) => (await db.prepare(sql).all()).results;
  const data = {
    app: 'TrackYourTution',
    version: APP_VERSION,
    exported_at: new Date().toISOString(),
    today: c.get('today'),
    students: await all('SELECT * FROM students ORDER BY id'),
    tuitions: await all('SELECT * FROM tuitions ORDER BY id'),
    tuition_events: await all('SELECT * FROM tuition_events ORDER BY id'),
    cycles: await all('SELECT * FROM cycles ORDER BY id'),
    payments: await all('SELECT id, cycle_id, amount, paid_on, note, created_at FROM payments ORDER BY id'),
    settings: await all("SELECT key, value FROM settings WHERE key != 'password_hash' ORDER BY key"),
  };
  c.header('Content-Disposition', `attachment; filename="tracktuition-backup-${c.get('today')}.json"`);
  return c.json(data);
});

api.post('/import/preview', async (c) => {
  const { csv } = await readBody(c, importBody);
  return c.json(await previewImport(c.env.DB, csv, c.get('today')));
});

api.post('/import/commit', async (c) => {
  const { csv } = await readBody(c, importBody);
  return c.json(await commitImport(c.env.DB, csv, c.get('today')), 201);
});

api.delete('/import', async (c) => c.json(await removeImported(c.env.DB)));
