import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Transaction } from '../types/treasury';
import {
  buildConsolidatedLedger,
  calculateDenominationalContributionForMonth,
  computeCashBankReconciliation,
  computeSystemBalancesAtDate,
  extractPrayerRequests,
  formatPrayerRequestsForShare,
  getNextConsecutiveReceiptNumber,
  isCashPaymentMethod,
  isDenominationalContributionCategory,
} from './accountingLogic';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id || 'tx_1',
    type: overrides.type || 'income',
    category: overrides.category || 'diezmo',
    amount: overrides.amount ?? 100000,
    date: overrides.date || '2026-03-15',
    serviceName: overrides.serviceName || 'Culto Dominical Central (Mañana)',
    memberOrPayee: overrides.memberOrPayee || 'Carlos Mendoza',
    paymentMethod: overrides.paymentMethod || 'efectivo',
    receiptNumber: overrides.receiptNumber || 'ING-0001',
    description: overrides.description || '',
    prayerRequest: overrides.prayerRequest,
    recordedBy: 'Tesorero',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: 'uid-1',
    status: 'aprobado',
    createdAt: overrides.createdAt || '2026-03-15T10:00:00.000Z',
  };
}

describe('getNextConsecutiveReceiptNumber', () => {
  it('starts at ING-0001 and EGR-0001 when no transactions exist', () => {
    assert.equal(getNextConsecutiveReceiptNumber([], 'income'), 'ING-0001');
    assert.equal(getNextConsecutiveReceiptNumber([], 'expense'), 'EGR-0001');
  });

  it('increments sequentially per transaction type and ignores legacy random REC- prefixes', () => {
    const txs = [
      makeTx({ id: '1', type: 'income', receiptNumber: 'REC-8472' }),
      makeTx({ id: '2', type: 'income', receiptNumber: 'ING-0004' }),
      makeTx({ id: '3', type: 'income', receiptNumber: 'ING-0012' }),
      makeTx({ id: '4', type: 'expense', receiptNumber: 'EGR-0003' }),
      makeTx({ id: '5', type: 'expense', receiptNumber: 'OBL-9999' }),
    ];

    assert.equal(getNextConsecutiveReceiptNumber(txs, 'income'), 'ING-0013');
    assert.equal(getNextConsecutiveReceiptNumber(txs, 'income', 2), 'ING-0015');
    assert.equal(getNextConsecutiveReceiptNumber(txs, 'expense'), 'EGR-0004');
  });

  it('ignores arbitrary pure numeric supplier invoice numbers so they do not hijack the consecutive sequence', () => {
    const txs = [
      makeTx({ id: '1', type: 'expense', receiptNumber: '10001' }),
      makeTx({ id: '2', type: 'income', receiptNumber: 'ING-0010' }),
    ];
    assert.equal(getNextConsecutiveReceiptNumber(txs, 'expense'), 'EGR-0001');
    assert.equal(getNextConsecutiveReceiptNumber(txs, 'income'), 'ING-0011');
  });
});

describe('calculateDenominationalContributionForMonth', () => {
  it('detects denominational and 5% circuit/mission categories accurately', () => {
    assert.equal(isDenominationalContributionCategory('aporte_denominacion'), true);
    assert.equal(isDenominationalContributionCategory('aporte_5_circuito', 'Aporte 5% Circuito Cesar Norte'), true);
    assert.equal(isDenominationalContributionCategory('aporte_5_pdv', 'Aporte 5% Palabra de Vida'), true);
    assert.equal(isDenominationalContributionCategory('pastoral', 'Salario Pastoral'), false);
  });

  it('calculates 10% and 5% splits from Diezmos + Ofrendas Generales of the selected month', () => {
    const txs = [
      makeTx({ id: '1', type: 'income', category: 'diezmo', amount: 2000000, date: '2026-03-01' }),
      makeTx({ id: '2', type: 'income', category: 'ofrenda_general', amount: 500000, date: '2026-03-08' }),
      makeTx({ id: '3', type: 'income', category: 'pro_templo', amount: 1000000, date: '2026-03-08' }), // excluded from base
      makeTx({ id: '4', type: 'income', category: 'diezmo', amount: 900000, date: '2026-02-15' }), // other month
      makeTx({ id: '5', type: 'expense', category: 'aporte_denominacion', amount: 125000, date: '2026-03-20' }),
    ];

    const res10 = calculateDenominationalContributionForMonth(txs, '2026-03', 10, {
      categoryId: 'aporte_denominacion',
    });
    assert.equal(res10.tithesTotal, 2000000);
    assert.equal(res10.offeringsTotal, 500000);
    assert.equal(res10.baseTotal, 2500000);
    assert.equal(res10.calculatedAmount, 250000);
    assert.equal(res10.alreadyPaidSameCategory, 125000);
    assert.equal(res10.pendingAmount, 125000);

    const res5 = calculateDenominationalContributionForMonth(txs, '2026-03', 5, {
      categoryId: 'aporte_5_palabra_vida',
    });
    assert.equal(res5.calculatedAmount, 125000);
    assert.equal(res5.alreadyPaidSameCategory, 0);
    assert.equal(res5.pendingAmount, 125000);
  });
});

