import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActaAutoTransactions,
  buildMonthlyCashFlowSeries,
  calculateCashCountSummary,
  calculateMemberGivingStats,
  calculateTreasurySummary,
  filterMembersForAutocomplete,
  formatCompactCurrency,
  getCategoryLabel,
  getLocalMonthString,
  hasAdminAccess,
} from './treasuryCalculations';
import type { ActaConteo, AppUserSession, Member, Transaction } from '../types/treasury';

const sampleTransactions: Transaction[] = [
  {
    id: 'tx-1',
    type: 'income',
    category: 'diezmo',
    amount: 500000,
    date: '2026-11-05',
    serviceName: 'Culto Dominical Central (Mañana)',
    memberOrPayee: 'Carlos Mendoza',
    paymentMethod: 'efectivo',
    receiptNumber: 'REC-1001',
    description: 'Diezmo mensual',
    recordedBy: 'Laura Gómez',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: 'uid-1',
    status: 'aprobado',
    createdAt: '2026-11-05T15:00:00Z',
  },
  {
    id: 'tx-2',
    type: 'income',
    category: 'ofrenda_general',
    amount: 200000,
    date: '2026-11-05',
    serviceName: 'Culto Dominical Central (Mañana)',
    memberOrPayee: 'Alfolí General / Feligresía',
    paymentMethod: 'efectivo',
    receiptNumber: 'REC-1002',
    description: 'Ofrenda culto',
    recordedBy: 'Sofía Pardo',
    recordedByRole: 'Auxiliar 1',
    recordedByUid: 'uid-2',
    status: 'aprobado',
    createdAt: '2026-11-05T15:05:00Z',
  },
  {
    id: 'tx-3',
    type: 'income',
    category: 'ofrenda_misionera',
    amount: 100000,
    date: '2026-10-12',
    serviceName: 'Culto Dominical Central (Mañana)',
    memberOrPayee: 'Ana Pérez',
    paymentMethod: 'transferencia',
    receiptNumber: 'REC-1003',
    description: 'Aporte misiones',
    recordedBy: 'Laura Gómez',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: 'uid-1',
    status: 'aprobado',
    createdAt: '2026-10-12T15:00:00Z',
  },
  {
    id: 'tx-4',
    type: 'expense',
    category: 'servicios_publicos',
    amount: 180000,
    date: '2026-11-10',
    serviceName: 'Gasto Operativo',
    memberOrPayee: 'Afinia Energía',
    paymentMethod: 'transferencia',
    receiptNumber: 'FAC-882',
    description: 'Factura de energía',
    recordedBy: 'Laura Gómez',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: 'uid-1',
    status: 'aprobado',
    createdAt: '2026-11-10T10:00:00Z',
  },
];

test('calculateTreasurySummary computes incomes, expenses, denominational 10% base, and net local cash accurately', () => {
  const summary = calculateTreasurySummary(sampleTransactions, 10);

  assert.equal(summary.totalIncomes, 800000);
  assert.equal(summary.totalExpenses, 180000);
  assert.equal(summary.netBalance, 620000);
  assert.equal(summary.tithesTotal, 500000);
  assert.equal(summary.generalOfferingsTotal, 200000);
  assert.equal(summary.missionsTotal, 100000);
  assert.equal(summary.tithesAndOfferingsBase, 700000);
  // 10% of (500,000 + 200,000) = 70,000
  assert.equal(summary.denominationFee, 70000);
  assert.equal(summary.finalLocalCash, 550000);
  // Unique named contributors excludes Alfolí General
  assert.equal(summary.uniqueContributors, 2);
});

test('calculateCashCountSummary sums bills, coins, transfers and detects balanced vs unbalanced counts', () => {
  const balanced = calculateCashCountSummary(
    { '50000': 2, '20000': 5 }, // 100k + 100k = 200k
    { '1000': 10, '500': 20 },  // 10k + 10k = 20k
    30000,                      // transfers = 30k -> grandTotal = 250k
    150000,
    70000,
    30000
  );

  assert.equal(balanced.totalBills, 200000);
  assert.equal(balanced.totalCoins, 20000);
  assert.equal(balanced.totalCash, 220000);
  assert.equal(balanced.grandTotal, 250000);
  assert.equal(balanced.categorizedTotal, 250000);
  assert.equal(balanced.difference, 0);
  assert.equal(balanced.isBalanced, true);

  const unbalanced = calculateCashCountSummary(
    { '50000': 1 },
    {},
    0,
    40000,
    0,
    0
  );
  assert.equal(unbalanced.difference, 10000);
  assert.equal(unbalanced.isBalanced, false);
});

