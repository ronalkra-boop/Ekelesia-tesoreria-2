import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Save,
  Download,
  Copy,
  SlidersHorizontal,
  ArrowUpRight,
  ArrowDownRight,
  Wallet,
  Calendar,
  Table2,
  ListChecks,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Lock,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
  X,
  PencilLine,
  TrendingUp,
  Archive,
  FilePlus2,
  ShieldAlert,
  Unlock,
  KeyRound,
  Landmark,
} from 'lucide-react';
import {
  AnnualBudget,
  AppUserSession,
  CategoryDefinition,
  ChurchConfig,
  ExpenseCategoryGroup,
  LedgerCategoryType,
  Transaction,
} from '../types/treasury';
import {
  BudgetRowReport,
  BudgetSectionTotals,
  DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID,
  MONTH_NAMES_ES,
  MONTH_SHORT_NAMES_ES,
  addConceptToBudget,
  buildAnnualBudgetReport,
  buildProjectedNextYearBudget,
  clampProjectionPercent,
  copyBudgetToYear,
  createEmptyAnnualBudget,
  formatExecutionPercent,
  isBudgetFrozen,
  removeConceptFromBudget,
  restoreConceptToBudget,
  saveAndLockAnnualBudget,
  summarizeBudgetPendingChanges,
} from '../utils/budgetCalculations';
import { formatCurrency } from '../utils/treasuryCalculations';
import { canAdministerTreasury } from '../utils/auditAndAuth';
import { exportBudgetExcel } from '../utils/excelExport';
import { ToastVariant } from './FeedbackUI';

type BudgetSubView = 'annual' | 'monthly' | 'matrix';
type ConceptCreationSection = 'income' | 'personal' | 'general';

interface BudgetViewProps {
  budgets: AnnualBudget[];
  transactions: Transaction[];
  config: ChurchConfig;
  session: AppUserSession;
  onSaveBudget: (budget: AnnualBudget) => Promise<void>;
  onRegisterCategory?: (category: CategoryDefinition) => Promise<void> | void;
  onRegisterCategories?: (categories: CategoryDefinition[]) => Promise<void> | void;
  onUnsavedChangesChange?: (dirty: boolean) => void;
  onGoToSettings: () => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
  isSandboxMode?: boolean;
}

function cloneBudget(source: AnnualBudget, overrides?: Partial<AnnualBudget>): AnnualBudget {
  return {
    ...source,
    items: Object.fromEntries(
      Object.entries(source.items || {}).map(([k, v]) => [k, { ...v }])
    ),
    customConcepts: (source.customConcepts || []).map((c) => ({ ...c })),
    removedCategoryIds: [...(source.removedCategoryIds || [])],
    ...overrides,
  };
}

