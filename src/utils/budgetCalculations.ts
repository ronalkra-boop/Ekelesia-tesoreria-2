import {
  AnnualBudget,
  AppUserSession,
  BudgetCustomConcept,
  CategoryDefinition,
  ExpenseCategoryGroup,
  LedgerCategoryType,
  Transaction,
} from '../types/treasury';
import { createCategorySlug, resolveCategoriesCatalog } from './categoriesCatalog';
import { isActiveTransaction } from './auditAndAuth';

export const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export const MONTH_SHORT_NAMES_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

export interface MonthlyBudgetExecution {
  monthIndex: number; // 0..11
  monthKey: string; // YYYY-MM
  budgeted: number;
  executed: number;
  executionPercent: number | null; // null when budgeted === 0
}

export const DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID = 'aporte_denominacion';
export const DENOMINATIONAL_BASE_INCOME_IDS = new Set<string>(['diezmo', 'ofrenda_general']);

export interface BudgetRowReport {
  categoryId: string;
  label: string;
  type: LedgerCategoryType;
  group?: ExpenseCategoryGroup;
  archived: boolean;
  isCustomYearConcept: boolean;
  isAutoCalculated?: boolean;
  autoFormulaNote?: string;
  annualBudget: number;
  projectionPercent: number;
  hasCustomProjectionPercent: boolean;
  projectionDelta: number;
  projectedNextYear: number;
  projectedMonthly: number; // Proyección Anual ÷ 12
  monthlyBudget: number;
  months: MonthlyBudgetExecution[];
  totalExecutedYtd: number;
  annualExecutionPercent: number | null;
}

export interface RemovedBudgetConceptInfo {
  categoryId: string;
  label: string;
  type: LedgerCategoryType;
  group?: ExpenseCategoryGroup;
  executedYtd: number;
}

export interface BudgetSectionTotals {
  annualBudget: number;
  projectionDelta: number;
  projectedNextYear: number;
  projectedMonthly: number; // Proyección Anual ÷ 12
  monthlyBudget: number;
  months: MonthlyBudgetExecution[];
  totalExecutedYtd: number;
  annualExecutionPercent: number | null;
}

export interface AnnualBudgetReport {
  year: number;
  nextYear: number;
  defaultProjectionPercent: number;
  denominationalPercentage: number;
  denominationalBaseAnnual: number;
  openingBalance: number;
  isFrozen: boolean;
  incomeRows: BudgetRowReport[];
  personalExpenseRows: BudgetRowReport[];
  denominationalExpenseRow: BudgetRowReport | null;
  generalExpenseRows: BudgetRowReport[];
  removedConcepts: RemovedBudgetConceptInfo[];
  incomeTotals: BudgetSectionTotals;
  personalExpenseTotals: BudgetSectionTotals;
  denominationalExpenseTotals: BudgetSectionTotals;
  generalExpenseTotals: BudgetSectionTotals;
  expenseTotals: BudgetSectionTotals;
  netAnnualBudget: number;
  netProjectedNextYear: number;
  netProjectedMonthly: number;
  netExecutedYtd: number;
  netMonthly: {
    monthIndex: number;
    budgeted: number;
    executed: number;
  }[];
}

export function isBudgetFrozen(budget: AnnualBudget | null | undefined): boolean {
  return Boolean(budget?.isFrozen);
}

export function clampProjectionPercent(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const clamped = Math.max(-100, Math.min(500, n));
  return Math.round(clamped * 100) / 100;
}

