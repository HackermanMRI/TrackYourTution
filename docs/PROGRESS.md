# TrackYourTution: Progress

Current phase: **Live.** Deployed to Cloudflare on 2026-12-21 at https://track-your-tution.mrinmoylax01-ec2.workers.dev. Left: real-phone performance check and entering your real data.
Last updated: 2026-12-21 (build complete)

Legend: `[ ]` not started · `[~]` in progress · `[x]` done · `[-]` skipped by decision

---

## Phase 0 · Planning
- [x] Capture requirements and billing rules
- [x] Choose stack and free hosting (Cloudflare Workers + D1)
- [x] Write `plan.md`, `ui plan.md`, `progress.md`
- [x] Plans reviewed and approved (2026-12-21)
- [-] Commit the planning docs to the repo (owner: local only, no git)

## Phase 1 · Foundation
- [x] Scaffold Vite + React + TypeScript app and Hono Worker in one package
- [x] `wrangler.jsonc` with static assets (SPA fallback, `/api` Worker-first) and the D1 binding
- [x] First D1 migration (`migrations/0001_init.sql`: students, tuitions, tuition_events, cycles, payments, sessions, login_attempts, settings)
- [x] ESLint (flat config), Vitest, `.gitignore` (incl. `.dev.vars`)
- [x] GitHub Actions CI file: typecheck, lint, tests, build, E2E (written, not committed)

## Phase 2 · Core logic
- [x] Dhaka date utilities (today, month math, last-day-of-month anchor)
- [x] Cycle creation with D1 backfill, Continue, decision state, lazy auto-end after 5 days, end partway (take amount / free)
- [x] Pro-rating helper (reference figure only)
- [x] Status calculator (Upcoming / Due / Overdue / Partial / Paid / Waived), paid total from the payments table
- [x] Unit tests for the edge cases in plan.md §8 (50 tests)

## Phase 3 · Auth
- [x] Password hash script (`npm run hash-password`) and secrets
- [x] Login, logout, sign out everywhere, change password, session middleware (hashed tokens)
- [x] Lockout (5 tries / 15 minutes per IP)
- [x] CSRF (JSON + exact Origin), security headers, API CSP, app CSP in `public/_headers`
- [x] Tests: every route rejects requests without a session

## Phase 4 · API
- [x] Students and tuitions endpoints, student detail
- [x] Tuition lifecycle: new, re-add old, Continue, End (after cycle / partway), Undo end (D3), salary change (D4)
- [x] Cycles and payments: full/partial, idempotent, batch, undo one, mark unpaid, Adjust (Half/Custom + reason), reset, note
- [x] Dashboard, month view, unpaid, lifetime, export
- [x] History import: CSV parse + validate, preview, single-batch commit, remove imported
- [x] History entry page `tools/history-entry.html` (offline, localStorage, CSV Copy/Download)
- [x] API tests against local D1 (75 tests)

## Phase 5 · UI foundation
- [x] Design tokens (Tailwind v4 `@theme`), aurora, real glass on controls, faked frost on cards
- [x] TabBar with liquid droplet, TopBar, page transitions
- [x] MotionDirector (queue, 40-particle cap, Full/Lite/Reduced), AnimatedNumber, Dissolve, particles
- [x] ProgressRing, MonthWheel, SegmentedControl, sheets/dialogs, Toast

## Phase 6 · Pages
- [x] Login (lockout countdown, offline start screen)
- [x] Home (status updates, income hero, overdue students, this month, last month, payment replay)
- [x] Salary (Paid button, partial payments, Adjust, Undo, multi-select, Unpaid tab)
- [x] Students (month list, Continue/End, countdown, End sheet, Undo end, New/Old dialogs, gender filter, edit, detail)
- [x] Lifetime (stats, chart, per-student income)
- [x] Settings (grace window, currency, Reduce motion / transparency, animation quality, password, export, import, remove imported, sign out everywhere)

## Phase 7 · Motion polish and quality
- [x] All 16 signature animations, with Lite and Reduced versions
- [x] Reduced-motion and reduced-transparency fallbacks
- [x] Mobile audit at 375 and 320 px: every target ≥ 44 px, no horizontal scroll, fields stay above the keyboard
- [ ] Performance check on a real mid-range Android phone (needs your phone; DevTools checks done)
- [x] Accessibility: axe WCAG 2.2 AA on every screen and sheet, focus, labels, label-in-name fixes
- [x] Playwright E2E on a mobile viewport, plus a reduced-motion run (43 tests)

## Phase 8 · Ship
- [x] PWA manifest, icons, service worker (shell only, never `/api`), update prompt, offline screen
- [x] Production build: about 155 KB gzipped first load (budget 200 KB)
- [x] Deploy guide (`docs/DEPLOY.md`)
- [x] Create the production D1 database and run migrations (owner)
- [x] Set secrets and deploy to Cloudflare (owner)
- [ ] Enter real students, import past records, first JSON backup (owner)

---

