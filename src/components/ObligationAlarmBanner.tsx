import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellRing,
  Volume2,
  VolumeX,
  Clock,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { AlarmToneId, ChurchConfig, Obligation } from '../types/treasury';
import {
  ObligationEvaluation,
  evaluateObligation,
  formatShortSpanishDate,
} from '../utils/obligationsLogic';
import { getLocalDateString } from '../utils/dateFilters';
import { formatCurrency } from '../utils/treasuryCalculations';
import {
  sendSystemNotification,
  startAlarmLoop,
  stopAlarmLoop,
  unlockAudioContext,
} from '../utils/alarmAudio';

const DISMISSED_STORAGE_KEY = 'ekklesia_dismissed_alarms_v1';
const SNOOZED_STORAGE_KEY = 'ekklesia_snoozed_alarms_v1';

function readDismissedKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const today = getLocalDateString();
    // Keep only today's keys so storage never grows unbounded
    return new Set(parsed.filter((k) => typeof k === 'string' && k.endsWith(`_${today}`)));
  } catch {
    return new Set();
  }
}

function writeDismissedKeys(keys: Set<string>): void {
  try {
    localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(keys)));
  } catch {
    // ignore storage errors
  }
}

function readSnoozedMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SNOOZED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const active: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && v > now) {
        active[k] = v;
      }
    }
    return active;
  } catch {
    return {};
  }
}

