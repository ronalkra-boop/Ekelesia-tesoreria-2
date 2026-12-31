import {
  PaymentMethod,
  Transaction,
  TransactionType,
  TransferDirection,
} from '../types/treasury';
import { STANDARD_BILLS, STANDARD_COINS } from './constants';
import { isActiveTransaction } from './auditAndAuth';

export type AccountBucket = 'cash' | 'bank';

/**
 * Determines whether a payment method affects physical Cash (Caja) or Bank (Bancos).
 */
export function isCashPaymentMethod(method: PaymentMethod | string): boolean {
  return method === 'efectivo';
}

export function getAccountBucket(method: PaymentMethod | string): AccountBucket {
  return isCashPaymentMethod(method) ? 'cash' : 'bank';
}

/**
 * Generates the next sequential receipt/voucher number for incomes (ING-0001),
 * expenses (EGR-0001), or internal transfers (TRL-0001).
 */
export function getNextConsecutiveReceiptNumber(
  transactions: Transaction[],
  type: TransactionType,
  offset = 0
): string {
  const prefix = type === 'income' ? 'ING' : type === 'expense' ? 'EGR' : 'TRL';
  const prefixedRegex = new RegExp(`^${prefix}[-\\s#]*(\\d+)$`, 'i');

  let maxNum = 0;

  for (const tx of transactions) {
    if (tx.type !== type) continue;
    const raw = (tx.receiptNumber || '').trim();
    if (!raw) continue;

    const prefixedMatch = raw.match(prefixedRegex);
    if (prefixedMatch) {
      const parsed = Number.parseInt(prefixedMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }

  const next = maxNum + 1 + Math.max(0, Math.floor(offset));
  return `${prefix}-${String(next).padStart(4, '0')}`;
}

/**
 * Checks whether an expense category corresponds to a denominational / circuit / mission percentage contribution.
 */
export function isDenominationalContributionCategory(
  categoryId: string,
  categoryLabel = ''
): boolean {
  if (!categoryId && !categoryLabel) return false;
  if (categoryId === 'aporte_denominacion') return true;

  const combined = `${categoryId} ${categoryLabel}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  return (
    combined.includes('aporte_denominacion') ||
    combined.includes('aporte denominacion') ||
    combined.includes('sede denominacional') ||
    combined.includes('diezmo de diezmo') ||
    (combined.includes('aporte') &&
      (combined.includes('circuito') ||
        combined.includes('mision') ||
        combined.includes('sede') ||
        combined.includes('palabra de vida') ||
        combined.includes('5%') ||
        combined.includes('10%')))
  );
}

export interface DenominationalContributionSummary {
  monthKey: string;
  percentage: number;
  tithesTotal: number;
  offeringsTotal: number;
  baseTotal: number;
  calculatedAmount: number;
  alreadyPaidSameCategory: number;
  alreadyPaidAllDenominational: number;
  pendingAmount: number;
}

/**
 * Calculates the automatic denominational contribution (e.g., 10% or 5% split) for a given YYYY-MM month
 * based on Diezmos + Ofrendas Generales recorded in that month.
 */
export function calculateDenominationalContributionForMonth(
  transactions: Transaction[],
  monthKey: string,
  percentage: number,
  options?: {
    excludeTransactionId?: string;
    categoryId?: string;
    categoryLabelLookup?: (id: string) => string;
  }
): DenominationalContributionSummary {
  const safePct = Number.isFinite(percentage) && percentage >= 0 ? percentage : 0;
  let tithesTotal = 0;
  let offeringsTotal = 0;
  let alreadyPaidSameCategory = 0;
  let alreadyPaidAllDenominational = 0;

  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (!tx.date || !tx.date.startsWith(monthKey)) continue;
    if (options?.excludeTransactionId && tx.id === options.excludeTransactionId) continue;

    if (tx.type === 'income') {
      if (tx.category === 'diezmo') {
        tithesTotal += tx.amount || 0;
      } else if (tx.category === 'ofrenda_general') {
        offeringsTotal += tx.amount || 0;
      }
    } else if (tx.type === 'expense') {
      const label = options?.categoryLabelLookup ? options.categoryLabelLookup(tx.category) : '';
      if (isDenominationalContributionCategory(tx.category, label)) {
        alreadyPaidAllDenominational += tx.amount || 0;
        if (!options?.categoryId || tx.category === options.categoryId) {
          alreadyPaidSameCategory += tx.amount || 0;
        }
      }
    }
  }

  const baseTotal = tithesTotal + offeringsTotal;
  const calculatedAmount = Math.round(baseTotal * (safePct / 100));
  const pendingAmount = Math.max(0, calculatedAmount - alreadyPaidSameCategory);

  return {
    monthKey,
    percentage: safePct,
    tithesTotal,
    offeringsTotal,
    baseTotal,
    calculatedAmount,
    alreadyPaidSameCategory,
    alreadyPaidAllDenominational,
    pendingAmount,
  };
}

export interface ConsolidatedLedgerEntry {
  transaction: Transaction;
  account: AccountBucket | 'transfer';
  incomeAmount: number;
  expenseAmount: number;
  transferAmount: number;
  transferDirection?: TransferDirection;
  cashBalanceAfter: number;
  bankBalanceAfter: number;
  totalBalanceAfter: number;
}

export interface ConsolidatedLedgerOptions {
  startDate?: string;
  endDate?: string;
  accountFilter?: 'all' | AccountBucket;
  searchTerm?: string;
  order?: 'asc' | 'desc';
  initialCashBalance?: number;
  initialBankBalance?: number;
}

export interface ConsolidatedLedgerResult {
  entries: ConsolidatedLedgerEntry[];
  openingCash: number;
  openingBank: number;
  openingTotal: number;
  periodCashIncomes: number;
  periodCashExpenses: number;
  periodBankIncomes: number;
  periodBankExpenses: number;
  periodTransfersCashToBank: number;
  periodTransfersBankToCash: number;
  periodIncomes: number;
  periodExpenses: number;
  periodNet: number;
  endingCash: number;
  endingBank: number;
  endingTotal: number;
}

function resolveTransferDirection(tx: Transaction): TransferDirection {
  if (tx.transferDirection === 'bank_to_cash' || tx.category === 'traslado_banco_caja') {
    return 'bank_to_cash';
  }
  return 'cash_to_bank';
}

/**
 * Builds a unified chronological accounting ledger with running Caja (Efectivo), Bancos, and Total balances.
 * Supports configured opening balances and internal Caja ↔ Banco transfers without distorting income/expense totals.
 */
export function buildConsolidatedLedger(
  transactions: Transaction[],
  options: ConsolidatedLedgerOptions = {}
): ConsolidatedLedgerResult {
  const {
    startDate = '',
    endDate = '',
    accountFilter = 'all',
    searchTerm = '',
    order = 'desc',
    initialCashBalance = 0,
    initialBankBalance = 0,
  } = options;

  const sortedAsc = [...transactions]
    .filter((tx) => isActiveTransaction(tx))
    .sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      const createdCmp = (a.createdAt || '').localeCompare(b.createdAt || '');
      if (createdCmp !== 0) return createdCmp;
      return (a.id || '').localeCompare(b.id || '');
    });

  const normalizedSearch = searchTerm.trim().toLowerCase();

  const seedCash = Number.isFinite(initialCashBalance) ? initialCashBalance : 0;
  const seedBank = Number.isFinite(initialBankBalance) ? initialBankBalance : 0;

  let runningCash = seedCash;
  let runningBank = seedBank;
  let openingCash = seedCash;
  let openingBank = seedBank;
  let periodCashIncomes = 0;
  let periodCashExpenses = 0;
  let periodBankIncomes = 0;
  let periodBankExpenses = 0;
  let periodTransfersCashToBank = 0;
  let periodTransfersBankToCash = 0;
  let endingCash = seedCash;
  let endingBank = seedBank;

  const matchedEntries: ConsolidatedLedgerEntry[] = [];

  for (const tx of sortedAsc) {
    const txDate = tx.date || '';
    const amount = Number.isFinite(tx.amount) ? tx.amount : 0;
    const isTransfer = tx.type === 'transfer';
    const transferDir = isTransfer ? resolveTransferDirection(tx) : undefined;
    const account: AccountBucket | 'transfer' = isTransfer
      ? 'transfer'
      : getAccountBucket(tx.paymentMethod);

    // Stop accumulating ending balances past endDate
    if (endDate && txDate > endDate) {
      continue;
    }

    const isBeforeStart = Boolean(startDate && txDate < startDate);

    if (isTransfer) {
      if (transferDir === 'cash_to_bank') {
        runningCash -= amount;
        runningBank += amount;
      } else {
        runningBank -= amount;
        runningCash += amount;
      }
    } else if (tx.type === 'income') {
      if (account === 'cash') {
        runningCash += amount;
      } else {
        runningBank += amount;
      }
    } else {
      if (account === 'cash') {
        runningCash -= amount;
      } else {
        runningBank -= amount;
      }
    }

    if (isBeforeStart) {
      openingCash = runningCash;
      openingBank = runningBank;
      endingCash = runningCash;
      endingBank = runningBank;
      continue;
    }

    // Inside selected period
    if (isTransfer) {
      if (transferDir === 'cash_to_bank') periodTransfersCashToBank += amount;
      else periodTransfersBankToCash += amount;
    } else if (tx.type === 'income') {
      if (account === 'cash') periodCashIncomes += amount;
      else periodBankIncomes += amount;
    } else {
      if (account === 'cash') periodCashExpenses += amount;
      else periodBankExpenses += amount;
    }

    endingCash = runningCash;
    endingBank = runningBank;

    // Transfers affect BOTH Caja and Banco, so keep them visible in both single-account views
    if (accountFilter !== 'all' && !isTransfer && account !== accountFilter) {
      continue;
    }

    if (normalizedSearch) {
      const haystack = [
        tx.memberOrPayee,
        tx.description,
        tx.receiptNumber,
        tx.serviceName,
        tx.category,
        tx.prayerRequest || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(normalizedSearch)) {
        continue;
      }
    }

    matchedEntries.push({
      transaction: tx,
      account,
      incomeAmount: tx.type === 'income' ? amount : 0,
      expenseAmount: tx.type === 'expense' ? amount : 0,
      transferAmount: isTransfer ? amount : 0,
      transferDirection: transferDir,
      cashBalanceAfter: runningCash,
      bankBalanceAfter: runningBank,
      totalBalanceAfter: runningCash + runningBank,
    });
  }

  const entries = order === 'desc' ? [...matchedEntries].reverse() : matchedEntries;
  const periodIncomes = periodCashIncomes + periodBankIncomes;
  const periodExpenses = periodCashExpenses + periodBankExpenses;

  return {
    entries,
    openingCash,
    openingBank,
    openingTotal: openingCash + openingBank,
    periodCashIncomes,
    periodCashExpenses,
    periodBankIncomes,
    periodBankExpenses,
    periodTransfersCashToBank,
    periodTransfersBankToCash,
    periodIncomes,
    periodExpenses,
    periodNet: periodIncomes - periodExpenses,
    endingCash,
    endingBank,
    endingTotal: endingCash + endingBank,
  };
}

export interface SystemCutoffBalances {
  cutoffDate: string;
  cashBalance: number;
  bankBalance: number;
  totalBalance: number;
  incomeCount: number;
  expenseCount: number;
}

/**
 * Computes the book balances (Caja Efectivo & Bancos) from opening balances + all active transactions
 * (including internal transfers) up to cutoffDate (inclusive).
 */
export function computeSystemBalancesAtDate(
  transactions: Transaction[],
  cutoffDate: string,
  openingBalances?: { initialCashBalance?: number; initialBankBalance?: number }
): SystemCutoffBalances {
  let cashBalance = Number.isFinite(openingBalances?.initialCashBalance)
    ? Number(openingBalances?.initialCashBalance)
    : 0;
  let bankBalance = Number.isFinite(openingBalances?.initialBankBalance)
    ? Number(openingBalances?.initialBankBalance)
    : 0;
  let incomeCount = 0;
  let expenseCount = 0;

  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (cutoffDate && tx.date > cutoffDate) continue;
    const amount = Number.isFinite(tx.amount) ? tx.amount : 0;

    if (tx.type === 'transfer') {
      const dir = resolveTransferDirection(tx);
      if (dir === 'cash_to_bank') {
        cashBalance -= amount;
        bankBalance += amount;
      } else {
        bankBalance -= amount;
        cashBalance += amount;
      }
      continue;
    }

    const isCash = isCashPaymentMethod(tx.paymentMethod);
    if (tx.type === 'income') {
      incomeCount += 1;
      if (isCash) cashBalance += amount;
      else bankBalance += amount;
    } else {
      expenseCount += 1;
      if (isCash) cashBalance -= amount;
      else bankBalance -= amount;
    }
  }

  return {
    cutoffDate,
    cashBalance,
    bankBalance,
    totalBalance: cashBalance + bankBalance,
    incomeCount,
    expenseCount,
  };
}

export interface ReconciliationComputationInput {
  systemCashBalance: number;
  systemBankBalance: number;
  bills: Record<string, number>;
  coins: Record<string, number>;
  bankStatementBalance: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  bankAdjustments: number;
}

export interface ReconciliationComputationResult {
  physicalBillsTotal: number;
  physicalCoinsTotal: number;
  physicalCashTotal: number;
  cashDifference: number;
  adjustedBankBalance: number;
  bankDifference: number;
  totalDifference: number;
  status: 'cuadrado' | 'con_diferencia';
}

/**
 * Computes physical cash count total, adjusted bank balance, variances, and audit status.
 */
export function computeCashBankReconciliation(
  input: ReconciliationComputationInput
): ReconciliationComputationResult {
  const physicalBillsTotal = STANDARD_BILLS.reduce(
    (sum, denom) => sum + denom * Math.max(0, Number(input.bills[String(denom)] || 0)),
    0
  );
  const physicalCoinsTotal = STANDARD_COINS.reduce(
    (sum, denom) => sum + denom * Math.max(0, Number(input.coins[String(denom)] || 0)),
    0
  );
  const physicalCashTotal = physicalBillsTotal + physicalCoinsTotal;

  const cashDifference = Math.round(physicalCashTotal - (input.systemCashBalance || 0));
  const adjustedBankBalance = Math.round(
    (input.bankStatementBalance || 0) +
      (input.pendingDeposits || 0) -
      (input.pendingWithdrawals || 0) +
      (input.bankAdjustments || 0)
  );
  const bankDifference = Math.round(adjustedBankBalance - (input.systemBankBalance || 0));
  const totalDifference = cashDifference + bankDifference;

  const status: 'cuadrado' | 'con_diferencia' =
    Math.abs(cashDifference) < 1 && Math.abs(bankDifference) < 1 ? 'cuadrado' : 'con_diferencia';

  return {
    physicalBillsTotal,
    physicalCoinsTotal,
    physicalCashTotal,
    cashDifference,
    adjustedBankBalance,
    bankDifference,
    totalDifference,
    status,
  };
}

export interface PrayerRequestItem {
  id: string;
  date: string;
  serviceName: string;
  memberName: string;
  receiptNumber: string;
  category: string;
  prayerRequest: string;
  description: string;
}

/**
 * Extracts all recorded prayer requests from transactions for the Intercession Ministry.
 */
export function extractPrayerRequests(
  transactions: Transaction[],
  options: {
    startDate?: string;
    endDate?: string;
    serviceName?: string;
    searchTerm?: string;
  } = {}
): PrayerRequestItem[] {
  const { startDate = '', endDate = '', serviceName = 'all', searchTerm = '' } = options;
  const q = searchTerm.trim().toLowerCase();

  return transactions
    .filter((tx) => {
      if (!isActiveTransaction(tx)) return false;
      const prayer = (tx.prayerRequest || '').trim();
      if (!prayer) return false;
      if (startDate && tx.date < startDate) return false;
      if (endDate && tx.date > endDate) return false;
      if (serviceName && serviceName !== 'all' && tx.serviceName !== serviceName) return false;
      if (q) {
        const hay = `${tx.memberOrPayee} ${prayer} ${tx.serviceName} ${tx.receiptNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((tx) => ({
      id: tx.id,
      date: tx.date,
      serviceName: tx.serviceName,
      memberName: tx.memberOrPayee || 'Anónimo / Alfolí',
      receiptNumber: tx.receiptNumber,
      category: tx.category,
      prayerRequest: (tx.prayerRequest || '').trim(),
      description: tx.description || '',
    }))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

/**
 * Formats prayer requests into a clean plain-text message ready to share with the Intercession Ministry (e.g., WhatsApp).
 */
export function formatPrayerRequestsForShare(
  items: PrayerRequestItem[],
  churchName: string,
  periodLabel?: string
): string {
  const header = [
    `PETICIONES DE ORACIÓN — ${churchName.toUpperCase()}`,
    `Ministerio de Oración e Intercesión`,
    periodLabel ? `Período: ${periodLabel}` : '',
    `Total peticiones: ${items.length}`,
    '----------------------------------------',
  ]
    .filter(Boolean)
    .join('\n');

  if (items.length === 0) {
    return `${header}\nSin peticiones registradas en el período seleccionado.`;
  }

  const lines = items.map(
    (item, idx) =>
      `${idx + 1}. ${item.memberName} (${item.date} · ${item.serviceName}):\n   "${item.prayerRequest}"`
  );

  return `${header}\n\n${lines.join('\n\n')}`;
}
