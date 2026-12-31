import React from 'react';
import {
  FileDown,
  Printer,
  Calculator,
  FileSpreadsheet,
  Users,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';
import { ChurchConfig } from '../types/treasury';
import { ChurchMoneyLogo } from './ChurchMoneyLogo';
import { generateUserManualPDF } from '../utils/pdfManualGenerator';
import type { NavTabId } from './AppShell';
import { ToastVariant } from './FeedbackUI';

interface UserManualViewProps {
  config: ChurchConfig;
  onOpenCashCountModal: () => void;
  onGoToTab: (tab: NavTabId) => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

export const UserManualView: React.FC<UserManualViewProps> = ({
  config,
  onOpenCashCountModal,
  onGoToTab,
  onNotify,
}) => {
  const handleDownloadPDF = () => {
    try {
      generateUserManualPDF(config);
      onNotify('Manual operativo en PDF generado y descargado.', 'success');
    } catch {
      onNotify('No se pudo generar el PDF. Puedes usar el botón Imprimir.', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Action Header Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Manual Operativo de Tesorería Eclesiástica
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Guía paso a paso para pastores, tesoreros y auxiliares de turno
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadPDF}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 text-amber-400" />
            <span>Descargar Manual PDF</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir</span>
          </button>
        </div>
      </div>

      {/* Printable Manual Document */}
      <article className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 space-y-8 text-slate-700">
        {/* Cover Header */}
        <header className="pb-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <ChurchMoneyLogo size="md" variant="badge" logoUrl={config.logoUrl} />
            <div>
              <h1 className="text-lg font-extrabold text-slate-900 leading-tight">
                {config.churchName}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {config.denomination}
                {config.district ? ` · ${config.district}` : ''}
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-500 sm:text-right">
            <div className="font-semibold text-slate-800">Protocolo de Transparencia Contable</div>
            <div>Moneda oficial: {config.currency}</div>
          </div>
        </header>

        {/* Section 1 */}
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
            01. Roles y Seguridad por Contraseña Personal
          </h3>
          <p className="text-sm leading-relaxed">
            Cada integrante del equipo autorizado (Pastor/Revisor, Tesorero Principal, Auxiliar 1 y
            Auxiliar 2) se identifica al iniciar turno con su contraseña personal cifrada. Todos los
            movimientos guardan automáticamente el nombre y cargo de quien realizó el registro.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                <span>Tesorero Principal y Pastor / Revisor</span>
              </div>
              <p className="text-slate-600 mt-1">
                Acceso completo a libros, balances, exportación Excel, configuración institucional y
                restablecimiento de claves del equipo.
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>Auxiliar 1 y Auxiliar 2</span>
              </div>
              <p className="text-slate-600 mt-1">
                Registro de diezmos, ofrendas, gastos, recibos y actas de arqueo dominical en tiempo
                real con doble testigo.
              </p>
            </div>
          </div>
        </section>

        {/* Section 2 */}
        <section className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">
              02. Arqueo de Culto y Acta de Conteo
            </h3>
            <button
              type="button"
              onClick={onOpenCashCountModal}
              className="print:hidden inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Abrir calculadora de arqueo</span>
            </button>
          </div>
          <ol className="list-decimal pl-5 space-y-1.5 text-sm leading-relaxed">
            <li>
              Al finalizar el culto, abre <strong>Nuevo Arqueo</strong> e ingresa la cantidad física
              de billetes y monedas junto con las transferencias bancarias recibidas.
            </li>
            <li>
              Distribuye el total recaudado entre <em>Sobres de Diezmo</em>,{' '}
              <em>Ofrendas Generales</em> y <em>Fondos Especiales</em> hasta que el cuadre quede en
              cero.
            </li>
            <li>
              Al guardar, el acta queda como respaldo oficial de contraste entre los sobres
              contados y el efectivo físico, <strong>sin crear ingresos adicionales</strong> para
              garantizar cero duplicidades con el registro individual por feligrés.
            </li>
          </ol>
        </section>

        {/* Section 3 */}
        <section className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">
              03. Directorio de Feligresía e Importación Excel
            </h3>
            <button
              type="button"
              onClick={() => onGoToTab('members')}
              className="print:hidden inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
            >
              <span>Ir a Membresía</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-sm leading-relaxed">
            Desde la sección de <strong>Membresía</strong> puedes registrar miembros manualmente o
            cargar un archivo Excel (.xlsx, .xls o .csv) con detección automática de columnas y
            control de duplicados. Cada feligrés cuenta con historial consolidado y certificado
            imprimible de aportes.
          </p>
        </section>

        {/* Section 4 */}
        <section className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">
              04. Informes por Fechas y Libro Excel Denominacional
            </h3>
            <button
              type="button"
              onClick={() => onGoToTab('report')}
              className="print:hidden inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Ir a Informes</span>
            </button>
          </div>
          <p className="text-sm leading-relaxed">
            El libro Excel oficial genera 5 hojas estructuradas listas para revisión del presbiterio
            o sede nacional:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>
              <strong>Resumen_Balance:</strong> Consolidado de ingresos, cálculo automático del{' '}
              {config.tithePercentageToDenomination}% para sede nacional, egresos y saldo neto local.
            </li>
            <li>
              <strong>Libro_Ingresos:</strong> Detalle cronológico con número de sobre/recibo,
              culto, donante y medio de pago.
            </li>
            <li>
              <strong>Libro_Egresos:</strong> Comprobantes de salida con categoría, beneficiario y
              justificación.
            </li>
            <li>
              <strong>Actas_Conteo_Cultos:</strong> Historial de arqueos con firmas de testigos.
            </li>
            <li>
              <strong>Directorio_Miembros:</strong> Listado de feligreses activos e inactivos.
            </li>
          </ul>
        </section>

        {/* Signatures Footer */}
        <footer className="pt-8 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6 text-center text-xs">
          <div>
            <div className="border-b border-slate-300 h-10 mb-2" />
            <div className="font-bold text-slate-900">{config.pastorName}</div>
            <div className="text-slate-500">Pastor Titular</div>
          </div>
          <div>
            <div className="border-b border-slate-300 h-10 mb-2" />
            <div className="font-bold text-slate-900">{config.tesoreroName}</div>
            <div className="text-slate-500">Tesorero Principal</div>
          </div>
          <div>
            <div className="border-b border-slate-300 h-10 mb-2" />
            <div className="font-bold text-slate-900">{config.auxiliar1Name}</div>
            <div className="text-slate-500">Auxiliar 1 / Testigo</div>
          </div>
        </footer>
      </article>
    </div>
  );
};
