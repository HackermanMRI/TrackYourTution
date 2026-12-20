/**
 * Month picker (animation 10): a horizontal glass wheel with native momentum scrolling and snap.
 * The selected month glows; arrows and the keyboard work too.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { addMonths, monthRange } from '../../../shared/dates';
import { shortMonth } from '../../../shared/format';
import { usePrefs } from '../../lib/prefs';

export function MonthWheel({
  value,
  onChange,
  min,
  max,
  label = 'Month',
}: {
  value: string;
  onChange: (m: string) => void;
  min: string;
  max: string;
  label?: string;
}) {
  const months = useMemo(() => monthRange(min, max), [min, max]);
  const scroller = useRef<HTMLDivElement>(null);
  const { motionReduced } = usePrefs();

  // Centre the selected month by scrolling the wheel itself (never the page). The first position is
  // set before paint without animation, so a page transition can't interrupt it; later changes glide.
  const placed = useRef(false);
  useLayoutEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`[data-month="${value}"]`);
    if (!box || !el) return;
    const left = el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2;
    box.scrollTo({ left, behavior: !placed.current || motionReduced ? 'instant' : 'smooth' });
    placed.current = true;
  }, [value, motionReduced]);

  const step = (n: number) => {
    const next = addMonths(value, n);
    if (next >= min && next <= max) onChange(next);
  };

  return (
    <div className="glass glass-under flex items-center rounded-full p-1" role="group" aria-label={label}>
      <button type="button" className="icon-btn shrink-0" aria-label="Previous month" onClick={() => step(-1)} disabled={value <= min}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <div
        ref={scroller}
        className="relative flex min-w-0 flex-1 snap-x snap-mandatory gap-1 overflow-x-auto scroll-smooth px-[40%] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="listbox"
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') step(1);
          if (e.key === 'ArrowLeft') step(-1);
        }}
      >
        {months.map((m) => {
          const active = m === value;
          const showYear = m.endsWith('-01') || active;
          return (
            <button
              key={m}
              type="button"
              role="option"
              aria-selected={active}
              data-month={m}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(m)}
              className={`snap-center min-h-[44px] shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold transition-all duration-200 ${
                active ? 'text-on-accent' : 'text-lo hover:text-hi'
              }`}
              style={
                active
                  ? { background: 'var(--gradient-primary)', boxShadow: '0 0 18px rgb(124 92 255 / .55), inset 0 1px 0 rgb(255 255 255 / .4)' }
                  : undefined
              }
            >
              {shortMonth(m)}
              {showYear && <span className="ml-1 text-xs opacity-75">{m.slice(0, 4)}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" className="icon-btn shrink-0" aria-label="Next month" onClick={() => step(1)} disabled={value >= max}>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </div>
  );
}
