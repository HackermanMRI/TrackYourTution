/**
 * Settings (UI_PLAN §5.6): grace window, currency, Reduce motion / Reduce transparency
 * (Follow system / On / Off), Animation quality (Auto / Full / Lite), change password, export JSON,
 * Import history (paste → Preview → Confirm), Remove imported data, sign out everywhere, version.
 */
import { AnimatePresence, m } from 'motion/react';
import {
  CircleCheck,
  Download,
  FileUp,
  KeyRound,
  LogOut,
  Minus,
  Plus,
  ShieldOff,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { ImportPreview, SettingsView } from '../../shared/api-types';
import { formatMoney, shortMonthYear } from '../../shared/format';
import { logout } from '../App';
import { ApiError, del, patch, post } from '../lib/api';
import { setPrefs, usePrefs, type QualityPref, type TriState } from '../lib/prefs';
import { lastTabPath } from '../lib/router';
import { invalidateAll, Q, setCached, useQuery } from '../lib/store';
import { CardSkeleton, Field, SegmentedControl, useOnline } from '../ui/components/controls';
import { Dialog, Sheet } from '../ui/components/Overlay';
import { toast, toastError } from '../ui/components/Toast';
import { useTopBar } from '../ui/components/TopBar';
import { AnimatedNumber } from '../ui/motion/AnimatedNumber';
import { applyTierToDocument } from '../ui/motion/director';
import { fade, smooth } from '../ui/motion/presets';

export function Settings() {
  const { data, initialLoading, refetch } = useQuery<SettingsView>(...Q.settings);
  const prefs = usePrefs();
  const online = useOnline();
  const [pwOpen, setPwOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [signOutAll, setSignOutAll] = useState(false);
  const pwBtn = useRef<HTMLButtonElement>(null);
  const removeBtn = useRef<HTMLButtonElement>(null);
  const allBtn = useRef<HTMLButtonElement>(null);
  useTopBar({ title: 'Settings', backTo: lastTabPath() });

  const save = async (body: Partial<{ grace_days: number; currency: string }>) => {
    if (!data) return;
    const prev = data;
    setCached(Q.settings[0], { ...data, ...body });
    try {
      await patch('/settings', body);
      invalidateAll();
    } catch (e) {
      setCached(Q.settings[0], prev);
      toastError(e instanceof ApiError ? e.message : 'Couldn’t save the setting');
    }
  };

  const tri = (v: TriState, on: (t: TriState) => void, label: string, id: string) => (
    <SegmentedControl<TriState>
      label={label}
      layoutId={id}
      value={v}
      onChange={on}
      options={[
        { value: 'system', label: 'System' },
        { value: 'on', label: 'On' },
        { value: 'off', label: 'Off' },
      ]}
    />
  );

  return (
    <div className="page space-y-4">
      {initialLoading || !data ? (
        <CardSkeleton rows={3} />
      ) : (
        <Group title="Billing">
          <Item label="Grace window" help="Days after the due date before a month counts as overdue">
            <div className="flex items-center gap-1">
              <button type="button" className="icon-btn" aria-label="Fewer days" disabled={data.grace_days <= 1 || !online} onClick={() => void save({ grace_days: data.grace_days - 1 })}>
                <Minus size={18} aria-hidden="true" />
              </button>
              <span className="num w-16 text-center font-semibold" aria-live="polite">
                {data.grace_days} {data.grace_days === 1 ? 'day' : 'days'}
              </span>
              <button type="button" className="icon-btn" aria-label="More days" disabled={data.grace_days >= 60 || !online} onClick={() => void save({ grace_days: data.grace_days + 1 })}>
                <Plus size={18} aria-hidden="true" />
              </button>
            </div>
          </Item>
          <Item label="Currency symbol">
            <CurrencyInput value={data.currency} onSave={(c) => void save({ currency: c })} disabled={!online} />
          </Item>
        </Group>
      )}

      <Group title="Display (this device)">
        <div className="py-3">
          <p className="mb-2 font-medium">Reduce motion</p>
          {tri(prefs.reduceMotion, (t) => (setPrefs({ reduceMotion: t }), applyTierToDocument()), 'Reduce motion', 'pref-motion')}
          <p className="mt-1.5 text-caption text-lo">Springs become short fades; no particles, aurora drift or flashing.</p>
        </div>
        <div className="border-t border-white/[.06] py-3">
          <p className="mb-2 font-medium">Reduce transparency</p>
          {tri(prefs.reduceTransparency, (t) => setPrefs({ reduceTransparency: t }), 'Reduce transparency', 'pref-transparency')}
          <p className="mt-1.5 text-caption text-lo">Solid bars and sheets instead of glass. iPhone Safari doesn’t pass the system setting to web pages, so it’s here.</p>
        </div>
        <div className="border-t border-white/[.06] py-3">
          <p className="mb-2 font-medium">Animation quality</p>
          <SegmentedControl<QualityPref>
            label="Animation quality"
            layoutId="pref-quality"
            value={prefs.quality}
            onChange={(q) => {
              setPrefs({ quality: q });
              applyTierToDocument();
            }}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'full', label: 'Full' },
              { value: 'lite', label: 'Lite' },
            ]}
          />
          <p className="mt-1.5 text-caption text-lo">Lite keeps every animation with fewer particles and lighter blur.</p>
        </div>
      </Group>

      <Group title="Your data">
        <a className={`row w-full font-medium ${online ? '' : 'pointer-events-none opacity-45'}`} href="/api/export" download>
          <Download size={20} className="text-cyan" aria-hidden="true" /> Export JSON backup
        </a>
        <button type="button" className="row w-full text-left font-medium" onClick={() => setImportOpen(true)} disabled={!online}>
          <FileUp size={20} className="text-violet" aria-hidden="true" /> Import history
        </button>
        {data && data.imported.cycles > 0 && (
          <button ref={removeBtn} type="button" className="row w-full text-left font-medium text-overdue" onClick={() => setRemoveOpen(true)} disabled={!online}>
            <Trash2 size={20} aria-hidden="true" /> Remove imported data
            <span className="ml-auto text-sm text-lo">{data.imported.cycles} months</span>
          </button>
        )}
      </Group>

      <Group title="Security">
        <button ref={pwBtn} type="button" className="row w-full text-left font-medium" onClick={() => setPwOpen(true)} disabled={!online}>
          <KeyRound size={20} className="text-gold" aria-hidden="true" /> Change password
        </button>
        <button ref={allBtn} type="button" className="row w-full text-left font-medium" onClick={() => setSignOutAll(true)} disabled={!online}>
          <ShieldOff size={20} className="text-overdue" aria-hidden="true" /> Sign out everywhere
        </button>
        <button type="button" className="row w-full text-left font-medium" onClick={() => void logout()}>
          <LogOut size={20} className="text-lo" aria-hidden="true" /> Sign out
        </button>
      </Group>

      <p className="pb-4 text-center text-caption text-lo">
        <Sparkles size={12} className="mr-1 inline" aria-hidden="true" />
        TrackYourTution {data ? `v${data.version}` : ''}
      </p>

      <PasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} origin={pwBtn} />
      <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} onImported={() => void refetch()} />
      <Dialog open={removeOpen} onClose={() => setRemoveOpen(false)} title="Remove imported data?" origin={removeBtn}>
        {data && <RemoveImported counts={data.imported} onDone={() => (setRemoveOpen(false), void refetch())} onCancel={() => setRemoveOpen(false)} />}
      </Dialog>
      <Dialog open={signOutAll} onClose={() => setSignOutAll(false)} title="Sign out everywhere?" origin={allBtn}>
        <p className="mb-4 text-sm text-lo">Every device, including this one, will need the password again.</p>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setSignOutAll(false)}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger btn-block" onClick={() => void logout(true)}>
            Sign out all
          </button>
        </div>
      </Dialog>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="frost px-4 py-2">
      <h2 className="pb-1 pt-2 text-sm font-semibold uppercase tracking-wide text-lo">{title}</h2>
      <div className="[&>*+*]:border-t [&>*+*]:border-white/[.06]">{children}</div>
    </section>
  );
}