function writeSnoozedMap(map: Record<string, number>): void {
  try {
    localStorage.setItem(SNOOZED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

interface ObligationAlarmBannerProps {
  obligations: Obligation[];
  config: ChurchConfig;
  enabled: boolean;
  testSignal: number;
  onGoToPay: (obligation: Obligation) => void;
  onGoToObligations: () => void;
}

export const ObligationAlarmBanner: React.FC<ObligationAlarmBannerProps> = ({
  obligations,
  config,
  enabled,
  testSignal,
  onGoToPay,
  onGoToObligations,
}) => {
  const [tick, setTick] = useState(0);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => readDismissedKeys());
  const [snoozedMap, setSnoozedMap] = useState<Record<string, number>>(() => readSnoozedMap());
  const [isTestRinging, setIsTestRinging] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const lastTestSignalRef = useRef<number>(testSignal);
  const lastNotifiedSignatureRef = useRef<string>('');

  // Re-evaluate alarms every 30 seconds
  useEffect(() => {
    if (!enabled) return;
    const interval = window.setInterval(() => {
      setTick((t) => t + 1);
    }, 30000);
    return () => window.clearInterval(interval);
  }, [enabled]);

  // Trigger test alarm when user clicks "Probar Alarma"
  useEffect(() => {
    if (testSignal > 0 && testSignal !== lastTestSignalRef.current) {
      lastTestSignalRef.current = testSignal;
      setIsTestRinging(true);
    }
  }, [testSignal]);

  const dueEvaluations: ObligationEvaluation[] = useMemo(() => {
    if (!enabled) return [];
    const now = new Date();
    return obligations
      .map((ob) => evaluateObligation(ob, now, dismissedKeys, snoozedMap))
      .filter((ev) => ev.isAlarmDueNow);
    // tick intentionally triggers periodic re-evaluation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obligations, enabled, dismissedKeys, snoozedMap, tick]);

  const isRinging = enabled && (dueEvaluations.length > 0 || isTestRinging);
  const primaryTone: AlarmToneId = dueEvaluations[0]?.obligation.alarmSound || 'campana';

  const alarmSignature = useMemo(() => {
    if (isTestRinging && dueEvaluations.length === 0) return `test_${testSignal}`;
    return dueEvaluations.map((ev) => `${ev.obligation.id}_${ev.dueDateStr}`).join('|');
  }, [dueEvaluations, isTestRinging, testSignal]);

  // Start / stop audible alarm loop & send system notification
  useEffect(() => {
    if (!isRinging) {
      stopAlarmLoop();
      setAutoplayBlocked(false);
      lastNotifiedSignatureRef.current = '';
      return;
    }

    let cancelled = false;
    void startAlarmLoop(primaryTone).then((started) => {
      if (!cancelled) {
        setAutoplayBlocked(!started);
      }
    });

    if (alarmSignature && alarmSignature !== lastNotifiedSignatureRef.current) {
      lastNotifiedSignatureRef.current = alarmSignature;
      if (dueEvaluations.length > 0) {
        const first = dueEvaluations[0];
        const title =
          dueEvaluations.length === 1
            ? `Recordatorio de Pago: ${first.obligation.title}`
            : `${dueEvaluations.length} pagos fijos requieren atención`;
        const body =
          dueEvaluations.length === 1
            ? `${first.statusLabel} · ${formatCurrency(first.obligation.amount, config.currency || 'COP')} (${first.obligation.payee})`
            : dueEvaluations.map((e) => e.obligation.title).join(', ');
        void sendSystemNotification(title, body, `ekklesia-alarm-${alarmSignature}`);
      } else if (isTestRinging) {
        void sendSystemNotification(
          `Prueba de Alarma · ${config.churchName}`,
          'Así sonará y aparecerá el recordatorio cuando un pago fijo llegue a su fecha programada.',
          `ekklesia-alarm-test-${testSignal}`
        );
      }
    }

    return () => {
      cancelled = true;
      stopAlarmLoop();
    };
  }, [isRinging, primaryTone, alarmSignature, dueEvaluations, isTestRinging, config.churchName, config.currency, testSignal]);

  const handleEnableSoundNow = useCallback(async () => {
    unlockAudioContext();
    const started = await startAlarmLoop(primaryTone);
    setAutoplayBlocked(!started);
  }, [primaryTone]);

  const handleDismissToday = useCallback(() => {
    stopAlarmLoop();
    setIsTestRinging(false);
    if (dueEvaluations.length > 0) {
      const today = getLocalDateString();
      const next = new Set(dismissedKeys);
      dueEvaluations.forEach((ev) => next.add(`${ev.obligation.id}_${today}`));
      setDismissedKeys(next);
      writeDismissedKeys(next);
    }
  }, [dueEvaluations, dismissedKeys]);

  const handleSnooze15Min = useCallback(() => {
    stopAlarmLoop();
    setIsTestRinging(false);
    if (dueEvaluations.length > 0) {
      const until = Date.now() + 15 * 60 * 1000;
      const next = { ...snoozedMap };
      dueEvaluations.forEach((ev) => {
        next[ev.obligation.id] = until;
      });
      setSnoozedMap(next);
      writeSnoozedMap(next);
    }
  }, [dueEvaluations, snoozedMap]);

  const handlePayNow = useCallback(
    (obligation: Obligation) => {
      stopAlarmLoop();
      setIsTestRinging(false);
      // Snooze for 30 min while user fills payment modal so alarm doesn't interrupt typing
      const next = { ...snoozedMap, [obligation.id]: Date.now() + 30 * 60 * 1000 };
      setSnoozedMap(next);
      writeSnoozedMap(next);
      onGoToObligations();
      onGoToPay(obligation);
    },
    [snoozedMap, onGoToObligations, onGoToPay]
  );

  if (!isRinging) return null;

  const currency = config.currency || 'COP';
  const isPureTest = isTestRinging && dueEvaluations.length === 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alarm-banner-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-amber-300 w-full max-w-lg overflow-hidden">
        {/* Top Alarm Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 id="alarm-banner-title" className="text-base font-bold truncate">
                {isPureTest
                  ? 'Prueba de Alarma Sonora'
                  : dueEvaluations.length === 1
                  ? 'Alarma de Pago Fijo Pendiente'
                  : `${dueEvaluations.length} Pagos Fijos con Alarma`}
              </h2>
              <p className="text-xs text-slate-300 truncate">
                {config.churchName} · Control de Obligaciones
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {autoplayBlocked && (
            <button
              type="button"
              onClick={handleEnableSoundNow}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>Toca aquí para activar el sonido de la alarma</span>
            </button>
          )}

          {isPureTest ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-sm">
              <div className="font-bold text-slate-900">
                La alarma sonora está funcionando correctamente
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cuando alguno de tus pagos fijos (salario del pastor, servicios públicos, arriendo) entre en sus días de recordatorio y llegue a la hora configurada, sonará esta alerta y enviará una notificación en tu dispositivo.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {dueEvaluations.map((ev) => {
                const ob = ev.obligation;
                const isOverdue = ev.status === 'vencido';
                return (
                  <div
                    key={ob.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {isOverdue ? (
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        ) : (
                          <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                        )}
                        <span className="font-bold text-sm text-slate-900 truncate">
                          {ob.title}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        <span>{ob.payee}</span>
                        <span aria-hidden="true"> · </span>
                        <span className={isOverdue ? 'text-rose-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {ev.statusLabel}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          Vence {formatShortSpanishDate(ev.dueDate)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:flex-col sm:items-end gap-1.5 shrink-0">
                      <span className="font-mono tabular-nums font-extrabold text-sm text-slate-900">
                        {formatCurrency(ob.amount, currency)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handlePayNow(ob)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Registrar Pago</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
            {!isPureTest && (
              <button
                type="button"
                onClick={handleSnooze15Min}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Clock className="w-4 h-4 text-slate-500" />
                <span>Posponer 15 min</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDismissToday}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <VolumeX className="w-4 h-4 text-amber-400" />
              <span>{isPureTest ? 'Detener Prueba' : 'Silenciar Alarma por Hoy'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
