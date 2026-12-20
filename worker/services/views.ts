/** Read models: dashboard, month roster, old students, unpaid list and lifetime summary. */
import type {
  CycleView,
  Dashboard,
  Lifetime,
  MonthView,
  OldStudent,
  OverdueStudent,
  RosterRow,
  StatusUpdate,
  StudentDetail,
  StudentsView,
} from '../../shared/api-types';
import { canUndoEnd, decisionInfo, STATUS_ORDER } from '../../shared/billing';
import {
  addDays,
  addMonths,
  diffDays,
  firstDayOf,
  lastDayOf,
  monthOf,
  monthRange,
} from '../../shared/dates';
import { notFound } from '../lib/errors';
import { badgeCounts, getSettings, loadCycles, sweepAutoEnd } from './data';

const byStatusThenName = (a: CycleView, b: CycleView) =>
  STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
  a.due_date.localeCompare(b.due_date) ||
  a.name.localeCompare(b.name);

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

async function awaitingTuitions(db: D1Database, today: string) {
  const { results } = await db
    .prepare(
      `SELECT t.id AS tuition_id, t.student_id, s.name, c.id AS cycle_id, c.period_month, c.cycle_end
       FROM tuitions t
       JOIN students s ON s.id = t.student_id
       JOIN cycles c ON c.tuition_id = t.id
        AND c.period_month = (SELECT MAX(period_month) FROM cycles WHERE tuition_id = t.id)
       WHERE t.status = 'active' AND c.cycle_end < ?
       ORDER BY c.cycle_end, s.name`,
    )
    .bind(today)
    .all<{ tuition_id: number; student_id: number; name: string; cycle_id: number; period_month: string; cycle_end: string }>();
  return results;
}

