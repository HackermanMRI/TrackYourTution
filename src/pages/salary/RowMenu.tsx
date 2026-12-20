/** A row's ⋯ menu: Partial payment, Adjust, Mark unpaid (for rows with payments), Undo last payment. */
import { CircleDollarSign, Contrast, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { CycleView } from '../../../shared/api-types';
import { formatDayMonth, formatMoney, monthName } from '../../../shared/format';
import { Sheet } from '../../ui/components/Overlay';

export function RowMenu({
  cycle,
  currency,
  onClose,
  onPartial,
  onAdjust,
  onMarkUnpaid,
}: {
  cycle: CycleView | null;
  currency: string;
  onClose: () => void;
  onPartial: (c: CycleView) => void;
  onAdjust: (c: CycleView) => void;
  onMarkUnpaid: (c: CycleView) => void;
}) {
  const item = 'row w-full rounded-[var(--radius-row)] px-3 text-left font-medium hover:bg-white/[.05]';
  return (
    <Sheet open={!!cycle} onClose={onClose} title={cycle ? `${cycle.name} · ${monthName(cycle.period_month)}` : ''}>
      {cycle && (
        <div>
          {cycle.payments.length > 0 && (
            <ul className="mb-3 text-sm text-lo" aria-label="Payments">
              {cycle.payments.map((p) => (
                <li key={p.id} className="flex justify-between py-1">
                  <span>{formatDayMonth(p.paid_on)}{p.note ? ` · ${p.note}` : ''}</span>
                  <span className="num text-hi">{formatMoney(p.amount, currency)}</span>
                </li>
              ))}
            </ul>
          )}
          {cycle.remaining > 0 && (
            <button type="button" className={item} onClick={() => onPartial(cycle)}>
              <Contrast size={20} className="text-due" aria-hidden="true" /> Partial payment
            </button>
          )}
          {cycle.status !== 'paid' && (
            <button type="button" className={item} onClick={() => onAdjust(cycle)}>
              <SlidersHorizontal size={20} className="text-violet" aria-hidden="true" /> Adjust amount
            </button>
          )}
          {cycle.paid > 0 && (
            <button type="button" className={item} onClick={() => onMarkUnpaid(cycle)}>
              <RotateCcw size={20} className="text-overdue" aria-hidden="true" /> Mark unpaid
              <span className="ml-auto text-sm text-lo">removes {formatMoney(cycle.paid, currency)}</span>
            </button>
          )}
          {cycle.remaining === 0 && cycle.paid === 0 && (
            <p className="flex items-center gap-2 py-3 text-sm text-lo">
              <CircleDollarSign size={18} aria-hidden="true" /> Waived: nothing is owed for this month.
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}
