import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addConceptToBudget,
  buildAnnualBudgetReport,
  buildProjectedNextYearBudget,
  copyBudgetToYear,
  createEmptyAnnualBudget,
  formatExecutionPercent,
  freezeAnnualBudget,
  isBudgetFrozen,
  removeConceptFromBudget,
  restoreConceptToBudget,
} from './budgetCalculations.ts';
import {
  createCategorySlug,
  getDefaultCategoryDefinitions,
  resolveCategoriesCatalog,
} from './categoriesCatalog.ts';
import {
  AnnualBudget,
  AppUserSession,
  CategoryDefinition,
  Transaction,
} from '../types/treasury.ts';

const MOCK_ADMIN_SESSION: AppUserSession = {
  uid: 'uid_tesorero_test',
  email: 'tesorero@iglesia.org',
  roleId: 'tesorero',
  role: 'Tesorero Principal',
  name: 'Tesorero Principal',
  isAdmin: true,
};

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: `tx_${Math.random().toString(36).slice(2, 7)}`,
    type: 'income',
    category: 'diezmo',
    amount: 100000,
    date: '2026-01-15',
    serviceName: 'Culto Dominical',
    memberOrPayee: 'Miembro',
    paymentMethod: 'efectivo',
    receiptNumber: 'R-001',
    description: 'Prueba',
    recordedBy: 'Tesorero',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: 'tesorero',
    status: 'aprobado',
    createdAt: '2026-01-15T10:00:00.000Z',
    ...overrides,
  };
}

test('resolveCategoriesCatalog preserves protected base categories and supports custom categories', () => {
  const custom: CategoryDefinition[] = [
    ...getDefaultCategoryDefinitions(),
    {
      id: 'siembras',
      label: 'Siembras',
      type: 'income',
      active: true,
    },
    {
      id: 'plan_celular_pastoral',
      label: 'Plan Celular Pastoral',
      type: 'expense',
      group: 'general',
      active: true,
    },
  ];
  const resolved = resolveCategoriesCatalog(custom);
  assert.ok(resolved.some((c) => c.id === 'siembras' && c.type === 'income'));
  assert.ok(resolved.some((c) => c.id === 'plan_celular_pastoral' && c.group === 'general'));

  // Even if someone passes a list missing diezmo, protected categories are restored
  const restored = resolveCategoriesCatalog([
    { id: 'siembras', label: 'Siembras', type: 'income', active: true },
  ]);
  assert.ok(restored.some((c) => c.id === 'diezmo' && c.active && c.protected));
  assert.ok(restored.some((c) => c.id === 'ofrenda_general' && c.active && c.protected));
});

test('createCategorySlug produces unique ASCII Firestore-safe IDs', () => {
  const existing = new Set(['plan_celular', 'diezmo']);
  assert.equal(createCategorySlug('Plan Celular', existing), 'plan_celular_2');
  assert.equal(createCategorySlug('Ofrendas a Predicadores!', existing), 'ofrendas_a_predicadores');
});

