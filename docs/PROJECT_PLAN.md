# TrackYourTution: Project Plan

Status: **Approved** (2026-12-21) · revised after the UI review (2026-12-21): payments table, Partial/Waived states, "Overdue" naming, replay by diff
Repo: https://github.com/HackermanMRI/TrackYourTution (currently only a README)
Companion docs: `ui plan.md` (look, feel, animation) and `progress.md` (build tracker)

---

## 1. Problem and goal

You teach 8–9 private tuitions a month. Each tuition starts on its own date, is paid one month after it starts, can end on any day, and a former student can come back later. Tracking who owes what, and from which month, is hard to do from memory.

**Goal:** a private, mobile-first website that knows each tuition's billing cycle, shows what you earn this month, shows who has and hasn't paid for last month, and keeps a lifetime record. Only you can use it. It must run free.

**Non-goals (v1):** multiple users, student/parent logins, SMS reminders, online payments, offline editing.

---

## 2. Your billing rules, turned into logic

| # | Your rule | How the app models it |
|---|-----------|----------------------|
| 1 | Salary is taken after 1 month of teaching (start 1 Jan → collect 1–10 Feb) | Each tuition has an **anchor day** (its start day). A **cycle** runs from the anchor date to the day before the anchor next month. Payment is **due** on the day the cycle ends +1, and the **grace window** is 10 days (configurable). |
| 2 | A tuition can start on any date | Start 4 Jan → cycle 4 Jan–3 Feb, due 4 Feb, grace until 13 Feb. Start 14 Jan → due 14 Feb, grace until 23 Feb. |
| 3 | A tuition can end on any day | **End** closes the tuition on a date. If that's partway through a cycle, **you decide**: *Take an amount* (you enter it; the app shows a pro-rated figure for reference) or *Let go free* (৳0, nothing owed). |
| 3b | You decide each month whether a student continues | When a student's cycle **completes**, **Continue** and **End** buttons appear beside them for that month. You have **5 days** after the cycle ends to choose. **Continue** creates the next cycle (it starts the day after the last one ended, same billing day). **End** ends the tuition on the cycle's last day, with nothing partial. If you choose nothing for 5 days, the student is **auto-ended** the same way. Before a cycle completes, only the **End** button is shown. |
| 4 | No pause. A student who stops is **ended**; if they come back, you add them again as an **old student** | Re-adding creates a new tuition for the same student, starting on the day you add them. That date becomes the new anchor day. Their details (name, class, address, gender) are reused, so nothing is typed twice, and their full history stays in one place. |

**Anchor edge case:** if the anchor is the 29th–31st, a month without that day uses its last day (start 31 Jan → next cycle starts 28/29 Feb).

**Which month a cycle belongs to:** the month the cycle **starts** in. A cycle from 14 Jan to 13 Feb is "January's salary", collected in February. This matches your example: teach January, get paid in early February.

### Payment status (computed, never stored)

| Status | Condition | Look |
|--------|-----------|------|
| **Upcoming** | today < due date | calm, grey glass |
| **Due** | due date ≤ today < due date + grace window (10 days by default, so due + 9 is the last Due day) | amber glow |
| **Overdue** | today ≥ due date + grace window and not fully paid | red, flashing dot (the eye-catching one) |
| **Partial** | some money received, but less than `amount_due`; the rest is still owed and keeps its Due/Overdue timing (it counts as Overdue once past the grace window) | amber, "◑ Partial · ৳X left" |
| **Paid** | money received ≥ `amount_due` (marked with the Paid button) | green, paid animation |
| **Waived** | `amount_due` adjusted to ৳0 | grey "Waived" chip, counted with Paid, no animation |

Wording used everywhere: **Due** = inside the grace window, **Overdue** = past it, **Unpaid** = anything not fully paid (Upcoming, Due, Overdue or Partial).

"Today" is always the **Asia/Dhaka** date (UTC+6, no daylight saving), computed on the server, so the dashboard is right no matter where the phone's clock is set.

---

## 3. Features by page

