/** `?motion=debug`: fps, current tier, live particles and the heavy-sequence queue (UI_PLAN §3.8). */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { directorSnapshot, subscribeDirector } from '../motion/director';

let snap = directorSnapshot();
const sub = (l: () => void) =>
  subscribeDirector(() => {
    snap = directorSnapshot();
    l();
  });

export function DebugOverlay() {
  const s = useSyncExternalStore(sub, () => snap);
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let id = 0;
    const tick = (t: number) => {
      frames++;
      if (t - last >= 1000) {
        setFps(Math.round((frames * 1000) / (t - last)));
        frames = 0;
        last = t;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div
      className="num pointer-events-none fixed left-2 z-[100] rounded-lg bg-black/80 px-2 py-1 font-mono text-[11px] leading-4 text-[#9effc8]"
      style={{ top: 'calc(var(--safe-top) + 60px)' }}
      aria-hidden="true"
    >
      <div>fps {fps}</div>
      <div>tier {s.tier}</div>
      <div>particles {s.particles}/40</div>
      <div>running {s.running ?? '–'}</div>
      <div>queue {s.queue.length ? s.queue.join(', ') : '–'}</div>
    </div>
  );
}

export const debugEnabled = () => new URLSearchParams(location.search).get('motion') === 'debug';