export function createEmptyAnnualBudget(
  year: number,
  updatedBy: string = 'Tesorero',
  defaultProjectionPercent: number = 0
): AnnualBudget {
  return {
    id: `budget_${year}`,
    year,
    defaultProjectionPercent: clampProjectionPercent(defaultProjectionPercent),
    openingBalance: 0,
    items: {},
    customConcepts: [],
    removedCategoryIds: [],
    isFrozen: false,
    notes: '',
    updatedBy,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Adds a new custom income or expense concept directly to a specific year's budget draft.
 * Rejects edits when the budget has been approved and frozen by the board.
 */
export function addConceptToBudget(
  budget: AnnualBudget,
  concept: {
    label: string;
    type: LedgerCategoryType;
    group?: ExpenseCategoryGroup;
    initialAmount?: number;
  },
  existingCatalog?: CategoryDefinition[]
): { budget: AnnualBudget; createdConcept: BudgetCustomConcept; restoredExisting: boolean } {
  if (isBudgetFrozen(budget)) {
    throw new Error('El presupuesto está aprobado y congelado; no admite modificaciones.');
  }

  const trimmedLabel = concept.label.trim().replace(/\s+/g, ' ');
  if (trimmedLabel.length < 2) {
    throw new Error('Ingresa un nombre válido de al menos 2 caracteres para el concepto.');
  }
  if (trimmedLabel.length > 80) {
    throw new Error('El nombre del concepto no puede superar los 80 caracteres.');
  }

  const catalog = resolveCategoriesCatalog(existingCatalog);
  const currentCustom = [...(budget.customConcepts || [])];
  const currentRemoved = new Set(budget.removedCategoryIds || []);
  const normalizedTarget = trimmedLabel.toLowerCase();
  const initialAmount = Math.max(0, Math.round(Number(concept.initialAmount) || 0));

  // Check if a concept with the same name & type already exists in catalog or customConcepts
  const existingInCatalog = catalog.find(
    (c) => c.type === concept.type && c.label.trim().toLowerCase() === normalizedTarget
  );
  const existingInCustom = currentCustom.find(
    (c) => c.type === concept.type && c.label.trim().toLowerCase() === normalizedTarget
  );
  const matched = existingInCatalog || existingInCustom;

  if (matched) {
    if (currentRemoved.has(matched.id)) {
      currentRemoved.delete(matched.id);
      const restoredConcept: BudgetCustomConcept = {
        id: matched.id,
        label: matched.label,
        type: matched.type,
        ...(matched.type === 'expense'
          ? { group: matched.group || concept.group || 'general' }
          : {}),
      };
      const nextItems = {
        ...(budget.items || {}),
        ...(initialAmount > 0 ? { [matched.id]: { annualAmount: initialAmount } } : {}),
      };
      return {
        budget: {
          ...budget,
          items: nextItems,
          removedCategoryIds: Array.from(currentRemoved),
          updatedAt: new Date().toISOString(),
        },
        createdConcept: restoredConcept,
        restoredExisting: true,
      };
    }
    throw new Error(`El concepto "${matched.label}" ya existe en este presupuesto.`);
  }

  const existingIds = new Set<string>([
    ...catalog.map((c) => c.id),
    ...currentCustom.map((c) => c.id),
  ]);
  const newId = createCategorySlug(trimmedLabel, existingIds);
  const createdConcept: BudgetCustomConcept = {
    id: newId,
    label: trimmedLabel,
    type: concept.type,
    ...(concept.type === 'expense' ? { group: concept.group || 'general' } : {}),
  };

  currentRemoved.delete(newId);

  return {
    budget: {
      ...budget,
      customConcepts: [...currentCustom, createdConcept],
      removedCategoryIds: Array.from(currentRemoved),
      items: {
        ...(budget.items || {}),
        [newId]: { annualAmount: initialAmount },
      },
      updatedAt: new Date().toISOString(),
    },
    createdConcept,
    restoredExisting: false,
  };
}

/**
 * Removes a concept from a specific year's budget without deleting historical cash ledger transactions
 * or affecting other fiscal years. No-op when the budget is frozen.
 */
export function removeConceptFromBudget(budget: AnnualBudget, categoryId: string): AnnualBudget {
  if (
    isBudgetFrozen(budget) ||
    !categoryId ||
    categoryId === DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID
  ) {
    return budget;
  }

  const nextItems = { ...(budget.items || {}) };
  delete nextItems[categoryId];

  const nextCustom = (budget.customConcepts || []).filter((c) => c.id !== categoryId);
  const nextRemoved = new Set(budget.removedCategoryIds || []);
  nextRemoved.add(categoryId);

  return {
    ...budget,
    items: nextItems,
    customConcepts: nextCustom,
    removedCategoryIds: Array.from(nextRemoved),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Restores a previously removed concept back into an editable year's budget.
 */
export function restoreConceptToBudget(budget: AnnualBudget, categoryId: string): AnnualBudget {
  if (isBudgetFrozen(budget) || !categoryId) return budget;
  const nextRemoved = (budget.removedCategoryIds || []).filter((id) => id !== categoryId);
  return {
    ...budget,
    removedCategoryIds: nextRemoved,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Locks and permanently freezes an approved annual budget so it cannot be edited once execution starts.
 */
export function freezeAnnualBudget(
  budget: AnnualBudget,
  session: AppUserSession,
  approvalReference?: string
): AnnualBudget {
  if (isBudgetFrozen(budget)) return budget;

  const nowIso = new Date().toISOString();
  const cleanedItems: AnnualBudget['items'] = {};
  for (const [catId, line] of Object.entries(budget.items || {})) {
    const amt = Math.max(0, Math.round(Number(line?.annualAmount) || 0));
    if (amt > 0) {
      cleanedItems[catId] = { annualAmount: amt };
    }
  }

  const trimmedRef = (approvalReference || '').trim().slice(0, 200);

  return {
    ...budget,
    id: `budget_${budget.year}`,
    defaultProjectionPercent: clampProjectionPercent(budget.defaultProjectionPercent),
    openingBalance: Number(budget.openingBalance) || 0,
    items: cleanedItems,
    customConcepts: (budget.customConcepts || []).map((c) => ({ ...c })),
    removedCategoryIds: [...(budget.removedCategoryIds || [])],
    isFrozen: true,
    frozenAt: nowIso,
    frozenBy: session.name,
    frozenByUid: session.uid || '',
    approvalReference: trimmedRef,
    revisionCount: Math.max(1, Number(budget.revisionCount) || 1),
    notes: (budget.notes || '').trim().slice(0, 500),
    updatedBy: session.name,
    updatedAt: nowIso,
  };
}

/**
 * Persists and immediately locks/freezes a fiscal-year budget.
 * - Initial save: freezes the budget permanently for execution (`revisionCount = 1`).
 * - Corrective edit on an already frozen budget: requires a documented audit reason (>= 5 chars),
 *   preserves original approval metadata, increments `revisionCount`, and re-locks the budget.
 */
export function saveAndLockAnnualBudget(
  draft: AnnualBudget,
  session: AppUserSession,
  options?: {
    approvalReference?: string;
    editReason?: string;
    previousSavedBudget?: AnnualBudget | null;
  }
): AnnualBudget {
  const nowIso = new Date().toISOString();
  const cleanedItems: AnnualBudget['items'] = {};
  for (const [catId, line] of Object.entries(draft.items || {})) {
    const amt = Math.max(0, Math.round(Number(line?.annualAmount) || 0));
    if (amt > 0) {
      cleanedItems[catId] = { annualAmount: amt };
    }
  }

  const prev = options?.previousSavedBudget || null;
  const isCorrectiveEdit = Boolean(prev?.isFrozen);
  const trimmedRef = (
    options?.approvalReference !== undefined
      ? options.approvalReference
      : draft.approvalReference || prev?.approvalReference || ''
  )
    .trim()
    .slice(0, 200);

  const basePayload: AnnualBudget = {
    id: `budget_${draft.year}`,
    year: draft.year,
    defaultProjectionPercent: clampProjectionPercent(draft.defaultProjectionPercent),
    openingBalance: Number(draft.openingBalance) || 0,
    items: cleanedItems,
    customConcepts: (draft.customConcepts || []).map((c) => ({ ...c })),
    removedCategoryIds: [...(draft.removedCategoryIds || [])],
    isFrozen: true,
    approvalReference: trimmedRef,
    notes: (draft.notes || '').trim().slice(0, 500),
    updatedBy: session.name,
    updatedAt: nowIso,
  };

  if (isCorrectiveEdit && prev) {
    const trimmedReason = (options?.editReason || '').trim().slice(0, 400);
    if (trimmedReason.length < 5) {
      throw new Error(
        'Debes indicar un motivo de corrección de al menos 5 caracteres para modificar un presupuesto congelado.'
      );
    }
    return {
      ...basePayload,
      frozenAt: prev.frozenAt || nowIso,
      frozenBy: prev.frozenBy || session.name,
      frozenByUid: prev.frozenByUid || session.uid || '',
      lastEditReason: trimmedReason,
      lastEditedBy: session.name,
      lastEditedByUid: session.uid || '',
      lastEditedAt: nowIso,
      revisionCount: Math.max(1, Number(prev.revisionCount) || 1) + 1,
    };
  }

  return {
    ...basePayload,
    frozenAt: nowIso,
    frozenBy: session.name,
    frozenByUid: session.uid || '',
    revisionCount: 1,
  };
}

/**
 * Copies annual budget amounts, custom concepts, and excluded concepts from a previous year into a target year
 * as an editable (unfrozen) starting point.
 */
export function copyBudgetToYear(
  sourceBudget: AnnualBudget,
  targetYear: number,
  updatedBy: string
): AnnualBudget {
  const nextItems: AnnualBudget['items'] = {};
  for (const [catId, line] of Object.entries(sourceBudget.items || {})) {
    if (catId === DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID) continue;
    const baseAmt = Math.max(0, Number(line?.annualAmount) || 0);
    if (baseAmt <= 0) continue;
    nextItems[catId] = { annualAmount: Math.round(baseAmt) };
  }

  return {
    id: `budget_${targetYear}`,
    year: targetYear,
    defaultProjectionPercent: clampProjectionPercent(sourceBudget.defaultProjectionPercent),
    openingBalance: 0,
    items: nextItems,
    customConcepts: (sourceBudget.customConcepts || []).map((c) => ({ ...c })),
    removedCategoryIds: (sourceBudget.removedCategoryIds || []).filter(
      (id) => id !== DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID
    ),
    isFrozen: false,
    notes: `Copiado desde presupuesto ${sourceBudget.year}`,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Generates a next-year budget seeded from the previous year's projected values (annualAmount * (1 + pct/100)).
 */
export function buildProjectedNextYearBudget(
  sourceBudget: AnnualBudget,
  targetYear: number,
  updatedBy: string
): AnnualBudget {
  const defaultPct = Number(sourceBudget.defaultProjectionPercent) || 0;
  const nextItems: AnnualBudget['items'] = {};

  for (const [catId, line] of Object.entries(sourceBudget.items || {})) {
    if (catId === DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID) continue;
    const baseAmt = Math.max(0, Number(line?.annualAmount) || 0);
    if (baseAmt <= 0) continue;
    const pct =
      typeof line.projectionPercent === 'number' && Number.isFinite(line.projectionPercent)
        ? line.projectionPercent
        : defaultPct;
    const projected = Math.round(baseAmt * (1 + pct / 100));
    nextItems[catId] = { annualAmount: Math.max(0, projected) };
  }

  return {
    id: `budget_${targetYear}`,
    year: targetYear,
    defaultProjectionPercent: defaultPct,
    openingBalance: 0,
    items: nextItems,
    customConcepts: (sourceBudget.customConcepts || []).map((c) => ({ ...c })),
    removedCategoryIds: (sourceBudget.removedCategoryIds || []).filter(
      (id) => id !== DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID
    ),
    isFrozen: false,
    notes: `Proyectado desde presupuesto ${sourceBudget.year} (${defaultPct >= 0 ? '+' : ''}${defaultPct}%)`,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };
}

function safeExecutionPercent(executed: number, budgeted: number): number | null {
  if (!Number.isFinite(budgeted) || budgeted <= 0) return null;
  return (executed / budgeted) * 100;
}

function aggregateSectionTotals(year: number, rows: BudgetRowReport[]): BudgetSectionTotals {
  let annualBudget = 0;
  let projectionDelta = 0;
  let projectedNextYear = 0;
  let totalExecutedYtd = 0;
  const monthBudgeted = new Array<number>(12).fill(0);
  const monthExecuted = new Array<number>(12).fill(0);

  for (const row of rows) {
    annualBudget += row.annualBudget;
    projectionDelta += row.projectionDelta;
    projectedNextYear += row.projectedNextYear;
    totalExecutedYtd += row.totalExecutedYtd;
    for (let m = 0; m < 12; m++) {
      monthBudgeted[m] += row.months[m].budgeted;
      monthExecuted[m] += row.months[m].executed;
    }
  }

  const months: MonthlyBudgetExecution[] = monthBudgeted.map((b, idx) => ({
    monthIndex: idx,
    monthKey: `${year}-${String(idx + 1).padStart(2, '0')}`,
    budgeted: b,
    executed: monthExecuted[idx],
    executionPercent: safeExecutionPercent(monthExecuted[idx], b),
  }));

  return {
    annualBudget,
    projectionDelta,
    projectedNextYear,
    projectedMonthly: projectedNextYear / 12,
    monthlyBudget: annualBudget / 12,
    months,
    totalExecutedYtd,
    annualExecutionPercent: safeExecutionPercent(totalExecutedYtd, annualBudget),
  };
}

/**
 * Pure calculation engine that crosses an AnnualBudget with real Transactions for `year`
 * across all 12 months, computing monthly budgeted (annual/12), actual executed, % execution,
 * and next-year projection without division-by-zero errors.
 */
export function buildAnnualBudgetReport(
  year: number,
  budget: AnnualBudget | null | undefined,
  transactions: Transaction[],
  categoriesInput?: CategoryDefinition[],
  tithePercentageToDenomination: number = 10
): AnnualBudgetReport {
  const catalog = resolveCategoriesCatalog(categoriesInput);
  const defaultPct =
    budget && Number.isFinite(budget.defaultProjectionPercent)
      ? budget.defaultProjectionPercent
      : 10;
  const denominationalPercentage = Math.max(
    0,
    Math.min(100, Number.isFinite(Number(tithePercentageToDenomination)) ? Number(tithePercentageToDenomination) : 10)
  );
  const openingBalance =
    budget && Number.isFinite(budget.openingBalance) ? budget.openingBalance : 0;
  const itemsMap = budget?.items || {};
  const removedSet = new Set(
    (budget?.removedCategoryIds || []).filter(
      (id) => id !== DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID
    )
  );
  const customYearConcepts = budget?.customConcepts || [];
  const customConceptIds = new Set(customYearConcepts.map((c) => c.id));

  // Index actual transactions for the requested year by `${type}::${categoryId}` -> 12-month array
  const yearPrefix = `${year}-`;
  const executedByKey = new Map<string, number[]>();
  const seenExtraCategories = new Map<string, { id: string; type: LedgerCategoryType }>();

  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (tx.type === 'transfer') continue;
    if (!tx.date || !tx.date.startsWith(yearPrefix)) continue;
    const monthNum = Number(tx.date.slice(5, 7));
    if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) continue;

    const amt = Math.max(0, Number(tx.amount) || 0);
    const key = `${tx.type}::${tx.category}`;
    let arr = executedByKey.get(key);
    if (!arr) {
      arr = new Array<number>(12).fill(0);
      executedByKey.set(key, arr);
    }
    arr[monthNum - 1] += amt;
    seenExtraCategories.set(key, { id: tx.category, type: tx.type });
  }

  const catalogByKey = new Map<string, CategoryDefinition>();
  for (const cat of catalog) {
    catalogByKey.set(`${cat.type}::${cat.id}`, cat);
  }

  const effectiveCategories: CategoryDefinition[] = [...catalog];

  // Include per-year custom concepts created specifically for this budget year
  for (const customConcept of customYearConcepts) {
    const key = `${customConcept.type}::${customConcept.id}`;
    if (!catalogByKey.has(key)) {
      const def: CategoryDefinition = {
        id: customConcept.id,
        label: customConcept.label,
        type: customConcept.type,
        ...(customConcept.type === 'expense'
          ? { group: customConcept.group || 'general' }
          : {}),
        active: true,
      };
      effectiveCategories.push(def);
      catalogByKey.set(key, def);
    }
  }

  // Include any legacy/archived category that still has transactions in this year (unless explicitly removed from this year's budget)
  for (const [key, extra] of seenExtraCategories.entries()) {
    if (!catalogByKey.has(key)) {
      effectiveCategories.push({
        id: extra.id,
        label: extra.id.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
        type: extra.type,
        ...(extra.type === 'expense' ? { group: 'general' as ExpenseCategoryGroup } : {}),
        active: false,
      });
    }
  }

  const removedConcepts: RemovedBudgetConceptInfo[] = [];

  const buildRow = (cat: CategoryDefinition): BudgetRowReport | null => {
    const key = `${cat.type}::${cat.id}`;
    const monthlyExecutedArr = executedByKey.get(key) || new Array<number>(12).fill(0);
    const totalExecutedYtd = monthlyExecutedArr.reduce((s, v) => s + v, 0);

    if (removedSet.has(cat.id)) {
      removedConcepts.push({
        categoryId: cat.id,
        label: cat.label,
        type: cat.type,
        group: cat.group,
        executedYtd: totalExecutedYtd,
      });
      return null;
    }

    const lineCfg = itemsMap[cat.id];
    const annualBudget = Math.max(0, Number(lineCfg?.annualAmount) || 0);
    const isCustomYearConcept = customConceptIds.has(cat.id);

    // Hide archived categories unless they have actual movements or a budgeted amount in this year
    if (!cat.active && !isCustomYearConcept && annualBudget === 0 && totalExecutedYtd === 0) {
      return null;
    }

    const hasCustomProjectionPercent =
      typeof lineCfg?.projectionPercent === 'number' && Number.isFinite(lineCfg.projectionPercent);
    const projectionPercent = hasCustomProjectionPercent
      ? (lineCfg!.projectionPercent as number)
      : defaultPct;
    const projectionDelta = Math.round(annualBudget * (projectionPercent / 100));
    const projectedNextYear = annualBudget + projectionDelta;
    const projectedMonthly = projectedNextYear / 12;
    const monthlyBudget = annualBudget / 12;

    const months: MonthlyBudgetExecution[] = monthlyExecutedArr.map((executed, idx) => ({
      monthIndex: idx,
      monthKey: `${year}-${String(idx + 1).padStart(2, '0')}`,
      budgeted: monthlyBudget,
      executed,
      executionPercent: safeExecutionPercent(executed, monthlyBudget),
    }));

    return {
      categoryId: cat.id,
      label: cat.label,
      type: cat.type,
      group: cat.group,
      archived: !cat.active,
      isCustomYearConcept,
      annualBudget,
      projectionPercent,
      hasCustomProjectionPercent,
      projectionDelta,
      projectedNextYear,
      projectedMonthly,
      monthlyBudget,
      months,
      totalExecutedYtd,
      annualExecutionPercent: safeExecutionPercent(totalExecutedYtd, annualBudget),
    };
  };

  const incomeRows: BudgetRowReport[] = [];
  const personalExpenseRows: BudgetRowReport[] = [];
  const generalExpenseRows: BudgetRowReport[] = [];
  let denominationalCategoryDef: CategoryDefinition | null = null;

  for (const cat of effectiveCategories) {
    if (cat.type === 'expense' && cat.id === DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID) {
      denominationalCategoryDef = cat;
      continue;
    }
    const row = buildRow(cat);
    if (!row) continue;
    if (cat.type === 'income') {
      incomeRows.push(row);
    } else if (cat.group === 'personal') {
      personalExpenseRows.push(row);
    } else {
      generalExpenseRows.push(row);
    }
  }

  // Auto-calculate Aporte Sede Denominacional from budgeted Diezmos + Ofrendas Generales
  // (consistent with Dashboard, Denominational Reports, and Monthly Treasury calculations).
  const denominationalBaseAnnual = incomeRows
    .filter((r) => DENOMINATIONAL_BASE_INCOME_IDS.has(r.categoryId))
    .reduce((sum, r) => sum + r.annualBudget, 0);
  const denominationalBaseProjectedNextYear = incomeRows
    .filter((r) => DENOMINATIONAL_BASE_INCOME_IDS.has(r.categoryId))
    .reduce((sum, r) => sum + r.projectedNextYear, 0);

  const denomAnnualBudget = Math.round(
    denominationalBaseAnnual * (denominationalPercentage / 100)
  );
  const denomProjectedNextYear = Math.round(
    denominationalBaseProjectedNextYear * (denominationalPercentage / 100)
  );
  const denomProjectionDelta = denomProjectedNextYear - denomAnnualBudget;
  const denomMonthlyBudget = denomAnnualBudget / 12;
  const denomProjectedMonthly = denomProjectedNextYear / 12;
  const denomExecutedArr =
    executedByKey.get(`expense::${DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID}`) ||
    new Array<number>(12).fill(0);
  const denomTotalExecutedYtd = denomExecutedArr.reduce((s, v) => s + v, 0);

  const denominationalExpenseRow: BudgetRowReport = {
    categoryId: DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID,
    label: denominationalCategoryDef?.label || 'Aporte Sede Denominacional',
    type: 'expense',
    group: 'general',
    archived: false,
    isCustomYearConcept: false,
    isAutoCalculated: true,
    autoFormulaNote: `${denominationalPercentage}% automático sobre Diezmos + Ofrendas Generales`,
    annualBudget: denomAnnualBudget,
    projectionPercent: defaultPct,
    hasCustomProjectionPercent: false,
    projectionDelta: denomProjectionDelta,
    projectedNextYear: denomProjectedNextYear,
    projectedMonthly: denomProjectedMonthly,
    monthlyBudget: denomMonthlyBudget,
    months: denomExecutedArr.map((executed, idx) => ({
      monthIndex: idx,
      monthKey: `${year}-${String(idx + 1).padStart(2, '0')}`,
      budgeted: denomMonthlyBudget,
      executed,
      executionPercent: safeExecutionPercent(executed, denomMonthlyBudget),
    })),
    totalExecutedYtd: denomTotalExecutedYtd,
    annualExecutionPercent: safeExecutionPercent(denomTotalExecutedYtd, denomAnnualBudget),
  };

  const incomeTotals = aggregateSectionTotals(year, incomeRows);
  const personalExpenseTotals = aggregateSectionTotals(year, personalExpenseRows);
  const denominationalExpenseTotals = aggregateSectionTotals(year, [denominationalExpenseRow]);
  const generalExpenseTotals = aggregateSectionTotals(year, generalExpenseRows);
  const expenseTotals = aggregateSectionTotals(year, [
    ...personalExpenseRows,
    denominationalExpenseRow,
    ...generalExpenseRows,
  ]);

  const netMonthly = Array.from({ length: 12 }, (_, idx) => ({
    monthIndex: idx,
    budgeted: incomeTotals.months[idx].budgeted - expenseTotals.months[idx].budgeted,
    executed: incomeTotals.months[idx].executed - expenseTotals.months[idx].executed,
  }));

  return {
    year,
    nextYear: year + 1,
    defaultProjectionPercent: defaultPct,
    denominationalPercentage,
    denominationalBaseAnnual,
    openingBalance,
    isFrozen: isBudgetFrozen(budget),
    incomeRows,
    personalExpenseRows,
    denominationalExpenseRow,
    generalExpenseRows,
    removedConcepts,
    incomeTotals,
    personalExpenseTotals,
    denominationalExpenseTotals,
    generalExpenseTotals,
    expenseTotals,
    netAnnualBudget: incomeTotals.annualBudget - expenseTotals.annualBudget,
    netProjectedNextYear: incomeTotals.projectedNextYear - expenseTotals.projectedNextYear,
    netProjectedMonthly: incomeTotals.projectedMonthly - expenseTotals.projectedMonthly,
    netExecutedYtd: incomeTotals.totalExecutedYtd - expenseTotals.totalExecutedYtd,
    netMonthly,
  };
}

export function formatExecutionPercent(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

export interface BudgetPendingChangesSummary {
  addedConceptIds: string[];
  removedConceptIds: string[];
  restoredConceptIds: string[];
  modifiedAmountIds: string[];
  projectionPercentChanged: boolean;
  totalChanges: number;
  hasChanges: boolean;
}

/**
 * Computes a deterministic diff between the last persisted AnnualBudget and the current working draft,
 * so the UI can highlight staged concepts/deletions and enforce an explicit full-budget save.
 */
export function summarizeBudgetPendingChanges(
  savedBudget: AnnualBudget | null | undefined,
  draftBudget: AnnualBudget
): BudgetPendingChangesSummary {
  const savedCustomIds = new Set((savedBudget?.customConcepts || []).map((c) => c.id));
  const draftCustomIds = new Set((draftBudget.customConcepts || []).map((c) => c.id));
  const savedRemovedIds = new Set(savedBudget?.removedCategoryIds || []);
  const draftRemovedIds = new Set(draftBudget.removedCategoryIds || []);

  const addedConceptIds = Array.from(draftCustomIds).filter((id) => !savedCustomIds.has(id));
  const removedConceptIds = Array.from(draftRemovedIds).filter((id) => !savedRemovedIds.has(id));
  const restoredConceptIds = Array.from(savedRemovedIds).filter((id) => !draftRemovedIds.has(id));

  // Also detect removal of a custom concept that existed in savedBudget.customConcepts
  for (const id of savedCustomIds) {
    if (!draftCustomIds.has(id) && !removedConceptIds.includes(id)) {
      removedConceptIds.push(id);
    }
  }

  const allItemIds = new Set<string>([
    ...Object.keys(savedBudget?.items || {}),
    ...Object.keys(draftBudget.items || {}),
  ]);
  const modifiedAmountIds: string[] = [];

  for (const catId of allItemIds) {
    if (catId === DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID) continue;
    // Skip counting amount diff for concepts already counted as added or removed
    if (addedConceptIds.includes(catId) || removedConceptIds.includes(catId)) continue;
    const savedAmt = Math.max(0, Math.round(Number(savedBudget?.items?.[catId]?.annualAmount) || 0));
    const draftAmt = Math.max(0, Math.round(Number(draftBudget.items?.[catId]?.annualAmount) || 0));
    if (savedAmt !== draftAmt) {
      modifiedAmountIds.push(catId);
    }
  }

  const savedPct = clampProjectionPercent(savedBudget?.defaultProjectionPercent ?? 0);
  const draftPct = clampProjectionPercent(draftBudget.defaultProjectionPercent ?? 0);
  const projectionPercentChanged = Boolean(savedBudget) ? savedPct !== draftPct : draftPct !== 0;

  const totalChanges =
    addedConceptIds.length +
    removedConceptIds.length +
    restoredConceptIds.length +
    modifiedAmountIds.length +
    (projectionPercentChanged ? 1 : 0);

  return {
    addedConceptIds,
    removedConceptIds,
    restoredConceptIds,
    modifiedAmountIds,
    projectionPercentChanged,
    totalChanges,
    hasChanges: totalChanges > 0,
  };
}

