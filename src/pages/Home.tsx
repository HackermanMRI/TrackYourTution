/**
 * Home (UI_PLAN §5.2): view-only dashboard.
 *  hero "Income this month" (odometer, count-up once per session) + "left to collect"
 *  → Update status (only when someone needs Continue/End) → Overdue students → This month → last month.
 * Replay by diff (animation 15/16): Home redraws the dashboard it showed last time, fetches the new
 * one and, for each student whose received-this-month total changed, flies money spirits from the
 * name into the hero while the name dissolves and the rows below slide up. A tap skips to the end.
 */
import { AnimatePresence, m, useAnimate } from 'motion/react';
import {
  BellRing,
  Check,
  ChevronDown,
  Hourglass,
  Mars,
  PartyPopper,
  TriangleAlert,
  UserPlus,
  Venus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CycleView, Dashboard, OverdueStudent } from '../../shared/api-types';
import { STATUS_ORDER } from '../../shared/billing';
import { formatMoney, monthName, monthYear, shortMonth } from '../../shared/format';
import { markUnpaid } from '../lib/actions';
import { setBadges } from '../lib/badges';
import { usePrefs } from '../lib/prefs';
import { navigate } from '../lib/router';
import { Q, useQuery } from '../lib/store';
import { diffWaves, getLastShown, setLastShown, type Wave } from '../hooks/dashboardDiff';
import { useAutoEnded } from '../hooks/useAutoEnded';
import { setMood } from '../ui/components/AuroraBackground';
import { CardSkeleton, Empty, plural, ProgressRing, Skeleton, StatusChip } from '../ui/components/controls';
import { PullToRefresh } from '../ui/components/PullToRefresh';
import { useTopBar } from '../ui/components/TopBar';
import { AnimatedNumber } from '../ui/motion/AnimatedNumber';
import { enqueue, getTier, wait } from '../ui/motion/director';
import { DissolveText, dissolveExit } from '../ui/motion/Dissolve';
import { centerOf, fx, loadEffects } from '../ui/motion/effects';
import { bouncy, fade, smooth, snappy, staggerDelay } from '../ui/motion/presets';

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Dhaka' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const sortRows = (rows: CycleView[]) =>
  [...rows].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** The current dashboard with these students' rows taken from the fresh one (one replay wave). */
function mergeStudents(cur: Dashboard, next: Dashboard, ids: Set<number>): Dashboard {
  const swap = (a: CycleView[], b: CycleView[]) => sortRows([...a.filter((r) => !ids.has(r.student_id)), ...b.filter((r) => ids.has(r.student_id))]);
  const lastRows = swap(cur.lastMonth.rows, next.lastMonth.rows);
  const thisRows = swap(cur.thisMonth.rows, next.thisMonth.rows);
  const overdue = next.overdue.filter((o) => ids.has(o.student_id) || cur.overdue.some((c) => c.student_id === o.student_id));
  const kept = cur.overdue.filter((o) => !ids.has(o.student_id));
  const merged = overdue.map((o) => (ids.has(o.student_id) ? o : (kept.find((k) => k.student_id === o.student_id) ?? o)));
  return {
    ...cur,
    lastMonth: { rows: lastRows, expected: sum(lastRows.map((r) => r.amount_due)), collected: sum(lastRows.map((r) => r.paid)), remaining: sum(lastRows.map((r) => r.remaining)) },
    thisMonth: { rows: thisRows, expected: sum(thisRows.map((r) => r.amount_due)) },
    overdue: merged,
  };
}

const SHAKE_KEY = 'tyt:overdue-shake';

