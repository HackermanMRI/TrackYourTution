/**
 * 12-month bar chart (hand-built SVG, no chart library) for Lifetime (animation 12): bars grow
 * from 0 in stagger, the best month gets a crown that drops in with `bouncy` and a small sparkle.
 * Labelled "by month earned". Each bar has a text alternative; the table below is for screen readers.
 */
import { m } from 'motion/react';
import { Crown } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { formatMoney, shortMonth } from '../../../shared/format';
import { usePrefs } from '../../lib/prefs';
import { bouncy, fade } from '../motion/presets';
import { centerOf, fx } from '../motion/effects';

export function BarChart({ months, best, currency }: { months: { month: string; total: number }[]; best: string | null; currency: string }) {
  const { motionReduced } = usePrefs();
  const crownRef = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...months.map((x) => x.total));
  const H = 140;

  useEffect(() => {
    if (motionReduced || !best) return;
    const t = setTimeout(() => {
      const el = crownRef.current;
      if (el) void fx()?.twinkle(centerOf(el), 6);
    }, 900);
    return () => clearTimeout(t);
  }, [best, motionReduced]);

  return (
    <figure>
      <div className="flex items-end gap-1.5" style={{ height: H + 34 }} aria-hidden="true">
        {months.map((x, i) => {
          const h = Math.max(3, Math.round((x.total / max) * H));
          const isBest = x.month === best && x.total > 0;
          return (
            <div key={x.month} className="relative flex flex-1 flex-col items-center justify-end" style={{ height: H + 34 }}>
              {isBest && (
                <m.div
                  ref={crownRef}
                  className="absolute text-gold"
                  style={{ bottom: h + 22 }}
                  initial={motionReduced ? { opacity: 0 } : { y: -40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={motionReduced ? fade : { ...bouncy, delay: 0.75 }}
                >
                  <Crown size={16} fill="currentColor" />
                </m.div>
              )}
              <m.div
                className="w-full rounded-t-md"
                style={{
                  height: h,
                  originY: 1,
                  background: isBest ? 'linear-gradient(180deg, #ffd36e, #f472b6)' : 'linear-gradient(180deg, #22d3ee, #7c5cff)',
                  opacity: x.total > 0 ? 1 : 0.25,
                }}
                initial={motionReduced ? { opacity: 0 } : { scaleY: 0 }}
                animate={motionReduced ? { opacity: x.total > 0 ? 1 : 0.25 } : { scaleY: 1 }}
                transition={motionReduced ? fade : { type: 'spring', stiffness: 160, damping: 20, delay: 0.25 + i * 0.04 }}
              />
              <span className="mt-1.5 text-[10px] font-medium text-lo">{shortMonth(x.month).slice(0, 1)}</span>
            </div>
          );
        })}
      </div>
      <figcaption className="mt-1 text-caption text-lo">By month earned · last 12 months</figcaption>
      <table className="sr-only">
        <caption>Income by month earned</caption>
        <tbody>
          {months.map((x) => (
            <tr key={x.month}>
              <th scope="row">{x.month}</th>
              <td>
                {formatMoney(x.total, currency)}
                {x.month === best ? ' (best month)' : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
