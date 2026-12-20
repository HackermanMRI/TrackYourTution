import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

// PBKDF2 hash of the test-only password in tests/api/helpers.ts (TEST_PASSWORD). Not a real credential.
const TEST_PASSWORD_HASH =
  'pbkdf2$100000$dHl0LXRlc3Qtc2FsdC0wMQ$AxBDF8nyxLtqPr77yAxJ1q_JngIj9JwqLsBNnmVkF2M';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    test: {
      projects: [
        {
          test: {
            name: 'unit',
            include: ['shared/**/*.test.ts', 'src/**/*.test.ts'],
            environment: 'node',
          },
        },
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: './wrangler.jsonc' },
              miniflare: {
                bindings: {
                  TEST_MIGRATIONS: migrations,
                  PASSWORD_HASH: TEST_PASSWORD_HASH,
                  SESSION_SECRET: 'test-session-secret-0123456789abcdef',
                  ALLOW_TEST_CLOCK: '1',
                },
              },
            }),
          ],
          test: {
            name: 'api',
            include: ['tests/api/**/*.test.ts'],
            setupFiles: ['./tests/api/setup.ts'],
          },
        },
      ],
    },
  };
});