export function Home() {
  const { data, initialLoading, error, refetch } = useQuery<Dashboard>(...Q.dashboard);
  const { motionReduced } = usePrefs();
  const [shown, setShown] = useState<Dashboard | null>(() => getLastShown());
  const [heroOverride, setHeroOverride] = useState<number | null>(null);
  const [plus, setPlus] = useState<{ amount: number; k: number } | null>(null);
  const [flashing, setFlashing] = useState<number | null>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  const [overdueEmptied, setOverdueEmptied] = useState(false);
  const [heroScope, animateHero] = useAnimate<HTMLDivElement>();
  const pillRef = useRef<HTMLSpanElement>(null);
  const handled = useRef<Dashboard | null>(null);
  const heroVisibleRef = useRef(true);

  useAutoEnded(data?.autoEnded);

  useEffect(() => {
    if (data) setBadges(data.badges);
  }, [data]);

  useEffect(() => {
    if (shown) setMood(shown.mood);
  }, [shown]);

  const ready = !!(shown ?? data);
  // compact income pill in the top bar once the hero scrolls away (and as the spirits' target)
  useEffect(() => {
    const el = heroScope.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      heroVisibleRef.current = !!e?.isIntersecting;
      setHeroVisible(!!e?.isIntersecting);
    }, { rootMargin: '-60px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ready, heroScope]);

  const bump = useCallback(() => {
    const el = heroScope.current;
    if (!el || getTier() === 'reduced') return;
    void animateHero(el, { scale: [1, 1.08, 0.98, 1] }, { duration: 0.32, ease: 'easeOut' });
  }, [animateHero, heroScope]);

  // ── replay by diff ──
  useEffect(() => {
    if (!data || handled.current === data) return;
    handled.current = data;
    const prev = getLastShown();
    setLastShown(data); // leaving mid-replay never replays the same change twice
    const waves = diffWaves(prev, data);
    if (!prev || waves.length === 0) {
      if (prev && prev.overdue.length > 0 && data.overdue.length === 0) setOverdueEmptied(true);
      setShown(data);
      setHeroOverride(null);
      return;
    }
    const finish = () => {
      setShown(data);
      setHeroOverride(null);
      setFlashing(null);
      if (prev.overdue.length > 0 && data.overdue.length === 0) setOverdueEmptied(true);
    };
    setShown(prev);
    void loadEffects();
    void enqueue({
      name: 'home-replay',
      priority: 1,
      finalize: finish,
      run: async ({ signal, tier }) => {
        let cur = prev;
        let hero = prev.income.thisMonth;
        setHeroOverride(hero);
        const doneIds = new Set<number>();
        await wait(motionReduced ? 0 : 350, signal); // let the old dashboard settle in first
        for (const w of waves) {
          if (signal.aborted) break;
          const ids = w.merged
            ? new Set(Object.keys({ ...prev.income.byStudent, ...data.income.byStudent }).map(Number).filter((id) => !doneIds.has(id) && !waves.some((x) => x.student_id === id && !x.merged)))
            : new Set([w.student_id]);
          ids.forEach((id) => doneIds.add(id));
          const particles = fx();
          if (tier === 'reduced' || !particles) {
            hero += w.amount;
            setHeroOverride(hero);
            if (w.amount > 0) setPlus({ amount: w.amount, k: Date.now() });
            cur = mergeStudents(cur, data, ids);
            setShown(cur);
            await wait(tier === 'reduced' ? 450 : 300, signal);
            continue;
          }
          await playWave(w, hero, particles, signal, (v) => {
            hero = v;
            setHeroOverride(v);
          });
          hero = Math.max(hero, 0);
          cur = mergeStudents(cur, data, ids);
          setFlashing(null);
          setShown(cur); // the name dissolves, the rows below slide up
          await wait(300, signal);
        }
        finish();
      },
    });

    async function playWave(
      w: Wave,
      base: number,
      particles: NonNullable<ReturnType<typeof fx>>,
      signal: AbortSignal,
      setHero: (v: number) => void,
    ) {
      const nameEl = w.merged ? null : document.querySelector<HTMLElement>(`[data-student-name="${w.student_id}"]`);
      const inView = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
      };
      // all reads before writes: measure origin and target once per wave
      const from = nameEl && inView(nameEl)
        ? centerOf(nameEl)
        : { x: window.innerWidth * 0.62, y: window.innerHeight - 100 }; // above the Salary tab
      const targetEl = heroVisibleRef.current ? heroScope.current : pillRef.current;
      const to = targetEl ? centerOf(targetEl) : { x: window.innerWidth / 2, y: 120 };
      if (w.amount > 0) {
        if (!w.merged) setFlashing(w.student_id);
        let landed = 0;
        await particles.spirits(from, to, {
          onHit: (i, total) => {
            if (signal.aborted) return;
            landed = Math.round((w.amount * (i + 1)) / total);
            setHero(base + landed);
            bump();
          },
        });
        setHero(base + w.amount);
        setPlus({ amount: w.amount, k: Date.now() });
      } else {
        setHero(base + w.amount); // rolls down in red
        await particles.spirits(to, from, { reverse: true });
      }
    }
  }, [data, bump, heroScope, motionReduced]);

  const d = shown ?? data ?? null;
  const heroValue = heroOverride ?? d?.income.thisMonth ?? 0;

  useTopBar({
    title: greeting(),
    trailing: (
      <AnimatePresence>
        {d && !heroVisible && (
          <m.span
            ref={pillRef}
            className="mr-1 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold"
            style={{ boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / .14)' }}
            initial={{ y: -30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -30, opacity: 0 }}
            transition={motionReduced ? fade : snappy}
          >
            <span className="text-xs font-medium text-lo">Income</span>
            <AnimatedNumber value={heroValue} currency={d.currency} />
          </m.span>
        )}
      </AnimatePresence>
    ),
  });

  if (error && !d) {
    return (
      <div className="page">
        <Empty icon={TriangleAlert} title="Couldn’t load your dashboard" text={error.message} action={<button type="button" className="btn btn-primary" onClick={() => void refetch()}>Try again</button>} />
      </div>
    );
  }

  if (initialLoading || !d) {
    return (
      <div className="page space-y-4" aria-busy="true">
        <div className="flex flex-col items-center py-6">
          <Skeleton className="mb-3 h-12 w-48" />
          <Skeleton className="mb-2 h-4 w-32" />
          <Skeleton className="h-4 w-40" />
        </div>
        <CardSkeleton rows={2} />
        <CardSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="page">
      <PullToRefresh onRefresh={refetch} />
      <p className="mb-1 text-center text-sm font-medium text-lo">{monthYear(d.month)}</p>

      {/* ── hero ── */}
      <section aria-label="Income this month" className="relative mb-6 flex flex-col items-center pb-2 pt-3 text-center">
        <div
          ref={heroScope}
          className="relative"
          data-income-target
        >
          <AnimatedNumber
            value={heroValue}
            currency={d.currency}
            countUpKey="home-income"
            label="Income this month"
            live
            className="font-display text-hero font-bold"
          />
          <AnimatePresence>
            {plus && (
              <m.span
                key={plus.k}
                className="num absolute -right-3 top-0 translate-x-full text-base font-bold text-gold"
                initial={{ opacity: 0, y: 8, scale: 0.8 }}
                animate={{ opacity: [0, 1, 1, 0], y: [8, 0, -10, -26], scale: 1 }}
                transition={{ duration: motionReduced ? 1.2 : 1.4, times: [0, 0.15, 0.7, 1] }}
                onAnimationComplete={() => setPlus(null)}
                aria-hidden="true"
              >
                +{formatMoney(plus.amount, d.currency)}
              </m.span>
            )}
          </AnimatePresence>
        </div>
        <p className="mt-1 text-sm font-medium uppercase tracking-wide text-lo">income this month</p>
        <p className="mt-2 text-sm text-lo">
          <AnimatedNumber value={d.income.leftToCollect} currency={d.currency} countUpKey="home-left" tone="none" className="font-semibold text-hi" /> left to collect
        </p>
      </section>

      {!d.hasStudents ? (
        <Empty
          icon={UserPlus}
          title="Add your first student"
          text="Your income, dues and overdue months will show up here."
          action={<button type="button" className="btn btn-primary shine" onClick={() => navigate('/students?add=new')}>Add student</button>}
        />
      ) : (
        <div className="space-y-4">
          {d.statusUpdates.length > 0 && <StatusUpdates d={d} />}
          {d.overdue.length > 0 ? (
            <OverdueCard d={d} flashing={flashing} />
          ) : (
            overdueEmptied && <AllClear />
          )}
          <ThisMonth d={d} flashing={flashing} />
          <LastMonth d={d} flashing={flashing} />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────── cards ───────────────────────────────

function Card({ children, className = '', label }: { children: React.ReactNode; className?: string; label: string }) {
  return (
    <m.section aria-label={label} layout="position" className={`frost p-4 ${className}`} transition={smooth}>
      {children}
    </m.section>
  );
}

function StatusUpdates({ d }: { d: Dashboard }) {
  return (
    <Card label="Update status">
      <button type="button" className="mb-1 flex min-h-[44px] w-full items-center gap-2 text-left" onClick={() => navigate('/students')}>
        <BellRing size={18} className="text-violet" aria-hidden="true" />
        <h2 className="flex-1 font-display text-base font-semibold">Update status ({d.statusUpdates.length})</h2>
      </button>
      <ul>
        {d.statusUpdates.map((u) => {
          const last = u.daysLeft <= 0;
          return (
            <li key={u.tuition_id}>
              <button type="button" className="row w-full text-left" onClick={() => navigate('/students')}>
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-semibold">{u.name}</span>
                  <span className="text-lo"> · {monthName(u.period_month)} done</span>
                </span>
                <span className={`chip ${last ? 'chip-overdue' : ''}`}>
                  <Hourglass size={13} aria-hidden="true" />
                  {last ? 'last day' : plural(u.daysLeft + 1, 'day')}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function flashSpeed(count: number) {
  return count >= 3 ? '0.6s' : count === 2 ? '0.9s' : '1.2s';
}

function OverdueCard({ d, flashing }: { d: Dashboard; flashing: number | null }) {
  const { motionReduced } = usePrefs();
  const [settled, setSettled] = useState(motionReduced);
  const [headScope, animateHead] = useAnimate<HTMLDivElement>();

  // dots flash for 6 s after Home appears, then settle (alarm budget)
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 6000);
    return () => clearTimeout(t);
  }, []);
  // header shakes once, at most once per day
  useEffect(() => {
    if (motionReduced) return;
    try {
      if (localStorage.getItem(SHAKE_KEY) === d.today) return;
      localStorage.setItem(SHAKE_KEY, d.today);
    } catch {
      return;
    }
    void enqueue({
      name: 'overdue-shake',
      priority: 2,
      run: async () => {
        if (headScope.current) await animateHead(headScope.current, { x: [0, -6, 6, -4, 4, 0] }, { duration: 0.5 });
      },
    });
  }, [animateHead, headScope, d.today, motionReduced]);

  const highlight = (o: OverdueStudent) => navigate(`/salary?tab=unpaid&highlight=${o.cycle_ids.join(',')}`);

  return (
    <Card label="Overdue students" className="frost-danger">
      <div ref={headScope} className="mb-1 flex items-center gap-2">
        <TriangleAlert size={18} className="text-overdue" aria-hidden="true" />
        <h2 className="font-display text-base font-semibold">
          Overdue students (<AnimatedNumber value={d.overdue.length} tone="none" />)
        </h2>
      </div>
      <ul>
        <AnimatePresence mode="popLayout" initial={false}>
          {d.overdue.map((o) => (
            <m.li key={o.student_id} layout="position" exit={dissolveExit(motionReduced)} transition={smooth}>
              <button type="button" onClick={() => highlight(o)} className={`row w-full text-left ${o.count >= 3 ? 'row-alarm' : ''}`}>
                <span className={`overdue-dot ${settled ? '' : 'flashing'}`} style={{ ['--flash' as string]: flashSpeed(o.count) }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate font-semibold ${flashing === o.student_id ? 'text-gold' : ''}`} data-student-name={o.student_id}>
                    <DissolveText text={o.name} />
                  </span>
                  <span className="block text-sm text-overdue">
                    <AnimatedNumber value={o.count} tone="none" /> {o.count === 1 ? 'month' : 'months'} overdue
                  </span>
                  <span className="flex flex-wrap gap-x-1 text-caption text-lo">
                    <AnimatePresence mode="popLayout" initial={false}>
                      {o.months.map((mo, i) => (
                        <m.span key={mo} layout="position" exit={dissolveExit(motionReduced)}>
                          <DissolveText text={`${shortMonth(mo)}${i < o.months.length - 1 ? ' ·' : ''}`} />
                        </m.span>
                      ))}
                    </AnimatePresence>
                  </span>
                </span>
                <AnimatedNumber value={o.total} currency={d.currency} className="font-display text-lg font-bold text-hi" tone="none" />
                <span className="sr-only">. Open in Salary</span>
              </button>
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
    </Card>
  );
}

function AllClear() {
  const ref = useRef<HTMLDivElement>(null);
  const { motionReduced } = usePrefs();
  useEffect(() => {
    if (motionReduced) return;
    const t = setTimeout(() => ref.current && void fx()?.twinkle(centerOf(ref.current), 8), 250);
    return () => clearTimeout(t);
  }, [motionReduced]);
  return (
    <m.div
      ref={ref}
      layout
      className="frost flex items-center justify-center gap-2 px-4 py-3 font-semibold text-paid"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={motionReduced ? fade : bouncy}
      role="status"
    >
      <PartyPopper size={18} aria-hidden="true" /> No overdue students
    </m.div>
  );
}

const DOT: Record<string, string> = {
  overdue: 'bg-overdue',
  due: 'bg-due',
  partial: 'bg-due',
  upcoming: 'bg-upcoming',
  paid: 'bg-paid',
  waived: 'bg-upcoming',
};

function GenderIcon({ g }: { g: 'male' | 'female' }) {
  return g === 'female' ? (
    <Venus size={14} className="text-female" aria-label="female" />
  ) : (
    <Mars size={14} className="text-male" aria-label="male" />
  );
}

function ThisMonth({ d, flashing }: { d: Dashboard; flashing: number | null }) {
  const { motionReduced } = usePrefs();
  if (d.thisMonth.rows.length === 0) return null;
  return (
    <Card label={`This month, ${monthName(d.month)}`}>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="truncate font-display text-base font-semibold">This month · {monthName(d.month)}</h2>
        <span className="flex-none whitespace-nowrap text-sm text-lo">
          <AnimatedNumber value={d.thisMonth.expected} currency={d.currency} tone="none" /> expected
        </span>
      </div>
      <ul>
        {d.thisMonth.rows.map((r, i) => (
          <m.li
            key={r.id}
            className="row"
            initial={motionReduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...smooth, delay: staggerDelay(i) }}
          >
            <span className={`h-2.5 w-2.5 flex-none rounded-full ${DOT[r.status]}`} aria-hidden="true" />
            <span className={`min-w-0 flex-1 truncate font-medium ${flashing === r.student_id ? 'text-gold' : ''}`}>{r.name}</span>
            <GenderIcon g={r.gender} />
            <span className="num w-20 text-right font-semibold">{formatMoney(r.amount_due, d.currency)}</span>
            <span className="sr-only">{r.status}</span>
          </m.li>
        ))}
      </ul>
    </Card>
  );
}

function LastMonth({ d, flashing }: { d: Dashboard; flashing: number | null }) {
  const { motionReduced } = usePrefs();
  const [open, setOpen] = useState(false);
  const lm = d.lastMonth;
  const unpaid = useMemo(() => lm.rows.filter((r) => r.status !== 'paid' && r.status !== 'waived'), [lm.rows]);
  const paid = useMemo(() => lm.rows.filter((r) => r.status === 'paid' || r.status === 'waived'), [lm.rows]);
  if (lm.rows.length === 0) return null;
  const allPaid = lm.remaining === 0;

  return (
    <Card label={`${monthName(d.prevMonth)}, ${allPaid ? 'all paid' : 'collecting'}`}>
      <div className="mb-2 flex items-center gap-4">
        <ProgressRing value={lm.collected} max={lm.expected} label={`${formatMoney(lm.collected, d.currency)} of ${formatMoney(lm.expected, d.currency)} collected`}>
          <span className="num text-xs font-bold">{lm.expected ? Math.round((lm.collected / lm.expected) * 100) : 0}%</span>
        </ProgressRing>
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold">
            {monthName(d.prevMonth)} · {allPaid ? 'all paid' : 'collecting'}
          </h2>
          <p className="text-sm text-lo">
            <AnimatedNumber value={lm.collected} currency={d.currency} tone="none" className="font-semibold text-hi" /> of {formatMoney(lm.expected, d.currency)}
          </p>
        </div>
      </div>
      <ul>
        <AnimatePresence mode="popLayout" initial={false}>
          {unpaid.map((r) => (
            <m.li key={r.id} layout="position" className="row" exit={dissolveExit(motionReduced)} transition={smooth}>
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-semibold transition-colors ${flashing === r.student_id ? 'text-gold' : ''}`} data-student-name={r.student_id}>
                  <DissolveText text={r.name} />
                </span>
                {r.status === 'partial' ? (
                  <span className="num block text-caption text-lo">
                    {formatMoney(r.paid, d.currency)} of {formatMoney(r.amount_due, d.currency)}
                  </span>
                ) : (
                  <span className="num block text-caption text-lo">{formatMoney(r.amount_due, d.currency)}</span>
                )}
              </span>
              <StatusChip cycle={r} currency={d.currency} />
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
      {paid.length > 0 && (
        <div className="mt-1 border-t border-white/[.06] pt-1">
          <button type="button" className="row w-full text-left" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <Check size={16} className="text-paid" aria-hidden="true" />
            <span className="flex-1 font-semibold text-paid">
              Paid (<AnimatedNumber value={paid.length} tone="none" />)
            </span>
            <span className="num text-sm text-lo">{formatMoney(sum(paid.map((r) => r.paid)), d.currency)}</span>
            <m.span animate={{ rotate: open ? 180 : 0 }} transition={motionReduced ? fade : snappy}>
              <ChevronDown size={18} className="text-lo" aria-hidden="true" />
            </m.span>
          </button>
          <AnimatePresence initial={false}>
            {open && (
              <m.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={motionReduced ? fade : smooth} className="overflow-hidden">
                {paid.map((r) => (
                  <li key={r.id} className="row">
                    <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                    <StatusChip cycle={r} currency={d.currency} detail />
                    {r.status === 'paid' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => markUnpaid(r).catch(() => {})}
                        aria-label={`Mark ${r.name}’s ${monthName(r.period_month)} unpaid`}
                      >
                        Mark unpaid
                      </button>
                    )}
                  </li>
                ))}
              </m.ul>
            )}
          </AnimatePresence>
        </div>
      )}
    </Card>
  );
}

