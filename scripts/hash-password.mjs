#!/usr/bin/env node
/**
 * Password tooling.
 *
 *   npm run hash-password            Prompts for a password (hidden) and prints its PBKDF2 hash, to
 *                                    paste into `npx wrangler secret put PASSWORD_HASH`.
 *   npm run hash-password -- --dev   Creates .dev.vars for local development with a random dev
 *                                    password (written as a comment in that gitignored file),
 *                                    a random SESSION_SECRET and ALLOW_TEST_CLOCK=1.
 *   npm run hash-password -- --secret  Prints a random SESSION_SECRET value.
 *   npm run set-secrets              Prompts for a password (hidden), then stores its hash as
 *                                    PASSWORD_HASH and a fresh random SESSION_SECRET in Cloudflare.
 *                                    Values go to `wrangler secret put` through stdin, so they never
 *                                    appear on screen, on a command line or in shell history.
 *
 * Same format the Worker verifies: pbkdf2$100000$<salt b64url>$<hash b64url>
 */
import { execSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const ITERATIONS = 100_000;
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
  return `pbkdf2$${ITERATIONS}$${b64url(salt)}$${b64url(hash)}`;
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(question)) rl.output.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function askNewPassword() {
  const pw = await askHidden('New password (at least 10 characters): ');
  if (pw.length < 10) {
    console.error('Too short.');
    process.exit(1);
  }
  const again = await askHidden('Again: ');
  if (pw !== again) {
    console.error('The two passwords differ.');
    process.exit(1);
  }
  return pw;
}

/**
 * Stores one Worker secret. The command string is fixed (only known names reach it); the value is
 * written to Wrangler's stdin, which `wrangler secret put` reads when stdin is not a terminal.
 */
function putSecret(name, value) {
  if (!/^[A-Z_]+$/.test(name)) throw new Error(`Bad secret name: ${name}`);
  console.log(`\nStoring ${name} in Cloudflare…`);
  try {
    execSync(`npx wrangler secret put ${name}`, {
      input: value,
      stdio: ['pipe', 'inherit', 'inherit'],
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    });
  } catch {
    console.error(`\nCould not store ${name}. Check \`npx wrangler whoami\`, then run this again.`);
    process.exit(1);
  }
}

const args = process.argv.slice(2);

if (args.includes('--upload')) {
  const pw = await askNewPassword();
  putSecret('PASSWORD_HASH', hashPassword(pw));
  putSecret('SESSION_SECRET', randomBytes(32).toString('hex'));
  console.log('\nDone. Secrets now stored for this Worker (names only):');
  execSync('npx wrangler secret list', { stdio: 'inherit', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
} else if (args.includes('--secret')) {
  console.log(randomBytes(32).toString('hex'));
} else if (args.includes('--dev')) {
  if (existsSync('.dev.vars') && !args.includes('--force')) {
    console.error('.dev.vars already exists. Re-run with --dev --force to replace it.');
    process.exit(1);
  }
  const devPassword = b64url(randomBytes(12));
  const content = [
    '# Local development only. This file is gitignored; never commit it.',
    `# Dev password (local only): ${devPassword}`,
    `PASSWORD_HASH=${hashPassword(devPassword)}`,
    `SESSION_SECRET=${randomBytes(32).toString('hex')}`,
    'ALLOW_TEST_CLOCK=1',
    '',
  ].join('\n');
  writeFileSync('.dev.vars', content, { mode: 0o600 });
  console.log('Wrote .dev.vars. The dev password is on its second line.');
} else {
  const pw = await askNewPassword();
  console.log('\nPASSWORD_HASH value (paste it when `npx wrangler secret put PASSWORD_HASH` asks):\n');
  console.log(hashPassword(pw));
}
