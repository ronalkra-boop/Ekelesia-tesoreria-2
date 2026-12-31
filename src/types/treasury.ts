export type TransactionType = 'income' | 'expense' | 'transfer';

export type LedgerCategoryType = 'income' | 'expense';

export type TransferDirection = 'cash_to_bank' | 'bank_to_cash';

export type IncomeCategory =
  | 'diezmo'
  | 'ofrenda_general'
  | 'ofrenda_misionera'
  | 'pro_templo'
  | 'primicias'
  | 'accion_social'
  | 'escuela_dominical'
  | 'ministerio_especifico'
  | 'donacion_especial';

export type ExpenseCategory =
  | 'pastoral'
  | 'servicios_publicos'
  | 'alquiler_sede'
  | 'mantenimiento_templo'
  | 'ministerio_alabanza'
  | 'misiones_evangelismo'
  | 'escuela_infantil'
  | 'accion_social_mercados'
  | 'papeleria_administracion'
  | 'aporte_denominacion'
  | 'evento_conferencia'
  | 'otro_gasto';

export type TransferCategory = 'traslado_caja_banco' | 'traslado_banco_caja';

export type PaymentMethod = 'efectivo' | 'transferencia' | 'consignacion' | 'cheque' | 'otro';

export type TransactionStatus = 'aprobado' | 'pendiente_revision' | 'anulado';

