import { describe, expect, it } from 'vitest';
import {
  backfillCycles,
  canUndoEnd,
  cycleStatus,
  decisionInfo,
  halfOf,
  nextCycle,
  planCycle,
  proRate,
} from './billing';

describe('planCycle: cycles from the start day', () => {
  it('start on the 1st → whole month, due the 1st of next month', () => {
    expect(planCycle('2027-01-01', 1)).toEqual({
      period_month: '2027-01',
      cycle_start: '2027-01-01',
      cycle_end: '2027-01-31',
      due_date: '2027-02-01',
    });
  });
  it('start on the 4th → 4 Jan–3 Feb, due 4 Feb (plan rule 2)', () => {
    expect(planCycle('2027-01-04', 4)).toMatchObject({ cycle_end: '2027-02-03', due_date: '2027-02-04' });
  });
  it('start on the 14th → 14 Jan–13 Feb, labelled January', () => {
    expect(planCycle('2027-01-14', 14)).toMatchObject({
      period_month: '2027-01',
      cycle_end: '2027-02-13',
      due_date: '2027-02-14',
    });
  });
  it('start on the 31st → next cycle starts on the last day of February', () => {
    const jan = planCycle('2027-01-31', 31);
    expect(jan).toMatchObject({ cycle_end: '2027-02-27', due_date: '2027-02-28' });
    const feb = nextCycle(jan, 31);
    expect(feb).toMatchObject({ period_month: '2027-02', cycle_start: '2027-02-28', cycle_end: '2027-03-30' });
    const mar = nextCycle(feb, 31);
    expect(mar).toMatchObject({ cycle_start: '2027-03-31', cycle_end: '2027-04-29' });
  });
  it('leap year: anchor 30 lands on 29 Feb 2028', () => {
    const jan = planCycle('2028-01-30', 30);
    expect(jan).toMatchObject({ cycle_end: '2028-02-28', due_date: '2028-02-29' });
    expect(nextCycle(jan, 30)).toMatchObject({ cycle_start: '2028-02-29', cycle_end: '2028-03-29' });
  });
  it('December cycle crosses the year', () => {
    expect(planCycle('2026-12-14', 14)).toMatchObject({ period_month: '2026-12', cycle_end: '2027-01-13' });
  });
  it('consecutive cycles never overlap and never leave a gap', () => {
    let c = planCycle('2026-01-31', 31);
    for (let i = 0; i < 36; i++) {
      const n = nextCycle(c, 31);
      expect(n.cycle_start).toBe(c.due_date);
      expect(n.period_month > c.period_month).toBe(true);
      c = n;
    }
  });
});

