/**
 * Shared E2E fixtures.
 *  - `api`: an API client signed in on its own, with the test clock header, for arranging data
 *    quickly (the UI under test is then checked in the browser).
 *  - `unique(base)`: a name no other test uses, so tests sharing one database never collide.
 *  - `open(path)`: goes to a page with "today" pinned and (except in the reduced-motion project)
 *    animations skipped.
 * The dev password is read from .dev.vars (generated, local only) and never printed.
 */
import { readFileSync } from 'node:fs';
import { request, test as base, expect, type APIRequestContext, type Page } from '@playwright/test';

export const TODAY = '2026-12-21';
export { expect };

export function devPassword(): string {
  const line = readFileSync('.dev.vars', 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith('# Dev password (local only):'));
  const pw = line?.split(':').slice(1).join(':').trim();
  if (!pw) throw new Error('No dev password in .dev.vars (run `npm run hash-password -- --dev`)');
  return pw;
}

export const shift = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export interface CycleJson {
  id: number;
  period_month: string;
  status: string;
  amount_due: number;
  paid: number;
  remaining: number;
}
export interface Created {
  student_id: number;
  tuition_id: number;
  /** newest first */
  cycles: CycleJson[];
}

export class Api {
  constructor(private ctx: APIRequestContext) {}

  async call<T = unknown>(method: string, path: string, body?: unknown, today = TODAY): Promise<T> {
    const res = await this.ctx.fetch(`/api${path}`, {
      method,
      data: body === undefined ? (method === 'GET' ? undefined : {}) : body,
      headers: { 'x-test-today': today },
    });
    const text = await res.text();
    if (!res.ok()) throw new Error(`${method} ${path} → ${res.status()} ${text}`);
    return (text ? JSON.parse(text) : null) as T;
  }

  /**
   * Adds a student "as of" `clock`. Default: today, so a past start is backfilled up to the running
   * cycle (D1). Pass an older clock only to create a cycle that is waiting for Continue/End; one left
   * undecided for 5+ days is auto-ended by the next list read.
   */
  async addStudent(o: { name: string; gender?: 'male' | 'female'; salary?: number; start: string; clock?: string }): Promise<Created> {
    const clock = o.clock ?? TODAY;
    const { student_id } = await this.call<{ student_id: number }>(
      'POST',
      '/students',
      { name: o.name, gender: o.gender ?? 'male', class_label: 'Class 8', address: 'Test Road', monthly_salary: o.salary ?? 3000, start_date: o.start },
      clock,
    );
    return this.student(student_id, clock);
  }

  async student(id: number, today = TODAY): Promise<Created> {
    const d = await this.call<{ tuitions: { id: number }[]; cycles: CycleJson[] }>('GET', `/students/${id}`, undefined, today);
    return { student_id: id, tuition_id: d.tuitions[0]!.id, cycles: d.cycles };
  }

  /** Adds the student only if this month's list doesn't have them yet (for beforeAll, which re-runs after a failure). */
  async ensureStudent(o: Parameters<Api['addStudent']>[0]) {
    const m = await this.call<{ rows: { name: string }[] }>('GET', `/months/${TODAY.slice(0, 7)}`);
    if (!m.rows.some((r) => r.name === o.name)) await this.addStudent(o);
  }

  pay(cycleId: number, body: { amount?: number; paid_on?: string } = {}, today = TODAY) {
    return this.call('POST', `/cycles/${cycleId}/payments`, body, today);
  }
}

type Fixtures = { api: Api; unique: (base: string) => string; open: (path: string) => Promise<void> };
type WorkerFixtures = { apiCtx: APIRequestContext };

export const test = base.extend<Fixtures, WorkerFixtures>({
  apiCtx: [
    async ({}, use, workerInfo) => {
      const baseURL = workerInfo.project.use.baseURL!;
      const ctx = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
      const res = await ctx.post('/api/auth/login', { data: { password: devPassword() } });
      if (!res.ok()) throw new Error(`API sign-in failed: ${res.status()}`);
      // the session cookie is __Host- (Secure); send it explicitly over http://localhost
      const cookie = res.headers()['set-cookie']?.split(';')[0];
      const authed = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, cookie: cookie ?? '' } });
      await ctx.dispose();
      await use(authed);
      await authed.dispose();
    },
    { scope: 'worker' },
  ],
  api: async ({ apiCtx }, use) => use(new Api(apiCtx)),
  unique: async ({}, use, testInfo) => {
    const tag = (testInfo.project.name === 'reduced-motion' ? 'R' : 'M') + (testInfo.repeatEachIndex || '') + String(testInfo.retry || '');
    let n = 0;
    await use((b) => `${b} ${tag}${testInfo.title.replace(/[^a-z]/gi, '').slice(0, 3)}${n++ || ''}`.trim());
  },
  page: async ({ page }, use, testInfo) => {
    const skip = testInfo.project.metadata?.skipAnimations !== false;
    await page.addInitScript(
      ([today, skipAnimations]) => {
        localStorage.setItem('tyt:test-today', today as string);
        if (skipAnimations) localStorage.setItem('tyt:e2e', '1');
        else localStorage.removeItem('tyt:e2e');
      },
      [TODAY, skip],
    );
    await use(page);
  },
  open: async ({ page }, use) => {
    await use(async (path) => {
      await page.goto(path);
      await expect(page.getByRole('navigation', { name: 'Main' }).or(page.getByRole('heading', { name: 'Settings' })).first()).toBeVisible();
    });
  },
});

/** The visible toast (not the screen-reader copy, nor a previous toast still animating out, which is inert). */
export const toastIn = (page: Page) => page.locator('[data-toast]:not([inert])');
