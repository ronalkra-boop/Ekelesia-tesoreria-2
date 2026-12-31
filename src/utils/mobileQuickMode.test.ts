import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuickModeDailySummary,
  parseMobileQuickModePreference,
  shouldShowMobileQuickMode,
} from './mobileQuickMode';
import type { Transaction } from '../types/treasury';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id || 'tx-1',
    type: overrides.type || 'income',
    date: overrides.date || '2026-12-30',
    category: overrides.category || 'diezmo',
    serviceName: overrides.serviceName || 'Culto Dominical',
    memberOrPayee: overrides.memberOrPayee || 'Anónimo / Alfolí',
    amount: overrides.amount ?? 100000,
    description: overrides.description || 'Diezmo domingo',
    paymentMethod: overrides.paymentMethod || 'efectivo',
    receiptNumber: overrides.receiptNumber || 'ING-0001',
    recordedBy: 'Tesorero',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: 'u1',
    status: overrides.status || 'aprobado',
    createdAt: overrides.createdAt || '2026-12-30T15:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-12-30T15:00:00.000Z',
  };
}

describe('mobileQuickMode helpers', () => {
  it('defaults unknown preference values to auto', () => {
    assert.equal(parseMobileQuickModePreference(null), 'auto');
    assert.equal(parseMobileQuickModePreference(''), 'auto');
    assert.equal(parseMobileQuickModePreference('desktop'), 'auto');
    assert.equal(parseMobileQuickModePreference('on'), 'on');
    assert.equal(parseMobileQuickModePreference('off'), 'off');
  });

  it('determines visibility accurately across viewport, preference, and role', () => {
    assert.equal(
      shouldShowMobileQuickMode({
        preference: 'auto',
        isMobileViewport: true,
        isReadOnlyRevisor: false,
      }),
      true
    );
    assert.equal(
      shouldShowMobileQuickMode({
        preference: 'auto',
        isMobileViewport: false,
        isReadOnlyRevisor: false,
      }),
      false
    );
    assert.equal(
      shouldShowMobileQuickMode({
        preference: 'off',
        isMobileViewport: true,
        isReadOnlyRevisor: false,
      }),
      false
    );
    assert.equal(
      shouldShowMobileQuickMode({
        preference: 'on',
        isMobileViewport: false,
        isReadOnlyRevisor: false,
      }),
      true
    );
    assert.equal(
      shouldShowMobileQuickMode({
        preference: 'on',
        isMobileViewport: true,
        isReadOnlyRevisor: true,
      }),
      false
    );
  });

  it('summarizes active today incomes/expenses ignoring voided and transfers', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'income', amount: 150000, date: '2026-12-30' }),
      makeTx({ id: '2', type: 'income', amount: 50000, date: '2026-12-30', status: 'anulado' }),
      makeTx({ id: '3', type: 'expense', amount: 40000, date: '2026-12-30', receiptNumber: 'EGR-0001' }),
      makeTx({ id: '4', type: 'transfer', amount: 100000, date: '2026-12-30', receiptNumber: 'TRL-0001' }),
      makeTx({ id: '5', type: 'income', amount: 90000, date: '2026-12-29' }),
    ];

    const summary = buildQuickModeDailySummary(txs, '2026-12-30');
    assert.equal(summary.todayIncomeTotal, 150000);
    assert.equal(summary.todayIncomeCount, 1);
    assert.equal(summary.todayExpenseTotal, 40000);
    assert.equal(summary.todayExpenseCount, 1);
    assert.equal(summary.isShowingFallbackRecent, false);
    assert.equal(summary.visibleItems.length, 3);
  });

  it('falls back cleanly to latest active movements when today has none', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', date: '2026-11-20', amount: 80000 }),
      makeTx({ id: '2', date: '2026-11-25', amount: 120000 }),
      makeTx({ id: '3', date: '2026-11-28', amount: 60000, status: 'anulado' }),
    ];
    const summary = buildQuickModeDailySummary(txs, '2026-12-30', 6);
    assert.equal(summary.todayIncomeTotal, 0);
    assert.equal(summary.isShowingFallbackRecent, true);
    assert.equal(summary.visibleItems.length, 2);
    assert.equal(summary.visibleItems[0].id, '2');
  });
});
