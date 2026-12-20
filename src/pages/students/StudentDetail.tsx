/**
 * Student detail (animation 8): the avatar and name fly from the row into this sheet (shared
 * layoutIds). Shows the student's details, every tuition period and month with its status.
 */
import { m } from 'motion/react';
import { MapPin, GraduationCap, CalendarDays } from 'lucide-react';
import type { StudentDetail as Detail } from '../../../shared/api-types';
import { formatDayMonth, formatFullDate, formatMoney, shortMonthYear } from '../../../shared/format';
import { Q, useQuery } from '../../lib/store';
import { Skeleton, StatusChip } from '../../ui/components/controls';
import { Sheet } from '../../ui/components/Overlay';
import { Avatar, GenderIcon } from './RosterRow';

export function StudentDetailSheet({ student, onClose, currency }: { student: { id: number; name: string; gender: 'male' | 'female' } | null; onClose: () => void; currency: string }) {
  return (
    <Sheet open={!!student} onClose={onClose} title="Student details" scrollable>
      {student && <DetailBody student={student} currency={currency} />}
    </Sheet>
  );
}

function DetailBody({ student, currency }: { student: { id: number; name: string; gender: 'male' | 'female' }; currency: string }) {
  const { data } = useQuery<Detail>(...Q.student(student.id));
  return (
    <div>
      <div className="-mt-6 mb-4 flex flex-col items-center text-center">
        <Avatar name={student.name} gender={student.gender} id={student.id} size={72} />
        <m.h3 layoutId={`name-${student.id}`} className="mt-3 flex items-center gap-1.5 font-display text-h1 font-bold">
          {student.name} <GenderIcon g={student.gender} size={18} />
        </m.h3>
        {data && (
          <p className="mt-1 flex flex-wrap justify-center gap-x-3 text-sm text-lo">
            {data.student.class_label && (
              <span className="inline-flex items-center gap-1">
                <GraduationCap size={14} aria-hidden="true" /> {data.student.class_label}
              </span>
            )}
            {data.student.address && (
              <span className="inline-flex items-center gap-1">
                <MapPin size={14} aria-hidden="true" /> {data.student.address}
              </span>
            )}
          </p>
        )}
      </div>
      {!data ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-3 gap-2 text-center">
            {[
              ['Paid', formatMoney(data.totals.paid, currency), 'text-paid'],
              ['Owed', formatMoney(data.totals.outstanding, currency), data.totals.outstanding ? 'text-due' : 'text-hi'],
              ['Months', String(data.totals.months), 'text-hi'],
            ].map(([k, v, tone]) => (
              <div key={k} className="frost rounded-[var(--radius-row)] px-2 py-3">
                <p className={`num font-display text-lg font-bold ${tone}`}>{v}</p>
                <p className="text-caption text-lo">{k}</p>
              </div>
            ))}
          </div>
          <h4 className="mb-1 text-sm font-semibold text-lo">Tuition periods</h4>
          <ul className="mb-4">
            {data.tuitions.map((t) => (
              <li key={t.id} className="row">
                <CalendarDays size={18} className="text-lo" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-sm">
                  {formatFullDate(t.start_date)} – {t.end_date ? formatFullDate(t.end_date) : 'now'}
                  <span className="block text-caption text-lo">
                    {formatMoney(t.monthly_salary, currency)}/month{t.source === 'import' ? ' · imported' : ''}
                    {t.end_reason === 'auto' ? ' · auto-ended' : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <h4 className="mb-1 text-sm font-semibold text-lo">Months</h4>
          <ul>
            {data.cycles.map((c) => (
              <li key={c.id} className="row">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{shortMonthYear(c.period_month)}</span>
                  <span className="block text-caption text-lo">
                    {formatDayMonth(c.cycle_start)} – {formatDayMonth(c.cycle_end)} · {formatMoney(c.amount_due, currency)}
                  </span>
                </span>
                <StatusChip cycle={c} currency={currency} detail />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
