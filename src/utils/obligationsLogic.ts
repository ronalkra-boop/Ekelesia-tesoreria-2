import { Obligation } from '../types/treasury';
import { getLocalDateString } from './dateFilters';
import { getLocalMonthString } from './treasuryCalculations';

export type ObligationStatus = 'pagado' | 'vencido' | 'vence_hoy' | 'proximo' | 'programado' | 'pausado';

export interface ObligationEvaluation {
  obligation: Obligation;
  status: ObligationStatus;
  currentMonth: string; // YYYY-MM
  targetMonth: string; // YYYY-MM of the evaluated dueDate (may be prev month if unpaid rollover, or next month if created post-dueDay)
  dueDate: Date;
  dueDateStr: string; // YYYY-MM-DD
  reminderDate: Date;
  reminderDateStr: string; // YYYY-MM-DD
  daysUntilDue: number; // negative = overdue, 0 = today, positive = days left
  isInAlertWindow: boolean;
  isAlarmDueNow: boolean;
  statusLabel: string;
}

export interface ObligationsSummary {
  totalMonthlyBudget: number;
  totalPaidThisMonth: number;
  totalPendingThisMonth: number;
  activeCount: number;
  paidCount: number;
  pendingCount: number;
  overdueCount: number;
  dueTodayCount: number;
  upcomingAlertCount: number;
  totalAlertsCount: number;
}

export const REMINDER_DAY_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'El mismo día de pago' },
  { value: 1, label: '1 día antes' },
  { value: 2, label: '2 días antes' },
  { value: 3, label: '3 días antes' },
  { value: 5, label: '5 días antes' },
  { value: 7, label: '7 días antes (1 semana)' },
];

/**
 * Computes the clamped local calendar due date for a given month (e.g. day 31 in Feb -> Feb 28/29).
 */
export function getDueDateForMonth(dueDay: number, year: number, monthIndex0: number): Date {
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const safeDay = Math.max(1, Math.min(Math.floor(dueDay || 1), daysInMonth));
  return new Date(year, monthIndex0, safeDay, 0, 0, 0, 0);
}

/**
 * Converts an ISO createdAt timestamp into local calendar midnight, or null if invalid.
 */
function getLocalCreatedMidnight(createdAt?: string): Date | null {
  if (!createdAt) return null;
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0);
}

/**
 * Checks whether a specific YYYY-MM month has been paid on an obligation.
 */
export function isObligationMonthPaid(obligation: Obligation, monthKey: string): boolean {
  if (obligation.lastPaidMonth && obligation.lastPaidMonth >= monthKey) {
    return true;
  }
  if (Array.isArray(obligation.paidPeriods) && obligation.paidPeriods.includes(monthKey)) {
    return true;
  }
  return false;
}

/**
 * Resolves the effective due date for an obligation relative to `now`.
 * - Preserves overdue debt across month rollover if the previous month was never paid (and the obligation existed before that due date).
 * - If the obligation was created AFTER this month's due day (e.g. created on Nov 25 for day 15),
 *   it automatically advances to next month's due date (Dec 15) so newly created obligations
 *   start post-creation date instead of firing retroactive overdue alarms.
 */
export function getEffectiveDueDate(
  dueDay: number,
  now: Date = new Date(),
  createdAt?: string,
  obligation?: Obligation
): Date {
  const year = now.getFullYear();
  const monthIndex0 = now.getMonth();
  const thisMonthDue = getDueDateForMonth(dueDay, year, monthIndex0);
  const createdMidnight = getLocalCreatedMidnight(createdAt);

  if (obligation && obligation.active && createdMidnight) {
    const prevMonthDue = getDueDateForMonth(dueDay, year, monthIndex0 - 1);
    const prevMonthKey = getLocalMonthString(prevMonthDue);
    // If obligation already existed on or before previous month's due date and previous month was never paid, keep it overdue!
    if (
      createdMidnight.getTime() <= prevMonthDue.getTime() &&
      !isObligationMonthPaid(obligation, prevMonthKey)
    ) {
      return prevMonthDue;
    }
  }

  if (createdMidnight && createdMidnight.getTime() > thisMonthDue.getTime()) {
    return getDueDateForMonth(dueDay, year, monthIndex0 + 1);
  }
  return thisMonthDue;
}

/**
 * Parses "HH:MM" into { hours, minutes }, falling back to 08:00.
 */
export function parseAlarmTime(alarmTime?: string): { hours: number; minutes: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec((alarmTime || '').trim());
  if (!match) return { hours: 8, minutes: 0 };
  const hours = Math.max(0, Math.min(23, Number(match[1])));
  const minutes = Math.max(0, Math.min(59, Number(match[2])));
  return { hours, minutes };
}

/**
 * Formats a YYYY-MM-DD string or Date into a short Spanish date like "28 Nov".
 */
export function formatShortSpanishDate(date: Date): string {
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return `${date.getDate()} ${months[date.getMonth()]}`;
}

