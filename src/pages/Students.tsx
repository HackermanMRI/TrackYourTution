/**
 * Students (UI_PLAN §5.3): the month list (violet-rimmed frost) with Continue / End per row,
 * gender filter, "Plan next month" banner, auto-ended rows dissolving one by one, and
 * Add student · New / Old. Deep links: ?add=new, ?bringBack=<student_id>.
 */
import { AnimatePresence, m } from 'motion/react';
import { CalendarDays, ChevronDown, RotateCcw, Sparkles, TriangleAlert, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AutoEnded, MonthView, RosterRow as Row, StudentsView } from '../../shared/api-types';
import { addMonths, monthOf } from '../../shared/dates';
import { monthName, monthYear, shortMonthYear } from '../../shared/format';
import { continueTuition, endTuition, undoEnd } from '../lib/actions';
import { ApiError, clientToday } from '../lib/api';
import { setBadges } from '../lib/badges';
import { usePrefs } from '../lib/prefs';
import { navigate, useRoute } from '../lib/router';
import { Q, useCurrency, useQuery } from '../lib/store';
import { useAutoEnded } from '../hooks/useAutoEnded';
import { CardSkeleton, Empty, SegmentedControl, useMinuteTick, useOnline } from '../ui/components/controls';
import { MonthWheel } from '../ui/components/MonthWheel';
import { Sheet } from '../ui/components/Overlay';
import { PullToRefresh } from '../ui/components/PullToRefresh';
import { toastError } from '../ui/components/Toast';
import { useTopBar } from '../ui/components/TopBar';
import { enqueue, wait } from '../ui/motion/director';
import { DissolveText, dissolveExit } from '../ui/motion/Dissolve';
import { fx, loadEffects } from '../ui/motion/effects';
import { fade, smooth, staggerDelay } from '../ui/motion/presets';
import { EndSheet } from './students/EndSheet';
import { RosterRow } from './students/RosterRow';
import { StudentDetailSheet } from './students/StudentDetail';
import { EditDialog, NewStudentDialog, OldStudentDialog } from './students/StudentDialogs';

type Filter = 'all' | 'male' | 'female';

