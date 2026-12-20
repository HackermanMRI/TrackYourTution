# TrackYourTution: Build Plan

Written 2026-12-21, before any code. It turns `PROJECT_PLAN.md`, `UI_PLAN.md` and `PROGRESS.md` into ordered build steps and says which skill guides each step.

Ground rules from the owner:
- Work only on this machine. No `git init`, no commits, no pushes.
- Build up to **deploy-ready**. The owner runs the Cloudflare deploy using `docs/DEPLOY.md`.
- npm packages and the Playwright Chromium download are approved.
- When a rule can be read two ways, ask. Don't assume.

---

## 1. Decisions made before the build (owner, 2026-12-21)

| # | Question | Decision |
|---|----------|----------|
| D1 | Adding a student (New or Old) with a start date more than one cycle in the past | **Backfill**: create every cycle from the start date up to the one running today, all unpaid. The student stays active. |
| D2 | Ending a student | **Cycle completed:** Continue or End (as in the plan). **Partway through a cycle:** End asks for the end date and then either **Take amount** (you type the amount; an "Already received" switch records it as a payment on the end date. It starts on when the end date is today or earlier, off for a future end date) or **Let go free** (৳0, shown as Waived). The shortened cycle stays in its own month, ends on the end date, and is due the day after. |
| D3 | Undoing an end | **Allowed.** A partway end: while its end date hasn't passed (the row shows "Ending · last day 28 Dec" with **Undo end**). An end after a completed cycle: while the Continue/End window would still be open (cycle end + 5 days), from the toast's **Undo** or **Old → Undo the end instead**, because the student has already left the running month's list. Auto-ends and imports can't be undone. After that, the student comes back through **Old**. |
| D4 | Permanent salary change "from month M" | Applies to cycles created later **and** to existing cycles from M onward that are unpaid, not partly paid and not adjusted. |

Pro-rated reference figure (shown, never forced): `round(salary × days taught ÷ days in the full cycle)`, counting both the start and end days.

---

## 2. Stack (from PROJECT_PLAN §4)

- One npm package. Vite builds the React app, and `@cloudflare/vite-plugin` runs the Hono Worker in the same dev server, so `npm run dev` serves the app and `/api` together.
- Folders: `shared/` (zod schemas, Dhaka dates, billing rules: used by both sides) · `worker/` (Hono API, D1 queries) · `src/` (React app) · `migrations/` · `tools/history-entry.html` · `tests/` · `scripts/`.
- D1 locally through Wrangler/Miniflare. Unit tests in Vitest, API tests against a real local D1 through `@cloudflare/vitest-pool-workers`, E2E in Playwright on a mobile viewport.

---

## 3. Skills, in the order they're used

| # | Skill | What it does in this build | Output |
|---|-------|-----------------------------|--------|
| 1 | product-management:product-brainstorming | Stress-tested the approved plan and found the ambiguous rules | Decisions D1–D4 above |
| 2 | database-designer | Reviews the schema: constraints, indexes, money as integers, migration strategy, D1 batch transactions | `migrations/0001_init.sql` |
| 3 | database-schema-designer | ERD, normalisation check, query patterns for the dashboard and lifetime totals | `docs/DATABASE.md` |
| 4 | fullstack-guardian | Worker API with layered security: auth, sessions, rate limit, CSRF/Origin checks, CSP, zod at every boundary, bound SQL only | `worker/`, `shared/schemas.ts` |
| 5 | senior-frontend | React + Vite structure, routing, data fetching and caching, the dashboard diff, bundle budget under 200 KB | `src/` architecture |
| 6 | css-in-js-architect | Tailwind v4 design tokens (`@theme`), CSS layers for the glass and frost recipes | `src/styles/` |
| 7 | ui-ux-pro-max | Checks the design system (palette, type, states, contrast, empty/loading/error states) against UX guidelines | Components and pages |
| 8 | apple-liquid-glass-design | Glass vs frost rules, max 3 glass surfaces, no glass on glass, fallbacks, contrast on glass | `src/styles/surfaces.css`, `docs/glass-spec.json` |
| 9 | animation-system-architect | `MotionDirector`, the 5 engines and all 16 signature animations, quality tiers, reduced motion | `src/ui/motion/` |
| 10 | mobile-ux-optimizer | Touch targets, thumb zone, safe areas, long-press alternatives, layout freeze, number keyboards | Pages pass |
| 11 | senior-mobile | PWA manifest, service worker (shell only, never `/api`), install, Android performance | `public/`, `pwa/sw.js`, `vite.config.ts` |
| 12 | senior-qa | Unit, API and E2E tests from PROJECT_PLAN §8 and UI_PLAN §10 | `tests/api/`, `tests/e2e/`, `*.test.ts` |
| 13 | code-documentation | README, architecture, API reference, testing, deploy and backup guide | `README.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/TESTING.md`, `docs/DEPLOY.md` |

---

## 4. Build steps

1. **Foundation:** scaffold, Wrangler config, D1 migration, ESLint, Prettier, Vitest, `.gitignore`, CI workflow file (written, not committed).
2. **Core logic (`shared/`):** Dhaka dates, cycle maths with the 29th–31st anchor rule, backfill, decision state, auto-end, pro-rating, status calculator, with the unit tests from PROJECT_PLAN §8.
3. **Auth:** PBKDF2 password hash script, login, logout, sessions (hashed tokens), lockout, Origin and content-type checks, security headers and CSP.
4. **API:** every route in PROJECT_PLAN §6, plus end-undo (D3), the CSV import and the history entry page.
5. **UI foundation:** tokens, aurora, glass and frost, tab bar, top bar, page transitions, the motion engines and base components.
6. **Pages:** Login → Home → Salary → Students → Lifetime → Settings.
7. **Motion polish and quality:** all 16 animations, fallbacks, accessibility pass, E2E tests.
8. **Deploy-ready:** PWA, production build, `docs/DEPLOY.md`. The deploy itself is the owner's step.

`PROGRESS.md` is updated as each step finishes.

**Status (2026-12-21):** steps 1–7 done and the local half of step 8 (PWA, production build, deploy guide). The deploy itself is the owner's step.

The build differs from this plan in these places:
- The `GlassSurface` / `FrostCard` components became CSS classes (`.glass`, `.frost`) in `src/styles/surfaces.css`.
- The service worker is generated at build time from `pwa/sw.js`.
- E2E tests run against throwaway local databases, so dev data is never touched.