function Item({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
      <div>
        <p className="font-medium">{label}</p>
        {help && <p className="text-caption text-lo">{help}</p>}
      </div>
      {children}
    </div>
  );
}

function CurrencyInput({ value, onSave, disabled }: { value: string; onSave: (v: string) => void; disabled: boolean }) {
  // null = not editing: show the saved value; a draft only exists while typing
  const [draft, setDraft] = useState<string | null>(null);
  const v = draft ?? value;
  const commit = () => {
    const t = v.trim();
    if (t && t !== value && t.length <= 4) onSave(t);
    setDraft(null);
  };
  return (
    <input
      className="input w-20 text-center"
      aria-label="Currency symbol"
      value={v}
      maxLength={4}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}

// ───────────────────────── change password ─────────────────────────

function PasswordDialog({ open, onClose, origin }: { open: boolean; onClose: () => void; origin: React.RefObject<HTMLElement | null> }) {
  return (
    <Dialog open={open} onClose={onClose} title="Change password" origin={origin}>
      <PasswordForm onClose={onClose} />
    </Dialog>
  );
}

function PasswordForm({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit() {
    const errs: Record<string, string> = {};
    if (!current) errs.current = 'Enter your current password';
    if (next.length < 10) errs.next = 'Use at least 10 characters';
    if (confirm !== next) errs.confirm = 'Doesn’t match';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await post('/auth/password', { current, next });
      toast({ message: 'Password changed · other devices signed out', tone: 'success' });
      onClose();
    } catch (e) {
      setErrors(e instanceof ApiError ? { ...e.fields, form: Object.keys(e.fields).length ? '' : e.message } : { form: 'Couldn’t change it. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => (e.preventDefault(), void submit())} noValidate>
      <input type="text" name="username" autoComplete="username" value="owner" readOnly hidden aria-hidden="true" tabIndex={-1} />
      <Field label="Current password" error={errors.current}>
        {(p) => <input {...p} type="password" autoComplete="current-password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} data-autofocus />}
      </Field>
      <Field label="New password" error={errors.next} help="At least 10 characters">
        {(p) => <input {...p} type="password" autoComplete="new-password" className="input" value={next} onChange={(e) => setNext(e.target.value)} />}
      </Field>
      <Field label="Repeat new password" error={errors.confirm}>
        {(p) => <input {...p} type="password" autoComplete="new-password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      </Field>
      {errors.form && <p className="field-error mb-3" role="alert">{errors.form}</p>}
      <button type="submit" className="btn btn-primary btn-block shine" disabled={busy}>
        {busy ? 'Saving…' : 'Change password'}
      </button>
    </form>
  );
}

// ───────────────────────── import ─────────────────────────

function ImportSheet({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Import history" scrollable>
      <ImportForm onClose={onClose} onImported={onImported} />
    </Sheet>
  );
}

function ImportForm({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null);
  const [done, setDone] = useState<{ students: number; months: number; payments: number; key: string } | null>(null);
  const { motionReduced } = usePrefs();

  async function runPreview() {
    setBusy('preview');
    try {
      setPreview(await post<ImportPreview>('/import/preview', { csv }));
    } catch (e) {
      toastError(e instanceof ApiError ? e.message : 'Couldn’t read that');
    } finally {
      setBusy(null);
    }
  }
  async function commit() {
    setBusy('commit');
    try {
      const res = await post<{ students: number; tuitions: number; months: number; payments: number }>('/import/commit', { csv });
      invalidateAll();
      setDone({ ...res, key: `import-${Date.now()}` });
      onImported(); // the done screen below confirms it (role=status), so no toast over the sheet
    } catch (e) {
      toastError(e instanceof ApiError ? e.message : 'Import failed. Nothing was saved.');
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <div className="py-4 text-center" role="status">
        <CircleCheck size={40} className="mx-auto mb-3 text-paid" aria-hidden="true" />
        <p className="font-display text-h2 font-bold">
          <AnimatedNumber value={done.months} countUpKey={done.key} tone="none" /> months imported
        </p>
        <p className="mt-1 text-sm text-lo">
          {done.students} students · {done.payments} payments
        </p>
        <button type="button" className="btn btn-primary btn-block mt-5" onClick={onClose}>
          Done
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-3 text-sm text-lo">
        Paste the CSV from the history entry page (tools/history-entry.html). Columns: name, class_range, gender, address, from_month, to_month, monthly_salary, unpaid_months (YYYY-MM;YYYY-MM), note.
      </p>
      <label htmlFor="import-csv" className="field-label">
        CSV
      </label>
      <textarea
        id="import-csv"
        className="input mb-3 font-mono text-sm"
        rows={7}
        spellCheck={false}
        value={csv}
        onChange={(e) => {
          setCsv(e.target.value);
          setPreview(null);
        }}
        placeholder="name,class_range,gender,address,from_month,to_month,monthly_salary,unpaid_months,note"
      />
      <button type="button" className="btn btn-ghost btn-block mb-4" disabled={!csv.trim() || !!busy} onClick={() => void runPreview()}>
        {busy === 'preview' ? 'Checking…' : 'Preview'}
      </button>

      <AnimatePresence>
        {preview && (
          <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={motionReduced ? fade : smooth}>
            <div className="mb-3 grid grid-cols-2 gap-2">
              {[
                ['Students', `${preview.students}${preview.newStudents !== preview.students ? ` (${preview.newStudents} new)` : ''}`],
                ['Periods', String(preview.periods)],
                ['Months', `${preview.months}${preview.unpaidMonths ? ` · ${preview.unpaidMonths} unpaid` : ''}`],
                ['Income', formatMoney(preview.income)],
              ].map(([k, v]) => (
                <div key={k} className="frost rounded-[var(--radius-row)] px-3 py-2">
                  <p className="num font-display font-bold">{v}</p>
                  <p className="text-caption text-lo">{k}</p>
                </div>
              ))}
            </div>
            {preview.from && <p className="mb-3 text-caption text-lo">From {shortMonthYear(preview.from)}</p>}
            {preview.errors.length > 0 && (
              <div className="frost-danger frost mb-3 p-3">
                <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-overdue">
                  <TriangleAlert size={16} aria-hidden="true" /> {preview.errors.length} {preview.errors.length === 1 ? 'problem' : 'problems'} to fix first
                </p>
                <ul className="max-h-40 overflow-y-auto text-sm">
                  {preview.errors.map((e, i) => (
                    <li key={i} className="py-0.5">
                      <span className="num font-semibold">Row {e.row}:</span> {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button type="button" className="btn btn-primary btn-block shine" disabled={!preview.ok || preview.errors.length > 0 || !!busy} onClick={() => void commit()}>
              {busy === 'commit' ? 'Importing…' : `Confirm · import ${preview.months} months`}
            </button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function RemoveImported({ counts, onDone, onCancel }: { counts: SettingsView['imported']; onDone: () => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <p className="mb-4 text-sm text-lo">
        This permanently deletes {counts.tuitions} imported tuition {counts.tuitions === 1 ? 'period' : 'periods'}, {counts.cycles} months and {counts.payments} payments. Students you added in the app and their months stay. This can’t be undone; export a backup first if unsure.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="btn btn-ghost btn-block" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-danger btn-block"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            del('/import')
              .then(() => {
                invalidateAll();
                toast({ message: 'Imported data removed' });
                onDone();
              })
              .catch((e) => {
                setBusy(false);
                toastError(e instanceof ApiError ? e.message : 'Couldn’t remove it');
              });
          }}
        >
          {busy ? 'Removing…' : `Delete ${counts.cycles} months`}
        </button>
      </div>
    </div>
  );
}
