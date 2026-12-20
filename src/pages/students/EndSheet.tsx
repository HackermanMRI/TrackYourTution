/**
 * End partway (D2): end date (defaults to today, within the running cycle), then
 *  Take amount: number field with the pro-rated figure for reference, and "Already received"
 *               (records the money as a payment; on by default only when the end date isn't in the future)
 *  Let go free: the shortened cycle is waived (৳0); a soft feather drifts up when chosen.
 */
import { AnimatePresence, m } from 'motion/react';
import { Feather, HandCoins } from 'lucide-react';
import { useState } from 'react';
import type { RosterRow } from '../../../shared/api-types';
import { proRate } from '../../../shared/billing';
import { formatDayMonth, formatMoney, monthName } from '../../../shared/format';
import { endTuition } from '../../lib/actions';
import { ApiError, clientToday } from '../../lib/api';
import { usePrefs } from '../../lib/prefs';
import { Field, MoneyInput, parseMoney } from '../../ui/components/controls';
import { Sheet } from '../../ui/components/Overlay';
import { toastError } from '../../ui/components/Toast';
import { fade } from '../../ui/motion/presets';

export function EndSheet({ row, currency, onClose, onEnded }: { row: RosterRow | null; currency: string; onClose: () => void; onEnded: (row: RosterRow) => void }) {
  return (
    <Sheet open={!!row} onClose={onClose} title={row ? `End ${row.name}` : 'End'}>
      {row && <EndForm key={row.tuition_id} row={row} currency={currency} onClose={onClose} onEnded={onEnded} />}
    </Sheet>
  );
}