/**
 * Evaluates a single Obligation's active cycle payment & alarm state.
 */
export function evaluateObligation(
  obligation: Obligation,
  now: Date = new Date(),
  dismissedTodayKeys?: Set<string>,
  snoozedUntilMap?: Record<string, number>
): ObligationEvaluation {
  const year = now.getFullYear();
  const monthIndex0 = now.getMonth();
  const currentMonth = getLocalMonthString(now);
  const todayMidnight = new Date(year, monthIndex0, now.getDate(), 0, 0, 0, 0);
  const todayStr = getLocalDateString(todayMidnight);

  const dueDate = getEffectiveDueDate(obligation.dueDay, now, obligation.createdAt, obligation);
  const dueDateStr = getLocalDateString(dueDate);
  const targetMonth = getLocalMonthString(dueDate);

  const safeRemindDays = Math.max(0, Math.min(30, Math.floor(obligation.remindDaysBefore || 0)));
  const reminderDate = new Date(
    dueDate.getFullYear(),
    dueDate.getMonth(),
    dueDate.getDate() - safeRemindDays,
    0,
    0,
    0,
    0
  );
  const reminderDateStr = getLocalDateString(reminderDate);

  const msPerDay = 24 * 60 * 60 * 1000;
  const daysUntilDue = Math.round((dueDate.getTime() - todayMidnight.getTime()) / msPerDay);

  let status: ObligationStatus;
  let statusLabel: string;

  if (!obligation.active) {
    status = 'pausado';
    statusLabel = 'Pausado';
  } else if (isObligationMonthPaid(obligation, targetMonth)) {
    status = 'pagado';
    statusLabel = targetMonth === currentMonth ? 'Pagado este mes' : 'Pagado (próx. mes)';
  } else if (daysUntilDue < 0) {
    const lateDays = Math.abs(daysUntilDue);
    status = 'vencido';
    statusLabel =
      targetMonth < currentMonth
        ? `Pendiente mes ${targetMonth} (${lateDays} días)`
        : lateDays === 1
        ? 'Vencido hace 1 día'
        : `Vencido hace ${lateDays} días`;
  } else if (daysUntilDue === 0) {
    status = 'vence_hoy';
    statusLabel = 'Vence hoy';
  } else if (daysUntilDue <= safeRemindDays) {
    status = 'proximo';
    statusLabel = daysUntilDue === 1 ? 'Vence mañana' : `Vence en ${daysUntilDue} días`;
  } else {
    status = 'programado';
    statusLabel = `En ${daysUntilDue} días`;
  }

  const isInAlertWindow =
    obligation.active && (status === 'vencido' || status === 'vence_hoy' || status === 'proximo');

  const { hours, minutes } = parseAlarmTime(obligation.alarmTime);
  const todayAlarmMoment = new Date(year, monthIndex0, now.getDate(), hours, minutes, 0, 0);
  const hasReachedAlarmTimeToday = now.getTime() >= todayAlarmMoment.getTime();

  const dismissKey = `${obligation.id}_${todayStr}`;
  const isDismissedToday = dismissedTodayKeys ? dismissedTodayKeys.has(dismissKey) : false;
  const snoozedUntil = snoozedUntilMap ? snoozedUntilMap[obligation.id] || 0 : 0;
  const isSnoozed = snoozedUntil > now.getTime();

  const isAlarmDueNow =
    isInAlertWindow &&
    obligation.alarmEnabled &&
    hasReachedAlarmTimeToday &&
    !isDismissedToday &&
    !isSnoozed;

  return {
    obligation,
    status,
    currentMonth,
    targetMonth,
    dueDate,
    dueDateStr,
    reminderDate,
    reminderDateStr,
    daysUntilDue,
    isInAlertWindow,
    isAlarmDueNow,
    statusLabel,
  };
}

/**
 * Summarizes all monthly obligations for KPI strips and navigation alert badges.
 */
export function summarizeObligations(
  obligations: Obligation[],
  now: Date = new Date()
): ObligationsSummary {
  let totalMonthlyBudget = 0;
  let totalPaidThisMonth = 0;
  let totalPendingThisMonth = 0;
  let activeCount = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let overdueCount = 0;
  let dueTodayCount = 0;
  let upcomingAlertCount = 0;

  for (const item of obligations) {
    if (!item.active) continue;
    activeCount++;
    const amt = Math.max(0, Number(item.amount) || 0);
    totalMonthlyBudget += amt;

    const evalResult = evaluateObligation(item, now);
    if (evalResult.status === 'pagado') {
      paidCount++;
      const actualPaid =
        typeof item.lastPaidAmount === 'number' && Number.isFinite(item.lastPaidAmount) && item.lastPaidAmount > 0
          ? item.lastPaidAmount
          : amt;
      totalPaidThisMonth += actualPaid;
    } else {
      pendingCount++;
      totalPendingThisMonth += amt;
      if (evalResult.status === 'vencido') overdueCount++;
      else if (evalResult.status === 'vence_hoy') dueTodayCount++;
      else if (evalResult.status === 'proximo') upcomingAlertCount++;
    }
  }

  return {
    totalMonthlyBudget,
    totalPaidThisMonth,
    totalPendingThisMonth,
    activeCount,
    paidCount,
    pendingCount,
    overdueCount,
    dueTodayCount,
    upcomingAlertCount,
    totalAlertsCount: overdueCount + dueTodayCount + upcomingAlertCount,
  };
}

