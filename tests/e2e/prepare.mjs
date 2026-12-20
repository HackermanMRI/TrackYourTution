#!/usr/bin/env node
/**
 * Gives an E2E server a fresh, empty local database before it starts:
 *   node tests/e2e/prepare.mjs .wrangler/e2e-dev
 * Deletes that folder (only ever a .wrangler/e2e-* folder) and applies the migrations into it.
 * Your normal dev data in .wrangler/state is never touched.
 */
import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const dir = process.argv[2];
if (!dir || !/^\.wrangler[\\/]e2e-[a-z]+$/.test(dir)) {
  console.error('Usage: node tests/e2e/prepare.mjs .wrangler/e2e-<name>');
  process.exit(1);
}
const abs = resolve(dir);
if (!abs.includes(`${sep}.wrangler${sep}e2e-`)) process.exit(1);
if (existsSync(abs)) rmSync(abs, { recursive: true, force: true });
if (!existsSync('.dev.vars')) {
  console.error('.dev.vars is missing. Run `npm run hash-password -- --dev` first.');
  process.exit(1);
}
// `dir` matched the strict pattern above, so it is safe inside the command line
execSync(`npx wrangler d1 migrations apply tracktuition --local --persist-to ${dir}`, {
  stdio: 'inherit',
  env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true' },
});
