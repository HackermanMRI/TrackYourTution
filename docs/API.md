# TrackYourTution API

The Hono Worker in `worker/` serves JSON under `/api`. The React app is its only client. Request bodies are validated with the zod schemas in `shared/schemas.ts`; response shapes are the TypeScript types in `shared/api-types.ts` (shared by both sides, so they can't drift).

Conventions:
- **Dates** are `YYYY-MM-DD` and **months** `YYYY-MM`, in Asia/Dhaka. "Today" is the Dhaka date when the request arrives.
- **Money** is whole taka (integers), 0 – 1,000,000.
- **IDs** are positive integers.

## Security rules for every request

| Rule | Detail |
|---|---|
| Session | Every route except `POST /api/auth/login` needs the `__Host-tyt_session` cookie (HttpOnly, Secure, SameSite=Strict, 30 days). Only the token's SHA-256 is stored. Missing or expired → `401 unauthenticated`. |
| CSRF | Every non-GET request must be `Content-Type: application/json` (else `415`) **and** carry an `Origin` header equal to the site's own origin (else `403 bad_origin`). A request with no body still sends `{}`. |
| Size | Bodies over ~1.1 MB → `413 too_large` (the CSV import allows up to 1,000,000 characters). |
| Headers | API responses are `Cache-Control: no-store`, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'`. |
| Lockout | 5 wrong passwords from one IP within 15 minutes → `429 locked` for the rest of that window, even for the right password. |
| Test clock | Only when the Worker variable `ALLOW_TEST_CLOCK=1` (local `.dev.vars`, never production): an `x-test-today: YYYY-MM-DD` header overrides "today". |

## Errors

Every error has the same shape (`ApiErrorBody`):

```json
{ "error": { "code": "invalid_input", "message": "Please check the highlighted fields", "fields": { "monthly_salary": "Whole taka only" } } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_input` | A body or path value failed its schema. `fields` maps each field path to its message. |
| 400 | `bad_request`, `bad_json`, `wrong_password` | A rule was broken (for example a payment larger than what's owed). May include `fields`. |
| 401 | `unauthenticated` / `wrong_password` | No live session / wrong password at login (with `attemptsLeft`). |
| 403 | `bad_origin` | CSRF check failed. |
| 404 | `not_found` | Unknown ID or API route. |
| 409 | `conflict` | The action doesn't fit the current state (for example Continue while the cycle is still running). |
| 413 / 415 | `too_large` / `unsupported_media_type` | Body too big / not JSON. |
| 429 | `locked` | Too many wrong passwords; `retryAfter` is in seconds. |
| 503 | `db_limit` | The D1 free daily limit was reached (resets 6 AM Dhaka). |
| 500 | `server_error` | Anything unexpected. Details are logged, never returned. |

Messages are written for the owner and are shown in the app as they are.

---

## Auth — `/api/auth`

| Method & path | Body | Response |
|---|---|---|
| `POST /login` | `{ password }` | `200 { ok: true }` and sets the session cookie. `401 wrong_password` with `attemptsLeft`; `429 locked` with `retryAfter`. |
| `GET /session` | — | `200 { ok: true }` if the cookie is live, else `401`. The app calls this at start. |
| `POST /logout` | `{}` | Deletes this session and clears the cookie. |
| `POST /logout-all` | `{}` | **Sign out everywhere**: deletes every session, including this one. |
| `POST /password` | `{ current, next }` (`next` ≥ 10 characters) | Checks `current`, stores the new hash, signs out every **other** session. `400 wrong_password` with `fields.current`. |

The password hash comes from the `PASSWORD_HASH` secret until it's changed in the app; after that, from the `settings` table.

---

## Reads

Reads that list tuitions also run the **auto-end sweep** first: any tuition whose completed cycle has gone more than 5 days without Continue/End is ended (`end_reason: 'auto'`). Those students are reported once in `autoEnded`, and the app shows "auto-ended · Bring back".

| Method & path | Response type | Notes |
|---|---|---|
| `GET /dashboard` | `Dashboard` | Home: income this month (`byStudent` drives the payment replay), status updates waiting for Continue/End, overdue students, this month and last month, tab badges, mood. Runs the sweep. |
| `GET /months/:month` | `MonthView` | Students page for one month: roster rows with a `state` (`running`, `awaiting`, `ending`, `ended`, `past`), counts by gender, totals, badges. The current month also lists students waiting for a decision. Runs the sweep. `400` if `:month` isn't `YYYY-MM`. |
| `GET /unpaid` | `{ cycles: CycleView[], total, badges }` | Salary → Unpaid: every cycle not fully paid and not waived, oldest due date first. |
| `GET /students` | `StudentsView` | `{ active, old: OldStudent[], autoEnded }`. `old` feeds the **Old** dialog; `canUndoEnd` says whether "Undo the end instead" is offered. Runs the sweep. |
| `GET /students/:id` | `StudentDetail` | One student: details, every tuition (newest first), every cycle with its payments (newest first), totals. `404` if unknown. |
| `GET /lifetime` | `Lifetime` | All-time income, per-student totals, best month, monthly series, outstanding, longest tuition, earliest imported month. |
| `GET /settings` | `SettingsView` | `grace_days`, `currency`, imported counts, app version. |
| `GET /export` | JSON file | Full backup (`Content-Disposition: attachment`): students, tuitions, events, cycles, payments, settings. Sessions, login attempts and the password hash are never exported. |

`CycleView` (one billing cycle) carries everything a row needs: `period_month`, `cycle_start`, `cycle_end`, `due_date`, `base_amount` (the salary), `amount_due` (after any adjustment or partway end), `paid`, `remaining`, `status`, `timing`, day counters and `payments[]`.

**Status** of a cycle (`shared/billing.ts → cycleStatus`):

| Status | Rule |
|---|---|
| `upcoming` | today < due date |
| `due` | due date ≤ today < due date + grace days |
| `overdue` | today ≥ due date + grace days |
| `partial` | something paid, less than owed (keeps its `timing`) |
| `paid` | paid ≥ amount due |
| `waived` | amount due is ৳0 |

---

## Students and tuitions

### `POST /students` → `201 { student_id }`

Adds a **New** student and their first tuition.

```json
{ "name": "Rafi", "gender": "male", "class_label": "Class 8", "address": "Dhanmondi", "monthly_salary": 3000, "start_date": "2026-12-06" }
```

`name` 1–80 characters; `gender` `male | female`; `class_label` ≤ 40 and `address` ≤ 200 (optional, blank = none). The billing day is the start date's day of month. The start can be at most 60 days ahead. **D1:** a start date in the past creates every cycle from then up to the one running today, all unpaid.

### `PATCH /students/:id` → `{ ok: true }`

Any of `name`, `gender`, `class_label`, `address`. `400` if the body changes nothing.

### `POST /students/:id/readd` → `201 { student_id }`

Brings an **Old** student back with a new tuition: `{ "monthly_salary": 3000, "start_date": "2026-12-21" }` (`start_date` defaults to today; a past date backfills as in D1). `409` if they're still active, or if the start is before their last tuition ended.

### `POST /tuitions/:id/continue` → `{ period_month }`

Creates the next cycle (same billing day) after a completed one. `409` while the cycle is still running, after the tuition has ended, or once the 5-day window has passed (the student was auto-ended; bring them back with Old).

### `POST /tuitions/:id/end` → `{ end_date }`

Two modes (**D2**):

```json
{ "mode": "after_cycle" }
```

Ends after a **completed** cycle, on its last day. Nothing changes in that cycle. `409` while the cycle is still running.

```json
{ "mode": "partway", "end_date": "2026-12-15", "take": { "kind": "amount", "amount": 1200, "received": true } }
{ "mode": "partway", "end_date": "2026-12-15", "take": { "kind": "free" } }
```

Ends **partway** through the latest cycle. The cycle is shortened to `end_date` (it must fall inside the cycle) and is due the next day. It then owes `amount`, or ৳0 (`waived`) for `free`. With `received: true` the difference from what's already paid is recorded as a payment on the end date (or today, if the end date is later). `amount` can't be less than what's already been received. The app suggests a pro-rated figure, `round(salary × days taught ÷ days in the full cycle)`, but never forces it.

### `POST /tuitions/:id/end/undo` → `{ ok: true }`

**D3:** a partway end can be undone while its end date hasn't passed (the cycle's dates, amount and any payment recorded by the end are restored). An after-cycle end can be undone while the Continue/End window would still be open (cycle end + 5 days). `409` for auto-ends, imports, if it's too late, or if the student was added again since.

### `POST /tuitions/:id/salary` → `{ updated_cycles }`

A permanent change: `{ "monthly_salary": 3500, "from_month": "2027-01" }`. **D4:** applies to cycles created later and to existing cycles from that month on that are unpaid, not partly paid and not adjusted. `409` if the tuition has ended.

---

## Cycles and payments

### `PATCH /cycles/:id` → `{ cycle: CycleView }`

One of three actions:

```json
{ "action": "adjust", "kind": "half", "reason": "exams" }
{ "action": "adjust", "kind": "custom", "amount": 2000, "reason": "other", "note": "Holiday week" }
{ "action": "reset" }
{ "action": "note", "note": "Paid by bKash" }
```

`adjust` changes this month only (Half rounds to whole taka; Custom is 0 – the regular salary; ৳0 waives it). `reason` is `absent | exams | other`, and `other` needs a `note`. You can't adjust below what's already been received, and a fully paid month must be marked unpaid first (`409`). `reset` goes back to the regular salary.

### `POST /cycles/:id/payments` → `201 { payment_id, noop: false, cycle }`

```json
{ "amount": 1000, "paid_on": "2026-12-21", "note": null, "client_key": "k3J9xQ2mZp" }
```

Every field is optional: `amount` defaults to what's still owed (less = a partial payment), `paid_on` defaults to today and can't be in the future. `client_key` (8–64 characters of `A-Z a-z 0-9 _ -`) makes retries safe: a repeat of the same key returns `200 { payment_id, noop: true }` and records nothing new. A cycle that's already settled also returns `noop: true`. `400` if `amount` is more than what's owed. The insert re-checks the balance in SQL, so two taps at once can't overpay.

### `DELETE /cycles/:id/payments` → `{ deleted, cycle }`

**Mark unpaid**: deletes every payment of that cycle.

### `DELETE /payments/:id` → `{ cycle }`

Undoes one payment (the toast's **Undo**).

### `POST /payments/batch` → `{ paid, payment_ids }`

```json
{ "cycle_ids": [41, 42, 43], "paid_on": "2026-12-21", "client_key": "batch-7Hq2" }
```

Salary → Select → **Mark N paid**: pays what's still owed on each cycle (1–60 IDs, all for **one student**, else `400`; settled ones are skipped) in one D1 batch. `paid_on` can't be in the future. `payment_ids` lists the new payments, so the app's **Undo** can delete exactly those.

---

## Settings, import and export

| Method & path | Body | Response |
|---|---|---|
| `PATCH /settings` | `{ grace_days?: 1–60, currency?: 1–4 characters }` | `{ ok: true }` |
| `POST /import/preview` | `{ csv }` | `ImportPreview`: counts, months, unpaid months, income, earliest month, and `errors[]` (row + message). Saves nothing. |
| `POST /import/commit` | `{ csv }` | `201 { students, tuitions, months, payments }`. All rows go in one D1 batch, or nothing does. `400` (with `errors[]`) if any row has an error. |
| `DELETE /import` | `{}` | Deletes every imported tuition (and students left with no tuition); returns the counts removed. Live records are untouched. |

The CSV columns (one row per tutoring period) are `name, class_range, gender, address, from_month, to_month, monthly_salary, unpaid_months, note`. `unpaid_months` is a `;`-separated list of `YYYY-MM`. A period must end before the current month, and periods for the same name + address can't overlap. `tools/history-entry.html` produces this file; the parser is `shared/csv.ts`.
