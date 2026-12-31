import {
  ActaConteo,
  AppUserSession,
  AuthorizedUser,
  CashBankReconciliation,
  ChurchConfig,
  Transaction,
  TransactionType,
  UserRoleId,
  UserRoleName,
} from '../types/treasury';

export const BOOTSTRAP_ADMIN_EMAIL = 'ronalkra@gmail.com';

export const ROLE_ID_TO_NAME: Record<UserRoleId, UserRoleName> = {
  tesorero: 'Tesorero Principal',
  auxiliar1: 'Auxiliar 1',
  auxiliar2: 'Auxiliar 2',
  pastor: 'Pastor / Revisor',
  revisor: 'Revisor Fiscal (Solo Lectura)',
};

export function normalizeEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

export function isValidEmailAddress(email: string): boolean {
  const clean = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 160;
}

export function isBootstrapAdminEmail(email: string | null | undefined): boolean {
  return normalizeEmail(email) === BOOTSTRAP_ADMIN_EMAIL;
}

/**
 * Returns true if the transaction is active (not voided) and should count toward financial balances.
 */
export function isActiveTransaction(tx: Pick<Transaction, 'status'> | null | undefined): boolean {
  if (!tx) return false;
  return tx.status !== 'anulado';
}

/**
 * Returns true if the Acta de Conteo is active (not voided).
 */
export function isActiveActa(acta: Pick<ActaConteo, 'status'> | null | undefined): boolean {
  if (!acta) return false;
  return acta.status !== 'anulada';
}

/**
 * Returns true if a CashBankReconciliation record is active (not voided).
 */
export function isActiveReconciliation(
  rec: Pick<CashBankReconciliation, 'recordStatus'> | null | undefined
): boolean {
  if (!rec) return false;
  return rec.recordStatus !== 'anulada';
}

/**
 * Returns true when the current user holds the read-only Revisor Fiscal role.
 */
export function isReadOnlyRole(session: AppUserSession | null | undefined): boolean {
  if (!session) return true;
  if (isBootstrapAdminEmail(session.email)) return false;
  return session.roleId === 'revisor' || session.role === 'Revisor Fiscal (Solo Lectura)';
}

/**
 * Determines whether a session has administrative privileges (edit/void records, approve pending items, manage settings & roles).
 */
export function canAdministerTreasury(session: AppUserSession | null | undefined): boolean {
  if (!session) return false;
  if (isReadOnlyRole(session)) return false;
  if (session.isAdmin === true) return true;
  if (isBootstrapAdminEmail(session.email)) return true;
  return session.role === 'Tesorero Principal' || session.role === 'Pastor / Revisor';
}

/**
 * Determines whether a session can create/modify treasury records (blocks read-only Revisor Fiscal).
 */
export function canWriteTreasury(session: AppUserSession | null | undefined): boolean {
  if (!session) return false;
  return !isReadOnlyRole(session);
}

/**
 * Enforces strict dual control (P0-08): only an administrator who is NOT the creator of a
 * `pendiente_revision` transaction can approve it.
 */
export function canApprovePendingTransaction(
  session: AppUserSession | null | undefined,
  tx: Pick<Transaction, 'status' | 'recordedByUid'> | null | undefined
): boolean {
  if (!session || !tx) return false;
  if (!canAdministerTreasury(session)) return false;
  if (tx.status !== 'pendiente_revision') return false;
  if (session.uid && tx.recordedByUid && session.uid === tx.recordedByUid) {
    return false;
  }
  return true;
}

/**
 * Determines whether the active session may view sensitive pastoral prayer requests (P1-09).
 * Financial-only external auditors (`revisor`) only inspect accounting figures and audit logs.
 */
export function canViewPrayerRequests(session: AppUserSession | null | undefined): boolean {
  if (!session) return false;
  return !isReadOnlyRole(session);
}

/**
 * Checks whether a YYYY-MM-DD date falls on or before the configured closed accounting period cutoff.
 */
export function isDateInClosedPeriod(
  dateStr: string | null | undefined,
  closedPeriodUntil?: string | null
): boolean {
  const cleanCutoff = (closedPeriodUntil || '').trim().slice(0, 10);
  const cleanDate = (dateStr || '').trim().slice(0, 10);
  if (!cleanCutoff || !cleanDate) return false;
  return cleanDate <= cleanCutoff;
}