export interface Transaction {
  id: string;
  type: TransactionType;
  category: IncomeCategory | ExpenseCategory | TransferCategory | string;
  transferDirection?: TransferDirection;
  amount: number;
  date: string; // YYYY-MM-DD
  serviceName: string; // e.g. 'Culto Dominical Mañana', 'Culto de Oración'
  memberOrPayee: string; // feligrés (o "Anónimo / Alfolí") o proveedor de gasto
  memberId?: string; // ID persistente del feligrés si fue seleccionado del directorio
  paymentMethod: PaymentMethod;
  receiptNumber: string; // Sobre N°, Factura N° o TRL-XXXX
  description: string;
  prayerRequest?: string;
  recordedBy: string; // Nombre del auxiliar o tesorero
  recordedByRole: string;
  recordedByUid: string;
  status: TransactionStatus;
  actaId?: string;
  obligationId?: string;
  obligationPeriod?: string; // YYYY-MM
  approvedBy?: string;
  approvedByUid?: string;
  approvedAt?: string;
  voidReason?: string;
  voidedBy?: string;
  voidedByUid?: string;
  voidedAt?: string;
  updatedBy?: string;
  updatedByUid?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ActaConteo {
  id: string;
  serviceName: string;
  date: string;
  auxiliar1: string;
  auxiliar2: string;
  tesorero: string;
  // Billetes: conteo por cantidad
  bills: Record<string, number>;
  // Monedas: conteo por cantidad
  coins: Record<string, number>;
  transfersAmount: number;
  totalDiezmos: number;
  totalOfrendas: number;
  totalEspeciales: number;
  grandTotal: number;
  observations: string;
  recordedBy: string;
  recordedByUid: string;
  createdAt: string;
  verified: boolean;
  discrepancyAmount?: number;
  discrepancyReason?: string;
  status?: 'activa' | 'anulada';
  voidReason?: string;
  voidedBy?: string;
  voidedByUid?: string;
  voidedAt?: string;
}

export interface Member {
  id: string;
  fullName: string;
  documentNumber?: string;
  phone?: string;
  email?: string;
  ministry?: string;
  active: boolean;
  notes?: string;
  createdAt: string;
}

export type ExpenseCategoryGroup = 'personal' | 'general';

export interface CategoryDefinition {
  id: string;
  label: string;
  type: LedgerCategoryType;
  group?: ExpenseCategoryGroup;
  description?: string;
  active: boolean;
  protected?: boolean;
}

export interface ChurchConfig {
  churchName: string;
  denomination: string;
  district: string;
  pastorName: string;
  tesoreroName: string;
  auxiliar1Name: string;
  auxiliar2Name: string;
  currency: string;
  tithePercentageToDenomination: number; // typically 10%
  initialCashBalance?: number;
  initialBankBalance?: number;
  openingBalancesDate?: string; // YYYY-MM-DD
  closedPeriodUntil?: string; // YYYY-MM-DD — bloquea creación/edición/anulación de fechas <= closedPeriodUntil
  logoUrl?: string;
  customCategories?: CategoryDefinition[];
  updatedAt: string;
}

export type UserRoleName =
  | 'Tesorero Principal'
  | 'Auxiliar 1'
  | 'Auxiliar 2'
  | 'Pastor / Revisor'
  | 'Revisor Fiscal (Solo Lectura)';

export type UserRoleId = 'tesorero' | 'auxiliar1' | 'auxiliar2' | 'pastor' | 'revisor';

export interface AppUserSession {
  uid?: string;
  name: string;
  role: UserRoleName;
  email?: string;
  roleId?: UserRoleId;
  isAdmin?: boolean;
}

export interface AuthorizedUser {
  id: string; // normalized lowercase email
  email: string; // normalized lowercase email
  displayName: string;
  phone?: string; // opcional: teléfono / WhatsApp de contacto para invitación
  roleId: UserRoleId;
  roleName: UserRoleName;
  isAdmin: boolean;
  active: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type AuditActionType =
  | 'transaction_created'
  | 'transaction_updated'
  | 'transaction_approved'
  | 'transaction_voided'
  | 'transfer_created'
  | 'batch_incomes_created'
  | 'transactions_imported'
  | 'acta_created'
  | 'acta_voided'
  | 'reconciliation_created'
  | 'reconciliation_voided'
  | 'member_saved'
  | 'member_deleted'
  | 'members_imported'
  | 'obligation_saved'
  | 'obligation_deleted'
  | 'obligation_paid'
  | 'config_updated'
  | 'period_closed'
  | 'period_reopened'
  | 'team_member_saved'
  | 'team_member_removed'
  | 'budget_updated'
  | 'budget_frozen'
  | 'budget_corrected';

export interface AuditLogEntry {
  id: string;
  action: AuditActionType;
  entityType:
    | 'transaction'
    | 'acta'
    | 'reconciliation'
    | 'config'
    | 'authorizedUser'
    | 'budget'
    | 'member'
    | 'obligation';
  entityId: string;
  summary: string;
  reason?: string;
  beforeData?: string;
  afterData?: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  actorUid: string;
  createdAt: string;
  serverCreatedAt?: string;
}

export interface ReceiptCounter {
  lastIncomeNumber: number;
  lastExpenseNumber: number;
  lastTransferNumber?: number;
  updatedAt: string;
}

export type AlarmToneId = 'campana' | 'alarma_clasica' | 'pulso_suave';

export interface Obligation {
  id: string;
  title: string;
  category: ExpenseCategory | string;
  payee: string;
  amount: number;
  dueDay: number; // 1-31 day of month
  remindDaysBefore: number; // 0 = same day, 1 = 1 day before, 2 = 2 days before, etc.
  alarmTime: string; // "HH:MM" 24h local time
  alarmSound: AlarmToneId;
  alarmEnabled: boolean;
  active: boolean;
  notes?: string;
  lastPaidMonth?: string; // "YYYY-MM"
  lastPaidDate?: string; // "YYYY-MM-DD"
  lastPaidAmount?: number;
  lastPaidTransactionId?: string;
  paidPeriods?: string[]; // historial de meses pagados ["2026-01", "2026-02", ...]
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface BudgetLineConfig {
  annualAmount: number;
  projectionPercent?: number;
}

export interface BudgetCustomConcept {
  id: string;
  label: string;
  type: LedgerCategoryType;
  group?: ExpenseCategoryGroup;
}

export interface AnnualBudget {
  id: string; // e.g. "budget_2026"
  year: number;
  defaultProjectionPercent: number;
  openingBalance: number;
  items: Record<string, BudgetLineConfig>;
  customConcepts?: BudgetCustomConcept[];
  removedCategoryIds?: string[];
  isFrozen?: boolean;
  frozenAt?: string;
  frozenBy?: string;
  frozenByUid?: string;
  approvalReference?: string;
  lastEditReason?: string;
  lastEditedBy?: string;
  lastEditedByUid?: string;
  lastEditedAt?: string;
  revisionCount?: number;
  notes?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface CashBankReconciliation {
  id: string;
  auditDate: string; // YYYY-MM-DD
  cutoffDate: string; // YYYY-MM-DD
  periodLabel: string;
  systemCashBalance: number;
  systemBankBalance: number;
  bills: Record<string, number>;
  coins: Record<string, number>;
  physicalCashTotal: number;
  cashDifference: number;
  bankStatementBalance: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  bankAdjustments: number;
  adjustedBankBalance: number;
  bankDifference: number;
  totalDifference: number;
  status: 'cuadrado' | 'con_diferencia';
  recordStatus?: 'activa' | 'anulada';
  voidReason?: string;
  voidedBy?: string;
  voidedByUid?: string;
  voidedAt?: string;
  fiscalName: string;
  tesoreroName: string;
  pastorName: string;
  observations: string;
  recordedBy: string;
  createdAt: string;
  updatedAt?: string;
}