test('buildAnnualBudgetReport computes monthly division, actual execution %, projections, and handles 0 budgets safely', () => {
  const budget: AnnualBudget = {
    ...createEmptyAnnualBudget(2026, 'Tesorero'),
    defaultProjectionPercent: 10,
    items: {
      diezmo: { annualAmount: 12000000 }, // 1,000,000 / month, next year 13,200,000
      ofrenda_general: { annualAmount: 6000000, projectionPercent: 20 }, // 500,000 / month, next year 7,200,000
      pastoral: { annualAmount: 12000000 }, // personal group, 1,000,000 / month
      alquiler_sede: { annualAmount: 6000000 }, // general group, 500,000 / month
      servicios_publicos: { annualAmount: 0 }, // 0 budget -> null % instead of NaN/Infinity
    },
  };

  const txs: Transaction[] = [
    makeTx({ type: 'income', category: 'diezmo', amount: 1500000, date: '2026-01-10' }),
    makeTx({ type: 'income', category: 'diezmo', amount: 500000, date: '2026-02-10' }),
    makeTx({ type: 'income', category: 'ofrenda_general', amount: 500000, date: '2026-01-12' }),
    makeTx({ type: 'expense', category: 'pastoral', amount: 1000000, date: '2026-01-30' }),
    makeTx({ type: 'expense', category: 'servicios_publicos', amount: 120000, date: '2026-01-20' }),
    // Out-of-year transaction must be ignored for 2026 report
    makeTx({ type: 'income', category: 'diezmo', amount: 9999999, date: '2025-12-31' }),
  ];

  const report = buildAnnualBudgetReport(2026, budget, txs);

  const diezmoRow = report.incomeRows.find((r) => r.categoryId === 'diezmo')!;
  assert.equal(diezmoRow.annualBudget, 12000000);
  assert.equal(diezmoRow.monthlyBudget, 1000000);
  assert.equal(diezmoRow.projectedNextYear, 13200000);
  assert.equal(diezmoRow.months[0].executed, 1500000);
  assert.equal(diezmoRow.months[0].executionPercent, 150);
  assert.equal(diezmoRow.months[1].executed, 500000);
  assert.equal(diezmoRow.months[1].executionPercent, 50);
  assert.equal(diezmoRow.totalExecutedYtd, 2000000);

  const ofrendaRow = report.incomeRows.find((r) => r.categoryId === 'ofrenda_general')!;
  assert.equal(ofrendaRow.projectionPercent, 20);
  assert.equal(ofrendaRow.projectedNextYear, 7200000);

  const serviciosRow = report.generalExpenseRows.find((r) => r.categoryId === 'servicios_publicos')!;
  assert.equal(serviciosRow.months[0].executed, 120000);
  assert.equal(serviciosRow.months[0].executionPercent, null);
  assert.equal(formatExecutionPercent(serviciosRow.months[0].executionPercent), '—');

  assert.equal(report.personalExpenseTotals.annualBudget, 12000000);
  assert.equal(report.generalExpenseTotals.annualBudget, 6000000);
  assert.equal(report.incomeTotals.totalExecutedYtd, 2500000);
  assert.equal(report.expenseTotals.totalExecutedYtd, 1120000);
  assert.equal(report.netExecutedYtd, 1380000);
});

test('buildProjectedNextYearBudget rolls projected figures cleanly into next fiscal year', () => {
  const source: AnnualBudget = {
    ...createEmptyAnnualBudget(2026, 'Tesorero'),
    defaultProjectionPercent: 10,
    items: {
      diezmo: { annualAmount: 10000000 },
      pastoral: { annualAmount: 12000000, projectionPercent: 5 },
    },
  };
  const next = buildProjectedNextYearBudget(source, 2027, 'Tesorero');
  assert.equal(next.id, 'budget_2027');
  assert.equal(next.year, 2027);
  assert.equal(next.items.diezmo.annualAmount, 11000000);
  assert.equal(next.items.pastoral.annualAmount, 12600000);
});

test('copyBudgetToYear copies exact annual amounts, custom concepts, and removals into a new unfrozen year', () => {
  const draft = createEmptyAnnualBudget(2025, 'Tesorero');
  const { budget: withCustom } = addConceptToBudget(draft, {
    label: 'Ofrenda de Misión Internacional',
    type: 'income',
    initialAmount: 3600000,
  });
  const withRemoved = removeConceptFromBudget(withCustom, 'primicias');
  const frozen2025 = freezeAnnualBudget(
    {
      ...withRemoved,
      items: {
        ...withRemoved.items,
        diezmo: { annualAmount: 23216243 },
        ofrenda_general: { annualAmount: 7447297 },
        servicios_publicos: { annualAmount: 0 },
      },
    },
    MOCK_ADMIN_SESSION,
    'Acta Junta #01-2025'
  );

  const copied = copyBudgetToYear(frozen2025, 2026, 'Tesorero');
  assert.equal(copied.id, 'budget_2026');
  assert.equal(copied.year, 2026);
  assert.equal(copied.defaultProjectionPercent, 0);
  assert.equal(copied.items.diezmo.annualAmount, 23216243);
  assert.equal(copied.items.ofrenda_general.annualAmount, 7447297);
  assert.equal(copied.items.servicios_publicos, undefined);
  assert.equal(isBudgetFrozen(copied), false);
  assert.equal(copied.frozenAt, undefined);
  assert.ok(copied.customConcepts?.some((c) => c.label === 'Ofrenda de Misión Internacional'));
  assert.ok(copied.removedCategoryIds?.includes('primicias'));
});

