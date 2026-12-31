import {
  ActaConteo,
  AppUserSession,
  CategoryDefinition,
  ChurchConfig,
  Member,
  Transaction,
  TransactionType,
} from '../types/treasury';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './constants';
import { canAdministerTreasury, isActiveTransaction } from './auditAndAuth';
import { isDenominationalContributionCategory } from './accountingLogic';

const INCOME_LABEL_MAP: Record<string, string> = Object.fromEntries(
  INCOME_CATEGORIES.map((c) => [c.id, c.label])
);

const EXPENSE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  EXPENSE_CATEGORIES.map((c) => [c.id, c.label])
);

const TRANSFER_LABEL_MAP: Record<string, string> = {
  traslado_caja_banco: 'Traslado Caja → Banco (Consignación)',
  traslado_banco_caja: 'Traslado Banco → Caja (Retiro)',
};

/**
 * Returns YYYY-MM in local timezone (avoids UTC month rollover in UTC-5 evenings).
 */
export function getLocalMonthString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Formats monetary figures cleanly with currency code and zero decimal clutter for COP/CLP.
 */
export function formatCurrency(amount: number, currency: string = 'COP'): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const zeroDecimalCurrencies = new Set(['COP', 'CLP', 'PYG', 'CRC']);
  const maxFractionDigits = zeroDecimalCurrencies.has(currency.toUpperCase()) ? 0 : 2;
  try {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: currency || 'COP',
      maximumFractionDigits: maxFractionDigits,
      minimumFractionDigits: 0,
    }).format(safeAmount);
  } catch {
    return `${currency || 'COP'} ${safeAmount.toLocaleString('es-CO')}`;
  }
}

/**
 * Compact currency formatter for chart axes (e.g. $1.2M, $450k).
 */
