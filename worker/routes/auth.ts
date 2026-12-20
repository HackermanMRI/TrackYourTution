/**
 * Auth: one password → a session cookie.
 * - PBKDF2-SHA256 hash (secret, or `settings.password_hash` after a change), constant-time compare.
 * - 5 failed attempts per 15 minutes per IP (IPs stored only as HMACs) → locked out.
 * - Session: 32 random bytes in an HttpOnly; Secure; SameSite=Strict cookie, only its SHA-256 stored.
 */
import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { changePasswordBody, loginBody } from '../../shared/schemas';
import type { AppEnv } from '../env';
import { hashPassword, hmacHex, newSessionToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import { readBody, requireSession, SESSION_COOKIE } from '../middleware';

export const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const SESSION_DAYS = 30;

async function storedHash(env: AppEnv['Bindings']): Promise<string> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'password_hash'").first<{ value: string }>();
  return row?.value ?? env.PASSWORD_HASH ?? '';
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/login', async (c) => {
  const { password } = await readBody(c, loginBody);
  const db = c.env.DB;
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const ipHash = await hmacHex(c.env.SESSION_SECRET, ip);
  const since = new Date(Date.now() - WINDOW_MS).toISOString();

  const recent = await db
    .prepare('SELECT COUNT(*) AS n, MIN(attempted_at) AS first FROM login_attempts WHERE ip_hash = ? AND attempted_at > ?')
    .bind(ipHash, since)
    .first<{ n: number; first: string | null }>();
  const lockedFor = (first: string | null) =>
    Math.max(1, Math.ceil(((first ? Date.parse(first) : Date.now()) + WINDOW_MS - Date.now()) / 1000));
  if ((recent?.n ?? 0) >= MAX_ATTEMPTS) {
    throw new ApiError(429, 'locked', 'Too many tries', { retryAfter: lockedFor(recent!.first) });
  }

  const ok = await verifyPassword(password, await storedHash(c.env));
  if (!ok) {
    const now = new Date().toISOString();
    await db.prepare('INSERT INTO login_attempts (ip_hash, attempted_at) VALUES (?, ?)').bind(ipHash, now).run();
    const count = (recent?.n ?? 0) + 1;
    console.warn(JSON.stringify({ event: 'login_failed', attempts: count }));
    if (count >= MAX_ATTEMPTS) {
      throw new ApiError(429, 'locked', 'Too many tries', { retryAfter: lockedFor(recent?.first ?? now) });
    }
    throw new ApiError(401, 'wrong_password', 'Wrong password', { attemptsLeft: MAX_ATTEMPTS - count });
  }

  const token = newSessionToken();
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 86_400_000);
  await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE ip_hash = ? OR attempted_at < ?').bind(ipHash, since),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(created.toISOString()),
    db
      .prepare('INSERT INTO sessions (id_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)')
      .bind(await sha256Hex(token), created.toISOString(), expires.toISOString(), (c.req.header('user-agent') ?? '').slice(0, 200)),
  ]);
  console.log(JSON.stringify({ event: 'login_ok' }));
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    expires,
  });
  return c.json({ ok: true });
});

authRoutes.get('/session', requireSession, (c) => c.json({ ok: true }));

authRoutes.post('/logout', requireSession, async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(c.get('sessionHash')).run();
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});

/** Sign out everywhere: deletes every session, including this one. */
authRoutes.post('/logout-all', requireSession, async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions').run();
  console.log(JSON.stringify({ event: 'logout_all' }));
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});

/** Change password: checks the current one, stores the new hash, signs out every other device. */
authRoutes.post('/password', requireSession, async (c) => {
  const body = await readBody(c, changePasswordBody);
  if (!(await verifyPassword(body.current, await storedHash(c.env)))) {
    throw new ApiError(400, 'wrong_password', 'Current password is wrong', { fields: { current: 'Wrong password' } });
  }
  const hash = await hashPassword(body.next);
  await c.env.DB.batch([
    c.env.DB
      .prepare("INSERT INTO settings (key, value) VALUES ('password_hash', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .bind(hash),
    c.env.DB.prepare('DELETE FROM sessions WHERE id_hash != ?').bind(c.get('sessionHash')),
  ]);
  console.log(JSON.stringify({ event: 'password_changed' }));
  return c.json({ ok: true });
});
