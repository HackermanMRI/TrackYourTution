import { exports } from 'cloudflare:workers';

/** Test-only password; its hash is in vitest.config.ts. Not a real credential. */
export const TEST_PASSWORD = 'correct horse battery staple';
export const ORIGIN = 'https://tyt.test';

let ipCounter = 0;

export interface Client {
  cookie: string;
  today: string;
  req(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Response>;
  json<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }>;
}

export function rawFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return exports.default.fetch(new Request(`${ORIGIN}${path}`, init));
}

/** A fresh client IP so lockout tests don't affect each other. */
export const freshIp = () => `10.0.0.${++ipCounter}`;

export async function login(today = '2026-12-21'): Promise<Client> {
  const res = await rawFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'cf-connecting-ip': freshIp() },
    body: JSON.stringify({ password: TEST_PASSWORD }),
  });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0]!;
  const client: Client = {
    cookie,
    today,
    req(method, path, body, headers = {}) {
      return rawFetch(path, {
        method,
        headers: {
          cookie: client.cookie,
          origin: ORIGIN,
          'content-type': 'application/json',
          'x-test-today': client.today,
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    },
    async json(method, path, body) {
      const res = await client.req(method, path, body);
      return { status: res.status, body: (await res.json()) as any };
    },
  };
  return client;
}

/** Adds a student and returns ids for their tuition and first cycle. */
export async function addStudent(
  c: Client,
  over: Partial<{ name: string; gender: 'male' | 'female'; start_date: string; monthly_salary: number; address: string }> = {},
) {
  const body = {
    name: 'Rafi',
    gender: 'male',
    class_label: 'Class 8',
    address: 'Mirpur',
    start_date: '2026-11-14',
    monthly_salary: 3000,
    ...over,
  };
  const res = await c.json('POST', '/api/students', body);
  if (res.status !== 201) throw new Error(`add failed ${res.status} ${JSON.stringify(res.body)}`);
  const month = await c.json('GET', `/api/months/${body.start_date.slice(0, 7)}`);
  const row = month.body.rows.find((r: any) => r.name === body.name) ?? month.body.cycles.find((x: any) => x.name === body.name);
  const cycle = row?.cycle ?? row;
  return { student_id: res.body.student_id as number, tuition_id: cycle.tuition_id as number, cycle_id: cycle.id as number };
}
