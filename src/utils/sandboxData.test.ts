import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateSandboxReceiptNumbers,
  buildInitialSandboxState,
  createSandboxSession,
} from './sandboxData';
import { canAdministerTreasury, isActiveTransaction } from './auditAndAuth';

test('createSandboxSession grants admin rights to tesorero and pastor, not auxiliar1', () => {
  const tesorero = createSandboxSession('tesorero');
  const pastor = createSandboxSession('pastor');
  const aux1 = createSandboxSession('auxiliar1');

  assert.equal(canAdministerTreasury(tesorero), true);
  assert.equal(canAdministerTreasury(pastor), true);
  assert.equal(canAdministerTreasury(aux1), false);
  assert.equal(aux1.role, 'Auxiliar 1');
});

test('buildInitialSandboxState generates Jan-Nov dataset with 30-40 incomes/mo, ~10 expenses/mo, surplus & deficit months', () => {
  const state = buildInitialSandboxState(new Date('2026-11-27T12:00:00Z'), 20261127);

  assert.ok(state.members.length >= 25);
  assert.equal(state.actas.length, 11);
  assert.equal(state.budgets[0].year, 2026);

  // Group by YYYY-MM for Jan (01) through Nov (11)
  const monthStats = new Map<
    string,
    { incomeCount: number; expenseCount: number; activeIncomeSum: number; activeExpenseSum: number }
  >();

  for (const tx of state.transactions) {
    const ym = tx.date.slice(0, 7);
    const entry = monthStats.get(ym) || {
      incomeCount: 0,
      expenseCount: 0,
      activeIncomeSum: 0,
      activeExpenseSum: 0,
    };
    if (tx.type === 'income') {
      entry.incomeCount += 1;
      if (isActiveTransaction(tx)) entry.activeIncomeSum += tx.amount;
    } else {
      entry.expenseCount += 1;
      if (isActiveTransaction(tx)) entry.activeExpenseSum += tx.amount;
    }
    monthStats.set(ym, entry);
  }

  assert.equal(monthStats.size, 11, 'Expected exactly 11 months (Jan-Nov)');

  let surplusMonths = 0;
  let deficitMonths = 0;

  for (let m = 1; m <= 11; m++) {
    const ym = `2026-${String(m).padStart(2, '0')}`;
    const stats = monthStats.get(ym);
    assert.ok(stats, `Missing month ${ym}`);
    assert.ok(
      stats.incomeCount >= 30 && stats.incomeCount <= 40,
      `Month ${ym} incomeCount ${stats.incomeCount} out of 30..40 range`
    );
    assert.ok(
      stats.expenseCount >= 9 && stats.expenseCount <= 12,
      `Month ${ym} expenseCount ${stats.expenseCount} out of 9..12 range`
    );

    if (stats.activeIncomeSum > stats.activeExpenseSum) {
      surplusMonths += 1;
    } else if (stats.activeExpenseSum > stats.activeIncomeSum) {
      deficitMonths += 1;
    }
  }

  assert.ok(surplusMonths >= 6, `Expected at least 6 surplus months, got ${surplusMonths}`);
  assert.ok(deficitMonths >= 4, `Expected at least 4 deficit months, got ${deficitMonths}`);

  // Verify every Acta de Conteo balances exactly
  for (const acta of state.actas) {
    const billsTotal = Object.entries(acta.bills).reduce(
      (sum, [denom, qty]) => sum + Number(denom) * qty,
      0
    );
    const coinsTotal = Object.entries(acta.coins).reduce(
      (sum, [denom, qty]) => sum + Number(denom) * qty,
      0
    );
    assert.equal(billsTotal + coinsTotal + acta.transfersAmount, acta.grandTotal);
    assert.equal(acta.totalDiezmos + acta.totalOfrendas + acta.totalEspeciales, acta.grandTotal);
  }

  // Ensure zero real personal names leaked into sandbox fixtures
  const serialized = JSON.stringify(state);
  for (const forbidden of ['Maryuri', 'Ahuivi', 'Yesica', 'Ronald', 'Nuñez', 'ronalkra']) {
    assert.equal(serialized.includes(forbidden), false, `Found forbidden name: ${forbidden}`);
  }
});

test('sandbox incomes and expenses have strictly chronological consecutive receipt numbers with zero gaps', () => {
  const state = buildInitialSandboxState(new Date('2026-11-27T12:00:00Z'), 20261127);

  const incomesChrono = state.transactions
    .filter((t) => t.type === 'income')
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  incomesChrono.forEach((tx, idx) => {
    const expected = `ING-${String(idx + 1).padStart(4, '0')}`;
    assert.equal(tx.receiptNumber, expected, `Income at index ${idx} expected ${expected}, got ${tx.receiptNumber}`);
  });

  const expensesChrono = state.transactions
    .filter((t) => t.type === 'expense')
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  expensesChrono.forEach((tx, idx) => {
    const expected = `EGR-${String(idx + 1).padStart(4, '0')}`;
    assert.equal(tx.receiptNumber, expected, `Expense at index ${idx} expected ${expected}, got ${tx.receiptNumber}`);
  });

  // Allocating next numbers continues seamlessly past the highest consecutive
  const nextIncomes = allocateSandboxReceiptNumbers('income', 2, state.transactions);
  assert.deepEqual(nextIncomes, [
    `ING-${String(incomesChrono.length + 1).padStart(4, '0')}`,
    `ING-${String(incomesChrono.length + 2).padStart(4, '0')}`,
  ]);
});