/**
 * Resolves an authenticated Firebase user + optional AuthorizedUser record into an AppUserSession.
 * Returns null if the email is not authorized or has been deactivated.
 */
export function resolveAuthorizedSession(
  firebaseUser: { uid: string; email?: string | null; displayName?: string | null },
  authorizedUser: AuthorizedUser | null | undefined,
  config?: ChurchConfig
): AppUserSession | null {
  const email = normalizeEmail(firebaseUser.email);
  if (!email) return null;

  if (authorizedUser) {
    if (!authorizedUser.active && !isBootstrapAdminEmail(email)) {
      return null;
    }
    const roleId = authorizedUser.roleId || 'auxiliar1';
    const roleName = ROLE_ID_TO_NAME[roleId] || authorizedUser.roleName || 'Auxiliar 1';
    const isAdmin =
      isBootstrapAdminEmail(email) ||
      (roleId !== 'revisor' &&
        (Boolean(authorizedUser.isAdmin) || roleId === 'tesorero' || roleId === 'pastor'));

    return {
      uid: firebaseUser.uid,
      email,
      name:
        (authorizedUser.displayName || '').trim() ||
        (firebaseUser.displayName || '').trim() ||
        roleName,
      role: roleName,
      roleId,
      isAdmin,
    };
  }

  if (isBootstrapAdminEmail(email)) {
    return {
      uid: firebaseUser.uid,
      email,
      name:
        (firebaseUser.displayName || '').trim() ||
        (config?.pastorName && config.pastorName !== 'Pastor Titular'
          ? config.pastorName
          : 'Administrador Principal'),
      role: 'Pastor / Revisor',
      roleId: 'pastor',
      isAdmin: true,
    };
  }

  return null;
}

/**
 * Builds a concise, JSON-safe snapshot of key transaction fields for immutable audit logging.
 */
export function serializeTransactionAuditSnapshot(tx: Transaction): string {
  const payload = {
    type: tx.type,
    category: tx.category,
    transferDirection: tx.transferDirection || undefined,
    amount: tx.amount,
    date: tx.date,
    memberOrPayee: tx.memberOrPayee,
    paymentMethod: tx.paymentMethod,
    receiptNumber: tx.receiptNumber,
    status: tx.status,
    voidReason: tx.voidReason || undefined,
  };
  return JSON.stringify(payload).slice(0, 1400);
}

function getReceiptPrefix(type: TransactionType): 'ING' | 'EGR' | 'TRL' {
  if (type === 'income') return 'ING';
  if (type === 'expense') return 'EGR';
  return 'TRL';
}

/**
 * Extracts the highest existing numeric sequence for a transaction type (including voided ones,
 * so consecutive receipt numbers are never recycled).
 */
export function getMaxConsecutiveNumber(
  transactions: Transaction[],
  type: TransactionType
): number {
  const prefix = getReceiptPrefix(type);
  const regex = new RegExp(`^${prefix}[-\\s#]*(\\d+)$`, 'i');
  let maxNum = 0;

  for (const tx of transactions) {
    if (tx.type !== type) continue;
    const match = (tx.receiptNumber || '').trim().match(regex);
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }
  return maxNum;
}

export function formatConsecutiveNumber(type: TransactionType, num: number): string {
  const prefix = getReceiptPrefix(type);
  return `${prefix}-${String(Math.max(1, Math.floor(num))).padStart(4, '0')}`;
}

/**
 * Formats an ISO UTC timestamp into `YYYY-MM-DD HH:mm:ss` in the device's local timezone
 * (or an explicit IANA timezone when provided) without altering the stored audit record.
 */
export function formatAuditTimestampLocal(
  isoString: string | null | undefined,
  timeZone?: string
): string {
  const raw = (isoString || '').trim();
  if (!raw) return '—';

  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return raw.replace('T', ' ').slice(0, 19);
  }

  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = part.value;
      }
    }
    const hour = map.hour === '24' ? '00' : map.hour;
    if (map.year && map.month && map.day && hour && map.minute && map.second) {
      return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second}`;
    }
  } catch {
    // Fallback to local getters if Intl rejects timezone
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

