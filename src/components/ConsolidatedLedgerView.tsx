import React, { useMemo, useState } from 'react';
import {
  Wallet,
  Landmark,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  Calendar,
  Download,
  ArrowUpDown,
  ArrowLeftRight,
} from 'lucide-react';
import { ChurchConfig, Transaction } from '../types/treasury';
import {
  AccountBucket,
  buildConsolidatedLedger,
} from '../utils/accountingLogic';
import {
  DatePreset,
  formatPeriodDescription,
  getPresetDateRange,
} from '../utils/dateFilters';
import { formatCurrency, getCategoryLabel } from '../utils/treasuryCalculations';
import { exportConsolidatedLedgerExcel } from '../utils/excelExport';
import { ToastVariant } from './FeedbackUI';

interface ConsolidatedLedgerViewProps {
  transactions: Transaction[];
  config: ChurchConfig;
  canWrite?: boolean;
  onOpenTransferModal?: () => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

export const ConsolidatedLedgerView: React.FC<ConsolidatedLedgerViewProps> = ({
  transactions,
  config,
  canWrite = true,
  onOpenTransferModal,
  onNotify,
}) => {
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [accountFilter, setAccountFilter] = useState<'all' | AccountBucket>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const currency = config.currency || 'COP';
  const formatMoney = (val: number) => formatCurrency(val, currency);

  const handleDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const range = getPresetDateRange(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const ledger = useMemo(
    () =>
      buildConsolidatedLedger(transactions, {
        startDate,
        endDate,
        accountFilter,
        searchTerm,
        order: sortOrder,
        initialCashBalance: config.initialCashBalance || 0,
        initialBankBalance: config.initialBankBalance || 0,
      }),
    [
      transactions,
      startDate,
      endDate,
      accountFilter,
      searchTerm,
      sortOrder,
      config.initialCashBalance,
      config.initialBankBalance,
    ]
  );

  const filteredTotals = useMemo(() => {
    let incomes = 0;
    let expenses = 0;
    let transfers = 0;
    for (const entry of ledger.entries) {
      incomes += entry.incomeAmount;
      expenses += entry.expenseAmount;
      transfers += entry.transferAmount;
    }
    return { incomes, expenses, transfers };
  }, [ledger.entries]);

  const handleExportExcel = async () => {
    try {
      const ledgerAsc = buildConsolidatedLedger(transactions, {
        startDate,
        endDate,
        accountFilter,
        searchTerm,
        order: 'asc',
        initialCashBalance: config.initialCashBalance || 0,
        initialBankBalance: config.initialBankBalance || 0,
      });
      const periodLabel = formatPeriodDescription(startDate, endDate);
      await exportConsolidatedLedgerExcel(ledgerAsc, config, periodLabel);
      onNotify('Consolidado Contable exportado a Excel (.xlsx).', 'success');
    } catch {
      onNotify('No se pudo exportar el consolidado contable a Excel.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Consolidado Contable (Ingresos, Egresos y Saldos en Caja y Bancos)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Libro diario unificado con saldo corrido separado entre efectivo en caja y cuentas bancarias
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canWrite && onOpenTransferModal && (
            <button
              type="button"
              onClick={onOpenTransferModal}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>Registrar Traslado</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Exportar Consolidado Excel</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Saldo Disponible en Caja (Efectivo)
            </span>
            <Wallet className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div
              className={`text-2xl font-extrabold font-mono tabular-nums tracking-tight ${
                ledger.endingCash >= 0 ? 'text-slate-900' : 'text-rose-700'
              }`}
            >
              {formatMoney(ledger.endingCash)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
              +{formatMoney(ledger.periodCashIncomes)} / −{formatMoney(ledger.periodCashExpenses)}
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Saldo Disponible en Bancos
            </span>
            <Landmark className="w-4 h-4 text-indigo-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div
              className={`text-2xl font-extrabold font-mono tabular-nums tracking-tight ${
                ledger.endingBank >= 0 ? 'text-slate-900' : 'text-rose-700'
              }`}
            >
              {formatMoney(ledger.endingBank)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
              +{formatMoney(ledger.periodBankIncomes)} / −{formatMoney(ledger.periodBankExpenses)}
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Total Ingresos del Período
            </span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 tracking-tight">
              +{formatMoney(ledger.periodIncomes)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              Efectivo y transferencias combinados
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Total Egresos y Saldo Consolidado
            </span>
            <ArrowDownRight className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-rose-700 tracking-tight">
              −{formatMoney(ledger.periodExpenses)}
            </div>
            <p className="text-xs text-slate-600 mt-1.5 font-semibold font-mono tabular-nums">
              Total Caja + Banco: {formatMoney(ledger.endingTotal)}
            </p>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Buscar en consolidado contable"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por comprobante, feligrés, proveedor, concepto o detalle..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>

          {/* Account Bucket Filter */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs self-start">
            {[
              { id: 'all', label: 'Todas las Cuentas' },
              { id: 'cash', label: 'Caja (Efectivo)' },
              { id: 'bank', label: 'Bancos' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAccountFilter(opt.id as 'all' | AccountBucket)}
                className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  accountFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
            <span>{sortOrder === 'desc' ? 'Recientes primero' : 'Orden cronológico'}</span>
          </button>
        </div>

        {/* Date Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-1.5 text-slate-500 font-medium mr-1">
            <Calendar className="w-3.5 h-3.5 text-slate-600" />
            <span>Período:</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: 'Todo el histórico' },
              { id: 'this_month', label: 'Este Mes' },
              { id: 'last_month', label: 'Mes Anterior' },
              { id: 'last_30_days', label: '30 días' },
              { id: 'this_year', label: 'Este Año' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleDatePreset(p.id as DatePreset)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  datePreset === p.id
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto text-xs">
            <label htmlFor="ledger-start-date" className="text-slate-500">
              Del:
            </label>
            <input
              id="ledger-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDatePreset('custom');
              }}
              className="border border-slate-300 rounded-md px-2 py-1 bg-white text-slate-700 font-mono text-xs"
            />
            <label htmlFor="ledger-end-date" className="text-slate-500">
              al:
            </label>
            <input
              id="ledger-end-date"
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setDatePreset('custom');
              }}
              className="border border-slate-300 rounded-md px-2 py-1 bg-white text-slate-700 font-mono text-xs"
            />
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => handleDatePreset('all')}
                className="text-slate-500 hover:text-slate-900 underline ml-1 cursor-pointer"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Unified Accounting Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] font-semibold border-b border-slate-800">
                <th className="py-3 px-2.5 whitespace-nowrap">Fecha</th>
                <th className="py-3 px-2.5 whitespace-nowrap">Comp. N°</th>
                <th className="py-3 px-2.5 min-w-[160px]">Concepto y Tercero</th>
                <th className="py-3 px-2.5 whitespace-nowrap">Cuenta</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Ingreso (+)</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Egreso (−)</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap bg-slate-800">Saldo Caja</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap bg-slate-800">Saldo Bancos</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap bg-slate-800">Saldo Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {startDate && sortOrder === 'asc' && (
                <tr className="bg-amber-50/70 font-semibold text-slate-800 text-xs">
                  <td colSpan={6} className="py-2.5 px-2.5">
                    Saldo inicial arrastrado antes del {startDate}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(ledger.openingCash)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(ledger.openingBank)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                    {formatMoney(ledger.openingTotal)}
                  </td>
                </tr>
              )}

              {ledger.entries.map((entry) => {
                const tx = entry.transaction;
                const isTransfer = entry.account === 'transfer';
                return (
                  <tr
                    key={tx.id}
                    className={`transition-colors ${
                      isTransfer ? 'bg-indigo-50/35 hover:bg-indigo-50/60' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-2.5 px-2.5 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                      {tx.date}
                    </td>
                    <td className="py-2.5 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {tx.receiptNumber}
                    </td>
                    <td className="py-2.5 px-2.5">
                      <div className="font-semibold text-slate-900 text-xs leading-tight">
                        {getCategoryLabel(tx.category, tx.type, config.customCategories)}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[180px] xl:max-w-[220px]">
                        {tx.memberOrPayee}
                        {tx.description ? ` · ${tx.description}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      {isTransfer ? (
                        <>
                          <span className="text-xs font-semibold text-indigo-700">
                            {entry.transferDirection === 'bank_to_cash'
                              ? 'Banco → Caja'
                              : 'Caja → Banco'}
                          </span>
                          <div className="text-[10px] text-indigo-500 font-medium">
                            Traslado interno
                          </div>
                        </>
                      ) : (
                        <>
                          <span
                            className={`text-xs font-semibold ${
                              entry.account === 'cash' ? 'text-amber-700' : 'text-indigo-700'
                            }`}
                          >
                            {entry.account === 'cash' ? 'Caja' : 'Bancos'}
                          </span>
                          <div className="text-[10px] text-slate-400 capitalize">
                            {tx.paymentMethod}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                      {isTransfer ? (
                        <span className="text-indigo-700 font-semibold">
                          ↔ {formatMoney(entry.transferAmount)}
                        </span>
                      ) : entry.incomeAmount > 0 ? (
                        `+${formatMoney(entry.incomeAmount)}`
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold text-rose-700 whitespace-nowrap">
                      {entry.expenseAmount > 0 ? `−${formatMoney(entry.expenseAmount)}` : '—'}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 bg-slate-50/60 whitespace-nowrap">
                      {formatMoney(entry.cashBalanceAfter)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 bg-slate-50/60 whitespace-nowrap">
                      {formatMoney(entry.bankBalanceAfter)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-bold bg-slate-50/80 whitespace-nowrap ${
                        entry.totalBalanceAfter >= 0 ? 'text-slate-900' : 'text-rose-700'
                      }`}
                    >
                      {formatMoney(entry.totalBalanceAfter)}
                    </td>
                  </tr>
                );
              })}

              {startDate && sortOrder === 'desc' && (
                <tr className="bg-amber-50/70 font-semibold text-slate-800 text-xs">
                  <td colSpan={6} className="py-2.5 px-2.5">
                    Saldo inicial arrastrado antes del {startDate}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(ledger.openingCash)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(ledger.openingBank)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                    {formatMoney(ledger.openingTotal)}
                  </td>
                </tr>
              )}

              {ledger.entries.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center text-sm text-slate-500">
                    No hay movimientos registrados con los filtros seleccionados.
                  </td>
                </tr>
              )}
            </tbody>
            {ledger.entries.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900 text-xs">
                  <td colSpan={4} className="py-3 px-2.5">
                    Totales filtrados ({ledger.entries.length} mov.
                    {filteredTotals.transfers > 0
                      ? ` · Traslados: ${formatMoney(filteredTotals.transfers)}`
                      : ''}
                    )
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                    +{formatMoney(filteredTotals.incomes)}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-rose-700 whitespace-nowrap">
                    −{formatMoney(filteredTotals.expenses)}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(ledger.endingCash)}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(ledger.endingBank)}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(ledger.endingTotal)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
};