export function Students() {
  const route = useRoute();
  const today = clientToday();
  const current = monthOf(today);
  const [month, setMonth] = useState(current);
  const [filter, setFilter] = useState<Filter>('all');
  const [pickMonth, setPickMonth] = useState(false);
  const monthQ = useQuery<MonthView>(...Q.month(month));
  const studentsQ = useQuery<StudentsView>(...Q.students);
  const currency = useCurrency();
  const { motionReduced } = usePrefs();
  const online = useOnline();
  useMinuteTick();

  const newBtn = useRef<HTMLButtonElement>(null);
  const oldBtn = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const editOrigin = useRef<HTMLElement | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [oldOpen, setOldOpen] = useState(false);
  const [preselect, setPreselect] = useState<number | null>(null);
  // Deep links (?add=new, ?bringBack=<id>) open their dialog on arrival, and also when they arrive
  // while this page is already open (e.g. an auto-ended toast's Bring back on this page).
  const addParam = route.params.get('add');
  const bringBackParam = route.params.get('bringBack');
  const linkKey = addParam || bringBackParam ? `${addParam}|${bringBackParam}` : null;
  const [handledLink, setHandledLink] = useState<string | null>(null);
  if (linkKey !== handledLink) {
    setHandledLink(linkKey);
    if (addParam === 'new') setNewOpen(true);
    if (bringBackParam) {
      setPreselect(Number(bringBackParam) || null);
      setOldOpen(true);
    }
  }
  const [editRow, setEditRow] = useState<Row | null>(null);
  const [endRow, setEndRow] = useState<Row | null>(null);
  const [detail, setDetail] = useState<{ id: number; name: string; gender: 'male' | 'female' } | null>(null);
  const [oldGlow, setOldGlow] = useState(false);
  const [ghosts, setGhosts] = useState<AutoEnded[]>([]);
  const seenGhosts = useRef(new Set<number>());

  const data = monthQ.data;
  useEffect(() => setBadges(data?.badges), [data]);
  useAutoEnded(data?.autoEnded ?? studentsQ.data?.autoEnded);
  useEffect(() => {
    void loadEffects();
  }, []);

  // query params are one-shot: clear them so a refresh doesn't reopen the dialog
  useEffect(() => {
    if (route.params.get('add') || route.params.get('bringBack')) navigate('/students', { replace: true });
  }, [route.params]);

  // auto-ended students: shown once more, then dissolve one by one (animation 16)
  useEffect(() => {
    const list = [...(data?.autoEnded ?? []), ...(studentsQ.data?.autoEnded ?? [])].filter((a) => !seenGhosts.current.has(a.tuition_id));
    if (!list.length || month !== current) return;
    list.forEach((a) => seenGhosts.current.add(a.tuition_id));
    setGhosts((g) => [...g, ...list]);
    void enqueue({
      name: 'auto-end-dissolve',
      priority: 1,
      finalize: () => setGhosts([]),
      run: async ({ signal }) => {
        await wait(700, signal);
        for (const a of list) {
          setGhosts((g) => g.filter((x) => x.tuition_id !== a.tuition_id));
          await wait(motionReduced ? 150 : 520, signal);
        }
        setGhosts([]);
      },
    });
  }, [data?.autoEnded, studentsQ.data?.autoEnded, month, current, motionReduced]);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => filter === 'all' || r.gender === filter), [data, filter]);

  const flyToOld = (row: Row) => {
    const el = document.querySelector(`[data-tuition="${row.tuition_id}"]`);
    const target = oldBtn.current;
    if (el && target) void fx()?.flyChip(el.getBoundingClientRect(), target.getBoundingClientRect(), row.name);
    setOldGlow(true);
    setTimeout(() => setOldGlow(false), 1300);
  };

  const handle = async (fn: () => Promise<unknown>, fallback: string) => {
    try {
      await fn();
    } catch (e) {
      toastError(e instanceof ApiError ? e.message : fallback);
      throw e;
    }
  };

  useTopBar({
    title: 'Students',
    trailing: (
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPickMonth(true)}>
        <span className="sr-only">Month: </span>
        {shortMonthYear(month)}
        <span className="sr-only">, change</span> <ChevronDown size={15} aria-hidden="true" />
      </button>
    ),
  });

  const counts = data?.counts ?? { all: 0, male: 0, female: 0 };

  return (
    <div className="page">
      <PullToRefresh onRefresh={() => Promise.all([monthQ.refetch(), studentsQ.refetch()])} />
      <div className="mb-4">
        <SegmentedControl<Filter>
          label="Filter by gender"
          layoutId="gender-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'male', label: '♂', count: counts.male, activeClass: 'bg-[linear-gradient(135deg,#7c5cff,#22d3ee)]' },
            { value: 'female', label: '♀', count: counts.female, activeClass: 'bg-[linear-gradient(135deg,#f472b6,#7c5cff)]' },
          ]}
        />
      </div>

      <AnimatePresence>
        {data?.planNextMonth.show && month === current && (
          <m.div
            className="mb-4 flex items-center gap-2 rounded-full bg-violet/20 px-4 py-2 text-sm font-medium shadow-[inset_0_0_0_1px_rgb(124_92_255/.5)]"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={motionReduced ? fade : smooth}
          >
            <CalendarDays size={16} className="flex-none text-violet" aria-hidden="true" />
            Plan next month · {data.planNextMonth.soonCount} {data.planNextMonth.soonCount === 1 ? 'student' : 'students'} will need Continue soon
          </m.div>
        )}
      </AnimatePresence>

      {monthQ.error && !data ? (
        <Empty icon={TriangleAlert} title="Couldn’t load students" text={monthQ.error.message} action={<button type="button" className="btn btn-primary" onClick={() => void monthQ.refetch()}>Try again</button>} />
      ) : monthQ.initialLoading ? (
        <CardSkeleton rows={4} />
      ) : (
        <section ref={listRef} aria-label={`${monthYear(month)} list`} className="frost frost-hero mb-4 p-2" style={{ boxShadow: 'inset 0 0 0 1px rgb(124 92 255 / .45), 0 0 34px -12px rgb(124 92 255 / .55)' }}>
          <h2 className="px-2 pb-1 pt-2 font-display text-base font-semibold">{monthName(month)} list</h2>
          {rows.length === 0 && ghosts.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-lo">
              {counts.all === 0 ? (month === current ? 'No students yet. Add your first student below.' : `No tuitions in ${monthYear(month)}`) : 'No students match this filter'}
            </p>
          ) : (
            <ul>
              <AnimatePresence mode="popLayout" initial={false}>
                {ghosts.map((g) => (
                  <m.li key={`ghost-${g.tuition_id}`} layout="position" exit={dissolveExit(motionReduced)} className="row px-2" aria-hidden="true">
                    <span className="avatar opacity-60">{g.name.charAt(0).toUpperCase()}</span>
                    <span className="flex-1">
                      <span className="block font-semibold">
                        <DissolveText text={g.name} />
                      </span>
                      <span className="block text-caption text-lo">auto-ended · no update for 5 days</span>
                    </span>
                  </m.li>
                ))}
                {rows.map((r, i) => (
                  <m.li
                    key={r.tuition_id}
                    data-tuition={r.tuition_id}
                    layout="position"
                    initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={dissolveExit(motionReduced)}
                    transition={motionReduced ? fade : { ...smooth, delay: staggerDelay(i) }}
                    className="border-white/[.06] [&+&]:border-t"
                  >
                    <RosterRow
                      row={r}
                      currency={currency}
                      onOpen={() => setDetail({ id: r.student_id, name: r.name, gender: r.gender })}
                      onEdit={(el) => {
                        editOrigin.current = el;
                        setEditRow(r);
                      }}
                      onContinue={() => handle(() => continueTuition(r.tuition_id, r.name), `Couldn’t continue ${r.name}`).catch(() => {})}
                      onEndAfter={async () => {
                        await handle(() => endTuition(r.tuition_id, r.name, { mode: 'after_cycle' }), `Couldn’t end ${r.name}`);
                        flyToOld(r);
                      }}
                      onEndPartway={() => setEndRow(r)}
                      onUndoEnd={() => handle(() => undoEnd(r.tuition_id, r.name), 'Couldn’t undo').catch(() => {})}
                    />
                  </m.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </section>
      )}

      <section aria-label="Add student" className="frost p-4">
        <h2 className="mb-3 font-display text-base font-semibold">Add student</h2>
        <div className="grid grid-cols-2 gap-3">
          <button ref={newBtn} type="button" className="btn btn-primary btn-block shine" onClick={() => setNewOpen(true)} disabled={!online}>
            <Sparkles size={18} aria-hidden="true" /> New
          </button>
          <m.button
            ref={oldBtn}
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              setPreselect(null);
              setOldOpen(true);
            }}
            disabled={!online}
            animate={oldGlow && !motionReduced ? { boxShadow: ['0 0 0 0 rgb(124 92 255 / 0)', '0 0 26px 4px rgb(124 92 255 / .8)', '0 0 0 0 rgb(124 92 255 / 0)'] } : {}}
            transition={{ duration: 1.2 }}
          >
            <RotateCcw size={18} aria-hidden="true" /> Old
            {studentsQ.data && studentsQ.data.old.length > 0 && <span className="num text-sm text-lo">{studentsQ.data.old.length}</span>}
          </m.button>
        </div>
      </section>

      {counts.all === 0 && month === current && !monthQ.initialLoading && (studentsQ.data?.old.length ?? 0) === 0 && (
        <div className="mt-4">
          <Empty icon={UserPlus} title="Add your first student" text="Tap New to add a student; their first month starts on the date you pick." />
        </div>
      )}

      <Sheet open={pickMonth} onClose={() => setPickMonth(false)} title="Choose month">
        <MonthWheel value={month} onChange={setMonth} min={addMonths(current, -36)} max={addMonths(current, 2)} />
        <button type="button" className="btn btn-primary btn-block mt-4" onClick={() => setPickMonth(false)}>
          Show {monthYear(month)}
        </button>
      </Sheet>

      <NewStudentDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        origin={newBtn}
        onAdded={() => {
          setMonth(current);
          const from = newBtn.current?.getBoundingClientRect();
          const to = listRef.current?.getBoundingClientRect();
          if (from && to) void fx()?.flyChip(from, new DOMRect(to.left, to.top + 40, to.width, 60), 'N');
        }}
      />
      <OldStudentDialog
        open={oldOpen}
        onClose={() => setOldOpen(false)}
        origin={oldBtn}
        students={studentsQ.data?.old ?? []}
        preselect={preselect}
        onAdded={(name, el) => {
          setMonth(current);
          const to = listRef.current?.getBoundingClientRect();
          const from = el?.getBoundingClientRect() ?? oldBtn.current?.getBoundingClientRect();
          if (from && to) {
            void fx()
              ?.flyChip(from, new DOMRect(to.left, to.top + 40, to.width, 60), name)
              .then(() => fx()?.twinkle({ x: to.left + to.width / 2, y: to.top + 70 }, 8));
          }
        }}
      />
      <EditDialog row={editRow} onClose={() => setEditRow(null)} origin={editOrigin} />
      <EndSheet row={endRow} currency={currency} onClose={() => setEndRow(null)} onEnded={() => {}} />
      <StudentDetailSheet student={detail} onClose={() => setDetail(null)} currency={currency} />
      <span className="sr-only" aria-live="polite">
        {ghosts.length ? `${ghosts.map((g) => g.name).join(', ')} auto-ended` : ''}
      </span>
    </div>
  );
}

