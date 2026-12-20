/**
 * History CSV (PROJECT_PLAN §3.6). One row per tutoring period:
 *   name, class_range, gender, address, from_month, to_month, monthly_salary[, unpaid_months][, note]
 * Months are YYYY-MM (both included). unpaid_months: months separated by ';'.
 */
import { isValidMonth, monthRange } from './dates';
import { MAX_SALARY } from './schemas';

export const CSV_COLUMNS = [
  'name',
  'class_range',
  'gender',
  'address',
  'from_month',
  'to_month',
  'monthly_salary',
  'unpaid_months',
  'note',
] as const;

export interface HistoryRow {
  row: number;
  name: string;
  class_range: string | null;
  gender: 'male' | 'female';
  address: string | null;
  from_month: string;
  to_month: string;
  monthly_salary: number;
  unpaid_months: string[];
  note: string | null;
}

/** RFC 4180-style parser: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

export const studentKey = (name: string, address: string | null) =>
  `${name.trim().toLowerCase()}|${(address ?? '').trim().toLowerCase()}`;

/**
 * Validates every row. `currentMonth` is the Dhaka month now: a period must end before it.
 * Returns the parsed rows and per-row errors (row numbers count the header as row 1).
 */
export function validateHistory(
  text: string,
  currentMonth: string,
): { rows: HistoryRow[]; errors: { row: number; message: string }[] } {
  const table = parseCsv(text);
  const errors: { row: number; message: string }[] = [];
  const rows: HistoryRow[] = [];
  if (table.length === 0) return { rows, errors: [{ row: 0, message: 'The CSV is empty' }] };

  let start = 0;
  const first = table[0]!.map((h) => h.trim().toLowerCase());
  if (first[0] === 'name') start = 1;

  for (let i = start; i < table.length; i++) {
    const rowNo = i + 1;
    const f = table[i]!.map((x) => x.trim());
    const err = (message: string) => errors.push({ row: rowNo, message });
    if (f.length < 7) {
      err(`Expected at least 7 columns, found ${f.length}`);
      continue;
    }
    const [name, classRange, genderRaw, address, from, to, salaryRaw, unpaidRaw = '', note = ''] = f as [
      string, string, string, string, string, string, string, string?, string?,
    ];
    const before = errors.length;
    if (!name) err('Name is missing');
    else if (name.length > 80) err('Name is longer than 80 characters');
    const g = genderRaw.toLowerCase();
    const gender = g === 'male' || g === 'm' ? 'male' : g === 'female' || g === 'f' ? 'female' : null;
    if (!gender) err(`Unknown gender "${genderRaw}" (use Male or Female)`);
    if (classRange.length > 40) err('Class is longer than 40 characters');
    if (address.length > 200) err('Address is longer than 200 characters');
    if (!isValidMonth(from)) err(`Bad from month "${from}" (use YYYY-MM)`);
    if (!isValidMonth(to)) err(`Bad to month "${to}" (use YYYY-MM)`);
    if (isValidMonth(from) && isValidMonth(to)) {
      if (to < from) err('To month is before from month');
      if (to >= currentMonth) err('The period runs into the current month (history must end before it)');
    }
    const salary = Number(salaryRaw);
    if (!/^\d+$/.test(salaryRaw) || !Number.isInteger(salary) || salary > MAX_SALARY) {
      err(`Salary "${salaryRaw}" must be a whole number of taka`);
    }
    const unpaid = unpaidRaw
      .split(';')
      .map((m) => m.trim())
      .filter(Boolean);
    for (const m of unpaid) {
      if (!isValidMonth(m)) err(`Bad unpaid month "${m}"`);
      else if (isValidMonth(from) && isValidMonth(to) && (m < from || m > to)) err(`Unpaid month ${m} is outside ${from} – ${to}`);
    }
    if (note.length > 200) err('Note is longer than 200 characters');
    if (errors.length > before) continue;
    rows.push({
      row: rowNo,
      name,
      class_range: classRange || null,
      gender: gender!,
      address: address || null,
      from_month: from,
      to_month: to,
      monthly_salary: salary,
      unpaid_months: [...new Set(unpaid)],
      note: note || null,
    });
  }

  // Overlapping periods for the same student (name + address).
  const byStudent = new Map<string, HistoryRow[]>();
  for (const r of rows) {
    const k = studentKey(r.name, r.address);
    byStudent.set(k, [...(byStudent.get(k) ?? []), r]);
  }
  for (const list of byStudent.values()) {
    const sorted = [...list].sort((a, b) => a.from_month.localeCompare(b.from_month));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      if (cur.from_month <= prev.to_month) {
        errors.push({ row: cur.row, message: `Overlaps row ${prev.row} for ${cur.name} (${prev.from_month} – ${prev.to_month})` });
      }
    }
  }
  return { rows, errors: errors.sort((a, b) => a.row - b.row) };
}

export const monthsIn = (r: Pick<HistoryRow, 'from_month' | 'to_month'>) => monthRange(r.from_month, r.to_month);
