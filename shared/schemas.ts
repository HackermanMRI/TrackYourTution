/**
 * Zod schemas shared by the React app (form validation) and the Worker (the real gate).
 * Every request body and path parameter is parsed with one of these at the API boundary.
 */
import { z } from 'zod';
import { isValidDate, isValidMonth } from './dates';

export const MAX_SALARY = 1_000_000;

export const dateStr = z.string().refine(isValidDate, 'Enter a real date (YYYY-MM-DD)');
export const monthStr = z.string().refine(isValidMonth, 'Enter a real month (YYYY-MM)');
export const money = z
  .number({ error: 'Enter an amount' })
  .int('Whole taka only')
  .min(0, 'Can’t be negative')
  .max(MAX_SALARY, 'That’s too large');
export const positiveMoney = money.min(1, 'Must be more than ৳0');
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .transform((s) => (s === '' ? null : s))
    .nullable()
    .optional();

export const idParam = z.coerce.number().int().positive();
export const gender = z.enum(['male', 'female']);
export const adjustReason = z.enum(['absent', 'exams', 'other']);
/** Random id from the client so a retried request is applied once. */
export const clientKey = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional();

export const loginBody = z.object({ password: z.string().min(1).max(200) });

export const studentDetails = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80, 'At most 80 characters'),
  gender,
  class_label: optText(40),
  address: optText(200),
});

export const newStudentBody = studentDetails.extend({
  start_date: dateStr,
  monthly_salary: money,
});

export const editStudentBody = studentDetails.partial();

export const readdBody = z.object({
  start_date: dateStr.optional(),
  monthly_salary: money,
});

export const endBody = z.discriminatedUnion('mode', [
  /** After a completed cycle: ends on the cycle's last day, nothing partial. */
  z.object({ mode: z.literal('after_cycle') }),
  /** Partway through the latest cycle (D2). */
  z.object({
    mode: z.literal('partway'),
    end_date: dateStr,
    take: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('amount'),
        amount: money,
        /** "Already received": also record it as a payment on the end date. */
        received: z.boolean(),
      }),
      z.object({ kind: z.literal('free') }),
    ]),
  }),
]);

export const salaryBody = z.object({ monthly_salary: money, from_month: monthStr });

export const cyclePatchBody = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('adjust'),
    kind: z.enum(['half', 'custom']),
    amount: money.optional(),
    reason: adjustReason,
    note: optText(200),
  }),
  z.object({ action: z.literal('reset') }),
  z.object({ action: z.literal('note'), note: optText(200) }),
]);

export const paymentBody = z.object({
  /** Defaults to what's still owed. Less than that = a partial payment. */
  amount: positiveMoney.optional(),
  /** Defaults to today in Dhaka. */
  paid_on: dateStr.optional(),
  note: optText(200),
  client_key: clientKey,
});

export const paymentBatchBody = z.object({
  cycle_ids: z.array(idParam).min(1).max(60),
  paid_on: dateStr.optional(),
  client_key: clientKey,
});

export const settingsBody = z.object({
  grace_days: z.number().int().min(1).max(60).optional(),
  currency: z.string().trim().min(1).max(4).optional(),
});

export const changePasswordBody = z.object({
  current: z.string().min(1).max(200),
  next: z.string().min(10, 'Use at least 10 characters').max(200),
});

export const importBody = z.object({ csv: z.string().min(1).max(1_000_000) });

export type NewStudentInput = z.infer<typeof newStudentBody>;
export type EndInput = z.infer<typeof endBody>;
export type CyclePatchInput = z.infer<typeof cyclePatchBody>;
export type PaymentInput = z.infer<typeof paymentBody>;
