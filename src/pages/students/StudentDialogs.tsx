/**
 * Add student · New, Add student · Old, and Edit (UI_PLAN §5.3). Dialogs grow out of the button
 * that opened them and shrink back into it. Client validation uses the same zod schemas as the
 * Worker; the server is still the real gate.
 */
import { m } from 'motion/react';
import { Check, Search, Undo2 } from 'lucide-react';
import { useMemo, useState, type RefObject } from 'react';
import type { OldStudent, RosterRow } from '../../../shared/api-types';
import { monthOf } from '../../../shared/dates';
import { formatMoney, shortMonthYear } from '../../../shared/format';
import { newStudentBody } from '../../../shared/schemas';
import { addStudent, editStudent, readdStudent, undoEnd } from '../../lib/actions';
import { ApiError, clientToday } from '../../lib/api';
import { usePrefs } from '../../lib/prefs';
import { Field, MoneyInput, parseMoney, SegmentedControl, useOnline } from '../../ui/components/controls';
import { Dialog } from '../../ui/components/Overlay';
import { bouncy, fade } from '../../ui/motion/presets';
import { Avatar, GenderIcon } from './RosterRow';

const fieldErrors = (e: unknown): Record<string, string> =>
  e instanceof ApiError ? { ...e.fields, ...(Object.keys(e.fields).length ? {} : { form: e.message }) } : { form: 'Something went wrong. Try again.' };

// ───────────────────────── New ─────────────────────────

export function NewStudentDialog({ open, onClose, origin, onAdded }: { open: boolean; onClose: () => void; origin: RefObject<HTMLElement | null>; onAdded: (name: string) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="New student" origin={origin}>
      <NewForm onClose={onClose} onAdded={onAdded} />
    </Dialog>
  );
}

function NewForm({ onClose, onAdded }: { onClose: () => void; onAdded: (name: string) => void }) {
  const today = clientToday();
  const online = useOnline();
  const [f, setF] = useState({ start_date: today, name: '', class_label: '', address: '', gender: 'male' as 'male' | 'female', salary: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const salary = parseMoney(f.salary);
  const parsed = newStudentBody.safeParse({
    start_date: f.start_date,
    name: f.name,
    class_label: f.class_label,
    address: f.address,
    gender: f.gender,
    monthly_salary: salary === null || Number.isNaN(salary) ? undefined : salary,
  });

  async function add() {
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0] === 'monthly_salary' ? 'salary' : i.path[0])] ??= i.message;
      setErrors(errs);
      return;
    }
    setBusy(true);
    try {
      await addStudent(parsed.data);
      onAdded(parsed.data.name);
      onClose();
    } catch (e) {
      const errs = fieldErrors(e);
      if (errs.monthly_salary) errs.salary = errs.monthly_salary;
      setErrors(errs);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => (e.preventDefault(), void add())} noValidate>
      <Field label="Start date" error={errors.start_date} help={f.start_date < today ? 'Past start: every month since then is added as unpaid' : undefined}>
        {(p) => <input {...p} type="date" className="input" value={f.start_date} onChange={(e) => set('start_date')(e.target.value)} />}
      </Field>
      <Field label="Name" error={errors.name}>
        {(p) => <input {...p} className="input" value={f.name} maxLength={80} autoComplete="off" autoCapitalize="words" onChange={(e) => set('name')(e.target.value)} data-autofocus />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Class" error={errors.class_label}>
          {(p) => <input {...p} className="input" value={f.class_label} maxLength={40} placeholder="Class 8" onChange={(e) => set('class_label')(e.target.value)} />}
        </Field>
        <Field label="Salary / month" error={errors.salary}>
          {(p) => <MoneyInput {...p} value={f.salary} placeholder="3000" onChange={(e) => set('salary')(e.target.value)} />}
        </Field>
      </div>
      <Field label="Address" error={errors.address}>
        {(p) => <input {...p} className="input" value={f.address} maxLength={200} onChange={(e) => set('address')(e.target.value)} />}
      </Field>
      <p className="field-label">Gender</p>
      <div className="mb-4">
        <SegmentedControl<'male' | 'female'>
          label="Gender"
          layoutId="new-gender"
          value={f.gender}
          onChange={(g) => setF((x) => ({ ...x, gender: g }))}
          options={[
            { value: 'male', label: <><GenderIcon g="male" /> Male</>, activeClass: 'bg-[linear-gradient(135deg,#7c5cff,#22d3ee)]' },
            { value: 'female', label: <><GenderIcon g="female" /> Female</>, activeClass: 'bg-[linear-gradient(135deg,#f472b6,#7c5cff)]' },
          ]}
        />
      </div>
      {errors.form && <p className="field-error mb-3" role="alert">{errors.form}</p>}
      <button type="submit" className="btn btn-primary btn-block shine" disabled={!parsed.success || busy || !online}>
        {busy ? 'Adding…' : 'Add'}
      </button>
    </form>
  );
}

