import React, { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth } from './firebase/config';
import { AppShell, NavTabId } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { IncomesView } from './components/IncomesView';
import { ExpensesView } from './components/ExpensesView';
import { ObligationsView } from './components/ObligationsView';
import { ConsolidatedLedgerView } from './components/ConsolidatedLedgerView';
import { ActasView } from './components/ActasView';
import { TransactionModal } from './components/TransactionModal';
import { BatchIncomeModal } from './components/BatchIncomeModal';
import { TransferModal } from './components/TransferModal';
import { ObligationModal } from './components/ObligationModal';
import { PayObligationModal, PayObligationPayload } from './components/PayObligationModal';
import { ObligationAlarmBanner } from './components/ObligationAlarmBanner';
import { CashCountModal } from './components/CashCountModal';
import { ReceiptPrintModal } from './components/ReceiptPrintModal';
import { AuthGateModal } from './components/AuthGateModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { VoidReasonModal } from './components/VoidReasonModal';
import {
  ConfirmDialog,
  ConfirmDialogOptions,
  ToastContainer,
  ToastItem,
  ToastVariant,
} from './components/FeedbackUI';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  Transaction,
  ActaConteo,
  Member,
  ChurchConfig,
  AppUserSession,
  Obligation,
  AnnualBudget,
  CategoryDefinition,
  CashBankReconciliation,
  AuthorizedUser,
  AuditLogEntry,
  AuditActionType,
  UserRoleId,
} from './types/treasury';
import {
  AppEnvironmentMode,
  getSavedAppMode,
  setSavedAppMode,
} from './utils/appMode';
import {
  buildBackupFilename,
  buildBackupPayload,
  downloadBackupJson,
  saveLastBackupIso,
} from './utils/backupExport';
import {
  MOBILE_VIEWPORT_MAX_WIDTH,
  MobileQuickModePreference,
  getSavedMobileQuickModePreference,
  setSavedMobileQuickModePreference,
  shouldShowMobileQuickMode,
} from './utils/mobileQuickMode';
import { MobileQuickHome } from './components/MobileQuickHome';
import {
  SandboxState,
  allocateSandboxReceiptNumbers,
  buildSandboxAuditEntry,
  createSandboxSession,
  getSavedSandboxRole,
  loadSandboxState,
  resetSandboxState,
  saveSandboxState,
  setSavedSandboxRole,
} from './utils/sandboxData';
import { resolveCategoriesCatalog } from './utils/categoriesCatalog';
import { DEFAULT_CHURCH_CONFIG } from './utils/constants';
import {
  clearAllLocalCaches,
  initializeDatabaseIfEmpty,
  fetchAuthorizedUser,
  subscribeToAuthorizedUsers,
  saveAuthorizedUserWithAudit,
  deleteAuthorizedUserWithAudit,
  subscribeToAuditLogs,
  allocateAtomicReceiptNumbers,
  subscribeToTransactions,
  subscribeToActas,
  subscribeToMembers,
  subscribeToChurchConfig,
  saveTransactionWithAudit,
  saveTransactionsBatchWithAudit,
  voidTransactionAtomic,
  saveActaWithTransactionsAndAudit,
  voidActaConteoAtomic,
  payObligationAtomic,
  voidReconciliationAtomic,
  saveMemberWithAudit,
  saveMembersBatchWithAudit,
  deleteMemberWithAudit,
  saveChurchConfigWithAudit,
  subscribeToObligations,
  saveObligationWithAudit,
  deleteObligationWithAudit,
  subscribeToBudgets,
  saveBudgetWithAudit,
  subscribeToReconciliations,
  saveReconciliationWithAudit,
  OfflineReadOnlyError,
  ObligationAlreadyPaidError,
} from './services/treasuryService';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { exportDenominationalExcel } from './utils/excelExport';
import { getLocalMonthString } from './utils/treasuryCalculations';
import {
  buildObligationPaymentTxId,
  buildRevertedObligationForVoidedTx,
  countVoidedPaymentsForObligationPeriod,
  evaluateObligation,
  hasActivePaymentForObligationPeriod,
  summarizeObligations,
} from './utils/obligationsLogic';
import { unlockAudioContext } from './utils/alarmAudio';
import {
  canAdministerTreasury,
  canApprovePendingTransaction,
  canWriteTreasury,
  isActiveReconciliation,
  isActiveTransaction,
  isDateInClosedPeriod,
  isReadOnlyRole,
  resolveAuthorizedSession,
  serializeTransactionAuditSnapshot,
} from './utils/auditAndAuth';

