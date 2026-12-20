/**
 * Salary (UI_PLAN §5.4): By month (month wheel, defaults to last month, ring hero) · Unpaid (every
 * unpaid or partly paid cycle, oldest first). Paid buttons, Adjust, ⋯ menu, multi-select for one
 * student, Undo toasts, highlighted rows from Home, and a celebration once a month is all paid.
 *
 * Layout freeze (animation 6): a paid row keeps its (empty) slot while a finger is on the list
 * and for 800 ms after, so the next row's Paid button never slides under your thumb.
 */
import { AnimatePresence, m } from 'motion/react';
import { ListChecks, PartyPopper, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CycleView, MonthView } from '../../shared/api-types';
import { STATUS_ORDER } from '../../shared/billing';
import { addMonths, monthOf } from '../../shared/dates';
import { formatMoney, monthName, monthYear } from '../../shared/format';
import { markUnpaid, onPaymentChange, payBatch, payCycle } from '../lib/actions';
import { clientToday } from '../lib/api';
import { setBadges } from '../lib/badges';
import { usePrefs } from '../lib/prefs';
import { navigate, useRoute } from '../lib/router';
import { Q, useCurrency, useQuery } from '../lib/store';
import { useLayoutFreeze } from '../hooks/layoutFreeze';
import { useAutoEnded } from '../hooks/useAutoEnded';
import { setMood } from '../ui/components/AuroraBackground';
import { CardSkeleton, Empty, ProgressRing, SegmentedControl, useOnline } from '../ui/components/controls';
import { MonthWheel } from '../ui/components/MonthWheel';
import { PaidButton, type PaidControl, type PayOutcome } from '../ui/components/PaidButton';
import { PullToRefresh } from '../ui/components/PullToRefresh';
import { useTopBar } from '../ui/components/TopBar';
import { AnimatedNumber } from '../ui/motion/AnimatedNumber';
import { enqueue, wait } from '../ui/motion/director';
import { condense, dissolveExit } from '../ui/motion/Dissolve';
import { centerOf, fx, loadEffects } from '../ui/motion/effects';
import { fade, smooth } from '../ui/motion/presets';
import { AdjustSheet } from './salary/AdjustSheet';
import { CycleRow } from './salary/CycleRow';
import { PaymentSheet, type PaymentInput } from './salary/PaymentSheet';
import { RowMenu } from './salary/RowMenu';

type Tab = 'month' | 'unpaid';
interface UnpaidView {
  cycles: CycleView[];
  total: number;
  badges: { students: number; salary: number };
}

const CELEBRATED = 'tyt:celebrated';
const sortCycles = (rows: CycleView[]) =>
  [...rows].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name));