test('addConceptToBudget, removeConceptFromBudget, and restoreConceptToBudget manage per-year income & expense concepts cleanly', () => {
  const base = createEmptyAnnualBudget(2026, 'Tesorero');

  const addedIncome = addConceptToBudget(base, {
    label: 'Ofrenda de Misión Internacional',
    type: 'income',
    initialAmount: 2400000,
  });
  assert.equal(addedIncome.createdConcept.id, 'ofrenda_de_mision_internacional');
  assert.equal(addedIncome.budget.items.ofrenda_de_mision_internacional.annualAmount, 2400000);

  const addedPersonal = addConceptToBudget(addedIncome.budget, {
    label: 'Bono Pastor Juvenil',
    type: 'expense',
    group: 'personal',
    initialAmount: 1200000,
  });
  const addedGeneral = addConceptToBudget(addedPersonal.budget, {
    label: 'Mantenimiento Audiovisual',
    type: 'expense',
    group: 'general',
    initialAmount: 1800000,
  });

  // Duplicate label in same type is rejected
  assert.throws(() => {
    addConceptToBudget(addedGeneral.budget, {
      label: 'ofrenda de misión internacional',
      type: 'income',
    });
  });

  const txs: Transaction[] = [
    makeTx({
      type: 'income',
      category: 'ofrenda_de_mision_internacional',
      amount: 600000,
      date: '2026-03-10',
    }),
    makeTx({
      type: 'expense',
      category: 'mantenimiento_audiovisual',
      amount: 450000,
      date: '2026-03-15',
    }),
  ];

  const report = buildAnnualBudgetReport(2026, addedGeneral.budget, txs);
  const missionRow = report.incomeRows.find((r) => r.categoryId === 'ofrenda_de_mision_internacional')!;
  assert.equal(missionRow.monthlyBudget, 200000);
  assert.equal(missionRow.totalExecutedYtd, 600000);
  assert.equal(missionRow.annualExecutionPercent, 25);

  const personalRow = report.personalExpenseRows.find((r) => r.categoryId === 'bono_pastor_juvenil')!;
  assert.equal(personalRow.monthlyBudget, 100000);

  const generalRow = report.generalExpenseRows.find((r) => r.categoryId === 'mantenimiento_audiovisual')!;
  assert.equal(generalRow.monthlyBudget, 150000);
  assert.equal(generalRow.totalExecutedYtd, 450000);

  // Removing a default concept removes it from 2026 report and exposes it in removedConcepts without touching 2027
  const afterRemove = removeConceptFromBudget(addedGeneral.budget, 'diezmo');
  const reportAfterRemove = buildAnnualBudgetReport(2026, afterRemove, txs);
  assert.equal(reportAfterRemove.incomeRows.some((r) => r.categoryId === 'diezmo'), false);
  assert.ok(reportAfterRemove.removedConcepts.some((r) => r.categoryId === 'diezmo'));

  const report2027 = buildAnnualBudgetReport(2027, createEmptyAnnualBudget(2027, 'Tesorero'), []);
  assert.equal(report2027.incomeRows.some((r) => r.categoryId === 'diezmo'), true);

  // Restoring brings it right back
  const afterRestore = restoreConceptToBudget(afterRemove, 'diezmo');
  const reportAfterRestore = buildAnnualBudgetReport(2026, afterRestore, txs);
  assert.equal(reportAfterRestore.incomeRows.some((r) => r.categoryId === 'diezmo'), true);
});

test('freezeAnnualBudget locks the budget permanently and blocks subsequent concept additions or removals', () => {
  const base = createEmptyAnnualBudget(2026, 'Tesorero');
  const { budget: withIncome } = addConceptToBudget(base, {
    label: 'Campaña Templo',
    type: 'income',
    initialAmount: 12000000,
  });

  const frozen = freezeAnnualBudget(withIncome, MOCK_ADMIN_SESSION, 'Acta Junta Directiva #04-2026');
  assert.equal(isBudgetFrozen(frozen), true);
  assert.equal(frozen.frozenBy, 'Tesorero Principal');
  assert.equal(frozen.frozenByUid, 'uid_tesorero_test');
  assert.equal(frozen.approvalReference, 'Acta Junta Directiva #04-2026');
  assert.ok(frozen.frozenAt);

  // Attempting to add throws
  assert.throws(() => {
    addConceptToBudget(frozen, { label: 'Otro Ingreso', type: 'income', initialAmount: 500000 });
  });

  // Attempting to remove or restore is a strict no-op
  const attemptedRemove = removeConceptFromBudget(frozen, 'campana_templo');
  assert.equal(attemptedRemove, frozen);
  const attemptedRestore = restoreConceptToBudget(frozen, 'diezmo');
  assert.equal(attemptedRestore, frozen);
});