function EndForm({ row, currency, onClose, onEnded }: { row: RosterRow; currency: string; onClose: () => void; onEnded: (row: RosterRow) => void }) {
  const today = clientToday();
  const latest = row.latest ?? { cycle_start: row.cycle.cycle_start, cycle_end: row.cycle.cycle_end, amount_due: row.cycle.amount_due, paid: row.cycle.paid };
  const minEnd = latest.cycle_start;
  const maxEnd = latest.cycle_end;
  const defaultEnd = today < minEnd ? minEnd : today > maxEnd ? maxEnd : today;
  const [endDate, setEndDate] = useState(defaultEnd);
  const [choice, setChoice] = useState<'amount' | 'free'>('amount');
  const reference = proRate(latest.amount_due, latest.cycle_start, latest.cycle_end, endDate || defaultEnd);
  const [amount, setAmount] = useState(String(Math.max(reference, latest.paid)));
  const [received, setReceived] = useState(defaultEnd <= today);
  const [receivedTouched, setReceivedTouched] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { motionReduced } = usePrefs();

  const onDate = (v: string) => {
    setEndDate(v);
    if (!receivedTouched) setReceived(v <= today);
    if (!amountTouched && v >= minEnd && v <= maxEnd) setAmount(String(Math.max(proRate(latest.amount_due, latest.cycle_start, latest.cycle_end, v), latest.paid)));
  };

  async function confirm() {
    const errs: Record<string, string> = {};
    if (!endDate || endDate < minEnd || endDate > maxEnd) errs.end_date = `Between ${formatDayMonth(minEnd)} and ${formatDayMonth(maxEnd)}`;
    const value = parseMoney(amount);
    if (choice === 'amount') {
      if (value === null) errs.amount = 'Enter the amount you take';
      else if (Number.isNaN(value)) errs.amount = 'Whole taka only';
      else if (value < latest.paid) errs.amount = `At least ${formatMoney(latest.paid, currency)} (already received)`;
    } else if (latest.paid > 0) {
      errs.amount = `${formatMoney(latest.paid, currency)} was already received, so this can’t be free. Take at least that.`;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await endTuition(row.tuition_id, row.name, {
        mode: 'partway',
        end_date: endDate,
        take: choice === 'amount' ? { kind: 'amount', amount: value!, received } : { kind: 'free' },
      });
      onEnded(row);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
      else toastError(e instanceof ApiError ? e.message : `Couldn’t end ${row.name}`);
    } finally {
      setBusy(false);
    }
  }

  const option = (active: boolean) =>
    `relative overflow-hidden rounded-[var(--radius-row)] px-4 py-4 text-left transition-shadow ${active ? 'bg-violet/20 shadow-[inset_0_0_0_2px_var(--color-violet)]' : 'bg-white/[.06] shadow-[inset_0_0_0_1px_rgb(255_255_255/.1)]'}`;

  return (
    <div>
      <p className="mb-4 text-sm text-lo">
        {monthName(row.cycle.period_month)} cycle · {formatDayMonth(latest.cycle_start)} – {formatDayMonth(latest.cycle_end)} · {formatMoney(latest.amount_due, currency)}
      </p>
      <Field label="Last day taught" error={errors.end_date}>
        {(p) => <input {...p} type="date" className="input" value={endDate} min={minEnd} max={maxEnd} onChange={(e) => onDate(e.target.value)} />}
      </Field>

      <div className="mb-4 grid grid-cols-2 gap-3" role="radiogroup" aria-label="What happens to this cycle">
        <button type="button" role="radio" aria-checked={choice === 'amount'} className={option(choice === 'amount')} onClick={() => setChoice('amount')}>
          <HandCoins size={22} className="mb-2 text-cyan" aria-hidden="true" />
          <span className="block font-display font-semibold">Take amount</span>
          <span className="num block text-sm text-lo">about {formatMoney(reference, currency)}</span>
        </button>
        <button type="button" role="radio" aria-checked={choice === 'free'} className={option(choice === 'free')} onClick={() => setChoice('free')}>
          <AnimatePresence>
            {choice === 'free' && !motionReduced && (
              <m.span
                key="feather"
                className="pointer-events-none absolute right-4 top-3 text-hi"
                initial={{ y: 20, opacity: 0, rotate: -20 }}
                animate={{ y: [-0, -18, -30], x: [0, 6, -4], opacity: [0, 1, 0], rotate: [-20, 10, -5] }}
                transition={{ duration: 1.6, ease: 'easeOut' }}
                aria-hidden="true"
              >
                <Feather size={18} />
              </m.span>
            )}
          </AnimatePresence>
          <Feather size={22} className="mb-2 text-magenta" aria-hidden="true" />
          <span className="block font-display font-semibold">Let go free</span>
          <span className="block text-sm text-lo">this cycle is waived</span>
        </button>
      </div>

      <AnimatePresence initial={false}>
        {choice === 'amount' && (
          <m.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={fade} className="overflow-hidden">
            <Field label="Amount you take" error={errors.amount} help={`Pro-rated for ${formatDayMonth(latest.cycle_start)} – ${endDate ? formatDayMonth(endDate) : '…'}: ${formatMoney(reference, currency)} (reference only)`}>
              {(p) => <MoneyInput {...p} currency={currency} value={amount} onChange={(e) => (setAmountTouched(true), setAmount(e.target.value))} />}
            </Field>
            <label className="mb-4 flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
              <span>
                <span className="block font-medium">Already received</span>
                <span className="block text-caption text-lo">Records it as paid on {endDate && endDate <= today ? formatDayMonth(endDate) : 'today'}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="h-6 w-11 flex-none cursor-pointer appearance-none rounded-full bg-white/15 transition-colors before:block before:h-5 before:w-5 before:translate-x-0.5 before:rounded-full before:bg-white before:transition-transform checked:bg-paid checked:before:translate-x-[22px]"
                checked={received}
                onChange={(e) => {
                  setReceivedTouched(true);
                  setReceived(e.target.checked);
                }}
              />
            </label>
          </m.div>
        )}
      </AnimatePresence>
      {choice === 'free' && errors.amount && <p className="field-error mb-3">{errors.amount}</p>}

      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn btn-danger btn-block" onClick={() => void confirm()} disabled={busy}>
          {busy ? 'Ending…' : 'Confirm'}
        </button>
      </div>
    </div>
  );
}
