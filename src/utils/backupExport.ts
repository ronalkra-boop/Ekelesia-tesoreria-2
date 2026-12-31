import type {
  ActaConteo,
  AnnualBudget,
  AppUserSession,
  AuditLogEntry,
  AuthorizedUser,
  CashBankReconciliation,
  ChurchConfig,
  Member,
  Obligation,
  Transaction,
} from '../types/treasury';
import type { AppEnvironmentMode } from './appMode';

export const BACKUP_SCHEMA_VERSION = 1;
export const DEFAULT_BACKUP_REMINDER_DAYS = 30;
export const IN_MEMORY_AUDIT_LOG_LIMIT = 150;

export interface BackupCounts {
  transactions: number;
  actas: number;
  members: number;
  obligations: number;
  budgets: number;
  reconciliations: number;
  authorizedUsers: number;
  auditLogs: number;
}

export interface BackupMetadata {
  schemaVersion: number;
  app: string;
  environment: AppEnvironmentMode;
  churchName: string;
  currencyCode: string;
  exportedAt: string;
  exportedBy: {
    name: string;
    email: string;
    role: string;
  };
  counts: BackupCounts;
  auditLogsNote: string;
}

export interface BackupDataPayload {
  churchConfig: ChurchConfig;
  transactions: Transaction[];
  actas: ActaConteo[];
  members: Member[];
  obligations: Obligation[];
  budgets: AnnualBudget[];
  reconciliations: CashBankReconciliation[];
  authorizedUsers: AuthorizedUser[];
  auditLogs: AuditLogEntry[];
}

export interface TreasuryBackupFile {
  metadata: BackupMetadata;
  data: BackupDataPayload;
}

export interface BuildBackupInput {
  environment: AppEnvironmentMode;
  session: AppUserSession;
  config: ChurchConfig;
  transactions: Transaction[];
  actas: ActaConteo[];
  members: Member[];
  obligations: Obligation[];
  budgets: AnnualBudget[];
  reconciliations: CashBankReconciliation[];
  authorizedUsers: AuthorizedUser[];
  auditLogs: AuditLogEntry[];
  now?: Date;
}

export interface BackupHealth {
  status: 'never' | 'ok' | 'due';
  daysSince: number | null;
  lastBackupIso: string | null;
}

export function getLastBackupStorageKey(environment: AppEnvironmentMode): string {
  return environment === 'sandbox'
    ? 'ekklesia_last_backup_sandbox_v1'
    : 'ekklesia_last_backup_production_v1';
}

export function sanitizeFilenameSegment(value: string): string {
  const cleaned = (value || 'Iglesia')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || 'Iglesia';
}

export function buildBackupFilename(
  churchName: string,
  environment: AppEnvironmentMode,
  now: Date = new Date()
): string {
  const safeName = sanitizeFilenameSegment(churchName);
  const envTag = environment === 'sandbox' ? 'PRUEBA' : 'PROD';
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `Respaldo_Ekklesia_${safeName}_${envTag}_${y}-${m}-${d}.json`;
}

export function buildBackupPayload(input: BuildBackupInput): TreasuryBackupFile {
  const now = input.now ?? new Date();
  const counts: BackupCounts = {
    transactions: input.transactions.length,
    actas: input.actas.length,
    members: input.members.length,
    obligations: input.obligations.length,
    budgets: input.budgets.length,
    reconciliations: input.reconciliations.length,
    authorizedUsers: input.authorizedUsers.length,
    auditLogs: input.auditLogs.length,
  };

  const auditLogsNote =
    input.environment === 'production' && input.auditLogs.length >= IN_MEMORY_AUDIT_LOG_LIMIT
      ? `Incluye los últimos ${input.auditLogs.length} eventos de auditoría cargados en pantalla.`
      : `Incluye ${input.auditLogs.length} evento(s) de auditoría.`;

  return {
    metadata: {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      app: 'Ekklesia Tesorería',
      environment: input.environment,
      churchName: input.config.churchName || 'Iglesia',
      currencyCode: input.config.currency || 'COP',
      exportedAt: now.toISOString(),
      exportedBy: {
        name: input.session.name || 'Administrador',
        email: input.session.email || '',
        role: input.session.role || input.session.roleId || 'Admin',
      },
      counts,
      auditLogsNote,
    },
    data: {
      churchConfig: input.config,
      transactions: input.transactions,
      actas: input.actas,
      members: input.members,
      obligations: input.obligations,
      budgets: input.budgets,
      reconciliations: input.reconciliations,
      authorizedUsers: input.authorizedUsers,
      auditLogs: input.auditLogs,
    },
  };
}

export function computeBackupHealth(
  lastBackupIso: string | null | undefined,
  now: Date = new Date(),
  reminderDays: number = DEFAULT_BACKUP_REMINDER_DAYS
): BackupHealth {
  if (!lastBackupIso) {
    return { status: 'never', daysSince: null, lastBackupIso: null };
  }
  const parsed = new Date(lastBackupIso);
  if (Number.isNaN(parsed.getTime())) {
    return { status: 'never', daysSince: null, lastBackupIso: null };
  }
  const diffMs = Math.max(0, now.getTime() - parsed.getTime());
  const daysSince = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  return {
    status: daysSince >= reminderDays ? 'due' : 'ok',
    daysSince,
    lastBackupIso: parsed.toISOString(),
  };
}

export function getSavedLastBackupIso(environment: AppEnvironmentMode): string | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(getLastBackupStorageKey(environment));
  } catch {
    return null;
  }
}

export function saveLastBackupIso(environment: AppEnvironmentMode, iso: string): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(getLastBackupStorageKey(environment), iso);
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function downloadBackupJson(payload: TreasuryBackupFile, filename: string): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