## Decisions log
| Date | Decision |
|------|----------|
| 2026-12-20 | Cloudflare Workers + D1 chosen over Vercel/Netlify + Supabase, because a free Supabase project pauses after 7 days of low activity. |
| 2026-12-20 | React + Vite + Motion chosen for the frontend (animation is the top UI priority). |
| 2026-12-20 | All dates follow Asia/Dhaka (UTC+6). Money is stored as integer taka. |
| 2026-12-21 | A New/Old student with a past start date gets every cycle backfilled up to today, all unpaid (D1). |
| 2026-12-21 | End partway: type the amount (an "Already received" switch records it as a payment) or let go free; the shortened cycle stays in its month, due the day after the end date (D2). |
| 2026-12-21 | Undo end is allowed until the end date passes (D3). |
| 2026-12-21 | A permanent salary change from month M also updates existing unpaid, unadjusted cycles from M on (D4). |
| 2026-12-21 | Build locally only: no git init/commit/push; stop at deploy-ready, the owner deploys. |
| 2026-12-21 | D2 detail: "Already received" starts on only when the end date is today or earlier (money for a future end hasn't come in yet). |
| 2026-12-21 | D3 detail: an end after a completed cycle can be undone while the Continue/End window would still be open (cycle end + 5 days), from the toast or the Old dialog; a partway end until its end date passes, from the row. |
| 2026-12-21 | `@cloudflare/vite-plugin` pinned to ~1.72.3 (2.x needs `cloudflare.config.ts` and stops reading `wrangler.jsonc`). |

## Session log
- **2026-12-20:** Planning drafts written. Repo contains only a README. No app code yet.
- **2026-12-20:** Added a Dues list on the Salary page for marking late payments paid (your request).
- **2026-12-20:** Replaced checkboxes and swipe with a Paid button and a signature animation (your request).
- **2026-12-20:** Home hero is now "Income this month" (money received). Paid buttons on Home. Added the money-spirits animation (your request).
- **2026-12-20:** A paid student's name now dissolves upward and the names below slide up into its place; paid students collect in a collapsed "Paid" line (your request).
- **2026-12-20:** Removed the progress bar under "Income this month"; replaced with a "৳X left to collect" line. The last-month ring stays (your decision).
- **2026-12-20:** Added per-month adjusted salary (Half/Custom + reason) on the Salary page, kept separate from partial payments (your request).
- **2026-12-20:** Due students card under the hero: flashing red indicator, months-owed badge, expandable months with Paid buttons; replaces the older-dues strip (your request).
- **2026-12-20:** Due students card shows months owed, month names and a Paid button directly on each row, with no tap-to-expand (your correction).
- **2026-12-20:** No Paid buttons on Home; payments only on the Salary page. Home replays the money-spirits animation for new payments when you return (your decision).
- **2026-12-20:** Redesigned Students page: month list with Continue/End per student, Add New / Add Old dialogs, pause removed (re-add old students instead). Fields: start date, name, class, address, gender, salary (your design).
- **2026-12-21:** Continue is no longer automatic: Continue/End appear when a cycle completes, 5-day window, then auto-end; Home gets an update-status notification card; month shown on every salary and student row; ending partway = take amount or let go free (your rules).
- **2026-12-21:** Added history import (one CSV row per tutoring period → monthly paid records) for ~4 years of past data (your request).
- **2026-12-21:** Planned the history entry form page (tools/history-entry.html) in plan.md §3.6 and ui plan.md §5.7. Past data is imported after development and testing.
- **2026-12-21:** UI review fixes (your go-ahead): real glass only on controls, faked frost on cards, blur 12 px; Paid flow gets a layout freeze, failure rollback and partial state; dark text on gradient buttons and lighter secondary colours; calmer overdue alerts; "Due students" renamed "Overdue students" and the Salary "Dues" tab renamed "Unpaid"; Home replay compares old and new dashboards; new payments table so partial payments count in the right month; Partial and Waived states; in-app Reduce motion / transparency switches; UI test cases (ui plan.md §10).
- **2026-12-21:** Second review round (your go-ahead): all 16 signature animations kept, run by a MotionDirector (one heavy sequence at a time, 40-particle cap, adaptive Full/Lite/Reduced quality, lazy-loaded effect code) on five shared engines; sample numbers in the Home sketch now add up; removed duplicate `POST /students/new`; auto-end made safe to run twice; status rules use the grace window setting instead of a fixed 9 days.
- **2026-12-21:** Built phases 1–7 and the local half of phase 8 from the approved plans and decisions D1–D4. Results: 50 unit, 75 API and 43 E2E tests passing; lint and type-check clean; first load about 155 KB gzipped.
- **2026-12-21:** Bugs found and fixed while testing:
  - the Home income briefly showed ৳0 (odometer under React StrictMode)
  - a paid row stayed in the Unpaid list (Paid button's mounted flag)
  - the month wheel opened at Jan 2024
  - the first visit reloaded the page when the service worker took over (could wipe a typed password)
  - **Bring back** did nothing when the auto-ended toast showed on the Students page
  - four label-in-name accessibility problems
- **2026-12-21:** Documentation: README, ARCHITECTURE, API, TESTING, DEPLOY.
- **2026-12-21:** Deployed (you ran each step). Added `npm run set-secrets`, which pipes the password hash and session secret to Wrangler, after PowerShell broke on the `$` signs in a hash typed on the command line. Live checks passed: security headers, `401` without a session, `403` for a foreign Origin, service worker and manifest served.