describe('buildConsolidatedLedger', () => {
  it('splits Caja (Efectivo) and Bancos running balances accurately across opening and period dates', () => {
    assert.equal(isCashPaymentMethod('efectivo'), true);
    assert.equal(isCashPaymentMethod('transferencia'), false);
    assert.equal(isCashPaymentMethod('consignacion'), false);

    const txs = [
      makeTx({ id: '1', type: 'income', amount: 500000, date: '2026-02-20', paymentMethod: 'efectivo', createdAt: '2026-02-20T10:00:00Z' }),
      makeTx({ id: '2', type: 'income', amount: 300000, date: '2026-02-25', paymentMethod: 'transferencia', createdAt: '2026-02-25T10:00:00Z' }),
      makeTx({ id: '3', type: 'expense', amount: 150000, date: '2026-03-05', paymentMethod: 'efectivo', createdAt: '2026-03-05T10:00:00Z' }),
      makeTx({ id: '4', type: 'income', amount: 400000, date: '2026-03-10', paymentMethod: 'consignacion', createdAt: '2026-03-10T10:00:00Z' }),
      makeTx({ id: '5', type: 'expense', amount: 200000, date: '2026-03-12', paymentMethod: 'transferencia', createdAt: '2026-03-12T10:00:00Z' }),
    ];

    const ledger = buildConsolidatedLedger(txs, {
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      order: 'asc',
    });

    assert.equal(ledger.openingCash, 500000);
    assert.equal(ledger.openingBank, 300000);
    assert.equal(ledger.openingTotal, 800000);

    assert.equal(ledger.periodIncomes, 400000);
    assert.equal(ledger.periodExpenses, 350000);
    assert.equal(ledger.endingCash, 350000);
    assert.equal(ledger.endingBank, 500000);
    assert.equal(ledger.endingTotal, 850000);

    assert.equal(ledger.entries.length, 3);
    assert.equal(ledger.entries[0].cashBalanceAfter, 350000);
    assert.equal(ledger.entries[0].bankBalanceAfter, 300000);
    assert.equal(ledger.entries[1].bankBalanceAfter, 700000);
    assert.equal(ledger.entries[2].totalBalanceAfter, 850000);
  });
});

describe('computeSystemBalancesAtDate & computeCashBankReconciliation', () => {
  it('computes exact book balances up to cutoff date and detects cuadrado vs con_diferencia', () => {
    const txs = [
      makeTx({ id: '1', type: 'income', amount: 250000, date: '2026-03-01', paymentMethod: 'efectivo' }),
      makeTx({ id: '2', type: 'income', amount: 500000, date: '2026-03-02', paymentMethod: 'transferencia' }),
      makeTx({ id: '3', type: 'expense', amount: 50000, date: '2026-03-10', paymentMethod: 'efectivo' }),
      makeTx({ id: '4', type: 'income', amount: 900000, date: '2026-04-01', paymentMethod: 'efectivo' }), // after cutoff
    ];

    const books = computeSystemBalancesAtDate(txs, '2026-03-31');
    assert.equal(books.cashBalance, 200000);
    assert.equal(books.bankBalance, 500000);
    assert.equal(books.totalBalance, 700000);

    const exact = computeCashBankReconciliation({
      systemCashBalance: books.cashBalance,
      systemBankBalance: books.bankBalance,
      bills: { '100000': 1, '50000': 2 },
      coins: {},
      bankStatementBalance: 450000,
      pendingDeposits: 100000,
      pendingWithdrawals: 50000,
      bankAdjustments: 0,
    });

    assert.equal(exact.physicalCashTotal, 200000);
    assert.equal(exact.cashDifference, 0);
    assert.equal(exact.adjustedBankBalance, 500000);
    assert.equal(exact.bankDifference, 0);
    assert.equal(exact.status, 'cuadrado');

    const diff = computeCashBankReconciliation({
      systemCashBalance: books.cashBalance,
      systemBankBalance: books.bankBalance,
      bills: { '100000': 1, '50000': 1 },
      coins: { '1000': 5 },
      bankStatementBalance: 500000,
      pendingDeposits: 0,
      pendingWithdrawals: 0,
      bankAdjustments: 0,
    });

    assert.equal(diff.physicalCashTotal, 155000);
    assert.equal(diff.cashDifference, -45000);
    assert.equal(diff.status, 'con_diferencia');
  });
});

