import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDoc,
  writeBatch,
  runTransaction,
  serverTimestamp,
  query,
  orderBy,
  limit,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import {
  Transaction,
  ActaConteo,
  Member,
  ChurchConfig,
  Obligation,
  AnnualBudget,
  CashBankReconciliation,
  AuthorizedUser,
  AuditLogEntry,
  AuditActionType,
  AppUserSession,
  ReceiptCounter,
  TransactionType,
} from '../types/treasury';
import { DEFAULT_CHURCH_CONFIG } from '../utils/constants';
import { sanitizeFirestoreData } from '../utils/firestoreSanitizer';
import {
  formatConsecutiveNumber,
  getMaxConsecutiveNumber,
  normalizeEmail,
  serializeTransactionAuditSnapshot,
} from '../utils/auditAndAuth';

const TX_COLLECTION = 'transactions';
const ACTAS_COLLECTION = 'actasConteo';
const MEMBERS_COLLECTION = 'members';
const CONFIG_COLLECTION = 'churchConfig';
const AUTHORIZED_USERS_COLLECTION = 'authorizedUsers';
const AUDIT_LOGS_COLLECTION = 'auditLogs';
const COUNTERS_COLLECTION = 'counters';
const OBLIGATIONS_COLLECTION = 'obligations';
const BUDGETS_COLLECTION = 'budgets';
const RECONCILIATIONS_COLLECTION = 'reconciliations';
const CONFIG_DOC_ID = 'main';
const RECEIPTS_COUNTER_DOC_ID = 'receipts';

const BATCH_LIMIT = 380;

const LEGACY_CACHE_KEYS = [
  'ekklesia_cache_transactions_v1',
  'ekklesia_cache_actas_v1',
  'ekklesia_cache_members_v1',
  'ekklesia_cache_config_v1',
  'ekklesia_cache_obligations_v1',
  'ekklesia_cache_budgets_v1',
  'ekklesia_cache_reconciliations_v1',
  'ekklesia_cache_credentials_v1',
  'ekklesia_session_v1',
] as const;

/**
 * Purges any legacy plaintext localStorage caches (Ley 1581 PII hardening).
 * Offline persistence is handled natively by Firestore's IndexedDB persistentLocalCache.
 */
export function clearAllLocalCaches(): void {
  try {
    LEGACY_CACHE_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage access errors
  }
}

export class OfflineReadOnlyError extends Error {
  constructor(
    message: string = 'Sin conexión a internet (modo solo lectura). Recupera la señal para guardar cambios financieros.'
  ) {
    super(message);
    this.name = 'OfflineReadOnlyError';
  }
}

export class ObligationAlreadyPaidError extends Error {
  constructor(periodMonth: string) {
    super(`Esta obligación ya registra un pago activo para el período ${periodMonth}.`);
    this.name = 'ObligationAlreadyPaidError';
  }
}

export function assertOnlineForWrite(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new OfflineReadOnlyError();
  }
}

export interface AuditLogInput {
  action: AuditActionType;
  entityType: AuditLogEntry['entityType'];
  entityId: string;
  summary: string;
  session: AppUserSession;
  reason?: string;
  beforeData?: string;
  afterData?: string;
}

function buildAuditLogRecord(params: AuditLogInput): { id: string; payload: Record<string, unknown> } {
  if (!params.session.uid || !params.session.email) {
    throw new Error('Sesión inválida: no se puede registrar una operación sin autor autenticado en auditoría.');
  }
  const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const payload: Record<string, unknown> = {
    id,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId.slice(0, 160),
    summary: params.summary.slice(0, 400),
    ...(params.reason ? { reason: params.reason.trim().slice(0, 400) } : {}),
    ...(params.beforeData ? { beforeData: params.beforeData.slice(0, 1500) } : {}),
    ...(params.afterData ? { afterData: params.afterData.slice(0, 1500) } : {}),
    actorName: (params.session.name || 'Usuario').slice(0, 120),
    actorEmail: normalizeEmail(params.session.email),
    actorRole: (params.session.role || 'Auxiliar 1').slice(0, 80),
    actorUid: params.session.uid,
    createdAt: new Date().toISOString(),
    serverCreatedAt: serverTimestamp(),
  };
  return { id, payload };
}

