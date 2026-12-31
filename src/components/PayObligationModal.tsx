import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, AlertCircle, Loader2, Receipt } from 'lucide-react';
import { ChurchConfig, Obligation, PaymentMethod, Transaction } from '../types/treasury';
import { getLocalDateString } from '../utils/dateFilters';
import { formatCurrency, getCategoryLabel } from '../utils/treasuryCalculations';
import { getNextConsecutiveReceiptNumber } from '../utils/accountingLogic';
import { isDateInClosedPeriod } from '../utils/auditAndAuth';

export interface PayObligationPayload {
  amount: number;
  date: string;
  paymentMethod: PaymentMethod;
  receiptNumber: string;
  description: string;
  createExpenseTx: boolean;
}

interface PayObligationModalProps {
  obligation: Obligation | null;
  transactions: Transaction[];
  config: ChurchConfig;
  onClose: () => void;
  onConfirmPay: (obligation: Obligation, payload: PayObligationPayload) => Promise<void>;
}

export const PayObligationModal: React.FC<PayObligationModalProps> = ({
  obligation,
  transactions,
  config,
  onClose,
  onConfirmPay,
}) => {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => getLocalDateString());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('transferencia');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [description, setDescription] = useState('');
  const [createExpenseTx, setCreateExpenseTx] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!obligation) return;
    const today = getLocalDateString();
    setAmount(String(obligation.amount || 0));
    setDate(today);
    setPaymentMethod('transferencia');
    setReceiptNumber(getNextConsecutiveReceiptNumber(transactions, 'expense'));
    setDescription(`Pago mensual: ${obligation.title}`);
    setCreateExpenseTx(true);
    setError(null);
    setIsSubmitting(false);
  }, [obligation, transactions]);

  useEffect(() => {
    if (!obligation) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [obligation, isSubmitting, onClose]);

  if (!obligation) return null;

  const currency = config.currency || 'COP';
  const periodLocked = isDateInClosedPeriod(date, config.closedPeriodUntil);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Ingresa un monto de pago mayor a 0.');
      return;
    }
    if (!date) {
      setError('Selecciona la fecha en que se realizó el pago.');
      return;
    }
    if (periodLocked) {
      setError(
        `El período contable está cerrado hasta ${config.closedPeriodUntil}. Elige una fecha posterior.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await onConfirmPay(obligation, {
        amount: numericAmount,
        date,
        paymentMethod,
        receiptNumber:
          receiptNumber.trim() || getNextConsecutiveReceiptNumber(transactions, 'expense'),
        description: description.trim() || `Pago mensual: ${obligation.title}`,
        createExpenseTx,
      });
      onClose();
    } catch {
      setError('No se pudo registrar el pago en la nube. Verifica tu conexión e inténtalo de nuevo.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pay-obligation-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 bg-emerald-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Receipt className="w-5 h-5 text-emerald-300 shrink-0" />
            <div className="min-w-0">
              <h2 id="pay-obligation-title" className="text-base font-bold truncate">
                Registrar Pago de Obligación
              </h2>
              <p className="text-xs text-emerald-200 truncate">
                {obligation.title} · {obligation.payee}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Cerrar ventana"
            className="p-2 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {(error || periodLocked) && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>
                {error ||
                  `El período contable está cerrado hasta ${config.closedPeriodUntil}. No se pueden registrar pagos en esa fecha.`}
              </span>
            </div>
          )}

          {/* Summary info */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Categoría</span>
              <span className="font-semibold text-slate-800">
                {getCategoryLabel(obligation.category, 'expense', config.customCategories)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Presupuesto mensual</span>
              <span className="font-mono tabular-nums font-bold text-slate-900">
                {formatCurrency(obligation.amount, currency)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pay-amount" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Monto Pagado ({currency}) *
              </label>
              <input
                id="pay-amount"
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="pay-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fecha del Pago *
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pay-method" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Medio de Pago
              </label>
              <select
                id="pay-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="transferencia">Transferencia bancaria</option>
                <option value="efectivo">Efectivo (Caja)</option>
                <option value="consignacion">Consignación</option>
                <option value="cheque">Cheque</option>
                <option value="otro">Otro</option>
              </select>
            </div>

            <div>
              <label htmlFor="pay-receipt" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Comprobante / Factura N°
              </label>
              <input
                id="pay-receipt"
                type="text"
                maxLength={60}
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pay-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Concepto / Observación
            </label>
            <input
              id="pay-desc"
              type="text"
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={createExpenseTx}
              onChange={(e) => setCreateExpenseTx(e.target.checked)}
              className="w-4 h-4 mt-0.5 rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
            />
            <span className="text-xs text-emerald-950 leading-relaxed">
              <strong className="font-semibold">Registrar automáticamente en el Libro de Egresos</strong>
              <span className="block text-emerald-800 mt-0.5">
                Descuenta el pago del saldo en caja y genera su recibo imprimible de inmediato.
              </span>
            </span>
          </label>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || periodLocked}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{isSubmitting ? 'Registrando...' : 'Confirmar Pago del Mes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
