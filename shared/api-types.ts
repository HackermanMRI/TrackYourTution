/** Shapes returned by the API. Shared so the React app and the Worker can't drift apart. */
import type { PayStatus, Timing } from './billing';

export type Gender = 'male' | 'female';

export interface PaymentView {
  id: number;
  amount: number;
  paid_on: string;
  note: string | null;
}

export interface CycleView {
  id: number;
  tuition_id: number;
  student_id: number;
  name: string;
  gender: Gender;
  class_label: string | null;
  period_month: string;
  cycle_start: string;
  cycle_end: string;
  due_date: string;
  base_amount: number;
  amount_due: number;
  adjust_reason: 'absent' | 'exams' | 'other' | null;
  adjust_note: string | null;
  note: string | null;
  paid: number;
  remaining: number;
  status: PayStatus;
  timing: Timing | null;
  daysUntilDue: number;
  graceDaysLeft: number;
  daysOverdue: number;
  last_paid_on: string | null;
  payments: PaymentView[];
  /** The tuition ended partway through this cycle (D2). */
  ended_early: boolean;
}

export interface AutoEnded {
  tuition_id: number;
  student_id: number;
  name: string;
  end_date: string;
}

export interface StatusUpdate {
  tuition_id: number;
  student_id: number;
  name: string;
  period_month: string;
  cycle_end: string;
  deadline: string;
  daysLeft: number;
}

export interface OverdueStudent {
  student_id: number;
  name: string;
  gender: Gender;
  /** Overdue months, oldest first ('YYYY-MM'). */
  months: string[];
  count: number;
  total: number;
  cycle_ids: number[];
}

export interface Dashboard {
  today: string;
  month: string;
  prevMonth: string;
  graceDays: number;
  currency: string;
  income: {
    thisMonth: number;
    leftToCollect: number;
    /** student_id → received this month (for the money-spirits replay diff). */
    byStudent: Record<string, number>;
  };
  statusUpdates: StatusUpdate[];
  overdue: OverdueStudent[];
  thisMonth: { rows: CycleView[]; expected: number };
  lastMonth: { rows: CycleView[]; expected: number; collected: number; remaining: number };
  badges: { students: number; salary: number };
  mood: 'calm' | 'paid' | 'overdue';
  hasStudents: boolean;
  autoEnded: AutoEnded[];
}

export type RosterState =
  /** Cycle in this month still running: only End. */
  | 'running'
  /** Cycle completed, waiting for Continue/End. */
  | 'awaiting'
  /** Ended, but the end date hasn't passed (D3: Undo end). */
  | 'ending'
  /** Ended (shown on past months). */
  | 'ended'
  /** A past month whose later cycle exists already (read-only). */
  | 'past';

export interface RosterRow {
  tuition_id: number;
  student_id: number;
  name: string;
  gender: Gender;
  class_label: string | null;
  address: string | null;
  monthly_salary: number;
  start_date: string;
  state: RosterState;
  cycle: CycleView;
  /** Present while awaiting a decision. */
  decision: { deadline: string; daysLeft: number; nextMonth: string } | null;
  end: {
    end_date: string;
    end_mode: string | null;
    end_reason: string;
    canUndo: boolean;
  } | null;
  /** Pro-rated reference when ending partway: the latest cycle's full span. */
  latest: { cycle_start: string; cycle_end: string; amount_due: number; paid: number } | null;
}

export interface MonthView {
  month: string;
  today: string;
  rows: RosterRow[];
  counts: { all: number; male: number; female: number };
  planNextMonth: { show: boolean; soonCount: number };
  cycles: CycleView[];
  totals: { expected: number; collected: number; remaining: number };
  autoEnded: AutoEnded[];
  badges: { students: number; salary: number };
}

export interface OldStudent {
  student_id: number;
  name: string;
  gender: Gender;
  class_label: string | null;
  address: string | null;
  last_salary: number;
  ended_on: string;
  end_reason: string;
  last_tuition_id: number;
  canUndoEnd: boolean;
}

export interface StudentsView {
  active: number;
  old: OldStudent[];
  autoEnded: AutoEnded[];
}

export interface Lifetime {
  total: number;
  students: { total: number; male: number; female: number };
  perStudent: { student_id: number; name: string; gender: Gender; total: number }[];
  bestMonth: { month: string; total: number } | null;
  months: { month: string; total: number }[];
  outstanding: number;
  averageMonthly: number;
  longest: { name: string; months: number; days: number; active: boolean } | null;
  importedFrom: string | null;
}

export interface SettingsView {
  grace_days: number;
  currency: string;
  imported: { tuitions: number; cycles: number; payments: number };
  version: string;
}

export interface ImportPreview {
  ok: boolean;
  students: number;
  newStudents: number;
  periods: number;
  months: number;
  unpaidMonths: number;
  income: number;
  from: string | null;
  errors: { row: number; message: string }[];
}

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string>; [k: string]: unknown };
}

export interface StudentDetail {
  student: {
    id: number;
    name: string;
    gender: Gender;
    class_label: string | null;
    address: string | null;
  };
  tuitions: {
    id: number;
    start_date: string;
    monthly_salary: number;
    status: 'active' | 'ended';
    end_date: string | null;
    end_reason: string | null;
    source: string;
  }[];
  /** Newest first. */
  cycles: CycleView[];
  totals: { paid: number; outstanding: number; months: number };
}