function extractIsoTimestamp(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    const dt = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(dt.getTime()) ? undefined : dt.toISOString();
  }
  return undefined;
}

/**
 * Ensures initial church configuration document exists in Firestore (only called when authenticated).
 */
export async function initializeDatabaseIfEmpty(canWriteConfig: boolean): Promise<ChurchConfig> {
  clearAllLocalCaches();
  try {
    const configRef = doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID);
    const configSnap = await getDoc(configRef);
    if (!configSnap.exists()) {
      if (canWriteConfig) {
        await setDoc(configRef, sanitizeFirestoreData(DEFAULT_CHURCH_CONFIG));
      }
      return DEFAULT_CHURCH_CONFIG;
    }
    return configSnap.data() as ChurchConfig;
  } catch (error) {
    console.warn('Initial config check completed with default fallback:', error);
    return DEFAULT_CHURCH_CONFIG;
  }
}

// =========================================================================
// Authorized Users & RBAC Allowlist
// =========================================================================

export async function fetchAuthorizedUser(email: string): Promise<AuthorizedUser | null> {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;
  try {
    const snap = await getDoc(doc(db, AUTHORIZED_USERS_COLLECTION, cleanEmail));
    if (!snap.exists()) return null;
    const data = snap.data() as AuthorizedUser;
    return { ...data, id: snap.id, email: normalizeEmail(data.email || snap.id) };
  } catch (error) {
    console.warn('Could not read authorized user record:', error);
    return null;
  }
}

export function subscribeToAuthorizedUsers(
  callback: (users: AuthorizedUser[]) => void
): () => void {
  try {
    const colRef = collection(db, AUTHORIZED_USERS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: AuthorizedUser[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as AuthorizedUser;
          list.push({ ...data, id: d.id, email: normalizeEmail(data.email || d.id) });
        });
        list.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for authorizedUsers:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start authorizedUsers subscription:', error);
    return () => {};
  }
}