test('summarizeBudgetPendingChanges tracks staged additions, deletions, restorations, and amount edits accurately', async () => {
  const { summarizeBudgetPendingChanges } = await import('./budgetCalculations.ts');

  const saved: AnnualBudget = {
    ...createEmptyAnnualBudget(2026, 'Tesorero'),
    items: {
      diezmo: { annualAmount: 12000000 },
      ofrenda_general: { annualAmount: 4000000 },
    },
    removedCategoryIds: ['primicias'],
  };

  // Identical clone -> zero pending changes
  const identical = summarizeBudgetPendingChanges(saved, {
    ...saved,
    items: { ...saved.items },
    removedCategoryIds: [...(saved.removedCategoryIds || [])],
  });
  assert.equal(identical.hasChanges, false);
  assert.equal(identical.totalChanges, 0);

  // Stage: add custom income concept, remove ofrenda_general, restore primicias, change diezmo amount
  const step1 = addConceptToBudget(saved, {
    label: 'Ofrenda Misión Internacional',
    type: 'income',
    initialAmount: 2400000,
  }).budget;
  const step2 = removeConceptFromBudget(step1, 'ofrenda_general');
  const step3 = restoreConceptToBudget(step2, 'primicias');
  const draft: AnnualBudget = {
    ...step3,
    items: {
      ...step3.items,
      diezmo: { annualAmount: 15000000 },
    },
  };

  const diff = summarizeBudgetPendingChanges(saved, draft);
  assert.equal(diff.hasChanges, true);
  assert.deepEqual(diff.addedConceptIds, ['ofrenda_mision_internacional']);
  assert.deepEqual(diff.removedConceptIds, ['ofrenda_general']);
  assert.deepEqual(diff.restoredConceptIds, ['primicias']);
  assert.deepEqual(diff.modifiedAmountIds, ['diezmo']);
  assert.equal(diff.projectionPercentChanged, false);
  assert.equal(diff.totalChanges, 4);

  // Changing only the single annual projection % marks budget dirty
  const onlyPctChanged = summarizeBudgetPendingChanges(saved, {
    ...saved,
    defaultProjectionPercent: 12,
  });
  assert.equal(onlyPctChanged.projectionPercentChanged, true);
  assert.equal(onlyPctChanged.hasChanges, true);
  assert.equal(onlyPctChanged.totalChanges, 1);
});

test('buildAnnualBudgetReport computes projectedMonthly as projectedNextYear / 12 using single annual projection %', () => {
  const budget: AnnualBudget = {
    ...createEmptyAnnualBudget(2027, 'Tesorero', 10),
    items: {
      diezmo: { annualAmount: 12000000 }, // +10% => 13,200,000 => ÷12 = 1,100,000
      pastoral: { annualAmount: 6000000 }, // +10% => 6,600,000 => ÷12 = 550,000
    },
  };
  const report = buildAnnualBudgetReport(2027, budget, []);
  const diezmo = report.incomeRows.find((r) => r.categoryId === 'diezmo')!;
  assert.equal(diezmo.projectedNextYear, 13200000);
  assert.equal(diezmo.projectedMonthly, 1100000);
  assert.equal(report.incomeTotals.projectedMonthly, 1100000);
  // Auto denominational 10% of diezmo (1,200,000 -> +10% = 1,320,000 -> ÷12 = 110,000)
  assert.equal(report.denominationalExpenseRow?.annualBudget, 1200000);
  assert.equal(report.denominationalExpenseRow?.projectedNextYear, 1320000);
  assert.equal(report.denominationalExpenseRow?.projectedMonthly, 110000);
  // Total expenses projected monthly = 550,000 (pastoral) + 110,000 (auto 10%) = 660,000
  assert.equal(report.expenseTotals.projectedMonthly, 660000);
  assert.equal(report.netProjectedMonthly, 440000);
});

