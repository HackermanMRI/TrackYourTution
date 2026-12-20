/**
 * Lifetime (UI_PLAN §5.5, animation 12): the hero total counts up while its ring draws itself,
 * stat tiles, a 12-month bar chart by month earned (crown on the best month), income by student,
 * outstanding dues, average per month and the longest-running tuition.
 */
import { m } from 'motion/react';
import { Crown, Hourglass, Infinity as InfinityIcon, Mars, TrendingUp, TriangleAlert, Users, Venus, Wallet } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';
import type { Lifetime as LifetimeData } from '../../shared/api-types';
import { formatMoney, shortMonthYear } from '../../shared/format';
import { setBadges } from '../lib/badges';
import { usePrefs } from '../lib/prefs';
import { Q, useCurrency, useQuery } from '../lib/store';
import { BarChart } from '../ui/components/BarChart';
import { CardSkeleton, Empty, ProgressRing, Skeleton } from '../ui/components/controls';
import { PullToRefresh } from '../ui/components/PullToRefresh';
import { useTopBar } from '../ui/components/TopBar';
import { AnimatedNumber } from '../ui/motion/AnimatedNumber';
import { fade, smooth, staggerDelay } from '../ui/motion/presets';

export function Lifetime() {
  const { data, initialLoading, error, refetch } = useQuery<LifetimeData>(...Q.lifetime);
  const currency = useCurrency();
  const { motionReduced } = usePrefs();
  useTopBar({ title: 'Lifetime' });
  useEffect(() => setBadges(undefined), []);

  const best12 = useMemo(() => {
    if (!data) return null;
    return data.months.reduce<{ month: string; total: number } | null>((b, x) => (x.total > 0 && (!b || x.total > b.total) ? x : b), null)?.month ?? null;
  }, [data]);

  if (error && !data) {
    return (
      <div className="page">
        <Empty icon={TriangleAlert} title="Couldn’t load lifetime" text={error.message} action={<button type="button" className="btn btn-primary" onClick={() => void refetch()}>Try again</button>} />
      </div>
    );
  }
  if (initialLoading || !data) {
    return (
      <div className="page space-y-4" aria-busy="true">
        <div className="flex flex-col items-center py-6">
          <Skeleton className="mb-3 h-28 w-28 rounded-full" />
          <Skeleton className="h-10 w-44" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <CardSkeleton rows={3} />
      </div>
    );
  }

  if (data.total === 0 && data.students.total === 0) {
    return (
      <div className="page">
        <Empty icon={InfinityIcon} title="Your income will show up here" text="Once payments come in, your lifetime totals, best month and top students appear on this page." />
      </div>
    );
  }

  const maxStudent = Math.max(1, ...data.perStudent.map((s) => s.total));
  const rise = (i: number) => (motionReduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: fade } : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { ...smooth, delay: 0.1 + staggerDelay(i) } });

  return (
    <div className="page">
      <PullToRefresh onRefresh={refetch} />
      <section aria-label="Lifetime income" className="mb-6 flex flex-col items-center pt-2 text-center">
        <ProgressRing value={data.total} max={data.total + data.outstanding} size={132} stroke={10} label={`${formatMoney(data.total, currency)} collected, ${formatMoney(data.outstanding, currency)} still owed`}>
          <InfinityIcon size={30} className="text-cyan" aria-hidden="true" />
        </ProgressRing>
        <AnimatedNumber value={data.total} currency={currency} countUpKey="lifetime-total" label="Lifetime income" className="mt-3 font-display text-hero font-bold" />
        <p className="text-sm font-medium uppercase tracking-wide text-lo">lifetime income</p>
        {data.importedFrom && <p className="mt-2 text-caption text-lo">Includes imported history from {shortMonthYear(data.importedFrom)}</p>}
      </section>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <Tile i={0} icon={<Users size={18} className="text-cyan" />} label="Total students" value={<AnimatedNumber value={data.students.total} countUpKey="lt-students" tone="none" />} rise={rise} />
        <Tile i={1} icon={<Crown size={18} className="text-gold" />} label={data.bestMonth ? `Best month · ${shortMonthYear(data.bestMonth.month)}` : 'Best month'} value={data.bestMonth ? formatMoney(data.bestMonth.total, currency) : '–'} rise={rise} />
        <Tile i={2} icon={<Mars size={18} className="text-male" />} label="Male" value={<AnimatedNumber value={data.students.male} countUpKey="lt-male" tone="none" />} rise={rise} />
        <Tile i={3} icon={<Venus size={18} className="text-female" />} label="Female" value={<AnimatedNumber value={data.students.female} countUpKey="lt-female" tone="none" />} rise={rise} />
      </div>

      <m.section {...rise(4)} aria-label="Last 12 months" className="frost mb-4 p-4">
        <h2 className="mb-3 font-display text-base font-semibold">Last 12 months</h2>
        <BarChart months={data.months} best={best12} currency={currency} />
      </m.section>

      {data.perStudent.length > 0 && (
        <m.section {...rise(5)} aria-label="Income by student" className="frost mb-4 p-4">
          <h2 className="mb-2 font-display text-base font-semibold">Income by student</h2>
          <ol>
            {data.perStudent.map((s, i) => (
              <li key={s.student_id} className="py-2">
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium">
                    <span className="num mr-2 text-lo">{i + 1}</span>
                    {s.name}
                  </span>
                  <span className="num text-sm font-semibold">{formatMoney(s.total, currency)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/[.07]" aria-hidden="true">
                  <m.div
                    className="h-full rounded-full"
                    style={{ width: `${(s.total / maxStudent) * 100}%`, originX: 0, background: s.gender === 'female' ? 'var(--gradient-female)' : 'var(--gradient-primary)' }}
                    initial={motionReduced ? { opacity: 0 } : { scaleX: 0 }}
                    animate={motionReduced ? { opacity: 1 } : { scaleX: 1 }}
                    transition={motionReduced ? fade : { ...smooth, delay: 0.3 + staggerDelay(i) }}
                  />
                </div>
              </li>
            ))}
          </ol>
        </m.section>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Tile i={6} icon={<Wallet size={18} className={data.outstanding ? 'text-due' : 'text-paid'} />} label="Outstanding dues" value={formatMoney(data.outstanding, currency)} rise={rise} />
        <Tile i={7} icon={<TrendingUp size={18} className="text-cyan" />} label="Average per month" value={formatMoney(data.averageMonthly, currency)} rise={rise} />
        {data.longest && (
          <div className="col-span-2">
            <Tile
              i={8}
              icon={<Hourglass size={18} className="text-violet" />}
              label={`Longest-running tuition${data.longest.active ? ' · still going' : ''}`}
              value={`${data.longest.name} · ${data.longest.months} ${data.longest.months === 1 ? 'month' : 'months'}`}
              rise={rise}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function Tile({ i, icon, label, value, rise }: { i: number; icon: ReactNode; label: string; value: ReactNode; rise: (i: number) => object }) {
  return (
    <m.div {...rise(i)} className="frost h-full p-4">
      <div className="mb-2" aria-hidden="true">
        {icon}
      </div>
      <p className="num font-display text-lg font-bold">{value}</p>
      <p className="text-caption text-lo">{label}</p>
    </m.div>
  );
}
