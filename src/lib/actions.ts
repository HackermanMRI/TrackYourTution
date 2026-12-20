/**
 * Every write the UI makes, in one place: calls the API, refreshes cached reads, and shows the
 * toast (with Undo where the plan asks for it). Pages handle the animation; this handles the data.
 * A new change replaces the toast, so Undo always undoes the newest change (older ones use
 * "Mark unpaid" / "Reset").
 */
import type { CycleView } from '../../shared/api-types';
import { monthName } from '../../shared/format';
import type { EndInput, NewStudentInput } from '../../shared/schemas';
import { toast, toastError } from '../ui/components/Toast';
import { ApiError, clientKey, del, patch, post } from './api';
import { invalidateAll } from './store';

export const possessive = (name: string) => (name.endsWith('s') ? `${name}’` : `${name}’s`);
const cycleLabel = (c: Pick<CycleView, 'name' | 'period_month'>) => `${possessive(c.name)} ${monthName(c.period_month)}`;

/** Called with the result of each change so Home's replay and the Salary ring can react. */
type Listener = (e: { kind: 'paid' | 'unpaid'; cycle: CycleView; amount: number }) => void;
const listeners = new Set<Listener>();
export const onPaymentChange = (l: Listener) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const emitPayment = (e: Parameters<Listener>[0]) => listeners.forEach((l) => l(e));

interface PayResult {
  payment_id: number | null;
  noop: boolean;
  cycle: CycleView;
}

/** Paid / Partial payment. Throws on failure after showing the red toast with Retry. */
export async function payCycle(
  cycle: CycleView,
  opts: { amount?: number; paid_on?: string; note?: string | null; retry?: () => void } = {},
): Promise<PayResult> {
  const key = clientKey();
  try {
    const res = await post<PayResult>(`/cycles/${cycle.id}/payments`, {
      amount: opts.amount,
      paid_on: opts.paid_on,
      note: opts.note ?? undefined,
      client_key: key,
    });
    invalidateAll();
    if (!res.noop && res.payment_id) {
      const amount = res.cycle.paid - cycle.paid;
      emitPayment({ kind: 'paid', cycle: res.cycle, amount });
      const partial = res.cycle.remaining > 0;
      const paymentId = res.payment_id;
      toast({
        message: partial
          ? `${cycleLabel(cycle)}: ৳${amount.toLocaleString('en-US')} received · ৳${res.cycle.remaining.toLocaleString('en-US')} left`
          : `${cycleLabel(cycle)} marked paid. Undo available`,
        tone: 'success',
        action: { label: 'Undo', onClick: () => void undoPayment(paymentId, res.cycle, amount) },
      });
    }
    return res;
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 400 && Object.keys(e.fields).length)) {
      toastError(`Couldn’t save ${possessive(cycle.name)} payment`, opts.retry);
    }
    throw e;
  }
}

export async function undoPayment(paymentId: number, cycle: CycleView, amount: number) {
  try {
    const res = await del<{ cycle: CycleView }>(`/payments/${paymentId}`);
    invalidateAll();
    emitPayment({ kind: 'unpaid', cycle: res.cycle, amount });
    toast({ message: `Undone: ${cycleLabel(cycle)} is unpaid again` });
  } catch {
    toastError('Couldn’t undo that payment', () => void undoPayment(paymentId, cycle, amount));
  }
}

/** Mark unpaid: removes every payment of the cycle (any time, not just within 5 s). */
export async function markUnpaid(cycle: CycleView) {
  try {
    const res = await del<{ deleted: number; cycle: CycleView }>(`/cycles/${cycle.id}/payments`);
    invalidateAll();
    emitPayment({ kind: 'unpaid', cycle: res.cycle, amount: cycle.paid });
    toast({ message: `${cycleLabel(cycle)} marked unpaid` });
    return res.cycle;
  } catch (e) {
    toastError(`Couldn’t mark ${possessive(cycle.name)} month unpaid`, () => void markUnpaid(cycle));
    throw e;
  }
}

/** "Mark 3 paid" for one student. */
export async function payBatch(cycles: CycleView[]) {
  try {
    const res = await post<{ paid: number; payment_ids: number[] }>('/payments/batch', {
      cycle_ids: cycles.map((c) => c.id),
      client_key: clientKey(),
    });
    invalidateAll();
    const name = cycles[0]?.name ?? '';
    for (const c of cycles) emitPayment({ kind: 'paid', cycle: { ...c, paid: c.amount_due, remaining: 0, status: 'paid' }, amount: c.remaining });
    toast({
      message: `${res.paid} ${res.paid === 1 ? 'month' : 'months'} of ${name} marked paid`,
      tone: 'success',
      action: {
        label: 'Undo',
        onClick: async () => {
          try {
            for (const id of res.payment_ids) await del(`/payments/${id}`);
            invalidateAll();
            for (const c of cycles) emitPayment({ kind: 'unpaid', cycle: c, amount: c.remaining });
            toast({ message: `Undone: ${name}’s months are unpaid again` });
          } catch {
            toastError('Couldn’t undo those payments');
          }
        },
      },
    });
    return res;
  } catch (e) {
    toastError(`Couldn’t save ${possessive(cycles[0]?.name ?? '')} payments`);
    throw e;
  }
}