### 3.1 Home (dashboard)
- **Income this month (the highlighted hero):** money actually received in the current Dhaka month (sum of `payments.amount` whose `paid_on` date is in this month). A payment dated to an earlier month counts toward that month instead. It goes up every time you press **Paid**, with the "money spirits" animation (`ui plan.md` §3, animation 15). Underneath it, one small line: "৳X left to collect" (all unpaid amounts: last month plus any earlier months still owed). There is no progress bar in the hero; collection progress is shown only by the ring on the last-month card.
- **This month:** every tuition with a cycle in the current Dhaka month, its salary, and the **expected total**.
- **Last month:** every cycle labelled last month, its salary, and its status (Upcoming / Due / Overdue / Paid), with total expected, total collected and total remaining.
- **Overdue students (highlighted card, under the hero; only the Status updates card can sit above it):** one row per student who has at least one **overdue** month (unpaid and past the 10-day grace window), from any month, not only last month. Each row shows, right on the card with no tapping: a **flashing red indicator**, the name, the **number of months they owe** in large text ("3 months overdue") with the month names underneath ("Aug · Sep · Oct"), and the total owed. Sorted by months owed, then amount. Students still inside the grace window are not here; they stay amber in the last-month card. If nobody is overdue, the card is replaced by a small mint "No overdue students 🎉" line.
- **Status updates needed (notification card, shown only when needed):** placed directly under the hero, above the Overdue students card. Lists every student whose cycle has completed and is waiting for Continue/End, e.g. "Rafi · November cycle done · auto-ends in 3 days". The countdown turns red on the last day. Tapping it opens the Students page. Badge on the Students tab with the count. (The Salary tab has a badge with the number of overdue students.)
- **Home is view-only: no Paid buttons.** Payments are marked only on the Salary page. Tapping an overdue student or an unpaid row takes you to the Salary page (the Unpaid list for overdue students) with those rows highlighted.
- **Payment replay:** when you come back to Home after marking payments on the Salary page, Home first shows the dashboard it showed last time (kept in memory), fetches the new one, and plays the money-spirits animation for each student whose received-this-month total went up, carrying exactly that difference, so the income number climbs to its new value in front of you. Because it compares two server responses instead of keeping a list of presses, a payment that was undone, marked unpaid, or dated to an earlier month plays nothing, and nothing can be counted twice. After a reload (no old dashboard in memory) Home simply shows the new numbers.
  - *Why the Overdue card is here:* it's the most important thing you need to act on, so it sits right after the hero, above the monthly lists. Putting it above the hero would make the first thing you see every time red, even when it's one small due.

### 3.2 Students
Designed so updating the month takes a few taps, without opening each student.

- **Month list box (highlighted):** the students of the running month, one row each. **Every row names its month** (e.g. "November cycle · 14 Nov – 13 Dec").
  - **Cycle still running:** only an **End** button.
  - **Cycle completed:** **Continue** and **End** appear, with "November done · continue to December?" and a countdown ("auto-ends in 3 days"). Nothing is continued by default; you decide.
  - **Continue:** creates the next cycle (December), and the row's month label changes.
  - **End after a completed cycle:** ends on the cycle's last day, nothing partial.
  - **End partway through a cycle:** asks for the end date (default today), then two choices, **Take amount** (enter it; a pro-rated figure is shown for reference) or **Let go free** (৳0, nothing owed). Either way the student moves to the old students list.
  - **No choice within 5 days of the cycle ending:** auto-ended (see §5). It shows in the old students list as "auto-ended" and can be brought back with **Old**.
  - Month and year picker above the box (defaults to the current Dhaka month), so you can open and fix any past month's list. In the last 5 days of a month a banner says "Plan next month".
  - Gender filter chips (All / Male / Female) with counts.
- **Add student section:** two buttons, **New** and **Old**. Each opens an animated dialog.
  - **New:** start date, name, class, address, gender, salary, and an **Add** button. The student appears in the month list.
  - **Old:** a searchable list of students who have ended. Select one and tap **Add**. Their saved details are reused; the start date is the day you add them (today, Dhaka). Their last salary is pre-filled and **editable**, since rates often change after a long break. *My addition:* you can change the start date if you add them a few days late.
- **Editing a student's details or salary** (a permanent raise, a wrong class or address): long-press the name in the month list to open an edit dialog. A one-month reduction is not done here; that's **Adjust** on the Salary page.

### 3.3 Salary
- **Adjusted salary for one month:** each row has an **Adjust** action. Pick **Half** or **Custom amount** (৳0 allowed; a ৳0 month shows as **Waived** and needs no payment), plus a reason: *Absent*, *Exams* or *Other* (with a note). This changes only that month's amount; the tuition's regular salary stays the same for the following months. The row then shows "৳1,500 · adjusted from ৳3,000 · Exams". You can reset it to the normal salary at any time while it's unpaid.
- **Adjusted vs partial (keeps the numbers honest):**
  - *Adjusted* = you agreed to take less for that month. The lower amount becomes what's owed. Once it's paid, nothing is due.
  - *Partial payment* = the student paid less than what's owed. The difference stays owed, the row shows "Partial · ৳X left", and it stays in the Unpaid list. Each payment is its own record (date and amount), so paying ৳1,000 in December and ৳2,000 in January counts ৳1,000 toward December's income and ৳2,000 toward January's.
  - Expected totals and "left to collect" use the adjusted amount. Lifetime income only counts money actually received. The money spirits carry the real paid amount.
