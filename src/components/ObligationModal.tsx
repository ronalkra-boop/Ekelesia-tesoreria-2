import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  BellRing,
  Volume2,
  CalendarClock,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  AlarmToneId,
  AppUserSession,
  ChurchConfig,
  Obligation,
} from '../types/treasury';
import { getActiveCategories } from '../utils/categoriesCatalog';
import {
  REMINDER_DAY_OPTIONS,
  formatShortSpanishDate,
  getEffectiveDueDate,
} from '../utils/obligationsLogic';
import { ALARM_TONES, playAlarmBurst, unlockAudioContext } from '../utils/alarmAudio';

interface ObligationModalProps {
  isOpen: boolean;
  obligationToEdit?: Obligation | null;
  initialDraft?: Partial<Obligation> | null;
  config: ChurchConfig;
  session: AppUserSession;
  onClose: () => void;
  onSaveObligation: (obligation: Obligation) => Promise<void>;
}

export const ObligationModal: React.FC<ObligationModalProps> = ({
  isOpen,
  obligationToEdit,
  initialDraft,
  config,
  session,
  onClose,
  onSaveObligation,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('pastoral');
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDay, setDueDay] = useState('1');
  const [remindDaysBefore, setRemindDaysBefore] = useState(2);
  const [alarmTime, setAlarmTime] = useState('08:00');
  const [alarmSound, setAlarmSound] = useState<AlarmToneId>('campana');
  const [alarmEnabled, setAlarmEnabled] = useState(true);
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isTestingSound, setIsTestingSound] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setIsSaving(false);

    if (obligationToEdit) {
      setTitle(obligationToEdit.title || '');
      setCategory(obligationToEdit.category || 'otro_gasto');
      setPayee(obligationToEdit.payee || '');
      setAmount(obligationToEdit.amount ? String(obligationToEdit.amount) : '');
      setDueDay(String(obligationToEdit.dueDay || 1));
      setRemindDaysBefore(
        typeof obligationToEdit.remindDaysBefore === 'number'
          ? obligationToEdit.remindDaysBefore
          : 2
      );
      setAlarmTime(obligationToEdit.alarmTime || '08:00');
      setAlarmSound(obligationToEdit.alarmSound || 'campana');
      setAlarmEnabled(obligationToEdit.alarmEnabled !== false);
      setActive(obligationToEdit.active !== false);
      setNotes(obligationToEdit.notes || '');
    } else if (initialDraft) {
      setTitle(initialDraft.title || '');
      setCategory(initialDraft.category || 'otro_gasto');
      setPayee(initialDraft.payee || '');
      setAmount(initialDraft.amount ? String(initialDraft.amount) : '');
      setDueDay(String(initialDraft.dueDay || 1));
      setRemindDaysBefore(
        typeof initialDraft.remindDaysBefore === 'number'
          ? initialDraft.remindDaysBefore
          : 2
      );
      setAlarmTime(initialDraft.alarmTime || '08:00');
      setAlarmSound(initialDraft.alarmSound || 'campana');
      setAlarmEnabled(initialDraft.alarmEnabled !== false);
      setActive(initialDraft.active !== false);
      setNotes(initialDraft.notes || '');
    } else {
      setTitle('');
      setCategory('pastoral');
      setPayee('');
      setAmount('');
      setDueDay('1');
      setRemindDaysBefore(2);
      setAlarmTime('08:00');
      setAlarmSound('campana');
      setAlarmEnabled(true);
      setActive(true);
      setNotes('');
    }
  }, [isOpen, obligationToEdit, initialDraft]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onClose]);

  const schedulePreview = useMemo(() => {
    const now = new Date();
    const parsedDay = Math.max(1, Math.min(31, Math.floor(Number(dueDay) || 1)));
    const referenceCreatedAt = obligationToEdit?.createdAt || now.toISOString();
    const dueDate = getEffectiveDueDate(parsedDay, now, referenceCreatedAt);
    const safeRemind = Math.max(0, Math.min(30, Math.floor(Number(remindDaysBefore) || 0)));
    const reminderDate = new Date(
      dueDate.getFullYear(),
      dueDate.getMonth(),
      dueDate.getDate() - safeRemind,
      0,
      0,
      0,
      0
    );
    return {
      dueLabel: formatShortSpanishDate(dueDate),
      reminderLabel: formatShortSpanishDate(reminderDate),
    };
  }, [dueDay, remindDaysBefore, obligationToEdit]);

  const expenseCategories = useMemo(
    () =>
      getActiveCategories(
        config,
        'expense',
        obligationToEdit?.category || initialDraft?.category
      ),
    [config, obligationToEdit, initialDraft]
  );

  if (!isOpen) return null;

  const handlePreviewSound = async () => {
    unlockAudioContext();
    setIsTestingSound(true);
    await playAlarmBurst(alarmSound);
    window.setTimeout(() => setIsTestingSound(false), 950);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    const trimmedPayee = payee.trim();
    const numericAmount = Number(amount);
    const numericDueDay = Math.floor(Number(dueDay));
    const numericRemindDays = Math.floor(Number(remindDaysBefore));

    if (!trimmedTitle) {
      setError('Ingresa el nombre del pago fijo (ej. Salario del Pastor, Canon de Arriendo).');
      return;
    }
    if (trimmedTitle.length > 160) {
      setError('El nombre no puede superar 160 caracteres.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
      setError('Ingresa un monto válido mayor o igual a 0.');
      return;
    }
    if (!Number.isFinite(numericDueDay) || numericDueDay < 1 || numericDueDay > 31) {
      setError('El día de pago mensual debe estar entre 1 y 31.');
      return;
    }
    if (!Number.isFinite(numericRemindDays) || numericRemindDays < 0 || numericRemindDays > 30) {
      setError('Los días de anticipación deben estar entre 0 y 30.');
      return;
    }

    const nowIso = new Date().toISOString();
    const payload: Obligation = {
      id: obligationToEdit?.id || `obl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: trimmedTitle,
      category: category || 'otro_gasto',
      payee: trimmedPayee || trimmedTitle,
      amount: numericAmount,
      dueDay: numericDueDay,
      remindDaysBefore: numericRemindDays,
      alarmTime: alarmTime || '08:00',
      alarmSound,
      alarmEnabled,
      active,
      notes: notes.trim().slice(0, 500),
      createdBy: obligationToEdit?.createdBy || session.name,
      createdAt: obligationToEdit?.createdAt || nowIso,
      updatedAt: nowIso,
      ...(obligationToEdit?.lastPaidMonth ? { lastPaidMonth: obligationToEdit.lastPaidMonth } : {}),
      ...(obligationToEdit?.lastPaidDate ? { lastPaidDate: obligationToEdit.lastPaidDate } : {}),
      ...(obligationToEdit?.lastPaidTransactionId
        ? { lastPaidTransactionId: obligationToEdit.lastPaidTransactionId }
        : {}),
    };

    setIsSaving(true);
    try {
      await onSaveObligation(payload);
      onClose();
    } catch {
      setError('No se pudo guardar la obligación en la nube. Verifica tu conexión e inténtalo de nuevo.');
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="obligation-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <BellRing className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 id="obligation-modal-title" className="text-base font-bold truncate">
                {obligationToEdit ? 'Editar Pago Fijo Mensual' : 'Crear Nuevo Pago Fijo'}
              </h2>
              <p className="text-xs text-slate-300 truncate">
                Compromiso recurrente con recordatorio y alarma sonora · {config.churchName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Cerrar ventana"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Title & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="obl-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nombre de la Obligación *
              </label>
              <input
                id="obl-title"
                type="text"
                required
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Salario del Pastor, Luz, Arriendo"
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="obl-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Categoría Contable (Egresos) *
              </label>
              <select
                id="obl-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white text-slate-900"
              >
                {expenseCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Payee & Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="obl-payee" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Beneficiario / Proveedor
              </label>
              <input
                id="obl-payee"
                type="text"
                maxLength={160}
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                placeholder="Ej. Pastor Titular, Empresa de Energía, Arrendador"
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="obl-amount" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Monto Mensual Estimado ({config.currency || 'COP'}) *
              </label>
              <input
                id="obl-amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-900"
              />
            </div>
          </div>

          {/* Schedule & Alarm Configuration */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Programación de Pago y Alarma</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={alarmEnabled}
                  onChange={(e) => setAlarmEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Alarma sonora activa</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="obl-due-day" className="block text-xs font-semibold text-slate-700 mb-1">
                  Día de pago mensual *
                </label>
                <input
                  id="obl-due-day"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={31}
                  required
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Día del mes (1 al 31)
                </p>
              </div>

              <div>
                <label htmlFor="obl-remind-before" className="block text-xs font-semibold text-slate-700 mb-1">
                  Recordar con anticipación
                </label>
                <select
                  id="obl-remind-before"
                  value={remindDaysBefore}
                  onChange={(e) => setRemindDaysBefore(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  {REMINDER_DAY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="obl-alarm-time" className="block text-xs font-semibold text-slate-700 mb-1">
                  Hora de la alarma
                </label>
                <input
                  id="obl-alarm-time"
                  type="time"
                  value={alarmTime}
                  onChange={(e) => setAlarmTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            {/* Live schedule summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 text-xs text-slate-600">
              <span>
                Próximo vencimiento:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {schedulePreview.dueLabel}
                </strong>
              </span>
              <span>
                Alarma inicia:{' '}
                <strong className="font-mono tabular-nums text-amber-700">
                  {schedulePreview.reminderLabel} · {alarmTime || '08:00'}
                </strong>
              </span>
            </div>

            {/* Sound Tone Selector + Test Button */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end pt-1">
              <div>
                <label htmlFor="obl-alarm-sound" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tono de Alarma
                </label>
                <select
                  id="obl-alarm-sound"
                  value={alarmSound}
                  onChange={(e) => setAlarmSound(e.target.value as AlarmToneId)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  {ALARM_TONES.map((tone) => (
                    <option key={tone.id} value={tone.id}>
                      {tone.label} — {tone.description}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handlePreviewSound}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Volume2 className={`w-4 h-4 text-amber-600 ${isTestingSound ? 'scale-110' : ''}`} />
                <span>{isTestingSound ? 'Sonando...' : 'Probar tono'}</span>
              </button>
            </div>
          </div>

          {/* Notes & Active Flag */}
          <div>
            <label htmlFor="obl-notes" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Notas o referencia de pago (opcional)
            </label>
            <textarea
              id="obl-notes"
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Número de cuenta bancaria, referencia de contrato de servicios o detalles de pago..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-900"
            />
          </div>

          {obligationToEdit && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-800"
              />
              <span>Mantener este pago fijo activo en el presupuesto mensual</span>
            </label>
          )}

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-amber-400" />
              )}
              <span>
                {isSaving
                  ? 'Guardando...'
                  : obligationToEdit
                  ? 'Guardar Cambios'
                  : 'Guardar Pago Fijo'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
