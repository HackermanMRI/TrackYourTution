import { describe, expect, it } from 'vitest';
import { freshIp, login, ORIGIN, rawFetch, TEST_PASSWORD } from './helpers';

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  rawFetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

describe('every route except login requires a session', () => {
  const routes: [string, string][] = [
    ['GET', '/api/dashboard'],
    ['GET', '/api/students'],
    ['GET', '/api/unpaid'],
    ['GET', '/api/lifetime'],
    ['GET', '/api/months/2026-12'],
    ['GET', '/api/settings'],
    ['GET', '/api/export'],
    ['GET', '/api/auth/session'],
    ['POST', '/api/students'],
    ['PATCH', '/api/students/1'],
    ['POST', '/api/students/1/readd'],
    ['POST', '/api/tuitions/1/continue'],
    ['POST', '/api/tuitions/1/end'],
    ['POST', '/api/tuitions/1/end/undo'],
    ['POST', '/api/tuitions/1/salary'],
    ['PATCH', '/api/cycles/1'],
    ['POST', '/api/cycles/1/payments'],
    ['DELETE', '/api/cycles/1/payments'],
    ['POST', '/api/payments/batch'],
    ['DELETE', '/api/payments/1'],
    ['PATCH', '/api/settings'],
    ['POST', '/api/import/preview'],
    ['POST', '/api/import/commit'],
    ['DELETE', '/api/import'],
    ['POST', '/api/auth/logout'],
    ['POST', '/api/auth/logout-all'],
    ['POST', '/api/auth/password'],
  ];
  for (const [method, path] of routes) {
    it(`${method} ${path} → 401`, async () => {
      const res = await rawFetch(path, {
        method,
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: method === 'GET' ? undefined : '{}',
      });
      expect(res.status).toBe(401);
    });
  }
  it('a forged cookie is rejected', async () => {
    const res = await rawFetch('/api/dashboard', { headers: { cookie: '__Host-tyt_session=forged' } });
    expect(res.status).toBe(401);
  });
});

describe('login', () => {
  it('sets an HttpOnly, Secure, SameSite=Strict session cookie', async () => {
    const res = await post('/api/auth/login', { password: TEST_PASSWORD }, { 'cf-connecting-ip': freshIp() });
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^__Host-tyt_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\//);
  });

  it('stores only a hash of the session token', async () => {
    const { env } = await import('cloudflare:workers');
    const c = await login();
    const token = c.cookie.split('=')[1]!;
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id_hash = ?').bind(token).first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it('wrong password → 401 with attempts left, then lockout after 5 tries', async () => {
    const ip = freshIp();
    for (let i = 1; i <= 4; i++) {
      const res = await post('/api/auth/login', { password: 'nope' }, { 'cf-connecting-ip': ip });
      expect(res.status).toBe(401);
      expect(((await res.json()) as any).error.attemptsLeft).toBe(5 - i);
    }
    const fifth = await post('/api/auth/login', { password: 'nope' }, { 'cf-connecting-ip': ip });
    expect(fifth.status).toBe(429);
    // even the right password is refused while locked
    const locked = await post('/api/auth/login', { password: TEST_PASSWORD }, { 'cf-connecting-ip': ip });
    expect(locked.status).toBe(429);
    const body = (await locked.json()) as any;
    expect(body.error.retryAfter).toBeGreaterThan(0);
    expect(body.error.retryAfter).toBeLessThanOrEqual(15 * 60);
    // another IP is unaffected
    const other = await post('/api/auth/login', { password: TEST_PASSWORD }, { 'cf-connecting-ip': freshIp() });
    expect(other.status).toBe(200);
  });

  it('logout ends the session; logout-all ends every session', async () => {
    const a = await login();
    const b = await login();
    expect((await a.req('POST', '/api/auth/logout', {})).status).toBe(200);
    expect((await a.req('GET', '/api/dashboard')).status).toBe(401);
    expect((await b.req('GET', '/api/dashboard')).status).toBe(200);
    const c = await login();
    expect((await c.req('POST', '/api/auth/logout-all', {})).status).toBe(200);
    expect((await b.req('GET', '/api/dashboard')).status).toBe(401);
  });

  it('change password: needs the current one, then only the new one works', async () => {
    const a = await login();
    const other = await login();
    const bad = await a.json('POST', '/api/auth/password', { current: 'wrong', next: 'a brand new passphrase' });
    expect(bad.status).toBe(400);
    const ok = await a.json('POST', '/api/auth/password', { current: TEST_PASSWORD, next: 'a brand new passphrase' });
    expect(ok.status).toBe(200);
    expect((await other.req('GET', '/api/dashboard')).status).toBe(401); // other devices signed out
    expect((await a.req('GET', '/api/dashboard')).status).toBe(200); // this one stays
    const oldPw = await post('/api/auth/login', { password: TEST_PASSWORD }, { 'cf-connecting-ip': freshIp() });
    expect(oldPw.status).toBe(401);
    const newPw = await post('/api/auth/login', { password: 'a brand new passphrase' }, { 'cf-connecting-ip': freshIp() });
    expect(newPw.status).toBe(200);
  });
});

describe('CSRF and headers', () => {
  it('rejects a mutating request from another origin', async () => {
    const c = await login();
    const res = await c.req('POST', '/api/students', { name: 'X' }, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });
  it('rejects a mutating request without an Origin header', async () => {
    const c = await login();
    const res = await rawFetch('/api/settings', {
      method: 'PATCH',
      headers: { cookie: c.cookie, 'content-type': 'application/json' },
      body: '{"grace_days":5}',
    });
    expect(res.status).toBe(403);
  });
  it('rejects non-JSON bodies (form posts)', async () => {
    const c = await login();
    const res = await c.req('PATCH', '/api/settings', undefined, { 'content-type': 'application/x-www-form-urlencoded' });
    expect(res.status).toBe(415);
  });
  it('API responses are never cached or framed', async () => {
    const c = await login();
    const res = await c.req('GET', '/api/dashboard');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });
  it('the x-test-today header sets today when ALLOW_TEST_CLOCK=1 (tests/dev only)', async () => {
    const c = await login('2027-03-05');
    const d = await c.json('GET', '/api/dashboard');
    expect(d.body.today).toBe('2027-03-05');
  });
});
