import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Scale,
  Wallet,
  Landmark,
  CheckCircle2,
  AlertTriangle,
  Save,
  History,
  Printer,
  Download,
  Ban,
  Lock,
  X,
  Loader2,
  ClipboardCheck,
} from 'lucide-react';
import {
  AppUserSession,
  CashBankReconciliation,
  ChurchConfig,
  Transaction,
} from '../types/treasury';
import { STANDARD_BILLS, STANDARD_COINS } from '../utils/constants';
import { getLocalDateString } from '../utils/dateFilters';
import { formatCurrency } from '../utils/treasuryCalculations';
import {
  computeCashBankReconciliation,
  computeSystemBalancesAtDate,
} from '../utils/accountingLogic';
import { isActiveReconciliation } from '../utils/auditAndAuth';
import { exportReconciliationExcel } from '../utils/excelExport';
import { ToastVariant } from './FeedbackUI';

interface ReconciliationViewProps {
  transactions: Transaction[];
  reconciliations: CashBankReconciliation[];
  config: ChurchConfig;
  session: AppUserSession;
  canAdmin?: boolean;
  onSaveReconciliation: (rec: CashBankReconciliation) => Promise<void>;
  onVoidReconciliation: (rec: CashBankReconciliation) => void;
  onClosePeriodAtCutoff?: (cutoffDate: string) => Promise<void> | void;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

type ReconciliationSubTab = 'audit' | 'history';

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  transactions,
  reconciliations,
  config,
  session,
  canAdmin = true,
  onSaveReconciliation,
  onVoidReconciliation,
  onClosePeriodAtCutoff,
  onNotify,
}) => {
  const today = useMemo(() => getLocalDateString(), []);
  const [subTab, setSubTab] = useState<ReconciliationSubTab>(canAdmin ? 'audit' : 'history');

  useEffect(() => {
    if (!canAdmin && subTab === 'audit') {
      setSubTab('history');
    }
  }, [canAdmin, subTab]);

  const [auditDate, setAuditDate] = useState<string>(today);
  const [cutoffDate, setCutoffDate] = useState<string>(today);
  const [periodLabel, setPeriodLabel] = useState<string>(() => {
    const label = new Date().toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
    return `Cierre ${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  });

  const [bills, setBills] = useState<Record<string, number>>({});
  const [coins, setCoins] = useState<Record<string, number>>({});

  const [bankStatementInput, setBankStatementInput] = useState<string>('');
  const [pendingDepositsInput, setPendingDepositsInput] = useState<string>('');
  const [pendingWithdrawalsInput, setPendingWithdrawalsInput] = useState<string>('');
  const [bankAdjustmentsInput, setBankAdjustmentsInput] = useState<string>('');

  const [fiscalName, setFiscalName] = useState<string>('');
  const [tesoreroName, setTesoreroName] = useState<string>(config.tesoreroName || '');
  const [pastorName, setPastorName] = useState<string>(config.pastorName || '');
  const [observations, setObservations] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [selectedForPrint, setSelectedForPrint] = useState<CashBankReconciliation | null>(null);

  const currency = config.currency || 'COP';
  const formatMoney = (val: number) => formatCurrency(Math.round(val), currency);

  const systemBooks = useMemo(
    () =>
      computeSystemBalancesAtDate(transactions, cutoffDate, {
        initialCashBalance: config.initialCashBalance,
        initialBankBalance: config.initialBankBalance,
      }),
    [transactions, cutoffDate, config.initialCashBalance, config.initialBankBalance]
  );

  useEffect(() => {
    if (!selectedForPrint) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedForPrint(null);
    };
    const cleanupPrint = () => {
      document.body.classList.remove('printing-modal');
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('afterprint', cleanupPrint);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('afterprint', cleanupPrint);
      cleanupPrint();
    };
  }, [selectedForPrint]);

  const handlePrintSelected = () => {
    document.body.classList.add('printing-modal');
    window.print();
    window.setTimeout(() => {
      document.body.classList.remove('printing-modal');
    }, 600);
  };

  const handleExportRecExcel = async (rec: CashBankReconciliation) => {
    try {
      await exportReconciliationExcel(rec, config);
      onNotify('Acta de conciliación exportada a Excel.', 'success');
    } catch {
      onNotify('No se pudo exportar el acta de conciliación a Excel.', 'error');
    }
  };

  const computed = useMemo(
    () =>
      computeCashBankReconciliation({
        systemCashBalance: systemBooks.cashBalance,
        systemBankBalance: systemBooks.bankBalance,
        bills,
        coins,
        bankStatementBalance: Number(bankStatementInput) || 0,
        pendingDeposits: Number(pendingDepositsInput) || 0,
        pendingWithdrawals: Number(pendingWithdrawalsInput) || 0,
        bankAdjustments: Number(bankAdjustmentsInput) || 0,
      }),
    [
      systemBooks.cashBalance,
      systemBooks.bankBalance,
      bills,
      coins,
      bankStatementInput,
      pendingDepositsInput,
      pendingWithdrawalsInput,
      bankAdjustmentsInput,
    ]
  );

  const handleBillChange = (denom: number, raw: string) => {
    const qty = Math.max(0, Math.floor(Number(raw) || 0));
    setBills((prev) => ({ ...prev, [String(denom)]: qty }));
  };

  const handleCoinChange = (denom: number, raw: string) => {
    const qty = Math.max(0, Math.floor(Number(raw) || 0));
    setCoins((prev) => ({ ...prev, [String(denom)]: qty }));
  };

  const handleSaveAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cutoffDate || !auditDate) {
      onNotify('Define las fechas de corte y de auditoría antes de guardar.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const rec: CashBankReconciliation = {
        id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        auditDate,
        cutoffDate,
        periodLabel: periodLabel.trim() || `Corte ${cutoffDate}`,
        systemCashBalance: systemBooks.cashBalance,
        systemBankBalance: systemBooks.bankBalance,
        bills,
        coins,
        physicalCashTotal: computed.physicalCashTotal,
        cashDifference: computed.cashDifference,
        bankStatementBalance: Number(bankStatementInput) || 0,
        pendingDeposits: Number(pendingDepositsInput) || 0,
        pendingWithdrawals: Number(pendingWithdrawalsInput) || 0,
        bankAdjustments: Number(bankAdjustmentsInput) || 0,
        adjustedBankBalance: computed.adjustedBankBalance,
        bankDifference: computed.bankDifference,
        totalDifference: computed.totalDifference,
        status: computed.status,
        recordStatus: 'activa',
        fiscalName: fiscalName.trim() || 'Fiscal / Revisor Asignado',
        tesoreroName: tesoreroName.trim() || config.tesoreroName || session.name,
        pastorName: pastorName.trim() || config.pastorName || '',
        observations: observations.trim().slice(0, 1000),
        recordedBy: session.name,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await onSaveReconciliation(rec);
      setBills({});
      setCoins({});
      setBankStatementInput('');
      setPendingDepositsInput('');
      setPendingWithdrawalsInput('');
      setBankAdjustmentsInput('');
      setObservations('');
      setSubTab('history');
    } finally {
      setIsSaving(false);
    }
  };

  const formatVariance = (diff: number) => {
    if (Math.abs(diff) < 1) return 'Cuadrado ($0)';
    return diff > 0
      ? `Sobrante +${formatMoney(diff)}`
      : `Faltante −${formatMoney(Math.abs(diff))}`;
  };

  return (
    <div className="space-y-5">
      {/* Header & Sub-tab Switch */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Arqueo de Caja y Conciliación Bancaria (Auditoría Fiscal)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Compara el efectivo físico contado y el extracto bancario real contra los saldos en libros de tesorería
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs self-start shrink-0">
          {canAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'audit'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Nuevo Arqueo</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'history'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Historial ({reconciliations.length})</span>
          </button>
        </div>
      </div>

      {subTab === 'audit' && canAdmin && (
        <form onSubmit={handleSaveAudit} className="space-y-5">
          {/* Cut-off Date & Reference Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="rec-period" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Período / Referencia de Auditoría
              </label>
              <input
                id="rec-period"
                type="text"
                maxLength={120}
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                placeholder="Ej: Cierre Mensual Marzo 2026"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label htmlFor="rec-cutoff" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fecha de Corte de Libros *
              </label>
              <input
                id="rec-cutoff"
                type="date"
                value={cutoffDate}
                onChange={(e) => setCutoffDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label htmlFor="rec-audit-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fecha de Realización del Arqueo *
              </label>
              <input
                id="rec-audit-date"
                type="date"
                value={auditDate}
                onChange={(e) => setAuditDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          {/* Live 3-Column Audit Result Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Arqueo Caja (Efectivo)</span>
                <Wallet className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">Libros al corte:</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatMoney(systemBooks.cashBalance)}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">Físico contado:</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatMoney(computed.physicalCashTotal)}
                </span>
              </div>
              <div
                className={`mt-2.5 pt-2 border-t border-slate-100 text-xs font-bold font-mono tabular-nums ${
                  Math.abs(computed.cashDifference) < 1
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatVariance(computed.cashDifference)}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Conciliación Bancaria</span>
                <Landmark className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">Libros al corte:</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatMoney(systemBooks.bankBalance)}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">Extracto conciliado:</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatMoney(computed.adjustedBankBalance)}
                </span>
              </div>
              <div
                className={`mt-2.5 pt-2 border-t border-slate-100 text-xs font-bold font-mono tabular-nums ${
                  Math.abs(computed.bankDifference) < 1
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatVariance(computed.bankDifference)}
              </div>
            </div>

            <div
              className={`rounded-xl border p-4 flex flex-col justify-between ${
                computed.status === 'cuadrado'
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-amber-50/70 border-amber-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Dictamen Preliminar</span>
                {computed.status === 'cuadrado' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-700" />
                )}
              </div>
              <div className="mt-2">
                <div
                  className={`text-lg font-extrabold ${
                    computed.status === 'cuadrado' ? 'text-emerald-800' : 'text-amber-900'
                  }`}
                >
                  {computed.status === 'cuadrado'
                    ? 'Saldos Cuadrados'
                    : 'Con Diferencia por Revisar'}
                </div>
                <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                  Diferencia neta total: {formatMoney(computed.totalDifference)}
                </p>
              </div>
            </div>
          </div>

          {/* Section A + B Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            {/* Section A: Physical Cash Count */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-amber-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    1. Conteo Físico de Caja (Efectivo)
                  </h3>
                </div>
                <span className="font-mono tabular-nums text-xs font-bold text-slate-800">
                  {formatMoney(computed.physicalCashTotal)}
                </span>
              </div>

              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Bills */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 pb-1 border-b border-slate-100">
                    Billetes ({formatMoney(computed.physicalBillsTotal)})
                  </div>
                  {STANDARD_BILLS.map((denom) => {
                    const qty = bills[String(denom)] || 0;
                    return (
                      <div key={denom} className="flex items-center justify-between gap-2 text-xs">
                        <label
                          htmlFor={`rec-bill-${denom}`}
                          className="font-mono tabular-nums font-semibold text-slate-700 w-24"
                        >
                          ${denom.toLocaleString('es-CO')}
                        </label>
                        <input
                          id={`rec-bill-${denom}`}
                          type="number"
                          inputMode="numeric"
                          min="0"
                          value={qty > 0 ? qty : ''}
                          onChange={(e) => handleBillChange(denom, e.target.value)}
                          placeholder="0"
                          className="w-16 px-2 py-1 text-center font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="font-mono tabular-nums text-slate-600 flex-1 text-right">
                          {formatMoney(qty * denom)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Coins */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 pb-1 border-b border-slate-100">
                    Monedas ({formatMoney(computed.physicalCoinsTotal)})
                  </div>
                  {STANDARD_COINS.map((denom) => {
                    const qty = coins[String(denom)] || 0;
                    return (
                      <div key={denom} className="flex items-center justify-between gap-2 text-xs">
                        <label
                          htmlFor={`rec-coin-${denom}`}
                          className="font-mono tabular-nums font-semibold text-slate-700 w-24"
                        >
                          ${denom.toLocaleString('es-CO')}
                        </label>
                        <input
                          id={`rec-coin-${denom}`}
                          type="number"
                          inputMode="numeric"
                          min="0"
                          value={qty > 0 ? qty : ''}
                          onChange={(e) => handleCoinChange(denom, e.target.value)}
                          placeholder="0"
                          className="w-16 px-2 py-1 text-center font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="font-mono tabular-nums text-slate-600 flex-1 text-right">
                          {formatMoney(qty * denom)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Section B: Bank Reconciliation */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    2. Conciliación con Extracto Bancario
                  </h3>
                </div>
                <span className="font-mono tabular-nums text-xs font-bold text-indigo-800">
                  {formatMoney(computed.adjustedBankBalance)}
                </span>
              </div>

              <div className="p-5 space-y-3.5 flex-1">
                <div>
                  <label htmlFor="rec-bank-stmt" className="block text-xs font-semibold text-slate-700 mb-1">
                    Saldo Real según Extracto Bancario ({currency})
                  </label>
                  <input
                    id="rec-bank-stmt"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={bankStatementInput}
                    onChange={(e) => setBankStatementInput(e.target.value)}
                    placeholder="Ej: 4850000"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="rec-pending-dep" className="block text-xs font-semibold text-slate-700 mb-1">
                      (+) Consignaciones en tránsito
                    </label>
                    <input
                      id="rec-pending-dep"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={pendingDepositsInput}
                      onChange={(e) => setPendingDepositsInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="rec-pending-wd" className="block text-xs font-semibold text-slate-700 mb-1">
                      (−) Pagos / Cheques en tránsito
                    </label>
                    <input
                      id="rec-pending-wd"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={pendingWithdrawalsInput}
                      onChange={(e) => setPendingWithdrawalsInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="rec-bank-adj" className="block text-xs font-semibold text-slate-700 mb-1">
                    (±) Comisiones bancarias, 4x1000 o notas de ajuste
                  </label>
                  <input
                    id="rec-bank-adj"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={bankAdjustmentsInput}
                    onChange={(e) => setBankAdjustmentsInput(e.target.value)}
                    placeholder="0 (usa signo negativo si reduce saldo)"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Saldo Bancario Conciliado:</span>
                    <strong className="font-mono tabular-nums text-slate-900">
                      {formatMoney(computed.adjustedBankBalance)}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Saldo en Libros de Tesorería (Bancos):</span>
                    <strong className="font-mono tabular-nums text-slate-900">
                      {formatMoney(systemBooks.bankBalance)}
                    </strong>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-200">
                    <span className="font-semibold text-slate-700">Resultado Conciliación:</span>
                    <strong
                      className={`font-mono tabular-nums ${
                        Math.abs(computed.bankDifference) < 1
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {formatVariance(computed.bankDifference)}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section C: Audit Signatures & Notes */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-bold text-slate-900">
                3. Certificación del Fiscal, Tesorería y Observaciones
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="rec-fiscal" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre del Fiscal / Auditor *
                </label>
                <input
                  id="rec-fiscal"
                  type="text"
                  maxLength={120}
                  value={fiscalName}
                  onChange={(e) => setFiscalName(e.target.value)}
                  placeholder="Ej: Hno. Revisor Fiscal"
                  required
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label htmlFor="rec-tesorero" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tesorero Responsable
                </label>
                <input
                  id="rec-tesorero"
                  type="text"
                  maxLength={120}
                  value={tesoreroName}
                  onChange={(e) => setTesoreroName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label htmlFor="rec-pastor" className="block text-xs font-semibold text-slate-700 mb-1">
                  Pastor Titular / Testigo
                </label>
                <input
                  id="rec-pastor"
                  type="text"
                  maxLength={120}
                  value={pastorName}
                  onChange={(e) => setPastorName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="rec-obs" className="block text-xs font-semibold text-slate-700 mb-1">
                Observaciones, Hallazgos o Explicación de Diferencias
              </label>
              <textarea
                id="rec-obs"
                rows={3}
                maxLength={1000}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Ej: Se verificaron todos los recibos de ingresos, comprobantes de egresos, efectivo en caja fuerte y extracto bancario del mes..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
              />
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end">
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4 text-amber-400" />
                )}
                <span>{isSaving ? 'Guardando Acta...' : 'Guardar Acta de Arqueo y Conciliación'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* History Sub-Tab */}
      {subTab === 'history' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                  <th className="py-3 px-4">Fecha / Corte</th>
                  <th className="py-3 px-4">Período y Fiscal</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Efectivo Físico</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Banco Conciliado</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Diferencia Total</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reconciliations.map((rec) => {
                  const isVoided = !isActiveReconciliation(rec);
                  const isPeriodAlreadyClosed = Boolean(
                    config.closedPeriodUntil && rec.cutoffDate <= config.closedPeriodUntil
                  );
                  return (
                    <tr
                      key={rec.id}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        isVoided ? 'bg-rose-50/30 opacity-75' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{rec.auditDate}</div>
                        <div className="text-[11px] text-slate-400">Corte: {rec.cutoffDate}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div
                          className={`font-semibold text-xs sm:text-sm ${
                            isVoided ? 'line-through text-slate-500' : 'text-slate-900'
                          }`}
                        >
                          {rec.periodLabel}
                        </div>
                        <div className="text-xs text-slate-500">Fiscal: {rec.fiscalName}</div>
                        {isVoided && rec.voidReason && (
                          <div className="text-[11px] text-rose-700 mt-0.5">
                            Anulada: {rec.voidReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatMoney(rec.physicalCashTotal)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatMoney(rec.adjustedBankBalance)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          isVoided
                            ? 'text-slate-400 line-through'
                            : Math.abs(rec.totalDifference) < 1
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {formatMoney(rec.totalDifference)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {isVoided ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-bold">
                            ACTA ANULADA
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <span
                              className={`text-xs font-bold block ${
                                rec.status === 'cuadrado' ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {rec.status === 'cuadrado' ? 'Cuadrado' : 'Con Diferencia'}
                            </span>
                            {isPeriodAlreadyClosed && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                                <Lock className="w-2.5 h-2.5" />
                                Período cerrado
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedForPrint(rec)}
                            aria-label={`Imprimir acta de ${rec.periodLabel}`}
                            title="Imprimir / Ver PDF"
                            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExportRecExcel(rec)}
                            aria-label={`Exportar Excel de ${rec.periodLabel}`}
                            title="Exportar Excel"
                            className="p-2 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          {canAdmin &&
                            !isVoided &&
                            rec.status === 'cuadrado' &&
                            onClosePeriodAtCutoff &&
                            !isPeriodAlreadyClosed && (
                              <button
                                type="button"
                                onClick={() => void onClosePeriodAtCutoff(rec.cutoffDate)}
                                aria-label={`Cerrar período contable hasta ${rec.cutoffDate}`}
                                title={`Cerrar período contable hasta ${rec.cutoffDate}`}
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors cursor-pointer"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Cerrar período</span>
                              </button>
                            )}
                          {canAdmin && !isVoided && (
                            <button
                              type="button"
                              onClick={() => onVoidReconciliation(rec)}
                              aria-label={`Anular acta de ${rec.periodLabel}`}
                              title="Anular acta con motivo de auditoría"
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

                {reconciliations.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center text-sm text-slate-500">
                      Aún no se han guardado actas de arqueo de caja y conciliación bancaria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Official Printable Audit Certificate Modal */}
      {selectedForPrint &&
        createPortal(
          <div
            data-print-modal-root="true"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reconciliation-print-title"
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:bg-white print:p-0 print:block"
          >
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-3xl w-full overflow-hidden my-auto print:shadow-none print:border-0 print:max-w-none">
              <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between print:hidden">
                <span id="reconciliation-print-title" className="text-sm font-bold">
                  Acta Oficial de Arqueo de Caja y Conciliación Bancaria
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintSelected}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedForPrint(null)}
                    aria-label="Cerrar vista previa"
                    className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-6 sm:p-8 space-y-5 text-slate-900 text-xs sm:text-sm print:p-2">
                {!isActiveReconciliation(selectedForPrint) && (
                  <div className="border-2 border-rose-600 bg-rose-50 text-rose-900 rounded-xl p-3 text-center">
                    <div className="text-sm font-extrabold tracking-widest uppercase">
                      ACTA ANULADA — SIN VALIDEZ CONTABLE
                    </div>
                    {selectedForPrint.voidReason && (
                      <div className="text-xs mt-1">
                        Motivo: {selectedForPrint.voidReason}
                        {selectedForPrint.voidedBy ? ` · Por ${selectedForPrint.voidedBy}` : ''}
                      </div>
                    )}
                  </div>
                )}

                <div className="text-center border-b border-slate-300 pb-4">
                  <h2 className="text-lg font-extrabold uppercase tracking-tight">
                    {config.churchName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {config.denomination} {config.district ? `· ${config.district}` : ''}
                  </p>
                  <h3 className="text-sm font-bold text-slate-800 mt-2 uppercase">
                    Acta de Arqueo Físico de Caja y Conciliación Bancaria
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Período: <strong>{selectedForPrint.periodLabel}</strong> · Fecha de Corte:{' '}
                    <strong className="font-mono">{selectedForPrint.cutoffDate}</strong> · Auditoría:{' '}
                    <strong className="font-mono">{selectedForPrint.auditDate}</strong>
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                    <h4 className="font-bold text-slate-800 border-b border-slate-200 pb-1">
                      I. Arqueo de Caja (Efectivo)
                    </h4>
                    <div className="flex justify-between">
                      <span>Saldo en Libros al corte:</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatMoney(selectedForPrint.systemCashBalance)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Efectivo Físico Contado:</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatMoney(selectedForPrint.physicalCashTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                      <span>Diferencia en Caja:</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(selectedForPrint.cashDifference)}
                      </span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                    <h4 className="font-bold text-slate-800 border-b border-slate-200 pb-1">
                      II. Conciliación Bancaria
                    </h4>
                    <div className="flex justify-between">
                      <span>Saldo según Extracto:</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(selectedForPrint.bankStatementBalance)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Saldo Bancario Conciliado:</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatMoney(selectedForPrint.adjustedBankBalance)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Saldo en Libros (Bancos):</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatMoney(selectedForPrint.systemBankBalance)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                      <span>Diferencia Bancaria:</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(selectedForPrint.bankDifference)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-slate-50">
                  <div className="flex items-center justify-between font-bold text-sm">
                    <span>Dictamen de Auditoría:</span>
                    <span
                      className={
                        selectedForPrint.status === 'cuadrado'
                          ? 'text-emerald-700'
                          : 'text-amber-800'
                      }
                    >
                      {selectedForPrint.status === 'cuadrado'
                        ? 'CUADRADO SIN DIFERENCIAS'
                        : `CON DIFERENCIAS (${formatMoney(selectedForPrint.totalDifference)})`}
                    </span>
                  </div>
                  {selectedForPrint.observations && (
                    <p className="text-xs text-slate-700 mt-2">
                      <strong>Observaciones:</strong> {selectedForPrint.observations}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-6 pt-10 text-center text-xs">
                  <div>
                    <div className="border-t border-slate-400 pt-1.5 font-bold">
                      {selectedForPrint.fiscalName}
                    </div>
                    <div className="text-slate-500">Fiscal / Revisor</div>
                  </div>
                  <div>
                    <div className="border-t border-slate-400 pt-1.5 font-bold">
                      {selectedForPrint.tesoreroName}
                    </div>
                    <div className="text-slate-500">Tesorero Principal</div>
                  </div>
                  <div>
                    <div className="border-t border-slate-400 pt-1.5 font-bold">
                      {selectedForPrint.pastorName || config.pastorName}
                    </div>
                    <div className="text-slate-500">Pastor Titular</div>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