test('buildAnnualBudgetReport auto-calculates Aporte Sede Denominacional, prevents duplication/removal, and tracks real execution', () => {
  const budget: AnnualBudget = {
    ...createEmptyAnnualBudget(2026, 'Tesorero', 10),
    items: {
      diezmo: { annualAmount: 50000000 },
      ofrenda_general: { annualAmount: 20000000 },
      pro_templo: { annualAmount: 15000000 }, // Restricted fund: excluded from denominational base
      pastoral: { annualAmount: 24000000 },
      servicios_publicos: { annualAmount: 6000000 },
      // Even if a stale manual value exists, the auto formula must override it
      aporte_denominacion: { annualAmount: 999999 },
    },
    removedCategoryIds: ['aporte_denominacion'], // Must be ignored for mandatory auto row
  };

  // Attempting to remove aporte_denominacion must be a no-op
  const afterRemoveAttempt = removeConceptFromBudget(budget, 'aporte_denominacion');
  assert.equal(afterRemoveAttempt, budget);

  const txs: Transaction[] = [
    makeTx({
      type: 'expense',
      category: 'aporte_denominacion',
      amount: 1400000,
      date: '2026-02-28',
    }),
  ];

  const report = buildAnnualBudgetReport(2026, budget, txs, undefined, 10);

  // Must not appear inside generalExpenseRows or personalExpenseRows (no double-counting)
  assert.equal(
    report.generalExpenseRows.some((r) => r.categoryId === 'aporte_denominacion'),
    false
  );
  assert.equal(
    report.personalExpenseRows.some((r) => r.categoryId === 'aporte_denominacion'),
    false
  );
  assert.equal(
    report.removedConcepts.some((r) => r.categoryId === 'aporte_denominacion'),
    false
  );

  // Base = 50M + 20M = 70M -> 10% = 7,000,000
  assert.equal(report.denominationalBaseAnnual, 70000000);
  assert.equal(report.denominationalPercentage, 10);
  assert.ok(report.denominationalExpenseRow);
  assert.equal(report.denominationalExpenseRow.isAutoCalculated, true);
  assert.equal(report.denominationalExpenseRow.annualBudget, 7000000);
  assert.equal(report.denominationalExpenseRow.projectedNextYear, 7700000);
  assert.equal(report.denominationalExpenseRow.totalExecutedYtd, 1400000);
  assert.equal(report.denominationalExpenseRow.annualExecutionPercent, 20);

  // Total expenses = 24M (personal) + 7M (auto denom) + 6M (general) = 37M
  assert.equal(report.expenseTotals.annualBudget, 37000000);
  // Total incomes = 50M + 20M + 15M = 85M -> Net = 48M
  assert.equal(report.netAnnualBudget, 48000000);

  // Custom configured percentage (e.g. 5%) recalculates automatically
  const report5 = buildAnnualBudgetReport(2026, budget, txs, undefined, 5);
  assert.equal(report5.denominationalExpenseRow?.annualBudget, 3500000);
  assert.equal(report5.expenseTotals.annualBudget, 33500000);
});

test('saveAndLockAnnualBudget freezes automatically on initial save and requires audit reason for corrective edits', async () => {
  const { saveAndLockAnnualBudget } = await import('./budgetCalculations.ts');

  const draft2027: AnnualBudget = {
    ...createEmptyAnnualBudget(2027, 'Tesorero', 10),
    items: {
      diezmo: { annualAmount: 30000000 },
      pastoral: { annualAmount: 24000000 },
    },
  };

  // Initial save automatically freezes/locks the budget
  const locked = saveAndLockAnnualBudget(draft2027, MOCK_ADMIN_SESSION, {
    approvalReference: 'Acta Junta #01-2027',
  });
  assert.equal(locked.isFrozen, true);
  assert.equal(locked.defaultProjectionPercent, 10);
  assert.equal(locked.revisionCount, 1);
  assert.equal(locked.frozenBy, 'Tesorero Principal');
  assert.equal(locked.frozenByUid, 'uid_tesorero_test');
  assert.equal(locked.approvalReference, 'Acta Junta #01-2027');

  // Attempting corrective save without valid reason throws
  assert.throws(() => {
    saveAndLockAnnualBudget(
      { ...locked, isFrozen: false, defaultProjectionPercent: 12 },
      MOCK_ADMIN_SESSION,
      { previousSavedBudget: locked, editReason: 'ok' }
    );
  });

  // Corrective save with valid reason keeps original freeze metadata, increments revision, and re-locks
  const corrected = saveAndLockAnnualBudget(
    {
      ...locked,
      isFrozen: false,
      defaultProjectionPercent: 12,
      items: { ...locked.items, diezmo: { annualAmount: 32000000 } },
    },
    MOCK_ADMIN_SESSION,
    {
      previousSavedBudget: locked,
      editReason: 'Corrección de error de digitación en diezmo anual',
    }
  );
  assert.equal(corrected.isFrozen, true);
  assert.equal(corrected.defaultProjectionPercent, 12);
  assert.equal(corrected.items.diezmo.annualAmount, 32000000);
  assert.equal(corrected.revisionCount, 2);
  assert.equal(corrected.frozenAt, locked.frozenAt);
  assert.equal(corrected.frozenBy, locked.frozenBy);
  assert.equal(corrected.lastEditReason, 'Corrección de error de digitación en diezmo anual');
  assert.equal(corrected.lastEditedByUid, 'uid_tesorero_test');
  assert.ok(corrected.lastEditedAt);
});


