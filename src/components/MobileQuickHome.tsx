import React, { useMemo } from 'react';
import {
  Plus,
  Layers,
  Calculator,
  ArrowDownRight,
  LayoutGrid,
  ClipboardList,
  LogOut,
  ChevronRight,
  AlertCircle,
  Wallet,
  Landmark,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppUserSession,
  ChurchConfig,
  Transaction,
} from '../types/treasury';
import { formatCurrency, getCategoryLabel } from '../utils/treasuryCalculations';
import { computeSystemBalancesAtDate } from '../utils/accountingLogic';
import { getLocalDateString } from '../utils/dateFilters';
import { buildQuickModeDailySummary } from '../utils/mobileQuickMode';
import { PWAInstallButton } from './PWAInstallButton';

interface MobileQuickHomeProps {
  config: ChurchConfig;
  session: AppUserSession;
  transactions: Transaction[];
  canWrite: boolean;
  isSandbox?: boolean;
  pendingReviewCount?: number;
  onOpenIncomeModal: () => void;
  onOpenBatchIncomeModal: () => void;
  onOpenCashCountModal: () => void;
  onOpenExpenseModal: () => void;
  onSelectTransactionForPrint: (tx: Transaction) => void;
  onOpenFullApp: (targetTab?: 'dashboard' | 'incomes' | 'actas') => void;
  onSwitchToProduction?: () => void;
  onLogout: () => void;
}