export async function saveAuthorizedUserWithAudit(
  user: AuthorizedUser,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const cleanEmail = normalizeEmail(user.email || user.id);
  const path = `${AUTHORIZED_USERS_COLLECTION}/${cleanEmail}`;
  const now = new Date().toISOString();
  const cleanPhone = (user.phone || '').trim().slice(0, 40);
  const payload: AuthorizedUser = {
    ...user,
    id: cleanEmail,
    email: cleanEmail,
    displayName: user.displayName.trim().slice(0, 120),
    phone: cleanPhone || undefined,
    isAdmin: user.roleId === 'revisor' ? false : user.isAdmin,
    createdAt: user.createdAt || now,
    updatedAt: now,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, AUTHORIZED_USERS_COLLECTION, cleanEmail), sanitizeFirestoreData(payload), {
      merge: false,
    });
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAuthorizedUserWithAudit(
  email: string,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const cleanEmail = normalizeEmail(email);
  const path = `${AUTHORIZED_USERS_COLLECTION}/${cleanEmail}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, AUTHORIZED_USERS_COLLECTION, cleanEmail));
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// Immutable Audit Log (Append-Only with Authoritative Server Timestamp)
// =========================================================================

export async function appendAuditLog(params: AuditLogInput): Promise<void> {
  assertOnlineForWrite();
  const auditRecord = buildAuditLogRecord(params);
  const path = `${AUDIT_LOGS_COLLECTION}/${auditRecord.id}`;
  try {
    await setDoc(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToAuditLogs(
  callback: (logs: AuditLogEntry[]) => void,
  maxItems: number = 150
): () => void {
  try {
    const q = query(
      collection(db, AUDIT_LOGS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: AuditLogEntry[] = [];
        snapshot.forEach((d) => {
          const raw = d.data() as Record<string, unknown>;
          const serverIso = extractIsoTimestamp(raw.serverCreatedAt);
          const createdIso = extractIsoTimestamp(raw.createdAt) || serverIso || '';
          list.push({
            ...(raw as unknown as AuditLogEntry),
            id: d.id,
            createdAt: serverIso || createdIso,
            ...(serverIso ? { serverCreatedAt: serverIso } : {}),
          });
        });
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for auditLogs:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start auditLogs subscription:', error);
    return () => {};
  }
}

// =========================================================================
// Atomic Consecutive Receipt Number Allocator
// =========================================================================

export interface AtomicReceiptAllocationResult {
  numbers: string[];
  usedOfflineFallback: boolean;
}

/**
 * Reserves `count` strictly sequential receipt numbers atomically via a Firestore Transaction
 * so two concurrent treasury assistants can never receive the same ING-XXXX, EGR-XXXX, or TRL-XXXX code.
 * Strict offline read-only policy (P0-09 / F-08): refuses to fabricate local fallback receipt numbers
 * when offline or when the atomic server counter transaction fails.
 */
export async function allocateAtomicReceiptNumbers(
  type: TransactionType,
  count: number,
  fallbackTransactions: Transaction[]
): Promise<AtomicReceiptAllocationResult> {
  assertOnlineForWrite();
  const safeCount = Math.max(1, Math.min(200, Math.floor(count)));
  const localMaxIncome = getMaxConsecutiveNumber(fallbackTransactions, 'income');
  const localMaxExpense = getMaxConsecutiveNumber(fallbackTransactions, 'expense');
  const localMaxTransfer = getMaxConsecutiveNumber(fallbackTransactions, 'transfer');
  const counterRef = doc(db, COUNTERS_COLLECTION, RECEIPTS_COUNTER_DOC_ID);

  const startNumber = await runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef);
    const current: ReceiptCounter = snap.exists()
      ? (snap.data() as ReceiptCounter)
      : {
          lastIncomeNumber: localMaxIncome,
          lastExpenseNumber: localMaxExpense,
          lastTransferNumber: localMaxTransfer,
          updatedAt: new Date().toISOString(),
        };

    const baseIncome = Math.max(Number(current.lastIncomeNumber) || 0, localMaxIncome);
    const baseExpense = Math.max(Number(current.lastExpenseNumber) || 0, localMaxExpense);
    const baseTransfer = Math.max(Number(current.lastTransferNumber) || 0, localMaxTransfer);

    const nextPayload: ReceiptCounter = {
      lastIncomeNumber: type === 'income' ? baseIncome + safeCount : baseIncome,
      lastExpenseNumber: type === 'expense' ? baseExpense + safeCount : baseExpense,
      lastTransferNumber: type === 'transfer' ? baseTransfer + safeCount : baseTransfer,
      updatedAt: new Date().toISOString(),
    };

    tx.set(counterRef, nextPayload);
    if (type === 'income') return baseIncome + 1;
    if (type === 'expense') return baseExpense + 1;
    return baseTransfer + 1;
  });

  return {
    numbers: Array.from({ length: safeCount }, (_, idx) =>
      formatConsecutiveNumber(type, startNumber + idx)
    ),
    usedOfflineFallback: false,
  };
}

// =========================================================================
// Realtime Data Subscriptions (Offline persistence handled by Firestore IndexedDB)
// =========================================================================

export function subscribeToTransactions(
  callback: (transactions: Transaction[]) => void,
  onSyncState?: (connected: boolean) => void
): () => void {
  try {
    const colRef = collection(db, TX_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: Transaction[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as Transaction);
        });
        list.sort((a, b) => {
          const dateCmp = (b.date || '').localeCompare(a.date || '');
          if (dateCmp !== 0) return dateCmp;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        onSyncState?.(true);
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for transactions:', error);
        onSyncState?.(false);
      }
    );
  } catch (error) {
    console.warn('Failed to start transactions subscription:', error);
    onSyncState?.(false);
    return () => {};
  }
}

export function subscribeToActas(callback: (actas: ActaConteo[]) => void): () => void {
  try {
    const colRef = collection(db, ACTAS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: ActaConteo[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as ActaConteo);
        });
        list.sort((a, b) => {
          const dateCmp = (b.date || '').localeCompare(a.date || '');
          if (dateCmp !== 0) return dateCmp;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for actas:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start actas subscription:', error);
    return () => {};
  }
}

export function subscribeToMembers(callback: (members: Member[]) => void): () => void {
  try {
    const colRef = collection(db, MEMBERS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: Member[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as Member);
        });
        list.sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for members:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start members subscription:', error);
    return () => {};
  }
}

export function subscribeToChurchConfig(callback: (config: ChurchConfig) => void): () => void {
  try {
    const docRef = doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID);
    return onSnapshot(
      docRef,
      (snapshot) => {
        const data = snapshot.exists() ? (snapshot.data() as ChurchConfig) : DEFAULT_CHURCH_CONFIG;
        callback(data);
      },
      (error) => {
        console.warn('Realtime subscription error for config:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start config subscription:', error);
    return () => {};
  }
}

// =========================================================================
// Atomic Multi-Document Operations (writeBatch)
// =========================================================================

export async function saveTransactionWithAudit(
  tx: Transaction,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${TX_COLLECTION}/${tx.id}`;
  try {
    const batch = writeBatch(db);
    const txRef = doc(db, TX_COLLECTION, tx.id);
    batch.set(txRef, sanitizeFirestoreData({ ...tx, updatedAt: new Date().toISOString() }), {
      merge: true,
    });
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTransactionsBatchWithAudit(
  txList: Transaction[],
  auditInput?: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  if (!txList || txList.length === 0) return;
  const now = new Date().toISOString();
  const totalChunks = Math.ceil(txList.length / BATCH_LIMIT);

  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
    const chunk = txList.slice(chunkIdx * BATCH_LIMIT, (chunkIdx + 1) * BATCH_LIMIT);
    try {
      const batch = writeBatch(db);
      for (const tx of chunk) {
        const docRef = doc(db, TX_COLLECTION, tx.id);
        batch.set(docRef, sanitizeFirestoreData({ ...tx, updatedAt: now }), { merge: true });
      }
      if (chunkIdx === totalChunks - 1 && auditInput) {
        const auditRecord = buildAuditLogRecord(auditInput);
        batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `batch-transactions-${chunkIdx}`);
    }
  }
}

/**
 * Atomically soft-voids a Transaction, optionally reverts an associated Obligation's paid state,
 * and appends an immutable server-timestamped audit log entry in one writeBatch commit.
 */
export async function voidTransactionAtomic(
  tx: Transaction,
  reason: string,
  session: AppUserSession,
  revertedObligation?: Obligation | null
): Promise<void> {
  assertOnlineForWrite();
  const cleanReason = reason.trim();
  if (cleanReason.length < 5) {
    throw new Error('Debes indicar un motivo de anulación de al menos 5 caracteres.');
  }
  if (!session.uid) {
    throw new Error('Sesión de usuario inválida para anular movimientos.');
  }

  const now = new Date().toISOString();
  const voidedTx: Transaction = {
    ...tx,
    status: 'anulado',
    voidReason: cleanReason.slice(0, 400),
    voidedBy: session.name.slice(0, 120),
    voidedByUid: session.uid,
    voidedAt: now,
    updatedBy: session.name.slice(0, 120),
    updatedByUid: session.uid,
    updatedAt: now,
  };

  const path = `${TX_COLLECTION}/${tx.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, TX_COLLECTION, tx.id), sanitizeFirestoreData(voidedTx), { merge: true });

    if (revertedObligation) {
      batch.set(
        doc(db, OBLIGATIONS_COLLECTION, revertedObligation.id),
        sanitizeFirestoreData({ ...revertedObligation, updatedAt: now }),
        { merge: true }
      );
    }

    const typeLabel =
      tx.type === 'income' ? 'ingreso' : tx.type === 'expense' ? 'egreso' : 'traslado interno';
    const auditRecord = buildAuditLogRecord({
      action: 'transaction_voided',
      entityType: 'transaction',
      entityId: tx.id,
      summary: `Anuló ${typeLabel} ${tx.receiptNumber || tx.id} (${tx.memberOrPayee}) por $${tx.amount.toLocaleString('es-CO')}`,
      reason: cleanReason,
      beforeData: serializeTransactionAuditSnapshot(tx),
      afterData: serializeTransactionAuditSnapshot(voidedTx),
      session,
    });
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Atomically saves an Acta de Conteo, its auto-generated ledger transactions, and the audit log entry
 * in a single Firestore writeBatch so partial failures cannot orphan transactions or actas.
 */
export async function saveActaWithTransactionsAndAudit(
  acta: ActaConteo,
  autoTxs: Transaction[],
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${ACTAS_COLLECTION}/${acta.id}`;
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, ACTAS_COLLECTION, acta.id),
      sanitizeFirestoreData({ ...acta, status: acta.status || 'activa' }),
      { merge: true }
    );
    for (const tx of autoTxs) {
      batch.set(
        doc(db, TX_COLLECTION, tx.id),
        sanitizeFirestoreData({ ...tx, updatedAt: now }),
        { merge: true }
      );
    }
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Atomically soft-voids an Acta de Conteo (updating ONLY allowed void fields per firestore.rules),
 * all selected linked transactions, and logs the audit entry in a single writeBatch.
 */
