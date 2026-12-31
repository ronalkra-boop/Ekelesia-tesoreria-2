import React, { useState, useEffect } from 'react';
import {
  Building2,
  Users,
  ShieldCheck,
  KeyRound,
  Save,
  RefreshCw,
  Wifi,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  ClipboardList,
  Lock,
  Landmark,
  Eye,
  ArrowRight,
  UserCog,
  Download,
  Database,
  Clock,
} from 'lucide-react';
import {
  ChurchConfig,
  AppUserSession,
  Transaction,
  AuthorizedUser,
  AuditLogEntry,
} from '../types/treasury';
import { testConnection } from '../firebase/config';
import {
  canAdministerTreasury,
  formatAuditTimestampLocal,
  isBootstrapAdminEmail,
} from '../utils/auditAndAuth';
import { AppEnvironmentMode } from '../utils/appMode';
import {
  BackupCounts,
  DEFAULT_BACKUP_REMINDER_DAYS,
  IN_MEMORY_AUDIT_LOG_LIMIT,
  computeBackupHealth,
  getSavedLastBackupIso,
} from '../utils/backupExport';
import { ToastVariant } from './FeedbackUI';
import { PWAInstallButton } from './PWAInstallButton';
import { CategoriesManagerSection } from './CategoriesManagerSection';

