import React, { useMemo, useState } from 'react';
import {
  Search,
  Printer,
  Ban,
  Pencil,
  Calendar,
  Plus,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { Transaction, ChurchConfig } from '../types/treasury';
import { getAllCategories } from '../utils/categoriesCatalog';
import { DatePreset, getPresetDateRange, filterItemsByDateRange } from '../utils/dateFilters';
import { formatCurrency, getCategoryLabel } from '../utils/treasuryCalculations';

import { isActiveTransaction } from '../utils/auditAndAuth';

interface ExpensesViewProps {
  transactions: Transaction[];
  config: ChurchConfig;
  canAdmin: boolean;
  canWrite?: boolean;
  currentUserUid?: string;
  onOpenExpenseModal: () => void;
  onSelectTransactionForPrint: (tx: Transaction) => void;
  onVoidTransaction: (tx: Transaction) => void;
  onEditTransaction: (tx: Transaction) => void;
  onApproveTransaction?: (tx: Transaction) => Promise<void>;
}

export const ExpensesView: React.FC<ExpensesViewProps> = ({
  transactions,
  config,
  canAdmin,
  canWrite = true,
  currentUserUid,
  onOpenExpenseModal,
  onSelectTransactionForPrint,
  onVoidTransaction,
  onEditTransaction,
  onApproveTransaction,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [showVoided, setShowVoided] = useState<boolean>(false);
  const [onlyPending, setOnlyPending] = useState<boolean>(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const handleDatePresetChange = (preset: DatePreset) => {
    setDatePreset(preset);
    const range = getPresetDateRange(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const expenses = useMemo(
    () => transactions.filter((t) => t.type === 'expense'),
    [transactions]
  );

  const activeExpensesCount = useMemo(
    () => expenses.filter((t) => isActiveTransaction(t)).length,
    [expenses]
  );
  const pendingExpensesCount = useMemo(
    () => expenses.filter((t) => t.status === 'pendiente_revision').length,
    [expenses]
  );
  const voidedExpensesCount = expenses.length - activeExpensesCount;

  const filtered = useMemo(() => {
    const byDate = filterItemsByDateRange(expenses, startDate, endDate);
    const q = searchTerm.trim().toLowerCase();
    return byDate.filter((tx) => {
      if (onlyPending && tx.status !== 'pendiente_revision') return false;
      if (!showVoided && !isActiveTransaction(tx)) return false;
      const matchesSearch =
        !q ||
        tx.memberOrPayee.toLowerCase().includes(q) ||
        tx.receiptNumber.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q);
      const matchesCategory = selectedCategory === 'all' || tx.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [expenses, startDate, endDate, searchTerm, selectedCategory, showVoided, onlyPending]);

  const expenseCategories = useMemo(
    () => getAllCategories(config, 'expense'),
    [config]
  );

  const totalFiltered = filtered
    .filter((t) => isActiveTransaction(t))
    .reduce((sum, t) => sum + t.amount, 0);
  const formatMoney = (val: number) => formatCurrency(val, config.currency || 'COP');

  const handleApproveClick = async (tx: Transaction) => {
    if (!onApproveTransaction) return;
    setApprovingId(tx.id);
    try {
      await onApproveTransaction(tx);
    } finally {
      setApprovingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Libro de Egresos y Gastos Operativos
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Registro de servicios públicos, sustento pastoral, mantenimiento y compras con soporte
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={onOpenExpenseModal}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar Nuevo Egreso</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Buscar egresos por proveedor, factura o justificación"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por proveedor, factura o justificación..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <select
            aria-label="Filtrar por categoría de gasto"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
          >
            <option value="all">Todas las categorías de gasto</option>
            {expenseCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        {/* Date Period Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-1.5 text-slate-500 font-medium mr-1">
            <Calendar className="w-3.5 h-3.5 text-rose-700" />
            <span>Período:</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: 'Todos' },
              { id: 'last_7_days', label: '7 días' },
              { id: 'last_15_days', label: '15 días' },
              { id: 'this_month', label: 'Este Mes' },
              { id: 'last_2_months', label: '2 Meses' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleDatePresetChange(p.id as DatePreset)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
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
            <label htmlFor="expense-start-date" className="text-slate-500">
              Del:
            </label>
            <input
              id="expense-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDatePreset('custom');
              }}
              className="border border-slate-300 rounded-md px-2 py-1 bg-white text-slate-700 font-mono text-xs"
            />
            <label htmlFor="expense-end-date" className="text-slate-500">
              al:
            </label>
            <input
              id="expense-end-date"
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
                onClick={() => handleDatePresetChange('all')}
                className="text-slate-500 hover:text-slate-900 underline ml-1 cursor-pointer"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-500">
              Mostrando <strong className="font-mono tabular-nums text-slate-800">{filtered.length}</strong> de{' '}
              <strong className="font-mono tabular-nums text-slate-800">{activeExpensesCount}</strong> egresos activos
            </span>
            {pendingExpensesCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyPending((prev) => !prev)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                  onlyPending
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Pendientes de revisión ({pendingExpensesCount})</span>
              </button>
            )}
            {voidedExpensesCount > 0 && (
              <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showVoided}
                  onChange={(e) => setShowVoided(e.target.checked)}
                  className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                <span>Mostrar anulados ({voidedExpensesCount})</span>
              </label>
            )}
          </div>
          <span className="font-mono tabular-nums font-bold text-rose-700 text-sm">
            Total filtrado: {formatMoney(totalFiltered)}
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-4">Categoría de Gasto</th>
                <th className="py-3 px-4">Beneficiario / Proveedor</th>
                <th className="py-3 px-4">Factura / Soporte</th>
                <th className="py-3 px-4">Medio</th>
                <th className="py-3 px-4">Autorizado por</th>
                <th className="py-3 px-4 text-right">Monto</th>
                <th className="py-3 px-4 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((tx) => {
                const isVoided = !isActiveTransaction(tx);
                const isPending = tx.status === 'pendiente_revision';
                return (
                  <tr
                    key={tx.id}
                    className={
                      isVoided
                        ? 'bg-slate-50/80 text-slate-400'
                        : isPending
                        ? 'bg-amber-50/35 hover:bg-amber-50/60 transition-colors'
                        : 'hover:bg-slate-50/70 transition-colors'
                    }
                  >
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {tx.date}
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`font-semibold text-xs sm:text-sm ${
                          isVoided ? 'text-slate-400 line-through' : 'text-slate-900'
                        }`}
                      >
                        {getCategoryLabel(tx.category, 'expense', config.customCategories)}
                      </div>
                      {isPending && (
                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 mt-0.5">
                          <Clock className="w-3 h-3" />
                          <span>Pendiente de revisión</span>
                        </div>
                      )}
                      {isVoided && (
                        <div className="text-[11px] font-semibold text-rose-700 mt-0.5">
                          ANULADO{tx.voidReason ? ` · ${tx.voidReason}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`font-medium text-xs sm:text-sm ${
                          isVoided ? 'text-slate-400 line-through' : 'text-slate-900'
                        }`}
                      >
                        {tx.memberOrPayee}
                      </div>
                      {tx.description && (
                        <div className="text-xs text-slate-500 truncate max-w-xs" title={tx.description}>
                          {tx.description}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {tx.receiptNumber}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 capitalize whitespace-nowrap">
                      {tx.paymentMethod}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="font-medium text-slate-800">{tx.recordedBy}</div>
                      <div className="text-slate-400">{tx.recordedByRole}</div>
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                        isVoided ? 'text-slate-400 line-through' : 'text-rose-700'
                      }`}
                    >
                      -{formatMoney(tx.amount)}
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {canAdmin && isPending && onApproveTransaction && (
                          Boolean(currentUserUid && tx.recordedByUid && tx.recordedByUid === currentUserUid) ? (
                            <span
                              title="Control dual: el mismo usuario que registró el movimiento no puede aprobarlo"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold"
                            >
                              <Clock className="w-3 h-3" />
                              <span>Otro admin</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleApproveClick(tx)}
                              disabled={approvingId === tx.id}
                              aria-label={`Aprobar egreso de ${tx.memberOrPayee}`}
                              title="Aprobar registro de auxiliar"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Aprobar</span>
                            </button>
                          )
                        )}
                        {canAdmin && !isVoided && (
                          <button
                            type="button"
                            onClick={() => onEditTransaction(tx)}
                            aria-label={`Editar egreso de ${tx.memberOrPayee}`}
                            className="p-2 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectTransactionForPrint(tx)}
                          aria-label={`Imprimir comprobante de egreso de ${tx.memberOrPayee}`}
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        {canAdmin && !isVoided && (
                          <button
                            type="button"
                            onClick={() => onVoidTransaction(tx)}
                            aria-label={`Anular egreso de ${tx.memberOrPayee}`}
                            title="Anular con motivo (auditoría)"
                            className="p-2 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-12 px-4">
                    <p className="text-sm font-medium text-slate-700">
                      No se encontraron egresos con los filtros seleccionados.
                    </p>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={onOpenExpenseModal}
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Registrar Egreso</span>
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
