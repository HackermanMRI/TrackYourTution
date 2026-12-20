/**
 * Pull to refresh (animation 13): a glass droplet stretches as you pull down from the top of the
 * page and pops when released past the threshold. The page sets overscroll-behavior-y: contain
 * (base.css) so the browser's own pull-to-refresh doesn't fight it. Touch only; the data also
 * refreshes on focus, so this is never the only way.
 */
import { m, useMotionValue, useTransform, animate } from 'motion/react';
import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePrefs } from '../../lib/prefs';

const THRESHOLD = 72;

export function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const pull = useMotionValue(0);
  const [refreshing, setRefreshing] = useState(false);
  const { motionReduced } = usePrefs();
  const start = useRef<number | null>(null);
  const scaleY = useTransform(pull, [0, THRESHOLD, THRESHOLD * 2], [0.6, 1.25, 1.4]);
  const scaleX = useTransform(pull, [0, THRESHOLD, THRESHOLD * 2], [0.6, 0.85, 0.8]);
  const y = useTransform(pull, (v) => Math.min(v, THRESHOLD * 1.6) - 40);
  const opacity = useTransform(pull, [0, 24, THRESHOLD], [0, 0.6, 1]);
  const rotate = useTransform(pull, [0, THRESHOLD], [0, 270]);

  useEffect(() => {
    const onStart = (e: TouchEvent) => {
      if (window.scrollY > 0 || refreshing || document.documentElement.dataset.overlay === 'open') return;
      start.current = e.touches[0]!.clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (start.current === null) return;
      const dy = e.touches[0]!.clientY - start.current;
      if (dy <= 0 || window.scrollY > 0) {
        pull.set(0);
        return;
      }
      pull.set(dy * 0.55); // resistance
    };
    const onEnd = async () => {
      if (start.current === null) return;
      start.current = null;
      if (pull.get() >= THRESHOLD) {
        setRefreshing(true);
        void animate(pull, THRESHOLD, { type: 'spring', stiffness: 400, damping: 30 });
        try {
          await onRefresh();
        } finally {
          setRefreshing(false);
          void animate(pull, 0, motionReduced ? { duration: 0.15 } : { type: 'spring', stiffness: 500, damping: 18 });
        }
      } else {
        void animate(pull, 0, { type: 'spring', stiffness: 500, damping: 30 });
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [onRefresh, pull, refreshing, motionReduced]);

  return (
    <m.div
      aria-hidden={!refreshing}
      className="pointer-events-none fixed inset-x-0 z-30 mx-auto flex justify-center"
      style={{ top: 'calc(var(--safe-top) + var(--topbar-h))', y, opacity }}
    >
      <m.div
        className="grid h-11 w-11 place-items-center rounded-full"
        style={{
          scaleX: motionReduced ? 1 : scaleX,
          scaleY: motionReduced ? 1 : scaleY,
          background: 'radial-gradient(circle at 35% 30%, rgb(255 255 255 / .45), rgb(124 92 255 / .55) 45%, rgb(34 211 238 / .35))',
          boxShadow: 'inset 0 1px 0 rgb(255 255 255 / .5), 0 8px 24px -8px rgb(124 92 255 / .8)',
        }}
      >
        <m.span style={{ rotate }} animate={refreshing ? { rotate: [0, 360] } : undefined} transition={refreshing ? { repeat: Infinity, duration: 0.8, ease: 'linear' } : undefined}>
          <RefreshCw size={18} className="text-hi" />
        </m.span>
      </m.div>
      {refreshing && <span className="sr-only" role="status">Refreshing</span>}
    </m.div>
  );
}