test('buildMonthlyCashFlowSeries aggregates incomes and expenses into chronological monthly buckets', () => {
  const series = buildMonthlyCashFlowSeries(sampleTransactions, 3, new Date(2026, 10, 20)); // Nov 2026
  assert.equal(series.length, 3);
  assert.equal(series[0].monthKey, '2026-09');
  assert.equal(series[1].monthKey, '2026-10');
  assert.equal(series[1].ingresos, 100000);
  assert.equal(series[1].egresos, 0);
  assert.equal(series[2].monthKey, '2026-11');
  assert.equal(series[2].ingresos, 700000);
  assert.equal(series[2].egresos, 180000);
  assert.equal(series[2].balance, 520000);
});

test('buildActaAutoTransactions creates deterministic ledger entries only for non-zero categories', () => {
  const acta: ActaConteo = {
    id: 'acta-9901',
    serviceName: 'Culto Dominical Central (Mañana)',
    date: '2026-11-15',
    auxiliar1: 'Sofía Pardo',
    auxiliar2: 'Luis Torres',
    tesorero: 'Laura Gómez',
    bills: { '50000': 4 },
    coins: {},
    transfersAmount: 0,
    totalDiezmos: 120000,
    totalOfrendas: 80000,
    totalEspeciales: 0,
    grandTotal: 200000,
    observations: 'Todo conforme',
    recordedBy: 'Laura Gómez',
    recordedByUid: 'uid-1',
    createdAt: '2026-11-15T17:00:00Z',
    verified: true,
  };
  const session: AppUserSession = {
    name: 'Laura Gómez',
    role: 'Tesorero Principal',
    roleId: 'tesorero',
  };

  const txs = buildActaAutoTransactions(acta, session);
  assert.equal(txs.length, 2);
  assert.equal(txs[0].id, 'tx-acta-9901-diezmo');
  assert.equal(txs[0].amount, 120000);
  assert.equal(txs[1].id, 'tx-acta-9901-ofrenda');
  assert.equal(txs[1].amount, 80000);
  assert.equal(txs[0].actaId, 'acta-9901');
});

test('calculateMemberGivingStats summarizes tithes and offerings case-insensitively', () => {
  const stats = calculateMemberGivingStats('  carlos mendoza ', sampleTransactions);
  assert.equal(stats.total, 500000);
  assert.equal(stats.tithes, 500000);
  assert.equal(stats.offerings, 0);
  assert.equal(stats.count, 1);
  assert.equal(stats.lastDate, '2026-11-05');
});

test('helper utilities format labels, months, compact numbers, and admin roles', () => {
  assert.equal(getLocalMonthString(new Date(2026, 0, 5)), '2026-01');
  assert.equal(formatCompactCurrency(1500000), '$1.5M');
  assert.equal(formatCompactCurrency(45000), '$45k');
  assert.equal(getCategoryLabel('diezmo', 'income'), 'Diezmo');
  assert.equal(hasAdminAccess('Tesorero Principal'), true);
  assert.equal(hasAdminAccess('Pastor / Revisor'), true);
  assert.equal(hasAdminAccess('Auxiliar 1'), false);
});

test('filterMembersForAutocomplete matches prefixes, accents, initials, and document numbers', () => {
  const members: Member[] = [
    { id: 'm1', fullName: 'Carlos Núñez', documentNumber: '10651234', active: true, createdAt: '' },
    { id: 'm2', fullName: 'Marta Heredia', documentNumber: '49770011', active: true, createdAt: '' },
    { id: 'm3', fullName: 'María José Pérez', documentNumber: '10022233', active: true, createdAt: '' },
  ];

  // Accent-insensitive prefix
  assert.deepEqual(
    filterMembersForAutocomplete(members, 'nunez').map((m) => m.id),
    ['m1']
  );

  // Word-prefix search with initial letter
  assert.deepEqual(
    filterMembersForAutocomplete(members, 'mar').map((m) => m.id),
    ['m3', 'm2']
  );

  // Multi-word initials ("cn" -> Carlos Núñez)
  assert.deepEqual(
    filterMembersForAutocomplete(members, 'cn').map((m) => m.id),
    ['m1']
  );

  // Document number match
  assert.deepEqual(
    filterMembersForAutocomplete(members, '4977').map((m) => m.id),
    ['m2']
  );

  // External vendor name returns no member suggestions (allows free-text entry)
  assert.deepEqual(filterMembersForAutocomplete(members, 'Afinia Energía'), []);
});

