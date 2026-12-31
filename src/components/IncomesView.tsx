import React, { useMemo, useState } from 'react';
import {
  Search,
  Printer,
  Ban,
  Pencil,
  Calendar,
  Plus,
  Users,
  HeartHandshake,
  Download,
  Copy,
  List,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { Transaction, ChurchConfig } from '../types/treasury';
import { SERVICE_NAMES } from '../utils/constants';
import { getAllCategories } from '../utils/categoriesCatalog';
import {
  DatePreset,
  formatPeriodDescription,
  getPresetDateRange,
  filterItemsByDateRange,
} from '../utils/dateFilters';
import { formatCurrency, getCategoryLabel } from '../utils/treasuryCalculations';
import {
  extractPrayerRequests,
  formatPrayerRequestsForShare,
} from '../utils/accountingLogic';
import { exportPrayerRequestsExcel } from '../utils/excelExport';
import { ToastVariant } from './FeedbackUI';

import { isActiveTransaction } from '../utils/auditAndAuth';

interface IncomesViewProps {
  transactions: Transaction[];
  config: ChurchConfig;
  canAdmin: boolean;
  canWrite?: boolean;
  currentUserUid?: string;
  isReadOnlyRevisor?: boolean;
  onOpenIncomeModal: () => void;
  onOpenBatchIncomeModal: () => void;
  onSelectTransactionForPrint: (tx: Transaction) => void;
  onVoidTransaction: (tx: Transaction) => void;
  onEditTransaction: (tx: Transaction) => void;
  onApproveTransaction?: (tx: Transaction) => Promise<void>;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

type IncomesSubTab = 'ledger' | 'prayers';

export const IncomesView: React.FC<IncomesViewProps> = ({
  transactions,
  config,
  canAdmin,
  canWrite = true,
  currentUserUid,
  isReadOnlyRevisor = false,
  onOpenIncomeModal,
  onOpenBatchIncomeModal,
  onSelectTransactionForPrint,
  onVoidTransaction,
  onEditTransaction,
  onApproveTransaction,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<IncomesSubTab>('ledger');
  const activeSubTab: IncomesSubTab = isReadOnlyRevisor ? 'ledger' : subTab;
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedMethod, setSelectedMethod] = useState<string>('all');
  const [selectedService, setSelectedService] = useState<string>('all');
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

  const incomes = useMemo(
    () => transactions.filter((t) => t.type === 'income'),
    [transactions]
  );

  const activeIncomesCount = useMemo(
    () => incomes.filter((t) => isActiveTransaction(t)).length,
    [incomes]
  );

  const pendingIncomesCount = useMemo(
    () => incomes.filter((t) => t.status === 'pendiente_revision').length,
    [incomes]
  );

  const voidedIncomesCount = incomes.length - activeIncomesCount;

  const allPrayerRequestsCount = useMemo(
    () => extractPrayerRequests(incomes).length,
    [incomes]
  );

  const filteredPrayerRequests = useMemo(
    () =>
      extractPrayerRequests(incomes, {
        startDate,
        endDate,
        serviceName: selectedService,
        searchTerm,
      }),
    [incomes, startDate, endDate, selectedService, searchTerm]
  );

  const filtered = useMemo(() => {
    const byDate = filterItemsByDateRange(incomes, startDate, endDate);
    const q = searchTerm.trim().toLowerCase();
    return byDate.filter((tx) => {
      if (onlyPending && tx.status !== 'pendiente_revision') return false;
      if (!showVoided && !isActiveTransaction(tx)) return false;
      const matchesSearch =
        !q ||
        tx.memberOrPayee.toLowerCase().includes(q) ||
        tx.receiptNumber.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        (!isReadOnlyRevisor && (tx.prayerRequest || '').toLowerCase().includes(q)) ||
        tx.serviceName.toLowerCase().includes(q);
      const matchesCategory = selectedCategory === 'all' || tx.category === selectedCategory;
      const matchesMethod = selectedMethod === 'all' || tx.paymentMethod === selectedMethod;
      return matchesSearch && matchesCategory && matchesMethod;
    });
  }, [incomes, startDate, endDate, searchTerm, selectedCategory, selectedMethod, showVoided, onlyPending, isReadOnlyRevisor]);

  const incomeCategories = useMemo(
    () => getAllCategories(config, 'income'),
    [config]
  );

  const totalFiltered = filtered
    .filter((t) => isActiveTransaction(t))
    .reduce((sum, t) => sum + t.amount, 0);
  const formatMoney = (val: number) => formatCurrency(val, config.currency || 'COP');

  const handleCopyPrayersForWhatsApp = async () => {
    const periodLabel = formatPeriodDescription(startDate, endDate);
    const text = formatPrayerRequestsForShare(
      filteredPrayerRequests,
      config.churchName,
      periodLabel
    );
    try {
      await navigator.clipboard.writeText(text);
      onNotify(
        `${filteredPrayerRequests.length} petición(es) copiada(s) para compartir al Ministerio de Intercesión.`,
        'success'
      );
    } catch {
      onNotify('No se pudo copiar automáticamente. Usa el botón Exportar Excel.', 'warning');
    }
  };

  const handleExportPrayersExcel = async () => {
    try {
      const periodLabel = formatPeriodDescription(startDate, endDate);
      await exportPrayerRequestsExcel(filteredPrayerRequests, config, periodLabel);
      onNotify('Listado de peticiones de oración exportado a Excel (.xlsx).', 'success');
    } catch {
      onNotify('No se pudo exportar el listado de peticiones a Excel.', 'error');
    }
  };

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
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Libro de Ingresos (Diezmos, Ofrendas y Peticiones)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Control individual o múltiple de sobres de diezmo, alfolí general y peticiones de oración para intercesión
          </p>
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenBatchIncomeModal}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Users className="w-4 h-4 text-emerald-700" />
              <span>Ingreso Múltiple</span>
            </button>

            <button
              type="button"
              onClick={onOpenIncomeModal}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Registrar Nuevo Ingreso</span>
            </button>
          </div>
        )}
      </div>

      {/* Sub-view Switcher: Libro de Ingresos | Peticiones de Oración */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setSubTab('ledger')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeSubTab === 'ledger'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Libro de Ingresos ({activeIncomesCount})</span>
          </button>
          {!isReadOnlyRevisor && (
            <button
              type="button"
              onClick={() => setSubTab('prayers')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeSubTab === 'prayers'
                  ? 'bg-white text-amber-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <HeartHandshake className="w-3.5 h-3.5 text-amber-600" />
              <span>Peticiones de Oración ({allPrayerRequestsCount})</span>
            </button>
          )}
        </div>

        {activeSubTab === 'prayers' && !isReadOnlyRevisor && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPrayersForWhatsApp}
              disabled={filteredPrayerRequests.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-slate-600" />
              <span>Copiar para WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={filteredPrayerRequests.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              <span>Imprimir</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportPrayersExcel()}
              disabled={filteredPrayerRequests.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Excel (Intercesión)</span>
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 print:hidden">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Buscar ingresos por feligrés, sobre o culto"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                activeSubTab === 'prayers'
                  ? 'Buscar petición por nombre del hermano, motivo de oración o culto...'
                  : isReadOnlyRevisor
                  ? 'Buscar por feligrés, N° de sobre, culto u observación...'
                  : 'Buscar por feligrés, N° de sobre, culto, observación o petición...'
              }
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {activeSubTab === 'ledger' ? (
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <select
                aria-label="Filtrar por categoría de ingreso"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="all">Todas las categorías</option>
                {incomeCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por medio de pago"
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="all">Todos los medios</option>
                <option value="efectivo">Efectivo</option>
                <option value="transferencia">Transferencia</option>
                <option value="consignacion">Consignación</option>
                <option value="cheque">Cheque</option>
                <option value="otro">Otro</option>
              </select>
            </div>
          ) : (
            <select
              aria-label="Filtrar peticiones por culto"
              value={selectedService}
              onChange={(e) => setSelectedService(e.target.value)}
              className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="all">Todos los cultos</option>
              {SERVICE_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Date Period Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-1.5 text-slate-500 font-medium mr-1">
            <Calendar className="w-3.5 h-3.5 text-emerald-700" />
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
            <label htmlFor="income-start-date" className="text-slate-500">
              Del:
            </label>
            <input
              id="income-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDatePreset('custom');
              }}
              className="border border-slate-300 rounded-md px-2 py-1 bg-white text-slate-700 font-mono text-xs"
            />
            <label htmlFor="income-end-date" className="text-slate-500">
              al:
            </label>
            <input
              id="income-end-date"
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

        {activeSubTab === 'ledger' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-slate-500">
                Mostrando <strong className="font-mono tabular-nums text-slate-800">{filtered.length}</strong> de{' '}
                <strong className="font-mono tabular-nums text-slate-800">{activeIncomesCount}</strong> ingresos activos
              </span>
              {pendingIncomesCount > 0 && (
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
                  <span>Pendientes de revisión ({pendingIncomesCount})</span>
                </button>
              )}
              {voidedIncomesCount > 0 && (
                <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showVoided}
                    onChange={(e) => setShowVoided(e.target.checked)}
                    className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span>Mostrar anulados ({voidedIncomesCount})</span>
                </label>
              )}
            </div>
            <span className="font-mono tabular-nums font-bold text-emerald-700 text-sm">
              Total filtrado: {formatMoney(totalFiltered)}
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
            <span className="text-slate-500">
              Mostrando <strong className="font-mono tabular-nums text-slate-800">{filteredPrayerRequests.length}</strong> petición(es) listas para el Ministerio de Oración e Intercesión (sin exponer montos financieros).
            </span>
          </div>
        )}
      </div>

      {/* SUB-VIEW 1: INCOME LEDGER TABLE */}
      {activeSubTab === 'ledger' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                  <th className="py-3 px-4">Fecha</th>
                  <th className="py-3 px-4">Concepto y Culto</th>
                  <th className="py-3 px-4">Feligrés / Donante</th>
                  <th className="py-3 px-4">Consecutivo</th>
                  <th className="py-3 px-4">Medio</th>
                  <th className="py-3 px-4">Registrado por</th>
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
                          {getCategoryLabel(tx.category, 'income', config.customCategories)}
                        </div>
                        <div className="text-xs text-slate-500">{tx.serviceName}</div>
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
                        {tx.prayerRequest && !isVoided && (
                          isReadOnlyRevisor ? (
                            <div className="text-[11px] text-slate-400 italic mt-0.5">
                              Petición pastoral confidencial (acceso restringido)
                            </div>
                          ) : (
                            <div
                              className="text-xs text-amber-800 italic truncate max-w-xs mt-0.5"
                              title={tx.prayerRequest}
                            >
                              Oración: &quot;{tx.prayerRequest}&quot;
                            </div>
                          )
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
                          isVoided ? 'text-slate-400 line-through' : 'text-emerald-700'
                        }`}
                      >
                        +{formatMoney(tx.amount)}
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
                                aria-label={`Aprobar ingreso de ${tx.memberOrPayee}`}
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
                              aria-label={`Editar ingreso de ${tx.memberOrPayee}`}
                              className="p-2 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectTransactionForPrint(tx)}
                            aria-label={`Imprimir recibo de ${tx.memberOrPayee}`}
                            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {canAdmin && !isVoided && (
                            <button
                              type="button"
                              onClick={() => onVoidTransaction(tx)}
                              aria-label={`Anular ingreso de ${tx.memberOrPayee}`}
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
                        No se encontraron ingresos con los filtros seleccionados.
                      </p>
                      {canWrite && (
                        <div className="mt-3 flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={onOpenBatchIncomeModal}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Ingreso Múltiple</span>
                          </button>
                          <button
                            type="button"
                            onClick={onOpenIncomeModal}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Registrar Ingreso</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: PRAYER REQUESTS FOR INTERCESSION MINISTRY */}
      {activeSubTab === 'prayers' && !isReadOnlyRevisor && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-amber-50/50">
            <h3 className="text-sm font-bold text-slate-900">
              Listado de Peticiones de Oración — Ministerio de Intercesión
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {config.churchName} · Confidencial: solo incluye nombre del feligrés, fecha, culto y motivo de oración (los valores de diezmos u ofrendas nunca se muestran ni exportan aquí).
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                  <th className="py-3 px-4 whitespace-nowrap">Fecha</th>
                  <th className="py-3 px-4 min-w-[180px]">Feligrés / Hermano(a)</th>
                  <th className="py-3 px-4 min-w-[180px]">Culto / Reunión</th>
                  <th className="py-3 px-4 w-full">Petición de Oración</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPrayerRequests.map((item) => (
                  <tr key={item.id} className="hover:bg-amber-50/30 transition-colors">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap align-top">
                      {item.date}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <div className="font-semibold text-slate-900 text-xs sm:text-sm">
                        {item.memberName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {item.receiptNumber}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 align-top">
                      {item.serviceName}
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm text-slate-800 leading-relaxed align-top">
                      {item.prayerRequest}
                    </td>
                  </tr>
                ))}

                {filteredPrayerRequests.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-12 px-4">
                      <HeartHandshake className="w-8 h-8 text-amber-500 mx-auto mb-2 opacity-75" />
                      <p className="text-sm font-semibold text-slate-700">
                        No hay peticiones de oración registradas en este período.
                      </p>
                      <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                        Al registrar un ingreso individual o en el Ingreso Múltiple, escribe la petición del sobre en el campo &quot;Petición de Oración&quot; y aparecerá aquí automáticamente.
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

