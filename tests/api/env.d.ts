// Types for the Workers test environment (`env` and `exports` from "cloudflare:workers").
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    PASSWORD_HASH: string;
    SESSION_SECRET: string;
    ALLOW_TEST_CLOCK?: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
  interface GlobalProps {
    mainModule: typeof import('../../worker/index');
  }
}