describe('extractPrayerRequests & formatPrayerRequestsForShare', () => {
  it('extracts non-empty prayer requests and formats WhatsApp share output', () => {
    const txs = [
      makeTx({ id: '1', memberOrPayee: 'Ana Gómez', date: '2026-03-10', prayerRequest: 'Por la sanidad de mi madre' }),
      makeTx({ id: '2', memberOrPayee: 'Pedro Ruiz', date: '2026-03-12', prayerRequest: '   ' }),
      makeTx({ id: '3', memberOrPayee: 'Luis Torres', date: '2026-03-15', prayerRequest: 'Por empleo y provisión familiar' }),
    ];

    const list = extractPrayerRequests(txs);
    assert.equal(list.length, 2);
    assert.equal(list[0].memberName, 'Luis Torres');
    assert.equal(list[1].memberName, 'Ana Gómez');

    const shareText = formatPrayerRequestsForShare(list, 'Iglesia Casa de Dios', 'Marzo 2026');
    assert.ok(shareText.includes('IGLESIA CASA DE DIOS'));
    assert.ok(shareText.includes('Por empleo y provisión familiar'));
    assert.ok(shareText.includes('Ana Gómez'));
  });
});

describe('internal Caja <-> Banco transfers and opening balances', () => {
  it('generates TRL-XXXX consecutives and shifts Cash/Bank balances without inflating incomes or expenses', () => {
    assert.equal(getNextConsecutiveReceiptNumber([], 'transfer'), 'TRL-0001');

    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'income', amount: 1000000, date: '2026-03-01', paymentMethod: 'efectivo', createdAt: '2026-03-01T09:00:00Z' }),
      makeTx({
        id: '2',
        type: 'transfer',
        category: 'traslado_caja_banco',
        transferDirection: 'cash_to_bank',
        amount: 600000,
        date: '2026-03-05',
        paymentMethod: 'consignacion',
        receiptNumber: 'TRL-0001',
        createdAt: '2026-03-05T11:00:00Z',
      }),
      makeTx({
        id: '3',
        type: 'transfer',
        category: 'traslado_banco_caja',
        transferDirection: 'bank_to_cash',
        amount: 100000,
        date: '2026-03-08',
        paymentMethod: 'efectivo',
        receiptNumber: 'TRL-0002',
        createdAt: '2026-03-08T11:00:00Z',
      }),
    ];

    assert.equal(getNextConsecutiveReceiptNumber(txs, 'transfer'), 'TRL-0003');

    const ledger = buildConsolidatedLedger(txs, {
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      order: 'asc',
      initialCashBalance: 200000,
      initialBankBalance: 500000,
    });

    assert.equal(ledger.openingCash, 200000);
    assert.equal(ledger.openingBank, 500000);
    assert.equal(ledger.periodIncomes, 1000000);
    assert.equal(ledger.periodExpenses, 0);
    assert.equal(ledger.periodTransfersCashToBank, 600000);
    assert.equal(ledger.periodTransfersBankToCash, 100000);
    // Cash: 200k + 1M - 600k + 100k = 700k
    assert.equal(ledger.endingCash, 700000);
    // Bank: 500k + 600k - 100k = 1,000,000
    assert.equal(ledger.endingBank, 1000000);
    assert.equal(ledger.endingTotal, 1700000);

    const cutoff = computeSystemBalancesAtDate(txs, '2026-03-31', {
      initialCashBalance: 200000,
      initialBankBalance: 500000,
    });
    assert.equal(cutoff.cashBalance, 700000);
    assert.equal(cutoff.bankBalance, 1000000);
    assert.equal(cutoff.totalBalance, 1700000);
    assert.equal(cutoff.incomeCount, 1);
    assert.equal(cutoff.expenseCount, 0);
  });
});

