import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildObligationPaymentTxId,
  buildRevertedObligationForVoidedTx,
  countVoidedPaymentsForObligationPeriod,
  evaluateObligation,
  getDueDateForMonth,
  hasActivePaymentForObligationPeriod,
  summarizeObligations,
} from './obligationsLogic.ts';
import { Obligation, Transaction } from '../types/treasury.ts';

function makeObligation(overrides: Partial<Obligation> = {}): Obligation {
  return {
    id: 'obl-1',
    title: 'Salario del Pastor',
    category: 'pastoral',
    payee: 'Pastor Titular',
    amount: 1500000,
    dueDay: 30,
    remindDaysBefore: 2,
    alarmTime: '08:00',
    alarmSound: 'campana',
    alarmEnabled: true,
    active: true,
    createdBy: 'Tesorero',
    createdAt: '2026-11-01T08:00:00.000Z',
    ...overrides,
  };
}

test('getDueDateForMonth clamps day 31 safely to February 28/29 and April 30', () => {
  const febNonLeap = getDueDateForMonth(31, 2026, 1); // Feb 2026
  assert.equal(febNonLeap.getDate(), 28);
  assert.equal(febNonLeap.getMonth(), 1);

  const febLeap = getDueDateForMonth(31, 2028, 1); // Feb 2028
  assert.equal(febLeap.getDate(), 29);

  const apr = getDueDateForMonth(31, 2026, 3); // Apr 2026
  assert.equal(apr.getDate(), 30);
});

test('evaluateObligation triggers alarm inside reminder window after alarmTime and respects dismiss/snooze', () => {
  const obl = makeObligation({ dueDay: 27, remindDaysBefore: 2, alarmTime: '08:30' });

  // Nov 25 at 07:45 -> 2 days before dueDay (in window), before alarmTime -> not ringing yet
  const beforeTime = evaluateObligation(obl, new Date(2026, 10, 25, 7, 45, 0));
  assert.equal(beforeTime.status, 'proximo');
  assert.equal(beforeTime.daysUntilDue, 2);
  assert.equal(beforeTime.isInAlertWindow, true);
  assert.equal(beforeTime.isAlarmDueNow, false);

  // Nov 25 at 09:00 -> in window AND past 08:30 -> rings!
  const atTime = evaluateObligation(obl, new Date(2026, 10, 25, 9, 0, 0));
  assert.equal(atTime.isAlarmDueNow, true);

  // Dismissed for today -> stops ringing
  const dismissed = evaluateObligation(
    obl,
    new Date(2026, 10, 25, 9, 5, 0),
    new Set(['obl-1_2026-11-25'])
  );
  assert.equal(dismissed.isAlarmDueNow, false);

  // Snoozed until 09:20 -> stops ringing at 09:05, rings again at 09:21
  const snoozeMap = { 'obl-1': new Date(2026, 10, 25, 9, 20, 0).getTime() };
  assert.equal(
    evaluateObligation(obl, new Date(2026, 10, 25, 9, 5, 0), undefined, snoozeMap).isAlarmDueNow,
    false
  );
  assert.equal(
    evaluateObligation(obl, new Date(2026, 10, 25, 9, 21, 0), undefined, snoozeMap).isAlarmDueNow,
    true
  );
});

test('evaluateObligation detects paid, due today, overdue, and scheduled states', () => {
  const now = new Date(2026, 10, 25, 10, 0, 0); // Nov 25, 2026

  const paid = evaluateObligation(makeObligation({ dueDay: 20, lastPaidMonth: '2026-11' }), now);
  assert.equal(paid.status, 'pagado');
  assert.equal(paid.isAlarmDueNow, false);

  const overdue = evaluateObligation(makeObligation({ dueDay: 20 }), now);
  assert.equal(overdue.status, 'vencido');
  assert.equal(overdue.daysUntilDue, -5);
  assert.equal(overdue.isAlarmDueNow, true);

  const today = evaluateObligation(makeObligation({ dueDay: 25 }), now);
  assert.equal(today.status, 'vence_hoy');
  assert.equal(today.isAlarmDueNow, true);

  const later = evaluateObligation(makeObligation({ dueDay: 30, remindDaysBefore: 2 }), now);
  assert.equal(later.status, 'programado');
  assert.equal(later.isAlarmDueNow, false);
});

test('summarizeObligations aggregates monthly budget, paid, pending, and alert counts', () => {
  const now = new Date(2026, 10, 25, 10, 0, 0);
  const list: Obligation[] = [
    makeObligation({ id: '1', amount: 1500000, dueDay: 25, lastPaidMonth: '2026-11' }), // paid
    makeObligation({ id: '2', amount: 800000, dueDay: 20 }), // overdue
    makeObligation({ id: '3', amount: 300000, dueDay: 26, remindDaysBefore: 2 }), // upcoming alert
    makeObligation({ id: '4', amount: 200000, dueDay: 30, remindDaysBefore: 1 }), // scheduled
    makeObligation({ id: '5', amount: 999999, dueDay: 10, active: false }), // paused
  ];

  const summary = summarizeObligations(list, now);
  assert.equal(summary.activeCount, 4);
  assert.equal(summary.totalMonthlyBudget, 2800000);
  assert.equal(summary.totalPaidThisMonth, 1500000);
  assert.equal(summary.totalPendingThisMonth, 1300000);
  assert.equal(summary.paidCount, 1);
  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.upcomingAlertCount, 1);
  assert.equal(summary.totalAlertsCount, 2);
});

