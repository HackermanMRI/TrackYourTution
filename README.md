# TrackYourTution

A private, single-user app for a home tutor to track tuition billing: who owes what for which month, what came in, and who's overdue. It's built for a phone first (an installable PWA) and runs free on Cloudflare Workers + D1.

- **Monthly cycles per student**, billed on the day they started (start 14 Jan → 14 Jan – 13 Feb, due 14 Feb).
- **Paid with one tap**, partial payments, Undo, Half/Custom adjustments (Absent · Exams · Other).
- **Continue or End** when a cycle completes, with a 5-day window before a student is auto-ended. End partway with an amount taken or free.
- **Overdue tracking** with a grace window (default 10 days), Income this month, Lifetime totals.
- **History import** from a CSV made with an offline entry page, a JSON backup, and a password lock with lockout.
- **Aurora Glass UI** with 16 signature animations, Reduce motion / Reduce transparency switches, and WCAG 2.2 AA checks.

All dates follow Asia/Dhaka. Money is whole taka (৳).

## Quick start (local)

Prerequisites: Node.js 22.12 or newer (tested on 24) and npm, on Windows, macOS or Linux.

```bash
npm install
npm run hash-password -- --dev   # creates .dev.vars: a random dev password, session secret, test clock
npm run db:migrate:local         # creates the local D1 database in .wrangler/state
npm run dev                      # app + API on http://localhost:5173
```

The dev password is on the second line of `.dev.vars` (gitignored; never commit it). To see every screen state filled in, seed sample students while `npm run dev` is running:

```bash
npm run db:seed:local
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server with the Worker and local D1 in the same process (port 5173) |
| `npm run build` | Type-checks, then builds the app and Worker into `dist/` |
| `npm run preview` | Builds, then serves the production build locally (service worker and CSP active) |
| `npm run typecheck` / `npm run lint` | TypeScript project build check / ESLint |
| `npm test` | Unit tests (`shared/`, `src/`) and API tests against a real local D1 |
| `npm run test:e2e` | Playwright mobile E2E + axe accessibility (see [docs/TESTING.md](docs/TESTING.md)) |
| `npm run db:migrate:local` / `db:migrate:remote` | Apply `migrations/` to the local / production database |
| `npm run db:seed:local` | Fill the local database with sample students (refuses non-localhost URLs) |
| `npm run set-secrets` | Ask for the production password, then store `PASSWORD_HASH` and a new `SESSION_SECRET` in Cloudflare (values piped, never shown) |
| `npm run hash-password` | Print a PBKDF2 hash for the production password (`-- --dev` for `.dev.vars`, `-- --secret` for a session secret) |
| `npm run deploy` | Build and `wrangler deploy` (the owner runs this; see [docs/DEPLOY.md](docs/DEPLOY.md)) |
| `npm run cf-typegen` | Regenerate Worker binding types |

## Project layout

```
shared/       Billing rules, Dhaka dates, zod schemas, API types, CSV parser (used by both sides)
worker/       Hono API: routes/, services/ (D1 queries), middleware (security, sessions, CSRF)
src/          React app: pages/, ui/components, ui/motion (animation system), lib/ (router, cache, API)
src/styles/   Tailwind v4 tokens and the glass / frost / aurora layers
migrations/   D1 schema (0001_init.sql)
public/       Manifest, icons, ৳ font subset, _headers (CSP and security headers)
pwa/sw.js     Service worker template (the build fills in the precache list and version)
tools/        history-entry.html: offline form that produces the import CSV
scripts/      Password hashing, dev seeding, icon and font builders
tests/api/    API tests (Vitest + Workers pool + local D1)
tests/e2e/    Playwright specs, fixtures and the throwaway-database script
docs/         Plans, decisions, architecture, API, database, testing and deploy guides
```

## Documentation

| Doc | For |
|---|---|
| [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) | Requirements and billing rules (approved plan) |
| [docs/UI_PLAN.md](docs/UI_PLAN.md) | Screens, design system and animations |
| [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) | Build order and the owner's decisions D1–D4 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pieces fit: request flow, security layers, client data flow, PWA |
| [docs/API.md](docs/API.md) | Every endpoint, request body and error |
| [docs/DATABASE.md](docs/DATABASE.md) | Schema, ERD, indexes and backups |
| [docs/TESTING.md](docs/TESTING.md) | Unit, API and E2E tests, the test clock, accessibility checks |
| [docs/DEPLOY.md](docs/DEPLOY.md) | First deploy to Cloudflare, updates, backups |
| [docs/PROGRESS.md](docs/PROGRESS.md) | What's done and the decisions log |

## Entering past records

Open `tools/history-entry.html` straight from disk in any browser (it makes no network requests). Add one entry per tutoring period, press **Done**, copy the CSV, then paste it into **Settings → Import history** in the app. Preview shows totals and row errors before anything is saved; **Remove imported data** undoes an import without touching live records.

## License

Private project. All rights reserved.