export async function buildDashboard(db: D1Database, today: string): Promise<Dashboard> {
  const autoEnded = await sweepAutoEnd(db, today);
  const { graceDays, currency } = await getSettings(db);
  const month = monthOf(today);
  const prevMonth = addMonths(month, -1);

  const [thisRows, lastRows, unpaid, awaiting, income, byStudentRows, studentCount] = await Promise.all([
    loadCycles(db, 'byMonth', [month], today, graceDays, 's.name'),
    loadCycles(db, 'byMonth', [prevMonth], today, graceDays),
    loadCycles(db, 'unpaid', [], today, graceDays),
    awaitingTuitions(db, today),
    db
      .prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE paid_on BETWEEN ? AND ?')
      .bind(firstDayOf(month), lastDayOf(month))
      .first<{ total: number }>(),
    db
      .prepare(
        `SELECT t.student_id, SUM(p.amount) AS total
         FROM payments p JOIN cycles c ON c.id = p.cycle_id JOIN tuitions t ON t.id = c.tuition_id
         WHERE p.paid_on BETWEEN ? AND ? GROUP BY t.student_id`,
      )
      .bind(firstDayOf(month), lastDayOf(month))
      .all<{ student_id: number; total: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM students').first<{ n: number }>(),
  ]);

  const statusUpdates: StatusUpdate[] = awaiting.map((a) => {
    const d = decisionInfo(a.cycle_end, today);
    return {
      tuition_id: a.tuition_id,
      student_id: a.student_id,
      name: a.name,
      period_month: a.period_month,
      cycle_end: a.cycle_end,
      deadline: d.deadline,
      daysLeft: d.daysLeft,
    };
  });

  // Overdue students: one row per student with at least one overdue month (any month).
  const overdueMap = new Map<number, OverdueStudent>();
  for (const c of unpaid) {
    if (c.timing !== 'overdue') continue;
    const o = overdueMap.get(c.student_id) ?? {
      student_id: c.student_id,
      name: c.name,
      gender: c.gender,
      months: [],
      count: 0,
      total: 0,
      cycle_ids: [],
    };
    o.months.push(c.period_month);
    o.count += 1;
    o.total += c.remaining;
    o.cycle_ids.push(c.id);
    overdueMap.set(c.student_id, o);
  }
  const overdue = [...overdueMap.values()]
    .map((o) => ({ ...o, months: [...o.months].sort() }))
    .sort((a, b) => b.count - a.count || b.total - a.total || a.name.localeCompare(b.name));

  const lastSorted = [...lastRows].sort(byStatusThenName);
  const allLastSettled = lastRows.length > 0 && lastRows.every((c) => c.status === 'paid' || c.status === 'waived');

  return {
    today,
    month,
    prevMonth,
    graceDays,
    currency,
    income: {
      thisMonth: income?.total ?? 0,
      leftToCollect: sum(unpaid.filter((c) => c.period_month <= prevMonth).map((c) => c.remaining)),
      byStudent: Object.fromEntries(byStudentRows.results.map((r) => [String(r.student_id), r.total])),
    },
    statusUpdates,
    overdue,
    thisMonth: { rows: thisRows, expected: sum(thisRows.map((c) => c.amount_due)) },
    lastMonth: {
      rows: lastSorted,
      expected: sum(lastRows.map((c) => c.amount_due)),
      collected: sum(lastRows.map((c) => Math.min(c.paid, c.amount_due))),
      remaining: sum(lastRows.map((c) => c.remaining)),
    },
    badges: { students: statusUpdates.length, salary: overdue.length },
    mood: overdue.length > 0 ? 'overdue' : allLastSettled ? 'paid' : 'calm',
    hasStudents: (studentCount?.n ?? 0) > 0,
    autoEnded,
  };
}

interface TuitionInfo {
  id: number;
  student_id: number;
  status: 'active' | 'ended';
  end_date: string | null;
  end_reason: string | null;
  end_mode: string | null;
  monthly_salary: number;
  start_date: string;
  address: string | null;
  latest_period: string;
  latest_start: string;
  latest_end: string;
  latest_due: number;
  latest_paid: number;
}

async function tuitionInfo(db: D1Database, ids: number[]): Promise<Map<number, TuitionInfo>> {
  if (ids.length === 0) return new Map();
  const { results } = await db
    .prepare(
      `SELECT t.id, t.student_id, t.status, t.end_date, t.end_reason, t.end_mode, t.monthly_salary,
              t.start_date, s.address,
              c.period_month AS latest_period, c.cycle_start AS latest_start, c.cycle_end AS latest_end,
              c.amount_due AS latest_due,
              COALESCE((SELECT SUM(amount) FROM payments WHERE cycle_id = c.id), 0) AS latest_paid
       FROM tuitions t
       JOIN students s ON s.id = t.student_id
       JOIN cycles c ON c.tuition_id = t.id
        AND c.period_month = (SELECT MAX(period_month) FROM cycles WHERE tuition_id = t.id)
       WHERE t.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all<TuitionInfo>();
  return new Map(results.map((r) => [r.id, r]));
}

export async function buildMonth(db: D1Database, month: string, today: string): Promise<MonthView> {
  const autoEnded = await sweepAutoEnd(db, today);
  const { graceDays } = await getSettings(db);
  const currentMonth = monthOf(today);
  const isCurrent = month === currentMonth;

  const cycles = (await loadCycles(db, 'byMonth', [month], today, graceDays)).sort(byStatusThenName);
  const rosterCycles: CycleView[] = [...cycles];
  if (isCurrent) {
    // Students waiting for Continue/End belong to the running month's list.
    const awaiting = await awaitingTuitions(db, today);
    const have = new Set(cycles.map((c) => c.tuition_id));
    const extraIds = awaiting.filter((a) => !have.has(a.tuition_id)).map((a) => a.cycle_id);
    if (extraIds.length) {
      rosterCycles.push(...(await loadCycles(db, 'byIds', [JSON.stringify(extraIds)], today, graceDays)));
    }
  }
  const info = await tuitionInfo(db, [...new Set(rosterCycles.map((c) => c.tuition_id))]);

  const rows: RosterRow[] = [];
  for (const c of rosterCycles) {
    const t = info.get(c.tuition_id);
    if (!t) continue;
    const isLatest = t.latest_period === c.period_month;
    let state: RosterRow['state'];
    let decision: RosterRow['decision'] = null;
    if (t.status === 'ended') {
      state = t.end_date && t.end_date >= today ? 'ending' : 'ended';
      // the running month's list only keeps students whose end date hasn't passed
      if (isCurrent && state === 'ended') continue;
    } else if (!isLatest) {
      state = 'past';
    } else {
      const d = decisionInfo(c.cycle_end, today);
      state = d.awaiting ? 'awaiting' : 'running';
      if (d.awaiting) decision = { deadline: d.deadline, daysLeft: d.daysLeft, nextMonth: addMonths(c.period_month, 1) };
    }
    rows.push({
      tuition_id: t.id,
      student_id: t.student_id,
      name: c.name,
      gender: c.gender,
      class_label: c.class_label,
      address: t.address,
      monthly_salary: t.monthly_salary,
      start_date: t.start_date,
      state,
      cycle: c,
      decision,
      end:
        t.status === 'ended' && t.end_date && t.end_reason
          ? {
              end_date: t.end_date,
              end_mode: t.end_mode,
              end_reason: t.end_reason,
              canUndo: canUndoEnd(t, t.latest_end, today),
            }
          : null,
      latest:
        state === 'running' || state === 'awaiting'
          ? { cycle_start: t.latest_start, cycle_end: t.latest_end, amount_due: t.latest_due, paid: t.latest_paid }
          : null,
    });
  }
  // awaiting first (they need you), then by name
  const rank = { awaiting: 0, ending: 1, running: 2, past: 3, ended: 4 } as const;
  rows.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));

  const daysToMonthEnd = diffDays(today, lastDayOf(currentMonth));
  const nextMonthSoon = addDays(firstDayOf(addMonths(currentMonth, 1)), 4);
  const badges = await badgeCounts(db, today, graceDays);

  return {
    month,
    today,
    rows,
    counts: {
      all: rows.length,
      male: rows.filter((r) => r.gender === 'male').length,
      female: rows.filter((r) => r.gender === 'female').length,
    },
    planNextMonth: {
      show: isCurrent && daysToMonthEnd >= 0 && daysToMonthEnd < 5,
      soonCount: rows.filter((r) => r.state === 'running' && r.cycle.cycle_end <= nextMonthSoon).length,
    },
    cycles,
    totals: {
      expected: sum(cycles.map((c) => c.amount_due)),
      collected: sum(cycles.map((c) => Math.min(c.paid, c.amount_due))),
      remaining: sum(cycles.map((c) => c.remaining)),
    },
    autoEnded,
    badges,
  };
}

export async function buildUnpaid(db: D1Database, today: string) {
  const { graceDays } = await getSettings(db);
  const cycles = await loadCycles(db, 'unpaid', [], today, graceDays, 'c.due_date, s.name');
  return { cycles, total: sum(cycles.map((c) => c.remaining)), badges: await badgeCounts(db, today, graceDays) };
}

export async function buildStudents(db: D1Database, today: string): Promise<StudentsView> {
  const autoEnded = await sweepAutoEnd(db, today);
  const { results } = await db
    .prepare(
      `SELECT s.id AS student_id, s.name, s.gender, s.class_label, s.address,
              t.id AS last_tuition_id, t.monthly_salary AS last_salary, t.end_date AS ended_on,
              t.end_reason, t.end_mode, t.status,
              (SELECT MAX(cycle_end) FROM cycles WHERE tuition_id = t.id) AS last_cycle_end
       FROM students s
       JOIN tuitions t ON t.id = (SELECT id FROM tuitions WHERE student_id = s.id ORDER BY start_date DESC, id DESC LIMIT 1)
       ORDER BY t.end_date DESC, s.name`,
    )
    .all<
      Omit<OldStudent, 'canUndoEnd'> & { status: string; end_mode: string | null; last_cycle_end: string | null }
    >();
  const old: OldStudent[] = results
    .filter((r) => r.status === 'ended')
    .map((r) => ({
      student_id: r.student_id,
      name: r.name,
      gender: r.gender,
      class_label: r.class_label,
      address: r.address,
      last_salary: r.last_salary,
      ended_on: r.ended_on,
      end_reason: r.end_reason,
      last_tuition_id: r.last_tuition_id,
      canUndoEnd: canUndoEnd(
        { end_reason: r.end_reason, end_mode: r.end_mode, end_date: r.ended_on },
        r.last_cycle_end ?? r.ended_on,
        today,
      ),
    }));
  return { active: results.length - old.length, old, autoEnded };
}

export async function buildLifetime(db: D1Database, today: string): Promise<Lifetime> {
  const { graceDays } = await getSettings(db);
  const [total, students, perStudent, months, unpaid, tuitions, imported] = await Promise.all([
    db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM payments').first<{ n: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS total, SUM(gender = 'male') AS male, SUM(gender = 'female') AS female FROM students`,
      )
      .first<{ total: number; male: number | null; female: number | null }>(),
    db
      .prepare(
        `SELECT s.id AS student_id, s.name, s.gender, COALESCE(SUM(p.amount), 0) AS total
         FROM students s
         LEFT JOIN tuitions t ON t.student_id = s.id
         LEFT JOIN cycles c ON c.tuition_id = t.id
         LEFT JOIN payments p ON p.cycle_id = c.id
         GROUP BY s.id ORDER BY total DESC, s.name`,
      )
      .all<{ student_id: number; name: string; gender: 'male' | 'female'; total: number }>(),
    db
      .prepare(
        `SELECT c.period_month AS month, SUM(p.amount) AS total
         FROM payments p JOIN cycles c ON c.id = p.cycle_id GROUP BY c.period_month ORDER BY c.period_month`,
      )
      .all<{ month: string; total: number }>(),
    loadCycles(db, 'unpaid', [], today, graceDays),
    db
      .prepare(
        `SELECT s.name, t.start_date, t.end_date, t.status FROM tuitions t JOIN students s ON s.id = t.student_id`,
      )
      .all<{ name: string; start_date: string; end_date: string | null; status: string }>(),
    db
      .prepare(
        `SELECT MIN(c.period_month) AS m FROM cycles c JOIN tuitions t ON t.id = c.tuition_id WHERE t.source = 'import'`,
      )
      .first<{ m: string | null }>(),
  ]);

  const monthTotals = months.results;
  const best = monthTotals.reduce<{ month: string; total: number } | null>(
    (b, m) => (m.total > 0 && (!b || m.total > b.total) ? m : b),
    null,
  );
  const current = monthOf(today);
  const byMonth = new Map(monthTotals.map((m) => [m.month, m.total]));
  const last12 = monthRange(addMonths(current, -11), current).map((m) => ({ month: m, total: byMonth.get(m) ?? 0 }));
  const earningMonths = monthTotals.filter((m) => m.total > 0).length;

  let longest: Lifetime['longest'] = null;
  for (const t of tuitions.results) {
    const end = t.status === 'active' || !t.end_date || t.end_date > today ? today : t.end_date;
    const days = Math.max(0, diffDays(t.start_date, end) + 1);
    if (!longest || days > longest.days) {
      longest = { name: t.name, days, months: Math.max(1, Math.round(days / 30.44)), active: t.status === 'active' };
    }
  }

  return {
    total: total?.n ?? 0,
    students: { total: students?.total ?? 0, male: students?.male ?? 0, female: students?.female ?? 0 },
    perStudent: perStudent.results,
    bestMonth: best,
    months: last12,
    outstanding: sum(unpaid.filter((c) => c.due_date <= today).map((c) => c.remaining)),
    averageMonthly: earningMonths ? Math.round((total?.n ?? 0) / earningMonths) : 0,
    longest,
    importedFrom: imported?.m ?? null,
  };
}

/** One student with every tuition period and cycle (detail sheet). */
export async function buildStudentDetail(db: D1Database, studentId: number, today: string): Promise<StudentDetail> {
  const student = await db
    .prepare('SELECT id, name, gender, class_label, address FROM students WHERE id = ?')
    .bind(studentId)
    .first<StudentDetail['student']>();
  if (!student) throw notFound('Student');
  const { graceDays } = await getSettings(db);
  const { results: tuitions } = await db
    .prepare(
      `SELECT id, start_date, monthly_salary, status, end_date, end_reason, source
       FROM tuitions WHERE student_id = ? ORDER BY start_date DESC, id DESC`,
    )
    .bind(studentId)
    .all<StudentDetail['tuitions'][number]>();
  const cycles = await loadCycles(db, 'byStudent', [studentId], today, graceDays, 'c.cycle_start DESC, c.id DESC');
  return {
    student,
    tuitions,
    cycles,
    totals: {
      paid: sum(cycles.map((c) => c.paid)),
      outstanding: sum(cycles.map((c) => c.remaining)),
      months: cycles.length,
    },
  };
}
