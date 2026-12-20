/**
 * Partial payment (⋯ → Partial payment, or long-press Paid): amount, date received, note.
 * A date in an earlier month counts toward that month's income, so Home doesn't change for it.
 */
import { useState } from 'react';
import type { CycleView } from '../../../shared/api-types';
import { formatMoney, monthName } from '../../../shared/format';
import { clientToday } from '../../lib/api';
import { Field, MoneyInput, parseMoney } from '../../ui/components/controls';
import { Sheet } from '../../ui/components/Overlay';

export interface PaymentInput {
  amount: number;
  paid_on: string;
  note: string | null;
}

export function PaymentSheet({
  cycle,
  currency,
  onClose,
  onSubmit,
}: {
  cycle: CycleView | null;
  currency: string;
  onClose: () => void;
  /** Hands the values to the row, which plays the Paid animation while saving. */
  onSubmit: (cycle: CycleView, input: PaymentInput) => void;
}) {
  return (
    <Sheet open={!!cycle} onClose={onClose} title={cycle ? `Payment · ${cycle.name}, ${monthName(cycle.period_month)}` : 'Payment'}>
      {cycle && <PaymentForm key={cycle.id} cycle={cycle} currency={currency} onClose={onClose} onSubmit={onSubmit} />}
    </Sheet>
  );
}

function PaymentForm({ cycle, currency, onClose, onSubmit }: { cycle: CycleView; currency: string; onClose: () => void; onSubmit: (c: CycleView, i: PaymentInput) => void }) {
  const today = clientToday();
  const [amount, setAmount] = useState(String(cycle.remaining));
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const value = parseMoney(amount);

  function submit() {
    const errs: Record<string, string> = {};
    if (value === null) errs.amount = 'Enter the amount received';
    else if (Number.isNaN(value)) errs.amount = 'Whole taka only';
    else if (value < 1) errs.amount = 'Must be more than ৳0';
    else if (value > cycle.remaining) errs.amount = `At most ${formatMoney(cycle.remaining, currency)} is owed`;
    if (!date) errs.date = 'Choose the date received';
    else if (date > today) errs.date = 'Can’t be in the future';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    onSubmit(cycle, { amount: value!, paid_on: date, note: note.trim() || null });
    onClose();
  }

  const partial = value !== null && !Number.isNaN(value) && value < cycle.remaining;
  return (
    <div>
      <p className="mb-4 text-sm text-lo">
        Owed for {monthName(cycle.period_month)}: <span className="num font-semibold text-hi">{formatMoney(cycle.remaining, currency)}</span>
        {cycle.paid > 0 && <> · {formatMoney(cycle.paid, currency)} already received</>}
      </p>
      <Field label="Amount received" error={errors.amount} help={partial ? `Partial · ${formatMoney(cycle.remaining - value!, currency)} will be left` : undefined}>
        {(p) => <MoneyInput {...p} currency={currency} value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />}
      </Field>
      <Field label="Date received" error={errors.date} help={date && date.slice(0, 7) < today.slice(0, 7) ? 'An earlier month: it counts toward that month’s income' : undefined}>
        {(p) => <input {...p} type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />}
      </Field>
      <Field label="Note (optional)">
        {(p) => <input {...p} className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <button type="button" className="btn btn-primary btn-block shine" onClick={submit}>
        {partial ? 'Save partial payment' : 'Mark paid'}
      </button>
    </div>
  );
}