/**
 * Generates a deterministic, Firestore-safe transaction ID for an obligation payment period.
 * Retrying a payment for the same `(obligationId, periodMonth)` collides on the same ID instead of
 * creating duplicate expenses. If a prior payment for that period was formally voided, `voidedCount`
 * advances the revision suffix (`_r2`, `_r3`) so a legitimate corrective repayment can be recorded.
 */
export function buildObligationPaymentTxId(
  obligationId: string,
  periodMonth: string,
  voidedPriorCount: number = 0
): string {
  const safeObId = (obligationId || 'ob').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const safePeriod = (periodMonth || '0000-00').replace(/[^0-9-]/g, '').slice(0, 7) || '0000-00';
  const suffix = voidedPriorCount > 0 ? `_r${voidedPriorCount + 1}` : '';
  return `obpay_${safeObId}_${safePeriod}${suffix}`.slice(0, 120);
}

/**
 * Checks whether an obligation already has a recorded payment for `periodMonth`, either on the
 * obligation's `paidPeriods` / `lastPaidMonth` or as an active (non-voided) linked expense transaction.
 */
export function hasActivePaymentForObligationPeriod(
  obligation: Obligation,
  periodMonth: string,
  transactions: Array<{
    id: string;
    status: string;
    obligationId?: string;
    obligationPeriod?: string;
  }>
): boolean {
  if (Array.isArray(obligation.paidPeriods) && obligation.paidPeriods.includes(periodMonth)) {
    return true;
  }
  if (obligation.lastPaidMonth === periodMonth) {
    return true;
  }
  const deterministicBase = buildObligationPaymentTxId(obligation.id, periodMonth, 0);
  return transactions.some(
    (tx) =>
      tx.status !== 'anulado' &&
      (tx.id === deterministicBase ||
        (tx.obligationId === obligation.id && tx.obligationPeriod === periodMonth))
  );
}

/**
 * Counts prior voided transactions for `(obligationId, periodMonth)` so a legitimate re-payment
 * after voiding an erroneous expense receives a fresh deterministic revision ID.
 */
export function countVoidedPaymentsForObligationPeriod(
  obligationId: string,
  periodMonth: string,
  transactions: Array<{
    id: string;
    status: string;
    obligationId?: string;
    obligationPeriod?: string;
  }>
): number {
  const deterministicBase = buildObligationPaymentTxId(obligationId, periodMonth, 0);
  return transactions.filter(
    (tx) =>
      tx.status === 'anulado' &&
      (tx.id === deterministicBase ||
        tx.id.startsWith(`${deterministicBase}_r`) ||
        (tx.obligationId === obligationId && tx.obligationPeriod === periodMonth))
  ).length;
}

/**
 * Finds and reverts the obligation linked to a voided expense transaction using `obligationId` +
 * `obligationPeriod` (falling back to `lastPaidTransactionId` for legacy records).
 */
export function buildRevertedObligationForVoidedTx(
  voidedTx: {
    id: string;
    date?: string;
    obligationId?: string;
    obligationPeriod?: string;
  },
  obligations: Obligation[],
  nowIso: string
): Obligation | null {
  const linkedOb =
    (voidedTx.obligationId
      ? obligations.find((o) => o.id === voidedTx.obligationId)
      : undefined) || obligations.find((o) => o.lastPaidTransactionId === voidedTx.id);

  if (!linkedOb) return null;

  const targetPeriod = (voidedTx.obligationPeriod || voidedTx.date || '').slice(0, 7);
  const remainingPeriods = (linkedOb.paidPeriods || []).filter(
    (m) => m !== targetPeriod && !(linkedOb.lastPaidTransactionId === voidedTx.id && m === linkedOb.lastPaidMonth)
  );
  const prevMonth = remainingPeriods.length > 0 ? remainingPeriods[remainingPeriods.length - 1] : '';

  return {
    ...linkedOb,
    paidPeriods: remainingPeriods,
    lastPaidMonth: prevMonth,
    lastPaidDate: prevMonth ? linkedOb.lastPaidDate || '' : '',
    lastPaidAmount: prevMonth ? linkedOb.lastPaidAmount || 0 : 0,
    lastPaidTransactionId:
      linkedOb.lastPaidTransactionId === voidedTx.id ? '' : linkedOb.lastPaidTransactionId || '',
    updatedAt: nowIso,
  };
}
