import {
  CategoryDefinition,
  ChurchConfig,
  ExpenseCategoryGroup,
  TransactionType,
} from '../types/treasury';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './constants';

const PROTECTED_CATEGORY_IDS = new Set<string>(['diezmo', 'ofrenda_general']);

/**
 * Builds the default master catalog of income & expense categories.
 */
export function getDefaultCategoryDefinitions(): CategoryDefinition[] {
  const incomes: CategoryDefinition[] = INCOME_CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    type: 'income',
    description: c.description,
    active: true,
    protected: PROTECTED_CATEGORY_IDS.has(c.id),
  }));

  const expenses: CategoryDefinition[] = EXPENSE_CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    type: 'expense',
    group: c.id === 'pastoral' ? 'personal' : 'general',
    description: c.description,
    active: true,
    protected: false,
  }));

  return [...incomes, ...expenses];
}

/**
 * Resolves the church's full category catalog (active + archived),
 * ensuring protected base categories ('diezmo', 'ofrenda_general') always exist and stay active.
 */
export function resolveCategoriesCatalog(
  configOrCategories?: ChurchConfig | CategoryDefinition[]
): CategoryDefinition[] {
  const customList = Array.isArray(configOrCategories)
    ? configOrCategories
    : configOrCategories?.customCategories;

  if (!customList || customList.length === 0) {
    return getDefaultCategoryDefinitions();
  }

  const defaults = getDefaultCategoryDefinitions();
  const seen = new Set<string>();
  const normalized: CategoryDefinition[] = [];

  for (const item of customList) {
    if (!item || !item.id || !item.label || (item.type !== 'income' && item.type !== 'expense')) {
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const isProtected = PROTECTED_CATEGORY_IDS.has(item.id);
    const trimmedLabel = item.label.trim() || item.id;
    const resolvedLabel =
      item.id === 'pastoral' && trimmedLabel === 'Honorarios / Sustento Pastoral'
        ? 'Salario Pastoral'
        : trimmedLabel;
    normalized.push({
      id: item.id,
      label: resolvedLabel,
      type: item.type,
      ...(item.type === 'expense'
        ? { group: (item.group === 'personal' ? 'personal' : 'general') as ExpenseCategoryGroup }
        : {}),
      ...(item.description ? { description: item.description } : {}),
      active: isProtected ? true : item.active !== false,
      protected: isProtected,
    });
  }

  // Guarantee protected core categories remain present
  for (const def of defaults) {
    if (def.protected && !seen.has(def.id)) {
      normalized.unshift(def);
      seen.add(def.id);
    }
  }

  return normalized;
}

/**
 * Returns active categories for a given type (used when creating new transactions, obligations, or budgets).
 * Optionally includes `includeCategoryId` if editing an older record whose category was later archived.
 */
export function getActiveCategories(
  configOrCategories: ChurchConfig | CategoryDefinition[] | undefined,
  type: TransactionType,
  includeCategoryId?: string
): CategoryDefinition[] {
  const all = resolveCategoriesCatalog(configOrCategories).filter((c) => c.type === type);
  return all.filter((c) => c.active || (includeCategoryId ? c.id === includeCategoryId : false));
}

/**
 * Returns all categories (active + archived) for filters, reports, and historical labels.
 */
export function getAllCategories(
  configOrCategories: ChurchConfig | CategoryDefinition[] | undefined,
  type: TransactionType
): CategoryDefinition[] {
  return resolveCategoriesCatalog(configOrCategories).filter((c) => c.type === type);
}

/**
 * Generates a unique, Firestore-safe ASCII slug ID for a newly created category.
 */
export function createCategorySlug(label: string, existingIds: Set<string>): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);

  const cleanBase = base || `cat_${Date.now().toString(36)}`;
  if (!existingIds.has(cleanBase)) return cleanBase;

  let suffix = 2;
  while (existingIds.has(`${cleanBase}_${suffix}`)) {
    suffix++;
  }
  return `${cleanBase}_${suffix}`;
}
