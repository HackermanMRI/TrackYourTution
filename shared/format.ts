/** Display formatting shared by the app and API messages. */
import { parseDate, parseMonth } from './dates';

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** '2026-11' → 'November' */
export const monthName = (m: string) => LONG[parseMonth(m).m - 1]!;
/** '2026-11' → 'Nov' */
export const shortMonth = (m: string) => SHORT[parseMonth(m).m - 1]!;
/** '2026-11' → 'November 2026' */
export const monthYear = (m: string) => `${monthName(m)} ${parseMonth(m).y}`;
/** '2026-11' → 'Nov 2026' */
export const shortMonthYear = (m: string) => `${shortMonth(m)} ${parseMonth(m).y}`;
/** '2026-12-14' → '14 Dec' */
export function formatDayMonth(d: string): string {
  const p = parseDate(d);
  return `${p.d} ${SHORT[p.m - 1]}`;
}
/** '2026-12-14' → '14 Dec 2026' */
export function formatFullDate(d: string): string {
  const p = parseDate(d);
  return `${p.d} ${SHORT[p.m - 1]} ${p.y}`;
}
/** 3000 → '3,000' (grouped in thousands, as in the plan's sketches). */
export const formatNumber = (n: number) => Math.round(n).toLocaleString('en-US');
/** 3000 → '৳3,000' */
export const formatMoney = (n: number, currency = '৳') =>
  `${n < 0 ? '−' : ''}${currency}${formatNumber(Math.abs(n))}`;
