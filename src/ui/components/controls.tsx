/** Small shared controls: SegmentedControl, ProgressRing, StatusChip, Skeleton, Field, Empty, OfflineBanner. */
import { m } from 'motion/react';
import {
  Check,
  CircleSlash,
  Clock,
  Contrast,
  Hourglass,
  TriangleAlert,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useState, useSyncExternalStore, type InputHTMLAttributes, type ReactNode } from 'react';
import type { PayStatus } from '../../../shared/billing';
import type { CycleView } from '../../../shared/api-types';
import { formatDayMonth, formatMoney } from '../../../shared/format';
import { usePrefs } from '../../lib/prefs';
import { fade, snappy } from '../motion/presets';

// ── SegmentedControl (animation 11): highlight pill slides with `snappy` ──
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  layoutId,
}: {
  options: { value: T; label: ReactNode; count?: number; activeClass?: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  layoutId: string;
}) {
  const { motionReduced } = usePrefs();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-full bg-white/[.06] p-1 shadow-[inset_0_0_0_1px_rgb(255_255_255/.08)]"
      onKeyDown={(e) => {
        // radio-group keyboard pattern: arrows move the choice, focus follows
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const i = options.findIndex((o) => o.value === value);
        const next = options[(i + step + options.length) % options.length];
        if (!next) return;
        onChange(next.value);
        const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]');
        buttons[options.indexOf(next)]?.focus();
      }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={`relative flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors ${active ? 'text-on-accent' : 'text-lo'}`}
          >
            {active && (
              <m.span
                layoutId={layoutId}
                // only slide when the choice changes, not when the page around it reflows
                layoutDependency={value}
                className={`absolute inset-0 rounded-full ${o.activeClass ?? ''}`}
                style={o.activeClass ? undefined : { background: 'var(--gradient-primary)' }}
                transition={motionReduced ? fade : snappy}
              />
            )}
            <span className="relative flex items-center gap-1.5">
              {o.label}
              {o.count !== undefined && <span className={`num text-xs ${active ? 'opacity-80' : 'opacity-70'}`}>{o.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ── ProgressRing: draws itself; fills with the collected share ──
export function ProgressRing({
  value,
  max,
  size = 64,
  stroke = 7,
  children,
  label,
}: {
  value: number;
  max: number;
  size?: number;
  stroke?: number;
  children?: ReactNode;
  label: string;
}) {
  const { motionReduced } = usePrefs();
  const r = (size - stroke) / 2;
  const share = max > 0 ? Math.min(1, value / max) : 0;
  const gid = useId();
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id={gid} x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="#7c5cff" />
            <stop offset="1" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / .09)" strokeWidth={stroke} />
        <m.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={share >= 1 ? 'var(--color-paid)' : `url(#${gid})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: share }}
          transition={motionReduced ? fade : { type: 'spring', stiffness: 90, damping: 20 }}
        />
      </svg>
      {children && <div className="absolute inset-0 grid place-items-center">{children}</div>}
    </div>
  );
}

// ── StatusChip: icon + label + colour (never colour alone) ──
const STATUS_META: Record<PayStatus, { icon: LucideIcon; label: string; cls: string }> = {
  overdue: { icon: TriangleAlert, label: 'Overdue', cls: 'chip-overdue' },
  due: { icon: Clock, label: 'Due', cls: 'chip-due' },
  partial: { icon: Contrast, label: 'Partial', cls: 'chip-partial' },
  upcoming: { icon: Hourglass, label: 'Upcoming', cls: 'chip-upcoming' },
  paid: { icon: Check, label: 'Paid', cls: 'chip-paid' },
  waived: { icon: CircleSlash, label: 'Waived', cls: 'chip-waived' },
};

export function StatusChip({ cycle, currency = '৳', detail = false }: { cycle: CycleView; currency?: string; detail?: boolean }) {
  const meta = STATUS_META[cycle.status];
  const Icon = meta.icon;
  let text = meta.label;
  if (cycle.status === 'partial') text = `Partial · ${formatMoney(cycle.remaining, currency)} left`;
  if (cycle.status === 'paid' && detail && cycle.last_paid_on) text = `Paid · ${formatDayMonth(cycle.last_paid_on)}`;
  if (cycle.status === 'waived' && cycle.adjust_reason) text = `Waived · ${reasonLabel(cycle.adjust_reason)}`;
  return (
    <span className={`chip ${meta.cls}`}>
      <Icon size={13} strokeWidth={2.6} aria-hidden="true" />
      {text}
    </span>
  );
}

export const reasonLabel = (r: string | null) => (r === 'absent' ? 'Absent' : r === 'exams' ? 'Exams' : r === 'other' ? 'Other' : '');

/** "due in 4 days", "due · 3 days left in grace", "51 days overdue" */
export function whereItStands(c: CycleView): string {
  if (c.status === 'paid') return 'paid';
  if (c.status === 'waived') return 'waived';
  const prefix = c.status === 'partial' ? `${formatMoney(c.remaining)} left · ` : '';
  if (c.timing === 'upcoming') return `${prefix}due in ${plural(c.daysUntilDue, 'day')}`;
  if (c.timing === 'due') return `${prefix}due · ${plural(c.graceDaysLeft, 'day')} left in grace`;
  return `${prefix}${plural(c.daysOverdue, 'day')} overdue`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ── Skeleton: shimmer in the shape of the content ──
export function Skeleton({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />;
}

export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="frost p-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="mb-4 h-5 w-40" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-2.5">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="flex-1">
            <Skeleton className="mb-2 h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="h-8 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

// ── Field: visible label, error right under the field ──
export function Field({
  label,
  error,
  help,
  children,
  id,
}: {
  label: string;
  error?: string | undefined;
  help?: ReactNode;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode;
  id?: string;
}) {
  const auto = useId();
  const fid = id ?? auto;
  const describedBy = error ? `${fid}-err` : help ? `${fid}-help` : undefined;
  return (
    <div className="mb-4">
      <label htmlFor={fid} className="field-label">
        {label}
      </label>
      {children({ id: fid, 'aria-invalid': !!error, ...(describedBy ? { 'aria-describedby': describedBy } : {}) })}
      {error ? (
        <p id={`${fid}-err`} className="field-error" role="alert">
          {error}
        </p>
      ) : help ? (
        <p id={`${fid}-help`} className="field-help">
          {help}
        </p>
      ) : null}
    </div>
  );
}

export function MoneyInput(props: InputHTMLAttributes<HTMLInputElement> & { currency?: string }) {
  const { currency = '৳', className = '', ...rest } = props;
  return (
    <div className="relative">
      <span className="num pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lo">{currency}</span>
      <input inputMode="numeric" pattern="[0-9]*" autoComplete="off" className={`input num pl-8 ${className}`} {...rest} />
    </div>
  );
}

/** Parses a whole-taka amount from a text field ('' → null). */
export function parseMoney(s: string): number | null {
  const clean = s.replace(/[,\s৳]/g, '');
  if (clean === '') return null;
  if (!/^\d+$/.test(clean)) return NaN;
  return Number(clean);
}

// ── Empty state: friendly illustration + one clear action ──
export function Empty({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="frost flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-4 grid h-16 w-16 place-items-center rounded-full" style={{ background: 'radial-gradient(circle, rgb(124 92 255 / .35), rgb(34 211 238 / .08))' }}>
        <Icon size={28} className="text-hi" aria-hidden="true" />
      </div>
      <h2 className="text-h2">{title}</h2>
      {text && <p className="mt-1.5 max-w-[30ch] text-sm text-lo">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

// ── Online status ──
const onlineSubscribe = (l: () => void) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => {
    window.removeEventListener('online', l);
    window.removeEventListener('offline', l);
  };
};
export const useOnline = () => useSyncExternalStore(onlineSubscribe, () => navigator.onLine);

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 z-[45] mx-auto flex max-w-[var(--content-max)] items-center justify-center gap-2 bg-[#3a1424] px-4 py-1.5 text-xs font-semibold text-hi"
      style={{ top: 'calc(var(--safe-top) + var(--topbar-h))' }}
    >
      <WifiOff size={14} aria-hidden="true" /> You’re offline, changes are paused
    </div>
  );
}

/** Ticks once a minute so countdowns and "today" labels stay current. */
export function useMinuteTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
}