describe('backfillCycles (D1)', () => {
  it('a start today or in the future gives one cycle', () => {
    expect(backfillCycles('2026-12-21', 21, '2026-12-21')).toHaveLength(1);
    expect(backfillCycles('2027-01-05', 5, '2026-12-21')).toHaveLength(1);
  });
  it('creates every cycle up to the one running today', () => {
    const cycles = backfillCycles('2026-09-14', 14, '2026-12-21');
    expect(cycles.map((c) => c.period_month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    expect(cycles.at(-1)).toMatchObject({ cycle_start: '2026-12-14', cycle_end: '2027-01-13' });
  });
  it('stops at the cycle that ends today', () => {
    const cycles = backfillCycles('2026-11-14', 14, '2026-12-13');
    expect(cycles).toHaveLength(1);
    expect(backfillCycles('2026-11-14', 14, '2026-12-14')).toHaveLength(2);
  });
});

describe('cycleStatus with the default 10-day grace window', () => {
  const cycle = { amount_due: 3000, due_date: '2026-12-14' };
  it('Upcoming the day before the due date', () => {
    expect(cycleStatus(cycle, 0, '2026-12-13')).toMatchObject({ status: 'upcoming', daysUntilDue: 1 });
  });
  it('Due on the due date', () => {
    expect(cycleStatus(cycle, 0, '2026-12-14')).toMatchObject({ status: 'due', graceDaysLeft: 10 });
  });
  it('still Due on due + 9 (the last grace day)', () => {
    expect(cycleStatus(cycle, 0, '2026-12-23')).toMatchObject({ status: 'due', graceDaysLeft: 1 });
  });
  it('Overdue on due + 10', () => {
    expect(cycleStatus(cycle, 0, '2026-12-24')).toMatchObject({ status: 'overdue', daysOverdue: 1 });
  });
  it('respects a changed grace window', () => {
    expect(cycleStatus(cycle, 0, '2026-12-16', 3).status).toBe('due');
    expect(cycleStatus(cycle, 0, '2026-12-17', 3).status).toBe('overdue');
  });
});

describe('cycleStatus: payments', () => {
  const cycle = { amount_due: 3000, due_date: '2026-12-14' };
  it('Partial keeps its due/overdue timing and the remainder', () => {
    expect(cycleStatus(cycle, 1000, '2026-12-15')).toMatchObject({ status: 'partial', timing: 'due', remaining: 2000 });
    expect(cycleStatus(cycle, 1000, '2027-01-30')).toMatchObject({ status: 'partial', timing: 'overdue' });
  });
  it('Paid when paid total reaches what is owed', () => {
    expect(cycleStatus(cycle, 3000, '2027-01-30')).toMatchObject({ status: 'paid', remaining: 0 });
    expect(cycleStatus(cycle, 3500, '2027-01-30').status).toBe('paid');
  });
  it('adjusted to ৳0 → Waived', () => {
    expect(cycleStatus({ amount_due: 0, due_date: '2026-12-14' }, 0, '2027-01-30')).toMatchObject({
      status: 'waived',
      remaining: 0,
    });
  });
});

describe('decisionInfo (Continue/End window)', () => {
  it('not awaiting while the cycle runs, including its last day', () => {
    expect(decisionInfo('2026-12-13', '2026-12-13').awaiting).toBe(false);
  });
  it('awaiting with 5 days to choose after the cycle ends', () => {
    expect(decisionInfo('2026-12-13', '2026-12-14')).toMatchObject({
      awaiting: true,
      deadline: '2026-12-18',
      daysLeft: 4,
      expired: false,
    });
    expect(decisionInfo('2026-12-13', '2026-12-18')).toMatchObject({ daysLeft: 0, expired: false });
  });
  it('expired the day after the deadline, whether opened on day 6 or day 60', () => {
    expect(decisionInfo('2026-12-13', '2026-12-19').expired).toBe(true);
    expect(decisionInfo('2026-12-13', '2027-02-11').expired).toBe(true);
  });
});

describe('proRate', () => {
  it('days taught (inclusive) ÷ days in the full cycle', () => {
    // 14 Dec – 13 Jan = 31 days; ending 23 Dec = 10 days taught
    expect(proRate(3100, '2026-12-14', '2027-01-13', '2026-12-23')).toBe(1000);
  });
  it('full cycle = full salary, first day = one day', () => {
    expect(proRate(3000, '2026-12-14', '2027-01-13', '2027-01-13')).toBe(3000);
    expect(proRate(3100, '2026-12-14', '2027-01-13', '2026-12-14')).toBe(100);
  });
  it('rounds to whole taka', () => {
    expect(Number.isInteger(proRate(2500, '2027-02-01', '2027-02-28', '2027-02-10'))).toBe(true);
  });
});

describe('canUndoEnd (D3)', () => {
  const partway = { end_reason: 'manual', end_mode: 'partway_amount', end_date: '2026-12-20' };
  it('partway end: until the end date passes', () => {
    expect(canUndoEnd(partway, '2026-12-20', '2026-12-20')).toBe(true);
    expect(canUndoEnd(partway, '2026-12-20', '2026-12-21')).toBe(false);
  });
  it('after a completed cycle: while the decision window is open', () => {
    const after = { end_reason: 'manual', end_mode: 'after_cycle', end_date: '2026-12-13' };
    expect(canUndoEnd(after, '2026-12-13', '2026-12-18')).toBe(true);
    expect(canUndoEnd(after, '2026-12-13', '2026-12-19')).toBe(false);
  });
  it('never for auto-ends or imports', () => {
    expect(canUndoEnd({ end_reason: 'auto', end_mode: null, end_date: '2026-12-13' }, '2026-12-13', '2026-12-13')).toBe(false);
    expect(canUndoEnd({ end_reason: 'import', end_mode: null, end_date: '2023-01-31' }, '2023-01-31', '2023-01-31')).toBe(false);
  });
});

it('halfOf rounds to whole taka', () => {
  expect(halfOf(3000)).toBe(1500);
  expect(halfOf(2525)).toBe(1263);
});
