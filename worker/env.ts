/** Bindings available to the Worker. Secrets are set with `wrangler secret put` (never in git). */
export interface Env {
  DB: D1Database;
  /** PBKDF2 hash of the app password (initial value; a password change moves it into `settings`). */
  PASSWORD_HASH: string;
  /** Random secret used to HMAC client IPs for the login lockout. */
  SESSION_SECRET: string;
  /** '1' only in local dev/tests: lets the `x-test-today` header set "today". */
  ALLOW_TEST_CLOCK?: string;
}

export interface Vars {
  today: string;
  sessionHash: string;
}

export type AppEnv = { Bindings: Env; Variables: Vars };
