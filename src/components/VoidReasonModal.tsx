import React, { useState, useEffect } from 'react';
import { Ban, X, AlertTriangle } from 'lucide-react';

interface VoidReasonModalProps {
  isOpen: boolean;
  title: string;
  subtitle: string;
  checkboxLabel?: string;
  defaultChecked?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string, checked: boolean) => Promise<void>;
}

export const VoidReasonModal: React.FC<VoidReasonModalProps> = ({
  isOpen,
  title,
  subtitle,
  checkboxLabel,
  defaultChecked = true,
  onCancel,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(defaultChecked);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setChecked(defaultChecked);
      setError('');
    }
  }, [isOpen, defaultChecked]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isSubmitting, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = reason.trim();
    if (clean.length < 5) {
      setError('Escribe un motivo claro de al menos 5 caracteres para dejar constancia en auditoría.');
      return;
    }
    setIsSubmitting(true);
    setError('');
    try {
      await onConfirm(clean, checked);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la anulación.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="void-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 bg-rose-950 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Ban className="w-4 h-4 text-rose-300 shrink-0" />
            <h2 id="void-modal-title" className="text-sm font-bold truncate">
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            aria-label="Cerrar diálogo de anulación"
            className="p-1 rounded-lg text-rose-200 hover:text-white hover:bg-rose-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-950">{subtitle}</p>
              <p className="mt-1">
                Por control contable, el registro no se borra de la historia: quedará marcado como{' '}
                <strong>Anulado</strong>, dejará de sumar en los saldos y conservará su consecutivo y auditoría.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="void-reason-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Motivo de la anulación *
            </label>
            <textarea
              id="void-reason-input"
              rows={3}
              required
              minLength={5}
              maxLength={400}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Registro duplicado por error de digitación / Valor ingresado incorrectamente..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500 text-slate-900"
            />
          </div>

          {checkboxLabel && (
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <span>{checkboxLabel}</span>
            </label>
          )}

          {error && (
            <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onCancel}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Anulando...' : 'Confirmar Anulación'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