export function Salary() {
  const route = useRoute();
  const today = clientToday();
  const current = monthOf(today);
  const [tab, setTab] = useState<Tab>(route.params.get('tab') === 'unpaid' ? 'unpaid' : 'month');
  const [month, setMonth] = useState(route.params.get('month') ?? addMonths(current, -1));
  const highlight = useMemo(() => new Set((route.params.get('highlight') ?? '').split(',').filter(Boolean).map(Number)), [route.params]);

  const monthQ = useQuery<MonthView>(...Q.month(month));
  const unpaidQ = useQuery<UnpaidView>(...Q.unpaid);
  const { motionReduced } = usePrefs();
  const online = useOnline();
  const freeze = useLayoutFreeze();
  const ringRef = useRef<HTMLDivElement>(null);
  const controls = useRef(new Map<number, { current: PaidControl | null }>());

  // rows pressed in this visit: they stay in place (unpaid section) until their slot collapses
  const [pending, setPending] = useState<Set<number>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [menuFor, setMenuFor] = useState<CycleView | null>(null);
  const [adjustFor, setAdjustFor] = useState<CycleView | null>(null);
  const [partialFor, setPartialFor] = useState<CycleView | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const currency = useCurrency();
  const data = tab === 'month' ? monthQ.data : unpaidQ.data;

  useAutoEnded(monthQ.data?.autoEnded);
  useEffect(() => setBadges(data?.badges), [data]);
  useEffect(() => {
    void loadEffects();
  }, []);

  // Undo / Mark unpaid elsewhere: bring the row back (condenses out of dust)
  useEffect(
    () =>
      onPaymentChange((e) => {
        if (e.kind !== 'unpaid') return;
        freeze.restore(String(e.cycle.id));
        setPending((s) => {
          const n = new Set(s);
          n.delete(e.cycle.id);
          return n;
        });
      }),
    [freeze],
  );

  // highlighted rows (from Home's Overdue card) scroll into view
  useEffect(() => {
    if (!highlight.size || !unpaidQ.data) return;
    const first = [...highlight][0];
    requestAnimationFrame(() => document.querySelector(`[data-row="${first}"]`)?.scrollIntoView({ block: 'center', behavior: motionReduced ? 'auto' : 'smooth' }));
  }, [highlight, unpaidQ.data, motionReduced]);

  const allRows = useMemo(() => {
    const rows = tab === 'month' ? (monthQ.data?.cycles ?? []) : (unpaidQ.data?.cycles ?? []);
    return tab === 'month' ? sortCycles(rows) : rows;
  }, [tab, monthQ.data, unpaidQ.data]);

  const isGone = (id: number) => freeze.isGone(String(id));
  const unpaidRows = allRows.filter((r) => (r.status !== 'paid' && r.status !== 'waived') || (pending.has(r.id) && !isGone(r.id)));
  const paidRows = allRows.filter((r) => !unpaidRows.includes(r));
  const selectedStudent = useMemo(() => {
    const first = allRows.find((r) => selected.has(r.id));
    return first?.student_id ?? null;
  }, [allRows, selected]);

  const totals = tab === 'month' && monthQ.data ? monthQ.data.totals : null;

  // ── celebration: the month you're looking at just became all paid ──
  const wasOpen = useRef<Map<string, boolean>>(new Map());
  useEffect(() => {
    if (tab !== 'month' || !totals || !monthQ.data) return;
    const key = monthQ.data.month;
    const prevOpen = wasOpen.current.get(key);
    const open = totals.remaining > 0;
    wasOpen.current.set(key, open);
    if (prevOpen && !open && totals.expected > 0) {
      setMood('paid');
      let done: string[] = [];
      try {
        done = JSON.parse(localStorage.getItem(CELEBRATED) ?? '[]') as string[];
      } catch {
        /* ignore */
      }
      if (done.includes(key)) return;
      try {
        localStorage.setItem(CELEBRATED, JSON.stringify([...done, key].slice(-24)));
      } catch {
        /* ignore */
      }
      void enqueue({ name: 'celebrate', priority: 2, run: async () => void (await fx()?.celebrate()) });
    }
  }, [tab, totals, monthQ.data]);

  // ── paying ──
  const pay = useCallback(
    (c: CycleView, input?: PaymentInput) => async (): Promise<PayOutcome> => {
      setPending((s) => new Set(s).add(c.id));
      try {
        const res = await payCycle(c, {
          ...input,
          retry: () => controls.current.get(c.id)?.current?.run(pay(c, input)),
        });
        if (res.cycle.remaining > 0) {
          setPending((s) => {
            const n = new Set(s);
            n.delete(c.id);
            return n;
          });
          return 'partial';
        }
        return 'paid';
      } catch (e) {
        setPending((s) => {
          const n = new Set(s);
          n.delete(c.id);
          return n;
        });
        throw e;
      }
    },
    [],
  );

  const settled = useCallback(
    (c: CycleView) => (outcome: PayOutcome, el: HTMLElement | null) => {
      const ring = ringRef.current;
      const particles = fx();
      // short version of the money spirits: row → the collected ring
      if (el && ring && particles && outcome === 'paid') void particles.spirits(centerOf(el), centerOf(ring), { count: 6, gap: 40 });
      if (outcome === 'paid') freeze.hold(String(c.id)); // the row erases; the gap closes after 800 ms untouched
    },
    [freeze],
  );

  const submitPartial = (c: CycleView, input: PaymentInput) => {
    const ctl = controls.current.get(c.id)?.current;
    if (ctl) ctl.run(pay(c, input));
    else void pay(c, input)().catch(() => {});
  };

  // ── multi-select ──
  const toggle = (c: CycleView) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(c.id)) n.delete(c.id);
      else n.add(c.id);
      if (n.size === 0) setSelectMode(false);
      return n;
    });
  };
  const startSelect = (c?: CycleView) => {
    setSelectMode(true);
    setSelected(c ? new Set([c.id]) : new Set());
  };
  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
  };
  const paySelected = async (): Promise<PayOutcome> => {
    const cycles = unpaidRows.filter((r) => selected.has(r.id));
    setBatchBusy(true);
    cycles.forEach((c) => setPending((s) => new Set(s).add(c.id)));
    try {
      await payBatch(cycles);
      // each selected row bursts in turn, 80 ms apart
      void enqueue({
        name: 'batch-burst',
        priority: 0,
        run: async ({ signal }) => {
          for (const c of cycles) {
            const el = document.querySelector(`[data-row="${c.id}"]`);
            if (el) void fx()?.sparkleBurst(centerOf(el), { count: 10 });
            freeze.hold(String(c.id));
            await wait(80, signal);
          }
        },
        finalize: () => cycles.forEach((c) => freeze.hold(String(c.id))),
      });
      exitSelect();
      return 'paid';
    } catch (e) {
      setPending((s) => {
        const n = new Set(s);
        cycles.forEach((c) => n.delete(c.id));
        return n;
      });
      throw e;
    } finally {
      setBatchBusy(false);
    }
  };

  useTopBar({
    title: 'Salary',
    trailing:
      unpaidRows.length > 0 && !selectMode ? (
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => startSelect()} disabled={!online}>
          <ListChecks size={16} aria-hidden="true" /> Select
        </button>
      ) : selectMode ? (
        <button type="button" className="btn btn-sm btn-ghost" onClick={exitSelect}>
          <X size={16} aria-hidden="true" /> Cancel
        </button>
      ) : undefined,
  });

  const unpaidCount = (unpaidQ.data?.cycles ?? []).filter((c) => !(pending.has(c.id) && isGone(c.id))).length;
  const loading = tab === 'month' ? monthQ.initialLoading : unpaidQ.initialLoading;
  const err = tab === 'month' ? monthQ.error : unpaidQ.error;

  return (
    <div className="page">
      <PullToRefresh onRefresh={() => Promise.all([monthQ.refetch(), unpaidQ.refetch()])} />
      <div className="mb-4">
        <SegmentedControl<Tab>
          label="View"
          layoutId="salary-tab"
          value={tab}
          onChange={(t) => {
            setTab(t);
            exitSelect();
            freeze.flush();
            navigate(t === 'unpaid' ? '/salary?tab=unpaid' : '/salary', { replace: true });
          }}
          options={[
            { value: 'month', label: 'By month' },
            { value: 'unpaid', label: 'Unpaid', count: unpaidQ.data ? unpaidCount : undefined },
          ]}
        />
      </div>

      {tab === 'month' && (
        <div className="mb-4">
          <MonthWheel value={month} onChange={(mo) => (freeze.flush(), exitSelect(), setMonth(mo))} min={addMonths(current, -36)} max={addMonths(current, 2)} />
        </div>
      )}

      {/* hero: ring for the month / total outstanding */}
      <section aria-label={tab === 'month' ? `${monthYear(month)} totals` : 'Unpaid total'} className="frost-hero frost mb-4 flex items-center gap-4 p-4">
        <div ref={ringRef}>
          {tab === 'month' ? (
            <ProgressRing value={totals?.collected ?? 0} max={totals?.expected ?? 0} size={76} label={`${formatMoney(totals?.collected ?? 0)} collected of ${formatMoney(totals?.expected ?? 0)}`}>
              <span className="num text-sm font-bold">{totals?.expected ? Math.round((totals.collected / totals.expected) * 100) : 0}%</span>
            </ProgressRing>
          ) : (
            <div className="grid h-[76px] w-[76px] place-items-center rounded-full" style={{ background: 'radial-gradient(circle, rgb(255 122 138 / .25), transparent 70%)' }}>
              <TriangleAlert className="text-overdue" size={28} aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="min-w-0">
          {tab === 'month' ? (
            <>
              <p className="font-display text-h2 font-bold">
                <AnimatedNumber value={totals?.collected ?? 0} currency={currency} live label="Collected" /> <span className="text-base font-medium text-lo">collected</span>
              </p>
              <p className="text-sm text-lo">
                <AnimatedNumber value={totals?.remaining ?? 0} currency={currency} tone="none" className="font-semibold text-hi" /> left · {monthName(month)}
              </p>
            </>
          ) : (
            <>
              <p className="font-display text-h2 font-bold">
                <AnimatedNumber value={unpaidQ.data?.total ?? 0} currency={currency} tone="none" live label="Unpaid" />
              </p>
              <p className="text-sm text-lo">unpaid across every month, oldest first</p>
            </>
          )}
        </div>
      </section>

      {err && !data ? (
        <Empty icon={TriangleAlert} title="Couldn’t load salaries" text={err.message} action={<button type="button" className="btn btn-primary" onClick={() => void (tab === 'month' ? monthQ.refetch() : unpaidQ.refetch())}>Try again</button>} />
      ) : loading ? (
        <CardSkeleton rows={4} />
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          <m.div key={tab === 'month' ? month : 'unpaid'} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade}>
            {allRows.length === 0 ? (
              tab === 'unpaid' ? (
                <Empty icon={PartyPopper} title="Everything’s collected" text="No unpaid months anywhere." />
              ) : (
                <Empty icon={ListChecks} title={`No tuitions in ${monthYear(month)}`} />
              )
            ) : (
              <>
                {unpaidRows.length > 0 && (
                  <section className="frost p-2" aria-label="Unpaid">
                    <ul {...freeze.listProps}>
                      <AnimatePresence mode="popLayout" initial={false}>
                        {unpaidRows
                          .filter((r) => !isGone(r.id))
                          .map((r) => {
                            if (!controls.current.has(r.id)) controls.current.set(r.id, { current: null });
                            return (
                              <m.li
                                key={r.id}
                                data-row={r.id}
                                layout="position"
                                initial={condense(motionReduced)}
                                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                                exit={dissolveExit(motionReduced)}
                                transition={motionReduced ? fade : smooth}
                              >
                                <CycleRow
                                  cycle={r}
                                  currency={currency}
                                  showWhere={tab === 'unpaid'}
                                  highlighted={highlight.has(r.id)}
                                  erased={freeze.isHeld(String(r.id))}
                                  selectMode={selectMode}
                                  selected={selected.has(r.id)}
                                  selectable={selectedStudent === null || selectedStudent === r.student_id}
                                  onToggle={() => toggle(r)}
                                  onLongPress={() => (selectMode ? toggle(r) : startSelect(r))}
                                  onPay={pay(r)}
                                  onSettled={settled(r)}
                                  onMenu={() => setMenuFor(r)}
                                  onAdjust={() => setAdjustFor(r)}
                                  onPartial={() => setPartialFor(r)}
                                  controlRef={controls.current.get(r.id)!}
                                />
                              </m.li>
                            );
                          })}
                      </AnimatePresence>
                    </ul>
                  </section>
                )}
                {unpaidRows.length === 0 && tab === 'month' && (
                  <p className="frost mb-3 flex items-center justify-center gap-2 px-4 py-3 font-semibold text-paid" role="status">
                    <PartyPopper size={18} aria-hidden="true" /> {monthName(month)} is all paid
                  </p>
                )}
                {paidRows.length > 0 && tab === 'month' && (
                  <section className="frost mt-3 p-2" aria-label={`Paid (${paidRows.length})`}>
                    <h2 className="px-2 pb-1 pt-1 text-sm font-semibold text-paid">Paid ({paidRows.length})</h2>
                    <ul>
                      <AnimatePresence mode="popLayout" initial={false}>
                        {paidRows.map((r) => (
                          <m.li key={r.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={motionReduced ? fade : smooth}>
                            <CycleRow
                              cycle={r}
                              currency={currency}
                              selectMode={false}
                              selected={false}
                              selectable={false}
                              onToggle={() => {}}
                              onLongPress={() => setMenuFor(r)}
                              onPay={pay(r)}
                              onSettled={() => {}}
                              onMenu={() => setMenuFor(r)}
                              onAdjust={() => setAdjustFor(r)}
                              onPartial={() => setPartialFor(r)}
                              controlRef={{ current: null }}
                            />
                          </m.li>
                        ))}
                      </AnimatePresence>
                    </ul>
                  </section>
                )}
              </>
            )}
          </m.div>
        </AnimatePresence>
      )}

      {/* "Mark 3 paid": same animation on one larger button */}
      <AnimatePresence>
        {selectMode && (
          <m.div
            className="fixed inset-x-0 z-40 mx-auto px-4"
            style={{ bottom: 'calc(var(--safe-bottom) + var(--tabbar-h) + 22px)', maxWidth: 'var(--content-max)' }}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={motionReduced ? fade : smooth}
          >
            <div className="rounded-[var(--radius-card)] bg-[#1d1a3d] p-3 shadow-2xl" style={{ boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / .14), 0 16px 40px -12px rgb(0 0 0 / .7)' }}>
              <p className="mb-2 text-center text-sm text-lo">
                {selected.size === 0 ? 'Tap the months to mark paid (one student)' : `${selected.size} ${selected.size === 1 ? 'month' : 'months'} of ${allRows.find((r) => selected.has(r.id))?.name ?? ''}`}
              </p>
              <PaidButton
                wide
                label={selected.size ? `Mark ${selected.size} paid` : 'Mark paid'}
                ariaLabel={selected.size ? `Mark ${selected.size} selected months paid` : 'Mark selected months paid'}
                disabled={selected.size === 0 || batchBusy}
                onPay={paySelected}
              />
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <RowMenu
        cycle={menuFor}
        currency={currency}
        onClose={() => setMenuFor(null)}
        onPartial={(c) => {
          setMenuFor(null);
          setPartialFor(c);
        }}
        onAdjust={(c) => {
          setMenuFor(null);
          setAdjustFor(c);
        }}
        onMarkUnpaid={(c) => {
          setMenuFor(null);
          void markUnpaid(c).catch(() => {});
        }}
      />
      <AdjustSheet cycle={adjustFor} currency={currency} onClose={() => setAdjustFor(null)} />
      <PaymentSheet cycle={partialFor} currency={currency} onClose={() => setPartialFor(null)} onSubmit={submitPartial} />
    </div>
  );
}
