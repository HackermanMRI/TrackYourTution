import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  anchorDateIn,
  daysInMonth,
  diffDays,
  diffMonths,
  isValidDate,
  isValidMonth,
  lastDayOf,
  monthRange,
  todayDhaka,
} from './dates';

describe('todayDhaka', () => {
  it('00:30 in Dhaka is still the previous day in UTC, but today in Dhaka', () => {
    // 2026-12-01T18:30Z = 2026-12-02 00:30 Dhaka
    expect(todayDhaka(new Date('2026-12-01T18:30:00Z'))).toBe('2026-12-02');
  });
  it('23:59 Dhaka stays on the same day', () => {
    expect(todayDhaka(new Date('2026-12-02T17:59:00Z'))).toBe('2026-12-02');
  });
  it('rolls the year over at Dhaka midnight', () => {
    expect(todayDhaka(new Date('2026-12-31T18:00:00Z'))).toBe('2027-01-01');
  });
});

describe('validation', () => {
  it('accepts real dates, including leap days', () => {
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2026-12-31')).toBe(true);
  });
  it('rejects impossible or malformed dates', () => {
    for (const s of ['2027-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '26-1-1', '2026-1-01', ''])
      expect(isValidDate(s)).toBe(false);
  });
  it('validates months', () => {
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-1')).toBe(false);
  });
});

describe('month maths', () => {
  it('knows month lengths and leap years', () => {
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(lastDayOf('2028-02')).toBe('2028-02-29');
  });
  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(diffDays('2026-12-14', '2027-01-13')).toBe(30);
  });
  it('adds and diffs months', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-05', -17)).toBe('2024-12');
    expect(diffMonths('2025-11', '2026-02')).toBe(3);
    expect(monthRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
  it('clamps an anchor of 29–31 to the month end', () => {
    expect(anchorDateIn('2027-02', 31)).toBe('2027-02-28');
    expect(anchorDateIn('2028-02', 30)).toBe('2028-02-29');
    expect(anchorDateIn('2026-04', 31)).toBe('2026-04-30');
    expect(anchorDateIn('2026-03', 31)).toBe('2026-03-31');
  });
});
