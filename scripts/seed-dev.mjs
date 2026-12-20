#!/usr/bin/env node
/**
 * Seeds the LOCAL dev database with realistic sample data through the real API, so every screen
 * state can be seen: overdue months, a partial payment, students waiting for Continue/End (one on
 * their last day), a running cycle, paid students, an old student and one that gets auto-ended.
 *
 *   npm run dev            (in another terminal)
 *   npm run db:seed:local  [-- --url http://localhost:5173]
 *
 * Uses the dev-only test clock (x-test-today, honoured only when ALLOW_TEST_CLOCK=1 in .dev.vars)
 * to create history "in the past". Reads the dev password from .dev.vars; never prints it.
 * Refuses to run when students already exist. Never point it at a deployed site.
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const urlArg = args.indexOf('--url');
const BASE = (urlArg >= 0 ? args[urlArg + 1] : process.env.SEED_URL) ?? 'http://localhost:5173';
const host = new URL(BASE).hostname;
if (!['localhost', '127.0.0.1', '[::1]'].includes(host) && !host.endsWith('.localhost')) {
  console.error(`Refusing to seed ${BASE}: local development servers only.`);
  process.exit(1);
}

let password;
try {
  const line = readFileSync('.dev.vars', 'utf8').split(/\r?\n/).find((l) => l.startsWith('# Dev password (local only):'));
  password = line?.split(':').slice(1).join(':').trim();
} catch {
  /* handled below */
}
if (!password) {
  console.error('No dev password found. Run `npm run hash-password -- --dev` first.');
  process.exit(1);
}

// ── dates (Asia/Dhaka), same rules as shared/dates.ts ──
const todayDhaka = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const T = process.env.SEED_TODAY ?? todayDhaka();
const shift = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

let cookie = '';
async function call(method, path, body, today = T) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: new URL(BASE).origin,
      'x-test-today': today,
      ...(cookie ? { cookie } : {}),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function add(name, gender, cls, address, salary, start, clock = T) {
  const { student_id } = await call('POST', '/students', { name, gender, class_label: cls, address, monthly_salary: salary, start_date: start }, clock);
  const detail = await call('GET', `/students/${student_id}`, undefined, clock);
  return { student_id, tuition_id: detail.tuitions[0].id, cycles: detail.cycles }; // cycles newest first
}
const cyclesOf = async (student_id, clock = T) => (await call('GET', `/students/${student_id}`, undefined, clock)).cycles;
const pay = (cycleId, body = {}, clock = T) => call('POST', `/cycles/${cycleId}/payments`, body, clock);

async function main() {
  try {
    await call('POST', '/auth/login', { password });
  } catch (e) {
    console.error(`Login failed. Is \`npm run dev\` running at ${BASE}?\n${e.message}`);
    process.exit(1);
  }
  const dash = await call('GET', '/dashboard');
  if (dash.hasStudents) {
    console.error('Students already exist; not seeding. Delete .wrangler/state to start fresh.');
    process.exit(1);
  }
  console.log(`Seeding sample data as of ${T}…`);

  // Overdue for several months (backfilled from a past start, nothing paid)
  await add('Tanvir', 'male', 'Class 9', 'Mirpur 10', 3000, shift(T, -133));

  // Waiting for Continue/End: cycle ended a few days ago (added "back then" with the test clock)
  const rafi = await add('Rafi', 'male', 'Class 8', 'Dhanmondi', 3000, shift(T, -31), shift(T, -31));
  await pay(rafi.cycles[0].id, { paid_on: shift(T, -4) });
  await add('Mim', 'female', 'Class 7', 'Mohammadpur', 2500, shift(T, -33), shift(T, -33)); // last day to decide

  // Two months in: last month partly paid
  const nusrat = await add('Nusrat', 'female', 'Class 10', 'Uttara', 3500, shift(T, -50));
  await pay(nusrat.cycles[nusrat.cycles.length - 1].id, { amount: 2000, paid_on: shift(T, -8), note: 'rest next week' });

  // Just started
  await add('Arif', 'male', 'Class 6', 'Banani', 3000, shift(T, -20));

  // Paid students
  const paid = {};
  for (const [name, gender, cls, addr, salary] of [
    ['Sadia', 'female', 'Class 9', 'Gulshan', 3500],
    ['Imran', 'male', 'HSC', 'Bashundhara', 4000],
    ['Joya', 'female', 'Class 5', 'Lalmatia', 2500],
  ]) {
    const s = await add(name, gender, cls, addr, salary, shift(T, -45));
    await pay(s.cycles[s.cycles.length - 1].id, { paid_on: shift(T, -10) });
    paid[name] = s;
  }
  // An adjusted month (exams → half) on Sadia's current cycle
  const [sadiaNow] = await cyclesOf(paid.Sadia.student_id);
  if (sadiaNow && sadiaNow.paid === 0) await call('PATCH', `/cycles/${sadiaNow.id}`, { action: 'adjust', kind: 'half', reason: 'exams' });

  // An old student (ended after a completed cycle, months ago)
  const karim = await add('Karim', 'male', 'Class 8', 'Shyamoli', 2800, shift(T, -200), shift(T, -200));
  await pay(karim.cycles[0].id, { paid_on: shift(T, -172) }, shift(T, -168));
  await call('POST', `/tuitions/${karim.tuition_id}/end`, { mode: 'after_cycle' }, shift(T, -168));

  // Never decided on: gets auto-ended (with a "Bring back" toast) the next time the app opens
  await add('Lima', 'female', 'Class 4', 'Kalabagan', 2000, shift(T, -48), shift(T, -48));

  console.log('Done: 10 students (8 active, 1 old, 1 to be auto-ended). Open the app and unlock.');
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
