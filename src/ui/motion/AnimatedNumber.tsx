/**
 * AnimatedNumber engine (animations 4, 12, 15; countdowns; Adjust roll-down).
 * Odometer mode: one column per digit translated vertically (compositor only), tens and hundreds
 * settling one after another, gold glow while moving. The ৳ sits in its own fixed-width column.
 * First load of a session counts up from 0 (once per `countUpKey`); afterwards a number animates
 * only when its value really changes. Digits are aria-hidden; screen readers get the full number,
 * and the live region announces only the settled value.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatNumber } from '../../../shared/format';
import { usePrefs } from '../../lib/prefs';
import { e2eMode } from './director';

const counted = new Set<string>();

interface Props {
  value: number;
  currency?: string;
  /** Count up from 0 the first time this key is shown in the session. */
  countUpKey?: string;
  /** 'up' glows gold (money arriving), 'down' rolls in red (undo). Defaults by direction. */
  tone?: 'auto' | 'none';
  className?: string;
  /** Label for screen readers, e.g. "Income this month". */
  label?: string;
  live?: boolean;
  prefix?: string;
  onSettled?: () => void;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const BASE_MS = 700;
const STEP_MS = 90;

export function AnimatedNumber({
  value,
  currency,
  countUpKey,
  tone = 'auto',
  className = '',
  label,
  live = false,
  prefix = '',
  onSettled,
}: Props) {
  const { motionReduced } = usePrefs();
  const instant = motionReduced || e2eMode;
  const firstTime = !!countUpKey && !counted.has(countUpKey) && !instant;
  const [shown, setShown] = useState(firstTime ? 0 : value);
  const [settled, setSettled] = useState(value);
  const [toneClass, setToneClass] = useState('');
  const prev = useRef(shown);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useLayoutEffect(() => {
    if (countUpKey) counted.add(countUpKey);
  }, [countUpKey]);

  const settledCb = useRef(onSettled);
  useLayoutEffect(() => {
    settledCb.current = onSettled;
  });

  useEffect(() => {
    if (value === prev.current) return;
    const goingUp = value > prev.current;
    const digits = formatNumber(value).replace(/\D/g, '').length;
    const total = instant ? 0 : BASE_MS + digits * STEP_MS + 150;
    // start on the next frame so the first-load count-up transitions from 0. `prev` only moves
    // once the frame applies: a re-run effect (StrictMode, new props) must not skip the change.
    const raf = requestAnimationFrame(() => {
      prev.current = value;
      setShown(value);
      if (tone === 'auto' && !instant) setToneClass(goingUp ? 'odo-up' : 'odo-down');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setToneClass('');
        setSettled(value);
        settledCb.current?.();
      }, total);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, tone, instant]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const text = formatNumber(Math.abs(shown));
  const chars = text.split('');
  let digitIndex = 0;
  const digitCount = chars.filter((c) => /\d/.test(c)).length;
  const full = `${prefix}${shown < 0 ? '−' : ''}${currency ?? ''}${text}`;

  return (
    <span className={`odo num ${toneClass} ${instant ? 'odo-instant' : ''} ${className}`}>
      <span aria-hidden="true" className="odo-row">
        {prefix && <span className="odo-static">{prefix}</span>}
        {shown < 0 && <span className="odo-static">−</span>}
        {currency && <span className="odo-currency">{currency}</span>}
        {chars.map((ch, i) => {
          if (!/\d/.test(ch)) {
            return (
              <span key={`s${chars.length - i}`} className="odo-static">
                {ch}
              </span>
            );
          }
          const fromRight = digitCount - 1 - digitIndex++;
          const d = Number(ch);
          return (
            <span key={`d${chars.length - i}`} className="odo-col">
              <span
                className="odo-strip"
                style={{
                  transform: `translate3d(0, ${-d * 10}%, 0)`,
                  transitionDuration: `${BASE_MS + fromRight * STEP_MS}ms`,
                }}
              >
                {DIGITS.map((x) => (
                  <span key={x}>{x}</span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
      <span className="sr-only">{label ? `${label}: ${full}` : full}</span>
      {live && (
        <span className="sr-only" aria-live="polite">
          {`${prefix}${currency ?? ''}${formatNumber(settled)}`}
        </span>
      )}
    </span>
  );
}

/** Plain count (no odometer) for small numbers such as "auto-ends in 3 days". */
export function CountNumber({ value, className = '' }: { value: number; className?: string }) {
  return <AnimatedNumber value={value} className={className} tone="none" />;
}