export function formatCompactCurrency(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${Math.round(abs / 1_000)}k`;
  }
  return `${sign}$${Math.round(abs)}`;
}

/**
 * Resolves a human-readable Spanish label for an income, expense, or transfer category key,
 * honoring custom church categories when provided.
 */
export function getCategoryLabel(
  category: string,
  type?: TransactionType,
  customCategories?: CategoryDefinition[]
): string {
  if (type === 'transfer' || TRANSFER_LABEL_MAP[category]) {
    if (TRANSFER_LABEL_MAP[category]) return TRANSFER_LABEL_MAP[category];
    return 'Traslado Interno Caja ↔ Banco';
  }
  if (customCategories && customCategories.length > 0) {
    const exactMatch = customCategories.find(
      (c) => c.id === category && (!type || c.type === type)
    );
    if (exactMatch?.label) return exactMatch.label;
    const anyMatch = customCategories.find((c) => c.id === category);
    if (anyMatch?.label) return anyMatch.label;
  }
  if (type === 'income' && INCOME_LABEL_MAP[category]) return INCOME_LABEL_MAP[category];
  if (type === 'expense' && EXPENSE_LABEL_MAP[category]) return EXPENSE_LABEL_MAP[category];
  if (INCOME_LABEL_MAP[category]) return INCOME_LABEL_MAP[category];
  if (EXPENSE_LABEL_MAP[category]) return EXPENSE_LABEL_MAP[category];
  return category
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export interface RestrictedFundSummary {
  id: string;
  label: string;
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
}

export interface TreasurySummary {
  totalIncomes: number;
  totalExpenses: number;
  netBalance: number;
  incomeCount: number;
  expenseCount: number;
  tithesTotal: number;
  generalOfferingsTotal: number;
  missionsTotal: number;
  templeFundTotal: number;
  otherIncomesTotal: number;
  tithesAndOfferingsBase: number;
  denominationFee: number;
  denominationalPaid: number;
  pendingDenominationFee: number;
  finalLocalCash: number;
  restrictedFunds: RestrictedFundSummary[];
  totalRestrictedFunds: number;
  unrestrictedGeneralBalance: number;
  uniqueContributors: number;
  incomeByCategory: { category: string; label: string; amount: number; percentage: number }[];
  expenseByCategory: { category: string; label: string; amount: number; percentage: number }[];
}

/**
 * Single source of truth for all treasury calculations across Dashboard, Reports, and Excel exports.
 * - Excludes voided transactions and internal Caja ↔ Banco transfers from income/expense totals.
 * - Prevents double-deduction of the denominational contribution once paid as an expense.
 * - Separates earmarked restricted funds from unrestricted general church funds.
 */
export function calculateTreasurySummary(
  transactions: Transaction[],
  tithePercentageToDenomination: number = 10,
  customCategories?: CategoryDefinition[]
): TreasurySummary {
  const activeTransactions = transactions.filter((t) => isActiveTransaction(t));
  const incomes = activeTransactions.filter((t) => t.type === 'income');
  const expenses = activeTransactions.filter((t) => t.type === 'expense');

  const totalIncomes = incomes.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const totalExpenses = expenses.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const netBalance = totalIncomes - totalExpenses;

  const tithesTotal = incomes
    .filter((t) => t.category === 'diezmo')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const generalOfferingsTotal = incomes
    .filter((t) => t.category === 'ofrenda_general')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const missionsTotal = incomes
    .filter((t) => t.category === 'ofrenda_misionera')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const templeFundTotal = incomes
    .filter((t) => t.category === 'pro_templo')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const otherIncomesTotal = Math.max(
    0,
    totalIncomes - (tithesTotal + generalOfferingsTotal + missionsTotal + templeFundTotal)
  );

  const safePercent = Math.max(0, Math.min(100, Number(tithePercentageToDenomination) || 0));
  const tithesAndOfferingsBase = tithesTotal + generalOfferingsTotal;
  const denominationFee = Math.round(tithesAndOfferingsBase * (safePercent / 100));

  // Avoid double-deduction: recognize denominational contributions already disbursed as expenses
  const denominationalPaid = expenses
    .filter((t) =>
      isDenominationalContributionCategory(
        t.category,
        getCategoryLabel(t.category, 'expense', customCategories)
      )
    )
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const pendingDenominationFee = Math.max(0, denominationFee - denominationalPaid);
  const finalLocalCash = netBalance - pendingDenominationFee;

  // Restricted (earmarked) funds accounting
  const sumInc = (catId: string) =>
    incomes.filter((t) => t.category === catId).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const sumExp = (predicate: (t: Transaction) => boolean) =>
    expenses.filter(predicate).reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const proTemploExp = sumExp(
    (t) => t.category === 'pro_templo' || t.category.includes('construccion')
  );
  const misionesExp = sumExp((t) => t.category === 'misiones_evangelismo');
  const socialInc = sumInc('accion_social');
  const socialExp = sumExp((t) => t.category === 'accion_social_mercados');
  const escuelaInc = sumInc('escuela_dominical');
  const escuelaExp = sumExp((t) => t.category === 'escuela_infantil');

  const restrictedFunds: RestrictedFundSummary[] = [
    {
      id: 'pro_templo',
      label: 'Fondo Pro-Templo / Construcción',
      incomeTotal: templeFundTotal,
      expenseTotal: proTemploExp,
      balance: templeFundTotal - proTemploExp,
    },
    {
      id: 'misiones',
      label: 'Fondo Misionero y Evangelismo',
      incomeTotal: missionsTotal,
      expenseTotal: misionesExp,
      balance: missionsTotal - misionesExp,
    },
    {
      id: 'accion_social',
      label: 'Fondo Obra Social / Misericordia',
      incomeTotal: socialInc,
      expenseTotal: socialExp,
      balance: socialInc - socialExp,
    },
    {
      id: 'escuela_infantil',
      label: 'Fondo Escuela Dominical / Infantil',
      incomeTotal: escuelaInc,
      expenseTotal: escuelaExp,
      balance: escuelaInc - escuelaExp,
    },
  ];

  const totalRestrictedFunds = restrictedFunds.reduce(
    (sum, fund) => sum + Math.max(0, fund.balance),
    0
  );
  const unrestrictedGeneralBalance = netBalance - totalRestrictedFunds;

  const contributorSet = new Set<string>();
  for (const t of incomes) {
    const cleanName = (t.memberOrPayee || '').trim();
    const lower = cleanName.toLowerCase();
    if (
      cleanName &&
      !lower.includes('anónimo') &&
      !lower.includes('anonimo') &&
      !lower.includes('alfolí') &&
      !lower.includes('alfoli') &&
      !lower.includes('sobres de diezmo') &&
      !lower.includes('fondos especiales')
    ) {
      contributorSet.add(t.memberId ? `id:${t.memberId}` : lower);
    }
  }

  const incomeMap: Record<string, number> = {};
  for (const inc of incomes) {
    incomeMap[inc.category] = (incomeMap[inc.category] || 0) + (Number(inc.amount) || 0);
  }
  const incomeByCategory = Object.entries(incomeMap)
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount]) => ({
      category,
      label: getCategoryLabel(category, 'income', customCategories),
      amount,
      percentage: totalIncomes > 0 ? Math.round((amount / totalIncomes) * 100) : 0,
    }));

  const expenseMap: Record<string, number> = {};
  for (const exp of expenses) {
    expenseMap[exp.category] = (expenseMap[exp.category] || 0) + (Number(exp.amount) || 0);
  }
  const expenseByCategory = Object.entries(expenseMap)
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount]) => ({
      category,
      label: getCategoryLabel(category, 'expense', customCategories),
      amount,
      percentage: totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0,
    }));

  return {
    totalIncomes,
    totalExpenses,
    netBalance,
    incomeCount: incomes.length,
    expenseCount: expenses.length,
    tithesTotal,
    generalOfferingsTotal,
    missionsTotal,
    templeFundTotal,
    otherIncomesTotal,
    tithesAndOfferingsBase,
    denominationFee,
    denominationalPaid,
    pendingDenominationFee,
    finalLocalCash,
    restrictedFunds,
    totalRestrictedFunds,
    unrestrictedGeneralBalance,
    uniqueContributors: contributorSet.size,
    incomeByCategory,
    expenseByCategory,
  };
}

export interface CashCountSummary {
  totalBills: number;
  totalCoins: number;
  totalCash: number;
  transfersAmount: number;
  grandTotal: number;
  categorizedTotal: number;
  difference: number;
  isBalanced: boolean;
}

/**
 * Pure arithmetic for Acta de Conteo cash count breakdown and balance check.
 */
export function calculateCashCountSummary(
  bills: Record<string, number>,
  coins: Record<string, number>,
  transfersAmount: number,
  totalDiezmos: number,
  totalOfrendas: number,
  totalEspeciales: number
): CashCountSummary {
  const totalBills = Object.entries(bills).reduce(
    (sum, [denom, count]) => sum + Math.max(0, Number(denom) || 0) * Math.max(0, Number(count) || 0),
    0
  );
  const totalCoins = Object.entries(coins).reduce(
    (sum, [denom, count]) => sum + Math.max(0, Number(denom) || 0) * Math.max(0, Number(count) || 0),
    0
  );
  const safeTransfers = Math.max(0, Number(transfersAmount) || 0);
  const totalCash = totalBills + totalCoins;
  const grandTotal = totalCash + safeTransfers;
  const categorizedTotal =
    Math.max(0, Number(totalDiezmos) || 0) +
    Math.max(0, Number(totalOfrendas) || 0) +
    Math.max(0, Number(totalEspeciales) || 0);
  const difference = grandTotal - categorizedTotal;
  const isBalanced = grandTotal > 0 && difference === 0;

  return {
    totalBills,
    totalCoins,
    totalCash,
    transfersAmount: safeTransfers,
    grandTotal,
    categorizedTotal,
    difference,
    isBalanced,
  };
}

export interface MonthlyCashFlowPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Nov 26"
  ingresos: number;
  egresos: number;
  balance: number;
}

const MONTH_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/**
 * Builds a deterministic N-month cash flow series ending at `referenceDate` for Dashboard charts.
 * Excludes voided transactions and internal Caja ↔ Banco transfers.
 */
export function buildMonthlyCashFlowSeries(
  transactions: Transaction[],
  monthsCount: number = 6,
  referenceDate: Date = new Date()
): MonthlyCashFlowPoint[] {
  const buckets: MonthlyCashFlowPoint[] = [];
  const byKey = new Map<string, MonthlyCashFlowPoint>();

  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    const key = getLocalMonthString(d);
    const point: MonthlyCashFlowPoint = {
      monthKey: key,
      label: `${MONTH_SHORT_ES[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`,
      ingresos: 0,
      egresos: 0,
      balance: 0,
    };
    buckets.push(point);
    byKey.set(key, point);
  }

  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (tx.type === 'transfer') continue;
    if (!tx.date || tx.date.length < 7) continue;
    const key = tx.date.slice(0, 7);
    const bucket = byKey.get(key);
    if (!bucket) continue;
    const amt = Number(tx.amount) || 0;
    if (tx.type === 'income') {
      bucket.ingresos += amt;
    } else if (tx.type === 'expense') {
      bucket.egresos += amt;
    }
    bucket.balance = bucket.ingresos - bucket.egresos;
  }

  return buckets;
}

/**
 * Builds deterministic auto-generated ledger income transactions from a verified Acta de Conteo.
 * Correctly separates physical cash (`efectivo`) from bank transfers (`transferencia`) so
 * `transfersAmount` is never misclassified as physical cash in Caja.
 */
export function buildActaAutoTransactions(
  acta: ActaConteo,
  session: AppUserSession
): Transaction[] {
  const generated: Transaction[] = [];
  const shortCode = acta.id.slice(-4).toUpperCase();
  const nowIso = new Date().toISOString();
  const initialStatus = canAdministerTreasury(session) ? 'aprobado' : 'pendiente_revision';

  const diezmos = Math.max(0, Number(acta.totalDiezmos) || 0);
  const ofrendas = Math.max(0, Number(acta.totalOfrendas) || 0);
  const especiales = Math.max(0, Number(acta.totalEspeciales) || 0);
  const categorizedSum = diezmos + ofrendas + especiales;
  let remainingTransfers = Math.max(
    0,
    Math.min(categorizedSum, Number(acta.transfersAmount) || 0)
  );

  // Priority for attributing bank transfers: Diezmos -> Especiales -> Ofrendas Generales
  const transferDiezmos = Math.min(diezmos, remainingTransfers);
  remainingTransfers -= transferDiezmos;
  const cashDiezmos = diezmos - transferDiezmos;

  const transferEspeciales = Math.min(especiales, remainingTransfers);
  remainingTransfers -= transferEspeciales;
  const cashEspeciales = especiales - transferEspeciales;

  const transferOfrendas = Math.min(ofrendas, remainingTransfers);
  remainingTransfers -= transferOfrendas;
  const cashOfrendas = ofrendas - transferOfrendas;

  const pushBucket = (params: {
    key: 'diezmo' | 'ofrenda' | 'especial';
    category: 'diezmo' | 'ofrenda_general' | 'ofrenda_misionera';
    suffix: string;
    memberOrPayee: string;
    cashDescription: string;
    transferDescription: string;
    cashAmt: number;
    transferAmt: number;
  }) => {
    const isSplit = params.cashAmt > 0 && params.transferAmt > 0;
    if (params.cashAmt > 0) {
      generated.push({
        id: `tx-${acta.id}-${params.key}`,
        type: 'income',
        category: params.category,
        amount: params.cashAmt,
        date: acta.date,
        serviceName: acta.serviceName,
        memberOrPayee: params.memberOrPayee,
        paymentMethod: 'efectivo',
        receiptNumber: `ACTA-${shortCode}-${params.suffix}`,
        description: isSplit
          ? `${params.cashDescription} (efectivo)`
          : params.cashDescription,
        recordedBy: session.name,
        recordedByRole: session.role,
        recordedByUid: acta.recordedByUid,
        status: initialStatus,
        actaId: acta.id,
        createdAt: nowIso,
      });
    }
    if (params.transferAmt > 0) {
      generated.push({
        id: params.cashAmt > 0 ? `tx-${acta.id}-${params.key}-tr` : `tx-${acta.id}-${params.key}`,
        type: 'income',
        category: params.category,
        amount: params.transferAmt,
        date: acta.date,
        serviceName: acta.serviceName,
        memberOrPayee: params.memberOrPayee,
        paymentMethod: 'transferencia',
        receiptNumber: `ACTA-${shortCode}-${params.suffix}-TR`,
        description: params.transferDescription,
        recordedBy: session.name,
        recordedByRole: session.role,
        recordedByUid: acta.recordedByUid,
        status: initialStatus,
        actaId: acta.id,
        createdAt: nowIso,
      });
    }
  };

  pushBucket({
    key: 'diezmo',
    category: 'diezmo',
    suffix: 'DZ',
    memberOrPayee: 'Sobres de Diezmo (Arqueo de Culto)',
    cashDescription: `Consolidado de diezmos contados en acta #${shortCode}`,
    transferDescription: `Diezmos recibidos por banco/transferencia según acta #${shortCode}`,
    cashAmt: cashDiezmos,
    transferAmt: transferDiezmos,
  });

  pushBucket({
    key: 'ofrenda',
    category: 'ofrenda_general',
    suffix: 'OF',
    memberOrPayee: 'Alfolí General / Feligresía',
    cashDescription: `Recolección de ofrendas de alfolí según acta #${shortCode}`,
    transferDescription: `Ofrendas recibidas por banco/transferencia según acta #${shortCode}`,
    cashAmt: cashOfrendas,
    transferAmt: transferOfrendas,
  });

  pushBucket({
    key: 'especial',
    category: 'ofrenda_misionera',
    suffix: 'ESP',
    memberOrPayee: 'Fondos Especiales / Misiones',
    cashDescription: `Ofrendas especiales contadas en acta #${shortCode}`,
    transferDescription: `Ofrendas especiales por banco/transferencia según acta #${shortCode}`,
    cashAmt: cashEspeciales,
    transferAmt: transferEspeciales,
  });

  return generated;
}

