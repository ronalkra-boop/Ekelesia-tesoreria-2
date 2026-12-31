import React, { useEffect } from 'react';
import { CheckCircle2, AlertTriangle, Info, X, AlertCircle } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  const stylesByVariant: Record<
    ToastVariant,
    { bg: string; icon: React.ReactNode; label: string }
  > = {
    success: {
      bg: 'bg-white border-emerald-200 text-slate-900 shadow-lg',
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />,
      label: 'Completado',
    },
    error: {
      bg: 'bg-white border-rose-200 text-slate-900 shadow-lg',
      icon: <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />,
      label: 'Error',
    },
    warning: {
      bg: 'bg-white border-amber-200 text-slate-900 shadow-lg',
      icon: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />,
      label: 'Atención',
    },
    info: {
      bg: 'bg-white border-slate-200 text-slate-900 shadow-lg',
      icon: <Info className="w-4 h-4 text-sky-600 shrink-0" />,
      label: 'Aviso',
    },
  };

  return (
    <div
      aria-live="polite"
      aria-label="Notificaciones"
      className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] print:hidden pointer-events-none"
    >
      {toasts.map((toast) => {
        const meta = stylesByVariant[toast.variant];
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border ${meta.bg}`}
          >
            <div className="mt-0.5">{meta.icon}</div>
            <div className="flex-1 text-sm leading-snug">
              <span className="sr-only">{meta.label}: </span>
              {toast.message}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Cerrar notificación"
              className="text-slate-400 hover:text-slate-700 p-0.5 rounded transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'default';
  checkboxLabel?: string;
  defaultChecked?: boolean;
}

interface ConfirmDialogProps {
  options: ConfirmDialogOptions | null;
  checked: boolean;
  onCheckedChange: (val: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  options,
  checked,
  onCheckedChange,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!options) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [options, onCancel]);

  if (!options) return null;

  const confirmBtnClasses =
    options.tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : options.tone === 'warning'
      ? 'bg-amber-600 hover:bg-amber-700 text-white'
      : 'bg-slate-900 hover:bg-slate-800 text-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
        <div className="p-6 space-y-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                options.tone === 'danger'
                  ? 'bg-rose-50 text-rose-600'
                  : options.tone === 'warning'
                  ? 'bg-amber-50 text-amber-600'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 id="confirm-dialog-title" className="text-base font-bold text-slate-900">
                {options.title}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">{options.message}</p>
            </div>
          </div>

          {options.checkboxLabel && (
            <label className="flex items-start gap-2.5 pt-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onCheckedChange(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <span>{options.checkboxLabel}</span>
            </label>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
          >
            {options.cancelLabel || 'Cancelar'}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${confirmBtnClasses}`}
          >
            {options.confirmLabel || 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
};
