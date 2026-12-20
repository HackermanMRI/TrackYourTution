# Testing

Three layers, each run against real code: no mocked database and no mocked browser.

| Layer | Command | Runs | Count |
|---|---|---|---|
| Unit | `npm run test:unit` | Billing rules, Dhaka dates, motion tiers, dashboard diff (`shared/*.test.ts`, `src/**/*.test.ts`) | 50 |
| API | `npm run test:api` | Every route against a real local D1 inside workerd (`tests/api/`) | 75 |
| E2E | `npm run test:e2e` | The app in mobile Chromium against the real Worker and D1, with axe accessibility checks (`tests/e2e/`) | 43 |

`npm test` runs unit + API (about 6 seconds). E2E takes about 3 minutes.

## Unit tests

Pure functions from `shared/billing.ts` and `shared/dates.ts`, covering the edge cases in PROJECT_PLAN §8:
- billing days on the 29th–31st
- leap years
- D1 backfill
- statuses at every boundary of the grace window
- the 5-day decision window
- pro-rating
- undo-end eligibility (D3)

## API tests

`vitest.config.ts` runs `tests/api/*.test.ts` in the Workers pool (`@cloudflare/vitest-plugin`), applies `migrations/` to a fresh D1 for each file, and calls the Worker directly. `tests/api/helpers.ts` signs in with a test-only password and sets the `x-test-today` header, so every date is fixed.

Covered:
- **Auth:** sessions, lockout, the CSRF checks, and every route refusing requests without a session.
- **Billing:** the D1 backfill, Continue/End (D2), Undo end (D3), salary changes (D4), auto-end and its idempotence.
- **Payments:** partial payments, idempotent `client_key`, two taps at once recording one payment, batch payments (one student at a time), undo and Mark unpaid.
- **Import:** preview, commit, remove imported.

## E2E tests

`playwright.config.ts` starts two servers, each with its **own throwaway database**. `tests/e2e/prepare.mjs` deletes and re-migrates `.wrangler/e2e-dev` or `.wrangler/e2e-preview` first. Your dev data in `.wrangler/state` is never touched, and the servers can run while `npm run dev` is open.

| Server | Port | Used for |
|---|---|---|
| `vite` (dev) | 5174 | Everything except offline |
| `vite build` + `vite preview` | 4174 | Offline: the real service worker and production CSP |

Projects run in this order (one worker, because the tests share a database):

1. **setup:** unlocks through the real Login screen and saves the session (`tests/e2e/.auth/`, gitignored).
2. **mobile** (Pixel 7, animations skipped): Home, Salary, Students, Import, and the accessibility suite.
3. **reduced-motion** (375 × 812, `prefers-reduced-motion: reduce`, animations **on**): the Salary and Students flows again.
4. **offline** (preview server): offline banner and paused buttons; a cold start with no network shows the cached shell; `/api` is never in any cache.
5. **auth** (last, because it ends sessions and locks the IP): Sign out everywhere, and the wrong-password warnings, lockout and countdown.

What the flows cover (UI_PLAN §10):

| Area | Tests |
|---|---|
| Salary | Paid → toast → **Undo**; partial payment ("৳2,000 left"); Adjust → Half + Exams; Select 3 months → **Mark 3 paid** |
| Students | New with a past start (D1 backfill); Continue; End after the cycle, then undo from **Old**; End partway with a future date → **Undo end** in the row; End partway with "Already received"; Let go free (waived); Old student back; auto-ended → **Bring back** |
| Home | A payment today raises Income this month; an overdue row opens Salary → Unpaid |
| Import | A row that runs into the current month blocks Confirm; import → Lifetime shows it → Remove imported data |

### How the tests control time and motion

- **Today is 2026-12-21** in every test. The page gets `localStorage['tyt:test-today']`, which the dev build sends as `x-test-today`. The API helper sends the same header. The Worker honours it only when `ALLOW_TEST_CLOCK=1` (`.dev.vars`), so a production build ignores it.
- **Animations are skipped** (`localStorage['tyt:e2e']`, the same as `?e2e=1`), so tests check results, not motion timing. The reduced-motion project leaves them on.
- **Data is arranged through the API** (`tests/e2e/fixtures.ts → api`), then checked in the browser and again through the API. Each test uses unique student names, so tests never collide.
- Locators use roles and accessible names (`getByRole('button', { name: 'Mark Rafi’s November salary paid' })`), so a test fails if an accessible name breaks.

### Accessibility checks

`tests/e2e/a11y.spec.ts` runs axe (WCAG 2.0/2.1/2.2 A and AA) on Home, Salary, Unpaid, Students, Lifetime, Settings, Login and the open sheets and dialogs. It also checks things axe can't:
- dialogs are modal, named, and return focus to the button that opened them
- the odometer headings read as numbers ("Overdue students (3)"), not digit strips
- every tab works from the keyboard and marks the current page

The first runs found four label-in-name problems (WCAG 2.5.3), now fixed: the tab badges, the month chip, the overdue rows and the Continue button.

### Running E2E locally

```bash
npx playwright install chromium   # once
npm run test:e2e
npx playwright test tests/e2e/salary.spec.ts --project=mobile   # one file (setup runs first)
npx playwright show-trace test-results/<test>/trace.zip           # after a failure
```

E2E needs `.dev.vars` (`npm run hash-password -- --dev`). The fixtures read the dev password from it and never print it.

## CI

`.github/workflows/ci.yml` is written but not committed. It runs typecheck, lint, unit + API tests, the build and E2E on Node 22, with a throwaway `.dev.vars` made by `npm run hash-password -- --dev`. On failure it uploads the Playwright report.
