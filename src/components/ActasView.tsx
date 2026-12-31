import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Calculator,
  Calendar,
  Eye,
  Printer,
  CheckCircle2,
  X,
  Ban,
  AlertCircle,
} from 'lucide-react';
import { ActaConteo, ChurchConfig } from '../types/treasury';
import { ChurchMoneyLogo } from './ChurchMoneyLogo';
import { formatCurrency } from '../utils/treasuryCalculations';
import { isActiveActa } from '../utils/auditAndAuth';

interface ActasViewProps {
  actas: ActaConteo[];
  config: ChurchConfig;
  canAdmin: boolean;
  canWrite?: boolean;
  onOpenCashCountModal: () => void;
  onVoidActa: (acta: ActaConteo) => void;
}

export const ActasView: React.FC<ActasViewProps> = ({
  actas,
  config,
  canAdmin,
  canWrite = true,
  onOpenCashCountModal,
  onVoidActa,
}) => {
  const [selectedActa, setSelectedActa] = useState<ActaConteo | null>(null);

  useEffect(() => {
    if (!selectedActa) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedActa(null);
    };
    const cleanupPrint = () => {
      document.body.classList.remove('printing-modal');
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('afterprint', cleanupPrint);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('afterprint', cleanupPrint);
      document.body.classList.remove('printing-modal');
    };
  }, [selectedActa]);

  const handlePrintActa = () => {
    document.body.classList.add('printing-modal');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-modal');
    }, 300);
  };

  const formatMoney = (val: number) => formatCurrency(val, config.currency || 'COP');

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Actas de Conteo y Arqueo de Cultos
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Registro formal del recaudo verificado y firmado por auxiliares y tesorería
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={onOpenCashCountModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Calculator className="w-4 h-4" />
            <span>Realizar Nuevo Conteo de Culto</span>
          </button>
        )}
      </div>

      {/* Actas Grid */}
      {actas.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {actas.map((acta) => {
            const isVoided = !isActiveActa(acta);
            return (
              <article
                key={acta.id}
                className={`rounded-xl border p-5 flex flex-col justify-between transition-colors ${
                  isVoided
                    ? 'bg-slate-50 border-rose-200/80 opacity-80'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 pb-3 mb-3 border-b border-slate-100">
                    <span className="font-mono font-semibold text-indigo-700">
                      Acta #{acta.id.slice(-6).toUpperCase()}
                    </span>
                    <span className="font-mono tabular-nums flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {acta.date}
                    </span>
                  </div>

                  <h3
                    className={`font-bold text-sm ${
                      isVoided ? 'text-slate-500 line-through' : 'text-slate-900'
                    }`}
                  >
                    {acta.serviceName}
                  </h3>

                  {isVoided && (
                    <div className="mt-2 p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800">
                      <strong>ANULADA</strong>
                      {acta.voidReason ? `: ${acta.voidReason}` : ''}
                    </div>
                  )}

                  <div className="mt-3 py-3 border-y border-slate-100">
                    <div className="text-xs text-slate-500">Total Recaudado</div>
                    <div
                      className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                        isVoided ? 'text-slate-400 line-through' : 'text-indigo-700'
                      }`}
                    >
                      {formatMoney(acta.grandTotal)}
                    </div>
                    <div className="mt-2.5 space-y-1 text-xs text-slate-600">
                      <div className="flex justify-between">
                        <span>Sobres Diezmo</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatMoney(acta.totalDiezmos)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Ofrendas Alfolí</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatMoney(acta.totalOfrendas)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Especiales / Misiones</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatMoney(acta.totalEspeciales)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 text-xs text-slate-500 space-y-0.5">
                    <div>
                      <span className="text-slate-400">Auxiliar 1:</span>{' '}
                      <span className="text-slate-700 font-medium">{acta.auxiliar1}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">Auxiliar 2:</span>{' '}
                      <span className="text-slate-700 font-medium">{acta.auxiliar2}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">Tesorero:</span>{' '}
                      <span className="text-slate-700 font-medium">{acta.tesorero}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span
                    className={`text-xs font-medium inline-flex items-center gap-1 ${
                      isVoided
                        ? 'text-rose-700'
                        : acta.verified
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {isVoided ? (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        <span>Acta Anulada</span>
                      </>
                    ) : acta.verified ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Cuadre Verificado</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Revisar Cuadre</span>
                      </>
                    )}
                  </span>

                  <div className="flex items-center gap-1">
                    {canAdmin && !isVoided && (
                      <button
                        type="button"
                        onClick={() => onVoidActa(acta)}
                        aria-label={`Anular acta del ${acta.date} (${acta.serviceName})`}
                        title="Anular acta con motivo"
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Ban className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedActa(acta)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Detalle</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-800">
            Aún no hay actas de conteo registradas
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Al terminar cada culto, registra el conteo de billetes, monedas y transferencias para emitir el acta oficial firmada por el equipo de tesorería.
          </p>
          {canWrite && (
            <button
              type="button"
              onClick={onOpenCashCountModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Calculator className="w-4 h-4" />
              <span>Crear Primera Acta de Conteo</span>
            </button>
          )}
        </div>
      )}

      {/* Printable Detail Modal */}
      {selectedActa &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Detalle del Acta de Conteo"
            data-print-modal-root="true"
            className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 print:p-0 print:bg-white print:static"
          >
            <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden print:shadow-none print:border-none">
              <div className="bg-slate-900 text-white px-6 py-3.5 flex items-center justify-between print:hidden">
                <span className="text-sm font-bold">
                  Acta Oficial #{selectedActa.id.slice(-6).toUpperCase()}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintActa}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedActa(null)}
                    aria-label="Cerrar detalle de acta"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-5 text-xs">
                {!isActiveActa(selectedActa) && (
                  <div className="p-3.5 rounded-lg border-2 border-rose-600 bg-rose-50 text-rose-900 space-y-1">
                    <div className="flex items-center gap-2 font-extrabold tracking-wide uppercase text-rose-800">
                      <Ban className="w-4 h-4 shrink-0" />
                      <span>ACTA ANULADA — SIN VALIDEZ CONTABLE</span>
                    </div>
                    {selectedActa.voidReason && (
                      <p className="text-rose-800">
                        <strong>Motivo:</strong> {selectedActa.voidReason}
                      </p>
                    )}
                    {selectedActa.voidedBy && (
                      <p className="text-[11px] text-rose-700">
                        Anulada por {selectedActa.voidedBy}
                        {selectedActa.voidedAt ? ` · ${selectedActa.voidedAt.slice(0, 10)}` : ''}
                      </p>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <div className="flex items-center gap-3">
                  <ChurchMoneyLogo size="md" logoUrl={config.logoUrl} />
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{config.churchName}</h3>
                    <p className="text-slate-500">
                      {config.denomination} · {config.district}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-slate-900">ACTA DE CONTEO</div>
                  <div className="font-mono text-slate-500">{selectedActa.date}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500 block">Culto / Reunión</span>
                  <strong className="text-slate-900">{selectedActa.serviceName}</strong>
                </div>
                <div className="text-right">
                  <span className="text-slate-500 block">Total Verificado</span>
                  <strong className="text-lg font-mono tabular-nums text-indigo-700">
                    {formatMoney(selectedActa.grandTotal)}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-3.5">
                  <h4 className="font-bold text-slate-900 mb-2">Desglose de Billetes</h4>
                  <div className="space-y-1 font-mono tabular-nums">
                    {Object.entries(selectedActa.bills || {})
                      .filter(([, count]) => count > 0)
                      .map(([denom, count]) => (
                        <div key={denom} className="flex justify-between text-slate-700">
                          <span>
                            {formatMoney(Number(denom))} × {count}
                          </span>
                          <span className="font-semibold">{formatMoney(Number(denom) * count)}</span>
                        </div>
                      ))}
                    {Object.values(selectedActa.bills || {}).every((c) => !c) && (
                      <div className="text-slate-400 font-sans">Sin billetes registrados</div>
                    )}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-3.5">
                  <h4 className="font-bold text-slate-900 mb-2">Monedas y Bancos</h4>
                  <div className="space-y-1 font-mono tabular-nums">
                    {Object.entries(selectedActa.coins || {})
                      .filter(([, count]) => count > 0)
                      .map(([denom, count]) => (
                        <div key={denom} className="flex justify-between text-slate-700">
                          <span>
                            {formatMoney(Number(denom))} × {count}
                          </span>
                          <span className="font-semibold">{formatMoney(Number(denom) * count)}</span>
                        </div>
                      ))}
                    {selectedActa.transfersAmount > 0 && (
                      <div className="flex justify-between text-sky-700 pt-1 border-t border-slate-100">
                        <span className="font-sans">Transferencias</span>
                        <span className="font-semibold">{formatMoney(selectedActa.transfersAmount)}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                <h4 className="font-bold text-slate-900">Resumen por Concepto</h4>
                <div className="flex justify-between">
                  <span className="text-slate-600">Sobres de Diezmo</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatMoney(selectedActa.totalDiezmos)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Ofrendas Generales (Alfolí)</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatMoney(selectedActa.totalOfrendas)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Fondos Especiales / Misiones</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatMoney(selectedActa.totalEspeciales)}
                  </span>
                </div>
              </div>

              {selectedActa.observations && (
                <div className="text-slate-600">
                  <strong className="text-slate-800">Observaciones: </strong>
                  {selectedActa.observations}
                </div>
              )}

              <div className="pt-8 grid grid-cols-3 gap-6 text-center">
                <div>
                  <div className="border-b border-slate-400 h-8 mb-1" />
                  <div className="font-semibold text-slate-900">{selectedActa.auxiliar1}</div>
                  <div className="text-slate-500">Auxiliar 1</div>
                </div>
                <div>
                  <div className="border-b border-slate-400 h-8 mb-1" />
                  <div className="font-semibold text-slate-900">{selectedActa.auxiliar2}</div>
                  <div className="text-slate-500">Auxiliar 2</div>
                </div>
                <div>
                  <div className="border-b border-slate-400 h-8 mb-1" />
                  <div className="font-semibold text-slate-900">{selectedActa.tesorero}</div>
                  <div className="text-slate-500">Tesorero</div>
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
