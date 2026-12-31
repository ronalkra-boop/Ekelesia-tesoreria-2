import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Ban, Clock } from 'lucide-react';
import { Transaction, ChurchConfig } from '../types/treasury';
import { ChurchMoneyLogo } from './ChurchMoneyLogo';
import { formatCurrency, getCategoryLabel } from '../utils/treasuryCalculations';

interface ReceiptPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  config: ChurchConfig;
}

export const ReceiptPrintModal: React.FC<ReceiptPrintModalProps> = ({
  isOpen,
  onClose,
  transaction,
  config,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const cleanupPrintClass = () => {
      document.body.classList.remove('printing-modal');
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('afterprint', cleanupPrintClass);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('afterprint', cleanupPrintClass);
      document.body.classList.remove('printing-modal');
    };
  }, [isOpen, onClose]);

  if (!isOpen || !transaction) return null;

  const isIncome = transaction.type === 'income';
  const isTransfer = transaction.type === 'transfer';
  const isVoided = transaction.status === 'anulado';
  const isPending = transaction.status === 'pendiente_revision';
  const formatMoney = (val: number) => formatCurrency(val, config.currency || 'COP');

  const handlePrint = () => {
    document.body.classList.add('printing-modal');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-modal');
    }, 300);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Comprobante oficial de tesorería"
      data-print-modal-root="true"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 print:p-0 print:bg-white print:static"
    >
      <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 print:shadow-none print:border-none">
        <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between print:hidden">
          <span className="text-sm font-bold">
            {isTransfer
              ? 'Comprobante de Traslado Interno'
              : isIncome
              ? 'Comprobante de Ingreso'
              : 'Comprobante de Egreso'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar comprobante"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 text-xs">
          {isVoided && (
            <div className="p-3.5 rounded-lg border-2 border-rose-600 bg-rose-50 text-rose-900 space-y-1">
              <div className="flex items-center gap-2 font-extrabold tracking-wide uppercase text-rose-800">
                <Ban className="w-4 h-4 shrink-0" />
                <span>COMPROBANTE ANULADO — SIN VALIDEZ CONTABLE</span>
              </div>
              {transaction.voidReason && (
                <p className="text-rose-800">
                  <strong>Motivo:</strong> {transaction.voidReason}
                </p>
              )}
              {transaction.voidedBy && (
                <p className="text-[11px] text-rose-700">
                  Anulado por {transaction.voidedBy}
                  {transaction.voidedAt ? ` · ${transaction.voidedAt.slice(0, 10)}` : ''}
                </p>
              )}
            </div>
          )}

          {isPending && (
            <div className="p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 flex items-center gap-2 font-semibold">
              <Clock className="w-4 h-4 text-amber-700 shrink-0" />
              <span>PENDIENTE DE REVISIÓN Y APROBACIÓN DE TESORERÍA</span>
            </div>
          )}

          <div className="flex items-start justify-between pb-4 border-b border-slate-200 gap-3">
            <div className="flex items-center gap-3">
              <ChurchMoneyLogo size="md" logoUrl={config.logoUrl} />
              <div>
                <h2 className="text-base font-bold text-slate-900">{config.churchName}</h2>
                <p className="text-slate-500">{config.denomination}</p>
                {config.district && <p className="text-slate-400">{config.district}</p>}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-bold text-slate-900">
                {isTransfer
                  ? 'COMPROBANTE DE TRASLADO'
                  : isIncome
                  ? 'RECIBO DE CAJA'
                  : 'COMPROBANTE DE EGRESO'}
              </div>
              <div className="font-mono font-semibold text-amber-700 mt-0.5">
                {transaction.receiptNumber}
              </div>
              <div className="font-mono text-slate-500 mt-0.5">{transaction.date}</div>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-slate-500">Concepto</div>
              <div className={`text-sm font-bold text-slate-900 ${isVoided ? 'line-through opacity-70' : ''}`}>
                {getCategoryLabel(transaction.category, transaction.type, config.customCategories)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-slate-500">Valor</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums ${
                  isVoided
                    ? 'text-rose-700 line-through'
                    : isTransfer
                    ? 'text-indigo-700'
                    : isIncome
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatMoney(transaction.amount)}
              </div>
            </div>
          </div>

          <dl className="divide-y divide-slate-100">
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-slate-500">
                {isTransfer ? 'Cuenta / Destino' : isIncome ? 'Recibido de' : 'Pagado a'}
              </dt>
              <dd className="font-semibold text-slate-900 text-right">
                {transaction.memberOrPayee}
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-slate-500">Culto / Origen</dt>
              <dd className="text-slate-800 text-right">{transaction.serviceName}</dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-slate-500">Medio de pago</dt>
              <dd className="text-slate-800 capitalize text-right">{transaction.paymentMethod}</dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-slate-500">Detalle</dt>
              <dd className="text-slate-700 text-right max-w-xs">{transaction.description}</dd>
            </div>
          </dl>

          {isIncome && !isVoided && (
            <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200/80 text-center">
              <p className="text-amber-900 italic leading-relaxed">
                &ldquo;Cada uno dé como propuso en su corazón: no con tristeza, ni por necesidad, porque Dios ama al dador alegre.&rdquo;
              </p>
              <span className="text-amber-700 font-semibold block mt-1">2 Corintios 9:7</span>
            </div>
          )}

          <div className="pt-6 border-t border-slate-200 grid grid-cols-2 gap-8 text-center">
            <div>
              <div className="border-b border-slate-400 h-10 mb-1" />
              <div className="font-semibold text-slate-900">{transaction.recordedBy}</div>
              <div className="text-slate-500">{transaction.recordedByRole}</div>
            </div>
            <div>
              <div className="border-b border-slate-400 h-10 mb-1" />
              <div className="font-semibold text-slate-900">{config.tesoreroName}</div>
              <div className="text-slate-500">Tesorero Principal</div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