// ───────────────────────── Old ─────────────────────────

export function OldStudentDialog({
  open,
  onClose,
  origin,
  students,
  preselect,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  origin: RefObject<HTMLElement | null>;
  students: OldStudent[];
  preselect: number | null;
  onAdded: (name: string, avatarEl: Element | null) => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Old student" origin={origin}>
      <OldForm students={students} preselect={preselect} onClose={onClose} onAdded={onAdded} />
    </Dialog>
  );
}

function OldForm({ students, preselect, onClose, onAdded }: { students: OldStudent[]; preselect: number | null; onClose: () => void; onAdded: (name: string, el: Element | null) => void }) {
  const today = clientToday();
  const online = useOnline();
  const { motionReduced } = usePrefs();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<number | null>(preselect);
  const [changing, setChanging] = useState(false);
  const chosen = students.find((s) => s.student_id === sel) ?? null;
  const [start, setStart] = useState(today);
  const [salary, setSalary] = useState(chosen ? String(chosen.last_salary) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? students.filter((s) => `${s.name} ${s.class_label ?? ''} ${s.address ?? ''}`.toLowerCase().includes(needle)) : students;
  }, [q, students]);

  const pick = (s: OldStudent) => {
    setSel(s.student_id);
    setSalary(String(s.last_salary));
    setErrors({});
  };

  async function add() {
    if (!chosen) return;
    const value = parseMoney(salary);
    if (value === null || Number.isNaN(value)) return setErrors({ salary: 'Enter a whole-taka salary' });
    setBusy(true);
    try {
      await readdStudent(chosen.student_id, chosen.name, { start_date: start, monthly_salary: value });
      onAdded(chosen.name, document.querySelector(`[data-old="${chosen.student_id}"] .avatar`));
      onClose();
    } catch (e) {
      const errs = fieldErrors(e);
      if (errs.start_date) setChanging(true);
      setErrors(errs);
    } finally {
      setBusy(false);
    }
  }

  if (students.length === 0) {
    return <p className="py-6 text-center text-sm text-lo">No ended students yet. Students you end show up here.</p>;
  }

  return (
    <div>
      <div className="relative mb-3">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lo" aria-hidden="true" />
        <input className="input pl-10" type="search" placeholder="Search name, class, address" aria-label="Search old students" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className="-mx-1 mb-3 max-h-[38dvh] overflow-y-auto px-1" role="listbox" aria-label="Ended students">
        {list.map((s) => {
          const active = s.student_id === sel;
          return (
            <li key={s.student_id} data-old={s.student_id}>
              <m.button
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => pick(s)}
                className="row my-1 w-full rounded-[var(--radius-row)] px-2 text-left"
                animate={active && !motionReduced ? { y: -2, scale: 1.01 } : { y: 0, scale: 1 }}
                transition={motionReduced ? fade : bouncy}
                style={active ? { boxShadow: 'inset 0 0 0 1.5px var(--color-cyan), 0 0 22px -6px rgb(34 211 238 / .7)', background: 'rgb(34 211 238 / .08)' } : undefined}
              >
                <Avatar name={s.name} gender={s.gender} id={-s.student_id} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.name}</span>
                  <span className="block truncate text-caption text-lo">
                    {[s.class_label, formatMoney(s.last_salary), `ended ${shortMonthYear(monthOf(s.ended_on))}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {active && <Check size={18} className="text-cyan" aria-hidden="true" />}
              </m.button>
            </li>
          );
        })}
        {list.length === 0 && <li className="py-4 text-center text-sm text-lo">No match for “{q}”</li>}
      </ul>

      {chosen && (
        <div className="mb-4">
          {chosen.canUndoEnd ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm mb-2 w-full"
              onClick={() => {
                void undoEnd(chosen.last_tuition_id, chosen.name).then(onClose);
              }}
            >
              <Undo2 size={15} aria-hidden="true" /> Undo the end instead (keeps the same billing day)
            </button>
          ) : null}
          {!changing ? (
            <p className="text-center text-sm text-lo">
              Starts {start === today ? 'today' : start} · {formatMoney(parseMoney(salary) || 0)} ·{' '}
              <button type="button" className="font-semibold text-cyan underline-offset-2 hover:underline" onClick={() => setChanging(true)}>
                change
              </button>
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start date" error={errors.start_date}>
                {(p) => <input {...p} type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}
              </Field>
              <Field label="Salary / month" error={errors.salary ?? errors.monthly_salary}>
                {(p) => <MoneyInput {...p} value={salary} onChange={(e) => setSalary(e.target.value)} />}
              </Field>
            </div>
          )}
          {errors.form && <p className="field-error mt-2" role="alert">{errors.form}</p>}
        </div>
      )}
      <button type="button" className="btn btn-primary btn-block shine" disabled={!chosen || busy || !online} onClick={() => void add()}>
        {busy ? 'Adding…' : chosen ? `Add ${chosen.name}` : 'Choose a student'}
      </button>
    </div>
  );
}

// ───────────────────────── Edit ─────────────────────────

export function EditDialog({ row, onClose, origin }: { row: RosterRow | null; onClose: () => void; origin: RefObject<HTMLElement | null> }) {
  return (
    <Dialog open={!!row} onClose={onClose} title={row ? `Edit ${row.name}` : 'Edit'} origin={origin}>
      {row && <EditForm key={row.tuition_id} row={row} onClose={onClose} />}
    </Dialog>
  );
}

function EditForm({ row, onClose }: { row: RosterRow; onClose: () => void }) {
  const today = clientToday();
  const [name, setName] = useState(row.name);
  const [cls, setCls] = useState(row.class_label ?? '');
  const [address, setAddress] = useState(row.address ?? '');
  const [salary, setSalary] = useState(String(row.monthly_salary));
  const [from, setFrom] = useState(monthOf(today));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const online = useOnline();

  async function save() {
    const value = parseMoney(salary);
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Enter a name';
    if (value === null || Number.isNaN(value)) errs.salary = 'Whole taka only';
    if (!/^\d{4}-\d{2}$/.test(from)) errs.from = 'Choose a month';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const details: Record<string, string | null> = {};
    if (name.trim() !== row.name) details.name = name.trim();
    if ((cls.trim() || null) !== row.class_label) details.class_label = cls.trim();
    if ((address.trim() || null) !== row.address) details.address = address.trim();
    const salaryChange = value !== row.monthly_salary ? { monthly_salary: value!, from_month: from } : null;
    if (!Object.keys(details).length && !salaryChange) return onClose();
    setBusy(true);
    try {
      await editStudent(row.student_id, row.state === 'ended' ? null : row.tuition_id, details, salaryChange);
      onClose();
    } catch (e) {
      const errs2 = fieldErrors(e);
      if (errs2.monthly_salary) errs2.salary = errs2.monthly_salary;
      if (errs2.from_month) errs2.from = errs2.from_month;
      setErrors(errs2);
    } finally {
      setBusy(false);
    }
  }

  const salaryChanged = parseMoney(salary) !== row.monthly_salary;
  return (
    <form onSubmit={(e) => (e.preventDefault(), void save())} noValidate>
      <Field label="Name" error={errors.name}>
        {(p) => <input {...p} className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Class" error={errors.class_label}>
          {(p) => <input {...p} className="input" value={cls} maxLength={40} onChange={(e) => setCls(e.target.value)} />}
        </Field>
        <Field label="Salary / month" error={errors.salary}>
          {(p) => <MoneyInput {...p} value={salary} onChange={(e) => setSalary(e.target.value)} />}
        </Field>
      </div>
      <Field label="Address" error={errors.address}>
        {(p) => <input {...p} className="input" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} />}
      </Field>
      {salaryChanged && (
        <m.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
          <Field label="New salary from" error={errors.from} help="Applies to later months and to unpaid, unadjusted months from then">
            {(p) => <input {...p} type="month" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
        </m.div>
      )}
      {errors.form && <p className="field-error mb-3" role="alert">{errors.form}</p>}
      <button type="submit" className="btn btn-primary btn-block shine" disabled={busy || !online}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}
