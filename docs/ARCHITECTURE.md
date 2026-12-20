# Architecture

TrackYourTution is one npm package that builds two things: a React single-page app and a Cloudflare Worker. In production, Workers static assets serve the app, `/api/*` always reaches the Worker, and the Worker stores everything in one D1 (SQLite) database. There's one user (the tutor), no third-party services, and no costs on the free tier.

```mermaid
graph TD
  subgraph Phone["Phone (installed PWA)"]
    UI[React app<br/>src/]
    SW[Service worker<br/>app shell only]
  end
  subgraph CF["Cloudflare"]
    Assets[Static assets<br/>dist/client + _headers]
    W[Hono Worker<br/>worker/]
    DB[(D1<br/>tracktuition)]
  end
  UI -- "GET /, /assets/*" --> SW
  SW -- "network first / cache first" --> Assets
  UI -- "/api/* JSON (never cached)" --> W
  W -- "bound SQL, batches" --> DB
  Shared[shared/<br/>billing rules, dates, zod schemas, API types] -.-> UI
  Shared -.-> W
```

## Code that both sides share: `shared/`

| File | What it holds |
|---|---|
| `billing.ts` | The billing rules as pure functions: cycle planning on the billing day (29th–31st fall back to the month's last day), D1 backfill, cycle status with the grace window, the Continue/End decision window, the pro-rated figure, undo-end eligibility (D3) |
| `dates.ts` | Asia/Dhaka "today" and `YYYY-MM-DD` / `YYYY-MM` arithmetic without time zones |
| `schemas.ts` | zod schemas for every request body and path ID. The app uses them for form validation, and the Worker uses them as the real gate |
| `api-types.ts` | Response types, so the two sides can't drift apart |
| `csv.ts` | The history CSV parser and validator (import preview and commit) |
| `format.ts` | Money and date labels |

The decisions that shaped these rules (D1–D4) are in [BUILD_PLAN.md §1](BUILD_PLAN.md).

## The Worker: `worker/`

Each `/api` request passes these layers, outermost first (`worker/index.ts`):

1. **Security headers**: `no-store`, `nosniff`, `DENY` framing, `no-referrer`, CSP `default-src 'none'`.
2. **Body limit**: about 1.1 MB.
3. **CSRF guard**: non-GET requests must be JSON and come from the site's own `Origin`, on top of the SameSite=Strict cookie.
4. **Today**: the Dhaka date, or the dev-only `x-test-today` override when `ALLOW_TEST_CLOCK=1`.
5. **Auth routes** (`routes/auth.ts`): login with PBKDF2 (100,000 iterations), lockout per hashed IP, sessions keyed by the token's SHA-256.
6. **Session check** for everything else.
7. **Routes** (`routes/api.ts`): each one parses its input with a shared zod schema and calls a service.
8. **Error handler**: `ApiError` becomes the JSON error shape. Anything else is logged and returned as a generic 500.

Services hold all the SQL. Every statement uses bound parameters; the only dynamic SQL is the allow-listed column list in the student edit.

| Service | Responsibility |
|---|---|
| `services/tuitions.ts` | New and returning students (with backfill), Continue, End (after the cycle or partway), Undo end, salary changes, the lazy auto-end sweep |
| `services/cycles.ts` | Payments (idempotent through `client_key`, overpay-safe inside SQL), batch payments, undo, mark unpaid, Adjust / Reset / note |
| `services/views.ts` | The read models each page needs (Dashboard, MonthView, Unpaid, Students, StudentDetail, Lifetime), built in a few queries each |
| `services/importer.ts` | Import preview, single-batch commit, remove imported |
| `services/data.ts` | Settings and shared cycle loading, with status computed by `shared/billing.ts` |

**Why some things work the way they do:**
- **Auto-end is lazy.** Instead of a cron job, the read endpoints run the sweep first. It's written so running it twice changes nothing, and the reads report who was just ended so the app can say so once.
- **Multi-row changes use one `db.batch()`**, which D1 runs as a transaction. A partway end, its payment and its undo record land together or not at all.
- **Payments are their own table.** A cycle's paid total is the sum of its payments, so partial payments count in the month the money came in, and Undo deletes exactly one row.
- **`tuition_events`** keeps an append-only history (start, continue, end, salary change), including what an End changed, so Undo end can restore it exactly.

The schema, ERD and indexes are in [DATABASE.md](DATABASE.md).

## The React app: `src/`

| Piece | Where | What it does |
|---|---|---|
| Router | `lib/router.ts` | Five routes: Home, Students, Salary, Lifetime (tabs) and Settings, plus query parameters (`?month=`, `?tab=unpaid`, `?highlight=`, `?add=new`, `?bringBack=`). Back from Settings returns to the last tab. No library. |
| Query cache | `lib/store.ts` | One cache entry per key, shown at once and refetched in the background. `invalidateAll()` after every change. Money data stays in memory only, never in localStorage or the service worker. |
| API client | `lib/api.ts` | `fetch` with JSON, `Origin` (sent by the browser), the dev test clock, and typed `ApiError`s. Status 0 means offline. |
| Actions | `lib/actions.ts` | Every change the user makes (pay, undo, adjust, continue, end, add): calls the API, invalidates the cache, shows the toast with **Undo**. |
| Pages | `pages/` | Login and Home are in the main bundle (the first screens); Students, Salary, Lifetime and Settings are lazy-loaded chunks. |
| Overlays | `ui/components/Overlay.tsx` | Sheets and dialogs: focus trap, Escape, focus returns to the opener, keeps the focused field above the keyboard. |
| Top bar and tab bar | `ui/components/TopBar.tsx`, `TabBar.tsx` | Pages register their title and actions through `useTopBar`. |

The first load is about 155 KB gzipped (React 68, Motion 60, app 14, CSS 10), under the 200 KB budget. Effects code (particles) loads only when it's first needed.

### Motion system: `src/ui/motion/`

- **`director.ts` (MotionDirector):** chooses the quality tier (Full, Lite or Reduced) from the device, the user's setting and `prefers-reduced-motion`. It also queues heavy sequences so only one runs at a time, and caps particles at 40.
- **`AnimatedNumber`:** the odometer. Its digit strips are `aria-hidden`, and a screen-reader copy holds the real number.
- **`Dissolve`, `effects/particles.ts`:** the paid-name dissolve and the money spirits.
- **`presets.ts`:** shared springs and fades.
- **Layout freeze** (`hooks/layoutFreeze.ts`) holds a list's layout for 800 ms after a tap, so rows don't jump under the finger.
- **Dashboard diff** (`hooks/dashboardDiff.ts`) compares the old and new Home data, so payments made elsewhere replay when you come back.
- `?e2e=1` turns every animation off for tests.

### Styling: `src/styles/`

Tailwind v4 with `@theme` tokens (`tokens.css`), plus layers for the aurora background, real glass and faked frost. Real glass (`backdrop-filter`) is used only on the control layer: top bar, tab bar, sheets, dialogs and the month wheel. Content cards use a faked frost that costs no backdrop sampling. While a sheet or dialog is open, the bars underneath stop sampling (`html[data-overlay=open]`), so the open sheet is the only live glass. Reduce transparency (an in-app setting, since Safari has no media query for it) swaps glass for solid fills. The surface map is in [glass-spec.json](glass-spec.json).

## PWA and offline

- `public/manifest.webmanifest`: standalone, portrait, `#07061A`, icons (SVG, 192, 512, maskable), and shortcuts (Salary, Unpaid, Add a student).
- `pwa/sw.js` is a template. At build time a Vite plugin (`vite.config.ts → serviceWorker()`) fills in the precache list (the app shell, built JS/CSS, fonts and icons) and a version hash, then emits `sw.js`.
  - Navigations are network first, with the cached shell as the fallback.
  - `/assets`, `/fonts` and `/icons` are cache first.
  - `/api` is **never** cached.
- **Updates:** a new worker waits, and the app shows "A new version is ready · Reload". The page reloads only when a new version replaces one that was already running, never on the first visit.
- **Offline:** signed in, a banner says changes are paused and money buttons are disabled. Opening the app with no network shows "You're offline" with Try again, instead of a sign-in form that can't work.
- `public/_headers`:
  - **CSP for the app:** `default-src 'self'`, no inline scripts, `frame-ancestors 'none'`.
  - **Security headers:** HSTS, COOP/CORP, `noindex`.
  - **Caching:** immutable for hashed assets, `no-cache` for `sw.js` and the manifest.

## Tooling

| Tool | Notes |
|---|---|
| Vite 8 + `@cloudflare/vite-plugin` 1.72 | One dev server for the app and the Worker with local D1. Pinned to `~1.72.3`: 2.x requires a new `cloudflare.config.ts` and no longer reads `wrangler.jsonc`. |
| TypeScript 6, project references | `tsconfig.app.json` (React), `tsconfig.worker.json` (Worker + shared), `tsconfig.node.json` (configs and E2E) |
| ESLint 10 flat config | typescript-eslint, React Hooks 7 (React Compiler rules), `dangerouslySetInnerHTML` banned |
| Tests | Vitest (unit), `@cloudflare/vitest-plugin` (API on real local D1), Playwright + axe (E2E). See [TESTING.md](TESTING.md). |