test('calculateTreasurySummary and buildMonthlyCashFlowSeries exclude voided (anulado) transactions', () => {
  const withVoided: Transaction[] = [
    ...sampleTransactions,
    {
      id: 'tx-void-1',
      type: 'income',
      category: 'diezmo',
      amount: 999000,
      date: '2026-11-12',
      serviceName: 'Culto Dominical Central (Mañana)',
      memberOrPayee: 'Registro Duplicado',
      paymentMethod: 'efectivo',
      receiptNumber: 'ING-0099',
      description: 'Anulado por duplicado',
      recordedBy: 'Laura Gómez',
      recordedByRole: 'Tesorero Principal',
      recordedByUid: 'uid-1',
      status: 'anulado',
      voidReason: 'Registro duplicado por error de digitación',
      createdAt: '2026-11-12T15:00:00Z',
    },
  ];

  const summary = calculateTreasurySummary(withVoided, 10);
  assert.equal(summary.totalIncomes, 800000);
  assert.equal(summary.tithesTotal, 500000);
  assert.equal(summary.incomeCount, 3);

  const series = buildMonthlyCashFlowSeries(withVoided, 3, new Date(2026, 10, 20));
  assert.equal(series[2].ingresos, 700000);
});

test('calculateTreasurySummary avoids denominational 10% double-deduction once paid and tracks restricted funds', () => {
  const txs: Transaction[] = [
    ...sampleTransactions,
    // Add earmarked Pro-Templo income (400k) and partial Pro-Templo expense (150k) -> balance 250k
    {
      id: 'tx-pt-in',
      type: 'income',
      category: 'pro_templo',
      amount: 400000,
      date: '2026-11-11',
      serviceName: 'Culto Dominical',
      memberOrPayee: 'Familia Rojas',
      paymentMethod: 'transferencia',
      receiptNumber: 'ING-0010',
      description: 'Aporte construcción',
      recordedBy: 'Laura Gómez',
      recordedByRole: 'Tesorero Principal',
      recordedByUid: 'uid-1',
      status: 'aprobado',
      createdAt: '2026-11-11T10:00:00Z',
    },
    {
      id: 'tx-pt-out',
      type: 'expense',
      category: 'pro_templo',
      amount: 150000,
      date: '2026-11-12',
      serviceName: 'Gasto Operativo',
      memberOrPayee: 'Ferretería Central',
      paymentMethod: 'transferencia',
      receiptNumber: 'EGR-0005',
      description: 'Cemento construcción',
      recordedBy: 'Laura Gómez',
      recordedByRole: 'Tesorero Principal',
      recordedByUid: 'uid-1',
      status: 'aprobado',
      createdAt: '2026-11-12T10:00:00Z',
    },
    // Pay the 10% denominational contribution (70,000)
    {
      id: 'tx-denom-paid',
      type: 'expense',
      category: 'aporte_denominacion',
      amount: 70000,
      date: '2026-11-15',
      serviceName: 'Gasto Operativo',
      memberOrPayee: 'Sede Nacional',
      paymentMethod: 'transferencia',
      receiptNumber: 'EGR-0006',
      description: 'Pago 10% denominacional',
      recordedBy: 'Laura Gómez',
      recordedByRole: 'Tesorero Principal',
      recordedByUid: 'uid-1',
      status: 'aprobado',
      createdAt: '2026-11-15T10:00:00Z',
    },
    // Internal Caja -> Banco transfer must NOT inflate incomes or expenses
    {
      id: 'tx-trl-1',
      type: 'transfer',
      category: 'traslado_caja_banco',
      transferDirection: 'cash_to_bank',
      amount: 300000,
      date: '2026-11-16',
      serviceName: 'Traslado Interno',
      memberOrPayee: 'Consignación Bancolombia',
      paymentMethod: 'consignacion',
      receiptNumber: 'TRL-0001',
      description: 'Traslado de efectivo a banco',
      recordedBy: 'Laura Gómez',
      recordedByRole: 'Tesorero Principal',
      recordedByUid: 'uid-1',
      status: 'aprobado',
      createdAt: '2026-11-16T10:00:00Z',
    },
  ];

  const summary = calculateTreasurySummary(txs, 10);
  // Incomes = 800k + 400k = 1,200,000 (transfer ignored)
  assert.equal(summary.totalIncomes, 1200000);
  // Expenses = 180k + 150k + 70k = 400,000 (transfer ignored)
  assert.equal(summary.totalExpenses, 400000);
  assert.equal(summary.netBalance, 800000);

  // Denominational 10% caused = 70k, paid = 70k -> pending = 0 -> finalLocalCash = netBalance (NO double-deduction!)
  assert.equal(summary.denominationFee, 70000);
  assert.equal(summary.denominationalPaid, 70000);
  assert.equal(summary.pendingDenominationFee, 0);
  assert.equal(summary.finalLocalCash, 800000);

  // Restricted funds: Pro-Templo (250k) + Misiones (100k) = 350k
  const proTemplo = summary.restrictedFunds.find((f) => f.id === 'pro_templo');
  const misiones = summary.restrictedFunds.find((f) => f.id === 'misiones');
  assert.equal(proTemplo?.balance, 250000);
  assert.equal(misiones?.balance, 100000);
  assert.equal(summary.totalRestrictedFunds, 350000);
  assert.equal(summary.unrestrictedGeneralBalance, 450000);
});