interface SettingsViewProps {
  config: ChurchConfig;
  transactions: Transaction[];
  session: AppUserSession;
  authorizedUsers: AuthorizedUser[];
  auditLogs: AuditLogEntry[];
  isReadOnlyRevisor?: boolean;
  appMode?: AppEnvironmentMode;
  backupCounts?: BackupCounts;
  onDownloadBackup?: () => string | null;
  onSaveConfig: (config: ChurchConfig, periodReopenReason?: string) => Promise<void>;
  onGoToUsers: () => void;
  onOpenChangePasswordModal: () => void;
  onLogout: () => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

const CURRENCY_OPTIONS = [
  { code: 'COP', label: 'COP — Peso Colombiano ($)' },
  { code: 'USD', label: 'USD — Dólar Estadounidense ($)' },
  { code: 'MXN', label: 'MXN — Peso Mexicano ($)' },
  { code: 'PEN', label: 'PEN — Sol Peruano (S/)' },
  { code: 'CLP', label: 'CLP — Peso Chileno ($)' },
  { code: 'ARS', label: 'ARS — Peso Argentino ($)' },
  { code: 'EUR', label: 'EUR — Euro (€)' },
];

const AUDIT_ACTION_LABELS: Record<string, string> = {
  transaction_created: 'Registro creado',
  transaction_updated: 'Registro editado',
  transaction_approved: 'Movimiento aprobado',
  transaction_voided: 'Movimiento anulado',
  transfer_created: 'Traslado Caja ↔ Banco',
  batch_incomes_created: 'Ingreso múltiple',
  transactions_imported: 'Movimientos importados',
  acta_created: 'Acta creada',
  acta_voided: 'Acta anulada',
  reconciliation_created: 'Conciliación guardada',
  reconciliation_voided: 'Conciliación anulada',
  member_saved: 'Feligrés guardado',
  member_deleted: 'Feligrés eliminado',
  members_imported: 'Membresía importada',
  obligation_saved: 'Obligación guardada',
  obligation_deleted: 'Obligación eliminada',
  obligation_paid: 'Obligación pagada',
  config_updated: 'Configuración editada',
  period_closed: 'Período contable cerrado',
  period_reopened: 'Período contable reabierto',
  team_member_saved: 'Acceso autorizado',
  team_member_removed: 'Acceso revocado',
  budget_updated: 'Presupuesto actualizado',
  budget_frozen: 'Presupuesto congelado',
  budget_corrected: 'Corrección de presupuesto',
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  config,
  transactions,
  session,
  authorizedUsers,
  auditLogs,
  isReadOnlyRevisor = false,
  appMode = 'production',
  backupCounts,
  onDownloadBackup,
  onSaveConfig,
  onGoToUsers,
  onOpenChangePasswordModal,
  onLogout,
  onNotify,
}) => {
  const [formState, setFormState] = useState<ChurchConfig>(config);
  const [periodReopenReason, setPeriodReopenReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isTestingDb, setIsTestingDb] = useState(false);
  const [dbStatus, setDbStatus] = useState<'idle' | 'online' | 'offline'>('idle');
  const [lastBackupIso, setLastBackupIso] = useState<string | null>(() =>
    getSavedLastBackupIso(appMode)
  );
  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);

  const isAdmin = canAdministerTreasury(session) && !isReadOnlyRevisor;
  const isSandbox = appMode === 'sandbox';
  const backupHealth = computeBackupHealth(
    lastBackupIso,
    new Date(),
    DEFAULT_BACKUP_REMINDER_DAYS
  );
  const activeUsersCount =
    1 + authorizedUsers.filter((u) => !isBootstrapAdminEmail(u.email) && u.active).length;

  const prevClosedCutoff = (config.closedPeriodUntil || '').trim();
  const nextClosedCutoff = (formState.closedPeriodUntil || '').trim();
  const isReopeningClosedPeriod =
    Boolean(prevClosedCutoff) && (!nextClosedCutoff || nextClosedCutoff < prevClosedCutoff);

  useEffect(() => {
    setFormState(config);
    setPeriodReopenReason('');
  }, [config]);

  useEffect(() => {
    setLastBackupIso(getSavedLastBackupIso(appMode));
  }, [appMode]);

  const handleBackupClick = () => {
    if (!onDownloadBackup || !isAdmin) return;
    setIsDownloadingBackup(true);
    try {
      const exportedAt = onDownloadBackup();
      if (exportedAt) {
        setLastBackupIso(exportedAt);
      }
    } finally {
      setIsDownloadingBackup(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (isReopeningClosedPeriod && periodReopenReason.trim().length < 10) {
      onNotify(
        'Para reabrir o retroceder un período contable cerrado debes ingresar un motivo formal de al menos 10 caracteres.',
        'error'
      );
      return;
    }
    setIsSaving(true);
    try {
      await onSaveConfig(
        {
          ...formState,
          churchName: formState.churchName.trim() || config.churchName,
          tithePercentageToDenomination: Math.max(
            0,
            Math.min(100, Number(formState.tithePercentageToDenomination) || 0)
          ),
          initialCashBalance: Number(formState.initialCashBalance) || 0,
          initialBankBalance: Number(formState.initialBankBalance) || 0,
          openingBalancesDate: (formState.openingBalancesDate || '').trim(),
          closedPeriodUntil: nextClosedCutoff,
          updatedAt: new Date().toISOString(),
        },
        isReopeningClosedPeriod ? periodReopenReason.trim() : undefined
      );
      setPeriodReopenReason('');
      onNotify('Configuración institucional guardada correctamente.', 'success');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestDb = async () => {
    setIsTestingDb(true);
    try {
      const ok = await testConnection();
      setDbStatus(ok ? 'online' : 'offline');
      onNotify(
        ok
          ? 'Conexión segura en tiempo real con la base de datos verificada.'
          : 'Sin conexión a la nube: la app permanece en modo solo lectura hasta recuperar señal.',
        ok ? 'success' : 'warning'
      );
    } finally {
      setIsTestingDb(false);
    }
  };

  const handleForceUpdateApp = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.map((name) => caches.delete(name)));
      }
      onNotify('Caché y versión local limpiadas. Recargando aplicación actualizada...', 'info');
      window.setTimeout(() => {
        const url = new URL(window.location.href);
        url.searchParams.set('v', String(Date.now()));
        window.location.replace(url.toString());
      }, 600);
    } catch {
      window.location.reload();
    }
  };

  if (isReadOnlyRevisor) {
    return (
      <div className="space-y-6 max-w-5xl">
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 flex items-start gap-3">
          <Eye className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
          <div className="text-xs text-indigo-950">
            <h2 className="text-sm font-bold text-indigo-950">
              Revisor Fiscal · Vista de Auditoría (Solo Lectura)
            </h2>
            <p className="mt-1 leading-relaxed text-indigo-900">
              Tienes acceso de consulta a todos los libros contables, arqueos, presupuesto y a la
              Bitácora de Auditoría inalterable. Tu perfil no puede modificar saldos, permisos ni
              configuración.
            </p>
          </div>
        </div>

        {/* Immutable Audit Log Viewer */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ClipboardList className="w-4 h-4 text-indigo-600 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Bitácora de Auditoría (Solo Lectura)
                </h2>
                <p className="text-xs text-slate-500">
                  Registro inalterable de anulaciones, aprobaciones, cierres y cambios de configuración.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
              Últimos {auditLogs.length} eventos
            </span>
          </div>

          <div className="max-h-[520px] overflow-y-auto divide-y divide-slate-100">
            {auditLogs.map((log) => (
              <div key={log.id} className="px-6 py-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900">
                    {AUDIT_ACTION_LABELS[log.action] || log.action}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {formatAuditTimestampLocal(log.createdAt)}
                  </div>
                </div>
                <div className="text-slate-700">{log.summary}</div>
                {log.reason && (
                  <div className="text-rose-700 font-medium">Motivo: {log.reason}</div>
                )}
                <div className="text-[11px] text-slate-400">
                  Ejecutado por <strong className="text-slate-600">{log.actorName}</strong> (
                  {log.actorRole} · {log.actorEmail})
                </div>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                Aún no se registran eventos en la bitácora de auditoría.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Institutional & Team Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-4 h-4 text-amber-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Datos Institucionales y Oficiales de Tesorería
              </h2>
              <p className="text-xs text-slate-500">
                Esta información aparece en recibos, actas de arqueo y balances denominacionales.
              </p>
            </div>
          </div>
          <button
            type="submit"
            disabled={isSaving || !isAdmin}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5 text-amber-400" />
            <span>{isSaving ? 'Guardando...' : 'Guardar Cambios'}</span>
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cfg-church-name"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Nombre de la Iglesia / Congregación *
              </label>
              <input
                id="cfg-church-name"
                type="text"
                value={formState.churchName}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, churchName: e.target.value }))
                }
                className="w-full px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                required
              />
            </div>

            <div>
              <label
                htmlFor="cfg-denomination"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Denominación o Concilio
              </label>
              <input
                id="cfg-denomination"
                type="text"
                value={formState.denomination}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, denomination: e.target.value }))
                }
                className="w-full px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-district"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Distrito / Presbiterio / Ciudad
              </label>
              <input
                id="cfg-district"
                type="text"
                value={formState.district}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, district: e.target.value }))
                }
                className="w-full px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cfg-currency"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Moneda Oficial
                </label>
                <select
                  id="cfg-currency"
                  value={formState.currency}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, currency: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  {CURRENCY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="cfg-tithe-pct"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Aporte Sede (%)
                </label>
                <input
                  id="cfg-tithe-pct"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={formState.tithePercentageToDenomination}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      tithePercentageToDenomination: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>
          </div>

          {/* Authorized Officers for Printed Reports */}
          <div className="pt-5 border-t border-slate-100">
            <div className="flex items-center gap-2 mb-3">
              <Users className="w-4 h-4 text-slate-600" />
              <h3 className="text-xs font-bold text-slate-900">
                Firmas Oficiales para Actas y Balances
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="cfg-pastor"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Pastor Titular / Revisor
                </label>
                <input
                  id="cfg-pastor"
                  type="text"
                  value={formState.pastorName}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, pastorName: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label
                  htmlFor="cfg-tesorero"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Tesorero Principal
                </label>
                <input
                  id="cfg-tesorero"
                  type="text"
                  value={formState.tesoreroName}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, tesoreroName: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label
                  htmlFor="cfg-aux1"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Auxiliar 1 de Tesorería
                </label>
                <input
                  id="cfg-aux1"
                  type="text"
                  value={formState.auxiliar1Name}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, auxiliar1Name: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label
                  htmlFor="cfg-aux2"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Auxiliar 2 de Tesorería
                </label>
                <input
                  id="cfg-aux2"
                  type="text"
                  value={formState.auxiliar2Name}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, auxiliar2Name: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>
          </div>

          {/* Opening Balances & Accounting Period Lock */}
          <div className="pt-5 border-t border-slate-100 space-y-4">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-indigo-600" />
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  Saldos Iniciales de Apertura y Cierre de Período Contable
                </h3>
                <p className="text-[11px] text-slate-500">
                  Define el efectivo y banco inicial al arrancar el sistema, y cierra períodos auditados para impedir cambios retroactivos.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label
                  htmlFor="cfg-init-cash"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Saldo Inicial Caja ({formState.currency || 'COP'})
                </label>
                <input
                  id="cfg-init-cash"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={formState.initialCashBalance ?? ''}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      initialCashBalance: e.target.value === '' ? 0 : Number(e.target.value),
                    }))
                  }
                  placeholder="0"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-init-bank"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Saldo Inicial Bancos ({formState.currency || 'COP'})
                </label>
                <input
                  id="cfg-init-bank"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={formState.initialBankBalance ?? ''}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      initialBankBalance: e.target.value === '' ? 0 : Number(e.target.value),
                    }))
                  }
                  placeholder="0"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-opening-date"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Fecha de Apertura
                </label>
                <input
                  id="cfg-opening-date"
                  type="date"
                  value={formState.openingBalancesDate || ''}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, openingBalancesDate: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="cfg-closed-until"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700"
                  >
                    <Lock className="w-3 h-3 text-amber-600" />
                    <span>Cierre Contable Hasta</span>
                  </label>
                  {formState.closedPeriodUntil && (
                    <button
                      type="button"
                      onClick={() =>
                        setFormState((prev) => ({ ...prev, closedPeriodUntil: '' }))
                      }
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Reabrir
                    </button>
                  )}
                </div>
                <input
                  id="cfg-closed-until"
                  type="date"
                  value={formState.closedPeriodUntil || ''}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, closedPeriodUntil: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>
            {formState.closedPeriodUntil && !isReopeningClosedPeriod && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Los movimientos, actas y anulaciones con fecha igual o anterior al{' '}
                <strong className="font-mono">{formState.closedPeriodUntil}</strong> quedarán
                bloqueados automáticamente.
              </p>
            )}
            {isReopeningClosedPeriod && (
              <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 space-y-2">
                <label
                  htmlFor="cfg-reopen-reason"
                  className="block text-xs font-bold text-rose-900"
                >
                  Motivo formal de reapertura del período cerrado (hasta {prevClosedCutoff}) *
                </label>
                <input
                  id="cfg-reopen-reason"
                  type="text"
                  maxLength={350}
                  value={periodReopenReason}
                  onChange={(e) => setPeriodReopenReason(e.target.value)}
                  placeholder="Ej: Ajuste autorizado por junta de tesorería para corregir comprobante EGR-0042"
                  className="w-full px-3 py-2 text-xs border border-rose-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
                <p className="text-[11px] text-rose-700">
                  Esta reapertura quedará registrada de forma inalterable en la Bitácora de Auditoría con hora del servidor.
                </p>
              </div>
            )}
          </div>
        </div>
      </form>

      {/* Shortcut to Dedicated Users & Access Module */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <UserCog className="w-5 h-5 text-emerald-700" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Usuarios, Roles y Control de Acceso ({activeUsersCount} activos)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Crea usuarios para el Tesorero Principal, Pastor, Auxiliares y Revisor Fiscal, asigna permisos y comparte invitaciones por WhatsApp desde el módulo dedicado.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenChangePasswordModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-600" />
            <span>Mi Contraseña</span>
          </button>
          <button
            type="button"
            onClick={onGoToUsers}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <span>Administrar Usuarios</span>
            <ArrowRight className="w-3.5 h-3.5 text-amber-400" />
          </button>
        </div>
      </div>

      {/* Editable Accounting Categories Catalog */}
      <CategoriesManagerSection
        config={config}
        transactions={transactions}
        isAdmin={isAdmin}
        onSaveConfig={onSaveConfig}
        onNotify={onNotify}
      />

      {/* Manual Full Backup Card (Admin Only) */}
      {isAdmin && onDownloadBackup && (
        <div
          id="settings-backup-card"
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                  isSandbox
                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                    : 'bg-sky-50 border-sky-200 text-sky-700'
                }`}
              >
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Copia de Seguridad Completa {isSandbox ? '(Modo Prueba)' : ''}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Descarga un archivo <strong className="font-mono text-slate-700">.json</strong> con
                  toda la contabilidad (movimientos, actas, conciliaciones, miembros, obligaciones,
                  presupuestos, configuración y usuarios). Recomendado una vez al mes y al cierre
                  del año en el Google Drive de la iglesia.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleBackupClick}
              disabled={isDownloadingBackup}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                isSandbox
                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              <Download className="w-4 h-4" />
              <span>
                {isDownloadingBackup ? 'Generando...' : 'Descargar Copia (.json)'}
              </span>
            </button>
          </div>

          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              backupHealth.status === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {backupHealth.status === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <span>
                {backupHealth.status === 'never' &&
                  'Aún no has descargado una copia de seguridad desde este equipo.'}
                {backupHealth.status === 'ok' && backupHealth.lastBackupIso &&
                  `Última copia en este equipo: ${formatAuditTimestampLocal(
                    backupHealth.lastBackupIso
                  )} (hace ${backupHealth.daysSince} día${backupHealth.daysSince === 1 ? '' : 's'}).`}
                {backupHealth.status === 'due' && backupHealth.lastBackupIso &&
                  `Recordatorio: han pasado ${backupHealth.daysSince} días desde tu última copia (${formatAuditTimestampLocal(
                    backupHealth.lastBackupIso
                  )}).`}
              </span>
            </div>
            <span className="text-[11px] font-medium opacity-80">
              Recordatorio cada {DEFAULT_BACKUP_REMINDER_DAYS} días
            </span>
          </div>

          {backupCounts && (
            <div className="text-[11px] text-slate-500 leading-relaxed">
              Incluye actualmente:{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.transactions}
              </span>{' '}
              movimientos ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.actas}
              </span>{' '}
              actas ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.reconciliations}
              </span>{' '}
              conciliaciones ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.members}
              </span>{' '}
              miembros ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.obligations}
              </span>{' '}
              obligaciones ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.budgets}
              </span>{' '}
              presupuestos ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.authorizedUsers}
              </span>{' '}
              usuarios ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {backupCounts.auditLogs}
              </span>{' '}
              eventos de auditoría
              {!isSandbox && backupCounts.auditLogs >= IN_MEMORY_AUDIT_LOG_LIMIT
                ? ` (últimos ${IN_MEMORY_AUDIT_LOG_LIMIT} cargados)`
                : ''}
              .
            </div>
          )}
        </div>
      )}

      {/* Immutable Audit Log Viewer */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ClipboardList className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Bitácora de Auditoría (Solo Lectura)
              </h2>
              <p className="text-xs text-slate-500">
                Registro inalterable de anulaciones, ediciones y cambios de configuración o permisos.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
            Últimos {auditLogs.length} eventos
          </span>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
          {auditLogs.map((log) => (
            <div key={log.id} className="px-6 py-3 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-slate-900">
                  {AUDIT_ACTION_LABELS[log.action] || log.action}
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  {formatAuditTimestampLocal(log.createdAt)}
                </div>
              </div>
              <div className="text-slate-700">{log.summary}</div>
              {log.reason && (
                <div className="text-rose-700 font-medium">Motivo: {log.reason}</div>
              )}
              <div className="text-[11px] text-slate-400">
                Ejecutado por <strong className="text-slate-600">{log.actorName}</strong> ({log.actorRole} · {log.actorEmail})
              </div>
            </div>
          ))}
          {auditLogs.length === 0 && (
            <div className="px-6 py-8 text-center text-xs text-slate-500">
              Aún no se registran eventos en la bitácora de auditoría. Cada edición, anulación o cambio de rol quedará documentado automáticamente aquí.
            </div>
          )}
        </div>
      </div>

      {/* System Maintenance & Device Session (Danger Wipe Button Permanently Removed) */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Wifi className="w-4 h-4 text-sky-600" />
          <span>Sincronización, Dispositivo y Sesión</span>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          Verifica la conectividad segura con Firestore, actualiza la caché local o cierra tu sesión en este equipo (al cerrar sesión se limpian los datos temporales del navegador).
        </p>
        {dbStatus !== 'idle' && (
          <div
            className={`text-xs font-medium flex items-center gap-1.5 ${
              dbStatus === 'online' ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {dbStatus === 'online' ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            <span>
              {dbStatus === 'online'
                ? 'Conectado en tiempo real con Firestore (acceso autenticado).'
                : 'Sin conexión a Firestore (modo consulta de solo lectura).'}
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleTestDb}
            disabled={isTestingDb}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>{isTestingDb ? 'Probando...' : 'Probar Conexión'}</span>
          </button>
          <button
            type="button"
            onClick={handleForceUpdateApp}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Limpiar Caché</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar Sesión Segura</span>
          </button>
          <PWAInstallButton variant="button" />
        </div>
      </div>
    </div>
  );
};
