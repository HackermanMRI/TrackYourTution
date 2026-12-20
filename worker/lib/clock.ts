import type { Context } from 'hono';
import { isValidDate, todayDhaka } from '../../shared/dates';
import type { AppEnv } from '../env';

/**
 * "Today" is always the Asia/Dhaka date, computed on the server.
 * In local dev and tests only (ALLOW_TEST_CLOCK=1), the `x-test-today` header can override it.
 */
export function resolveToday(c: Context<AppEnv>): string {
  if (c.env.ALLOW_TEST_CLOCK === '1') {
    const override = c.req.header('x-test-today');
    if (override && isValidDate(override)) return override;
  }
  return todayDhaka();
}

/** ISO timestamp for created_at columns. */
export const nowIso = () => new Date().toISOString();
