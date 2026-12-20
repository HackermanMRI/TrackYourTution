import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';

// Each test file starts from a migrated database...
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

// ...and every test starts with no tuition data (sessions and settings are kept).
beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM payments'),
    env.DB.prepare('DELETE FROM cycles'),
    env.DB.prepare('DELETE FROM tuition_events'),
    env.DB.prepare('DELETE FROM tuitions'),
    env.DB.prepare('DELETE FROM students'),
    env.DB.prepare("DELETE FROM settings WHERE key = 'password_hash'"),
  ]);
});
