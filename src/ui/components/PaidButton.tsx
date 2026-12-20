/**
 * The Paid button (UI_PLAN animation 6), the app's signature moment.
 *  press  → squish to 94% + ripple from the finger
 *  morph  → letters melt, the pill becomes a mint-rimmed circle (layout morph)
 *  fill   → mint liquid rises with a wobbling SVG wave
 *  check  → a white check draws itself, the circle pops (bouncy)
 *  burst  → shockwave + 16 sparkles (ParticleLayer, through the MotionDirector budget)
 *  erase  → `onSettled('paid')` after the check holds; the row dissolves (parent)
 * Optimistic: the morph/check play at once, but `onSettled` only fires once the server confirms.
 * On failure the check un-draws and the pill springs back (`onPay` rejects; the parent toasts).
 * A partial payment ends in an amber chip instead (`onPay` resolves 'partial').
 * Ignores presses while its own request runs. Reduced motion: 150 ms cross-fade to a mint chip.
 */
import { AnimatePresence, m } from 'motion/react';
import { Check } from 'lucide-react';
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { usePrefs } from '../../lib/prefs';
import { centerOf, fx, haptic } from '../motion/effects';
import { getTier, wait } from '../motion/director';
import { bouncy, fade, snappy } from '../motion/presets';
import { useOnline } from './controls';

type Phase = 'idle' | 'working' | 'confirmed' | 'partial';
export type PayOutcome = 'paid' | 'partial';

interface Props {
  /** "Mark Rafi's November salary paid" */
  ariaLabel: string;
  /** Saves the payment. Resolve 'partial' when less than owed was recorded; reject on failure. */
  onPay: () => Promise<PayOutcome>;
  /** Called once the animation has played and the server confirmed. */
  onSettled?: (outcome: PayOutcome, el: HTMLElement | null) => void;
  /** Long-press shortcut (Partial payment). Never the only way: the ⋯ menu has it too. */
  onLongPress?: () => void;
  overdue?: boolean;
  disabled?: boolean;
  /** Larger button for "Mark 3 paid". */
  label?: string;
  wide?: boolean;
  /** Lets a sheet (Partial payment) play this button's animation with its own save call. */
  controlRef?: { current: PaidControl | null };
}

export interface PaidControl {
  run: (pay: () => Promise<PayOutcome>) => void;
}

// Light sweeps run only on visible buttons, in three staggered phases (≤2 at once).
let sweepIndex = 0;
const io =
  typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver((entries) => {
        for (const e of entries) e.target.classList.toggle('sweep', e.isIntersecting);
      })
    : null;

const CHECK_PATH = 'M10.5 18.5 L15.5 23.5 L25.5 12.5';

