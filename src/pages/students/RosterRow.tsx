/**
 * One student in the month list (UI_PLAN §5.3).
 *  running  → cycle month + dates, only End (ends partway → sheet)
 *  awaiting → "November done", countdown "auto-ends in N days" (odometer; red + pulse on the last
 *             day), Continue to Dec (mint) and End; End flips the row to "End after November?"
 *  ending   → "Ending · last day 20 Dec" with Undo end while allowed (D3)
 *  ended / past → read-only
 * The avatar and name carry layoutIds so the detail sheet grows out of them (animation 8).
 */
import { AnimatePresence, m } from 'motion/react';
import { Hourglass, Mars, MoreHorizontal, Undo2, Venus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { RosterRow as Row } from '../../../shared/api-types';
import { formatDayMonth, formatMoney, monthName, shortMonth } from '../../../shared/format';
import { usePrefs } from '../../lib/prefs';
import { StatusChip, useOnline } from '../../ui/components/controls';
import { CountNumber } from '../../ui/motion/AnimatedNumber';
import { DissolveText } from '../../ui/motion/Dissolve';
import { fade, smooth, snappy } from '../../ui/motion/presets';

interface Props {
  row: Row;
  currency: string;
  onContinue: () => Promise<void>;
  onEndAfter: () => Promise<void>;
  onEndPartway: () => void;
  onUndoEnd: () => Promise<void>;
  onEdit: (origin: HTMLElement | null) => void;
  onOpen: () => void;
}

export function Avatar({ name, gender, id, size = 40 }: { name: string; gender: 'male' | 'female'; id: number; size?: number }) {
  return (
    <m.span layoutId={`avatar-${id}`} className={`avatar ${gender === 'female' ? 'female' : ''}`} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </m.span>
  );
}

export const GenderIcon = ({ g, size = 14 }: { g: 'male' | 'female'; size?: number }) =>
  g === 'female' ? <Venus size={size} className="text-female" aria-label="female" /> : <Mars size={size} className="text-male" aria-label="male" />;

/** Text that flips like a calendar page when it changes. */
function FlipText({ text, className = '' }: { text: string; className?: string }) {
  const { motionReduced } = usePrefs();
  return (
    <span className={`relative inline-block [perspective:400px] ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={text}
          className="inline-block origin-top"
          initial={motionReduced ? { opacity: 0 } : { rotateX: -90, opacity: 0 }}
          animate={{ rotateX: 0, opacity: 1 }}
          exit={motionReduced ? { opacity: 0 } : { rotateX: 90, opacity: 0 }}
          transition={motionReduced ? fade : { duration: 0.35, ease: [0.3, 0.7, 0.4, 1] }}
        >
          {text}
        </m.span>
      </AnimatePresence>
    </span>
  );
}

export function RosterRow({ row, currency, onContinue, onEndAfter, onEndPartway, onUndoEnd, onEdit, onOpen }: Props) {
  const { motionReduced } = usePrefs();
  const online = useOnline();
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState<'continue' | 'end' | 'undo' | null>(null);
  const [filling, setFilling] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const c = row.cycle;
  const awaiting = row.state === 'awaiting' && row.decision;
  const lastDay = awaiting && row.decision!.daysLeft <= 0;

  const label =
    row.state === 'awaiting'
      ? `${monthName(c.period_month)} done`
      : row.state === 'ending'
        ? `Ending · last day ${formatDayMonth(row.end!.end_date)}`
        : row.state === 'ended'
          ? `Ended ${formatDayMonth(row.end?.end_date ?? c.cycle_end)}`
          : `${monthName(c.period_month)} cycle`;

  const run = async (kind: 'continue' | 'end' | 'undo', fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } finally {
      setBusy(null);
      setFilling(false);
    }
  };

  const front = (
    <div className={`flex gap-3 px-2 py-3 ${awaiting ? 'needs-you' : ''} ${lastDay ? 'last-day' : ''}`}>
      <button type="button" className="tap-44 flex-none" onClick={onOpen} aria-label={`Open ${row.name}`}>
        <Avatar name={row.name} gender={row.gender} id={row.student_id} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="tap-44 no-callout flex min-w-0 text-left font-semibold"
            onClick={onOpen}
            onPointerDown={() => (press.current = setTimeout(() => onEdit(moreRef.current), 520))}
            onPointerUp={() => press.current && clearTimeout(press.current)}
            onPointerLeave={() => press.current && clearTimeout(press.current)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <m.span layoutId={`name-${row.student_id}`} className="block truncate">
              <DissolveText text={row.name} />
            </m.span>
          </button>
          <GenderIcon g={row.gender} />
          <span className="num ml-auto pl-2 text-sm font-semibold">{formatMoney(row.monthly_salary, currency)}</span>
        </div>
        <p className="text-caption text-lo">
          <FlipText text={label} /> · {formatDayMonth(c.cycle_start)} – {formatDayMonth(c.cycle_end)}
        </p>
        {(row.state === 'past' || row.state === 'ended') && (
          <div className="mt-1">
            <StatusChip cycle={c} currency={currency} detail />
          </div>
        )}
        <AnimatePresence initial={false}>
          {awaiting && (
            <m.p
              className={`mt-0.5 flex items-center gap-1 text-caption font-medium ${lastDay ? 'text-overdue' : 'text-due'}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={fade}
            >
              <Hourglass size={13} aria-hidden="true" />
              {lastDay ? (
                'last day to decide · auto-ends tomorrow'
              ) : (
                <>
                  auto-ends in <CountNumber value={row.decision!.daysLeft + 1} /> days
                </>
              )}
            </m.p>
          )}
        </AnimatePresence>
        {/* actions: Continue/End slide in from the right once the cycle has completed */}
        <div className="mt-2 flex items-center justify-end gap-2">
          <AnimatePresence initial={false} mode="popLayout">
            {awaiting && (
              <m.button
                key="continue"
                type="button"
                className="btn btn-sm btn-mint shine relative overflow-hidden"
                initial={motionReduced ? { opacity: 0 } : { x: 60, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={motionReduced ? { opacity: 0 } : { scale: 0.8, opacity: 0 }}
                transition={motionReduced ? fade : snappy}
                disabled={!online || !!busy}
                onClick={() => {
                  setFilling(true);
                  void run('continue', onContinue);
                }}
              >
                {filling && !motionReduced && (
                  <m.span className="absolute inset-0 bg-white/50" initial={{ x: '-100%' }} animate={{ x: '0%' }} transition={{ duration: 0.45, ease: 'easeOut' }} aria-hidden="true" />
                )}
                <span className="relative">{busy === 'continue' ? 'Continuing…' : `Continue to ${shortMonth(row.decision!.nextMonth)}`}</span>
                <span className="sr-only">, {row.name}</span>
              </m.button>
            )}
            {(row.state === 'running' || awaiting) && (
              <m.button
                key="end"
                layout="position"
                type="button"
                className="btn btn-sm btn-coral"
                initial={motionReduced ? { opacity: 0 } : { x: 60, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={motionReduced ? fade : snappy}
                disabled={!online || !!busy}
                aria-label={`End ${row.name}`}
                onClick={() => (awaiting ? setFlipped(true) : onEndPartway())}
              >
                End
              </m.button>
            )}
            {row.state === 'ending' && row.end?.canUndo && (
              <m.button key="undo" type="button" className="btn btn-sm btn-ghost" aria-label={`Undo end for ${row.name}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} disabled={!online || !!busy} onClick={() => void run('undo', onUndoEnd)}>
                <Undo2 size={15} aria-hidden="true" /> {busy === 'undo' ? 'Undoing…' : 'Undo end'}
              </m.button>
            )}
          </AnimatePresence>
          {row.state !== 'past' && row.state !== 'ended' && (
            <button ref={moreRef} type="button" className="icon-btn -mr-2" aria-label={`Edit ${row.name}`} onClick={() => onEdit(moreRef.current)}>
              <MoreHorizontal size={20} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (!awaiting) return front;

  // 3D flip: the back is the same size as the front, so the row never changes height
  return (
    <div className="relative [perspective:900px]">
      <m.div
        className="relative [transform-style:preserve-3d]"
        animate={{ rotateX: flipped && !motionReduced ? 180 : 0 }}
        transition={motionReduced ? fade : smooth}
      >
        <div className={`[backface-visibility:hidden] ${flipped && motionReduced ? 'invisible' : ''}`} aria-hidden={flipped}>
          {front}
        </div>
        {flipped && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[var(--radius-row)] bg-[#2a1630] px-3 [backface-visibility:hidden]"
            style={{ transform: motionReduced ? undefined : 'rotateX(180deg)', boxShadow: 'inset 0 0 0 1px rgb(255 122 138 / .45)' }}
            role="group"
            aria-label={`End ${row.name} after ${monthName(c.period_month)}?`}
          >
            <p className="font-display font-semibold">End {row.name} after {monthName(c.period_month)}?</p>
            <div className="flex gap-2">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFlipped(false)} disabled={!!busy} autoFocus>
                Cancel
              </button>
              <button type="button" className="btn btn-sm btn-danger" aria-label={`Confirm: end ${row.name} after ${monthName(c.period_month)}`} disabled={!online || !!busy} onClick={() => void run('end', onEndAfter).catch(() => setFlipped(false))}>
                {busy === 'end' ? 'Ending…' : 'Confirm'}
              </button>
            </div>
          </div>
        )}
      </m.div>
    </div>
  );
}
