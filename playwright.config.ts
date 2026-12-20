/**
 * End-to-end tests (UI_PLAN §10) against the real app: the Hono Worker + a local D1 in workerd.
 *
 * Two servers, each with its own throwaway database (tests/e2e/prepare.mjs resets it first; your dev
 * data in .wrangler/state is never used):
 *  - DEV (5174): Vite dev server. The client test clock pins "today" to 2026-12-21, so dates are
 *    the same on every run, and ?e2e=1 skips animations so tests check results, not motion.
 *  - PREVIEW (4174): the production build (service worker, strict CSP) for the offline test.
 *
 * Projects run in order: setup (unlock once) → mobile (main flows + axe) → reduced-motion (the
 * money flows again with real, reduced timings) → auth (sign out everywhere, lockout: these end
 * sessions, so they go last). offline runs on its own server.
 */
import { defineConfig, devices } from '@playwright/test';

export const DEV = 'http://localhost:5174';
export const PREVIEW = 'http://localhost:4174';
export const AUTH_STATE = 'tests/e2e/.auth/owner.json';
const CI = !!process.env.CI;

const pixel = devices['Pixel 7'];
const iphoneSizedChromium = { ...devices['Pixel 7'], viewport: { width: 375, height: 812 }, deviceScaleFactor: 3 };

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1, // one shared database per server
  retries: CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  forbidOnly: CI,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'en-US', timezoneId: 'Asia/Dhaka' },
  webServer: [
    {
      command: 'node tests/e2e/prepare.mjs .wrangler/e2e-dev && npx vite --port 5174 --strictPort --bypass-lock',
      url: DEV,
      env: { TYT_STATE: '.wrangler/e2e-dev', WRANGLER_HIDE_BANNER: 'true' },
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: 'node tests/e2e/prepare.mjs .wrangler/e2e-preview && npx vite build && npx vite preview --port 4174 --strictPort --bypass-lock',
      url: PREVIEW,
      env: { TYT_STATE: '.wrangler/e2e-preview', WRANGLER_HIDE_BANNER: 'true' },
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/, use: { ...pixel, baseURL: DEV } },
    {
      name: 'mobile',
      testMatch: /(home|salary|students|import|a11y)\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...pixel, baseURL: DEV, storageState: AUTH_STATE },
    },
    {
      name: 'reduced-motion',
      testMatch: /(salary|students)\.spec\.ts/,
      dependencies: ['mobile'],
      use: { ...iphoneSizedChromium, baseURL: DEV, storageState: AUTH_STATE, contextOptions: { reducedMotion: 'reduce' } },
      metadata: { skipAnimations: false },
    },
    { name: 'offline', testMatch: /offline\.spec\.ts/, use: { ...pixel, baseURL: PREVIEW } },
    { name: 'auth', testMatch: /auth\.spec\.ts/, dependencies: ['reduced-motion'], use: { ...pixel, baseURL: DEV } },
  ],
});
