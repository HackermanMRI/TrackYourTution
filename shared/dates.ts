/**
 * Asia/Dhaka calendar-date utilities.
 *
 * Every date in the app is a plain calendar date string `YYYY-MM-DD` in Dhaka time
 * (UTC+6, no daylight saving) and every month is `YYYY-MM`. Arithmetic is done on
 * UTC midnights so the machine's own time zone can never shift a date.
 */

export type DateStr = string; // 'YYYY-MM-DD'
export type MonthStr = string; // 'YYYY-MM'

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Today's date in Dhaka. `00:30` Dhaka on the 2nd is still the 1st in UTC; this returns the 2nd. */
export function todayDhaka(now: Date = new Date()): DateStr {
  return new Date(now.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** True for a real calendar date such as 2028-02-29 (false for 2027-02-29 or 2026-13-01). */
export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function isValidMonth(s: string): boolean {
  const m = MONTH_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  return y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12;
}

export function parseDate(s: DateStr): { y: number; m: number; d: number } {
  const match = DATE_RE.exec(s);
  if (!match) throw new Error(`Invalid date: ${s}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

export function parseMonth(s: MonthStr): { y: number; m: number } {
  const match = MONTH_RE.exec(s);
  if (!match) throw new Error(`Invalid month: ${s}`);
  return { y: Number(match[1]), m: Number(match[2]) };
}

export function makeDate(y: number, m: number, d: number): DateStr {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

export function makeMonth(y: number, m: number): MonthStr {
  return `${pad(y, 4)}-${pad(m)}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function toUtcMs(s: DateStr): number {
  const { y, m, d } = parseDate(s);
  return Date.UTC(y, m - 1, d);
}

function fromUtcMs(ms: number): DateStr {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(s: DateStr, n: number): DateStr {
  return fromUtcMs(toUtcMs(s) + n * DAY_MS);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: DateStr, b: DateStr): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

export function monthOf(s: DateStr): MonthStr {
  return s.slice(0, 7);
}

export function addMonths(month: MonthStr, n: number): MonthStr {
  const { y, m } = parseMonth(month);
  const idx = y * 12 + (m - 1) + n;
  return makeMonth(Math.floor(idx / 12), (idx % 12) + 1);
}

/** Months from `a` to `b` (positive when b is later). */
export function diffMonths(a: MonthStr, b: MonthStr): number {
  const pa = parseMonth(a);
  const pb = parseMonth(b);
  return (pb.y - pa.y) * 12 + (pb.m - pa.m);
}

export function firstDayOf(month: MonthStr): DateStr {
  return `${month}-01`;
}

export function lastDayOf(month: MonthStr): DateStr {
  const { y, m } = parseMonth(month);
  return makeDate(y, m, daysInMonth(y, m));
}

/**
 * The billing day `anchor` (1–31) in `month`. A month without that day uses its last day,
 * so an anchor of 31 gives 28 or 29 February.
 */
export function anchorDateIn(month: MonthStr, anchor: number): DateStr {
  const { y, m } = parseMonth(month);
  return makeDate(y, m, Math.min(anchor, daysInMonth(y, m)));
}

export function minDate(a: DateStr, b: DateStr): DateStr {
  return a <= b ? a : b;
}

export function maxDate(a: DateStr, b: DateStr): DateStr {
  return a >= b ? a : b;
}

/** Inclusive list of months from `from` to `to`. */
export function monthRange(from: MonthStr, to: MonthStr): MonthStr[] {
  const out: MonthStr[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
