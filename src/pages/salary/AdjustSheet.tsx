/**
 * Adjust sheet (UI_PLAN §5.4): regular salary at the top, Half / Custom, reason chips
 * (Absent · Exams · Other; Other needs a note), and "Reset to ৳3,000" when already adjusted.
 * Saving rolls the row's amount down on the odometer (the row re-renders with the new amount).
 */
import { useState } from 'react';
import type { CycleView } from '../../../shared/api-types';
import { halfOf } from '../../../shared/billing';
import { formatMoney, monthName } from '../../../shared/format';
import { adjustCycle, resetCycle } from '../../lib/actions';
import { ApiError } from '../../lib/api';
import { Field, MoneyInput, parseMoney, SegmentedControl } from '../../ui/components/controls';
import { Sheet } from '../../ui/components/Overlay';

type Reason = 'absent' | 'exams' | 'other';

export function AdjustSheet({ cycle, currency, onClose }: { cycle: CycleView | null; currency: string; onClose: () => void }) {
  return (
    <Sheet open={!!cycle} onClose={onClose} title={cycle ? `Adjust ${monthName(cycle.period_month)} · ${cycle.name}` : 'Adjust'}>
      {cycle && <AdjustForm key={cycle.id} cycle={cycle} currency={currency} onClose={onClose} />}
    </Sheet>
  );
}

function AdjustForm({ cycle, currency, onClose }: { cycle: CycleView; currency: string; onClose: () => void }) {
  const [kind, setKind] = useState<'half' | 'custom'>(cycle.adjust_reason && cycle.amount_due !== halfOf(cycle.base_amount) ? 'custom' : 'half');
  const [amount, setAmount] = useState(cycle.adjust_reason ? String(cycle.amount_due) : '');
  const [reason, setReason] = useState<Reason | null>(cycle.adjust_reason);
  const [note, setNote] = useState(cycle.adjust_note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const custom = parseMoney(amount);
  const newAmount = kind === 'half' ? halfOf(cycle.base_amount) : custom;
  const valid =
    reason !== null &&
    newAmount !== null &&
    !Number.isNaN(newAmount) &&
    newAmount <= cycle.base_amount &&
    newAmount >= cycle.paid &&
    (reason !== 'other' || note.trim().length > 0);

  async function save() {
    const errs: Record<string, string> = {};
    if (!reason) errs.reason = 'Choose a reason';
    if (kind === 'custom') {
      if (custom === null) errs.amount = 'Enter an amount';
      else if (Number.isNaN(custom)) errs.amount = 'Whole taka only';
      else if (custom > cycle.base_amount) errs.amount = `At most ${formatMoney(cycle.base_amount, currency)}`;
      else if (custom < cycle.paid) errs.amount = `At least ${formatMoney(cycle.paid, currency)} (already received)`;
    }
    if (reason === 'other' && !note.trim()) errs.note = 'Add a short note for Other';
    setErrors(errs);
    if (Object.keys(errs).length || !reason) return;
    setBusy(true);
    try {
      await adjustCycle(cycle, { kind, amount: kind === 'custom' ? custom! : undefined, reason, note: note.trim() || null });
      onClose();
    } catch (e) {
      setErrors(e instanceof ApiError ? { ...e.fields, form: e.message } : { form: 'Couldn’t save. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="frost mb-4 flex items-center justify-between rounded-[var(--radius-row)] px-4 py-3">
        <span className="text-sm text-lo">Regular salary</span>
        <span className="num font-display text-lg font-bold">{formatMoney(cycle.base_amount, currency)}</span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3" role="radiogroup" aria-label="New amount">
        {(['half', 'custom'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-[var(--radius-row)] px-4 py-4 text-left transition-shadow ${kind === k ? 'bg-violet/20 shadow-[inset_0_0_0_2px_var(--color-violet)]' : 'bg-white/[.06] shadow-[inset_0_0_0_1px_rgb(255_255_255/.1)]'}`}
          >
            <span className="block font-display text-base font-semibold">{k === 'half' ? 'Half' : 'Custom'}</span>
            <span className="num block text-sm text-lo">{k === 'half' ? formatMoney(halfOf(cycle.base_amount), currency) : 'Any amount'}</span>
          </button>
        ))}
      </div>

      {kind === 'custom' && (
        <Field label="Amount for this month" error={errors.amount} help={`৳0 waives the month${cycle.paid ? ` · at least ${formatMoney(cycle.paid, currency)} already received` : ''}`}>
          {(p) => <MoneyInput {...p} currency={currency} value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />}
        </Field>
      )}

      <p className="field-label">Reason</p>
      <div className="mb-1">
        <SegmentedControl<Reason>
          label="Reason"
          layoutId="adjust-reason"
          value={(reason ?? '') as Reason}
          onChange={setReason}
          options={[
            { value: 'absent', label: 'Absent' },
            { value: 'exams', label: 'Exams' },
            { value: 'other', label: 'Other' },
          ]}
        />
      </div>
      {errors.reason && <p className="field-error">{errors.reason}</p>}
      <div className="mt-4">
        <Field label={reason === 'other' ? 'Note (required)' : 'Note (optional)'} error={errors.note}>
          {(p) => <input {...p} className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
      {errors.form && <p className="field-error mb-3" role="alert">{errors.form}</p>}

      <button type="button" className="btn btn-primary btn-block shine" disabled={!valid || busy} onClick={() => void save()}>
        {busy ? 'Saving…' : newAmount === 0 ? 'Waive this month' : `Save · ${formatMoney(Number.isNaN(newAmount ?? NaN) ? 0 : (newAmount ?? 0), currency)}`}
      </button>
      {cycle.adjust_reason && (
        <button
          type="button"
          className="btn btn-ghost btn-block mt-3"
          disabled={busy || cycle.paid > 0 && cycle.paid >= cycle.amount_due}
          onClick={() => {
            setBusy(true);
            resetCycle(cycle)
              .then(onClose)
              .catch(() => setBusy(false));
          }}
        >
          Reset to {formatMoney(cycle.base_amount, currency)}
        </button>
      )}
    </div>
  );
}