export function PaidButton({ ariaLabel, onPay, onSettled, onLongPress, overdue, disabled, label = 'Paid', wide, controlRef }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [ripple, setRipple] = useState<{ x: number; y: number; k: number } | null>(null);
  const busy = useRef(false);
  const ref = useRef<HTMLButtonElement>(null);
  const press = useRef<{ t: ReturnType<typeof setTimeout> | null; long: boolean }>({ t: null, long: false });
  const { motionReduced } = usePrefs();
  const online = useOnline();
  const mounted = useRef(true);
  const clipId = `paid-clip-${useId().replace(/:/g, '')}`;

  useEffect(() => {
    const el = ref.current;
    if (!el || !io) return;
    el.style.setProperty('--sweep-delay', `${(sweepIndex++ % 3) * 2}s`);
    io.observe(el);
    return () => io.unobserve(el);
  }, [phase]);
  useEffect(() => {
    // set on every mount: StrictMode (dev) mounts, unmounts and mounts again
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (controlRef) controlRef.current = { run: (pay) => void run(pay) };
  });

  async function run(pay: () => Promise<PayOutcome> = onPay) {
    if (busy.current || disabled || !online) return;
    busy.current = true;
    haptic(10);
    setPhase('working');
    const started = performance.now();
    const burst = () => {
      const el = ref.current;
      const particles = fx();
      if (el && particles && getTier() !== 'reduced') void particles.sparkleBurst(centerOf(el));
    };
    try {
      const outcome = await pay();
      if (!mounted.current) return;
      // let the fill + check play before the burst even when the server is quick
      const elapsed = performance.now() - started;
      if (!motionReduced) await wait(Math.max(0, 400 - elapsed));
      if (outcome === 'partial') {
        setPhase('partial');
        await wait(motionReduced ? 150 : 700);
        busy.current = false;
        if (mounted.current) setPhase('idle');
        onSettled?.('partial', ref.current);
        return;
      }
      setPhase('confirmed');
      haptic([10, 30, 20]);
      burst();
      await wait(motionReduced ? 150 : 650); // the check holds for a beat
      onSettled?.('paid', ref.current);
    } catch {
      busy.current = false;
      if (mounted.current) setPhase('idle'); // check un-draws, pill springs back
    }
  }

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setRipple({ x: e.clientX - r.left, y: e.clientY - r.top, k: Date.now() });
    press.current.long = false;
    if (onLongPress) {
      press.current.t = setTimeout(() => {
        press.current.long = true;
        haptic(15);
        onLongPress();
      }, 520);
    }
  };
  const clearPress = () => {
    if (press.current.t) clearTimeout(press.current.t);
    press.current.t = null;
  };

  const working = phase === 'working' || phase === 'confirmed';
  const t = motionReduced ? fade : snappy;

  if (motionReduced && working) {
    return (
      <span className={wide ? 'flex w-full justify-center' : 'paid-slot'}>
        <m.span className="paid-chip-done" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={fade} role="status">
          <Check size={14} strokeWidth={3} aria-hidden="true" /> Paid
        </m.span>
      </span>
    );
  }

  return (
    <span className={wide ? 'flex w-full justify-center' : 'paid-slot'}>
      <m.button
        ref={ref}
        type="button"
        layout
        aria-label={ariaLabel}
        aria-busy={working}
        disabled={disabled || !online}
        onClick={() => {
          if (press.current.long) return; // long-press already opened Partial payment
          void run();
        }}
        onPointerDown={onPointerDown}
        onPointerUp={clearPress}
        onPointerLeave={clearPress}
        onPointerCancel={clearPress}
        onContextMenu={(e) => onLongPress && e.preventDefault()}
        whileTap={working ? undefined : { scale: 0.94 }}
        transition={{ layout: motionReduced ? fade : { type: 'spring', stiffness: 420, damping: 28 } }}
        className={`paid-btn no-callout tap-44 ${working ? 'is-circle' : 'shine'} ${overdue && !working ? 'overdue' : ''} ${wide && !working ? 'btn-block' : ''}`}
        style={{ borderRadius: 999 }}
      >
        {/* ripple from the finger */}
        {ripple && !working && (
          <m.span
            key={ripple.k}
            className="paid-ripple"
            style={{ left: ripple.x, top: ripple.y }}
            initial={{ scale: 0, opacity: 0.6 }}
            animate={{ scale: 9, opacity: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            onAnimationComplete={() => setRipple(null)}
          />
        )}
        <AnimatePresence mode="popLayout" initial={false}>
          {phase === 'idle' && (
            <m.span
              key="label"
              layout="position"
              className="relative"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8, filter: 'blur(2px)', transition: { duration: 0.18 } }}
              transition={t}
            >
              {label}
            </m.span>
          )}
          {phase === 'partial' && (
            <m.span key="partial" className="relative text-xs" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              ◑
            </m.span>
          )}
          {working && (
            <m.svg
              key="fill"
              viewBox="0 0 36 36"
              width="36"
              height="36"
              className="absolute inset-0"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, scale: phase === 'confirmed' ? [1, 1.14, 1] : 1 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ opacity: { duration: 0.12 }, scale: bouncy }}
            >
              <defs>
                <clipPath id={clipId}>
                  <circle cx="18" cy="18" r="16" />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipId})`}>
                {/* liquid rises; the wave surface wobbles sideways */}
                <m.g initial={{ y: 34 }} animate={{ y: 4 }} transition={{ duration: 0.32, delay: 0.12, ease: [0.3, 0.7, 0.4, 1] }}>
                  <m.path
                    d="M-36 4 Q-27 0 -18 4 T0 4 T18 4 T36 4 T54 4 V40 H-36 Z"
                    fill="#34d399"
                    animate={{ x: [0, 18] }}
                    transition={{ duration: 0.7, repeat: Infinity, ease: 'linear' }}
                  />
                </m.g>
              </g>
              <m.path
                d={CHECK_PATH}
                fill="none"
                stroke="#fff"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                exit={{ pathLength: 0 }}
                transition={{ duration: 0.25, delay: 0.3, ease: 'easeOut' }}
              />
            </m.svg>
          )}
        </AnimatePresence>
      </m.button>
    </span>
  );
}
