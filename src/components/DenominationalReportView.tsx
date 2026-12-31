import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ExcelJS from 'exceljs';
import {
  Calendar,
  Download,
  Upload,
  Landmark,
  Printer,
  FileSpreadsheet,
  ArrowUpRight,
  ArrowDownRight,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  Transaction,
  ActaConteo,
  Member,
  ChurchConfig,
  LedgerCategoryType,
} from '../types/treasury';
import {
  DatePreset,
  calculateDaysBetween,
  filterItemsByDateRange,
  formatPeriodDescription,
  getPresetDateRange,
} from '../utils/dateFilters';
import {
  calculateTreasurySummary,
  formatCurrency,
  getCategoryLabel,
} from '../utils/treasuryCalculations';
import { isActiveActa, isActiveTransaction } from '../utils/auditAndAuth';
import {
  ImportPreviewResult,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  SheetImportBatch,
  parseCsvToRows,
  parseImportedTransactionsBatch,
  rowsMatrixToRecords,
  sanitizeExcelCell,
} from '../utils/excelImportParser';
import { exportDenominationalExcel } from '../utils/excelExport';
import { ToastVariant } from './FeedbackUI';

interface DenominationalReportViewProps {
  transactions: Transaction[];
  actas: ActaConteo[];
  members: Member[];
  config: ChurchConfig;
  canAdmin?: boolean;
  onImportTransactions: (transactions: Transaction[]) => Promise<void>;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

const PRESET_OPTIONS: { id: DatePreset; label: string }[] = [
  { id: 'this_month', label: 'Este Mes' },
  { id: 'last_month', label: 'Mes Anterior' },
  { id: 'last_3_months', label: 'Trimestre' },
  { id: 'this_year', label: 'Este Año' },
  { id: 'all', label: 'Todo el Histórico' },
];

function unwrapExcelCellValue(val: ExcelJS.CellValue): unknown {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val;
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text;
    if ('result' in val) return val.result ?? '';
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text).join('');
    }
  }
  return val;
}

function worksheetToRecords(ws: ExcelJS.Worksheet): Record<string, unknown>[] {
  const matrix: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const rawValues = row.values;
    if (!Array.isArray(rawValues)) return;
    const cells = rawValues.slice(1).map((cell) => unwrapExcelCellValue(cell as ExcelJS.CellValue));
    matrix.push(cells);
  });
  return rowsMatrixToRecords(matrix);
}