export async function adjustCycle(
  cycle: CycleView,
  body: { kind: 'half' | 'custom'; amount?: number; reason: 'absent' | 'exams' | 'other'; note?: string | null },
) {
  const prev = { amount: cycle.amount_due, reason: cycle.adjust_reason, note: cycle.adjust_note };
  const res = await patch<{ cycle: CycleView }>(`/cycles/${cycle.id}`, { action: 'adjust', ...body });
  invalidateAll();
  const undo = async () => {
    try {
      if (!prev.reason) await patch(`/cycles/${cycle.id}`, { action: 'reset' });
      else await patch(`/cycles/${cycle.id}`, { action: 'adjust', kind: 'custom', amount: prev.amount, reason: prev.reason, note: prev.note });
      invalidateAll();
      toast({ message: `Undone: ${cycleLabel(cycle)} is back to ৳${prev.amount.toLocaleString('en-US')}` });
    } catch (e) {
      toastError(e instanceof ApiError ? e.message : 'Couldn’t undo the adjustment');
    }
  };
  toast({
    message: res.cycle.amount_due === 0 ? `${cycleLabel(cycle)} waived` : `${cycleLabel(cycle)} adjusted to ৳${res.cycle.amount_due.toLocaleString('en-US')}`,
    action: { label: 'Undo', onClick: () => void undo() },
  });
  return res.cycle;
}

export async function resetCycle(cycle: CycleView) {
  try {
    const res = await patch<{ cycle: CycleView }>(`/cycles/${cycle.id}`, { action: 'reset' });
    invalidateAll();
    toast({ message: `${cycleLabel(cycle)} reset to ৳${res.cycle.amount_due.toLocaleString('en-US')}` });
    return res.cycle;
  } catch (e) {
    toastError(e instanceof ApiError ? e.message : 'Couldn’t reset that month');
    throw e;
  }
}

// ── Students ──

export async function continueTuition(tuitionId: number, name: string) {
  const res = await post<{ period_month: string }>(`/tuitions/${tuitionId}/continue`);
  invalidateAll();
  toast({ message: `${name} continues to ${monthName(res.period_month)}`, tone: 'success' });
  return res;
}

export async function endTuition(tuitionId: number, name: string, body: EndInput) {
  const res = await post<{ end_date: string }>(`/tuitions/${tuitionId}/end`, body);
  invalidateAll();
  toast({
    message: `${name} ended`,
    action: { label: 'Undo', onClick: () => void undoEnd(tuitionId, name) },
  });
  return res;
}

export async function undoEnd(tuitionId: number, name: string) {
  try {
    await post(`/tuitions/${tuitionId}/end/undo`);
    invalidateAll();
    toast({ message: `${name} is back`, tone: 'success' });
  } catch (e) {
    toastError(e instanceof ApiError ? e.message : 'Couldn’t undo the end');
  }
}

export async function addStudent(body: NewStudentInput) {
  const res = await post<{ student_id: number }>('/students', body);
  invalidateAll();
  toast({ message: `${body.name} added`, tone: 'success' });
  return res;
}

export async function readdStudent(studentId: number, name: string, body: { start_date?: string; monthly_salary: number }) {
  const res = await post<{ student_id: number }>(`/students/${studentId}/readd`, body);
  invalidateAll();
  toast({ message: `Welcome back, ${name}`, tone: 'success' });
  return res;
}

export async function editStudent(
  studentId: number,
  tuitionId: number | null,
  details: { class_label?: string | null; address?: string | null; name?: string; gender?: 'male' | 'female' },
  salary: { monthly_salary: number; from_month: string } | null,
) {
  if (Object.keys(details).length) await patch(`/students/${studentId}`, details);
  let updated = 0;
  if (salary && tuitionId) {
    updated = (await post<{ updated_cycles: number }>(`/tuitions/${tuitionId}/salary`, salary)).updated_cycles;
  }
  invalidateAll();
  toast({
    message: salary && tuitionId ? `Saved · salary updated from ${monthName(salary.from_month)}${updated ? ` (${updated} unpaid ${updated === 1 ? 'month' : 'months'})` : ''}` : 'Saved',
    tone: 'success',
  });
}