test('evaluateObligation schedules next month when obligation is created after this month dueDay (no retroactive overdue alarm)', () => {
  // Today is Nov 25, 2026 at 13:45 — user creates a recurring payment due on day 15
  const now = new Date(2026, 10, 25, 13, 45, 0);
  const newlyCreated = makeObligation({
    title: '1 quincena pastor',
    dueDay: 15,
    remindDaysBefore: 2,
    alarmTime: '08:00',
    createdAt: new Date(2026, 10, 25, 13, 40, 0).toISOString(),
  });

  const evalResult = evaluateObligation(newlyCreated, now);
  assert.equal(evalResult.dueDateStr, '2026-12-15');
  assert.equal(evalResult.targetMonth, '2026-12');
  assert.equal(evalResult.daysUntilDue, 20);
  assert.equal(evalResult.status, 'programado');
  assert.equal(evalResult.isInAlertWindow, false);
  assert.equal(evalResult.isAlarmDueNow, false);

  // Cross-year rollover: created Dec 25 for day 15 -> scheduled for Jan 15 next year
  const decNow = new Date(2026, 11, 25, 10, 0, 0);
  const decCreated = makeObligation({
    dueDay: 15,
    createdAt: new Date(2026, 11, 25, 9, 0, 0).toISOString(),
  });
  const decEval = evaluateObligation(decCreated, decNow);
  assert.equal(decEval.dueDateStr, '2027-01-15');
  assert.equal(decEval.targetMonth, '2027-01');
  assert.equal(decEval.status, 'programado');
  assert.equal(decEval.isAlarmDueNow, false);

  // Contrast: if it was already created on Nov 10 and still unpaid on Nov 25 -> genuinely overdue
  const olderObligation = makeObligation({
    dueDay: 15,
    createdAt: new Date(2026, 10, 10, 9, 0, 0).toISOString(),
  });
  const olderEval = evaluateObligation(olderObligation, now);
  assert.equal(olderEval.dueDateStr, '2026-11-15');
  assert.equal(olderEval.status, 'vencido');
  assert.equal(olderEval.daysUntilDue, -10);
  assert.equal(olderEval.isAlarmDueNow, true);
});

test('evaluateObligation preserves unpaid previous-month debt across month rollover and honors paidPeriods', () => {
  // Created in Sep 2026, due on day 20. Today is Nov 5, 2026. October was NOT paid -> must remain overdue for 2026-10!
  const now = new Date(2026, 10, 5, 10, 0, 0);
  const unpaidRollover = makeObligation({
    dueDay: 20,
    createdAt: '2026-09-01T08:00:00.000Z',
    lastPaidMonth: '2026-09',
  });

  const rolloverEval = evaluateObligation(unpaidRollover, now);
  assert.equal(rolloverEval.targetMonth, '2026-10');
  assert.equal(rolloverEval.dueDateStr, '2026-10-20');
  assert.equal(rolloverEval.status, 'vencido');
  assert.equal(rolloverEval.daysUntilDue, -16);
  assert.ok(rolloverEval.statusLabel.includes('2026-10'));

  // Once 2026-10 is recorded in paidPeriods, it advances to current month 2026-11 (scheduled)
  const octPaid = makeObligation({
    dueDay: 20,
    createdAt: '2026-09-01T08:00:00.000Z',
    paidPeriods: ['2026-09', '2026-10'],
  });
  const novEval = evaluateObligation(octPaid, now);
  assert.equal(novEval.targetMonth, '2026-11');
  assert.equal(novEval.status, 'programado');
});

test('idempotent obligation payment IDs, duplicate guards, and reversion on voided expense', () => {
  const ob = makeObligation({
    id: 'obl-rent',
    title: 'Arriendo Templo',
    paidPeriods: ['2026-10', '2026-11'],
    lastPaidMonth: '2026-11',
    lastPaidTransactionId: 'obpay_obl-rent_2026-11',
  });

  // Deterministic ID for initial vs post-void retry
  assert.equal(buildObligationPaymentTxId('obl-rent', '2026-11', 0), 'obpay_obl-rent_2026-11');
  assert.equal(buildObligationPaymentTxId('obl-rent', '2026-11', 1), 'obpay_obl-rent_2026-11_r2');

  const activeTx: Transaction = {
    id: 'obpay_obl-rent_2026-11',
    type: 'expense',
    category: 'arriendo',
    amount: 1500000,
    date: '2026-11-10',
    serviceName: 'Obligación Fija Mensual',
    memberOrPayee: 'Inmobiliaria',
    paymentMethod: 'transferencia',
    receiptNumber: 'EGR-0010',
    description: 'Pago arriendo Nov 2026',
    recordedBy: 'Tesorero',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: 'uid-1',
    status: 'aprobado',
    obligationId: 'obl-rent',
    obligationPeriod: '2026-11',
    createdAt: '2026-11-10T10:00:00.000Z',
  };

  assert.equal(hasActivePaymentForObligationPeriod(ob, '2026-11', [activeTx]), true);
  assert.equal(hasActivePaymentForObligationPeriod(ob, '2026-12', [activeTx]), false);

  // Reverting on void restores previous paid period (2026-10) and clears 2026-11
  const reverted = buildRevertedObligationForVoidedTx(activeTx, [ob], '2026-11-12T12:00:00.000Z');
  assert.ok(reverted);
  assert.deepEqual(reverted.paidPeriods, ['2026-10']);
  assert.equal(reverted.lastPaidMonth, '2026-10');
  assert.equal(reverted.lastPaidTransactionId, '');

  // After voiding, active payment check is false and voided count increments to 1
  const voidedTx: Transaction = { ...activeTx, status: 'anulado' };
  assert.equal(hasActivePaymentForObligationPeriod(reverted, '2026-11', [voidedTx]), false);
  assert.equal(countVoidedPaymentsForObligationPeriod('obl-rent', '2026-11', [voidedTx]), 1);
});



