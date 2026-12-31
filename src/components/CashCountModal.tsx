import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Calculator,
  Coins,
  Banknote,
  Building2,
  CheckCircle2,
  AlertCircle,
  Plus,
  Minus,
} from 'lucide-react';
import { ActaConteo, ChurchConfig, AppUserSession } from '../types/treasury';
import { SERVICE_NAMES, STANDARD_BILLS, STANDARD_COINS } from '../utils/constants';
import { getLocalDateString } from '../utils/dateFilters';
import { calculateCashCountSummary, formatCurrency } from '../utils/treasuryCalculations';
import { isDateInClosedPeriod } from '../utils/auditAndAuth';

interface CashCountModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ChurchConfig;
  session: AppUserSession;
  onSaveActa: (acta: ActaConteo) => Promise<void>;
}

const createInitialBills = (): Record<string, number> =>
  Object.fromEntries(STANDARD_BILLS.map((d) => [String(d), 0]));

const createInitialCoins = (): Record<string, number> =>
  Object.fromEntries(STANDARD_COINS.map((d) => [String(d), 0]));

export const CashCountModal: React.FC<CashCountModalProps> = ({
  isOpen,
  onClose,
  config,
  session,
  onSaveActa,
}) => {
  const [serviceName, setServiceName] = useState(SERVICE_NAMES[0]);
  const [date, setDate] = useState(() => getLocalDateString());
  const [auxiliar1, setAuxiliar1] = useState(config.auxiliar1Name || '');
  const [auxiliar2, setAuxiliar2] = useState(config.auxiliar2Name || '');
  const [tesorero, setTesorero] = useState(config.tesoreroName || '');

  const [bills, setBills] = useState<Record<string, number>>(createInitialBills);
  const [coins, setCoins] = useState<Record<string, number>>(createInitialCoins);
  const [transfersAmount, setTransfersAmount] = useState<number>(0);

  const [totalDiezmos, setTotalDiezmos] = useState<number>(0);
  const [totalOfrendas, setTotalOfrendas] = useState<number>(0);
  const [totalEspeciales, setTotalEspeciales] = useState<number>(0);

  const [observations, setObservations] = useState<string>('');
  const [discrepancyReason, setDiscrepancyReason] = useState<string>('');
  const [confirmDiscrepancy, setConfirmDiscrepancy] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Reset form cleanly on open and sync live officers from config
  useEffect(() => {
    if (!isOpen) return;
    setServiceName(SERVICE_NAMES[0]);
    setDate(getLocalDateString());
    setAuxiliar1(config.auxiliar1Name || '');
    setAuxiliar2(config.auxiliar2Name || '');
    setTesorero(config.tesoreroName || '');
    setBills(createInitialBills());
    setCoins(createInitialCoins());
    setTransfersAmount(0);
    setTotalDiezmos(0);
    setTotalOfrendas(0);
    setTotalEspeciales(0);
    setObservations('');
    setDiscrepancyReason('');
    setConfirmDiscrepancy(false);
    setFormError(null);
  }, [isOpen, config.auxiliar1Name, config.auxiliar2Name, config.tesoreroName]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const summary = useMemo(
    () =>
      calculateCashCountSummary(
        bills,
        coins,
        transfersAmount,
        totalDiezmos,
        totalOfrendas,
        totalEspeciales
      ),
    [bills, coins, transfersAmount, totalDiezmos, totalOfrendas, totalEspeciales]
  );

  if (!isOpen) return null;

  const formatMoney = (amount: number) => formatCurrency(amount, config.currency || 'COP');
  const periodLocked = isDateInClosedPeriod(date, config.closedPeriodUntil);

  const handleBillCountChange = (denom: string, val: number) => {
    setBills((prev) => ({ ...prev, [denom]: Math.max(0, Math.floor(val || 0)) }));
    if (formError) setFormError(null);
  };

  const handleCoinCountChange = (denom: string, val: number) => {
    setCoins((prev) => ({ ...prev, [denom]: Math.max(0, Math.floor(val || 0)) }));
    if (formError) setFormError(null);
  };

  const handleAssignDifferenceToOfferings = () => {
    if (summary.difference > 0) {
      setTotalOfrendas((prev) => prev + summary.difference);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (periodLocked) {
      setFormError(
        `El período contable está cerrado hasta ${config.closedPeriodUntil}. Selecciona una fecha posterior.`
      );
      return;
    }

    if (summary.grandTotal <= 0) {
      setFormError('Ingresa al menos un billete, moneda o transferencia para registrar el arqueo.');
      return;
    }

    const hasDiscrepancy = summary.grandTotal > 0 && !summary.isBalanced;
    const cleanDiscrepancyReason = discrepancyReason.trim();
    if (hasDiscrepancy) {
      if (cleanDiscrepancyReason.length < 10) {
        setFormError(
          'El arqueo presenta una diferencia (sobrante/faltante). Cuadra los conceptos o escribe una justificación detallada de al menos 10 caracteres.'
        );
        return;
      }
      if (!confirmDiscrepancy) {
        setFormError(
          'Confirma que la diferencia del arqueo fue verificada por los testigos antes de guardar el acta descuadrada.'
        );
        return;
      }
    }

    const baseObservations =
      observations.trim() ||
      'Arqueo de culto efectuado conforme a las normas de tesorería eclesiástica.';
    const finalObservations = hasDiscrepancy
      ? `${baseObservations} [Diferencia de arqueo (${summary.difference > 0 ? 'Sobrante' : 'Faltante'} ${formatMoney(Math.abs(summary.difference))}): ${cleanDiscrepancyReason}]`.slice(
          0,
          1000
        )
      : baseObservations.slice(0, 1000);

    try {
      setIsSubmitting(true);
      const newActa: ActaConteo = {
        id: `acta-${Date.now()}`,
        serviceName,
        date,
        auxiliar1: auxiliar1.trim() || config.auxiliar1Name || 'Auxiliar 1',
        auxiliar2: auxiliar2.trim() || config.auxiliar2Name || 'Auxiliar 2',
        tesorero: tesorero.trim() || config.tesoreroName || 'Tesorero Principal',
        bills,
        coins,
        transfersAmount: summary.transfersAmount,
        totalDiezmos: Math.max(0, Number(totalDiezmos) || 0),
        totalOfrendas: Math.max(0, Number(totalOfrendas) || 0),
        totalEspeciales: Math.max(0, Number(totalEspeciales) || 0),
        grandTotal: summary.grandTotal,
        observations: finalObservations,
        recordedBy: session.name,
        recordedByUid: session.uid || session.roleId || `user-${Date.now()}`,
        createdAt: new Date().toISOString(),
        verified: summary.isBalanced,
        ...(hasDiscrepancy
          ? {
              discrepancyAmount: summary.difference,
              discrepancyReason: cleanDiscrepancyReason.slice(0, 400),
            }
          : {}),
        status: 'activa',
      };

      await onSaveActa(newActa);
      onClose();
    } catch (err) {
      console.error(err);
      setFormError('No se pudo guardar el acta de conteo. Inténtalo nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-count-modal-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    >
      <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full overflow-hidden border border-slate-200 text-slate-800 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cash-count-modal-title" className="text-base font-bold">
                Acta Digital de Conteo de Ofrendas
              </h2>
              <p className="text-xs text-slate-400">
                Arqueo verificado de billetes, monedas y transferencias del culto
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar acta de conteo"
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6 text-xs">
          {(formError || periodLocked) && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                {formError ||
                  `El período contable está cerrado hasta ${config.closedPeriodUntil}. No se pueden crear actas con esa fecha.`}
              </span>
            </div>
          )}

          {/* Service, Date & Signatories */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label htmlFor="acta-service" className="block font-semibold text-slate-700 mb-1">
                Culto o Reunión *
              </label>
              <select
                id="acta-service"
                value={serviceName}
                onChange={(e) => setServiceName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              >
                {SERVICE_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="acta-date" className="block font-semibold text-slate-700 mb-1">
                Fecha del Arqueo *
              </label>
              <input
                id="acta-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full font-mono rounded-lg border border-slate-300 bg-white px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            <div>
              <label htmlFor="acta-tesorero" className="block font-semibold text-slate-700 mb-1">
                Tesorero Supervisor
              </label>
              <input
                id="acta-tesorero"
                type="text"
                value={tesorero}
                onChange={(e) => setTesorero(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="acta-aux1" className="block font-semibold text-slate-700 mb-1">
                Auxiliar 1 (Conteo) *
              </label>
              <input
                id="acta-aux1"
                type="text"
                value={auxiliar1}
                onChange={(e) => setAuxiliar1(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="acta-aux2" className="block font-semibold text-slate-700 mb-1">
                Auxiliar 2 (Verificación)
              </label>
              <input
                id="acta-aux2"
                type="text"
                value={auxiliar2}
                onChange={(e) => setAuxiliar2(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Bills & Coins Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Bills */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Banknote className="w-4 h-4 text-emerald-600" />
                  <span>Conteo de Billetes</span>
                </div>
                <span className="font-mono tabular-nums font-bold text-emerald-700">
                  {formatMoney(summary.totalBills)}
                </span>
              </div>
              <div className="space-y-2">
                {STANDARD_BILLS.map((denom) => {
                  const key = String(denom);
                  const qty = bills[key] || 0;
                  return (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span className="font-mono tabular-nums font-semibold text-slate-700 w-24">
                        {formatMoney(denom)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleBillCountChange(key, qty - 1)}
                          aria-label={`Restar billete de ${denom}`}
                          className="w-7 h-7 rounded-md border border-slate-200 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min="0"
                          aria-label={`Cantidad de billetes de ${denom}`}
                          value={qty}
                          onChange={(e) => handleBillCountChange(key, Number(e.target.value))}
                          className="w-16 text-center font-mono tabular-nums font-semibold border border-slate-300 rounded-md py-1"
                        />
                        <button
                          type="button"
                          onClick={() => handleBillCountChange(key, qty + 1)}
                          aria-label={`Sumar billete de ${denom}`}
                          className="w-7 h-7 rounded-md border border-slate-200 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="font-mono tabular-nums text-slate-600 text-right w-24">
                        {formatMoney(denom * qty)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Coins & Transfers */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-4">
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-3">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Coins className="w-4 h-4 text-amber-600" />
                    <span>Conteo de Monedas</span>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-amber-700">
                    {formatMoney(summary.totalCoins)}
                  </span>
                </div>
                <div className="space-y-2">
                  {STANDARD_COINS.map((denom) => {
                    const key = String(denom);
                    const qty = coins[key] || 0;
                    return (
                      <div key={key} className="flex items-center justify-between gap-2">
                        <span className="font-mono tabular-nums font-semibold text-slate-700 w-24">
                          {formatMoney(denom)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCoinCountChange(key, qty - 1)}
                            aria-label={`Restar moneda de ${denom}`}
                            className="w-7 h-7 rounded-md border border-slate-200 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="0"
                            aria-label={`Cantidad de monedas de ${denom}`}
                            value={qty}
                            onChange={(e) => handleCoinCountChange(key, Number(e.target.value))}
                            className="w-16 text-center font-mono tabular-nums font-semibold border border-slate-300 rounded-md py-1"
                          />
                          <button
                            type="button"
                            onClick={() => handleCoinCountChange(key, qty + 1)}
                            aria-label={`Sumar moneda de ${denom}`}
                            className="w-7 h-7 rounded-md border border-slate-200 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <span className="font-mono tabular-nums text-slate-600 text-right w-24">
                          {formatMoney(denom * qty)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <label
                  htmlFor="acta-transfers"
                  className="flex items-center gap-1.5 font-semibold text-slate-700 mb-1.5"
                >
                  <Building2 className="w-4 h-4 text-sky-600" />
                  <span>Transferencias / Consignaciones del Culto</span>
                </label>
                <input
                  id="acta-transfers"
                  type="number"
                  min="0"
                  value={transfersAmount || ''}
                  onChange={(e) => setTransfersAmount(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full px-3 py-2 font-mono tabular-nums font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          </div>

          {/* Categorization & Balance Verification */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Distribución por Concepto y Cuadre de Caja
                </h3>
                <p className="text-xs text-slate-500">
                  Asigna el total recaudado entre Diezmos, Ofrendas y Fondos Especiales
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Total Físico + Bancos</div>
                <div className="text-xl font-bold font-mono tabular-nums text-indigo-700">
                  {formatMoney(summary.grandTotal)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="acta-diezmos" className="block font-semibold text-slate-700 mb-1">
                  Sobres de Diezmo
                </label>
                <input
                  id="acta-diezmos"
                  type="number"
                  min="0"
                  value={totalDiezmos || ''}
                  onChange={(e) => setTotalDiezmos(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full px-3 py-2 font-mono tabular-nums font-semibold border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label htmlFor="acta-ofrendas" className="block font-semibold text-slate-700 mb-1">
                  Ofrenda General (Alfolí)
                </label>
                <input
                  id="acta-ofrendas"
                  type="number"
                  min="0"
                  value={totalOfrendas || ''}
                  onChange={(e) => setTotalOfrendas(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full px-3 py-2 font-mono tabular-nums font-semibold border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label htmlFor="acta-especiales" className="block font-semibold text-slate-700 mb-1">
                  Especiales / Misiones / Pro-Templo
                </label>
                <input
                  id="acta-especiales"
                  type="number"
                  min="0"
                  value={totalEspeciales || ''}
                  onChange={(e) => setTotalEspeciales(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full px-3 py-2 font-mono tabular-nums font-semibold border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            {/* Balance Status Banner */}
            <div
              className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                summary.isBalanced
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : summary.grandTotal === 0
                  ? 'bg-white border-slate-200 text-slate-600'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {summary.isBalanced ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>
                  {summary.grandTotal === 0
                    ? 'Ingresa el conteo físico para iniciar el cuadre.'
                    : summary.isBalanced
                    ? 'Cuadre exacto: el efectivo + transferencias coincide al 100% con los conceptos.'
                    : `Diferencia por distribuir: ${formatMoney(summary.difference)} (Clasificado: ${formatMoney(summary.categorizedTotal)})`}
                </span>
              </div>

              {summary.difference > 0 && (
                <button
                  type="button"
                  onClick={handleAssignDifferenceToOfferings}
                  className="px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Asignar {formatMoney(summary.difference)} a Ofrendas
                </button>
              )}
            </div>

            {/* Mandatory Justification when Acta is Unbalanced (P1-08) */}
            {summary.grandTotal > 0 && !summary.isBalanced && (
              <div className="p-3.5 rounded-lg bg-rose-50/80 border border-rose-200 space-y-2.5 text-rose-950">
                <div className="font-bold text-rose-900">
                  Acta descuadrada ({summary.difference > 0 ? 'Sobrante' : 'Faltante'} de{' '}
                  {formatMoney(Math.abs(summary.difference))}) — Justificación obligatoria
                </div>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={discrepancyReason}
                  onChange={(e) => {
                    setDiscrepancyReason(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Explica obligatoriamente el origen de la diferencia (mínimo 10 caracteres)..."
                  className="w-full px-3 py-2 border border-rose-300 rounded-lg bg-white text-slate-800 resize-none focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
                <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-rose-900">
                  <input
                    type="checkbox"
                    checked={confirmDiscrepancy}
                    onChange={(e) => {
                      setConfirmDiscrepancy(e.target.checked);
                      if (formError) setFormError(null);
                    }}
                    className="w-4 h-4 mt-0.5 rounded border-rose-400 text-rose-700 focus:ring-rose-500"
                  />
                  <span>
                    Confirmo que esta diferencia fue verificada por los testigos y debe quedar registrada explícitamente en el acta y bitácora de auditoría.
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* Observations + Auto-Create Ledger Entries */}
          <div className="space-y-3">
            <div>
              <label htmlFor="acta-obs" className="block font-semibold text-slate-700 mb-1">
                Observaciones del Arqueo
              </label>
              <textarea
                id="acta-obs"
                rows={2}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Ej: Arqueo verificado sin novedades. Sobres sellados entregados a tesorería."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg resize-none"
              />
            </div>

            <div className="p-3 rounded-lg bg-emerald-50/80 border border-emerald-200 text-[11px] text-emerald-950 flex items-start gap-2 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong>Acta exclusivamente de verificación (sin duplicidad):</strong> Este arqueo
                contrasta los totales de los sobres contados por concepto contra el efectivo físico
                por denominación y las transferencias. <strong>No crea ingresos nuevos</strong> en
                el Libro de Ingresos; cada sobre debe registrarse individualmente por persona en{' '}
                <strong>Ingresos</strong>.
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || periodLocked}
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Guardando Acta...' : 'Guardar Acta de Conteo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