export const MobileQuickHome: React.FC<MobileQuickHomeProps> = ({
  config,
  session,
  transactions,
  canWrite,
  isSandbox = false,
  pendingReviewCount = 0,
  onOpenIncomeModal,
  onOpenBatchIncomeModal,
  onOpenCashCountModal,
  onOpenExpenseModal,
  onSelectTransactionForPrint,
  onOpenFullApp,
  onSwitchToProduction,
  onLogout,
}) => {
  const today = useMemo(() => getLocalDateString(), []);

  const summary = useMemo(
    () => buildQuickModeDailySummary(transactions, today, 6),
    [transactions, today]
  );

  const balances = useMemo(
    () =>
      computeSystemBalancesAtDate(transactions, today, {
        initialCashBalance: config.initialCashBalance,
        initialBankBalance: config.initialBankBalance,
      }),
    [transactions, today, config.initialCashBalance, config.initialBankBalance]
  );

  const currency = config.currency || 'COP';

  return (
    <div className="max-w-lg mx-auto space-y-5 pb-6">
      {/* Lean Native-Style Top Identity Row */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={config.logoUrl || '/logo.jpg'}
            alt={config.churchName}
            className="w-10 h-10 rounded-xl object-cover border border-slate-200 bg-slate-900 shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 truncate leading-tight">
              {config.churchName}
            </h1>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              {session.name} · {session.role}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenFullApp('dashboard')}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:scale-[0.98] text-slate-800 text-xs font-semibold shrink-0 cursor-pointer transition"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-slate-600" />
          <span>App completa</span>
        </button>
      </div>

      {/* Pending Approvals Banner */}
      {pendingReviewCount > 0 && (
        <button
          type="button"
          onClick={() => onOpenFullApp('incomes')}
          className="w-full rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-center justify-between gap-3 text-left active:scale-[0.99] transition cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="text-xs font-semibold text-amber-950 truncate">
              {pendingReviewCount}{' '}
              {pendingReviewCount === 1
                ? 'movimiento pendiente de aprobación'
                : 'movimientos pendientes de aprobación'}
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-700 shrink-0" />
        </button>
      )}

      {/* Daily Summary Card */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Resumen de hoy
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            {today}
          </span>
        </div>

        <div className="grid grid-cols-2 divide-x divide-slate-100">
          <div className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Ingresos hoy</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700 truncate">
              {formatCurrency(summary.todayIncomeTotal, currency)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {summary.todayIncomeCount}{' '}
              {summary.todayIncomeCount === 1 ? 'registro' : 'registros'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Egresos hoy</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-rose-700 truncate">
              {formatCurrency(summary.todayExpenseTotal, currency)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {summary.todayExpenseCount}{' '}
              {summary.todayExpenseCount === 1 ? 'registro' : 'registros'}
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-slate-400" />
            <span>Caja:</span>
            <strong className="font-mono tabular-nums text-slate-900">
              {formatCurrency(balances.cashBalance, currency)}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Landmark className="w-3.5 h-3.5 text-slate-400" />
            <span>Banco:</span>
            <strong className="font-mono tabular-nums text-slate-900">
              {formatCurrency(balances.bankBalance, currency)}
            </strong>
          </span>
        </div>
      </div>

      {/* Primary 2x2 Thumb-Friendly Action Grid */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Acciones rápidas
          </h2>
          {!canWrite && (
            <span className="text-[11px] font-medium text-amber-700">
              Solo consulta (sin conexión)
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={!canWrite}
            onClick={onOpenIncomeModal}
            className="min-h-[112px] rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 active:scale-[0.98] p-4 flex flex-col items-start justify-between text-left transition cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center">
              <Plus className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">Ingreso</div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Diezmo u ofrenda
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={!canWrite}
            onClick={onOpenBatchIncomeModal}
            className="min-h-[112px] rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-50 active:scale-[0.98] p-4 flex flex-col items-start justify-between text-left transition cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center">
              <Layers className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold text-emerald-950">
                Ingreso múltiple
              </div>
              <div className="text-[11px] text-emerald-800 mt-0.5">
                Varios sobres juntos
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={!canWrite}
            onClick={onOpenCashCountModal}
            className="min-h-[112px] rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-50 active:scale-[0.98] p-4 flex flex-col items-start justify-between text-left transition cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-500 flex items-center justify-center">
              <Calculator className="w-5 h-5 text-slate-950" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-950">
                Conteo / Arqueo
              </div>
              <div className="text-[11px] text-amber-900 mt-0.5">
                Billetes y monedas
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={!canWrite}
            onClick={onOpenExpenseModal}
            className="min-h-[112px] rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 active:scale-[0.98] p-4 flex flex-col items-start justify-between text-left transition cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-rose-600 flex items-center justify-center">
              <ArrowDownRight className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold text-rose-950">Egreso</div>
              <div className="text-[11px] text-rose-800 mt-0.5">
                Pago o compra rápida
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Today / Recent Movements List */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-slate-900">
            {summary.isShowingFallbackRecent
              ? 'Últimos movimientos registrados'
              : 'Movimientos de hoy'}
          </h2>
          {summary.isShowingFallbackRecent && (
            <span className="text-[10px] font-medium text-slate-400">
              Sin movimientos hoy
            </span>
          )}
        </div>

        <div className="divide-y divide-slate-100">
          {summary.visibleItems.map((tx) => {
            const isIncome = tx.type === 'income';
            const isTransfer = tx.type === 'transfer';
            const sign = isTransfer ? '↔ ' : isIncome ? '+ ' : '− ';
            const amountColor = isTransfer
              ? 'text-sky-700'
              : isIncome
              ? 'text-emerald-700'
              : 'text-rose-700';
            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => onSelectTransactionForPrint(tx)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {getCategoryLabel(tx.category, tx.type, config.customCategories)}
                    </span>
                    {tx.receiptNumber && (
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {tx.receiptNumber}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {tx.memberOrPayee || tx.description || tx.serviceName}
                    {summary.isShowingFallbackRecent ? ` · ${tx.date}` : ''}
                  </div>
                </div>

                <div className={`text-xs font-bold font-mono tabular-nums shrink-0 ${amountColor}`}>
                  {sign}
                  {formatCurrency(tx.amount, currency)}
                </div>
              </button>
            );
          })}

          {summary.visibleItems.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              Aún no hay movimientos registrados. Toca <strong>+ Ingreso</strong> para empezar.
            </div>
          )}
        </div>
      </div>

      {/* Compact Secondary Shortcuts */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onOpenFullApp('actas')}
          className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
        >
          <ClipboardList className="w-4 h-4 text-amber-600" />
          <span>Ver Actas</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenFullApp('dashboard')}
          className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
        >
          <LayoutGrid className="w-4 h-4 text-slate-600" />
          <span>App completa</span>
        </button>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
        <PWAInstallButton variant="button" />
        {isSandbox && onSwitchToProduction ? (
          <button
            type="button"
            onClick={onSwitchToProduction}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Ir a Producción</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        )}
      </div>
    </div>
  );
};