export interface MemberGivingStats {
  total: number;
  tithes: number;
  offerings: number;
  count: number;
  lastDate: string | null;
}

/**
 * Calculates a member's giving summary matching persistent `memberId` first (if present)
 * with accent-insensitive normalized name fallback, optionally filtered by fiscal year.
 */
export function calculateMemberGivingStats(
  memberName: string,
  transactions: Transaction[],
  options?: { memberId?: string; year?: number | 'all' }
): MemberGivingStats {
  const normalizedTarget = normalizeSearchText(memberName || '');
  const targetMemberId = (options?.memberId || '').trim();
  const yearFilter = options?.year && options.year !== 'all' ? `${options.year}-` : null;

  if (!normalizedTarget && !targetMemberId) {
    return { total: 0, tithes: 0, offerings: 0, count: 0, lastDate: null };
  }

  const matched = transactions.filter((t) => {
    if (!isActiveTransaction(t) || t.type !== 'income') return false;
    if (yearFilter && !(t.date || '').startsWith(yearFilter)) return false;

    if (targetMemberId && t.memberId) {
      return t.memberId === targetMemberId;
    }
    if (targetMemberId && t.memberId === targetMemberId) {
      return true;
    }
    return Boolean(normalizedTarget) && normalizeSearchText(t.memberOrPayee || '') === normalizedTarget;
  });

  let total = 0;
  let tithes = 0;
  let offerings = 0;
  let lastDate: string | null = null;

  for (const tx of matched) {
    const amt = Number(tx.amount) || 0;
    total += amt;
    if (tx.category === 'diezmo') {
      tithes += amt;
    } else {
      offerings += amt;
    }
    if (!lastDate || tx.date > lastDate) {
      lastDate = tx.date;
    }
  }

  return {
    total,
    tithes,
    offerings,
    count: matched.length,
    lastDate,
  };
}

