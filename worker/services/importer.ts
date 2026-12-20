/** History import: preview, single-batch commit, and "Remove imported data". */
import type { ImportPreview } from '../../shared/api-types';
import { monthsIn, studentKey, validateHistory, type HistoryRow } from '../../shared/csv';
import { addMonths, firstDayOf, lastDayOf, monthOf } from '../../shared/dates';
import { nowIso } from '../lib/clock';
import { badRequest } from '../lib/errors';

interface Existing {
  id: number;
  key: string;
  periods: { from: string; to: string }[];
}

async function existingStudents(db: D1Database, today: string): Promise<Map<string, Existing>> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.name, s.address, t.start_date, t.end_date
       FROM students s LEFT JOIN tuitions t ON t.student_id = s.id`,
    )
    .all<{ id: number; name: string; address: string | null; start_date: string | null; end_date: string | null }>();
  const map = new Map<string, Existing>();
  for (const r of results) {
    const key = studentKey(r.name, r.address);
    const e = map.get(key) ?? { id: r.id, key, periods: [] };
    if (r.start_date) e.periods.push({ from: monthOf(r.start_date), to: monthOf(r.end_date ?? today) });
    map.set(key, e);
  }
  return map;
}

async function analyse(db: D1Database, csv: string, today: string) {
  const { rows, errors } = validateHistory(csv, monthOf(today));
  const existing = await existingStudents(db, today);
  // Periods must not overlap tuitions already in the tracker for the same student.
  for (const r of rows) {
    const e = existing.get(studentKey(r.name, r.address));
    const clash = e?.periods.find((p) => r.from_month <= p.to && p.from <= r.to_month);
    if (clash) {
      errors.push({
        row: r.row,
        message: `${r.name} already has a tuition covering ${clash.from} – ${clash.to}`,
      });
    }
  }
  const bad = new Set(errors.map((e) => e.row));
  const good = rows.filter((r) => !bad.has(r.row));
  return { rows: good, errors: errors.sort((a, b) => a.row - b.row), existing };
}

export async function previewImport(db: D1Database, csv: string, today: string): Promise<ImportPreview> {
  const { rows, errors, existing } = await analyse(db, csv, today);
  const keys = new Set(rows.map((r) => studentKey(r.name, r.address)));
  let months = 0;
  let unpaid = 0;
  let income = 0;
  for (const r of rows) {
    const n = monthsIn(r).length;
    months += n;
    unpaid += r.unpaid_months.length;
    income += (n - r.unpaid_months.length) * r.monthly_salary;
  }
  return {
    ok: errors.length === 0 && rows.length > 0,
    students: keys.size,
    newStudents: [...keys].filter((k) => !existing.has(k)).length,
    periods: rows.length,
    months,
    unpaidMonths: unpaid,
    income,
    from: rows.length ? rows.map((r) => r.from_month).sort()[0]! : null,
    errors,
  };
}

/**
 * Creates one student per unique name + address (reusing a matching existing student), one ended
 * tuition per row (source='import'), one cycle per month and one full payment per paid month
 * (paid on the 1st of the following month). Everything is one D1 batch: all or nothing.
 */
export async function commitImport(db: D1Database, csv: string, today: string) {
  const { rows, errors, existing } = await analyse(db, csv, today);
  if (errors.length) throw badRequest('Fix the rows with errors first', { errors });
  if (rows.length === 0) throw badRequest('Nothing to import');

  const max = await db
    .prepare(
      `SELECT (SELECT COALESCE(MAX(id), 0) FROM students) AS s, (SELECT COALESCE(MAX(id), 0) FROM tuitions) AS t,
              (SELECT COALESCE(MAX(id), 0) FROM cycles) AS c, (SELECT COALESCE(MAX(id), 0) FROM payments) AS p`,
    )
    .first<{ s: number; t: number; c: number; p: number }>();
  let sid = max?.s ?? 0;
  let tid = max?.t ?? 0;
  let cid = max?.c ?? 0;
  let pid = max?.p ?? 0;
  const now = nowIso();

  const students: unknown[][] = [];
  const tuitions: unknown[][] = [];
  const events: unknown[][] = [];
  const cycles: unknown[][] = [];
  const payments: unknown[][] = [];
  const studentIds = new Map<string, number>();

  for (const r of rows as HistoryRow[]) {
    const key = studentKey(r.name, r.address);
    let studentId = studentIds.get(key) ?? existing.get(key)?.id;
    if (!studentId) {
      studentId = ++sid;
      students.push([studentId, r.name, r.gender, r.class_range, r.address, now]);
    }
    studentIds.set(key, studentId);

    const tuitionId = ++tid;
    const start = firstDayOf(r.from_month);
    const end = lastDayOf(r.to_month);
    tuitions.push([tuitionId, studentId, start, 1, r.monthly_salary, end, now]);
    events.push([tuitionId, start, r.monthly_salary, r.note, now]);
    const unpaid = new Set(r.unpaid_months);
    for (const m of monthsIn(r)) {
      const cycleId = ++cid;
      const next = firstDayOf(addMonths(m, 1));
      cycles.push([cycleId, tuitionId, m, firstDayOf(m), lastDayOf(m), next, r.monthly_salary]);
      if (!unpaid.has(m) && r.monthly_salary > 0) payments.push([++pid, cycleId, r.monthly_salary, next, now]);
    }
  }

  const j = (path: number) => `json_extract(value, '$[${path}]')`;
  const stmts = [];
  if (students.length) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO students (id, name, gender, class_label, address, created_at)
           SELECT ${[0, 1, 2, 3, 4, 5].map(j).join(', ')} FROM json_each(?)`,
        )
        .bind(JSON.stringify(students)),
    );
  }
  stmts.push(
    db
      .prepare(
        `INSERT INTO tuitions (id, student_id, start_date, anchor_day, monthly_salary, status, end_date, end_reason, source, created_at)
         SELECT ${j(0)}, ${j(1)}, ${j(2)}, ${j(3)}, ${j(4)}, 'ended', ${j(5)}, 'import', 'import', ${j(6)} FROM json_each(?)`,
      )
      .bind(JSON.stringify(tuitions)),
    db
      .prepare(
        `INSERT INTO tuition_events (tuition_id, type, effective_date, amount, note, created_at)
         SELECT ${j(0)}, 'import', ${j(1)}, ${j(2)}, ${j(3)}, ${j(4)} FROM json_each(?)`,
      )
      .bind(JSON.stringify(events)),
    db
      .prepare(
        `INSERT INTO cycles (id, tuition_id, period_month, cycle_start, cycle_end, due_date, base_amount, amount_due)
         SELECT ${j(0)}, ${j(1)}, ${j(2)}, ${j(3)}, ${j(4)}, ${j(5)}, ${j(6)}, ${j(6)} FROM json_each(?)`,
      )
      .bind(JSON.stringify(cycles)),
  );
  if (payments.length) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO payments (id, cycle_id, amount, paid_on, note, created_at)
           SELECT ${j(0)}, ${j(1)}, ${j(2)}, ${j(3)}, 'imported', ${j(4)} FROM json_each(?)`,
        )
        .bind(JSON.stringify(payments)),
    );
  }
  await db.batch(stmts);
  return { students: students.length, tuitions: tuitions.length, months: cycles.length, payments: payments.length };
}

export async function importedCounts(db: D1Database) {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM tuitions WHERE source = 'import') AS tuitions,
              (SELECT COUNT(*) FROM cycles c JOIN tuitions t ON t.id = c.tuition_id WHERE t.source = 'import') AS cycles,
              (SELECT COUNT(*) FROM payments p JOIN cycles c ON c.id = p.cycle_id JOIN tuitions t ON t.id = c.tuition_id
                 WHERE t.source = 'import') AS payments`,
    )
    .first<{ tuitions: number; cycles: number; payments: number }>();
  return { tuitions: row?.tuitions ?? 0, cycles: row?.cycles ?? 0, payments: row?.payments ?? 0 };
}

/** Deletes only imported tuitions (their cycles and payments cascade), then students left with none. */
export async function removeImported(db: D1Database) {
  const counts = await importedCounts(db);
  await db.batch([
    db.prepare("DELETE FROM tuitions WHERE source = 'import'"),
    db.prepare('DELETE FROM students WHERE NOT EXISTS (SELECT 1 FROM tuitions WHERE student_id = students.id)'),
  ]);
  return counts;
}