test('buildActaAutoTransactions splits bank transfers from physical cash and marks non-admin entries as pendiente_revision', () => {
  const acta: ActaConteo = {
    id: 'acta-8802',
    serviceName: 'Culto Dominical Central (Mañana)',
    date: '2026-11-22',
    auxiliar1: 'Sofía Pardo',
    auxiliar2: 'Luis Torres',
    tesorero: 'Laura Gómez',
    bills: { '50000': 4 }, // 200k cash
    coins: {},
    transfersAmount: 150000, // 150k bank transfer
    totalDiezmos: 200000,
    totalOfrendas: 100000,
    totalEspeciales: 50000,
    grandTotal: 350000,
    observations: 'Mixto efectivo + transferencias',
    recordedBy: 'Sofía Pardo',
    recordedByUid: 'uid-2',
    createdAt: '2026-11-22T17:00:00Z',
    verified: true,
  };
  const auxSession: AppUserSession = {
    name: 'Sofía Pardo',
    role: 'Auxiliar 1',
    roleId: 'auxiliar1',
    isAdmin: false,
  };

  const txs = buildActaAutoTransactions(acta, auxSession);
  const cashSum = txs
    .filter((t) => t.paymentMethod === 'efectivo')
    .reduce((s, t) => s + t.amount, 0);
  const transferSum = txs
    .filter((t) => t.paymentMethod === 'transferencia')
    .reduce((s, t) => s + t.amount, 0);

  assert.equal(cashSum, 200000);
  assert.equal(transferSum, 150000);
  assert.ok(txs.every((t) => t.status === 'pendiente_revision'));
});

test('calculateMemberGivingStats matches persistent memberId across renames and filters by fiscal year', () => {
  const txs: Transaction[] = [
    {
      ...sampleTransactions[0],
      id: 'tx-m1-2025',
      memberId: 'mem-101',
      memberOrPayee: 'Carlos Mendoza Viejo',
      amount: 300000,
      date: '2025-12-10',
    },
    {
      ...sampleTransactions[0],
      id: 'tx-m1-2026',
      memberId: 'mem-101',
      memberOrPayee: 'Carlos Mendoza Renombrado',
      amount: 600000,
      date: '2026-04-15',
    },
  ];

  const allYears = calculateMemberGivingStats('Carlos Mendoza Renombrado', txs, {
    memberId: 'mem-101',
    year: 'all',
  });
  assert.equal(allYears.total, 900000);
  assert.equal(allYears.count, 2);

  const only2026 = calculateMemberGivingStats('Carlos Mendoza Renombrado', txs, {
    memberId: 'mem-101',
    year: 2026,
  });
  assert.equal(only2026.total, 600000);
  assert.equal(only2026.count, 1);
  assert.equal(only2026.lastDate, '2026-04-15');
});


