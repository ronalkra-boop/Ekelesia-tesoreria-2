import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Plus,
  Search,
  Pencil,
  Trash2,
  Volume2,
  RotateCcw,
  CalendarClock,
  Wallet,
  Building2,
  Zap,
  UserCheck,
} from 'lucide-react';
import { ChurchConfig, Obligation } from '../types/treasury';
import {
  evaluateObligation,
  formatShortSpanishDate,
  summarizeObligations,
} from '../utils/obligationsLogic';
import { formatCurrency, getCategoryLabel } from '../utils/treasuryCalculations';
import {
  BrowserNotificationState,
  getBrowserNotificationState,
  requestBrowserNotificationPermission,
  unlockAudioContext,
} from '../utils/alarmAudio';

type FilterTab = 'all' | 'alerts' | 'pending' | 'paid';

interface ObligationsViewProps {
  obligations: Obligation[];
  config: ChurchConfig;
  canAdmin?: boolean;
  canWrite?: boolean;
  onOpenNewObligation: (draft?: Partial<Obligation>) => void;
  onEditObligation: (obligation: Obligation) => void;
  onDeleteObligation: (obligation: Obligation) => void;
  onToggleAlarm: (obligation: Obligation) => void;
  onOpenPayModal: (obligation: Obligation) => void;
  onUnmarkPaid: (obligation: Obligation) => void;
  onTestAlarm: () => void;
  onNotify: (msg: string, variant?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const ObligationsView: React.FC<ObligationsViewProps> = ({
  obligations,
  config,
  canAdmin = true,
  canWrite = true,
  onOpenNewObligation,
  onEditObligation,
  onDeleteObligation,
  onToggleAlarm,
  onOpenPayModal,
  onUnmarkPaid,
  onTestAlarm,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [notifPermission, setNotifPermission] = useState<BrowserNotificationState>(() =>
    getBrowserNotificationState()
  );

  const currency = config.currency || 'COP';
  const formatMoney = (val: number) => formatCurrency(val, currency);

  const summary = useMemo(() => summarizeObligations(obligations), [obligations]);

  const evaluatedList = useMemo(() => {
    const now = new Date();
    const list = obligations.map((ob) => evaluateObligation(ob, now));
    // Priority sort: overdue -> due today -> upcoming alert -> scheduled -> paid -> paused
    const rank: Record<string, number> = {
      vencido: 0,
      vence_hoy: 1,
      proximo: 2,
      programado: 3,
      pagado: 4,
      pausado: 5,
    };
    return list.sort(
      (a, b) =>
        (rank[a.status] ?? 9) - (rank[b.status] ?? 9) ||
        a.obligation.dueDay - b.obligation.dueDay
    );
  }, [obligations]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return evaluatedList.filter((ev) => {
      if (filterTab === 'alerts' && !ev.isInAlertWindow) return false;
      if (filterTab === 'pending' && (ev.status === 'pagado' || ev.status === 'pausado')) return false;
      if (filterTab === 'paid' && ev.status !== 'pagado') return false;

      if (!q) return true;
      const catLabel = getCategoryLabel(
        ev.obligation.category,
        'expense',
        config.customCategories
      ).toLowerCase();
      return (
        ev.obligation.title.toLowerCase().includes(q) ||
        ev.obligation.payee.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        (ev.obligation.notes || '').toLowerCase().includes(q)
      );
    });
  }, [evaluatedList, filterTab, search, config.customCategories]);

  const handleRequestNotifications = async () => {
    unlockAudioContext();
    const nextState = await requestBrowserNotificationPermission();
    setNotifPermission(nextState);
    if (nextState === 'granted') {
      onNotify('Notificaciones del sistema activadas para alertas de obligaciones.', 'success');
    } else if (nextState === 'denied') {
      onNotify(
        'El navegador bloqueó las notificaciones. Puedes habilitarlas en los ajustes del sitio.',
        'warning'
      );
    } else {
      onNotify('Este dispositivo no permite notificaciones del sistema; la alarma sonora seguirá funcionando dentro de la app.', 'info');
    }
  };

  const starterTemplates: {
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    draft: Partial<Obligation>;
  }[] = [
    {
      title: 'Salario / Sustento del Pastor',
      subtitle: 'Pago mensual · Recordar 2 días antes',
      icon: UserCheck,
      draft: {
        title: 'Salario del Pastor',
        category: 'pastoral',
        payee: config.pastorName || 'Pastor Principal',
        dueDay: 30,
        remindDaysBefore: 2,
        alarmTime: '08:00',
        alarmSound: 'campana',
        alarmEnabled: true,
        active: true,
      },
    },
    {
      title: 'Servicios Públicos (Luz / Agua / Internet)',
      subtitle: 'Pago mensual · Recordar 3 días antes',
      icon: Zap,
      draft: {
        title: 'Pago de Servicios Públicos',
        category: 'servicios_publicos',
        payee: 'Empresa de Energía y Acueducto',
        dueDay: 15,
        remindDaysBefore: 3,
        alarmTime: '09:00',
        alarmSound: 'alarma_clasica',
        alarmEnabled: true,
        active: true,
      },
    },
    {
      title: 'Canon de Arriendo del Templo',
      subtitle: 'Pago mensual · Recordar 2 días antes',
      icon: Building2,
      draft: {
        title: 'Canon de Arriendo',
        category: 'alquiler_sede',
        payee: 'Arrendador del Templo',
        dueDay: 5,
        remindDaysBefore: 2,
        alarmTime: '08:30',
        alarmSound: 'campana',
        alarmEnabled: true,
        active: true,
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Action & Alarm Controls Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Pagos Fijos Mensuales y Alarmas · {config.churchName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Programa compromisos recurrentes con fecha de vencimiento, recordatorio anticipado y alerta sonora.{' '}
            <span className="text-slate-600 font-medium">
              Las alarmas sonoras y avisos del navegador se activan mientras la aplicación permanezca abierta.
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {notifPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={handleRequestNotifications}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                notifPermission === 'granted'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span>
                {notifPermission === 'granted'
                  ? 'Notificaciones Activas'
                  : notifPermission === 'denied'
                  ? 'Notificaciones Bloqueadas'
                  : 'Activar Notificaciones'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              unlockAudioContext();
              onTestAlarm();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
            <span>Probar Alarma</span>
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={() => onOpenNewObligation()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Nuevo Pago Fijo</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Presupuesto Fijo Mensual</span>
            <Wallet className="w-4 h-4 text-slate-700 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 tracking-tight">
              {formatMoney(summary.totalMonthlyBudget)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              <span className="font-mono tabular-nums font-semibold text-slate-700">
                {summary.activeCount}
              </span>{' '}
              {summary.activeCount === 1 ? 'compromiso activo' : 'compromisos activos'}
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Pagado este Mes</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 tracking-tight">
              {formatMoney(summary.totalPaidThisMonth)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              <span className="font-mono tabular-nums font-semibold text-emerald-700">
                {summary.paidCount}
              </span>{' '}
              de <span className="font-mono tabular-nums">{summary.activeCount}</span> cubiertos
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Pendiente por Pagar</span>
            <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 tracking-tight">
              {formatMoney(summary.totalPendingThisMonth)}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              <span className="font-mono tabular-nums font-semibold text-amber-700">
                {summary.pendingCount}
              </span>{' '}
              {summary.pendingCount === 1 ? 'obligación pendiente' : 'obligaciones pendientes'}
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Alertas Activas</span>
            <BellRing
              className={`w-4 h-4 shrink-0 ${
                summary.totalAlertsCount > 0 ? 'text-rose-600' : 'text-slate-400'
              }`}
            />
          </div>
          <div className="mt-3">
            <div
              className={`text-2xl font-extrabold font-mono tabular-nums tracking-tight ${
                summary.overdueCount > 0
                  ? 'text-rose-700'
                  : summary.totalAlertsCount > 0
                  ? 'text-amber-700'
                  : 'text-slate-900'
              }`}
            >
              {summary.totalAlertsCount}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              {summary.overdueCount > 0
                ? `${summary.overdueCount} vencido(s) · ${summary.dueTodayCount + summary.upcomingAlertCount} próximo(s)`
                : summary.totalAlertsCount > 0
                ? `${summary.dueTodayCount} vence hoy · ${summary.upcomingAlertCount} en recordatorio`
                : 'Todos los pagos al día'}
            </p>
          </div>
        </div>
      </div>

      {/* Empty State with One-Click Starter Templates */}
      {obligations.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="max-w-xl">
            <h3 className="text-base font-bold text-slate-900">
              Registra los gastos fijos mensuales de tu iglesia
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
              Configura el día de pago, cuántos días antes deseas el recordatorio y la hora de la alarma sonora. Al pagar, podrás asentarlo automáticamente en el Libro de Egresos.
            </p>
          </div>

          {canWrite ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {starterTemplates.map((tpl) => {
                const Icon = tpl.icon;
                return (
                  <button
                    key={tpl.title}
                    type="button"
                    onClick={() => onOpenNewObligation(tpl.draft)}
                    className="text-left p-4 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-2 rounded-lg bg-slate-100 text-slate-700 shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900">{tpl.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{tpl.subtitle}</div>
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-amber-700">
                      Configurar plantilla →
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Aún no hay obligaciones fijas configuradas. (Modo solo lectura)
            </p>
          )}
        </div>
      ) : (
        /* Obligations Management Table */
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {/* Search & Filter Toolbar */}
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar obligación, proveedor o categoría..."
                aria-label="Buscar obligaciones"
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs self-start sm:self-auto overflow-x-auto max-w-full">
              {(
                [
                  { id: 'all', label: `Todos (${obligations.length})` },
                  { id: 'alerts', label: `Con Alerta (${summary.totalAlertsCount})` },
                  { id: 'pending', label: `Pendientes (${summary.pendingCount})` },
                  { id: 'paid', label: `Pagados (${summary.paidCount})` },
                ] as { id: FilterTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-2.5 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                  <th className="py-3 px-4">Obligación y Categoría</th>
                  <th className="py-3 px-4">Beneficiario</th>
                  <th className="py-3 px-4">Pago y Alarma</th>
                  <th className="py-3 px-4">Estado del Mes</th>
                  <th className="py-3 px-4 text-right">Monto Mensual</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredList.map((ev) => {
                  const ob = ev.obligation;
                  const isPaid = ev.status === 'pagado';
                  const isOverdue = ev.status === 'vencido';
                  const isDueToday = ev.status === 'vence_hoy';
                  const isUpcoming = ev.status === 'proximo';

                  return (
                    <tr
                      key={ob.id}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        !ob.active ? 'opacity-60' : ''
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 text-xs sm:text-sm">
                          {ob.title}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {getCategoryLabel(ob.category, 'expense', config.customCategories)}
                          {ob.notes ? ` · ${ob.notes}` : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs sm:text-sm text-slate-700 font-medium">
                        {ob.payee || '—'}
                      </td>

                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-semibold text-slate-900">
                          Día {ob.dueDay} ({formatShortSpanishDate(ev.dueDate)})
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {ob.alarmEnabled ? (
                            <>
                              Alarma{' '}
                              <span className="font-mono tabular-nums">{ob.alarmTime}</span>
                              {' · '}
                              {ob.remindDaysBefore === 0
                                ? 'mismo día'
                                : `${ob.remindDaysBefore}d antes`}
                            </>
                          ) : (
                            'Alarma silenciada'
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            isPaid
                              ? 'text-emerald-700'
                              : isOverdue
                              ? 'text-rose-700'
                              : isDueToday || isUpcoming
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {isPaid ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : isOverdue ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : isDueToday || isUpcoming ? (
                            <BellRing className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{ev.statusLabel}</span>
                        </div>
                        {isPaid && ob.lastPaidDate && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                            Pagado el {ob.lastPaidDate}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <span className="font-mono tabular-nums font-bold text-sm text-slate-900">
                          {formatMoney(ob.amount)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {canWrite && ob.active && !isPaid && (
                            <button
                              type="button"
                              onClick={() => onOpenPayModal(ob)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Pagar</span>
                            </button>
                          )}

                          {canWrite && ob.active && isPaid && (
                            <button
                              type="button"
                              onClick={() => onUnmarkPaid(ob)}
                              title="Desmarcar pago de este mes"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Desmarcar</span>
                            </button>
                          )}

                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => onToggleAlarm(ob)}
                              aria-label={
                                ob.alarmEnabled
                                  ? `Silenciar alarma de ${ob.title}`
                                  : `Activar alarma de ${ob.title}`
                              }
                              title={ob.alarmEnabled ? 'Alarma activada (clic para silenciar)' : 'Alarma silenciada (clic para activar)'}
                              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                                ob.alarmEnabled
                                  ? 'text-amber-600 hover:bg-amber-50'
                                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                              }`}
                            >
                              {ob.alarmEnabled ? (
                                <Bell className="w-4 h-4" />
                              ) : (
                                <BellOff className="w-4 h-4" />
                              )}
                            </button>
                          )}

                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => onEditObligation(ob)}
                              aria-label={`Editar ${ob.title}`}
                              title="Editar pago fijo"
                              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}

                          {canAdmin && (
                            <button
                              type="button"
                              onClick={() => onDeleteObligation(ob)}
                              aria-label={`Eliminar ${ob.title}`}
                              title="Eliminar pago fijo"
                              className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}

                          {!canWrite && (
                            <span className="text-[11px] text-slate-400">Solo lectura</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredList.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-10 px-4 text-xs sm:text-sm text-slate-500">
                      No hay obligaciones que coincidan con el filtro seleccionado.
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
