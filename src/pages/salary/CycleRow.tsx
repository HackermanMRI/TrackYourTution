/**
 * One salary row: name, month + dates, amount (regular amount struck through when adjusted),
 * "Adjusted · Exams" tag, status / where it stands, the Adjust chip, ⋯ and the Paid button.
 * In select mode a tap toggles the row; rows of other students dim and can't be selected.
 */
import { AnimatePresence, m } from 'motion/react';
import { Check, MoreHorizontal, SlidersHorizontal } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { CycleView } from '../../../shared/api-types';
import { formatDayMonth, formatMoney, monthName } from '../../../shared/format';
import { possessive } from '../../lib/actions';
import { usePrefs } from '../../lib/prefs';
import { reasonLabel, StatusChip, useOnline, whereItStands } from '../../ui/components/controls';
import { PaidButton, type PaidControl, type PayOutcome } from '../../ui/components/PaidButton';
import { AnimatedNumber } from '../../ui/motion/AnimatedNumber';
import { DissolveText, dissolveExit } from '../../ui/motion/Dissolve';
import { bouncy, fade } from '../../ui/motion/presets';

interface Props {
  cycle: CycleView;
  currency: string;
  /** Unpaid list: show "51 days overdue" etc. */
  showWhere?: boolean;
  highlighted?: boolean;
  /** The row was paid: its content has dissolved, the slot holds until the layout freeze lifts. */
  erased?: boolean;
  selectMode: boolean;
  selected: boolean;
  selectable: boolean;
  onToggle: () => void;
  onLongPress: () => void;
  onPay: () => Promise<PayOutcome>;
  onSettled: (outcome: PayOutcome, el: HTMLElement | null) => void;
  onMenu: () => void;
  onAdjust: () => void;
  onPartial: () => void;
  controlRef: { current: PaidControl | null };
}

export function CycleRow(p: Props) {
  const c = p.cycle;
  const currency = p.currency;
  const { motionReduced } = usePrefs();
  const online = useOnline();
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const long = useRef(false);
  const unpaid = c.status !== 'paid' && c.status !== 'waived';
  const where = whereItStands(c);
  const whereTone = c.timing === 'overdue' ? 'text-overdue' : c.timing === 'due' || c.status === 'partial' ? 'text-due' : 'text-lo';

  const startPress = () => {
    long.current = false;
    if (p.selectMode) return;
    press.current = setTimeout(() => {
      long.current = true;
      p.onLongPress();
    }, 520);
  };
  const endPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };

  // the slot keeps its height after the content dissolves, so every row below stays put
  const slot = useRef<HTMLDivElement>(null);
  const height = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!p.erased && slot.current) height.current = slot.current.offsetHeight;
  });
  useLayoutEffect(() => {
    const el = slot.current;
    if (el) el.style.height = p.erased && height.current ? `${height.current}px` : '';
  }, [p.erased]);

  return (
    <div ref={slot}>
      <AnimatePresence initial={false}>
        {!p.erased && (
    <m.div
      key="content"
      exit={dissolveExit(motionReduced)}
      className={`row no-callout rounded-[var(--radius-row)] transition-[opacity,box-shadow] duration-200 ${p.highlighted ? 'needs-you' : ''} ${p.selectMode && !p.selectable ? 'opacity-35' : ''} ${p.selected ? 'bg-violet/15 shadow-[inset_0_0_0_1.5px_var(--color-violet)]' : ''}`}
      onPointerDown={startPress}
      onPointerUp={endPress}
      onPointerLeave={endPress}
      onPointerCancel={endPress}
      onClick={() => {
        if (long.current) return;
        if (p.selectMode && p.selectable) p.onToggle();
      }}
      onContextMenu={(e) => e.preventDefault()}
      style={{ minHeight: 76, paddingInline: 8 }}
    >
      {p.selectMode && (
        <span
          role="checkbox"
          aria-checked={p.selected}
          aria-disabled={!p.selectable}
          aria-label={`Select ${possessive(c.name)} ${monthName(c.period_month)}`}
          tabIndex={p.selectable ? 0 : -1}
          onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && p.selectable && p.onToggle()}
          className={`grid h-6 w-6 flex-none place-items-center rounded-full ${p.selected ? 'bg-violet' : 'shadow-[inset_0_0_0_1.5px_rgb(255_255_255/.35)]'}`}
        >
          {p.selected && <Check size={14} strokeWidth={3} className="text-white" aria-hidden="true" />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-semibold" data-cycle-name={c.id}>
            <DissolveText text={c.name} />
          </span>
          {c.adjust_reason && c.status !== 'waived' && (
            <m.span className="chip chip-adjusted" initial={motionReduced ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={motionReduced ? fade : bouncy}>
              Adjusted · {reasonLabel(c.adjust_reason)}
            </m.span>
          )}
        </div>
        <p className="truncate text-caption text-lo">
          {monthName(c.period_month)} salary · {formatDayMonth(c.cycle_start)} – {formatDayMonth(c.cycle_end)}
          {c.ended_early && ' · ended early'}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-display text-base font-bold">
            <AnimatedNumber value={c.amount_due} currency={currency} tone="none" />
          </span>
          {c.amount_due !== c.base_amount && (
            <s className="num text-caption text-lo" aria-label={`regular ${formatMoney(c.base_amount, currency)}`}>
              {formatMoney(c.base_amount, currency)}
            </s>
          )}
          {unpaid && p.showWhere ? (
            <span className={`text-caption font-medium ${whereTone}`}>{where}</span>
          ) : (
            (!unpaid || c.status === 'partial' || c.timing === 'overdue' || c.timing === 'due') && (
              <button type="button" className="tap-44" onClick={(e) => (e.stopPropagation(), p.onMenu())} aria-label={`${c.status}. Options`} disabled={p.selectMode}>
                <StatusChip cycle={c} currency={currency} detail />
              </button>
            )
          )}
          {/* Adjust and ⋯ share the amount line so the month and dates get the full width */}
          <span className="ml-auto flex items-center gap-1">
            {unpaid && !p.selectMode && (
              <button
                type="button"
                className="chip shine tap-44 flex-none text-hi"
                style={{ background: 'rgb(255 255 255 / .08)' }}
                onClick={(e) => (e.stopPropagation(), p.onAdjust())}
                disabled={!online}
                aria-label={`Adjust ${possessive(c.name)} ${monthName(c.period_month)} amount`}
              >
                <SlidersHorizontal size={13} aria-hidden="true" /> Adjust
              </button>
            )}
            {!p.selectMode && (
              <button type="button" className="icon-btn -my-2 flex-none" onClick={(e) => (e.stopPropagation(), p.onMenu())} aria-label={`More options for ${possessive(c.name)} ${monthName(c.period_month)}`}>
                <MoreHorizontal size={20} aria-hidden="true" />
              </button>
            )}
          </span>
        </div>
      </div>
      {unpaid && !p.selectMode && (
        <PaidButton
          ariaLabel={`Mark ${possessive(c.name)} ${monthName(c.period_month)} salary paid`}
          overdue={c.timing === 'overdue'}
          onPay={p.onPay}
          onSettled={p.onSettled}
          onLongPress={p.onPartial}
          controlRef={p.controlRef}
        />
      )}
    </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