export const DenominationalReportView: React.FC<DenominationalReportViewProps> = ({
  transactions,
  actas,
  members,
  config,
  canAdmin = true,
  onImportTransactions,
  onNotify,
}) => {
  const initialRange = useMemo(() => getPresetDateRange('this_month'), []);
  const [activePreset, setActivePreset] = useState<DatePreset>('this_month');
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);
  const [periodLabel, setPeriodLabel] = useState<string>(initialRange.label);
  const [isImporting, setIsImporting] = useState(false);
  const [isCommittingImport, setIsCommittingImport] = useState(false);
  const [importPreview, setImportPreview] = useState<
    (ImportPreviewResult & { fileName: string }) | null
  >(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const currency = config.currency || 'COP';
  const formatMoney = (val: number) => formatCurrency(val, currency);

  const handleSelectPreset = (preset: DatePreset) => {
    const range = getPresetDateRange(preset);
    setActivePreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setPeriodLabel(range.label);
  };

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    setActivePreset('custom');
    setPeriodLabel('Periodo Personalizado');
  };

  const handleEndDateChange = (val: string) => {
    setEndDate(val);
    setActivePreset('custom');
    setPeriodLabel('Periodo Personalizado');
  };

  const filteredTx = useMemo(
    () => filterItemsByDateRange(transactions, startDate, endDate),
    [transactions, startDate, endDate]
  );

  const activeFilteredTxCount = useMemo(
    () => filteredTx.filter((t) => isActiveTransaction(t)).length,
    [filteredTx]
  );

  const filteredActas = useMemo(
    () => filterItemsByDateRange(actas, startDate, endDate).filter((a) => isActiveActa(a)),
    [actas, startDate, endDate]
  );

  const summary = useMemo(
    () =>
      calculateTreasurySummary(
        filteredTx,
        config.tithePercentageToDenomination,
        config.customCategories
      ),
    [filteredTx, config.tithePercentageToDenomination, config.customCategories]
  );

  const periodDescription = formatPeriodDescription(startDate, endDate, periodLabel);
  const daySpan = calculateDaysBetween(startDate, endDate);

  const handleExport = async () => {
    try {
      await exportDenominationalExcel(transactions, actas, members, config, {
        startDate,
        endDate,
        label: periodLabel,
      });
      onNotify(`Informe Excel descargado (${periodDescription}).`, 'success');
    } catch {
      onNotify('No se pudo generar el archivo Excel. Intenta nuevamente.', 'error');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.xls')) {
      onNotify(
        'El formato binario antiguo (.xls) no es compatible. Guarda tu hoja como .xlsx o .csv.',
        'warning'
      );
      if (importInputRef.current) importInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      onNotify(
        `El archivo supera el límite máximo permitido (${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB). Divide el archivo por período e intenta nuevamente.`,
        'error'
      );
      if (importInputRef.current) importInputRef.current.value = '';
      return;
    }

    setIsImporting(true);
    try {
      const sheetBatches: SheetImportBatch[] = [];

      if (lowerName.endsWith('.csv')) {
        const text = await file.text();
        sheetBatches.push({
          sheetName: file.name,
          rows: rowsMatrixToRecords(parseCsvToRows(text)),
        });
      } else {
        const buffer = await file.arrayBuffer();
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buffer);

        const incomeSheet = wb.getWorksheet('Libro_Ingresos');
        const expenseSheet = wb.getWorksheet('Libro_Egresos');

        if (incomeSheet || expenseSheet) {
          if (incomeSheet) {
            sheetBatches.push({
              sheetName: 'Libro_Ingresos',
              rows: worksheetToRecords(incomeSheet),
              forcedType: 'income',
            });
          }
          if (expenseSheet) {
            sheetBatches.push({
              sheetName: 'Libro_Egresos',
              rows: worksheetToRecords(expenseSheet),
              forcedType: 'expense',
            });
          }
        } else if (wb.worksheets[0]) {
          sheetBatches.push({
            sheetName: wb.worksheets[0].name || 'Hoja 1',
            rows: worksheetToRecords(wb.worksheets[0]),
          });
        }
      }

      const preview = parseImportedTransactionsBatch(sheetBatches, transactions, {
        customCategories: config.customCategories,
        defaultRecordedBy: config.tesoreroName || 'Tesorería',
        defaultRecordedByRole: 'Tesorero Principal',
        maxRows: MAX_IMPORT_ROWS,
      });

      if (preview.totalRowsScanned === 0) {
        onNotify('El archivo seleccionado no contiene filas de datos debajo de los encabezados.', 'warning');
      } else {
        setImportPreview({ ...preview, fileName: file.name });
      }
    } catch {
      onNotify('No se pudo procesar el archivo Excel seleccionado.', 'error');
    } finally {
      setIsImporting(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importPreview.readyTransactions.length === 0) return;
    setIsCommittingImport(true);
    try {
      await onImportTransactions(importPreview.readyTransactions);
      const dupMsg =
        importPreview.duplicateRows.length > 0
          ? ` · ${importPreview.duplicateRows.length} duplicado(s) omitido(s)`
          : '';
      const rejMsg =
        importPreview.rejectedRows.length > 0
          ? ` · ${importPreview.rejectedRows.length} fila(s) rechazada(s)`
          : '';
      onNotify(
        `Se importaron ${importPreview.readyTransactions.length} movimiento(s) contables${dupMsg}${rejMsg}.`,
        'success'
      );
      setImportPreview(null);
    } catch {
      onNotify('No se pudo confirmar la importación en la nube.', 'error');
    } finally {
      setIsCommittingImport(false);
    }
  };

  const handleDownloadRejectedCsv = () => {
    if (!importPreview || importPreview.rejectedRows.length === 0) return;
    const headers = ['Hoja', 'Fila', 'Motivo de Rechazo', 'Resumen Original'];
    const escapeCsv = (val: unknown) => {
      const safe = String(sanitizeExcelCell(val)).replace(/"/g, '""');
      return `"${safe}"`;
    };
    const lines = [
      headers.map(escapeCsv).join(','),
      ...importPreview.rejectedRows.map((r) =>
        [r.sheetName, r.rowNumber, r.reason, r.rawSummary].map(escapeCsv).join(',')
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `filas_rechazadas_${importPreview.fileName.replace(/\.[^.]+$/, '')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Period Controls & Export Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Selector de Período Contable
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {periodDescription}
              {daySpan ? ` · ${daySpan} días` : ''} ·{' '}
              <span className="tabular-nums font-medium text-slate-700">
                {activeFilteredTxCount}
              </span>{' '}
              movimientos activos ·{' '}
              <span className="tabular-nums font-medium text-slate-700">
                {filteredActas.length}
              </span>{' '}
              {filteredActas.length === 1 ? 'acta' : 'actas'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Excel (5 Hojas)</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Balance</span>
            </button>
            {canAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  disabled={isImporting}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isImporting ? 'Importando...' : 'Importar Movimientos'}</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
              </>
            )}
          </div>
        </div>

        {/* Preset Tabs + Custom Date Inputs */}
        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectPreset(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activePreset === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <label htmlFor="report-start-date" className="text-slate-600 font-medium">
              Desde
            </label>
            <input
              id="report-start-date"
              type="date"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 tabular-nums"
            />
            <label htmlFor="report-end-date" className="text-slate-600 font-medium">
              Hasta
            </label>
            <input
              id="report-end-date"
              type="date"
              value={endDate}
              onChange={(e) => handleEndDateChange(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Executive Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total Ingresos</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold tabular-nums text-emerald-700 mt-2 tracking-tight">
            {formatMoney(summary.totalIncomes)}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            <span className="tabular-nums font-semibold text-slate-700">{summary.incomeCount}</span>{' '}
            entradas ·{' '}
            <span className="tabular-nums font-semibold text-slate-700">
              {summary.uniqueContributors}
            </span>{' '}
            aportantes identificados
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total Egresos</span>
            <ArrowDownRight className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-extrabold tabular-nums text-rose-700 mt-2 tracking-tight">
            {formatMoney(summary.totalExpenses)}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            <span className="tabular-nums font-semibold text-slate-700">
              {summary.expenseCount}
            </span>{' '}
            egresos registrados
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Aporte Sede ({config.tithePercentageToDenomination}%)</span>
            <Landmark className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold tabular-nums text-amber-700 mt-2 tracking-tight">
            {formatMoney(summary.denominationFee)}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Pagado:{' '}
            <span className="tabular-nums font-semibold text-emerald-700">
              {formatMoney(summary.denominationalPaid)}
            </span>{' '}
            · Pendiente:{' '}
            <span className="tabular-nums font-semibold text-amber-800">
              {formatMoney(summary.pendingDenominationFee)}
            </span>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Saldo Neto Caja Local</span>
            <FileSpreadsheet className="w-4 h-4 text-slate-600" />
          </div>
          <div
            className={`text-2xl font-extrabold tabular-nums mt-2 tracking-tight ${
              summary.finalLocalCash >= 0 ? 'text-slate-900' : 'text-rose-700'
            }`}
          >
            {formatMoney(summary.finalLocalCash)}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Balance (<span className="tabular-nums">{formatMoney(summary.netBalance)}</span>) menos
            aporte pendiente (<span className="tabular-nums">{formatMoney(summary.pendingDenominationFee)}</span>)
          </p>
        </div>
      </div>

      {/* Restricted Funds vs General Unrestricted Balance */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Fondos con Destinación Específica vs. Fondo General
              </h3>
              <p className="text-xs text-slate-500">
                Separa los recursos con destinación restringida para evitar usarlos en gasto corriente
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <span className="text-slate-500">Total Restringido: </span>
              <strong className="font-mono tabular-nums text-indigo-700">
                {formatMoney(summary.totalRestrictedFunds)}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Fondo General Libre: </span>
              <strong
                className={`font-mono tabular-nums ${
                  summary.unrestrictedGeneralBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatMoney(summary.unrestrictedGeneralBalance)}
              </strong>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {summary.restrictedFunds.map((fund) => (
            <div
              key={fund.id}
              className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1.5"
            >
              <div className="text-xs font-semibold text-slate-800 leading-tight">{fund.label}</div>
              <div
                className={`text-base font-extrabold font-mono tabular-nums ${
                  fund.balance >= 0 ? 'text-indigo-700' : 'text-rose-700'
                }`}
              >
                {formatMoney(fund.balance)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                +{formatMoney(fund.incomeTotal)} / −{formatMoney(fund.expenseTotal)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Category Breakdown Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Incomes by Category */}
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">Desglose de Ingresos por Concepto</h3>
            <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700">
              {formatMoney(summary.totalIncomes)}
            </span>
          </div>

          {summary.incomeByCategory.length > 0 ? (
            <div className="mt-4 space-y-3">
              {summary.incomeByCategory.map((item) => (
                <div key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{item.label}</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      <strong>{formatMoney(item.amount)}</strong> · {item.percentage}%
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full"
                      style={{ width: `${Math.max(item.percentage, 2)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-slate-500">
              Sin ingresos registrados en el período seleccionado.
            </p>
          )}
        </div>

        {/* Expenses by Category */}
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">Desglose de Egresos por Categoría</h3>
            <span className="text-xs font-mono tabular-nums font-semibold text-rose-700">
              {formatMoney(summary.totalExpenses)}
            </span>
          </div>

          {summary.expenseByCategory.length > 0 ? (
            <div className="mt-4 space-y-3">
              {summary.expenseByCategory.map((item) => (
                <div key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{item.label}</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      <strong>{formatMoney(item.amount)}</strong> · {item.percentage}%
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-rose-500 rounded-full"
                      style={{ width: `${Math.max(item.percentage, 2)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-slate-500">
              Sin egresos registrados en el período seleccionado.
            </p>
          )}
        </div>
      </div>

      {/* Printable Official Signature Sheet */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
        <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Acta de Certificación Financiera Denominacional
            </h3>
            <p className="text-xs text-slate-500">
              {config.churchName} · {config.denomination} · {periodDescription}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Moneda: {config.currency}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 text-center text-xs">
          <div>
            <div className="border-b border-slate-300 h-10 mb-2" />
            <div className="font-bold text-slate-900">{config.pastorName}</div>
            <div className="text-slate-500">Pastor Titular / Revisor</div>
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
        </div>
      </div>

      {/* Excel Import Preview & Validation Modal (P0-04) */}
      {importPreview &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="excel-import-preview-title"
            className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:hidden"
          >
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <h2 id="excel-import-preview-title" className="text-sm sm:text-base font-bold truncate">
                      Vista Previa de Importación Contable
                    </h2>
                    <p className="text-xs text-slate-400 truncate">
                      {importPreview.fileName} · {importPreview.totalRowsScanned} fila(s) analizadas
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !isCommittingImport && setImportPreview(null)}
                  disabled={isCommittingImport}
                  aria-label="Cerrar vista previa"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {/* Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Listos para importar</span>
                    </div>
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-900 mt-1">
                      {importPreview.readyTransactions.length}
                    </div>
                    <div className="text-[11px] text-emerald-800 mt-0.5 font-mono tabular-nums">
                      +{formatMoney(importPreview.totalIncome)} / −{formatMoney(importPreview.totalExpense)}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="font-semibold text-slate-700">Duplicados omitidos (idempotencia)</div>
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                      {importPreview.duplicateRows.length}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Ya existen en el libro contable
                    </div>
                  </div>

                  <div
                    className={`p-3.5 rounded-xl border ${
                      importPreview.rejectedRows.length > 0
                        ? 'bg-rose-50 border-rose-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-rose-800">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Filas rechazadas</span>
                    </div>
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-rose-900 mt-1">
                      {importPreview.rejectedRows.length}
                    </div>
                    <div className="text-[11px] text-rose-700 mt-0.5">
                      Requieren corrección en el archivo
                    </div>
                  </div>
                </div>

                {importPreview.truncatedByRowLimit && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                    Se alcanzó el límite de seguridad de <strong>{MAX_IMPORT_ROWS} filas</strong> por importación. Divide el archivo en lotes más pequeños para importar el resto.
                  </div>
                )}

                {/* Valid Rows Preview Table */}
                {importPreview.readyTransactions.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="font-bold text-slate-900">
                      Muestra de movimientos nuevos a guardar (primeros{' '}
                      {Math.min(15, importPreview.readyTransactions.length)} de{' '}
                      {importPreview.readyTransactions.length})
                    </h3>
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                            <th className="py-2 px-3">Fecha</th>
                            <th className="py-2 px-3">Tipo</th>
                            <th className="py-2 px-3">Categoría</th>
                            <th className="py-2 px-3">Feligrés / Proveedor</th>
                            <th className="py-2 px-3">Medio</th>
                            <th className="py-2 px-3 text-right">Monto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importPreview.readyTransactions.slice(0, 15).map((tx) => (
                            <tr key={tx.id}>
                              <td className="py-2 px-3 font-mono tabular-nums">{tx.date}</td>
                              <td className="py-2 px-3 font-semibold">
                                {tx.type === 'income' ? (
                                  <span className="text-emerald-700">Ingreso</span>
                                ) : (
                                  <span className="text-rose-700">Egreso</span>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                {getCategoryLabel(
                                  tx.category,
                                  tx.type === 'expense' ? 'expense' : 'income',
                                  config.customCategories
                                )}
                              </td>
                              <td className="py-2 px-3 truncate max-w-[180px]">{tx.memberOrPayee}</td>
                              <td className="py-2 px-3 capitalize">{tx.paymentMethod}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold">
                                {formatMoney(tx.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Rejected Rows Detailed Report */}
                {importPreview.rejectedRows.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-bold text-rose-900">
                        Detalle de filas rechazadas ({importPreview.rejectedRows.length})
                      </h3>
                      <button
                        type="button"
                        onClick={handleDownloadRejectedCsv}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Descargar reporte CSV</span>
                      </button>
                    </div>
                    <div className="border border-rose-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto divide-y divide-rose-100 bg-rose-50/30">
                      {importPreview.rejectedRows.slice(0, 50).map((rej, idx) => (
                        <div key={`${rej.sheetName}-${rej.rowNumber}-${idx}`} className="px-3 py-2 space-y-0.5">
                          <div className="font-semibold text-rose-900">
                            {rej.sheetName} · Fila {rej.rowNumber}: {rej.reason}
                          </div>
                          <div className="text-[11px] text-slate-600 font-mono truncate">
                            {rej.rawSummary}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setImportPreview(null)}
                  disabled={isCommittingImport}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmImport()}
                  disabled={isCommittingImport || importPreview.readyTransactions.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {isCommittingImport
                      ? 'Guardando lote...'
                      : `Confirmar e Importar (${importPreview.readyTransactions.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
