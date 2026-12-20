import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { ZodType } from 'zod';
import { idParam } from '../shared/schemas';
import type { AppEnv } from './env';
import { resolveToday } from './lib/clock';
import { sha256Hex } from './lib/crypto';
import { ApiError } from './lib/errors';

export const SESSION_COOKIE = '__Host-tyt_session';

/** Headers on every API response: never cached, never framed, never sniffed. */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set('Cache-Control', 'no-store');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Frame-Options', 'DENY');
  h.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
};

/**
 * CSRF: the session cookie is SameSite=Strict, and on top of that every state-changing request
 * must be JSON (a plain HTML form can't send that) and come from this exact origin.
 */
export const csrfGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const type = c.req.header('content-type') ?? '';
    if (!type.toLowerCase().startsWith('application/json')) {
      throw new ApiError(415, 'unsupported_media_type', 'Requests must be JSON');
    }
    const origin = c.req.header('origin');
    if (!origin || origin !== new URL(c.req.url).origin) {
      console.warn(JSON.stringify({ event: 'csrf_blocked', method, path: c.req.path, origin }));
      throw new ApiError(403, 'bad_origin', 'Request blocked');
    }
  }
  await next();
};

export const withToday: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('today', resolveToday(c));
  await next();
};

/** Every route except login requires a live session. Only the token's SHA-256 is looked up. */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token || token.length > 100) throw new ApiError(401, 'unauthenticated', 'Please unlock again');
  const idHash = await sha256Hex(token);
  const row = await c.env.DB.prepare('SELECT expires_at FROM sessions WHERE id_hash = ?')
    .bind(idHash)
    .first<{ expires_at: string }>();
  if (!row || row.expires_at <= new Date().toISOString()) {
    if (row) await c.env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(idHash).run();
    throw new ApiError(401, 'unauthenticated', 'Signed out, please unlock again');
  }
  c.set('sessionHash', idHash);
  await next();
};

/** Parses a JSON body with a shared zod schema; bad input becomes a 400 with field messages. */
export async function readBody<T>(c: Context<AppEnv>, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiError(400, 'bad_json', 'Body must be valid JSON');
  }
  return parseOr400(schema, raw);
}

export function parseOr400<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] ??= issue.message;
    }
    throw new ApiError(400, 'invalid_input', 'Please check the highlighted fields', { fields });
  }
  return result.data;
}

export const paramId = (c: Context<AppEnv>, name = 'id') => parseOr400(idParam, c.req.param(name));

/** Maps errors to safe JSON. Internal details are logged, never returned. */
export function handleError(err: Error, c: Context<AppEnv>) {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message, ...err.details } }, err.status);
  }
  const msg = String(err?.message ?? '');
  if (/D1_ERROR|SQLITE/i.test(msg) && /limit|exceeded|quota/i.test(msg)) {
    return c.json(
      {
        error: {
          code: 'db_limit',
          message: 'The free database limit for today was reached. It resets at 6 AM Dhaka time.',
        },
      },
      503,
    );
  }
  console.error(JSON.stringify({ event: 'unhandled_error', path: c.req.path, message: msg }));
  return c.json({ error: { code: 'server_error', message: 'Something went wrong. Please try again.' } }, 500);
}