/**
 * Helper to check whether a session role has administrative settings access.
 */
export function hasAdminAccess(role?: AppUserSession['role']): boolean {
  return role === 'Tesorero Principal' || role === 'Pastor / Revisor';
}

/**
 * Resolves the latest official name for a role from ChurchConfig.
 */
export function resolveOfficerName(
  role: AppUserSession['role'],
  config: ChurchConfig,
  fallback: string
): string {
  switch (role) {
    case 'Tesorero Principal':
      return config.tesoreroName || fallback;
    case 'Auxiliar 1':
      return config.auxiliar1Name || fallback;
    case 'Auxiliar 2':
      return config.auxiliar2Name || fallback;
    case 'Pastor / Revisor':
      return config.pastorName || fallback;
    default:
      return fallback;
  }
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Filters church members for autocomplete in both Income and Expense modals.
 * Supports accent-insensitive partial names, word prefixes, initials (e.g. "cm" -> "Carlos Mendoza"),
 * and document numbers.
 */
export function filterMembersForAutocomplete(
  members: Member[],
  query: string,
  limit: number = 8
): Member[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return members.slice(0, limit);
  }

  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  const scored: { member: Member; score: number }[] = [];

  for (const member of members) {
    const normalizedName = normalizeSearchText(member.fullName || '');
    const normalizedDoc = normalizeSearchText(member.documentNumber || '');
    const words = normalizedName.split(/\s+/).filter(Boolean);
    const initials = words.map((w) => w[0]).join('');

    if (normalizedName.startsWith(normalizedQuery)) {
      scored.push({ member, score: 1 });
    } else if (words.some((w) => w.startsWith(normalizedQuery))) {
      scored.push({ member, score: 2 });
    } else if (
      normalizedName.includes(normalizedQuery) ||
      (normalizedDoc && normalizedDoc.includes(normalizedQuery))
    ) {
      scored.push({ member, score: 3 });
    } else if (compactQuery.length >= 2 && initials.includes(compactQuery)) {
      scored.push({ member, score: 4 });
    }
  }

  scored.sort(
    (a, b) =>
      a.score - b.score || (a.member.fullName || '').localeCompare(b.member.fullName || '', 'es')
  );

  return scored.slice(0, limit).map((item) => item.member);
}
