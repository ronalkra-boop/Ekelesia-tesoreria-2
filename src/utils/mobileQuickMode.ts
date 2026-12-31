import type { Transaction } from '../types/treasury';
import { isActiveTransaction } from './auditAndAuth';

export type MobileQuickModePreference = 'auto' | 'on' | 'off';

export const MOBILE_QUICK_MODE_STORAGE_KEY = 'ekklesia_mobile_quick_mode_v1';
export const MOBILE_VIEWPORT_MAX_WIDTH = 767;

export function parseMobileQuickModePreference(
  raw: string | null | undefined
): MobileQuickModePreference {
  if (raw === 'on' || raw === 'off' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function shouldShowMobileQuickMode(params: {
  preference: MobileQuickModePreference;
  isMobileViewport: boolean;
  isReadOnlyRevisor: boolean;
}): boolean {
  if (params.isReadOnlyRevisor) return false;
  if (params.preference === 'on') return true;
  if (params.preference === 'off') return false;
  return params.isMobileViewport;
}

export function getSavedMobileQuickModePreference(): MobileQuickModePreference {
  try {
    if (typeof window === 'undefined') return 'auto';
    return parseMobileQuickModePreference(
      window.localStorage.getItem(MOBILE_QUICK_MODE_STORAGE_KEY)
    );
  } catch {
    return 'auto';
  }
}

export function setSavedMobileQuickModePreference(
  pref: MobileQuickModePreference
): void {
  try {
    if (typeof window === 'undefined') return;
    if (pref === 'auto') {
      window.localStorage.removeItem(MOBILE_QUICK_MODE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(MOBILE_QUICK_MODE_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export interface QuickModeDailySummary {
  todayDate: string;
  todayIncomeTotal: number;
  todayIncomeCount: number;
  todayExpenseTotal: number;
  todayExpenseCount: number;
  visibleItems: Transaction[];
  isShowingFallbackRecent: boolean;
}

export function buildQuickModeDailySummary(
  transactions: Transaction[],
  todayDate: string,
  maxItems: number = 6
): QuickModeDailySummary {
  const active = transactions.filter((tx) => isActiveTransaction(tx));

  const sortedActive = [...active].sort((a, b) => {
    const dateCmp = (b.date || '').localeCompare(a.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  const todayItems = sortedActive.filter((tx) => tx.date === todayDate);

  let todayIncomeTotal = 0;
  let todayIncomeCount = 0;
  let todayExpenseTotal = 0;
  let todayExpenseCount = 0;

  for (const tx of todayItems) {
    const amount = Number.isFinite(tx.amount) ? tx.amount : 0;
    if (tx.type === 'income') {
      todayIncomeTotal += amount;
      todayIncomeCount += 1;
    } else if (tx.type === 'expense') {
      todayExpenseTotal += amount;
      todayExpenseCount += 1;
    }
  }

  const hasToday = todayItems.length > 0;
  const visibleItems = (hasToday ? todayItems : sortedActive).slice(0, maxItems);

  return {
    todayDate,
    todayIncomeTotal,
    todayIncomeCount,
    todayExpenseTotal,
    todayExpenseCount,
    visibleItems,
    isShowingFallbackRecent: !hasToday && sortedActive.length > 0,
  };
}