export const BudgetView: React.FC<BudgetViewProps> = ({
  budgets,
  transactions,
  config,
  session,
  onSaveBudget,
  onRegisterCategory,
  onRegisterCategories,
  onUnsavedChangesChange,
  onGoToSettings,
  onNotify,
  isSandboxMode = false,
}) => {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [subView, setSubView] = useState<BudgetSubView>('annual');
  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number>(() => new Date().getMonth());
  const [draft, setDraft] = useState<AnnualBudget>(() =>
    createEmptyAnnualBudget(currentYear, session.name, 10)
  );
  const [projectionInput, setProjectionInput] = useState<string>('10');
  const [approvalRefInput, setApprovalRefInput] = useState<string>('');
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Explicit 3-state lifecycle controls:
  // State A: Unconfigured year (no savedBudgetForYear && !isEstablishingNewYear)
  // State B: Active creation or temporary corrective edit (canEditBudget === true)
  // State C: Locked / frozen saved budget (default for all persisted budgets)
  const [isEstablishingNewYear, setIsEstablishingNewYear] = useState(false);
  const [isEditingLockedBudget, setIsEditingLockedBudget] = useState(false);
  const [activeEditReason, setActiveEditReason] = useState('');

  // Guarded Unlock Modal for human-error correction on frozen budgets
  const [isUnlockModalOpen, setIsUnlockModalOpen] = useState(false);
  const [unlockReasonInput, setUnlockReasonInput] = useState('');
  const [unlockError, setUnlockError] = useState('');

  // Staged categories created inside the budget draft — persisted ONLY upon explicit full-budget save
  const [pendingCategoriesToRegister, setPendingCategoriesToRegister] = useState<
    CategoryDefinition[]
  >([]);

  // Inline creation of per-year concepts
  const [creatingSection, setCreatingSection] = useState<ConceptCreationSection | null>(null);
  const [newConceptLabel, setNewConceptLabel] = useState('');
  const [newConceptAmount, setNewConceptAmount] = useState('');
  const [conceptError, setConceptError] = useState('');

  // Confirmation modal before removing any income/expense concept from the budget
  const [conceptPendingDelete, setConceptPendingDelete] = useState<BudgetRowReport | null>(null);

  // Guard modal when trying to switch fiscal year with unsaved changes
  const [pendingYearSwitch, setPendingYearSwitch] = useState<number | null>(null);

  // Sticky top horizontal navigation & scrubber for 12-month Matrix view
  const matrixTableScrollRef = useRef<HTMLDivElement | null>(null);
  const matrixMonthHeaderRefs = useRef<(HTMLTableCellElement | null)[]>([]);
  const [matrixScrollLeft, setMatrixScrollLeft] = useState<number>(0);
  const [matrixMaxScroll, setMatrixMaxScroll] = useState<number>(0);
  const [activeMatrixMonth, setActiveMatrixMonth] = useState<number>(0);

  const canAdmin = canAdministerTreasury(session);
  const currency = config.currency || 'COP';
  const formatMoney = (val: number) => formatCurrency(Math.round(val), currency);

  const savedBudgetsByYear = useMemo(() => {
    const map = new Map<number, AnnualBudget>();
    budgets.forEach((b) => {
      if (b.year >= 2000 && b.year <= 2100) {
        map.set(b.year, b);
      }
    });
    return map;
  }, [budgets]);

  const savedYearsSorted = useMemo(
    () => Array.from(savedBudgetsByYear.keys()).sort((a, b) => b - a),
    [savedBudgetsByYear]
  );

  const yearOptions = useMemo(() => {
    const set = new Set<number>([
      currentYear - 1,
      currentYear,
      currentYear + 1,
      currentYear + 2,
    ]);
    budgets.forEach((b) => {
      if (b.year >= 2000 && b.year <= 2100) set.add(b.year);
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [budgets, currentYear]);

  const savedBudgetForYear = useMemo(
    () => savedBudgetsByYear.get(selectedYear) || null,
    [savedBudgetsByYear, selectedYear]
  );

  const previousYearBudget = useMemo(
    () => savedBudgetsByYear.get(selectedYear - 1) || null,
    [savedBudgetsByYear, selectedYear]
  );

  const hasSavedBudget = Boolean(savedBudgetForYear);
  const isUnconfiguredYear = !hasSavedBudget && !isEstablishingNewYear;
  const isSavedBudgetFrozen = isBudgetFrozen(savedBudgetForYear);

  // Editing is strictly allowed ONLY when admin explicitly creates a new fiscal year,
  // unlocks a frozen budget with an audited reason, or finishes a legacy unfrozen draft.
  const canEditBudget =
    canAdmin &&
    (isEstablishingNewYear ||
      isEditingLockedBudget ||
      (hasSavedBudget && !isSavedBudgetFrozen));

  const isLockedView = hasSavedBudget && isSavedBudgetFrozen && !isEditingLockedBudget;
  const frozenMeta = savedBudgetForYear || draft;
  const annualColCount = canEditBudget ? 8 : 7;

  // Sync draft when switching year or receiving remote Firestore updates (when not actively editing)
  useEffect(() => {
    if (isDirty || isEstablishingNewYear || isEditingLockedBudget) return;
    if (savedBudgetForYear) {
      setDraft(cloneBudget(savedBudgetForYear));
      setProjectionInput(String(clampProjectionPercent(savedBudgetForYear.defaultProjectionPercent)));
      setApprovalRefInput(savedBudgetForYear.approvalReference || '');
    } else {
      const fresh = createEmptyAnnualBudget(selectedYear, session.name, 10);
      setDraft(fresh);
      setProjectionInput('10');
      setApprovalRefInput('');
    }
  }, [
    selectedYear,
    savedBudgetForYear,
    session.name,
    isDirty,
    isEstablishingNewYear,
    isEditingLockedBudget,
  ]);

  const syncMatrixMetrics = () => {
    const container = matrixTableScrollRef.current;
    if (!container) return;
    const maxScroll = Math.max(0, Math.round(container.scrollWidth - container.clientWidth));
    const currentLeft = Math.round(container.scrollLeft);
    setMatrixMaxScroll(maxScroll);
    setMatrixScrollLeft(Math.min(currentLeft, maxScroll));

    const containerRect = container.getBoundingClientRect();
    const stickyBoundary = containerRect.left + 215;
    let detectedMonth = 0;
    for (let i = 0; i < 12; i++) {
      const th = matrixMonthHeaderRefs.current[i];
      if (!th) continue;
      if (th.getBoundingClientRect().left <= stickyBoundary + 30) {
        detectedMonth = i;
      }
    }
    setActiveMatrixMonth(detectedMonth);
  };

  useEffect(() => {
    if (subView !== 'matrix' || isUnconfiguredYear) return;
    const container = matrixTableScrollRef.current;
    if (!container) return;

    const rafId = requestAnimationFrame(syncMatrixMetrics);

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncMatrixMetrics);
      ro.observe(container);
      const tableEl = container.querySelector('table');
      if (tableEl) ro.observe(tableEl);
      return () => {
        cancelAnimationFrame(rafId);
        ro.disconnect();
      };
    }
    window.addEventListener('resize', syncMatrixMetrics);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncMatrixMetrics);
    };
  }, [subView, selectedYear, config.customCategories, isUnconfiguredYear]);

  const handleMatrixSliderChange = (value: number) => {
    const tableEl = matrixTableScrollRef.current;
    if (!tableEl) return;
    const clamped = Math.max(0, Math.min(matrixMaxScroll, Math.round(value)));
    tableEl.scrollLeft = clamped;
    setMatrixScrollLeft(clamped);
  };

  const handleStepMatrixScroll = (delta: number) => {
    const tableEl = matrixTableScrollRef.current;
    if (!tableEl) return;
    const next = Math.max(0, Math.min(matrixMaxScroll, Math.round(tableEl.scrollLeft + delta)));
    tableEl.scrollLeft = next;
    setMatrixScrollLeft(next);
  };

  const handleJumpToMatrixMonth = (monthIdx: number) => {
    const tableEl = matrixTableScrollRef.current;
    const thEl = matrixMonthHeaderRefs.current[monthIdx];
    if (!tableEl || !thEl) return;
    const tableRect = tableEl.getBoundingClientRect();
    const thRect = thEl.getBoundingClientRect();
    const maxScroll = Math.max(0, tableEl.scrollWidth - tableEl.clientWidth);
    const targetLeft = Math.max(
      0,
      Math.min(maxScroll, Math.round(thRect.left - tableRect.left + tableEl.scrollLeft - 210))
    );
    tableEl.scrollLeft = targetLeft;
    setMatrixMaxScroll(maxScroll);
    setMatrixScrollLeft(targetLeft);
    setActiveMatrixMonth(monthIdx);
  };

  const pendingChanges = useMemo(
    () => summarizeBudgetPendingChanges(savedBudgetForYear, draft),
    [savedBudgetForYear, draft]
  );

  const hasUnsavedChanges =
    canEditBudget &&
    (isDirty ||
      isEstablishingNewYear ||
      isEditingLockedBudget ||
      pendingChanges.hasChanges ||
      pendingCategoriesToRegister.length > 0);

  const stagedAddedConceptIds = useMemo(
    () => new Set(pendingChanges.addedConceptIds),
    [pendingChanges.addedConceptIds]
  );

  // Keep parent AppShell navigation guard & browser beforeunload synchronized with dirty state
  useEffect(() => {
    onUnsavedChangesChange?.(hasUnsavedChanges);
    return () => {
      onUnsavedChangesChange?.(false);
    };
  }, [hasUnsavedChanges, onUnsavedChangesChange]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const formatDateTime = (iso?: string) => {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('es-CO', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  };

  const resetLocalEditState = (year: number) => {
    setIsDirty(false);
    setIsEstablishingNewYear(false);
    setIsEditingLockedBudget(false);
    setActiveEditReason('');
    setIsUnlockModalOpen(false);
    setUnlockReasonInput('');
    setUnlockError('');
    setPendingCategoriesToRegister([]);
    setCreatingSection(null);
    setNewConceptLabel('');
    setNewConceptAmount('');
    setConceptError('');
    setConceptPendingDelete(null);
    setPendingYearSwitch(null);

    const existing = savedBudgetsByYear.get(year) || null;
    if (existing) {
      setDraft(cloneBudget(existing));
      setProjectionInput(String(clampProjectionPercent(existing.defaultProjectionPercent)));
      setApprovalRefInput(existing.approvalReference || '');
    } else {
      const fresh = createEmptyAnnualBudget(year, session.name, 10);
      setDraft(fresh);
      setProjectionInput('10');
      setApprovalRefInput('');
    }
  };

  const applyYearSelection = (year: number) => {
    setSelectedYear(year);
    setSubView('annual');
    resetLocalEditState(year);
  };

  const handleSelectYear = (year: number) => {
    if (year === selectedYear) return;
    if (hasUnsavedChanges) {
      setPendingYearSwitch(year);
      return;
    }
    applyYearSelection(year);
  };

  const handleCancelEditing = () => {
    const wasCorrection = isEditingLockedBudget;
    resetLocalEditState(selectedYear);
    onNotify(
      wasCorrection
        ? `Edición cancelada. El presupuesto ${selectedYear} se mantiene congelado sin cambios.`
        : `Edición descartada para el año fiscal ${selectedYear}.`,
      'info'
    );
  };

  // Explicit Flow: Establish New Fiscal Year Budget (blank, projected from previous year, or base copy)
  const handleStartNewBudget = (mode: 'blank' | 'projected' | 'copy') => {
    if (!canAdmin) return;
    let initialDraft: AnnualBudget;

    if (mode === 'projected' && previousYearBudget) {
      initialDraft = buildProjectedNextYearBudget(previousYearBudget, selectedYear, session.name);
    } else if (mode === 'copy' && previousYearBudget) {
      initialDraft = copyBudgetToYear(previousYearBudget, selectedYear, session.name);
    } else {
      initialDraft = createEmptyAnnualBudget(selectedYear, session.name, 10);
    }

    setDraft(initialDraft);
    setProjectionInput(String(clampProjectionPercent(initialDraft.defaultProjectionPercent)));
    setApprovalRefInput(`Acta Junta Directiva #01-${selectedYear}`);
    setPendingCategoriesToRegister([]);
    setIsEstablishingNewYear(true);
    setIsEditingLockedBudget(false);
    setActiveEditReason('');
    setIsDirty(true);
    setSubView('annual');

    const modeMsg =
      mode === 'projected' && previousYearBudget
        ? `Presupuesto ${selectedYear} iniciado con proyección de ${previousYearBudget.year} (${previousYearBudget.defaultProjectionPercent >= 0 ? '+' : ''}${previousYearBudget.defaultProjectionPercent}%). Revisa los montos y guarda para congelar.`
        : mode === 'copy' && previousYearBudget
        ? `Presupuesto ${selectedYear} iniciado con los rubros base de ${previousYearBudget.year}. Ajusta valores y guarda para congelar.`
        : `Nuevo presupuesto ${selectedYear} listo para registro. Ingresa los montos anuales, define el % de proyección y guarda para congelar.`;
    onNotify(modeMsg, 'info');
  };

  // Explicit Flow: Guarded Administrative Unlock on a Frozen Budget
  const handleOpenUnlockModal = () => {
    if (!canAdmin || !savedBudgetForYear?.isFrozen) return;
    setUnlockReasonInput('');
    setUnlockError('');
    setIsUnlockModalOpen(true);
  };

  const handleConfirmUnlockForEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAdmin || !savedBudgetForYear) return;
    const trimmed = unlockReasonInput.trim();
    if (!isSandboxMode && trimmed.length < 5) {
      setUnlockError(
        'En producción debes indicar un motivo de corrección de al menos 5 caracteres para auditoría.'
      );
      return;
    }
    const auditReason =
      trimmed.length >= 5
        ? trimmed
        : trimmed.length > 0
        ? `Desbloqueo de máxima seguridad (prueba): ${trimmed}`
        : 'Desbloqueo de máxima seguridad en modo prueba (confirmado por administrador)';

    setDraft(cloneBudget(savedBudgetForYear, { isFrozen: false }));
    setProjectionInput(String(clampProjectionPercent(savedBudgetForYear.defaultProjectionPercent)));
    setApprovalRefInput(savedBudgetForYear.approvalReference || '');
    setActiveEditReason(auditReason);
    setIsEditingLockedBudget(true);
    setIsEstablishingNewYear(false);
    setIsDirty(false);
    setIsUnlockModalOpen(false);
    setUnlockReasonInput('');
    setUnlockError('');
    setSubView('annual');
    onNotify(
      `Edición desbloqueada para el presupuesto ${selectedYear} (modo prueba). Al guardar volverá a quedar congelado automáticamente.`,
      'warning'
    );
  };

  const report = useMemo(
    () =>
      buildAnnualBudgetReport(
        selectedYear,
        draft,
        transactions,
        config.customCategories,
        config.tithePercentageToDenomination
      ),
    [
      selectedYear,
      draft,
      transactions,
      config.customCategories,
      config.tithePercentageToDenomination,
    ]
  );

  const pctValue = clampProjectionPercent(report.defaultProjectionPercent);
  const pctSign = pctValue >= 0 ? '+' : '';
  const pctBadgeText = `${pctSign}${pctValue}%`;

  const handleProjectionPercentChange = (raw: string) => {
    if (!canEditBudget) return;
    setProjectionInput(raw);
    const parsed = raw.trim() === '' || raw === '-' ? 0 : clampProjectionPercent(Number(raw));
    setDraft((prev) => ({
      ...prev,
      defaultProjectionPercent: parsed,
    }));
    setIsDirty(true);
  };

  const handleAnnualAmountChange = (categoryId: string, raw: string) => {
    if (!canEditBudget || categoryId === DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID) return;
    const num = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
    setDraft((prev) => ({
      ...prev,
      items: {
        ...prev.items,
        [categoryId]: {
          ...(prev.items[categoryId] || { annualAmount: 0 }),
          annualAmount: num,
        },
      },
    }));
    setIsDirty(true);
  };

  const handleOpenCreateConcept = (section: ConceptCreationSection) => {
    if (!canEditBudget) return;
    setCreatingSection(section);
    setNewConceptLabel('');
    setNewConceptAmount('');
    setConceptError('');
  };

  const handleCancelCreateConcept = () => {
    setCreatingSection(null);
    setNewConceptLabel('');
    setNewConceptAmount('');
    setConceptError('');
  };

  const handleCreateConceptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditBudget || !creatingSection) return;

    const type: LedgerCategoryType = creatingSection === 'income' ? 'income' : 'expense';
    const group: ExpenseCategoryGroup | undefined =
      creatingSection === 'income' ? undefined : creatingSection;
    const initialAmount = newConceptAmount === '' ? 0 : Math.max(0, Number(newConceptAmount) || 0);

    try {
      const result = addConceptToBudget(
        draft,
        {
          label: newConceptLabel,
          type,
          group,
          initialAmount,
        },
        config.customCategories
      );

      setDraft(result.budget);
      setIsDirty(true);
      setCreatingSection(null);
      setNewConceptLabel('');
      setNewConceptAmount('');
      setConceptError('');

      // Defer catalog registration until the user explicitly clicks "Guardar y Congelar Presupuesto"
      if (!result.restoredExisting) {
        const queuedDef: CategoryDefinition = {
          id: result.createdConcept.id,
          label: result.createdConcept.label,
          type: result.createdConcept.type,
          ...(result.createdConcept.type === 'expense'
            ? { group: result.createdConcept.group || 'general' }
            : {}),
          active: true,
        };
        setPendingCategoriesToRegister((prev) =>
          prev.some((c) => c.id === queuedDef.id) ? prev : [...prev, queuedDef]
        );
      }

      onNotify(
        result.restoredExisting
          ? `Concepto "${result.createdConcept.label}" restaurado en borrador. Guarda el presupuesto para congelarlo.`
          : `Concepto "${result.createdConcept.label}" agregado al borrador ${selectedYear}. Guarda el presupuesto para confirmarlo y habilitarlo en caja.`,
        'warning'
      );
    } catch (err) {
      setConceptError(err instanceof Error ? err.message : 'No se pudo agregar el concepto.');
    }
  };

  const handleRequestRemoveConcept = (row: BudgetRowReport) => {
    if (
      !canEditBudget ||
      row.isAutoCalculated ||
      row.categoryId === DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID
    ) {
      return;
    }
    setConceptPendingDelete(row);
  };

  const handleConfirmRemoveConcept = () => {
    if (!canEditBudget || !conceptPendingDelete) return;
    const row = conceptPendingDelete;
    setDraft((prev) => removeConceptFromBudget(prev, row.categoryId));
    setPendingCategoriesToRegister((prev) => prev.filter((c) => c.id !== row.categoryId));
    setIsDirty(true);
    setConceptPendingDelete(null);
    onNotify(
      row.totalExecutedYtd > 0
        ? `"${row.label}" marcado para quitar del presupuesto ${selectedYear} (los movimientos históricos en caja no se borran). Guarda el presupuesto para confirmar.`
        : `"${row.label}" quitado del borrador ${selectedYear}. Guarda el presupuesto para confirmar.`,
      'warning'
    );
  };

  const handleRestoreConcept = (categoryId: string, label: string) => {
    if (!canEditBudget) return;
    setDraft((prev) => restoreConceptToBudget(prev, categoryId));
    setIsDirty(true);
    onNotify(
      `Concepto "${label}" restaurado en el borrador ${selectedYear}. Recuerda guardar para confirmar.`,
      'info'
    );
  };

  // Save = Automatically Freeze & Lock the Fiscal Year Budget
  const handleSaveAndLock = async (): Promise<boolean> => {
    if (!canEditBudget) return false;
    setIsSaving(true);
    try {
      const autoDenomAmount = report.denominationalExpenseRow
        ? Math.max(0, Math.round(report.denominationalExpenseRow.annualBudget))
        : 0;
      const syncedItems: AnnualBudget['items'] = { ...draft.items };
      if (autoDenomAmount > 0) {
        syncedItems[DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID] = { annualAmount: autoDenomAmount };
      } else {
        delete syncedItems[DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID];
      }
      const draftWithAutoDenom: AnnualBudget = {
        ...draft,
        removedCategoryIds: (draft.removedCategoryIds || []).filter(
          (id) => id !== DENOMINATIONAL_CONTRIBUTION_CATEGORY_ID
        ),
        items: syncedItems,
      };

      const lockedPayload = saveAndLockAnnualBudget(draftWithAutoDenom, session, {
        approvalReference: approvalRefInput,
        editReason: isEditingLockedBudget ? activeEditReason : undefined,
        previousSavedBudget: savedBudgetForYear,
      });

      // Persist all newly created budget concepts into the church catalog ONLY upon full budget save
      const activeCustomIds = new Set((lockedPayload.customConcepts || []).map((c) => c.id));
      const categoriesToPersist = pendingCategoriesToRegister.filter((c) =>
        activeCustomIds.has(c.id)
      );
      if (categoriesToPersist.length > 0) {
        if (onRegisterCategories) {
          await onRegisterCategories(categoriesToPersist);
        } else if (onRegisterCategory) {
          for (const cat of categoriesToPersist) {
            await onRegisterCategory(cat);
          }
        }
      }

      await onSaveBudget(lockedPayload);
      setDraft(cloneBudget(lockedPayload));
      setProjectionInput(String(clampProjectionPercent(lockedPayload.defaultProjectionPercent)));
      setApprovalRefInput(lockedPayload.approvalReference || '');
      setPendingCategoriesToRegister([]);
      setCreatingSection(null);
      setIsDirty(false);
      setIsEstablishingNewYear(false);
      setIsEditingLockedBudget(false);
      setActiveEditReason('');
      return true;
    } catch (err) {
      if (err instanceof Error && err.message) {
        onNotify(err.message, 'error');
      }
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleExport = async () => {
    try {
      await exportBudgetExcel(report, config);
      onNotify(`Presupuesto ${selectedYear} exportado a Excel (.xlsx).`, 'success');
    } catch {
      onNotify('No se pudo exportar el presupuesto a Excel.', 'error');
    }
  };

  const renderExecutionBar = (pct: number | null, isExpense: boolean) => {
    if (pct === null) {
      return <span className="font-mono tabular-nums text-xs text-slate-400">—</span>;
    }
    const clamped = Math.max(0, Math.min(100, pct));
    const colorClass = isExpense
      ? pct > 100
        ? 'bg-rose-600'
        : pct >= 85
        ? 'bg-amber-500'
        : 'bg-slate-700'
      : pct >= 100
      ? 'bg-emerald-600'
      : pct >= 70
      ? 'bg-amber-500'
      : 'bg-slate-400';

    const textClass = isExpense
      ? pct > 100
        ? 'text-rose-700'
        : 'text-slate-700'
      : pct >= 100
      ? 'text-emerald-700'
      : 'text-slate-700';

    return (
      <div className="flex items-center justify-end gap-2 min-w-[88px]">
        <div className="w-11 h-1.5 rounded-full bg-slate-200 overflow-hidden shrink-0">
          <div className={`h-full rounded-full ${colorClass}`} style={{ width: `${clamped}%` }} />
        </div>
        <span className={`font-mono tabular-nums text-xs font-semibold ${textClass}`}>
          {formatExecutionPercent(pct)}
        </span>
      </div>
    );
  };

  const renderInlineCreatorRow = (section: ConceptCreationSection, placeholder: string) => {
    if (!canEditBudget || creatingSection !== section) return null;
    return (
      <tr className="bg-amber-50/70">
        <td colSpan={annualColCount} className="p-3.5">
          <form
            onSubmit={handleCreateConceptSubmit}
            className="flex flex-col sm:flex-row sm:items-end gap-2.5"
          >
            <div className="flex-1 min-w-[200px]">
              <label
                htmlFor={`new-concept-label-${section}`}
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Nombre del nuevo concepto
              </label>
              <input
                id={`new-concept-label-${section}`}
                type="text"
                autoFocus
                maxLength={80}
                value={newConceptLabel}
                onChange={(e) => {
                  setNewConceptLabel(e.target.value);
                  if (conceptError) setConceptError('');
                }}
                placeholder={placeholder}
                className="w-full px-3 py-1.5 text-xs sm:text-sm border border-amber-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
            <div className="w-full sm:w-44">
              <label
                htmlFor={`new-concept-amount-${section}`}
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Presupuesto anual ({currency})
              </label>
              <input
                id={`new-concept-amount-${section}`}
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={newConceptAmount}
                onChange={(e) => setNewConceptAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-1.5 text-right text-xs sm:text-sm font-mono tabular-nums border border-amber-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Agregar al borrador</span>
              </button>
              <button
                type="button"
                onClick={handleCancelCreateConcept}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <span>Cancelar</span>
              </button>
            </div>
          </form>
          <p className="mt-2 text-[11px] text-amber-900/90">
            El nuevo concepto se agregará al borrador; deberás hacer clic en{' '}
            <strong>Guardar y Congelar Presupuesto</strong> para actualizar el archivo oficial y habilitarlo en caja.
          </p>
          {conceptError && (
            <p className="mt-2 text-xs font-semibold text-rose-700" role="alert">
              {conceptError}
            </p>
          )}
        </td>
      </tr>
    );
  };

  const renderAnnualEditableRows = (rows: BudgetRowReport[], isExpense: boolean) =>
    rows.map((row) => {
      const lineCfg = draft.items[row.categoryId];
      const annualInputValue =
        lineCfg && lineCfg.annualAmount > 0 ? String(lineCfg.annualAmount) : '';
      const isStagedNew = stagedAddedConceptIds.has(row.categoryId);

      return (
        <tr
          key={`${row.type}-${row.categoryId}`}
          className={`transition-colors ${
            isStagedNew ? 'bg-amber-50/40 hover:bg-amber-50/70' : 'hover:bg-slate-50/70'
          }`}
        >
          <td className="py-2.5 px-4">
            <div className="font-medium text-slate-900 text-xs sm:text-sm flex flex-wrap items-center gap-1.5">
              <span>{row.label}</span>
              {isStagedNew ? (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                  Pendiente de guardar
                </span>
              ) : (
                row.isCustomYearConcept && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                    Nuevo {selectedYear}
                  </span>
                )
              )}
              {row.archived && (
                <span className="text-[11px] font-normal text-slate-400">(Archivada)</span>
              )}
            </div>
          </td>

          <td className="py-2 px-3 text-right">
            {canEditBudget ? (
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                aria-label={`Presupuesto anual para ${row.label}`}
                value={annualInputValue}
                onChange={(e) => handleAnnualAmountChange(row.categoryId, e.target.value)}
                placeholder="0"
                className="w-32 sm:w-36 px-2.5 py-1.5 text-right text-xs sm:text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            ) : (
              <span className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900 whitespace-nowrap">
                {formatMoney(row.annualBudget)}
              </span>
            )}
          </td>

          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm text-slate-700 whitespace-nowrap">
            {formatMoney(row.monthlyBudget)}
          </td>

          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm text-indigo-900 bg-indigo-50/30 whitespace-nowrap">
            {formatMoney(row.projectedNextYear)}
          </td>

          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-indigo-800 bg-indigo-50/30 whitespace-nowrap">
            {formatMoney(row.projectedMonthly)}
          </td>

          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900 whitespace-nowrap">
            {formatMoney(row.totalExecutedYtd)}
          </td>

          <td className="py-2.5 px-3 text-right whitespace-nowrap">
            {renderExecutionBar(row.annualExecutionPercent, isExpense)}
          </td>

          {canEditBudget && (
            <td className="py-2 px-2.5 text-center">
              <button
                type="button"
                onClick={() => handleRequestRemoveConcept(row)}
                aria-label={`Eliminar concepto ${row.label}`}
                title={`Solicitar eliminación de "${row.label}" del presupuesto ${selectedYear}`}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </td>
          )}
        </tr>
      );
    });

  const renderAnnualSubtotalRow = (
    label: string,
    totals: BudgetSectionTotals,
    isExpense: boolean,
    emphasized: boolean = false
  ) => (
    <tr
      className={
        emphasized
          ? 'bg-slate-900 text-white font-bold text-xs sm:text-sm'
          : 'bg-slate-100/90 text-slate-900 font-bold text-xs'
      }
    >
      <td className="py-3 px-4">{label}</td>
      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
        {formatMoney(totals.annualBudget)}
      </td>
      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
        {formatMoney(totals.monthlyBudget)}
      </td>
      <td
        className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
          emphasized ? 'text-indigo-200' : 'text-indigo-900'
        }`}
      >
        {formatMoney(totals.projectedNextYear)}
      </td>
      <td
        className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
          emphasized ? 'text-indigo-100' : 'text-indigo-800'
        }`}
      >
        {formatMoney(totals.projectedMonthly)}
      </td>
      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
        {formatMoney(totals.totalExecutedYtd)}
      </td>
      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
        {emphasized
          ? formatExecutionPercent(totals.annualExecutionPercent)
          : renderExecutionBar(totals.annualExecutionPercent, isExpense)}
      </td>
      {canEditBudget && <td className="py-3 px-2.5" />}
    </tr>
  );

  const renderMonthlyRows = (rows: BudgetRowReport[], isExpense: boolean) =>
    rows.map((row) => {
      const m = row.months[selectedMonthIdx];
      const diff = m.executed - m.budgeted;
      return (
        <tr
          key={`m-${row.type}-${row.categoryId}`}
          className="hover:bg-slate-50/70 transition-colors"
        >
          <td className="py-2.5 px-4 font-medium text-slate-900 text-xs sm:text-sm">
            {row.label}
          </td>
          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs sm:text-sm text-slate-600 whitespace-nowrap">
            {formatMoney(m.budgeted)}
          </td>
          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
            {formatMoney(m.executed)}
          </td>
          <td
            className={`py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${
              isExpense
                ? diff > 0
                  ? 'text-rose-700'
                  : 'text-emerald-700'
                : diff >= 0
                ? 'text-emerald-700'
                : 'text-amber-700'
            }`}
          >
            {diff >= 0 ? '+' : ''}
            {formatMoney(diff)}
          </td>
          <td className="py-2.5 px-4 text-right whitespace-nowrap">
            {renderExecutionBar(m.executionPercent, isExpense)}
          </td>
        </tr>
      );
    });

  const renderMonthlySubtotal = (
    label: string,
    totals: BudgetSectionTotals,
    emphasized: boolean = false
  ) => {
    const m = totals.months[selectedMonthIdx];
    const diff = m.executed - m.budgeted;
    return (
      <tr
        className={
          emphasized
            ? 'bg-slate-900 text-white font-bold text-xs sm:text-sm'
            : 'bg-slate-100 text-slate-900 font-bold text-xs'
        }
      >
        <td className="py-3 px-4">{label}</td>
        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
          {formatMoney(m.budgeted)}
        </td>
        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
          {formatMoney(m.executed)}
        </td>
        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
          {diff >= 0 ? '+' : ''}
          {formatMoney(diff)}
        </td>
        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
          {formatExecutionPercent(m.executionPercent)}
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Controls Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <label
              htmlFor="budget-year-select"
              className="text-xs font-semibold text-slate-600 whitespace-nowrap"
            >
              Año Fiscal:
            </label>
            <select
              id="budget-year-select"
              value={selectedYear}
              onChange={(e) => handleSelectYear(Number(e.target.value))}
              className="px-3 py-1.5 text-sm font-mono tabular-nums font-bold border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              {yearOptions.map((y) => {
                const b = savedBudgetsByYear.get(y);
                const suffix = b
                  ? b.isFrozen
                    ? ' · Congelado'
                    : ' · Guardado'
                  : ' · Sin configurar';
                return (
                  <option key={y} value={y}>
                    {y}
                    {suffix}
                  </option>
                );
              })}
            </select>
          </div>

          {isLockedView ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 text-amber-300 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              <span>Guardado y Congelado</span>
            </span>
          ) : isEditingLockedBudget ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100 text-amber-950 border border-amber-300 text-xs font-semibold">
              <PencilLine className="w-3.5 h-3.5 text-amber-700" />
              <span>Edición temporal (corrección)</span>
            </span>
          ) : isEstablishingNewYear ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-semibold">
              <FilePlus2 className="w-3.5 h-3.5 text-emerald-700" />
              <span>Estableciendo presupuesto {selectedYear}</span>
            </span>
          ) : isUnconfiguredYear ? (
            <span className="text-xs font-medium text-slate-500">
              Año sin presupuesto registrado · {currency}
            </span>
          ) : (
            <span className="text-xs font-medium text-slate-500">
              Solo lectura · {currency}
            </span>
          )}

          {savedYearsSorted.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Archive className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Histórico guardado: <strong className="text-slate-700">{savedYearsSorted.join(', ')}</strong>
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isUnconfiguredYear && (
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Excel</span>
            </button>
          )}

          {isLockedView && canAdmin && (
            <button
              type="button"
              onClick={handleOpenUnlockModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5 text-amber-700" />
              <span>Desbloquear Edición</span>
            </button>
          )}

          {canEditBudget && (
            <>
              <button
                type="button"
                onClick={onGoToSettings}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                <span>Categorías</span>
              </button>

              <button
                type="button"
                onClick={handleCancelEditing}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Cancelar</span>
              </button>

              <button
                type="button"
                onClick={handleSaveAndLock}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {isSaving
                    ? 'Guardando y congelando...'
                    : isEditingLockedBudget
                    ? 'Guardar Corrección y Congelar'
                    : 'Guardar y Congelar Presupuesto'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* STATE A: UNCONFIGURED FISCAL YEAR — EXPLICIT "ESTABLECER NUEVO PRESUPUESTO" SETUP */}
      {isUnconfiguredYear && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
                <Calendar className="w-3.5 h-3.5 text-amber-600" />
                <span>Inicio de Año Fiscal {selectedYear}</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900">
                Aún no se ha establecido el presupuesto del año {selectedYear}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Los presupuestos de años anteriores quedan guardados permanentemente en la base de datos como respaldo histórico de consulta. Cuando el comité financiero entregue las cifras aprobadas para{' '}
                <strong>{selectedYear}</strong>, regístralas aquí junto con el porcentaje único de proyección anual; al guardar, el presupuesto quedará congelado automáticamente.
              </p>
            </div>

            {savedYearsSorted.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 min-w-[230px] shrink-0 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Archive className="w-4 h-4 text-slate-500" />
                  <span>Años archivados en base de datos</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {savedYearsSorted.map((y) => (
                    <button
                      key={`hist-${y}`}
                      type="button"
                      onClick={() => applyYearSelection(y)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:border-slate-900 text-xs font-mono font-bold text-slate-800 transition-colors cursor-pointer"
                    >
                      <Lock className="w-3 h-3 text-amber-600" />
                      <span>{y}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {canAdmin ? (
            <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => handleStartNewBudget('blank')}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer shadow-xs"
              >
                <FilePlus2 className="w-4 h-4 text-amber-400" />
                <span>Establecer Nuevo Presupuesto {selectedYear}</span>
              </button>

              {previousYearBudget && (
                <>
                  <button
                    type="button"
                    onClick={() => handleStartNewBudget('projected')}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <TrendingUp className="w-4 h-4 text-indigo-600" />
                    <span>
                      Establecer desde proyección {previousYearBudget.year} (
                      {previousYearBudget.defaultProjectionPercent >= 0 ? '+' : ''}
                      {previousYearBudget.defaultProjectionPercent}%)
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStartNewBudget('copy')}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Copy className="w-4 h-4 text-slate-500" />
                    <span>Copiar montos base de {previousYearBudget.year}</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Solo un administrador (Tesorero Principal o Pastor) puede establecer y congelar el presupuesto del nuevo año fiscal {selectedYear}.
            </div>
          )}
        </div>
      )}

      {/* STATE B & C CONTENT */}
      {!isUnconfiguredYear && (
        <>
          {/* STATE B: CONFIGURATION & ANNUAL PROJECTION % STRIP (EDITABLE ONLY WHEN CREATING OR CORRECTING) */}
          {canEditBudget && (
            <div className="bg-amber-50/75 border border-amber-300 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-950 space-y-1">
                    <p className="font-bold text-sm text-amber-950">
                      {isEditingLockedBudget
                        ? `Modo Corrección Administrativa · Presupuesto ${selectedYear}`
                        : `Registro del Presupuesto Anual ${selectedYear}`}
                    </p>
                    {isEditingLockedBudget && activeEditReason && (
                      <p className="text-amber-900">
                        <strong>Motivo registrado:</strong> {activeEditReason}
                      </p>
                    )}
                    <p className="text-amber-900">
                      {pendingChanges.totalChanges > 0 ? (
                        <>
                          Cambios en borrador:{' '}
                          {[
                            pendingChanges.addedConceptIds.length > 0 &&
                              `${pendingChanges.addedConceptIds.length} concepto(s) nuevo(s)`,
                            pendingChanges.removedConceptIds.length > 0 &&
                              `${pendingChanges.removedConceptIds.length} concepto(s) eliminado(s)`,
                            pendingChanges.restoredConceptIds.length > 0 &&
                              `${pendingChanges.restoredConceptIds.length} concepto(s) restaurado(s)`,
                            pendingChanges.modifiedAmountIds.length > 0 &&
                              `${pendingChanges.modifiedAmountIds.length} monto(s) modificado(s)`,
                            pendingChanges.projectionPercentChanged && '% de proyección anual modificado',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          .{' '}
                        </>
                      ) : null}
                      Al hacer clic en <strong>Guardar y Congelar Presupuesto</strong>, los montos, los nuevos conceptos y el porcentaje de proyección quedarán guardados y bloqueados contra edición accidental.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-amber-200/80">
                <div>
                  <label
                    htmlFor="budget-projection-percent"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    % Único de Proyección Anual ({selectedYear} → {selectedYear + 1})
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative w-36">
                      <input
                        id="budget-projection-percent"
                        type="number"
                        inputMode="decimal"
                        min="-100"
                        max="500"
                        step="0.5"
                        value={projectionInput}
                        onChange={(e) => handleProjectionPercentChange(e.target.value)}
                        className="w-full pl-3 pr-8 py-2 text-right text-sm font-mono tabular-nums font-bold border border-amber-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                        %
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-600 leading-snug">
                      Se aplica a todo el año. La cuota proyectada mensual se calcula como{' '}
                      <strong>Proyección Anual ÷ 12</strong>.
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="budget-approval-ref"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Acta / Referencia del Comité Financiero o Junta (opcional)
                  </label>
                  <input
                    id="budget-approval-ref"
                    type="text"
                    maxLength={200}
                    value={approvalRefInput}
                    onChange={(e) => {
                      setApprovalRefInput(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder={`Ej: Acta Junta Directiva #01-${selectedYear}`}
                    className="w-full px-3 py-2 text-sm border border-amber-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STATE C: LOCKED / FROZEN BUDGET BANNER */}
          {isLockedView && (
            <div
              role="status"
              className="bg-slate-900 text-white rounded-xl border border-slate-800 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-400/30 shrink-0 mt-0.5">
                  <ShieldCheck className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-white">
                      Presupuesto {selectedYear} Guardado y Congelado
                    </h2>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
                      Proyección anual: {pctBadgeText} (÷12)
                    </span>
                    {frozenMeta.revisionCount && frozenMeta.revisionCount > 1 && (
                      <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                        Rev. #{frozenMeta.revisionCount}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 mt-1">
                    Todos los montos fijos, conceptos y el porcentaje de proyección anual están bloqueados en modo solo lectura. La ejecución real se sigue calculando automáticamente desde caja y bancos.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-amber-200/90">
                    {frozenMeta.frozenBy && (
                      <span>
                        Registrado por: <strong className="text-white">{frozenMeta.frozenBy}</strong>
                      </span>
                    )}
                    {frozenMeta.frozenAt && (
                      <span>
                        Fecha: <strong className="text-white">{formatDateTime(frozenMeta.frozenAt)}</strong>
                      </span>
                    )}
                    {frozenMeta.approvalReference && (
                      <span>
                        Referencia: <strong className="text-white">{frozenMeta.approvalReference}</strong>
                      </span>
                    )}
                  </div>
                  {frozenMeta.lastEditReason && (
                    <div className="mt-2 pt-2 border-t border-slate-800 text-[11px] text-slate-300">
                      <span className="text-amber-300 font-semibold">Última corrección auditada:</span>{' '}
                      "{frozenMeta.lastEditReason}"
                      {frozenMeta.lastEditedBy ? ` — ${frozenMeta.lastEditedBy}` : ''}
                      {frozenMeta.lastEditedAt ? ` (${formatDateTime(frozenMeta.lastEditedAt)})` : ''}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-center">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-amber-300">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Edición bloqueada</span>
                </span>
                {canAdmin && (
                  <button
                    type="button"
                    onClick={handleOpenUnlockModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Desbloqueo de máxima seguridad</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Ingresos {selectedYear} · Ejecutado
                </span>
                <ArrowUpRight className="w-4 h-4 text-emerald-600 shrink-0" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 tracking-tight">
                  {formatMoney(report.incomeTotals.totalExecutedYtd)}
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  Anual:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {formatMoney(report.incomeTotals.annualBudget)}
                  </span>
                  {' · '}
                  <span className="font-mono tabular-nums font-bold text-emerald-700">
                    {formatExecutionPercent(report.incomeTotals.annualExecutionPercent)}
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Egresos {selectedYear} · Ejecutado
                </span>
                <ArrowDownRight className="w-4 h-4 text-rose-600 shrink-0" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 tracking-tight">
                  {formatMoney(report.expenseTotals.totalExecutedYtd)}
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  Anual:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {formatMoney(report.expenseTotals.annualBudget)}
                  </span>
                  {' · '}
                  <span className="font-mono tabular-nums font-bold text-rose-700">
                    {formatExecutionPercent(report.expenseTotals.annualExecutionPercent)}
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-indigo-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-indigo-700">
                  Proyección {report.nextYear} ({pctBadgeText} · ÷12)
                </span>
                <TrendingUp className="w-4 h-4 text-indigo-600 shrink-0" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-extrabold font-mono tabular-nums text-indigo-900 tracking-tight">
                  {formatMoney(report.incomeTotals.projectedMonthly)}
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  Ing. anual proy.:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {formatMoney(report.incomeTotals.projectedNextYear)}
                  </span>
                  {' · '}Egr. ÷12:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {formatMoney(report.expenseTotals.projectedMonthly)}
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Balance Neto {selectedYear}
                </span>
                <Wallet className="w-4 h-4 text-slate-700 shrink-0" />
              </div>
              <div className="mt-3">
                <div
                  className={`text-2xl font-extrabold font-mono tabular-nums tracking-tight ${
                    report.netExecutedYtd >= 0 ? 'text-slate-900' : 'text-rose-700'
                  }`}
                >
                  {formatMoney(report.netExecutedYtd)}
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  Presup.:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {formatMoney(report.netAnnualBudget)}
                  </span>
                  {' · '}÷12:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {formatMoney(report.netAnnualBudget / 12)}
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* Sub-view Switcher */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg text-xs self-start overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setSubView('annual')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subView === 'annual'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>{canEditBudget ? 'Plan Anual y Edición' : 'Plan Anual (Congelado)'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSubView('monthly')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subView === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Ejecución por Mes</span>
              </button>
              <button
                type="button"
                onClick={() => setSubView('matrix')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subView === 'matrix'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Matriz 12 Meses</span>
              </button>
            </div>

            {subView === 'monthly' && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="budget-month-select"
                  className="text-xs font-semibold text-slate-600"
                >
                  Mes a revisar:
                </label>
                <select
                  id="budget-month-select"
                  value={selectedMonthIdx}
                  onChange={(e) => setSelectedMonthIdx(Number(e.target.value))}
                  className="px-3 py-1.5 text-xs sm:text-sm font-semibold border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  {MONTH_NAMES_ES.map((mName, idx) => (
                    <option key={mName} value={idx}>
                      {mName} {selectedYear}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* VIEW 1: ANNUAL BUDGET PLAN, PROJECTION ÷ 12 & YTD EXECUTION */}
          {subView === 'annual' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Presupuesto {selectedYear} · Plan Anual y Proyección ({pctBadgeText} · ÷12)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {canEditBudget
                      ? 'Ingresa los montos anuales fijos y ajusta el porcentaje único de proyección. Al guardar, la tabla quedará bloqueada automáticamente.'
                      : 'Vista congelada de solo lectura. La proyección mensual corresponde a la proyección anual dividida entre 12.'}
                  </p>
                </div>
                {hasUnsavedChanges && canEditBudget && (
                  <span className="text-xs font-semibold text-amber-700 whitespace-nowrap">
                    Cambios pendientes · Requiere guardar y congelar
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                      <th className="py-3 px-4 min-w-[200px]">Concepto</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">
                        Anual {selectedYear}
                      </th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">
                        Mensual {selectedYear} (÷12)
                      </th>
                      <th className="py-3 px-3 text-right whitespace-nowrap text-indigo-700 bg-indigo-50/50">
                        Proy. {report.nextYear} ({pctBadgeText})
                      </th>
                      <th className="py-3 px-3 text-right whitespace-nowrap text-indigo-700 bg-indigo-50/50">
                        Proy. Mensual (÷12)
                      </th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">
                        Ejecutado {selectedYear}
                      </th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">% Ejec.</th>
                      {canEditBudget && (
                        <th className="py-3 px-2.5 text-center whitespace-nowrap w-12">Quitar</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {/* INGRESOS */}
                    <tr className="bg-emerald-50/70">
                      <td colSpan={annualColCount} className="py-2 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-900">
                            Ingresos (Meta de recaudo anual, mensual y proyección)
                          </span>
                          {canEditBudget && (
                            <button
                              type="button"
                              onClick={() => handleOpenCreateConcept('income')}
                              aria-label="Agregar concepto de ingreso"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-emerald-100/70 border border-emerald-300 text-emerald-900 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Nuevo concepto</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {renderInlineCreatorRow('income', 'Ej: Ofrenda de Misión Internacional')}
                    {report.incomeRows.length > 0 ? (
                      renderAnnualEditableRows(report.incomeRows, false)
                    ) : (
                      <tr>
                        <td colSpan={annualColCount} className="py-3 px-4 text-xs text-slate-400">
                          Sin conceptos de ingreso activos en este presupuesto.
                        </td>
                      </tr>
                    )}
                    {renderAnnualSubtotalRow('Total Ingresos', report.incomeTotals, false, true)}

                    {/* EGRESOS - GASTOS DE PERSONAL */}
                    <tr className="bg-slate-100/70">
                      <td colSpan={annualColCount} className="py-2 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800">
                            Egresos · Gastos de Personal
                          </span>
                          {canEditBudget && (
                            <button
                              type="button"
                              onClick={() => handleOpenCreateConcept('personal')}
                              aria-label="Agregar concepto de gasto de personal"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-slate-200/70 border border-slate-300 text-slate-800 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Nuevo concepto</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {renderInlineCreatorRow('personal', 'Ej: Auxilio Pastor Juvenil')}
                    {report.personalExpenseRows.length > 0 ? (
                      renderAnnualEditableRows(report.personalExpenseRows, true)
                    ) : (
                      <tr>
                        <td colSpan={annualColCount} className="py-3 px-4 text-xs text-slate-400">
                          Sin conceptos clasificados en Gastos de Personal.
                        </td>
                      </tr>
                    )}
                    {renderAnnualSubtotalRow(
                      'Total Gastos de Personal',
                      report.personalExpenseTotals,
                      true
                    )}

                    {/* EGRESOS - APORTE SEDE DENOMINACIONAL (AUTO-CALCULADO, NO EDITABLE) */}
                    {report.denominationalExpenseRow && (
                      <>
                        <tr className="bg-amber-50/80 border-t border-amber-200/80">
                          <td colSpan={annualColCount} className="py-2 px-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-950">
                                <Landmark className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                <span>
                                  Egresos · Obligación Denominacional (Cálculo Automático ·{' '}
                                  {report.denominationalPercentage}%)
                                </span>
                              </span>
                              <span className="text-[11px] font-medium text-amber-800">
                                No editable · Se recalcula automáticamente al ingresar ingresos
                              </span>
                            </div>
                          </td>
                        </tr>
                        <tr className="bg-amber-50/35">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 text-xs sm:text-sm flex flex-wrap items-center gap-1.5">
                              <span>{report.denominationalExpenseRow.label}</span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                                <Lock className="w-2.5 h-2.5" />
                                <span>Auto {report.denominationalPercentage}%</span>
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {report.denominationalPercentage}% sobre Diezmos + Ofrendas Generales
                              {' · '}Base anual:{' '}
                              <span className="font-mono tabular-nums font-semibold text-slate-700">
                                {formatMoney(report.denominationalBaseAnnual)}
                              </span>
                            </p>
                          </td>

                          <td className="py-2.5 px-3 text-right">
                            {canEditBudget ? (
                              <div
                                title={`Valor calculado automáticamente (${report.denominationalPercentage}% de Diezmos + Ofrendas Generales)`}
                                className="inline-flex items-center justify-end gap-1.5 w-32 sm:w-36 px-2.5 py-1.5 rounded-lg bg-amber-100/75 border border-amber-300/80 font-mono tabular-nums text-xs sm:text-sm font-bold text-amber-950 select-none"
                              >
                                <Lock className="w-3 h-3 text-amber-700 shrink-0" />
                                <span>
                                  {formatMoney(report.denominationalExpenseRow.annualBudget)}
                                </span>
                              </div>
                            ) : (
                              <span className="font-mono tabular-nums text-xs sm:text-sm font-bold text-amber-950 whitespace-nowrap">
                                {formatMoney(report.denominationalExpenseRow.annualBudget)}
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm font-medium text-slate-800 whitespace-nowrap">
                            {formatMoney(report.denominationalExpenseRow.monthlyBudget)}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm text-indigo-900 bg-indigo-50/30 whitespace-nowrap">
                            {formatMoney(report.denominationalExpenseRow.projectedNextYear)}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-indigo-800 bg-indigo-50/30 whitespace-nowrap">
                            {formatMoney(report.denominationalExpenseRow.projectedMonthly)}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900 whitespace-nowrap">
                            {formatMoney(report.denominationalExpenseRow.totalExecutedYtd)}
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {renderExecutionBar(
                              report.denominationalExpenseRow.annualExecutionPercent,
                              true
                            )}
                          </td>

                          {canEditBudget && (
                            <td className="py-2.5 px-2.5 text-center">
                              <span
                                title="Rubro obligatorio calculado automáticamente según ingresos"
                                className="inline-flex items-center justify-center p-1.5 text-amber-700/70"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </span>
                            </td>
                          )}
                        </tr>
                      </>
                    )}

                    {/* EGRESOS - GASTOS GENERALES */}
                    <tr className="bg-slate-100/70">
                      <td colSpan={annualColCount} className="py-2 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800">
                            Egresos · Gastos Generales
                          </span>
                          {canEditBudget && (
                            <button
                              type="button"
                              onClick={() => handleOpenCreateConcept('general')}
                              aria-label="Agregar concepto de gasto general"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-slate-200/70 border border-slate-300 text-slate-800 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Nuevo concepto</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {renderInlineCreatorRow('general', 'Ej: Mantenimiento Audiovisual')}
                    {report.generalExpenseRows.length > 0 ? (
                      renderAnnualEditableRows(report.generalExpenseRows, true)
                    ) : (
                      <tr>
                        <td colSpan={annualColCount} className="py-3 px-4 text-xs text-slate-400">
                          Sin conceptos clasificados en Gastos Generales.
                        </td>
                      </tr>
                    )}
                    {renderAnnualSubtotalRow(
                      'Total Gastos Generales',
                      report.generalExpenseTotals,
                      true
                    )}
                    {renderAnnualSubtotalRow('Total Egresos', report.expenseTotals, true, true)}

                    {/* NET SURPLUS / DEFICIT */}
                    <tr className="bg-amber-50/80 font-bold text-xs sm:text-sm text-slate-900 border-t-2 border-slate-300">
                      <td className="py-3.5 px-4">Balance Neto (Ingresos − Egresos)</td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatMoney(report.netAnnualBudget)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatMoney(report.netAnnualBudget / 12)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-indigo-900 whitespace-nowrap">
                        {formatMoney(report.netProjectedNextYear)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-indigo-800 whitespace-nowrap">
                        {formatMoney(report.netProjectedMonthly)}
                      </td>
                      <td
                        className={`py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          report.netExecutedYtd >= 0 ? 'text-emerald-800' : 'text-rose-700'
                        }`}
                      >
                        {formatMoney(report.netExecutedYtd)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-500">
                        —
                      </td>
                      {canEditBudget && <td className="py-3.5 px-2.5" />}
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Removed concepts recovery panel (visible only while draft is editable) */}
              {canEditBudget && report.removedConcepts.length > 0 && (
                <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Conceptos quitados del presupuesto {selectedYear} (
                      {report.removedConcepts.length})
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Los movimientos registrados en caja no se eliminan.
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {report.removedConcepts.map((item) => (
                      <button
                        key={`removed-${item.type}-${item.categoryId}`}
                        type="button"
                        onClick={() => handleRestoreConcept(item.categoryId, item.label)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-amber-50 hover:border-amber-300 text-xs text-slate-700 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3 text-slate-500" />
                        <span>Restaurar {item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VIEW 2: SINGLE-MONTH EXECUTION (MOBILE FRIENDLY) */}
          {subView === 'monthly' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">
                  Ejecución de {MONTH_NAMES_ES[selectedMonthIdx]} {selectedYear}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Comparativo entre la cuota mensual presupuestada (Anual ÷ 12) y los movimientos reales registrados en {MONTH_NAMES_ES[selectedMonthIdx]}.
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                      <th className="py-3 px-4">Concepto</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Presupuestado</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Ejecutado Real</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Diferencia</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">% Ejecución</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="bg-emerald-50/70">
                      <td colSpan={5} className="py-2 px-4 text-xs font-bold text-emerald-900">
                        Ingresos · {MONTH_NAMES_ES[selectedMonthIdx]}
                      </td>
                    </tr>
                    {renderMonthlyRows(report.incomeRows, false)}
                    {renderMonthlySubtotal('Total Ingresos del Mes', report.incomeTotals, true)}

                    <tr className="bg-slate-100/70">
                      <td colSpan={5} className="py-2 px-4 text-xs font-bold text-slate-800">
                        Egresos · Gastos de Personal
                      </td>
                    </tr>
                    {renderMonthlyRows(report.personalExpenseRows, true)}
                    {renderMonthlySubtotal('Subtotal Personal', report.personalExpenseTotals)}

                    {report.denominationalExpenseRow && (
                      <>
                        <tr className="bg-amber-50/80">
                          <td colSpan={5} className="py-2 px-4 text-xs font-bold text-amber-950">
                            Egresos · Obligación Denominacional (Automático ·{' '}
                            {report.denominationalPercentage}%)
                          </td>
                        </tr>
                        {(() => {
                          const row = report.denominationalExpenseRow;
                          const m = row.months[selectedMonthIdx];
                          const diff = m.executed - m.budgeted;
                          return (
                            <tr className="bg-amber-50/35">
                              <td className="py-2.5 px-4 font-semibold text-slate-900 text-xs sm:text-sm">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{row.label}</span>
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                                    Auto {report.denominationalPercentage}%
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-amber-950 whitespace-nowrap">
                                {formatMoney(m.budgeted)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                                {formatMoney(m.executed)}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${
                                  diff > 0 ? 'text-rose-700' : 'text-emerald-700'
                                }`}
                              >
                                {diff >= 0 ? '+' : ''}
                                {formatMoney(diff)}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                {renderExecutionBar(m.executionPercent, true)}
                              </td>
                            </tr>
                          );
                        })()}
                      </>
                    )}

                    <tr className="bg-slate-100/70">
                      <td colSpan={5} className="py-2 px-4 text-xs font-bold text-slate-800">
                        Egresos · Gastos Generales
                      </td>
                    </tr>
                    {renderMonthlyRows(report.generalExpenseRows, true)}
                    {renderMonthlySubtotal('Subtotal Generales', report.generalExpenseTotals)}
                    {renderMonthlySubtotal('Total Egresos del Mes', report.expenseTotals, true)}

                    <tr className="bg-amber-50/80 font-bold text-xs sm:text-sm text-slate-900">
                      <td className="py-3.5 px-4">
                        Saldo Neto de {MONTH_NAMES_ES[selectedMonthIdx]} (Ingresos − Egresos)
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatMoney(report.netMonthly[selectedMonthIdx].budgeted)}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                          report.netMonthly[selectedMonthIdx].executed >= 0
                            ? 'text-emerald-800'
                            : 'text-rose-700'
                        }`}
                      >
                        {formatMoney(report.netMonthly[selectedMonthIdx].executed)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatMoney(
                          report.netMonthly[selectedMonthIdx].executed -
                            report.netMonthly[selectedMonthIdx].budgeted
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-500">
                        —
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* VIEW 3: FULL 12-MONTH EXCEL-STYLE MATRIX */}
          {subView === 'matrix' && (
            <div className="bg-white rounded-xl border border-slate-200">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-t-xl">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Matriz Anual de Ejecución · 12 Meses ({selectedYear}) · Proyección {pctBadgeText} (÷12)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Usa la barra superior fija o salta directamente a cualquier mes sin bajar al final de la tabla.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold whitespace-nowrap self-start sm:self-auto cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar Hoja Excel</span>
                </button>
              </div>

              {/* Sticky Top Navigation + Always-Visible Horizontal Scrubber */}
              <div className="sticky top-16 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-2.5 space-y-2.5 shadow-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 mr-1 whitespace-nowrap">
                    Ir al mes:
                  </span>
                  {MONTH_SHORT_NAMES_ES.map((mShort, idx) => (
                    <button
                      key={`jump-${mShort}`}
                      type="button"
                      onClick={() => handleJumpToMatrixMonth(idx)}
                      className={`px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        activeMatrixMonth === idx
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-900 hover:text-white hover:border-slate-900 text-slate-700'
                      }`}
                    >
                      {mShort}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Desplazar matriz a la izquierda"
                    onClick={() => handleStepMatrixScroll(-340)}
                    disabled={matrixScrollLeft <= 0}
                    className="p-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    aria-label="Barra de desplazamiento horizontal de la matriz de 12 meses"
                    min={0}
                    max={Math.max(1, matrixMaxScroll)}
                    value={Math.min(matrixScrollLeft, Math.max(1, matrixMaxScroll))}
                    onChange={(e) => handleMatrixSliderChange(Number(e.target.value))}
                    className="flex-1 h-2 bg-slate-200 rounded-lg accent-slate-900 cursor-pointer"
                  />
                  <button
                    type="button"
                    aria-label="Desplazar matriz a la derecha"
                    onClick={() => handleStepMatrixScroll(340)}
                    disabled={matrixScrollLeft >= matrixMaxScroll}
                    className="p-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer shrink-0"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                    {MONTH_NAMES_ES[activeMatrixMonth]}
                  </span>
                </div>
              </div>

              <div
                ref={matrixTableScrollRef}
                onScroll={syncMatrixMetrics}
                className="overflow-x-auto rounded-b-xl"
              >
                <table className="w-max min-w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900 text-white border-b border-slate-800">
                      <th
                        rowSpan={2}
                        className="sticky left-0 z-10 bg-slate-900 py-2.5 px-3 min-w-[200px] border-r border-slate-700 font-bold"
                      >
                        Concepto
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-700"
                      >
                        Anual {selectedYear}
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-700"
                      >
                        Mensual (÷12)
                      </th>
                      {MONTH_SHORT_NAMES_ES.map((mShort, idx) => (
                        <th
                          key={mShort}
                          ref={(el) => {
                            matrixMonthHeaderRefs.current[idx] = el;
                          }}
                          colSpan={3}
                          className={`py-2 px-2 text-center font-bold border-r border-slate-700 ${
                            idx % 2 === 0 ? 'bg-slate-800' : 'bg-slate-900'
                          }`}
                        >
                          {MONTH_NAMES_ES[idx]}
                        </th>
                      ))}
                      <th rowSpan={2} className="py-2.5 px-3 text-right whitespace-nowrap bg-slate-800">
                        Total Ejec.
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-3 text-right whitespace-nowrap bg-slate-800 border-r border-slate-700"
                      >
                        % Año
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-3 text-right whitespace-nowrap bg-indigo-950 text-indigo-200 border-r border-indigo-900"
                      >
                        Proy. {report.nextYear} ({pctBadgeText})
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-3 text-right whitespace-nowrap bg-indigo-950 text-indigo-100"
                      >
                        Proy. ÷12
                      </th>
                    </tr>
                    <tr className="bg-slate-100 text-slate-600 border-b border-slate-200 text-[11px] font-semibold">
                      {MONTH_SHORT_NAMES_ES.map((mShort) => (
                        <React.Fragment key={`sub-${mShort}`}>
                          <th className="py-1.5 px-2 text-right whitespace-nowrap">Pres.</th>
                          <th className="py-1.5 px-2 text-right whitespace-nowrap">Ejec.</th>
                          <th className="py-1.5 px-2 text-right whitespace-nowrap border-r border-slate-200">
                            %
                          </th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[
                      {
                        header: 'INGRESOS',
                        rows: report.incomeRows,
                        totals: report.incomeTotals,
                        totalLabel: 'TOTAL INGRESOS',
                        showSubtotal: true,
                        highlight: false,
                      },
                      {
                        header: 'EGRESOS · GASTOS DE PERSONAL',
                        rows: report.personalExpenseRows,
                        totals: report.personalExpenseTotals,
                        totalLabel: 'SUBTOTAL PERSONAL',
                        showSubtotal: true,
                        highlight: false,
                      },
                      ...(report.denominationalExpenseRow
                        ? [
                            {
                              header: `EGRESOS · OBLIGACIÓN DENOMINACIONAL (AUTO ${report.denominationalPercentage}%)`,
                              rows: [report.denominationalExpenseRow],
                              totals: report.denominationalExpenseTotals,
                              totalLabel: '',
                              showSubtotal: false,
                              highlight: true,
                            },
                          ]
                        : []),
                      {
                        header: 'EGRESOS · GASTOS GENERALES',
                        rows: report.generalExpenseRows,
                        totals: report.generalExpenseTotals,
                        totalLabel: 'SUBTOTAL GENERALES',
                        showSubtotal: true,
                        highlight: false,
                      },
                    ].map((section) => (
                      <React.Fragment key={section.header}>
                        <tr className={section.highlight ? 'bg-amber-50/80' : 'bg-slate-50'}>
                          <td
                            colSpan={43}
                            className={`sticky left-0 py-2 px-3 font-bold ${
                              section.highlight ? 'text-amber-950' : 'text-slate-800'
                            }`}
                          >
                            {section.header}
                          </td>
                        </tr>
                        {section.rows.map((row) => (
                          <tr
                            key={`mx-${row.type}-${row.categoryId}`}
                            className={
                              section.highlight ? 'bg-amber-50/35' : 'hover:bg-slate-50/70'
                            }
                          >
                            <td
                              className={`sticky left-0 z-10 py-2 px-3 font-medium text-slate-900 border-r border-slate-200 whitespace-nowrap ${
                                section.highlight ? 'bg-amber-50/80 font-semibold' : 'bg-white'
                              }`}
                            >
                              {row.label}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100 whitespace-nowrap">
                              {formatMoney(row.annualBudget)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 border-r border-slate-200 whitespace-nowrap">
                              {formatMoney(row.monthlyBudget)}
                            </td>
                            {row.months.map((m) => (
                              <React.Fragment key={`${row.categoryId}-${m.monthIndex}`}>
                                <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                                  {formatMoney(m.budgeted)}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                  {m.executed > 0 ? formatMoney(m.executed) : '—'}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600 border-r border-slate-200 whitespace-nowrap">
                                  {formatExecutionPercent(m.executionPercent)}
                                </td>
                              </React.Fragment>
                            ))}
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900 bg-slate-50/60 whitespace-nowrap">
                              {formatMoney(row.totalExecutedYtd)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-800 bg-slate-50/60 border-r border-slate-200 whitespace-nowrap">
                              {formatExecutionPercent(row.annualExecutionPercent)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-indigo-900 bg-indigo-50/40 whitespace-nowrap">
                              {formatMoney(row.projectedNextYear)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-indigo-800 bg-indigo-50/40 whitespace-nowrap">
                              {formatMoney(row.projectedMonthly)}
                            </td>
                          </tr>
                        ))}
                        {section.showSubtotal && (
                          <tr className="bg-slate-100 font-bold text-slate-900">
                            <td className="sticky left-0 z-10 bg-slate-100 py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">
                              {section.totalLabel}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums border-r border-slate-200 whitespace-nowrap">
                              {formatMoney(section.totals.annualBudget)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums border-r border-slate-300 whitespace-nowrap">
                              {formatMoney(section.totals.monthlyBudget)}
                            </td>
                            {section.totals.months.map((m) => (
                              <React.Fragment key={`${section.totalLabel}-${m.monthIndex}`}>
                                <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatMoney(m.budgeted)}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatMoney(m.executed)}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono tabular-nums border-r border-slate-300 whitespace-nowrap">
                                  {formatExecutionPercent(m.executionPercent)}
                                </td>
                              </React.Fragment>
                            ))}
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {formatMoney(section.totals.totalExecutedYtd)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums border-r border-slate-300 whitespace-nowrap">
                              {formatExecutionPercent(section.totals.annualExecutionPercent)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-indigo-900 whitespace-nowrap">
                              {formatMoney(section.totals.projectedNextYear)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-indigo-800 whitespace-nowrap">
                              {formatMoney(section.totals.projectedMonthly)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}

                    {/* TOTAL EGRESOS */}
                    <tr className="bg-slate-900 text-white font-bold">
                      <td className="sticky left-0 z-10 bg-slate-900 py-2.5 px-3 border-r border-slate-700 whitespace-nowrap">
                        TOTAL EGRESOS
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums border-r border-slate-700 whitespace-nowrap">
                        {formatMoney(report.expenseTotals.annualBudget)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums border-r border-slate-700 whitespace-nowrap">
                        {formatMoney(report.expenseTotals.monthlyBudget)}
                      </td>
                      {report.expenseTotals.months.map((m) => (
                        <React.Fragment key={`tot-exp-${m.monthIndex}`}>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatMoney(m.budgeted)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatMoney(m.executed)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums border-r border-slate-700 whitespace-nowrap">
                            {formatExecutionPercent(m.executionPercent)}
                          </td>
                        </React.Fragment>
                      ))}
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatMoney(report.expenseTotals.totalExecutedYtd)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums border-r border-slate-700 whitespace-nowrap">
                        {formatExecutionPercent(report.expenseTotals.annualExecutionPercent)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-indigo-200 whitespace-nowrap">
                        {formatMoney(report.expenseTotals.projectedNextYear)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-indigo-100 whitespace-nowrap">
                        {formatMoney(report.expenseTotals.projectedMonthly)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* HIGH-SECURITY UNLOCK CONFIRMATION MODAL (ONE-CLICK IN TEST MODE, READY FOR 2ND PASSWORD / 2FA IN PRODUCTION) */}
      {isUnlockModalOpen && canAdmin && isLockedView && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-budget-modal-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <h2 id="unlock-budget-modal-title" className="text-base font-bold">
                    Desbloqueo de Máxima Seguridad · {selectedYear}
                  </h2>
                  <p className="text-[11px] text-amber-300/90 font-medium">
                    Protección de presupuesto aprobado y congelado
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsUnlockModalOpen(false)}
                aria-label="Cerrar ventana"
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmUnlockForEdit} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <p className="text-sm font-bold text-slate-900">
                  ¿Estás seguro de que deseas desbloquear la edición del presupuesto {selectedYear}?
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Al desbloquearlo podrás ajustar montos, conceptos y el porcentaje de proyección anual. Cuando guardes los cambios, el presupuesto volverá a quedar bloqueado automáticamente.
                </p>
              </div>

              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed">
                <KeyRound className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <p>
                  {isSandboxMode ? (
                    <>
                      <strong>Modo prueba activo:</strong> puedes desbloquear la edición con un solo clic tras esta confirmación. En <strong>producción</strong>, este acceso se registrará en la bitácora oficial de auditoría.
                    </>
                  ) : (
                    <>
                      <strong>Entorno de Producción:</strong> esta corrección quedará registrada de forma permanente en la <strong>Bitácora de Auditoría</strong> con fecha, hora y usuario responsable. Al guardar, el presupuesto volverá a quedar congelado automáticamente.
                    </>
                  )}
                </p>
              </div>

              <div>
                <label
                  htmlFor="budget-edit-reason"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Nota o motivo de auditoría {isSandboxMode ? '(opcional en modo prueba)' : '(obligatorio en producción)'}
                </label>
                <input
                  id="budget-edit-reason"
                  type="text"
                  maxLength={400}
                  value={unlockReasonInput}
                  onChange={(e) => {
                    setUnlockReasonInput(e.target.value);
                    if (unlockError) setUnlockError('');
                  }}
                  placeholder="Ej: Ajuste de prueba o corrección de digitación (opcional)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                {unlockError && (
                  <p className="mt-1.5 text-xs font-semibold text-rose-700" role="alert">
                    {unlockError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsUnlockModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  No, mantener bloqueado
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Sí, desbloquear edición</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Concept Deletion Confirmation Modal (Ingresos & Egresos) */}
      {conceptPendingDelete && canEditBudget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-budget-concept-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-rose-950 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Trash2 className="w-4 h-4 text-rose-300 shrink-0" />
                <h2 id="delete-budget-concept-title" className="text-sm font-bold">
                  Confirmar eliminación de concepto
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConceptPendingDelete(null)}
                aria-label="Cerrar confirmación de eliminación"
                className="p-1 rounded-lg text-rose-200 hover:text-white hover:bg-rose-900 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700">
                ¿Deseas quitar el concepto de{' '}
                <strong className="text-slate-900">
                  {conceptPendingDelete.type === 'income'
                    ? 'Ingreso'
                    : conceptPendingDelete.group === 'personal'
                    ? 'Gasto de Personal'
                    : 'Gasto General'}
                </strong>{' '}
                llamado{' '}
                <strong className="text-slate-900">"{conceptPendingDelete.label}"</strong> del
                presupuesto {selectedYear}?
              </p>

              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                <div>
                  <div className="text-slate-500 font-medium">Presupuestado {selectedYear}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatMoney(conceptPendingDelete.annualBudget)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-medium">Ejecutado en Caja</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatMoney(conceptPendingDelete.totalExecutedYtd)}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p>
                  {conceptPendingDelete.totalExecutedYtd > 0
                    ? 'Los movimientos históricos en caja no se eliminarán. '
                    : ''}
                  Esta eliminación se aplicará en el borrador y{' '}
                  <strong>exigirá guardar y congelar el presupuesto completo</strong> para quedar registrada definitivamente.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setConceptPendingDelete(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRemoveConcept}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Sí, quitar concepto</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Guard Modal on Fiscal Year Switch */}
      {pendingYearSwitch !== null && canEditBudget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-year-switch-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <h2 id="unsaved-year-switch-title" className="text-sm font-bold">
                  Cambios sin guardar en {selectedYear}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPendingYearSwitch(null)}
                aria-label="Cerrar aviso"
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700">
                Tienes cambios pendientes en el presupuesto de <strong>{selectedYear}</strong>. Para no perder la actualización de la tabla, guarda y congela el presupuesto antes de cambiar al año{' '}
                <strong>{pendingYearSwitch}</strong>.
              </p>

              <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPendingYearSwitch(null)}
                  disabled={isSaving}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Seguir editando
                </button>
                <button
                  type="button"
                  onClick={() => applyYearSelection(pendingYearSwitch)}
                  disabled={isSaving}
                  className="px-3.5 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Descartar y cambiar
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    const targetYear = pendingYearSwitch;
                    const ok = await handleSaveAndLock();
                    if (ok && targetYear !== null) {
                      applyYearSelection(targetYear);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>Guardar y cambiar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