// Lazy-load secondary / heavy modules to keep initial bundle lean
const BudgetView = lazy(() =>
  import('./components/BudgetView').then((m) => ({ default: m.BudgetView }))
);
const ReconciliationView = lazy(() =>
  import('./components/ReconciliationView').then((m) => ({ default: m.ReconciliationView }))
);
const MembersView = lazy(() =>
  import('./components/MembersView').then((m) => ({ default: m.MembersView }))
);
const DenominationalReportView = lazy(() =>
  import('./components/DenominationalReportView').then((m) => ({
    default: m.DenominationalReportView,
  }))
);
const UserManualView = lazy(() =>
  import('./components/UserManualView').then((m) => ({ default: m.UserManualView }))
);
const UsersManagementView = lazy(() =>
  import('./components/UsersManagementView').then((m) => ({ default: m.UsersManagementView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);

type AuthGateState =
  | 'loading'
  | 'unauthenticated'
  | 'needs_verification'
  | 'unauthorized'
  | 'authenticated';

type VoidTarget =
  | { kind: 'transaction'; tx: Transaction }
  | { kind: 'acta'; acta: ActaConteo; linkedTxs: Transaction[] }
  | { kind: 'reconciliation'; rec: CashBankReconciliation };

export default function App() {
  // Environment Mode (Production = real Firebase Firestore | Sandbox = isolated local test state)
  const [appMode, setAppMode] = useState<AppEnvironmentMode>(() => getSavedAppMode());
  const isSandbox = appMode === 'sandbox';
  const [quickModePref, setQuickModePref] = useState<MobileQuickModePreference>(() =>
    getSavedMobileQuickModePreference()
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_VIEWPORT_MAX_WIDTH : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${MOBILE_VIEWPORT_MAX_WIDTH}px)`);
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const appModeRef = useRef<AppEnvironmentMode>(appMode);
  useEffect(() => {
    appModeRef.current = appMode;
  }, [appMode]);
  const [sandboxRoleId, setSandboxRoleId] = useState<UserRoleId>(
    () => getSavedSandboxRole() || 'tesorero'
  );
  const sandboxStateRef = useRef<SandboxState | null>(null);

  // Authentication & Authorization Gate State (ZERO church data loaded before auth in Production)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authState, setAuthState] = useState<AuthGateState>(() =>
    getSavedAppMode() === 'sandbox' ? 'authenticated' : 'loading'
  );
  const [session, setSession] = useState<AppUserSession | null>(() =>
    getSavedAppMode() === 'sandbox'
      ? createSandboxSession(getSavedSandboxRole() || 'tesorero')
      : null
  );

  // Live Treasury Data (only hydrated after authenticated & authorized, or from Sandbox seed)
  const [config, setConfig] = useState<ChurchConfig>(DEFAULT_CHURCH_CONFIG);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [actas, setActas] = useState<ActaConteo[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [budgets, setBudgets] = useState<AnnualBudget[]>([]);
  const [reconciliations, setReconciliations] = useState<CashBankReconciliation[]>([]);
  const [authorizedUsers, setAuthorizedUsers] = useState<AuthorizedUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(() => getSavedAppMode() !== 'sandbox');

  const applySandboxState = useCallback((next: SandboxState) => {
    sandboxStateRef.current = next;
    setConfig(next.config);
    setTransactions(next.transactions);
    setActas(next.actas);
    setMembers(next.members);
    setObligations(next.obligations);
    setBudgets(next.budgets);
    setReconciliations(next.reconciliations);
    setAuthorizedUsers(next.authorizedUsers);
    setAuditLogs(next.auditLogs);
    setIsLoading(false);
  }, []);

  const commitSandbox = useCallback(
    (
      updater: (prev: SandboxState) => SandboxState,
      auditInput?: {
        action: AuditActionType;
        entityType: AuditLogEntry['entityType'];
        entityId: string;
        summary: string;
        reason?: string;
        beforeData?: string;
        afterData?: string;
        session: AppUserSession;
      }
    ): SandboxState => {
      const base = sandboxStateRef.current || loadSandboxState();
      let next = updater(base);
      if (auditInput) {
        const entry = buildSandboxAuditEntry(auditInput);
        next = {
          ...next,
          auditLogs: [entry, ...next.auditLogs].slice(0, 150),
        };
      }
      saveSandboxState(next);
      applySandboxState(next);
      return next;
    },
    [applySandboxState]
  );

  // Toast Notifications
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notify = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Accessible Confirmation Dialog
  const [confirmOptions, setConfirmOptions] = useState<ConfirmDialogOptions | null>(null);
  const [confirmChecked, setConfirmChecked] = useState<boolean>(false);
  const confirmActionRef = useRef<((checked: boolean) => Promise<void> | void) | null>(null);

  const openConfirm = useCallback(
    (
      options: ConfirmDialogOptions,
      onConfirm: (checked: boolean) => Promise<void> | void
    ) => {
      setConfirmOptions(options);
      setConfirmChecked(Boolean(options.defaultChecked));
      confirmActionRef.current = onConfirm;
    },
    []
  );

  const handleConfirmAccept = useCallback(async () => {
    const fn = confirmActionRef.current;
    const isChecked = confirmChecked;
    setConfirmOptions(null);
    confirmActionRef.current = null;
    if (fn) {
      await fn(isChecked);
    }
  }, [confirmChecked]);

  const handleConfirmCancel = useCallback(() => {
    setConfirmOptions(null);
    confirmActionRef.current = null;
  }, []);

  // Soft-Void Modal Target
  const [voidTarget, setVoidTarget] = useState<VoidTarget | null>(null);

  // Password modal state
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);

  // Active View Tab, Offline Read-Only Policy & Role Governance
  const isOnline = useOnlineStatus();
  const isOfflineReadOnly = !isOnline;
  const [activeTab, setActiveTab] = useState<NavTabId>('dashboard');
  const [hasUnsavedBudgetChanges, setHasUnsavedBudgetChanges] = useState(false);
  const canAdmin = canAdministerTreasury(session);
  const canWrite = canWriteTreasury(session) && (isSandbox || !isOfflineReadOnly);
  const isRevisor = isReadOnlyRole(session);

  const assertOnlineWrite = useCallback((): boolean => {
    if (isSandbox) return true;
    if (isOfflineReadOnly) {
      notify(
        'Sin conexión a internet (modo solo lectura). Recupera la señal para guardar cambios financieros.',
        'warning'
      );
      return false;
    }
    return true;
  }, [isSandbox, isOfflineReadOnly, notify]);

  const handleSelectTab = useCallback(
    (nextTab: NavTabId) => {
      if (nextTab === activeTab) return;
      if (activeTab === 'budget' && hasUnsavedBudgetChanges) {
        openConfirm(
          {
            title: 'Cambios sin guardar en el presupuesto',
            message:
              'Tienes conceptos nuevos, eliminados o montos modificados en el presupuesto sin guardar. Debes guardar todo el archivo de presupuesto para que los cambios queden registrados. ¿Deseas descartar estos cambios y salir?',
            confirmLabel: 'Descartar y salir',
            cancelLabel: 'Volver al presupuesto',
            tone: 'danger',
          },
          () => {
            setHasUnsavedBudgetChanges(false);
            setActiveTab(nextTab);
          }
        );
        return;
      }
      setActiveTab(nextTab);
    },
    [activeTab, hasUnsavedBudgetChanges, openConfirm]
  );

  useEffect(() => {
    if (!canAdmin && activeTab === 'users') {
      setActiveTab('dashboard');
      return;
    }
    if (!canAdmin && !isRevisor && activeTab === 'settings') {
      setActiveTab('dashboard');
    }
  }, [canAdmin, isRevisor, activeTab]);

  // Modals state
  const [isIncomeModalOpen, setIsIncomeModalOpen] = useState(false);
  const [isBatchIncomeModalOpen, setIsBatchIncomeModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isCashCountModalOpen, setIsCashCountModalOpen] = useState(false);
  const [selectedTxForPrint, setSelectedTxForPrint] = useState<Transaction | null>(null);
  const [transactionToEdit, setTransactionToEdit] = useState<Transaction | null>(null);

  // Obligations & Alarm modals state
  const [isObligationModalOpen, setIsObligationModalOpen] = useState(false);
  const [obligationToEdit, setObligationToEdit] = useState<Obligation | null>(null);
  const [obligationDraft, setObligationDraft] = useState<Partial<Obligation> | null>(null);
  const [obligationToPay, setObligationToPay] = useState<Obligation | null>(null);
  const [alarmTestSignal, setAlarmTestSignal] = useState(0);

  const obligationsAlertCount = useMemo(
    () => summarizeObligations(obligations).totalAlertsCount,
    [obligations]
  );

  const pendingReviewCount = useMemo(
    () => transactions.filter((t) => t.status === 'pendiente_revision').length,
    [transactions]
  );

  // Unlock Web Audio API on first user gesture so scheduled alarms can sound reliably
  useEffect(() => {
    const unlock = () => {
      unlockAudioContext();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Resolve Firebase user -> Email Verification -> Authorized Team Allowlist (Production only)
  const evaluateFirebaseUser = useCallback(async (user: User | null) => {
    if (appModeRef.current === 'sandbox') {
      setFirebaseUser(user);
      return;
    }
    if (!user) {
      setFirebaseUser(null);
      setSession(null);
      setAuthState('unauthenticated');
      return;
    }

    setFirebaseUser(user);

    if (!user.emailVerified) {
      setSession(null);
      setAuthState('needs_verification');
      return;
    }

    try {
      const authRecord = user.email ? await fetchAuthorizedUser(user.email) : null;
      const resolved = resolveAuthorizedSession(user, authRecord);
      if (!resolved) {
        setSession(null);
        setAuthState('unauthorized');
        return;
      }
      setSession(resolved);
      setAuthState('authenticated');
    } catch (err) {
      console.error('Error verifying user authorization:', err);
      setSession(null);
      setAuthState('unauthorized');
    }
  }, []);

  // Hydrate Sandbox immediately on reload when sessionStorage is in 'sandbox' mode
  useEffect(() => {
    if (!isSandbox) return;
    const role = getSavedSandboxRole() || 'tesorero';
    setSandboxRoleId(role);
    setSession(createSandboxSession(role));
    setAuthState('authenticated');
    applySandboxState(loadSandboxState());
  }, [isSandbox, applySandboxState]);

  const clearInMemoryTreasuryData = useCallback(() => {
    sandboxStateRef.current = null;
    setTransactions([]);
    setActas([]);
    setMembers([]);
    setObligations([]);
    setBudgets([]);
    setReconciliations([]);
    setAuthorizedUsers([]);
    setAuditLogs([]);
    setConfig(DEFAULT_CHURCH_CONFIG);
  }, []);

  const performSwitchAppMode = useCallback(
    (nextMode: AppEnvironmentMode) => {
      if (nextMode === appModeRef.current) return;
      setHasUnsavedBudgetChanges(false);
      setActiveTab('dashboard');
      setVoidTarget(null);
      setTransactionToEdit(null);
      setSelectedTxForPrint(null);
      setIsIncomeModalOpen(false);
      setIsBatchIncomeModalOpen(false);
      setIsExpenseModalOpen(false);
      setIsTransferModalOpen(false);
      setIsCashCountModalOpen(false);
      setIsObligationModalOpen(false);
      setObligationToPay(null);

      appModeRef.current = nextMode;
      setSavedAppMode(nextMode);
      setAppMode(nextMode);

      if (nextMode === 'sandbox') {
        const role = getSavedSandboxRole() || 'tesorero';
        setSandboxRoleId(role);
        setSession(createSandboxSession(role));
        setAuthState('authenticated');
        applySandboxState(loadSandboxState());
        notify(
          'Modo Prueba activo. Estás operando con datos ficticios aislados que no afectan la iglesia.',
          'warning'
        );
      } else {
        clearInMemoryTreasuryData();
        setIsLoading(true);
        setSession(null);
        setAuthState('loading');
        void evaluateFirebaseUser(auth.currentUser);
        notify('Regresaste a Modo Producción (datos reales protegidos).', 'info');
      }
    },
    [applySandboxState, clearInMemoryTreasuryData, evaluateFirebaseUser, notify]
  );

  const handleSwitchAppMode = useCallback(
    (nextMode: AppEnvironmentMode) => {
      if (nextMode === appModeRef.current) return;
      if (activeTab === 'budget' && hasUnsavedBudgetChanges) {
        openConfirm(
          {
            title: 'Cambios sin guardar en el presupuesto',
            message:
              'Tienes cambios sin guardar en el presupuesto. ¿Deseas descartarlos y cambiar de entorno?',
            confirmLabel: 'Descartar y cambiar',
            cancelLabel: 'Seguir editando',
            tone: 'danger',
          },
          () => performSwitchAppMode(nextMode)
        );
        return;
      }
      performSwitchAppMode(nextMode);
    },
    [activeTab, hasUnsavedBudgetChanges, openConfirm, performSwitchAppMode]
  );

  const handleChangeSandboxRole = useCallback(
    (nextRole: UserRoleId) => {
      if (!isSandbox) return;
      setSavedSandboxRole(nextRole);
      setSandboxRoleId(nextRole);
      const nextSession = createSandboxSession(nextRole);
      setSession(nextSession);
      notify(`Rol de prueba cambiado a: ${nextSession.role}.`, 'info');
    },
    [isSandbox, notify]
  );

  const handleResetSandbox = useCallback(() => {
    if (!isSandbox) return;
    openConfirm(
      {
        title: 'Reiniciar datos de prueba',
        message:
          'Se reemplazarán tus movimientos de prueba locales por un conjunto nuevo de datos ficticios (Enero–Noviembre). Los datos reales de Producción no se verán afectados.',
        confirmLabel: 'Reiniciar entorno',
        cancelLabel: 'Cancelar',
        tone: 'danger',
      },
      () => {
        const fresh = resetSandboxState(true);
        applySandboxState(fresh);
        notify('Datos de prueba reiniciados correctamente.', 'success');
      }
    );
  }, [isSandbox, openConfirm, applySandboxState, notify]);

  // Subscribe to Firebase Authentication state
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      void evaluateFirebaseUser(user);
    });
    return () => unsubscribeAuth();
  }, [evaluateFirebaseUser]);

  const handleCheckVerification = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      setAuthState('unauthenticated');
      return;
    }
    await current.reload();
    await current.getIdToken(true);
    await evaluateFirebaseUser(auth.currentUser);
  }, [evaluateFirebaseUser]);

  const handleLogout = useCallback(async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.warn('Error during signOut:', err);
    } finally {
      clearAllLocalCaches();
      setSession(null);
      setFirebaseUser(null);
      setAuthState('unauthenticated');
      setTransactions([]);
      setActas([]);
      setMembers([]);
      setObligations([]);
      setBudgets([]);
      setReconciliations([]);
      setAuthorizedUsers([]);
      setAuditLogs([]);
      setConfig(DEFAULT_CHURCH_CONFIG);
      setActiveTab('dashboard');
    }
  }, []);

  // Attach real-time Firestore listeners ONLY in Production when user is authenticated & authorized
  useEffect(() => {
    if (isSandbox || authState !== 'authenticated' || !session) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const loadingTimeout = window.setTimeout(() => {
      setIsLoading(false);
    }, 2000);

    const unsubscribeConfig = subscribeToChurchConfig((newConfig) => {
      setConfig(newConfig);
    });

    const unsubscribeTx = subscribeToTransactions((txList) => {
      setTransactions(txList);
      setIsLoading(false);
      window.clearTimeout(loadingTimeout);
    });

    const unsubscribeActas = subscribeToActas((actasList) => {
      setActas(actasList);
    });

    const unsubscribeMembers = subscribeToMembers((membersList) => {
      setMembers(membersList);
    });

    const unsubscribeObligations = subscribeToObligations((obligationsList) => {
      setObligations(obligationsList);
    });

    const unsubscribeBudgets = subscribeToBudgets((budgetsList) => {
      setBudgets(budgetsList);
    });

    const unsubscribeReconciliations = subscribeToReconciliations((recList) => {
      setReconciliations(recList);
    });

    const isAdminSession = canAdministerTreasury(session);
    const canReadAudit = isAdminSession || isReadOnlyRole(session);
    const unsubscribeAuthorizedUsers = isAdminSession
      ? subscribeToAuthorizedUsers((list) => setAuthorizedUsers(list))
      : () => {};
    const unsubscribeAuditLogs = canReadAudit
      ? subscribeToAuditLogs((logs) => setAuditLogs(logs))
      : () => {};

    async function ensureInitialDocuments() {
      try {
        const liveConfig = await initializeDatabaseIfEmpty(isAdminSession);
        setConfig(liveConfig);
      } catch (err) {
        console.warn('Initial database check completed with fallback:', err);
        setIsLoading(false);
      }
    }

    void ensureInitialDocuments();

    return () => {
      window.clearTimeout(loadingTimeout);
      unsubscribeTx?.();
      unsubscribeActas?.();
      unsubscribeMembers?.();
      unsubscribeObligations?.();
      unsubscribeBudgets?.();
      unsubscribeReconciliations?.();
      unsubscribeConfig?.();
      unsubscribeAuthorizedUsers?.();
      unsubscribeAuditLogs?.();
    };
  }, [isSandbox, authState, session?.uid, session?.isAdmin]);

  // Render Authentication Gate if in Production and not fully authenticated & authorized
  if (!isSandbox && (authState !== 'authenticated' || !session)) {
    return (
      <>
        <AuthGateModal
          firebaseUser={firebaseUser}
          authState={authState === 'authenticated' ? 'loading' : authState}
          onCheckVerification={handleCheckVerification}
          onSignOut={handleLogout}
          onEnterSandbox={() => handleSwitchAppMode('sandbox')}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!session) return null;

  // =========================================================================
  // Authenticated Treasury Handlers (Official Firestore + Atomic Audit Log)
  // =========================================================================

  // Save Transaction Handler (atomic receipt counter + atomic batch audit + closed period & pending review)
  const handleSaveTransaction = async (tx: Transaction) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) {
      notify('Tu perfil es de solo lectura y no puede registrar movimientos.', 'error');
      return;
    }

    const existing = transactions.find((t) => t.id === tx.id);
    const isEditing = Boolean(existing);

    if (isEditing && !canAdmin) {
      notify('Solo los administradores pueden editar movimientos ya guardados.', 'error');
      return;
    }

    if (
      isDateInClosedPeriod(tx.date, config.closedPeriodUntil) ||
      (existing && isDateInClosedPeriod(existing.date, config.closedPeriodUntil))
    ) {
      notify(
        `El período contable hasta ${config.closedPeriodUntil} está cerrado. No se pueden registrar ni modificar movimientos en esa fecha.`,
        'error'
      );
      return;
    }

    let finalTx: Transaction = {
      ...tx,
      recordedByUid: isEditing ? existing!.recordedByUid : session.uid || tx.recordedByUid,
      status: isEditing
        ? existing!.status
        : canAdmin
        ? 'aprobado'
        : 'pendiente_revision',
      ...(isEditing
        ? {
            updatedBy: session.name,
            updatedByUid: session.uid || '',
          }
        : {}),
    };

    // Assign sequential receipt number for new records matching auto prefix or blank
    if (!isEditing) {
      const prefix = tx.type === 'income' ? 'ING-' : tx.type === 'expense' ? 'EGR-' : 'TRL-';
      const trimmedReceipt = (tx.receiptNumber || '').trim();
      const shouldAllocateAtomic =
        !trimmedReceipt || trimmedReceipt.toUpperCase().startsWith(prefix);
      if (shouldAllocateAtomic) {
        if (isSandbox) {
          const [sandboxNum] = allocateSandboxReceiptNumbers(tx.type, 1, transactions);
          finalTx = { ...finalTx, receiptNumber: sandboxNum };
        } else {
          try {
            const alloc = await allocateAtomicReceiptNumbers(tx.type, 1, transactions);
            finalTx = { ...finalTx, receiptNumber: alloc.numbers[0] };
          } catch (err) {
            if (err instanceof OfflineReadOnlyError) {
              notify(err.message, 'warning');
              return;
            }
            notify(
              'No se pudo asignar consecutivo oficial en el servidor. Verifica tu conexión e intenta nuevamente.',
              'error'
            );
            throw err;
          }
        }
      }
    }

    const prevTransactions = transactions;
    setTransactions((prev) =>
      [finalTx, ...prev.filter((t) => t.id !== finalTx.id)].sort((a, b) =>
        (b.date || '').localeCompare(a.date || '')
      )
    );
    setTransactionToEdit(null);

    const typeLabel =
      finalTx.type === 'income'
        ? 'ingreso'
        : finalTx.type === 'expense'
        ? 'egreso'
        : 'traslado interno';
    const auditAction: AuditActionType = isEditing
      ? 'transaction_updated'
      : finalTx.type === 'transfer'
      ? 'transfer_created'
      : 'transaction_created';
    const auditSummary = `${isEditing ? 'Editó' : 'Registró'} ${typeLabel} ${finalTx.receiptNumber} (${finalTx.memberOrPayee}) por $${finalTx.amount.toLocaleString('es-CO')}`;

    const auditPayload = {
      action: auditAction,
      entityType: 'transaction' as const,
      entityId: finalTx.id,
      summary: auditSummary,
      beforeData: existing ? serializeTransactionAuditSnapshot(existing) : undefined,
      afterData: serializeTransactionAuditSnapshot(finalTx),
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          transactions: [finalTx, ...prev.transactions.filter((t) => t.id !== finalTx.id)].sort(
            (a, b) => (b.date || '').localeCompare(a.date || '')
          ),
        }),
        { ...auditPayload, session }
      );
      notify(
        isEditing
          ? 'Movimiento actualizado en Modo Prueba.'
          : `${finalTx.receiptNumber} guardado en Modo Prueba (local).`,
        'success'
      );
      return;
    }

    try {
      await saveTransactionWithAudit(finalTx, { ...auditPayload, session });
      notify(
        isEditing
          ? 'Movimiento actualizado y auditado en la nube.'
          : finalTx.status === 'pendiente_revision'
          ? `${finalTx.receiptNumber} guardado (pendiente de revisión por Tesorero/Pastor).`
          : `${finalTx.receiptNumber} guardado permanentemente en la nube.`,
        'success'
      );
    } catch (err) {
      console.error('Error guardando transacción en Firestore:', err);
      setTransactions(prevTransactions);
      notify(
        err instanceof OfflineReadOnlyError
          ? err.message
          : 'No se pudo guardar en la nube. Se revirtió el cambio local. Verifica tus permisos o conexión.',
        err instanceof OfflineReadOnlyError ? 'warning' : 'error'
      );
      throw err;
    }
  };

  // Dedicated Internal Caja <-> Banco Transfer Handler
  const handleSaveTransfer = async (transferTx: Transaction) => {
    await handleSaveTransaction(transferTx);
  };

  // 1-Click Admin Approval of Pending Transactions (Strict Dual Control)
  const handleApproveTransaction = async (tx: Transaction) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo el Tesorero Principal o Pastor Revisor pueden aprobar movimientos pendientes.', 'error');
      return;
    }
    if (tx.status !== 'pendiente_revision') return;
    if (!canApprovePendingTransaction(session, tx)) {
      notify(
        'Control dual: el mismo usuario que registró el movimiento no puede aprobarlo. Requiere aprobación de otro administrador.',
        'error'
      );
      return;
    }
    if (isDateInClosedPeriod(tx.date, config.closedPeriodUntil)) {
      notify(
        `El período hasta ${config.closedPeriodUntil} está cerrado. Reabre el período si necesitas aprobar este registro.`,
        'error'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const approvedTx: Transaction = {
      ...tx,
      status: 'aprobado',
      approvedBy: session.name,
      approvedByUid: session.uid || '',
      approvedAt: nowIso,
      updatedBy: session.name,
      updatedByUid: session.uid || '',
      updatedAt: nowIso,
    };

    const prevTransactions = transactions;
    setTransactions((prev) => prev.map((t) => (t.id === tx.id ? approvedTx : t)));

    const auditPayload = {
      action: 'transaction_approved' as const,
      entityType: 'transaction' as const,
      entityId: tx.id,
      summary: `Aprobó ${tx.receiptNumber} (${tx.memberOrPayee}) por $${tx.amount.toLocaleString('es-CO')}`,
      beforeData: serializeTransactionAuditSnapshot(tx),
      afterData: serializeTransactionAuditSnapshot(approvedTx),
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          transactions: prev.transactions.map((t) => (t.id === tx.id ? approvedTx : t)),
        }),
        { ...auditPayload, session }
      );
      notify(`Movimiento ${tx.receiptNumber} aprobado en Modo Prueba.`, 'success');
      return;
    }

    try {
      await saveTransactionWithAudit(approvedTx, { ...auditPayload, session });
      notify(`Movimiento ${tx.receiptNumber} aprobado y auditado en la nube.`, 'success');
    } catch (err) {
      console.error('Error aprobando transacción:', err);
      setTransactions(prevTransactions);
      notify('No se pudo aprobar el movimiento en la nube.', 'error');
    }
  };

  // Request Soft-Void of Transaction (Admin Only)
  const handleRequestVoidTransaction = (tx: Transaction) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo el Tesorero Principal o Pastor Revisor pueden anular movimientos.', 'error');
      return;
    }
    if (!isActiveTransaction(tx)) return;
    if (isDateInClosedPeriod(tx.date, config.closedPeriodUntil)) {
      notify(
        `No se puede anular un movimiento con fecha ${tx.date} porque el período hasta ${config.closedPeriodUntil} está cerrado.`,
        'error'
      );
      return;
    }
    setVoidTarget({ kind: 'transaction', tx });
  };

  // Open Edit Transaction Handler (Admin Only)
  const handleOpenEditTransaction = (tx: Transaction) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden editar movimientos registrados.', 'error');
      return;
    }
    if (!isActiveTransaction(tx)) {
      notify('Los registros anulados no se pueden modificar.', 'warning');
      return;
    }
    if (tx.type === 'transfer') {
      notify('Los traslados internos no se editan; si hubo error, anúlalo y registra uno nuevo.', 'info');
      return;
    }
    if (isDateInClosedPeriod(tx.date, config.closedPeriodUntil)) {
      notify(
        `El período hasta ${config.closedPeriodUntil} está cerrado y no permite editar este movimiento.`,
        'error'
      );
      return;
    }
    setTransactionToEdit(tx);
    if (tx.type === 'income') {
      setIsIncomeModalOpen(true);
    } else {
      setIsExpenseModalOpen(true);
    }
  };

  // Save Acta Conteo Handler (Strictly verification/contrast record — never auto-creates income entries)
  const handleSaveActa = async (acta: ActaConteo) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) {
      notify('Tu perfil es de solo lectura y no puede registrar actas.', 'error');
      return;
    }
    if (isDateInClosedPeriod(acta.date, config.closedPeriodUntil)) {
      notify(
        `El período contable hasta ${config.closedPeriodUntil} está cerrado. No se puede registrar un acta con esa fecha.`,
        'error'
      );
      return;
    }

    const securedActa: ActaConteo = {
      ...acta,
      recordedByUid: session.uid || acta.recordedByUid,
      status: 'activa',
    };

    const prevActas = actas;
    setActas((prev) => [securedActa, ...prev.filter((a) => a.id !== securedActa.id)]);

    const discrepancyNote = securedActa.discrepancyReason
      ? ` [Diferencia justificada: $${(securedActa.discrepancyAmount || 0).toLocaleString('es-CO')}]`
      : '';
    const auditSummary = `Registró acta de conteo y verificación "${securedActa.serviceName}" (${securedActa.date}) por $${securedActa.grandTotal.toLocaleString('es-CO')} (sin duplicar ingresos)${discrepancyNote}`;
    const auditPayload = {
      action: 'acta_created' as const,
      entityType: 'acta' as const,
      entityId: securedActa.id,
      summary: auditSummary,
      reason: securedActa.discrepancyReason,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          actas: [securedActa, ...prev.actas.filter((a) => a.id !== securedActa.id)],
        }),
        { ...auditPayload, session }
      );
      notify('Acta de conteo guardada en Modo Prueba.', 'success');
      return;
    }

    try {
      await saveActaWithTransactionsAndAudit(securedActa, [], { ...auditPayload, session });
      notify(
        'Acta de conteo y verificación guardada en la nube (sin generar ingresos duplicados).',
        'success'
      );
    } catch (err) {
      console.error('Error guardando acta en Firestore:', err);
      setActas(prevActas);
      notify('No se pudo guardar el acta en la nube. Se revirtió el cambio local.', 'error');
      throw err;
    }
  };

  // Request Soft-Void of Acta (Admin Only)
  const handleRequestVoidActa = (acta: ActaConteo) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden anular actas de conteo.', 'error');
      return;
    }
    if (isDateInClosedPeriod(acta.date, config.closedPeriodUntil)) {
      notify(
        `No se puede anular el acta del ${acta.date} porque el período hasta ${config.closedPeriodUntil} está cerrado.`,
        'error'
      );
      return;
    }
    const linkedTxs = transactions.filter((t) => t.actaId === acta.id && isActiveTransaction(t));
    setVoidTarget({ kind: 'acta', acta, linkedTxs });
  };

  // Request Soft-Void of Reconciliation (Admin Only, replaces hard delete)
  const handleRequestVoidReconciliation = (rec: CashBankReconciliation) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden anular actas de conciliación.', 'error');
      return;
    }
    if (!isActiveReconciliation(rec)) return;
    if (isDateInClosedPeriod(rec.cutoffDate, config.closedPeriodUntil)) {
      notify(
        `El período hasta ${config.closedPeriodUntil} está cerrado. Reabre el período antes de anular esta conciliación.`,
        'error'
      );
      return;
    }
    setVoidTarget({ kind: 'reconciliation', rec });
  };

  // Confirm Soft-Void Modal Action (Transaction + Obligation rollback / Acta / Reconciliation)
  const handleConfirmVoid = async (reason: string, includeLinked: boolean) => {
    if (!assertOnlineWrite()) return;
    if (!voidTarget) return;
    const nowIso = new Date().toISOString();
    const cleanReason = reason.trim();

    if (voidTarget.kind === 'transaction') {
      const targetTx = voidTarget.tx;
      const revertedObligation = buildRevertedObligationForVoidedTx(targetTx, obligations, nowIso);

      if (isSandbox) {
        commitSandbox(
          (prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) =>
              t.id === targetTx.id
                ? {
                    ...t,
                    status: 'anulado',
                    voidReason: cleanReason,
                    voidedBy: session.name,
                    voidedByUid: session.uid || '',
                    voidedAt: nowIso,
                  }
                : t
            ),
            obligations: revertedObligation
              ? prev.obligations.map((o) =>
                  o.id === revertedObligation.id ? revertedObligation : o
                )
              : prev.obligations,
          }),
          {
            action: 'transaction_voided',
            entityType: 'transaction',
            entityId: targetTx.id,
            summary: `Anuló movimiento ${targetTx.receiptNumber} (${targetTx.memberOrPayee})`,
            reason: cleanReason,
            session,
          }
        );
        setVoidTarget(null);
        notify(`Movimiento ${targetTx.receiptNumber} anulado en Modo Prueba.`, 'info');
        return;
      }

      await voidTransactionAtomic(targetTx, cleanReason, session, revertedObligation);
      if (revertedObligation) {
        setObligations((prev) =>
          prev.map((o) => (o.id === revertedObligation!.id ? revertedObligation! : o))
        );
      }
      setVoidTarget(null);
      notify(
        revertedObligation
          ? `Movimiento ${targetTx.receiptNumber} anulado y obligación "${revertedObligation.title}" revertida a pendiente.`
          : `Movimiento ${targetTx.receiptNumber} anulado y registrado en auditoría.`,
        'info'
      );
      return;
    }

    if (voidTarget.kind === 'reconciliation') {
      const targetRec = voidTarget.rec;
      if (isSandbox) {
        commitSandbox(
          (prev) => ({
            ...prev,
            reconciliations: prev.reconciliations.map((r) =>
              r.id === targetRec.id
                ? {
                    ...r,
                    recordStatus: 'anulada',
                    voidReason: cleanReason,
                    voidedBy: session.name,
                    voidedByUid: session.uid || '',
                    voidedAt: nowIso,
                  }
                : r
            ),
          }),
          {
            action: 'reconciliation_voided',
            entityType: 'reconciliation',
            entityId: targetRec.id,
            summary: `Anuló conciliación "${targetRec.periodLabel}"`,
            reason: cleanReason,
            session,
          }
        );
        setVoidTarget(null);
        notify(`Acta de conciliación "${targetRec.periodLabel}" anulada en Modo Prueba.`, 'info');
        return;
      }
      await voidReconciliationAtomic(targetRec, cleanReason, session);
      setVoidTarget(null);
      notify(`Acta de conciliación "${targetRec.periodLabel}" anulada y auditada.`, 'info');
      return;
    }

    const { acta, linkedTxs } = voidTarget;
    if (isSandbox) {
      const linkedIds = new Set(includeLinked ? linkedTxs.map((t) => t.id) : []);
      commitSandbox(
        (prev) => ({
          ...prev,
          actas: prev.actas.map((a) =>
            a.id === acta.id
              ? {
                  ...a,
                  status: 'anulada',
                  voidReason: cleanReason,
                  voidedBy: session.name,
                  voidedByUid: session.uid || '',
                  voidedAt: nowIso,
                }
              : a
          ),
          transactions:
            linkedIds.size > 0
              ? prev.transactions.map((t) =>
                  linkedIds.has(t.id)
                    ? {
                        ...t,
                        status: 'anulado',
                        voidReason: cleanReason,
                        voidedBy: session.name,
                        voidedByUid: session.uid || '',
                        voidedAt: nowIso,
                      }
                    : t
                )
              : prev.transactions,
        }),
        {
          action: 'acta_voided',
          entityType: 'acta',
          entityId: acta.id,
          summary: `Anuló acta de conteo "${acta.serviceName}" (${acta.date})`,
          reason: cleanReason,
          session,
        }
      );
      setVoidTarget(null);
      notify('Acta de conteo anulada en Modo Prueba.', 'info');
      return;
    }
    await voidActaConteoAtomic(acta, cleanReason, session, includeLinked ? linkedTxs : []);
    setVoidTarget(null);
    notify(
      includeLinked && linkedTxs.length > 0
        ? `Acta anulada junto con ${linkedTxs.length} ingreso(s) vinculados.`
        : 'Acta de conteo anulada y registrada en auditoría.',
      'info'
    );
  };

  // Save Member Handler
  const handleSaveMember = async (member: Member) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) {
      notify('Tu perfil es de solo lectura.', 'error');
      return;
    }
    const isEditing = members.some((m) => m.id === member.id);
    const prevMembers = members;
    setMembers((prev) =>
      [...prev.filter((m) => m.id !== member.id), member].sort((a, b) =>
        a.fullName.localeCompare(b.fullName, 'es')
      )
    );

    const auditPayload = {
      action: 'member_saved' as const,
      entityType: 'member' as const,
      entityId: member.id,
      summary: `${isEditing ? 'Actualizó' : 'Registró'} feligrés "${member.fullName}"`,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          members: [...prev.members.filter((m) => m.id !== member.id), member].sort((a, b) =>
            a.fullName.localeCompare(b.fullName, 'es')
          ),
        }),
        { ...auditPayload, session }
      );
      notify(
        isEditing
          ? `Datos de "${member.fullName}" actualizados en Modo Prueba.`
          : `"${member.fullName}" guardado en Modo Prueba.`,
        'success'
      );
      return;
    }

    try {
      await saveMemberWithAudit(member, { ...auditPayload, session });
      notify(
        isEditing
          ? `Datos de "${member.fullName}" actualizados en la nube.`
          : `"${member.fullName}" guardado en el directorio de membresía.`,
        'success'
      );
    } catch (err) {
      console.error('Error guardando feligrés en Firestore:', err);
      setMembers(prevMembers);
      notify('No se pudo guardar el feligrés en la nube. Intenta nuevamente.', 'error');
      throw err;
    }
  };

  // Delete Member Handler (Admin Only)
  const handleRequestDeleteMember = (member: Member) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden eliminar miembros del directorio.', 'error');
      return;
    }
    openConfirm(
      {
        title: 'Eliminar feligrés',
        message: `¿Confirmas eliminar a "${member.fullName}" del directorio? Sus aportes históricos permanecerán en el libro de caja.`,
        confirmLabel: 'Eliminar feligrés',
        tone: 'danger',
      },
      async () => {
        if (!assertOnlineWrite()) return;
        const prevMembers = members;
        setMembers((prev) => prev.filter((m) => m.id !== member.id));
        const auditPayload = {
          action: 'member_deleted' as const,
          entityType: 'member' as const,
          entityId: member.id,
          summary: `Eliminó del directorio al feligrés "${member.fullName}"`,
        };
        if (isSandbox) {
          commitSandbox(
            (prev) => ({
              ...prev,
              members: prev.members.filter((m) => m.id !== member.id),
            }),
            { ...auditPayload, session }
          );
          notify(`"${member.fullName}" eliminado en Modo Prueba.`, 'info');
          return;
        }
        try {
          await deleteMemberWithAudit(member.id, { ...auditPayload, session });
          notify(`"${member.fullName}" eliminado del directorio.`, 'info');
        } catch {
          setMembers(prevMembers);
          notify('No se pudo eliminar en la nube.', 'error');
        }
      }
    );
  };

  // Batch import members
  const handleImportMembers = async (importedList: Member[]) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) {
      notify('Tu perfil es de solo lectura.', 'error');
      return;
    }
    const prevMembers = members;
    setMembers((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      importedList.forEach((item) => map.set(item.id, item));
      return Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
    });

    const auditPayload = {
      action: 'members_imported' as const,
      entityType: 'member' as const,
      entityId: importedList[0]?.id || 'batch',
      summary: `Importó ${importedList.length} feligrés(es) desde archivo Excel/CSV`,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => {
          const map = new Map(prev.members.map((m) => [m.id, m]));
          importedList.forEach((item) => map.set(item.id, item));
          return {
            ...prev,
            members: Array.from(map.values()).sort((a, b) =>
              a.fullName.localeCompare(b.fullName, 'es')
            ),
          };
        },
        { ...auditPayload, session }
      );
      notify(`Se guardaron ${importedList.length} miembro(s) en Modo Prueba.`, 'success');
      return;
    }

    try {
      await saveMembersBatchWithAudit(importedList, { ...auditPayload, session });
      notify(`Se guardaron ${importedList.length} miembro(s) permanentemente en la nube.`, 'success');
    } catch (err) {
      console.error('Error importando miembros en Firestore:', err);
      setMembers(prevMembers);
      notify('No se pudieron guardar los miembros importados en la nube. Intenta nuevamente.', 'error');
      throw err;
    }
  };

  // Batch import transactions (Admin Only + Closed Period Guard + Atomic Audit)
  const handleImportTransactions = async (importedList: Transaction[]) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden importar movimientos masivos desde Excel.', 'error');
      return;
    }
    const blocked = importedList.find((tx) => isDateInClosedPeriod(tx.date, config.closedPeriodUntil));
    if (blocked) {
      notify(
        `La importación incluye fecha ${blocked.date} dentro del período cerrado (${config.closedPeriodUntil}).`,
        'error'
      );
      return;
    }

    const securedList = importedList.map((tx) => ({
      ...tx,
      recordedBy: tx.recordedBy || session.name,
      recordedByRole: tx.recordedByRole || session.role,
      recordedByUid: session.uid || tx.recordedByUid,
      status: tx.status || ('aprobado' as const),
    }));

    const prevTransactions = transactions;
    setTransactions((prev) => {
      const existingIds = new Set(securedList.map((t) => t.id));
      return [...securedList, ...prev.filter((t) => !existingIds.has(t.id))].sort((a, b) =>
        (b.date || '').localeCompare(a.date || '')
      );
    });

    const auditPayload = {
      action: 'transactions_imported' as const,
      entityType: 'transaction' as const,
      entityId: securedList[0]?.id || 'import',
      summary: `Importó ${securedList.length} movimiento(s) contables desde archivo Excel/CSV`,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => {
          const existingIds = new Set(securedList.map((t) => t.id));
          return {
            ...prev,
            transactions: [...securedList, ...prev.transactions.filter((t) => !existingIds.has(t.id))].sort(
              (a, b) => (b.date || '').localeCompare(a.date || '')
            ),
          };
        },
        { ...auditPayload, session }
      );
      return;
    }

    try {
      await saveTransactionsBatchWithAudit(securedList, { ...auditPayload, session });
    } catch (err) {
      console.error('Error importando transacciones en Firestore:', err);
      setTransactions(prevTransactions);
      notify('No se pudieron guardar los movimientos importados en la nube.', 'error');
      throw err;
    }
  };

  // Manual Full JSON Backup Download Handler (client-side only, zero Firestore writes)
  const handleDownloadBackup = (): string | null => {
    if (!session || !canAdmin) {
      notify('Solo el Tesorero Principal y el Pastor Revisor pueden descargar la copia de seguridad.', 'error');
      return null;
    }
    try {
      const now = new Date();
      const payload = buildBackupPayload({
        environment: appMode,
        session,
        config,
        transactions,
        actas,
        members,
        obligations,
        budgets,
        reconciliations,
        authorizedUsers,
        auditLogs,
        now,
      });
      const filename = buildBackupFilename(config.churchName, appMode, now);
      downloadBackupJson(payload, filename);
      const exportedAt = payload.metadata.exportedAt;
      saveLastBackupIso(appMode, exportedAt);
      notify(
        appMode === 'sandbox'
          ? `Copia de prueba descargada (${filename}).`
          : `Copia de seguridad descargada (${filename}). Guárdala en Google Drive de la iglesia.`,
        'success'
      );
      return exportedAt;
    } catch (err) {
      console.error('Error generando copia de seguridad:', err);
      notify('No se pudo generar el archivo de respaldo en este navegador.', 'error');
      return null;
    }
  };

  // Save Church Config Handler (Formal Reopening Reason Required for Closed Period Rollback)
  const handleSaveConfig = async (newConfig: ChurchConfig, periodReopenReason?: string) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo el Tesorero Principal y el Pastor Revisor pueden modificar la configuración.', 'error');
      return;
    }
    const prevConfig = config;
    const prevClosed = prevConfig.closedPeriodUntil || '';
    const nextClosed = newConfig.closedPeriodUntil || '';
    const isReopeningPeriod = Boolean(prevClosed) && (!nextClosed || nextClosed < prevClosed);
    const isClosingPeriod = Boolean(nextClosed) && nextClosed > prevClosed;

    if (isReopeningPeriod && (!periodReopenReason || periodReopenReason.trim().length < 10)) {
      notify(
        'Debes indicar un motivo formal (mínimo 10 caracteres) para reabrir o retroceder un período contable cerrado.',
        'error'
      );
      return;
    }

    setConfig(newConfig);
    const auditPayload = {
      action: (isReopeningPeriod
        ? 'period_reopened'
        : isClosingPeriod
        ? 'period_closed'
        : 'config_updated') as AuditActionType,
      entityType: 'config' as const,
      entityId: 'main',
      summary: isReopeningPeriod
        ? nextClosed
          ? `Reabrió parcialmente el período contable (de ${prevClosed} a ${nextClosed})`
          : `Reabrió completamente el período contable (antes cerrado hasta ${prevClosed})`
        : isClosingPeriod
        ? `Cerró el período contable hasta ${nextClosed}`
        : `Actualizó la configuración institucional de "${newConfig.churchName}"`,
      reason: isReopeningPeriod ? periodReopenReason?.trim() : undefined,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({ ...prev, config: newConfig }),
        { ...auditPayload, session }
      );
      return;
    }

    try {
      await saveChurchConfigWithAudit(newConfig, { ...auditPayload, session });
    } catch {
      setConfig(prevConfig);
      notify('No se pudo guardar la configuración en la nube.', 'error');
    }
  };

  // Close Accounting Period at a Reconciled Cutoff Date
  const handleClosePeriodAtCutoff = async (cutoffDate: string) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin || !cutoffDate) return;
    openConfirm(
      {
        title: `Cerrar período contable hasta ${cutoffDate}`,
        message: `Todos los ingresos, egresos, traslados, actas y anulaciones con fecha igual o anterior al ${cutoffDate} quedarán bloqueados. Solo un administrador podrá reabrir el período desde Configuración.`,
        confirmLabel: 'Cerrar período',
        tone: 'default',
      },
      async () => {
        await handleSaveConfig({
          ...config,
          closedPeriodUntil: cutoffDate,
          updatedAt: new Date().toISOString(),
        });
      }
    );
  };

  // Save Authorized Team Member (Admin Only)
  const handleSaveAuthorizedUser = async (user: AuthorizedUser) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo un administrador puede gestionar permisos del equipo.', 'error');
      return;
    }

    const auditPayload = {
      action: 'team_member_saved' as const,
      entityType: 'authorizedUser' as const,
      entityId: user.email,
      summary: `${user.active ? 'Autorizó/actualizó' : 'Suspendió'} a ${user.displayName} (${user.email}) como ${user.roleName}`,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          authorizedUsers: [
            user,
            ...prev.authorizedUsers.filter((u) => u.email !== user.email),
          ],
        }),
        { ...auditPayload, session }
      );
      notify(`Acceso guardado para ${user.displayName} en Modo Prueba.`, 'success');
      return;
    }

    try {
      await saveAuthorizedUserWithAudit(user, { ...auditPayload, session });
      notify(
        user.active
          ? `Acceso guardado para ${user.displayName} (${user.email}).`
          : `Acceso suspendido para ${user.displayName}.`,
        'success'
      );
    } catch {
      notify('No se pudo actualizar el acceso del integrante en la nube.', 'error');
    }
  };

  // Revoke Authorized Team Member (Admin Only)
  const handleRequestDeleteAuthorizedUser = (user: AuthorizedUser) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) return;
    openConfirm(
      {
        title: 'Revocar acceso al sistema',
        message: `¿Confirmas quitar el acceso a ${user.displayName} (${user.email})? Ya no podrá leer ni registrar información financiera.`,
        confirmLabel: 'Revocar acceso',
        tone: 'danger',
      },
      async () => {
        if (!assertOnlineWrite()) return;
        const auditPayload = {
          action: 'team_member_removed' as const,
          entityType: 'authorizedUser' as const,
          entityId: user.email,
          summary: `Revocó el acceso de ${user.displayName} (${user.email})`,
        };
        if (isSandbox) {
          commitSandbox(
            (prev) => ({
              ...prev,
              authorizedUsers: prev.authorizedUsers.filter((u) => u.email !== user.email),
            }),
            { ...auditPayload, session }
          );
          notify(`Acceso revocado para ${user.email} en Modo Prueba.`, 'info');
          return;
        }
        try {
          await deleteAuthorizedUserWithAudit(user.email, { ...auditPayload, session });
          notify(`Acceso revocado para ${user.email}.`, 'info');
        } catch {
          notify('No se pudo revocar el acceso en la nube.', 'error');
        }
      }
    );
  };

  // Save Fixed Monthly Obligation Handler
  const handleSaveObligation = async (obligation: Obligation) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) {
      notify('Tu perfil es de solo lectura.', 'error');
      return;
    }
    const isEditing = obligations.some((o) => o.id === obligation.id);
    const prevObligations = obligations;
    setObligations((prev) =>
      [obligation, ...prev.filter((o) => o.id !== obligation.id)].sort(
        (a, b) => (a.dueDay || 1) - (b.dueDay || 1) || a.title.localeCompare(b.title, 'es')
      )
    );
    setObligationToEdit(null);
    setObligationDraft(null);

    const auditPayload = {
      action: 'obligation_saved' as const,
      entityType: 'obligation' as const,
      entityId: obligation.id,
      summary: `${isEditing ? 'Actualizó' : 'Creó'} obligación fija "${obligation.title}" por $${obligation.amount.toLocaleString('es-CO')}`,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          obligations: [obligation, ...prev.obligations.filter((o) => o.id !== obligation.id)].sort(
            (a, b) => (a.dueDay || 1) - (b.dueDay || 1) || a.title.localeCompare(b.title, 'es')
          ),
        }),
        { ...auditPayload, session }
      );
      notify(
        isEditing
          ? `Obligación "${obligation.title}" actualizada en Modo Prueba.`
          : `Pago fijo "${obligation.title}" guardado en Modo Prueba.`,
        'success'
      );
      return;
    }

    try {
      await saveObligationWithAudit(obligation, { ...auditPayload, session });
      notify(
        isEditing
          ? `Obligación "${obligation.title}" actualizada en la nube.`
          : `Pago fijo "${obligation.title}" guardado con alarma configurada.`,
        'success'
      );
    } catch (err) {
      console.error('Error guardando obligación en Firestore:', err);
      setObligations(prevObligations);
      notify('No se pudo guardar la obligación en la nube. Verifica tu conexión.', 'error');
      throw err;
    }
  };

  // Delete Obligation Handler (Admin Only)
  const handleRequestDeleteObligation = (obligation: Obligation) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden eliminar pagos fijos.', 'error');
      return;
    }
    openConfirm(
      {
        title: 'Eliminar pago fijo',
        message: `¿Confirmas eliminar la obligación "${obligation.title}"? Los egresos ya registrados en el libro de caja no se verán afectados.`,
        confirmLabel: 'Eliminar obligación',
        tone: 'danger',
      },
      async () => {
        if (!assertOnlineWrite()) return;
        const prevObligations = obligations;
        setObligations((prev) => prev.filter((o) => o.id !== obligation.id));
        const auditPayload = {
          action: 'obligation_deleted' as const,
          entityType: 'obligation' as const,
          entityId: obligation.id,
          summary: `Eliminó obligación fija "${obligation.title}"`,
        };
        if (isSandbox) {
          commitSandbox(
            (prev) => ({
              ...prev,
              obligations: prev.obligations.filter((o) => o.id !== obligation.id),
            }),
            { ...auditPayload, session }
          );
          notify(`"${obligation.title}" eliminada en Modo Prueba.`, 'info');
          return;
        }
        try {
          await deleteObligationWithAudit(obligation.id, { ...auditPayload, session });
          notify(`"${obligation.title}" eliminada de obligaciones.`, 'info');
        } catch {
          setObligations(prevObligations);
          notify('No se pudo eliminar en la nube.', 'error');
        }
      }
    );
  };

  // Quick Toggle Alarm Handler
  const handleToggleObligationAlarm = async (obligation: Obligation) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) return;
    const prevObligations = obligations;
    const updated: Obligation = {
      ...obligation,
      alarmEnabled: !obligation.alarmEnabled,
      updatedAt: new Date().toISOString(),
    };
    setObligations((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    const auditPayload = {
      action: 'obligation_saved' as const,
      entityType: 'obligation' as const,
      entityId: updated.id,
      summary: `${updated.alarmEnabled ? 'Activó' : 'Silenció'} alarma de obligación "${updated.title}"`,
    };
    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          obligations: prev.obligations.map((o) => (o.id === updated.id ? updated : o)),
        }),
        { ...auditPayload, session }
      );
      notify(
        updated.alarmEnabled
          ? `Alarma activada para "${updated.title}" (Modo Prueba).`
          : `Alarma silenciada para "${updated.title}" (Modo Prueba).`,
        'info'
      );
      return;
    }

    try {
      await saveObligationWithAudit(updated, { ...auditPayload, session });
      notify(
        updated.alarmEnabled
          ? `Alarma activada para "${updated.title}".`
          : `Alarma silenciada para "${updated.title}".`,
        'info'
      );
    } catch {
      setObligations(prevObligations);
      notify('No se pudo actualizar la alarma en la nube.', 'error');
    }
  };

  // Confirm Monthly Payment on Obligation (Idempotent Firestore runTransaction: expense tx + obligation + audit)
  const handlePayObligation = async (
    obligation: Obligation,
    payload: PayObligationPayload
  ) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) {
      notify('Tu perfil es de solo lectura.', 'error');
      return;
    }
    if (isDateInClosedPeriod(payload.date, config.closedPeriodUntil)) {
      notify(
        `El período contable hasta ${config.closedPeriodUntil} está cerrado. Selecciona una fecha posterior.`,
        'error'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const evaluation = evaluateObligation(obligation);
    const paidMonth = evaluation.targetMonth || payload.date.slice(0, 7) || getLocalMonthString();

    if (hasActivePaymentForObligationPeriod(obligation, paidMonth, transactions)) {
      notify(
        `La obligación "${obligation.title}" ya registra un pago activo para el período ${paidMonth}.`,
        'warning'
      );
      return;
    }

    let createdTxId = '';
    let expenseTx: Transaction | null = null;

    if (payload.createExpenseTx) {
      let atomicReceipt: string;
      if (isSandbox) {
        [atomicReceipt] = allocateSandboxReceiptNumbers('expense', 1, transactions);
      } else {
        try {
          const alloc = await allocateAtomicReceiptNumbers('expense', 1, transactions);
          atomicReceipt = alloc.numbers[0];
        } catch (err) {
          if (err instanceof OfflineReadOnlyError) {
            notify(err.message, 'warning');
            return;
          }
          notify(
            'No se pudo reservar el consecutivo de egreso en el servidor. Intenta nuevamente.',
            'error'
          );
          throw err;
        }
      }
      const finalReceipt =
        payload.receiptNumber.trim() && !payload.receiptNumber.trim().toUpperCase().startsWith('EGR-')
          ? payload.receiptNumber.trim()
          : atomicReceipt;

      const voidedCount = countVoidedPaymentsForObligationPeriod(
        obligation.id,
        paidMonth,
        transactions
      );
      createdTxId = buildObligationPaymentTxId(obligation.id, paidMonth, voidedCount);
      expenseTx = {
        id: createdTxId,
        type: 'expense',
        category: obligation.category || 'otro_gasto',
        amount: payload.amount,
        date: payload.date,
        serviceName: 'Obligación Fija Mensual',
        memberOrPayee: obligation.payee || obligation.title,
        paymentMethod: payload.paymentMethod,
        receiptNumber: finalReceipt,
        description: payload.description,
        recordedBy: session.name,
        recordedByRole: session.role,
        recordedByUid: session.uid || '',
        status: canAdmin ? 'aprobado' : 'pendiente_revision',
        obligationId: obligation.id,
        obligationPeriod: paidMonth,
        createdAt: nowIso,
      };
    }

    const paidPeriods = Array.from(new Set([...(obligation.paidPeriods || []), paidMonth])).sort();
    const updatedObligation: Obligation = {
      ...obligation,
      lastPaidMonth: paidMonth,
      lastPaidDate: payload.date,
      lastPaidAmount: payload.amount,
      lastPaidTransactionId: createdTxId,
      paidPeriods,
      updatedAt: nowIso,
    };

    const prevTransactions = transactions;
    const prevObligations = obligations;

    if (expenseTx) {
      const txToInsert = expenseTx;
      setTransactions((prev) =>
        [txToInsert, ...prev.filter((t) => t.id !== txToInsert.id)].sort((a, b) =>
          (b.date || '').localeCompare(a.date || '')
        )
      );
    }
    setObligations((prev) =>
      prev.map((o) => (o.id === updatedObligation.id ? updatedObligation : o))
    );

    const auditPayload = {
      action: 'obligation_paid' as const,
      entityType: 'obligation' as const,
      entityId: obligation.id,
      summary: expenseTx
        ? `Pagó obligación "${obligation.title}" (${expenseTx.receiptNumber}) por $${expenseTx.amount.toLocaleString('es-CO')} (período ${paidMonth})`
        : `Marcó como pagada la obligación "${obligation.title}" para el período ${paidMonth}`,
      afterData: expenseTx ? serializeTransactionAuditSnapshot(expenseTx) : undefined,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          transactions: expenseTx
            ? [expenseTx, ...prev.transactions.filter((t) => t.id !== expenseTx!.id)].sort(
                (a, b) => (b.date || '').localeCompare(a.date || '')
              )
            : prev.transactions,
          obligations: prev.obligations.map((o) =>
            o.id === updatedObligation.id ? updatedObligation : o
          ),
        }),
        { ...auditPayload, session }
      );
      notify(
        payload.createExpenseTx
          ? `Pago de "${obligation.title}" registrado en Modo Prueba.`
          : `"${obligation.title}" marcada como pagada en Modo Prueba.`,
        'success'
      );
      return;
    }

    try {
      await payObligationAtomic(updatedObligation, expenseTx, paidMonth, { ...auditPayload, session });
      notify(
        payload.createExpenseTx
          ? `Pago de "${obligation.title}" guardado atómicamente en el Libro de Egresos.`
          : `"${obligation.title}" marcada como pagada para ${paidMonth}.`,
        'success'
      );
    } catch (err) {
      setTransactions(prevTransactions);
      setObligations(prevObligations);
      if (err instanceof ObligationAlreadyPaidError) {
        notify(err.message, 'warning');
        return;
      }
      if (err instanceof OfflineReadOnlyError) {
        notify(err.message, 'warning');
        return;
      }
      console.error('Error pagando obligación atómicamente:', err);
      notify('No se pudo registrar el pago en la nube. Se revirtió el cambio local.', 'error');
      throw err;
    }
  };

  // Unmark Paid Status for Current Month
  const handleUnmarkObligationPaid = (obligation: Obligation) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) return;
    openConfirm(
      {
        title: 'Desmarcar pago del mes',
        message: `¿Deseas volver a marcar "${obligation.title}" como pendiente? (Si ya creaste un egreso en caja, anúlalo en el Libro de Egresos para revertir el pago automáticamente).`,
        confirmLabel: 'Marcar como pendiente',
        tone: 'default',
      },
      async () => {
        if (!assertOnlineWrite()) return;
        const prevObligations = obligations;
        const remainingPeriods = (obligation.paidPeriods || []).filter(
          (m) => m !== obligation.lastPaidMonth
        );
        const prevMonth =
          remainingPeriods.length > 0 ? remainingPeriods[remainingPeriods.length - 1] : '';
        const updated: Obligation = {
          ...obligation,
          paidPeriods: remainingPeriods,
          lastPaidMonth: prevMonth,
          lastPaidDate: '',
          lastPaidAmount: 0,
          lastPaidTransactionId: '',
          updatedAt: new Date().toISOString(),
        };
        setObligations((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        const auditPayload = {
          action: 'obligation_saved' as const,
          entityType: 'obligation' as const,
          entityId: updated.id,
          summary: `Reabrió estado pendiente de "${obligation.title}" (período ${obligation.lastPaidMonth || 'actual'})`,
        };
        if (isSandbox) {
          commitSandbox(
            (prev) => ({
              ...prev,
              obligations: prev.obligations.map((o) => (o.id === updated.id ? updated : o)),
            }),
            { ...auditPayload, session }
          );
          notify(`"${obligation.title}" marcada como pendiente en Modo Prueba.`, 'info');
          return;
        }
        try {
          await saveObligationWithAudit(updated, { ...auditPayload, session });
          notify(`"${obligation.title}" marcada nuevamente como pendiente.`, 'info');
        } catch {
          setObligations(prevObligations);
          notify('No se pudo actualizar en la nube.', 'error');
        }
      }
    );
  };

  // Register newly created budget categories in batch ONLY when the user explicitly saves the full budget file
  const handleRegisterBudgetCategories = async (newCategories: CategoryDefinition[]) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin || newCategories.length === 0) return;
    const currentCatalog = resolveCategoriesCatalog(config.customCategories);
    const existingIds = new Set(currentCatalog.map((c) => c.id));
    const toAdd = newCategories.filter((c) => !existingIds.has(c.id));
    if (toAdd.length === 0) return;

    const updatedConfig: ChurchConfig = {
      ...config,
      customCategories: [...currentCatalog, ...toAdd],
      updatedAt: new Date().toISOString(),
    };
    setConfig(updatedConfig);

    const auditPayload = {
      action: 'config_updated' as const,
      entityType: 'config' as const,
      entityId: 'main',
      summary: `Registró ${toAdd.length} categoría(s) nueva(s) desde el presupuesto`,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({ ...prev, config: updatedConfig }),
        { ...auditPayload, session }
      );
      return;
    }

    try {
      await saveChurchConfigWithAudit(updatedConfig, { ...auditPayload, session });
    } catch (err) {
      console.warn('No se pudieron sincronizar las categorías del presupuesto en configuración:', err);
    }
  };

  // Save Annual Budget Handler (Admin Only; Locked on Save, Audited Correction Only Once Frozen)
  const handleSaveBudget = async (budget: AnnualBudget) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden editar el presupuesto anual.', 'error');
      return;
    }

    const existing = budgets.find((b) => b.id === budget.id || b.year === budget.year);
    const isCorrectiveEdit = Boolean(existing?.isFrozen);

    if (isCorrectiveEdit) {
      const reason = (budget.lastEditReason || '').trim();
      if (!budget.isFrozen || reason.length < 5) {
        notify(
          `El presupuesto de ${budget.year} está congelado. Para corregirlo, usa "Editar Presupuesto" e indica el motivo de la corrección.`,
          'error'
        );
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const securedBudget: AnnualBudget = isCorrectiveEdit
      ? {
          ...budget,
          isFrozen: true,
          frozenBy: existing?.frozenBy || budget.frozenBy || session.name,
          frozenByUid: existing?.frozenByUid || budget.frozenByUid || session.uid || '',
          frozenAt: existing?.frozenAt || budget.frozenAt || nowIso,
          lastEditedBy: budget.lastEditedBy || session.name,
          lastEditedByUid: session.uid || budget.lastEditedByUid || '',
          lastEditedAt: budget.lastEditedAt || nowIso,
          revisionCount: Math.max(
            (existing?.revisionCount || 1) + 1,
            Number(budget.revisionCount) || 2
          ),
        }
      : budget.isFrozen
      ? {
          ...budget,
          frozenBy: budget.frozenBy || session.name,
          frozenByUid: session.uid || budget.frozenByUid || '',
          frozenAt: budget.frozenAt || nowIso,
          revisionCount: Math.max(1, Number(budget.revisionCount) || 1),
        }
      : budget;

    const prevBudgets = budgets;
    setBudgets((prev) =>
      [securedBudget, ...prev.filter((b) => b.id !== securedBudget.id)].sort(
        (a, b) => b.year - a.year
      )
    );

    const isFreezingNow = Boolean(securedBudget.isFrozen);
    const auditAction: AuditActionType = isCorrectiveEdit
      ? 'budget_corrected'
      : isFreezingNow
      ? 'budget_frozen'
      : 'budget_updated';
    const pctTag = `${securedBudget.defaultProjectionPercent >= 0 ? '+' : ''}${securedBudget.defaultProjectionPercent}%`;
    const auditSummary = isCorrectiveEdit
      ? `Corrigió y re-congeló el presupuesto anual ${securedBudget.year} (Revisión #${securedBudget.revisionCount || 2} · Proyección ${pctTag})`
      : isFreezingNow
      ? `Estableció y congeló el presupuesto anual ${securedBudget.year} (Proyección ${pctTag})${securedBudget.approvalReference ? ` · ${securedBudget.approvalReference}` : ''}`
      : `Actualizó el borrador del presupuesto anual ${securedBudget.year}`;

    const auditPayload = {
      action: auditAction,
      entityType: 'budget' as const,
      entityId: securedBudget.id,
      summary: auditSummary,
      reason: isCorrectiveEdit ? securedBudget.lastEditReason : undefined,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          budgets: [securedBudget, ...prev.budgets.filter((b) => b.id !== securedBudget.id)].sort(
            (a, b) => b.year - a.year
          ),
        }),
        { ...auditPayload, session }
      );
      notify(
        isCorrectiveEdit
          ? `Corrección de presupuesto ${securedBudget.year} guardada en Modo Prueba.`
          : `Presupuesto anual ${securedBudget.year} guardado en Modo Prueba.`,
        'success'
      );
      return;
    }

    try {
      await saveBudgetWithAudit(securedBudget, { ...auditPayload, session });
      notify(
        isCorrectiveEdit
          ? `Corrección guardada: el presupuesto ${securedBudget.year} volvió a quedar congelado en la nube.`
          : isFreezingNow
          ? `Presupuesto anual ${securedBudget.year} guardado y congelado en la nube.`
          : `Presupuesto anual ${securedBudget.year} guardado en la nube.`,
        'success'
      );
    } catch (err) {
      console.error('Error guardando presupuesto en Firestore:', err);
      setBudgets(prevBudgets);
      notify('No se pudo guardar el presupuesto en la nube. Verifica tu conexión.', 'error');
      throw err;
    }
  };

  // Batch Save Multiple Incomes Handler (atomic consecutive sequence + atomic batch audit!)
  const handleSaveBatchIncomes = async (batchTxs: Transaction[]) => {
    if (!assertOnlineWrite()) return;
    if (!canWrite) {
      notify('Tu perfil es de solo lectura.', 'error');
      return;
    }
    if (batchTxs.length === 0) return;

    const blocked = batchTxs.find((tx) => isDateInClosedPeriod(tx.date, config.closedPeriodUntil));
    if (blocked) {
      notify(
        `El período hasta ${config.closedPeriodUntil} está cerrado. No se puede guardar el lote con fecha ${blocked.date}.`,
        'error'
      );
      return;
    }

    let atomicNumbers: string[];
    if (isSandbox) {
      atomicNumbers = allocateSandboxReceiptNumbers('income', batchTxs.length, transactions);
    } else {
      try {
        const alloc = await allocateAtomicReceiptNumbers('income', batchTxs.length, transactions);
        atomicNumbers = alloc.numbers;
      } catch (err) {
        if (err instanceof OfflineReadOnlyError) {
          notify(err.message, 'warning');
          return;
        }
        notify(
          'No se pudieron asignar los consecutivos del lote en el servidor. Intenta nuevamente.',
          'error'
        );
        throw err;
      }
    }

    const securedBatch: Transaction[] = batchTxs.map((tx, idx) => ({
      ...tx,
      receiptNumber: atomicNumbers[idx] || tx.receiptNumber,
      recordedBy: session.name,
      recordedByRole: session.role,
      recordedByUid: session.uid || tx.recordedByUid,
      status: canAdmin ? 'aprobado' : 'pendiente_revision',
    }));

    const prevTransactions = transactions;
    setTransactions((prev) => {
      const ids = new Set(securedBatch.map((t) => t.id));
      return [...securedBatch, ...prev.filter((t) => !ids.has(t.id))].sort((a, b) => {
        const dateCmp = (b.date || '').localeCompare(a.date || '');
        if (dateCmp !== 0) return dateCmp;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
    });

    const batchTotal = securedBatch.reduce((s, t) => s + t.amount, 0);
    const batchSummary = `Registró ingreso múltiple (${securedBatch.length} sobres: ${securedBatch[0].receiptNumber} a ${securedBatch[securedBatch.length - 1].receiptNumber}) por $${batchTotal.toLocaleString('es-CO')}`;

    const auditPayload = {
      action: 'batch_incomes_created' as const,
      entityType: 'transaction' as const,
      entityId: securedBatch[0].id,
      summary: batchSummary,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => {
          const ids = new Set(securedBatch.map((t) => t.id));
          return {
            ...prev,
            transactions: [...securedBatch, ...prev.transactions.filter((t) => !ids.has(t.id))].sort(
              (a, b) => {
                const dateCmp = (b.date || '').localeCompare(a.date || '');
                if (dateCmp !== 0) return dateCmp;
                return (b.createdAt || '').localeCompare(a.createdAt || '');
              }
            ),
          };
        },
        { ...auditPayload, session }
      );
      notify(
        `${securedBatch.length} ingreso(s) guardados en Modo Prueba (${securedBatch[0].receiptNumber} – ${securedBatch[securedBatch.length - 1].receiptNumber}).`,
        'success'
      );
      return;
    }

    try {
      await saveTransactionsBatchWithAudit(securedBatch, { ...auditPayload, session });
      notify(
        canAdmin
          ? `${securedBatch.length} ingreso(s) guardados atómicamente en la nube (${securedBatch[0].receiptNumber} – ${securedBatch[securedBatch.length - 1].receiptNumber}).`
          : `${securedBatch.length} ingreso(s) guardados (pendientes de revisión por Tesorero/Pastor).`,
        'success'
      );
    } catch (err) {
      console.error('Error guardando ingresos múltiples en Firestore:', err);
      setTransactions(prevTransactions);
      notify('No se pudo guardar el lote de ingresos en la nube. Se revirtió el cambio local.', 'error');
      throw err;
    }
  };

  // Save Cash & Bank Reconciliation Handler (Admin Only, Atomic Batch Audit)
  const handleSaveReconciliation = async (rec: CashBankReconciliation) => {
    if (!assertOnlineWrite()) return;
    if (!canAdmin) {
      notify('Solo los administradores pueden guardar actas de arqueo y conciliación.', 'error');
      return;
    }
    const prevRecs = reconciliations;
    setReconciliations((prev) =>
      [rec, ...prev.filter((r) => r.id !== rec.id)].sort((a, b) =>
        (b.auditDate || '').localeCompare(a.auditDate || '')
      )
    );

    const auditPayload = {
      action: 'reconciliation_created' as const,
      entityType: 'reconciliation' as const,
      entityId: rec.id,
      summary: `Guardó conciliación "${rec.periodLabel}" (corte ${rec.cutoffDate}, estado: ${rec.status})`,
    };

    if (isSandbox) {
      commitSandbox(
        (prev) => ({
          ...prev,
          reconciliations: [rec, ...prev.reconciliations.filter((r) => r.id !== rec.id)].sort(
            (a, b) => (b.auditDate || '').localeCompare(a.auditDate || '')
          ),
        }),
        { ...auditPayload, session }
      );
      notify(`Acta de conciliación "${rec.periodLabel}" guardada en Modo Prueba.`, 'success');
      return;
    }

    try {
      await saveReconciliationWithAudit(rec, { ...auditPayload, session });
      notify(`Acta de arqueo y conciliación "${rec.periodLabel}" guardada en la nube.`, 'success');
    } catch (err) {
      console.error('Error guardando conciliación en Firestore:', err);
      setReconciliations(prevRecs);
      notify('No se pudo guardar el acta de conciliación en la nube. Verifica tu conexión.', 'error');
      throw err;
    }
  };

  const handleExportAllExcel = async () => {
    try {
      await exportDenominationalExcel(transactions, actas, members, config);
      notify('Archivo Excel oficial generado y descargado.', 'success');
    } catch {
      notify('No se pudo generar el archivo Excel oficial.', 'error');
    }
  };

  const lazyFallback = (
    <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
      Cargando módulo contable...
    </div>
  );

  const showMobileQuickMode = shouldShowMobileQuickMode({
    preference: quickModePref,
    isMobileViewport,
    isReadOnlyRevisor: isRevisor,
  });

  const handleOpenFullApp = (targetTab: NavTabId = 'dashboard') => {
    setQuickModePref('off');
    setSavedMobileQuickModePreference('off');
    handleSelectTab(targetTab);
  };

  const handleEnterQuickMode = () => {
    setQuickModePref('on');
    setSavedMobileQuickModePreference('on');
  };

  return (
    <>
      <AppShell
        config={config}
        session={session}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenIncomeModal={() => {
          if (!canWrite) return;
          setTransactionToEdit(null);
          setIsIncomeModalOpen(true);
        }}
        onOpenExpenseModal={() => {
          if (!canWrite) return;
          setTransactionToEdit(null);
          setIsExpenseModalOpen(true);
        }}
        onOpenCashCountModal={() => {
          if (!canWrite) return;
          setIsCashCountModalOpen(true);
        }}
        onExportExcel={() => void handleExportAllExcel()}
        onOpenChangePassword={() => setIsChangePasswordOpen(true)}
        onLogout={handleLogout}
        obligationsAlertCount={obligationsAlertCount}
        pendingReviewCount={pendingReviewCount}
        canWrite={canWrite}
        isReadOnlyRevisor={isRevisor}
        appMode={appMode}
        sandboxRoleId={sandboxRoleId}
        onSwitchAppMode={handleSwitchAppMode}
        onChangeSandboxRole={handleChangeSandboxRole}
        onResetSandbox={handleResetSandbox}
        quickModeActive={showMobileQuickMode}
        onEnterQuickMode={!isRevisor ? handleEnterQuickMode : undefined}
      >
        {showMobileQuickMode ? (
          <MobileQuickHome
            config={config}
            session={session}
            transactions={transactions}
            canWrite={canWrite}
            isSandbox={isSandbox}
            pendingReviewCount={pendingReviewCount}
            onOpenIncomeModal={() => {
              if (!canWrite) return;
              setTransactionToEdit(null);
              setIsIncomeModalOpen(true);
            }}
            onOpenBatchIncomeModal={() => {
              if (!canWrite) return;
              setIsBatchIncomeModalOpen(true);
            }}
            onOpenCashCountModal={() => {
              if (!canWrite) return;
              setIsCashCountModalOpen(true);
            }}
            onOpenExpenseModal={() => {
              if (!canWrite) return;
              setTransactionToEdit(null);
              setIsExpenseModalOpen(true);
            }}
            onSelectTransactionForPrint={(tx) => setSelectedTxForPrint(tx)}
            onOpenFullApp={(targetTab) => handleOpenFullApp(targetTab)}
            onSwitchToProduction={() => handleSwitchAppMode('production')}
            onLogout={handleLogout}
          />
        ) : (
        <Suspense fallback={lazyFallback}>
          {activeTab === 'dashboard' && (
            <DashboardView
              transactions={transactions}
              actas={actas}
              obligations={obligations}
              config={config}
              canWrite={canWrite}
              canAdmin={canAdmin}
              isLoading={isLoading}
              onOpenIncomeModal={() => {
                setTransactionToEdit(null);
                setIsIncomeModalOpen(true);
              }}
              onOpenExpenseModal={() => {
                setTransactionToEdit(null);
                setIsExpenseModalOpen(true);
              }}
              onOpenCashCountModal={() => setIsCashCountModalOpen(true)}
              onSelectTransactionForPrint={(tx) => setSelectedTxForPrint(tx)}
              onGoToTab={setActiveTab}
            />
          )}

          {activeTab === 'incomes' && (
            <IncomesView
              transactions={transactions}
              config={config}
              canAdmin={canAdmin}
              canWrite={canWrite}
              currentUserUid={session.uid}
              isReadOnlyRevisor={isRevisor}
              onOpenIncomeModal={() => {
                setTransactionToEdit(null);
                setIsIncomeModalOpen(true);
              }}
              onOpenBatchIncomeModal={() => setIsBatchIncomeModalOpen(true)}
              onSelectTransactionForPrint={(tx) => setSelectedTxForPrint(tx)}
              onVoidTransaction={handleRequestVoidTransaction}
              onEditTransaction={handleOpenEditTransaction}
              onApproveTransaction={handleApproveTransaction}
              onNotify={notify}
            />
          )}

          {activeTab === 'expenses' && (
            <ExpensesView
              transactions={transactions}
              config={config}
              canAdmin={canAdmin}
              canWrite={canWrite}
              currentUserUid={session.uid}
              onOpenExpenseModal={() => {
                setTransactionToEdit(null);
                setIsExpenseModalOpen(true);
              }}
              onSelectTransactionForPrint={(tx) => setSelectedTxForPrint(tx)}
              onVoidTransaction={handleRequestVoidTransaction}
              onEditTransaction={handleOpenEditTransaction}
              onApproveTransaction={handleApproveTransaction}
            />
          )}

          {activeTab === 'ledger' && (
            <ConsolidatedLedgerView
              transactions={transactions}
              config={config}
              canWrite={canWrite}
              onOpenTransferModal={() => setIsTransferModalOpen(true)}
              onNotify={notify}
            />
          )}

          {activeTab === 'obligations' && (
            <ObligationsView
              obligations={obligations}
              config={config}
              canAdmin={canAdmin}
              canWrite={canWrite}
              onOpenNewObligation={(draft) => {
                setObligationToEdit(null);
                setObligationDraft(draft || null);
                setIsObligationModalOpen(true);
              }}
              onEditObligation={(ob) => {
                setObligationDraft(null);
                setObligationToEdit(ob);
                setIsObligationModalOpen(true);
              }}
              onDeleteObligation={handleRequestDeleteObligation}
              onToggleAlarm={handleToggleObligationAlarm}
              onOpenPayModal={(ob) => setObligationToPay(ob)}
              onUnmarkPaid={handleUnmarkObligationPaid}
              onTestAlarm={() => setAlarmTestSignal((s) => s + 1)}
              onNotify={notify}
            />
          )}

          {activeTab === 'budget' && (
            <BudgetView
              budgets={budgets}
              transactions={transactions}
              config={config}
              session={session}
              onSaveBudget={handleSaveBudget}
              onRegisterCategories={handleRegisterBudgetCategories}
              onUnsavedChangesChange={setHasUnsavedBudgetChanges}
              onGoToSettings={() => handleSelectTab('settings')}
              onNotify={notify}
              isSandboxMode={isSandbox}
            />
          )}

          {activeTab === 'actas' && (
            <ActasView
              actas={actas}
              config={config}
              canAdmin={canAdmin}
              canWrite={canWrite}
              onOpenCashCountModal={() => setIsCashCountModalOpen(true)}
              onVoidActa={handleRequestVoidActa}
            />
          )}

          {activeTab === 'reconciliation' && (
            <ReconciliationView
              transactions={transactions}
              reconciliations={reconciliations}
              config={config}
              session={session}
              canAdmin={canAdmin}
              onSaveReconciliation={handleSaveReconciliation}
              onVoidReconciliation={handleRequestVoidReconciliation}
              onClosePeriodAtCutoff={handleClosePeriodAtCutoff}
              onNotify={notify}
            />
          )}

          {activeTab === 'members' && (
            <MembersView
              members={members}
              transactions={transactions}
              config={config}
              canAdmin={canAdmin}
              canWrite={canWrite}
              onSaveMember={handleSaveMember}
              onImportMembers={handleImportMembers}
              onDeleteMember={handleRequestDeleteMember}
              onNotify={notify}
            />
          )}

          {activeTab === 'report' && (
            <DenominationalReportView
              transactions={transactions}
              actas={actas}
              members={members}
              config={config}
              canAdmin={canAdmin}
              onImportTransactions={handleImportTransactions}
              onNotify={notify}
            />
          )}

          {activeTab === 'manual' && (
            <UserManualView
              config={config}
              onOpenCashCountModal={() => {
                if (canWrite) setIsCashCountModalOpen(true);
              }}
              onGoToTab={setActiveTab}
              onNotify={notify}
            />
          )}

          {activeTab === 'users' && canAdmin && (
            <UsersManagementView
              config={config}
              session={session}
              authorizedUsers={authorizedUsers}
              onSaveAuthorizedUser={handleSaveAuthorizedUser}
              onDeleteAuthorizedUser={handleRequestDeleteAuthorizedUser}
              onOpenChangePasswordModal={() => setIsChangePasswordOpen(true)}
              onNotify={notify}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              config={config}
              transactions={transactions}
              session={session}
              authorizedUsers={authorizedUsers}
              auditLogs={auditLogs}
              isReadOnlyRevisor={isRevisor}
              appMode={appMode}
              backupCounts={{
                transactions: transactions.length,
                actas: actas.length,
                members: members.length,
                obligations: obligations.length,
                budgets: budgets.length,
                reconciliations: reconciliations.length,
                authorizedUsers: authorizedUsers.length,
                auditLogs: auditLogs.length,
              }}
              onDownloadBackup={handleDownloadBackup}
              onSaveConfig={handleSaveConfig}
              onGoToUsers={() => handleSelectTab('users')}
              onOpenChangePasswordModal={() => setIsChangePasswordOpen(true)}
              onLogout={handleLogout}
              onNotify={notify}
            />
          )}
        </Suspense>
        )}
      </AppShell>

      {/* Modals */}
      <TransactionModal
        isOpen={isIncomeModalOpen}
        initialType="income"
        transactionToEdit={transactionToEdit}
        onClose={() => {
          setIsIncomeModalOpen(false);
          setTransactionToEdit(null);
        }}
        members={members}
        transactions={transactions}
        config={config}
        session={session}
        onSaveTransaction={handleSaveTransaction}
      />

      <BatchIncomeModal
        isOpen={isBatchIncomeModalOpen}
        onClose={() => setIsBatchIncomeModalOpen(false)}
        members={members}
        transactions={transactions}
        config={config}
        session={session}
        onSaveTransactionsBatch={handleSaveBatchIncomes}
      />

      <TransactionModal
        isOpen={isExpenseModalOpen}
        initialType="expense"
        transactionToEdit={transactionToEdit}
        onClose={() => {
          setIsExpenseModalOpen(false);
          setTransactionToEdit(null);
        }}
        members={members}
        transactions={transactions}
        config={config}
        session={session}
        onSaveTransaction={handleSaveTransaction}
      />

      <TransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        transactions={transactions}
        config={config}
        session={session}
        onSaveTransfer={handleSaveTransfer}
      />

      <CashCountModal
        isOpen={isCashCountModalOpen}
        onClose={() => setIsCashCountModalOpen(false)}
        config={config}
        session={session}
        onSaveActa={handleSaveActa}
      />

      <ReceiptPrintModal
        isOpen={!!selectedTxForPrint}
        onClose={() => setSelectedTxForPrint(null)}
        transaction={selectedTxForPrint}
        config={config}
      />

      <ObligationModal
        isOpen={isObligationModalOpen}
        obligationToEdit={obligationToEdit}
        initialDraft={obligationDraft}
        config={config}
        session={session}
        onClose={() => {
          setIsObligationModalOpen(false);
          setObligationToEdit(null);
          setObligationDraft(null);
        }}
        onSaveObligation={handleSaveObligation}
      />

      <PayObligationModal
        obligation={obligationToPay}
        transactions={transactions}
        config={config}
        onClose={() => setObligationToPay(null)}
        onConfirmPay={handlePayObligation}
      />

      <ObligationAlarmBanner
        obligations={obligations}
        config={config}
        enabled={authState === 'authenticated'}
        testSignal={alarmTestSignal}
        onGoToPay={(ob) => {
          if (canWrite) setObligationToPay(ob);
        }}
        onGoToObligations={() => setActiveTab('obligations')}
      />

      {/* Change Password Modal (Firebase Auth) */}
      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        onClose={() => setIsChangePasswordOpen(false)}
        userEmail={session.email || ''}
        userName={session.name}
      />

      {/* Soft-Void Reason Modal (Admin Only) */}
      <VoidReasonModal
        isOpen={Boolean(voidTarget)}
        title={
          voidTarget?.kind === 'acta'
            ? 'Anular acta de conteo'
            : voidTarget?.kind === 'reconciliation'
            ? 'Anular acta de conciliación'
            : voidTarget?.tx.type === 'income'
            ? 'Anular ingreso'
            : voidTarget?.tx.type === 'transfer'
            ? 'Anular traslado interno'
            : 'Anular egreso'
        }
        subtitle={
          voidTarget?.kind === 'acta'
            ? `Acta del ${voidTarget.acta.date} — ${voidTarget.acta.serviceName}`
            : voidTarget?.kind === 'reconciliation'
            ? `Conciliación "${voidTarget.rec.periodLabel}" (corte ${voidTarget.rec.cutoffDate})`
            : voidTarget
            ? `${voidTarget.tx.receiptNumber} · ${voidTarget.tx.memberOrPayee} ($${voidTarget.tx.amount.toLocaleString('es-CO')})`
            : ''
        }
        checkboxLabel={
          voidTarget?.kind === 'acta' && voidTarget.linkedTxs.length > 0
            ? `Anular también los ${voidTarget.linkedTxs.length} ingreso(s) generados automáticamente por esta acta.`
            : undefined
        }
        defaultChecked={voidTarget?.kind === 'acta' && voidTarget.linkedTxs.length > 0}
        onCancel={() => setVoidTarget(null)}
        onConfirm={handleConfirmVoid}
      />

      {/* Accessible Confirm Dialog & Toast Container */}
      <ConfirmDialog
        options={confirmOptions}
        checked={confirmChecked}
        onCheckedChange={setConfirmChecked}
        onConfirm={handleConfirmAccept}
        onCancel={handleConfirmCancel}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      <OfflineIndicator />
    </>
  );
}
