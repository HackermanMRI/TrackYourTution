-- TrackYourTution · initial schema (Cloudflare D1 / SQLite)
-- Money is integer taka. Dates are Asia/Dhaka calendar dates 'YYYY-MM-DD'; months are 'YYYY-MM'.
-- D1 enforces foreign keys, so ON DELETE CASCADE is what makes "Remove imported data" clean.

CREATE TABLE students (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  gender      TEXT    NOT NULL CHECK (gender IN ('male', 'female')),
  class_label TEXT    CHECK (class_label IS NULL OR length(class_label) <= 40),
  address     TEXT    CHECK (address IS NULL OR length(address) <= 200),
  created_at  TEXT    NOT NULL
);

-- One row per enrollment. A returning ("old") student gets a new row.
CREATE TABLE tuitions (
  id             INTEGER PRIMARY KEY,
  student_id     INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  start_date     TEXT    NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  anchor_day     INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  monthly_salary INTEGER NOT NULL CHECK (monthly_salary >= 0),
  status         TEXT    NOT NULL CHECK (status IN ('active', 'ended')),
  end_date       TEXT    CHECK (end_date IS NULL OR end_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  end_reason     TEXT    CHECK (end_reason IN ('manual', 'auto', 'import')),
  -- how a manual end was made: after a completed cycle, or partway (amount taken / let go free)
  end_mode       TEXT    CHECK (end_mode IN ('after_cycle', 'partway_amount', 'partway_free')),
  source         TEXT    NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'import')),
  created_at     TEXT    NOT NULL,
  CHECK ((status = 'active' AND end_date IS NULL AND end_reason IS NULL)
      OR (status = 'ended'  AND end_date IS NOT NULL AND end_reason IS NOT NULL)),
  CHECK (end_date IS NULL OR end_date >= start_date)
);

-- Append-only history. `data` is JSON with whatever is needed to undo the event
-- (e.g. an end partway stores the cycle's previous end, due date and amount).
CREATE TABLE tuition_events (
  id             INTEGER PRIMARY KEY,
  tuition_id     INTEGER NOT NULL REFERENCES tuitions (id) ON DELETE CASCADE,
  type           TEXT    NOT NULL CHECK (type IN ('start', 'continue', 'end', 'end_undo', 'salary_change', 'import')),
  effective_date TEXT    NOT NULL,
  amount         INTEGER,
  note           TEXT,
  data           TEXT    CHECK (data IS NULL OR json_valid(data)),
  created_at     TEXT    NOT NULL
);

-- One billing cycle = one month's salary for one tuition.
CREATE TABLE cycles (
  id            INTEGER PRIMARY KEY,
  tuition_id    INTEGER NOT NULL REFERENCES tuitions (id) ON DELETE CASCADE,
  period_month  TEXT    NOT NULL CHECK (period_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  cycle_start   TEXT    NOT NULL,
  cycle_end     TEXT    NOT NULL,
  due_date      TEXT    NOT NULL,
  base_amount   INTEGER NOT NULL CHECK (base_amount >= 0),
  amount_due    INTEGER NOT NULL CHECK (amount_due >= 0),
  adjust_reason TEXT    CHECK (adjust_reason IN ('absent', 'exams', 'other')),
  adjust_note   TEXT    CHECK (adjust_note IS NULL OR length(adjust_note) <= 200),
  note          TEXT    CHECK (note IS NULL OR length(note) <= 200),
  UNIQUE (tuition_id, period_month),
  CHECK (cycle_end >= cycle_start),
  CHECK (due_date > cycle_end)
);

-- One row per amount received. A cycle can have several (partial payments).
CREATE TABLE payments (
  id         INTEGER PRIMARY KEY,
  cycle_id   INTEGER NOT NULL REFERENCES cycles (id) ON DELETE CASCADE,
  amount     INTEGER NOT NULL CHECK (amount > 0),
  paid_on    TEXT    NOT NULL CHECK (paid_on GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  note       TEXT    CHECK (note IS NULL OR length(note) <= 200),
  -- random id sent by the client; a retried request with the same key is a no-op
  client_key TEXT    UNIQUE,
  created_at TEXT    NOT NULL
);

-- Only the SHA-256 of the session token is stored.
CREATE TABLE sessions (
  id_hash    TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT
);

CREATE TABLE login_attempts (
  id           INTEGER PRIMARY KEY,
  ip_hash      TEXT NOT NULL,
  attempted_at TEXT NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX idx_tuitions_student      ON tuitions (student_id);
CREATE INDEX idx_tuitions_status       ON tuitions (status);
CREATE INDEX idx_tuition_events_tuition ON tuition_events (tuition_id);
CREATE INDEX idx_cycles_period_month   ON cycles (period_month);
-- (tuition_id, period_month) is already indexed by the UNIQUE constraint
CREATE INDEX idx_payments_cycle        ON payments (cycle_id);
CREATE INDEX idx_payments_paid_on      ON payments (paid_on);
CREATE INDEX idx_sessions_expires      ON sessions (expires_at);
CREATE INDEX idx_login_attempts_ip     ON login_attempts (ip_hash, attempted_at);

INSERT INTO settings (key, value) VALUES
  ('grace_days', '10'),
  ('currency', '৳');
