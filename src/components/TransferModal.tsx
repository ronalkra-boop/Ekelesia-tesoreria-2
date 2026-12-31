import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ArrowLeftRight, AlertCircle, Loader2, CheckCircle2, Lock } from 'lucide-react';
import {
  AppUserSession,
  ChurchConfig,
  Transaction,
  TransferDirection,
} from '../types/treasury';
import { getLocalDateString } from '../utils/dateFilters';
import { getNextConsecutiveReceiptNumber } from '../utils/accountingLogic';
import { canAdministerTreasury, isDateInClosedPeriod } from '../utils/auditAndAuth';

interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  transactions: Transaction[];
  config: ChurchConfig;
  session: AppUserSession;
  onSaveTransfer: (tx: Transaction) => Promise<void>;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  transactions,
  config,
  session,
  onSaveTransfer,
}) => {
  const [direction, setDirection] = useState<TransferDirection>('cash_to_bank');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => getLocalDateString());
  const [receiptNumber, setReceiptNumber] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setDirection('cash_to_bank');
    setAmount('');
    setDate(getLocalDateString());
    setReceiptNumber(getNextConsecutiveReceiptNumber(transactions, 'transfer'));
    setDescription('');
    setError(null);
    setIsSubmitting(false);
  }, [isOpen, transactions]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const isClosedDate = isDateInClosedPeriod(date, config.closedPeriodUntil);
  const currency = config.currency || 'COP';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Ingresa un monto válido mayor a 0.');
      return;
    }
    if (!date) {
      setError('Selecciona la fecha del traslado.');
      return;
    }
    if (isClosedDate) {
      setError(
        `El período contable hasta ${config.closedPeriodUntil} está cerrado. Selecciona una fecha posterior.`
      );
      return;
    }

    const isCashToBank = direction === 'cash_to_bank';
    const tx: Transaction = {
      id: `tx_trl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'transfer',
      category: isCashToBank ? 'traslado_caja_banco' : 'traslado_banco_caja',
      transferDirection: direction,
      amount: numericAmount,
      date,
      serviceName: 'Traslado Interno Caja ↔ Banco',
      memberOrPayee: isCashToBank
        ? 'Consignación Efectivo a Banco'
        : 'Retiro Bancario a Caja Efectivo',
      paymentMethod: isCashToBank ? 'consignacion' : 'efectivo',
      receiptNumber:
        receiptNumber.trim() || getNextConsecutiveReceiptNumber(transactions, 'transfer'),
      description:
        description.trim() ||
        (isCashToBank
          ? 'Consignación de efectivo de caja general a cuenta bancaria de la iglesia.'
          : 'Retiro de cuenta bancaria para abastecer efectivo en caja local.'),
      recordedBy: session.name,
      recordedByRole: session.role,
      recordedByUid: session.uid || '',
      status: canAdministerTreasury(session) ? 'aprobado' : 'pendiente_revision',
      createdAt: new Date().toISOString(),
    };

    setIsSubmitting(true);
    try {
      await onSaveTransfer(tx);
      onClose();
    } catch {
      setError('No se pudo guardar el traslado. Verifica tu conexión o permisos.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfer-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden my-auto">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ArrowLeftRight className="w-5 h-5 text-sky-300 shrink-0" />
            <div className="min-w-0">
              <h2 id="transfer-modal-title" className="text-base font-bold truncate">
                Registrar Traslado Interno Caja ↔ Banco
              </h2>
              <p className="text-xs text-slate-300 truncate">
                Movimiento neutro: no altera ingresos, egresos ni aporte denominacional
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Cerrar ventana"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {isClosedDate && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-start gap-2">
              <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Período cerrado hasta <strong>{config.closedPeriodUntil}</strong>. No se permiten
                movimientos con fecha anterior o igual al cierre.
              </span>
            </div>
          )}

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">
              Dirección del Traslado *
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDirection('cash_to_bank')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  direction === 'cash_to_bank'
                    ? 'border-sky-600 bg-sky-50 text-sky-950 ring-2 ring-sky-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-bold">Caja → Banco</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Consignación de efectivo en cuenta bancaria
                </p>
              </button>
              <button
                type="button"
                onClick={() => setDirection('bank_to_cash')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  direction === 'bank_to_cash'
                    ? 'border-sky-600 bg-sky-50 text-sky-950 ring-2 ring-sky-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-bold">Banco → Caja</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Retiro bancario para efectivo en caja local
                </p>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="trl-amount" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Monto del Traslado ({currency}) *
              </label>
              <input
                id="trl-amount"
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                required
                placeholder="Ej. 500000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

            <div>
              <label htmlFor="trl-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fecha *
              </label>
              <input
                id="trl-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="trl-receipt" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Comprobante / Referencia de Consignación
            </label>
            <input
              id="trl-receipt"
              type="text"
              maxLength={60}
              value={receiptNumber}
              onChange={(e) => setReceiptNumber(e.target.value)}
              className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>

          <div>
            <label htmlFor="trl-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Observación / N° de Comprobante Bancario
            </label>
            <input
              id="trl-desc"
              type="text"
              maxLength={300}
              placeholder={
                direction === 'cash_to_bank'
                  ? 'Ej. Consignación Bancolombia comp. #448921 (recaudo domingo)'
                  : 'Ej. Retiro cajero para fondo de caja menor'
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isClosedDate}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{isSubmitting ? 'Guardando...' : 'Guardar Traslado'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