export async function voidActaConteoAtomic(
  acta: ActaConteo,
  reason: string,
  session: AppUserSession,
  linkedTransactions: Transaction[] = []
): Promise<void> {
  assertOnlineForWrite();
  const cleanReason = reason.trim();
  if (cleanReason.length < 5) {
    throw new Error('Debes indicar un motivo de anulación de al menos 5 caracteres.');
  }
  if (!session.uid) {
    throw new Error('Sesión de usuario inválida para anular actas.');
  }

  const now = new Date().toISOString();
  const path = `${ACTAS_COLLECTION}/${acta.id}`;

  try {
    const batch = writeBatch(db);

    batch.update(doc(db, ACTAS_COLLECTION, acta.id), {
      status: 'anulada',
      voidReason: cleanReason.slice(0, 400),
      voidedBy: session.name.slice(0, 120),
      voidedByUid: session.uid,
      voidedAt: now,
    });

    for (const linkedTx of linkedTransactions) {
      if (linkedTx.status !== 'anulado') {
        const voidedLinked: Transaction = {
          ...linkedTx,
          status: 'anulado',
          voidReason: `Anulación automática por acta anulada: ${cleanReason}`.slice(0, 400),
          voidedBy: session.name.slice(0, 120),
          voidedByUid: session.uid,
          voidedAt: now,
          updatedBy: session.name.slice(0, 120),
          updatedByUid: session.uid,
          updatedAt: now,
        };
        batch.set(doc(db, TX_COLLECTION, linkedTx.id), sanitizeFirestoreData(voidedLinked), {
          merge: true,
        });
      }
    }

    const auditRecord = buildAuditLogRecord({
      action: 'acta_voided',
      entityType: 'acta',
      entityId: acta.id,
      summary: `Anuló acta de conteo "${acta.serviceName}" (${acta.date}) por $${acta.grandTotal.toLocaleString('es-CO')}`,
      reason: cleanReason,
      session,
    });
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Atomically & idempotently pays a monthly obligation via a Firestore `runTransaction`:
 * reads the live obligation and deterministic transaction doc first to guarantee that retries or
 * double-clicks can never create a second expense for the same `(obligationId, paidMonth)`.
 */
export async function payObligationAtomic(
  updatedObligation: Obligation,
  expenseTx: Transaction | null,
  paidMonth: string,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${OBLIGATIONS_COLLECTION}/${updatedObligation.id}`;
  const now = new Date().toISOString();
  const obRef = doc(db, OBLIGATIONS_COLLECTION, updatedObligation.id);
  const txRef = expenseTx ? doc(db, TX_COLLECTION, expenseTx.id) : null;
  const auditRecord = buildAuditLogRecord(auditInput);
  const auditRef = doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id);

  try {
    await runTransaction(db, async (firestoreTx) => {
      const obSnap = await firestoreTx.get(obRef);
      if (obSnap.exists()) {
        const liveOb = obSnap.data() as Obligation;
        const alreadyInPeriods =
          Array.isArray(liveOb.paidPeriods) && liveOb.paidPeriods.includes(paidMonth);
        if (alreadyInPeriods || liveOb.lastPaidMonth === paidMonth) {
          throw new ObligationAlreadyPaidError(paidMonth);
        }
      }

      if (txRef) {
        const txSnap = await firestoreTx.get(txRef);
        if (txSnap.exists()) {
          const liveTx = txSnap.data() as Transaction;
          if (liveTx.status !== 'anulado') {
            throw new ObligationAlreadyPaidError(paidMonth);
          }
        }
      }

      if (txRef && expenseTx) {
        firestoreTx.set(txRef, sanitizeFirestoreData({ ...expenseTx, updatedAt: now }), {
          merge: false,
        });
      }
      firestoreTx.set(obRef, sanitizeFirestoreData({ ...updatedObligation, updatedAt: now }), {
        merge: true,
      });
      firestoreTx.set(auditRef, sanitizeFirestoreData(auditRecord.payload));
    });
  } catch (error) {
    if (error instanceof ObligationAlreadyPaidError || error instanceof OfflineReadOnlyError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Atomically soft-voids a CashBankReconciliation (replaces physical deleteDoc) and logs an audit entry.
 */
export async function voidReconciliationAtomic(
  rec: CashBankReconciliation,
  reason: string,
  session: AppUserSession
): Promise<void> {
  assertOnlineForWrite();
  const cleanReason = reason.trim();
  if (cleanReason.length < 5) {
    throw new Error('Debes indicar un motivo de anulación de al menos 5 caracteres.');
  }
  if (!session.uid) {
    throw new Error('Sesión de usuario inválida para anular actas de conciliación.');
  }

  const now = new Date().toISOString();
  const path = `${RECONCILIATIONS_COLLECTION}/${rec.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, RECONCILIATIONS_COLLECTION, rec.id), {
      recordStatus: 'anulada',
      voidReason: cleanReason.slice(0, 400),
      voidedBy: session.name.slice(0, 120),
      voidedByUid: session.uid,
      voidedAt: now,
      updatedAt: now,
    });
    const auditRecord = buildAuditLogRecord({
      action: 'reconciliation_voided',
      entityType: 'reconciliation',
      entityId: rec.id,
      summary: `Anuló acta de conciliación "${rec.periodLabel}" (corte ${rec.cutoffDate})`,
      reason: cleanReason,
      session,
    });
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =========================================================================
// Members, Config, Obligations, Budgets & Reconciliations (All Atomically Audited)
// =========================================================================

export async function saveMemberWithAudit(member: Member, auditInput: AuditLogInput): Promise<void> {
  assertOnlineForWrite();
  const path = `${MEMBERS_COLLECTION}/${member.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, MEMBERS_COLLECTION, member.id), sanitizeFirestoreData(member), { merge: true });
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMembersBatchWithAudit(
  membersList: Member[],
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  if (!membersList || membersList.length === 0) return;
  const totalChunks = Math.ceil(membersList.length / BATCH_LIMIT);
  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
    const chunk = membersList.slice(chunkIdx * BATCH_LIMIT, (chunkIdx + 1) * BATCH_LIMIT);
    try {
      const batch = writeBatch(db);
      for (const m of chunk) {
        batch.set(doc(db, MEMBERS_COLLECTION, m.id), sanitizeFirestoreData(m), { merge: true });
      }
      if (chunkIdx === totalChunks - 1) {
        const auditRecord = buildAuditLogRecord(auditInput);
        batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `batch-members-${chunkIdx}`);
    }
  }
}

export async function deleteMemberWithAudit(id: string, auditInput: AuditLogInput): Promise<void> {
  assertOnlineForWrite();
  const path = `${MEMBERS_COLLECTION}/${id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, MEMBERS_COLLECTION, id));
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveChurchConfigWithAudit(
  config: ChurchConfig,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${CONFIG_COLLECTION}/${CONFIG_DOC_ID}`;
  const updated = { ...config, updatedAt: new Date().toISOString() };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID), sanitizeFirestoreData(updated), {
      merge: true,
    });
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToObligations(callback: (obligations: Obligation[]) => void): () => void {
  try {
    const colRef = collection(db, OBLIGATIONS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: Obligation[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as Obligation);
        });
        list.sort(
          (a, b) => (a.dueDay || 1) - (b.dueDay || 1) || a.title.localeCompare(b.title, 'es')
        );
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for obligations:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start obligations subscription:', error);
    return () => {};
  }
}

export async function saveObligationWithAudit(
  obligation: Obligation,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${OBLIGATIONS_COLLECTION}/${obligation.id}`;
  try {
    const batch = writeBatch(db);
    const payload = sanitizeFirestoreData({ ...obligation, updatedAt: new Date().toISOString() });
    batch.set(doc(db, OBLIGATIONS_COLLECTION, obligation.id), payload, { merge: true });
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteObligationWithAudit(
  id: string,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${OBLIGATIONS_COLLECTION}/${id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, OBLIGATIONS_COLLECTION, id));
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToBudgets(callback: (budgets: AnnualBudget[]) => void): () => void {
  try {
    const colRef = collection(db, BUDGETS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: AnnualBudget[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as AnnualBudget);
        });
        list.sort((a, b) => (b.year || 0) - (a.year || 0));
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for budgets:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start budgets subscription:', error);
    return () => {};
  }
}

export async function saveBudgetWithAudit(
  budget: AnnualBudget,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${BUDGETS_COLLECTION}/${budget.id}`;
  try {
    const batch = writeBatch(db);
    const payload = sanitizeFirestoreData({ ...budget, updatedAt: new Date().toISOString() });
    batch.set(doc(db, BUDGETS_COLLECTION, budget.id), payload, { merge: false });
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBudget(id: string): Promise<void> {
  assertOnlineForWrite();
  const path = `${BUDGETS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, BUDGETS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToReconciliations(
  callback: (reconciliations: CashBankReconciliation[]) => void
): () => void {
  try {
    const colRef = collection(db, RECONCILIATIONS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: CashBankReconciliation[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as CashBankReconciliation);
        });
        list.sort((a, b) => {
          const dateCmp = (b.auditDate || '').localeCompare(a.auditDate || '');
          if (dateCmp !== 0) return dateCmp;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        callback(list);
      },
      (error) => {
        console.warn('Realtime subscription error for reconciliations:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to start reconciliations subscription:', error);
    return () => {};
  }
}

export async function saveReconciliationWithAudit(
  reconciliation: CashBankReconciliation,
  auditInput: AuditLogInput
): Promise<void> {
  assertOnlineForWrite();
  const path = `${RECONCILIATIONS_COLLECTION}/${reconciliation.id}`;
  try {
    const batch = writeBatch(db);
    const payload = sanitizeFirestoreData({
      ...reconciliation,
      recordStatus: reconciliation.recordStatus || 'activa',
      updatedAt: new Date().toISOString(),
    });
    batch.set(doc(db, RECONCILIATIONS_COLLECTION, reconciliation.id), payload, { merge: false });
    const auditRecord = buildAuditLogRecord(auditInput);
    batch.set(doc(db, AUDIT_LOGS_COLLECTION, auditRecord.id), sanitizeFirestoreData(auditRecord.payload));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
