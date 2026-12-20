# TrackYourTution: Database

Engine: Cloudflare D1 (SQLite). Schema: `migrations/0001_init.sql`. Row types: `worker/services/data.ts` (`CycleRow`) and `worker/services/tuitions.ts` (`TuitionRow`); API shapes: `shared/api-types.ts`.

## ERD

```mermaid
erDiagram
    students ||--o{ tuitions : "enrolls (re-add = new row)"
    tuitions ||--o{ cycles : "one per month"
    tuitions ||--o{ tuition_events : "append-only history"
    cycles   ||--o{ payments : "partial payments allowed"

    students {
        int id PK
        text name
        text gender "male | female"
        text class_label
        text address
        text created_at
    }
    tuitions {
        int id PK
        int student_id FK
        text start_date "YYYY-MM-DD (Dhaka)"
        int anchor_day "1-31"
        int monthly_salary "taka"
        text status "active | ended"
        text end_date
        text end_reason "manual | auto | import"
        text end_mode "after_cycle | partway_amount | partway_free"
        text source "app | import"
    }
    cycles {
        int id PK
        int tuition_id FK
        text period_month "YYYY-MM, month the cycle starts in"
        text cycle_start
        text cycle_end
        text due_date "cycle_end + 1"
        int base_amount "salary snapshot"
        int amount_due "= base unless adjusted / ended early"
        text adjust_reason "absent | exams | other"
    }
    payments {
        int id PK
        int cycle_id FK
        int amount "> 0"
        text paid_on "Dhaka date received"
        text client_key UK "idempotency"
    }
    tuition_events {
        int id PK
        int tuition_id FK
        text type "start | continue | end | end_undo | salary_change | import"
        text data "JSON, what undo needs"
    }
```

Stand-alone tables: `sessions` (SHA-256 of the token only), `login_attempts` (hashed IP, for the lockout), `settings` (key/value: `grace_days`, `currency`, and `password_hash` after a password change).

## Normalisation review

- **3NF.** Student details live once in `students`. A returning student gets a new `tuitions` row that points at the same student, so their history stays together.
- **On purpose, not derived:**
  - `cycles.base_amount` is a snapshot of the salary when the cycle was made, so later raises don't rewrite history.
  - `cycles.amount_due` is stored because you can adjust any single month.
  - `cycles` are stored rather than computed, so any month can be edited by hand.
- **Never stored (computed on read):** payment status (Upcoming / Due / Overdue / Partial / Paid / Waived), a cycle's paid total (`SUM(payments.amount)`), the awaiting-decision state, and the decision deadline (`cycle_end + 5`).
- **Why a separate payments table:** a ৳1,000 payment in December and a ৳2,000 payment in January count toward each month's income separately.

## Integrity rules enforced by the database

- `CHECK`s cover the enums, non-negative money, date formats (`GLOB`), `cycle_end ≥ cycle_start`, `due_date > cycle_end`, and that an active tuition has no end fields (an ended one must have them).
- `UNIQUE(tuition_id, period_month)`: one cycle per month per enrollment, so a double Continue can't create two.
- `payments.client_key UNIQUE`: a retried payment request is a no-op.
- `ON DELETE CASCADE` from tuitions to cycles to payments (and to events), so "Remove imported data" is a single `DELETE FROM tuitions WHERE source='import'`, followed by removing students left with no tuitions.

## Hot queries and the indexes they use

| Query | Shape | Index |
|-------|-------|-------|
| Income this month | `SUM(p.amount) WHERE p.paid_on BETWEEN :first AND :last` | `idx_payments_paid_on` |
| This / last month cards | `cycles WHERE period_month = ?` join tuitions, students, payment sums | `idx_cycles_period_month` |
| Unpaid list, overdue students | cycles left-joined to payment sums `HAVING paid < amount_due` | `idx_payments_cycle` |
| Auto-end sweep | active tuitions with latest cycle `cycle_end < today − 5` | `idx_tuitions_status` + `UNIQUE(tuition_id, period_month)` |
| Login lockout | `COUNT(*) WHERE ip_hash = ? AND attempted_at > ?` | `idx_login_attempts_ip` |

At this scale (about 10 students, about 50 cycles a year) every query is milliseconds. The indexes keep it that way after years of imported history.

## Deliberately left out

- **RLS / multi-tenancy:** single user, and D1 has no RLS. Auth is enforced in the Worker.
- **UUID primary keys:** IDs are only ever seen behind the login, so sequential integers leak nothing.
- **Soft deletes:** the only deletes are Undo, Mark unpaid and Remove imported data, and each is meant to be final. The JSON export is the backup.

## Backups

- In the app: Settings → Export JSON.
- From the command line: `npx wrangler d1 export tracktuition --remote --output backup.sql`.