- Month picker, defaults to **last month** (the month you're collecting for).
- One row per cycle with a **Paid button** (no checkboxes). **Every row names its month and dates**, e.g. "Rafi · November salary · 14 Nov – 13 Dec · ৳3,000", so you never confuse which month is being paid. Pressing it marks the cycle paid with the signature animation (see `ui plan.md` §3, animation 6). Optional: amount received (defaults to the amount still owed, allows partial), date received (defaults to today in Dhaka), note. If saving fails, the row is restored and a Retry toast appears; marking the same cycle paid twice is a no-op on the server.
- Undo for 5 seconds after marking.
- **An "Unpaid" tab at the top of this page** lists every unpaid or partly paid cycle from any month, oldest first, each with where it stands (for example "Tanvir · October · ৳3,000 · 51 days overdue", "Arif · December · due in 4 days"). When a student pays a late due, you press its **Paid** button and it moves to Paid. You don't have to remember which month to pick.
- Paying several months at once: select several unpaid months for the same student and mark them all paid in one action.
- Marking a due paid immediately updates everything that depends on it: Home's last-month list and the Overdue students card, the remaining totals, and lifetime income. If you made a mistake, use Undo, or open the paid row and choose "Mark unpaid".

### 3.4 Lifetime income
- Total lifetime income (sum of payments received).
- Total students, male and female counts.
- Income per student (ranked list).
- Highest-earning month (by cycle month), plus a 12-month bar chart, also by cycle month and labelled "by month earned" (so it can differ from Home's "Income this month", which is by date received).
- Extras that cost little: total outstanding dues, average monthly income, longest-running tuition.

### 3.5 Settings (small)
- Grace window (default 10 days), currency symbol (default ৳), **Reduce motion** and **Reduce transparency** switches (iPhone Safari doesn't pass the OS transparency setting to web pages), change password, sign out everywhere, **export all data as JSON** (your backup), **Import history** and **Remove imported data** (§3.6).

### 3.6 Import past records (about 4 years of history)
So you don't have to enter every past month by hand, you fill in **one row per tutoring period** and the app creates the monthly records for you.

- **History entry page (to be built):** a standalone page in the repo at `tools/history-entry.html`. It's plain HTML + JS with no backend, so it works opened directly in a browser.
  - **Form fields:** student name, class range (e.g. "Class 6–7"), gender (Male/Female toggle), address, from month, to month (both included), monthly salary, and optionally: months not paid (chips for every month in the range, tap to mark) and a note.
  - **Add:** validates the entry (required fields, `to` ≥ `from`, `to` before the current month, salary a whole number, no overlapping periods for the same name + address), then adds it to a list below the form as a card with **Edit**, **Delete** and **Add another period** (which pre-fills the student's details, for a salary change or a comeback).
  - **Live totals:** number of students, number of periods, and total income (salary × paid months).
  - **Done:** shows the CSV text in a read-only box with a **Copy** button. You paste it into the tracker at **Settings → Import history**.
  - **Saving progress:** entries are kept in the browser's localStorage, so you can close the page and continue later. **Clear all** asks for confirmation inside the page.
  - **Look:** the same Aurora Glass style as the app (see `ui plan.md` §5.7).
  - **When:** built during development. Real past data is entered and imported after development and testing are finished.
- **CSV format** produced by the page. Columns: `name, class_range, gender, address, from_month, to_month, monthly_salary`, plus optional `unpaid_months` and `note`. Months are written as `YYYY-MM` (e.g. `2022-01` to `2023-02`, both months included).
- **Salary changed partway** (e.g. ৳2,500 in 2022, ৳3,000 in 2023): use two rows with the same name.
- **Same student, two separate periods** (left and came back): two rows with the same name and address. They become one student with two tuitions, so their lifetime total is correct.
- **What gets created:** one student per unique name + address, one tuition per row (ended, `source = 'import'`), and one cycle per month in the range at the salary given. Each cycle gets one payment for its full salary (paid date = the 1st of the following month), except months listed in `unpaid_months`, which become unpaid (separate several months with `;`, e.g. `2022-11;2022-12`).
- **Flow:** Settings → Import history → paste the CSV text → a **preview** screen shows students, months and total income it will add, plus any row errors (bad month, `to` before `from`, unknown gender, overlapping periods for the same student, a period running into the current month) → **Confirm**. The whole import is one database transaction (`D1 batch`), so it either fully succeeds or adds nothing.
- **Undo:** "Remove imported data" deletes only imported tuitions (`source = 'import'`) and their cycles and payments, so you can fix the sheet and import again without touching live data.
- **Lifetime page:** imported income counts in all totals. A small "includes imported history from Jan 2022" note is shown.
- **Limitation:** past records are month-level only (no exact start days), which is fine for income totals. Their billing day is set to the 1st.

---

## 4. Architecture

### 4.1 Recommendation: Cloudflare (Workers + D1)

| Need | Choice | Why |
|------|--------|-----|
| Hosting | **Cloudflare Workers with static assets** (free plan) | Serves the app and the API from one deploy, on the free plan, with no cold-start sleep. |
| Database | **Cloudflare D1** (SQLite) | Free plan gives 5 GB storage, 5 M rows read and 100 k rows written per day. Your usage is maybe a few thousand rows a day. It never pauses. |
| API | **Hono** on the Worker | Tiny, typed router built for Workers. |
| Frontend | **React + Vite + TypeScript** | Biggest animation ecosystem (see `ui plan.md`). Built to static files. |
| Styling | **Tailwind CSS v4** + a few hand-written CSS files for glass effects | Fast to build, design tokens in one place. |
| Validation | **Zod**, shared by client and server | One schema, validated at the API boundary. |
| DB access | Plain SQL with D1 prepared statements, migrations via `wrangler d1 migrations` | A handful of tables don't need an ORM. |

```
Phone (PWA) ──HTTPS──▶ Cloudflare Worker
                         ├─ static assets (React app)
                         └─ /api/* (Hono)
                               ├─ auth middleware (session cookie)
                               ├─ zod validation
                               └─ D1 (SQLite)
```

### 4.2 Why not the alternatives
- **Vercel / Netlify + Supabase:** works, but a free Supabase project **pauses after 7 days of low activity**. If you skip the app for a week during exams, it goes down until you restore it. A cron ping can work around that, but it's a workaround, not a fix.
- **Next.js:** server rendering adds nothing for a single user behind a login. On Cloudflare it also needs an extra adapter. A static React app plus a small API is simpler.
- **Firebase:** fine, but NoSQL makes the money queries (per student, per month, highest month) clumsier than SQL.

### 4.3 Limits to keep in mind
- If a D1 daily limit is exceeded on the free plan, queries fail until 00:00 UTC (6 AM Dhaka). This won't happen at your scale, but the API will turn that error into a clear message.
- D1 point-in-time restore (Time Travel) has a short window on the free plan, so the JSON export in Settings is your real backup.

---

## 5. Data model (D1 / SQLite)

Money is stored as **integer taka**. Dates are stored as `YYYY-MM-DD` Dhaka calendar dates (text), and months as `YYYY-MM`.

```sql
students(
  id INTEGER PK, name TEXT NOT NULL, gender TEXT CHECK(gender IN ('male','female')) NOT NULL,
  class_label TEXT, address TEXT, created_at TEXT NOT NULL
)

tuitions(              -- one per enrollment; an old student re-added gets a new row
  id INTEGER PK, student_id INTEGER NOT NULL REFERENCES students(id),
  start_date TEXT NOT NULL, anchor_day INTEGER NOT NULL CHECK(anchor_day BETWEEN 1 AND 31),
  monthly_salary INTEGER NOT NULL CHECK(monthly_salary >= 0),
  status TEXT CHECK(status IN ('active','ended')) NOT NULL,
  end_date TEXT, end_reason TEXT CHECK(end_reason IN ('manual','auto','import')),
  source TEXT NOT NULL DEFAULT 'app' CHECK(source IN ('app','import')),
  created_at TEXT NOT NULL
)

tuition_events(        -- append-only history: start, end, salary_change
  id INTEGER PK, tuition_id INTEGER NOT NULL REFERENCES tuitions(id),
  type TEXT NOT NULL, effective_date TEXT NOT NULL, amount INTEGER, note TEXT, created_at TEXT NOT NULL
)

cycles(                -- one billing cycle = one month's salary for one tuition
  id INTEGER PK, tuition_id INTEGER NOT NULL REFERENCES tuitions(id),
  period_month TEXT NOT NULL,          -- 'YYYY-MM', the month the cycle starts in
  cycle_start TEXT NOT NULL, cycle_end TEXT NOT NULL, due_date TEXT NOT NULL,
  base_amount INTEGER NOT NULL,        -- the tuition's regular salary for this month (snapshot)
  amount_due INTEGER NOT NULL,         -- what is owed; equals base_amount unless adjusted
  adjust_reason TEXT CHECK(adjust_reason IN ('absent','exams','other')),  -- NULL = not adjusted
  adjust_note TEXT,
  note TEXT,
  UNIQUE(tuition_id, period_month)
)

payments(              -- one row per amount received; a cycle can have several (partial payments)
  id INTEGER PK, cycle_id INTEGER NOT NULL REFERENCES cycles(id),
  amount INTEGER NOT NULL CHECK(amount > 0),
  paid_on TEXT NOT NULL,               -- Dhaka date the money was received
  note TEXT, created_at TEXT NOT NULL
)

sessions(id_hash TEXT PK, created_at TEXT, expires_at TEXT, user_agent TEXT)
login_attempts(ip_hash TEXT, attempted_at TEXT)
settings(key TEXT PK, value TEXT)
```

Indexes: `cycles(period_month)`, `cycles(tuition_id)`, `payments(paid_on)`, `payments(cycle_id)`, `tuitions(student_id)`.

**Why a separate payments table:** with one `paid_amount`/`paid_on` on the cycle, a second partial payment would overwrite the first one's date and move all the money into the later month. One row per payment keeps every month's income correct. A cycle's paid total is `SUM(payments.amount)`; it is **Paid** when that total ≥ `amount_due`. Undo deletes the payment just made; "Mark unpaid" deletes all of the cycle's payments.

**Why cycles are stored instead of computed each time:** you want to edit any month by hand (a different amount, a skipped month). Stored rows make that a normal update.

**How cycles get created:** cycles are **not** generated automatically into the future. A tuition's first cycle is created when the student is added. Each later cycle is created only when you press **Continue** on the completed one.

**Decision state (computed, not stored):** an active tuition whose latest cycle has ended (`today > cycle_end`) and that has no next cycle is **awaiting decision**. `decision_deadline = cycle_end + 5 days`.

**Auto-end without a cron job (writes on read, on purpose):** on every authenticated request that reads students or the dashboard, the server first ends any tuition where `today > decision_deadline` (end date = `cycle_end`, `end_reason = 'auto'`). Because the result depends only on dates, it is the same whether you open the app on day 6 or day 60. Ending it lazily gives exactly the same outcome as a timer, without needing one.
- **Safe to run twice at once** (two tabs, or two requests in parallel): the end is one conditional statement, `UPDATE tuitions SET status='ended', end_date=?, end_reason='auto' WHERE id=? AND status='active' AND NOT EXISTS (a cycle after the last one)`, run in the same `D1 batch` as its `tuition_events` insert, and the event is only inserted when the update changed a row. A second run finds nothing to change.
- **Continue after the deadline** is rejected with a clear message ("Rafi was auto-ended on 18 Dec · Bring back"), using the same date rule, so Continue and auto-end can never both succeed.
- Only reads by the logged-in user trigger it, so an unauthenticated request can't cause writes.

**Lifetime numbers** are plain SQL over `payments` joined to `cycles`: `SUM(amount)`, `GROUP BY student`, `GROUP BY period_month ORDER BY total DESC LIMIT 1`.

---

## 6. API (all under `/api`, all except login need a session)

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/auth/login` | Password → session cookie |
| POST | `/auth/logout` | Ends the session |
| GET | `/dashboard` | Income this month, overdue students (grouped, with months owed), this month, last month |
| GET / POST | `/students` | List / create a new student with their first tuition |
| PATCH | `/students/:id` | Edit details |
| POST | `/students/:id/readd` | Old student: new tuition from a date (default today) |
| POST | `/tuitions/:id/end` · `/salary` | End a tuition / permanent salary change |
| GET | `/months/:yyyy-mm` | That month's roster and cycles |
| PATCH | `/cycles/:id` | Adjust amount (half/custom + reason), reset, note |
| POST | `/cycles/:id/payments` | Record a payment (full or partial; amount, date received, note). Repeating a full payment on an already-paid cycle is a no-op |
| DELETE | `/payments/:id` · `/cycles/:id/payments` | Undo one payment / mark the cycle unpaid |
| GET | `/lifetime` | Lifetime summary |
| GET | `/export` | Full JSON backup |
| POST | `/import/preview` · `/import/commit` | Validate CSV → preview; commit in one batch |
| DELETE | `/import` | Remove all imported data |

---

## 7. Security (single-user)

| Threat | Control |
|--------|---------|
| Someone finds the URL | Every API route except login requires a valid session. Static files hold no data. |
| Password guessing | One password, hashed with PBKDF2-SHA256 (100 k iterations, the Workers Web Crypto maximum) and a random salt, stored as a Worker **secret**, never in the repo. 5 failed attempts per 15 min per IP, then lockout. Constant-time comparison. |
| Session theft | Random 32-byte token in an `HttpOnly; Secure; SameSite=Strict` cookie. Only its SHA-256 hash is stored in D1, so a leaked DB can't be used to log in. 30-day expiry, "sign out everywhere" deletes all sessions. |
| CSRF | `SameSite=Strict`, plus mutating routes require `Content-Type: application/json` and a matching `Origin` header. |
| SQL injection | Only bound parameters (`.prepare().bind()`), never string-built SQL. |
| XSS | React escapes output. No `dangerouslySetInnerHTML`. Strict CSP header (`default-src 'self'`). |
| Bad input | Zod validates every body and parameter: dates are real Dhaka dates, salary is a non-negative integer, enums are checked. |
| IDOR | Single user, but routes still check that the cycle or tuition exists before changing it. |
| Secrets in git | `.dev.vars` and `.env*` in `.gitignore`. Password hash and session key set with `wrangler secret put`. |
| Data loss | JSON export, plus a documented `wrangler d1 export` command. |

Optional extra layer: put the site behind **Cloudflare Access** (email one-time code) in front of the app login.

---

## 8. Testing
- **Unit (Vitest):** cycle generation, the core risk. Cases: start on the 1st, 14th and 31st; February and leap years; end and re-add (new anchor, no overlap with the old tuition); end mid-cycle (pro-rating); re-adding a student who is still active is rejected; salary change mid-way; status at the boundary days with the default 10-day grace window (due date, due + 9, due + 10) and with a changed grace window; auto-end run twice in parallel ends the tuition once and writes one event; Continue after the deadline is rejected; the Dhaka date near UTC midnight (00:30 Dhaka is still the previous day in UTC).
- **API (Vitest + Workers test pool with local D1):** auth required on every route, login lockout, validation rejects bad input, mark paid/unpaid.
- **Payments (unit + API):** partial then remainder in a later month (income split across both months), paid total ≥ amount due → Paid, adjusted to ৳0 → Waived, duplicate mark-paid is a no-op, Undo removes only the newest payment.
- **E2E (Playwright, mobile viewport):** log in → add student → mark paid → dashboard updates. UI animation and failure cases are listed in `ui plan.md` §10.

---

## 9. Build phases
See `progress.md` for the tracked checklist.

1. **Foundation:** Vite + React + Hono + D1 scaffold, Wrangler config, migrations, CI (typecheck, lint, test).
2. **Core logic:** Dhaka date utilities, cycle generator, status calculator, with full unit tests.
3. **Auth:** login, sessions, rate limit, middleware.
4. **API:** students, tuitions, cycles, dashboard, lifetime, export.
5. **UI shell:** design tokens, glass components, tab bar, page transitions (see `ui plan.md`).
6. **Pages:** Home → Salary → Students → Lifetime → Settings.
7. **Motion polish:** micro-interactions, reduced-motion fallbacks, performance pass on a mid-range Android.
8. **PWA and deploy:** manifest, icons, install to home screen, deploy to Cloudflare, set secrets, back up.

---

## 10. Decisions on the billing rules (approved)

1. **Cycle month label:** a 14 Jan–13 Feb cycle counts as **January's** salary. *(default)*
2. **Ending mid-cycle:** decided by you each time: *Take amount* or *Let go free* (your rule).
3. **Re-adding an old student:** the re-add date becomes the **new billing day**, salary pre-filled from last time (editable).
4. **Grace window:** 10 days for every tuition. Alternative: set per tuition.
5. **Partial payments:** allowed (paid ৳2000 of ৳3000 shows ৳1000 remaining). This is different from an **adjusted salary** (§3.3), where the lower amount is the full amount owed.
6. **Highest month:** by **month earned** (cycle month), not by the date the cash arrived.
