import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ArrowDownRight,
  Wallet,
  Landmark,
  Calculator,
  Calendar,
  Printer,
  FileCheck,
  ChevronRight,
  Plus,
  BellRing,
  Clock,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Transaction, ActaConteo, ChurchConfig, Obligation } from '../types/treasury';
import {
  buildMonthlyCashFlowSeries,
  calculateTreasurySummary,
  formatCompactCurrency,
  formatCurrency,
  getCategoryLabel,
  getLocalMonthString,
} from '../utils/treasuryCalculations';
import { isActiveActa, isActiveTransaction } from '../utils/auditAndAuth';
import { summarizeObligations } from '../utils/obligationsLogic';
import type { NavTabId } from './AppShell';

interface DashboardViewProps {
  transactions: Transaction[];
  actas: ActaConteo[];
  obligations?: Obligation[];
  config: ChurchConfig;
  canWrite?: boolean;
  canAdmin?: boolean;
  isLoading?: boolean;
  onOpenIncomeModal: () => void;
  onOpenExpenseModal: () => void;
  onOpenCashCountModal: () => void;
  onSelectTransactionForPrint: (tx: Transaction) => void;
  onGoToTab: (tab: NavTabId) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  transactions,
  actas,
  obligations = [],
  config,
  canWrite = true,
  canAdmin = false,
  isLoading = false,
  onOpenIncomeModal,
  onOpenExpenseModal,
  onOpenCashCountModal,
  onSelectTransactionForPrint,
  onGoToTab,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getLocalMonthString());

  const activeFilteredTx = useMemo(
    () =>
      transactions.filter((t) => {
        if (!isActiveTransaction(t)) return false;
        return selectedMonth ? (t.date || '').startsWith(selectedMonth) : true;
      }),
    [transactions, selectedMonth]
  );

  const pendingIncomesCount = useMemo(
    () => transactions.filter((t) => t.status === 'pendiente_revision' && t.type === 'income').length,
    [transactions]
  );
  const pendingExpensesCount = useMemo(
    () => transactions.filter((t) => t.status === 'pendiente_revision' && t.type === 'expense').length,
    [transactions]
  );
  const pendingReviewCount = useMemo(
    () => transactions.filter((t) => t.status === 'pendiente_revision').length,
    [transactions]
  );

  const periodSummary = useMemo(
    () =>
      calculateTreasurySummary(
        activeFilteredTx,
        config.tithePercentageToDenomination,
        config.customCategories
      ),
    [activeFilteredTx, config.tithePercentageToDenomination, config.customCategories]
  );

  const cumulativeSummary = useMemo(
    () =>
      calculateTreasurySummary(
        transactions,
        config.tithePercentageToDenomination,
        config.customCategories
      ),
    [transactions, config.tithePercentageToDenomination, config.customCategories]
  );

  const cashFlowSeries = useMemo(
    () => buildMonthlyCashFlowSeries(transactions, 6),
    [transactions]
  );

  const hasChartData = cashFlowSeries.some((p) => p.ingresos > 0 || p.egresos > 0);
  const obligationsSummary = useMemo(() => summarizeObligations(obligations), [obligations]);
  const latestActa = useMemo(() => actas.find((a) => isActiveActa(a)), [actas]);
  const currency = config.currency || 'COP';
  const formatMoney = (val: number) => formatCurrency(val, currency);

  return (
    <div className="space-y-6">
      {/* Period Selector Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Libro de Caja General · {config.churchName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {selectedMonth
              ? `Movimientos del mes ${selectedMonth}`
              : 'Histórico completo acumulado'}
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums font-medium text-slate-700">{activeFilteredTx.length}</span>{' '}
            {activeFilteredTx.length === 1 ? 'registro activo' : 'registros activos'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setSelectedMonth(selectedMonth || getLocalMonthString())}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                selectedMonth
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Por Mes
            </button>
            <button
              type="button"
              onClick={() => setSelectedMonth('')}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                !selectedMonth
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Histórico
            </button>
          </div>

          {selectedMonth && (
            <div className="flex items-center gap-1.5">
              <label htmlFor="dashboard-month-filter" className="sr-only">
                Seleccionar mes
              </label>
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                id="dashboard-month-filter"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="text-xs font-medium border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => onGoToTab('report')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>Informes por Fechas</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          </button>
        </div>
      </div>

      {/* Pending Review Alert Banner */}
      {pendingReviewCount > 0 && (
        <div className="bg-sky-50/90 border border-sky-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <Clock className="w-4 h-4 text-sky-700 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs text-sky-950">
              <strong className="font-bold">
                {pendingReviewCount}{' '}
                {pendingReviewCount === 1
                  ? 'movimiento pendiente de revisión'
                  : 'movimientos pendientes de revisión'}
              </strong>
              <span aria-hidden="true"> · </span>
              <span>
                {canAdmin
                  ? 'Registrados por auxiliares; requieren tu aprobación de tesorería.'
                  : 'En espera de visto bueno del Tesorero Principal o Pastor.'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onGoToTab(pendingIncomesCount > 0 ? 'incomes' : pendingExpensesCount > 0 ? 'expenses' : 'ledger')}
            className="inline-flex items-center gap-1 text-xs font-bold text-sky-900 hover:text-sky-700 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <span>{canAdmin ? 'Revisar y Aprobar' : 'Ver Pendientes'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Upcoming / Overdue Monthly Obligations Alert Strip */}
      {obligationsSummary.totalAlertsCount > 0 && (
        <div className="bg-amber-50/90 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <BellRing className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs text-amber-950">
              <strong className="font-bold">
                {obligationsSummary.totalAlertsCount}{' '}
                {obligationsSummary.totalAlertsCount === 1
                  ? 'pago fijo requiere atención'
                  : 'pagos fijos requieren atención'}
              </strong>
              <span aria-hidden="true"> · </span>
              <span>
                {obligationsSummary.overdueCount > 0
                  ? `${obligationsSummary.overdueCount} vencido(s)`
                  : 'Próximos a vencer'}
                {' · '}Pendiente del mes:{' '}
                <strong className="font-mono tabular-nums">
                  {formatMoney(obligationsSummary.totalPendingThisMonth)}
                </strong>
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onGoToTab('obligations')}
            className="inline-flex items-center gap-1 text-xs font-bold text-amber-900 hover:text-amber-700 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <span>Revisar Obligaciones</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Incomes */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              {selectedMonth ? 'Ingresos del Mes' : 'Ingresos Totales'}
            </span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold tabular-nums text-slate-900 tracking-tight">
              {formatMoney(periodSummary.totalIncomes)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              <span className="tabular-nums font-semibold text-emerald-700">
                {periodSummary.incomeCount}
              </span>{' '}
              ingresos · Diezmos <span className="tabular-nums">{formatMoney(periodSummary.tithesTotal)}</span>
            </p>
          </div>
        </div>

        {/* Expenses */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              {selectedMonth ? 'Egresos del Mes' : 'Egresos Totales'}
            </span>
            <ArrowDownRight className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold tabular-nums text-slate-900 tracking-tight">
              {formatMoney(periodSummary.totalExpenses)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              <span className="tabular-nums font-semibold text-rose-700">
                {periodSummary.expenseCount}
              </span>{' '}
              salidas y pagos operativos
            </p>
          </div>
        </div>

        {/* Balance + Cumulative Treasury Cash */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              {selectedMonth ? 'Balance del Mes' : 'Saldo Acumulado en Caja'}
            </span>
            <Wallet className="w-4 h-4 text-slate-700 shrink-0" />
          </div>
          <div className="mt-3">
            <div
              className={`text-2xl font-extrabold tabular-nums tracking-tight ${
                periodSummary.netBalance >= 0 ? 'text-slate-900' : 'text-rose-700'
              }`}
            >
              {formatMoney(periodSummary.netBalance)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              Caja histórica total:{' '}
              <span className="tabular-nums font-semibold text-slate-700">
                {formatMoney(cumulativeSummary.netBalance)}
              </span>
            </p>
          </div>
        </div>

        {/* Denominational Contribution */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Aporte Sede Nacional ({config.tithePercentageToDenomination}%)
            </span>
            <Landmark className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold tabular-nums text-amber-700 tracking-tight">
              {formatMoney(periodSummary.denominationFee)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              Pagado:{' '}
              <span className="tabular-nums font-semibold text-emerald-700">
                {formatMoney(periodSummary.denominationalPaid)}
              </span>{' '}
              · Pend.:{' '}
              <span className="tabular-nums font-semibold text-amber-800">
                {formatMoney(periodSummary.pendingDenominationFee)}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Main Analytics Row: 6-Month Cash Flow Chart + Latest Acta & Income Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Cash Flow Chart (2 columns) */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Flujo Mensual de Caja (Últimos 6 Meses)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Comparativo de ingresos recaudados frente a egresos operativos
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" aria-hidden="true" />
                Ingresos
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" aria-hidden="true" />
                Egresos
              </span>
            </div>
          </div>

          <div className="mt-4 h-60 w-full">
            {hasChartData ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashFlowSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatCompactCurrency}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                  />
                  <Tooltip
                    formatter={(value) => formatMoney(Number(value ?? 0) || 0)}
                    contentStyle={{
                      borderRadius: '0.5rem',
                      borderColor: '#e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="ingresos" name="Ingresos" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="egresos" name="Egresos" fill="#e11d48" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 bg-slate-50/70 rounded-lg border border-dashed border-slate-200">
                <p className="text-sm font-semibold text-slate-700">
                  Aún no hay movimientos registrados en los últimos 6 meses
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm">
                  Registra el primer diezmo, ofrenda o gasto de la iglesia para visualizar automáticamente el comportamiento mensual de tesorería.
                </p>
                {canWrite && (
                  <div className="flex items-center gap-2 mt-4">
                    <button
                      type="button"
                      onClick={onOpenIncomeModal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Registrar Primer Ingreso</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenCashCountModal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Calculator className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Hacer Arqueo de Culto</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Compact Income Distribution Strip */}
          {periodSummary.totalIncomes > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Diezmos</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                  {formatMoney(periodSummary.tithesTotal)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Ofrenda General</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                  {formatMoney(periodSummary.generalOfferingsTotal)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Misiones</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                  {formatMoney(periodSummary.missionsTotal)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Pro-Templo y Otros</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                  {formatMoney(periodSummary.templeFundTotal + periodSummary.otherIncomesTotal)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Latest Acta de Conteo Card */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <FileCheck className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Última Acta de Conteo</h3>
              </div>
              <button
                type="button"
                onClick={() => onGoToTab('actas')}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
              >
                Ver historial
              </button>
            </div>

            {latestActa ? (
              <div className="mt-4 space-y-4 text-xs">
                <div>
                  <div className="text-slate-500">Culto verificado</div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">{latestActa.serviceName}</div>
                  <div className="text-slate-500 font-mono tabular-nums mt-0.5">{latestActa.date}</div>
                </div>

                <div className="py-3 border-y border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Total Arqueado</span>
                    <span className="text-base font-bold font-mono tabular-nums text-indigo-700">
                      {formatMoney(latestActa.grandTotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>Sobres de diezmo</span>
                    <span className="font-mono tabular-nums text-slate-800 font-medium">
                      {formatMoney(latestActa.totalDiezmos)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>Ofrendas alfolí</span>
                    <span className="font-mono tabular-nums text-slate-800 font-medium">
                      {formatMoney(latestActa.totalOfrendas)}
                    </span>
                  </div>
                </div>

                <div className="space-y-1 text-slate-600">
                  <div>
                    <span className="text-slate-400">Auxiliar 1:</span>{' '}
                    <span className="font-medium text-slate-800">{latestActa.auxiliar1 || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Auxiliar 2:</span>{' '}
                    <span className="font-medium text-slate-800">{latestActa.auxiliar2 || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Tesorero:</span>{' '}
                    <span className="font-medium text-slate-800">{latestActa.tesorero || '—'}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">Sin actas registradas</p>
                <p className="text-xs text-slate-500">
                  Realiza el arqueo de billetes y monedas al finalizar el culto para generar el acta oficial.
                </p>
              </div>
            )}
          </div>

          {canWrite && (
            <button
              type="button"
              onClick={onOpenCashCountModal}
              className="w-full mt-5 py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Calculator className="w-4 h-4" />
              <span>Crear Acta de Conteo</span>
            </button>
          )}
        </div>
      </div>

      {/* Recent Movements Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Últimos Movimientos</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Registros activos sincronizados del equipo de tesorería
            </p>
          </div>
          {canWrite && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenIncomeModal}
                className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Diezmo / Ofrenda</span>
              </button>
              <button
                type="button"
                onClick={onOpenExpenseModal}
                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ArrowDownRight className="w-3.5 h-3.5" />
                <span>Registrar Gasto</span>
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-4">Concepto y Culto</th>
                <th className="py-3 px-4">Feligrés / Beneficiario</th>
                <th className="py-3 px-4">Comprobante</th>
                <th className="py-3 px-4">Registrado por</th>
                <th className="py-3 px-4 text-right">Monto</th>
                <th className="py-3 px-4 text-center">Recibo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading && activeFilteredTx.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={`skeleton-${i}`} className="animate-pulse">
                    <td className="py-3.5 px-4"><div className="h-4 w-20 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-36 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-32 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-20 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-24 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4 text-right"><div className="h-4 w-20 bg-slate-200 rounded ml-auto" /></td>
                    <td className="py-3.5 px-4 text-center"><div className="h-4 w-6 bg-slate-200 rounded mx-auto" /></td>
                  </tr>
                ))
              ) : (
                activeFilteredTx.slice(0, 8).map((tx) => {
                  const isIncome = tx.type === 'income';
                  const isTransfer = tx.type === 'transfer';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                          <span>{getCategoryLabel(tx.category, tx.type, config.customCategories)}</span>
                          {tx.status === 'pendiente_revision' && (
                            <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                              Pendiente
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {tx.serviceName} · <span className="capitalize">{tx.paymentMethod}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-800">
                        {tx.memberOrPayee}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {tx.receiptNumber}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div className="font-medium text-slate-800">{tx.recordedBy}</div>
                        <div className="text-slate-400">{tx.recordedByRole}</div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span
                          className={`font-mono tabular-nums font-bold text-sm ${
                            isTransfer
                              ? 'text-indigo-700'
                              : isIncome
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {isTransfer ? '↔ ' : isIncome ? '+' : '-'}
                          {formatMoney(tx.amount)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => onSelectTransactionForPrint(tx)}
                          aria-label={`Imprimir recibo de ${tx.memberOrPayee} (${tx.receiptNumber})`}
                          className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}

              {!isLoading && activeFilteredTx.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-10 px-4">
                    <p className="text-sm font-medium text-slate-700">
                      No hay movimientos registrados para este período.
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Registra un diezmo, ofrenda o egreso o cambia el filtro de mes.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {activeFilteredTx.length > 8 && (
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs">
            <span className="text-slate-500">
              Mostrando los últimos 8 de <strong className="font-mono tabular-nums">{activeFilteredTx.length}</strong> movimientos
            </span>
            <button
              type="button"
              onClick={() => onGoToTab('incomes')}
              className="font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
            >
              Ver libro completo →
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
