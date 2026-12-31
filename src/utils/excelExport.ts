import ExcelJS from 'exceljs';
import {
  Transaction,
  ActaConteo,
  Member,
  ChurchConfig,
  CashBankReconciliation,
} from '../types/treasury';
import { formatPeriodDescription, filterItemsByDateRange } from './dateFilters';
import { calculateTreasurySummary, getCategoryLabel } from './treasuryCalculations';
import {
  AnnualBudgetReport,
  BudgetRowReport,
  BudgetSectionTotals,
  MONTH_NAMES_ES,
  formatExecutionPercent,
} from './budgetCalculations';
import { ConsolidatedLedgerResult, PrayerRequestItem } from './accountingLogic';
import { STANDARD_BILLS, STANDARD_COINS } from './constants';
import { isActiveActa, isActiveTransaction } from './auditAndAuth';
import { sanitizeExcelCell } from './excelImportParser';

export interface ExportPeriodOptions {
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  label?: string;
}

function addSanitizedSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  rows: (string | number | undefined)[][],
  colWidths: number[],
  headerRowIndices: number[] = []
): ExcelJS.Worksheet {
  const safeName = sheetName.slice(0, 31).replace(/[\\/?*[\]:]/g, '_');
  const ws = wb.addWorksheet(safeName);

  rows.forEach((rawRow, idx) => {
    const sanitized = rawRow.map((cell) => sanitizeExcelCell(cell));
    const row = ws.addRow(sanitized);
    if (headerRowIndices.includes(idx)) {
      row.font = { bold: true };
    }
  });

  ws.columns = colWidths.map((w) => ({ width: w }));
  return ws;
}

async function downloadWorkbook(wb: ExcelJS.Workbook, fileName: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportDenominationalExcel(
  transactions: Transaction[],
  actas: ActaConteo[],
  members: Member[],
  config: ChurchConfig,
  periodFilter?: ExportPeriodOptions | string
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ekklesia Tesorería';
  wb.created = new Date();

  let startDate = '';
  let endDate = '';
  let periodLabel = '';

  if (typeof periodFilter === 'string') {
    if (periodFilter.length === 7) {
      startDate = `${periodFilter}-01`;
      const [y, m] = periodFilter.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      endDate = `${periodFilter}-${String(lastDay).padStart(2, '0')}`;
      periodLabel = `Mes ${periodFilter}`;
    } else {
      periodLabel = periodFilter;
    }
  } else if (periodFilter) {
    startDate = periodFilter.startDate || '';
    endDate = periodFilter.endDate || '';
    periodLabel = periodFilter.label || '';
  }

  const filteredTxAll = filterItemsByDateRange(transactions, startDate, endDate);
  const filteredTx = filteredTxAll.filter((t) => isActiveTransaction(t));
  const voidedTx = filteredTxAll.filter((t) => !isActiveTransaction(t));
  const filteredActas = filterItemsByDateRange(actas, startDate, endDate).filter((a) =>
    isActiveActa(a)
  );

  const incomes = filteredTx.filter((t) => t.type === 'income');
  const expenses = filteredTx.filter((t) => t.type === 'expense');
  const summary = calculateTreasurySummary(
    filteredTx,
    config.tithePercentageToDenomination,
    config.customCategories
  );
  const periodDescription = formatPeriodDescription(startDate, endDate, periodLabel);

  const expenseRowsSummary: (string | number)[][] =
    summary.expenseByCategory.length > 0
      ? summary.expenseByCategory.map((e) => [`• ${e.label}`, e.amount])
      : [['(Sin gastos en el período)', 0]];

  const restrictedFundRows: (string | number)[][] = summary.restrictedFunds.map((f) => [
    `• ${f.label}`,
    f.balance,
    `Ing: ${f.incomeTotal.toLocaleString('es-CO')} / Egr: ${f.expenseTotal.toLocaleString('es-CO')}`,
  ]);

  // --- HOJA 1: RESUMEN GENERAL DENOMINACIONAL ---
  const summaryData: (string | number)[][] = [
    ['INFORME FINANCIERO Y CONTABLE - TESORERÍA ECLESIÁSTICA'],
    ['FORMATO OFICIAL DENOMINACIONAL DE CONTABILIDAD Y BALANCES'],
    [''],
    ['CONGREGACIÓN:', config.churchName],
    ['DENOMINACIÓN / MISIÓN:', config.denomination],
    ['DISTRITO / PRESBITERIO:', config.district],
    ['PASTOR TITULAR:', config.pastorName],
    ['TESORERO PRINCIPAL:', config.tesoreroName],
    ['PERÍODO CONTABLE:', periodDescription],
    ['RANGO DE FECHAS:', startDate && endDate ? `${startDate} al ${endDate}` : 'Histórico Total'],
    [
      'FECHA DE EMISIÓN DEL INFORME:',
      new Date().toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' }),
    ],
    ['MONEDA:', config.currency],
    ['N° ACTAS DE CONTEO ACTIVAS EN EL PERÍODO:', filteredActas.length],
    ['N° MOVIMIENTOS ACTIVOS EN EL PERÍODO:', incomes.length + expenses.length],
    ['N° MOVIMIENTOS ANULADOS (EXCLUIDOS DE SALDOS):', voidedTx.length],
    [''],
    ['I. RESUMEN DE INGRESOS (RECAUDOS)', 'MONTO ($)'],
    ['1. Total Diezmos Registrados', summary.tithesTotal],
    ['2. Total Ofrendas Generales de Cultos', summary.generalOfferingsTotal],
    ['3. Total Ofrenda Misionera y Evangelismo', summary.missionsTotal],
    ['4. Total Fondo Pro-Templo y Construcción', summary.templeFundTotal],
    ['5. Otros Ingresos, Primicias y Donaciones', summary.otherIncomesTotal],
    ['TOTAL RECAUDACIÓN (INGRESOS):', summary.totalIncomes],
    [''],
    ['II. APORTE A SEDE NACIONAL / DISTRITAL', 'MONTO ($)'],
    ['Base (Diezmos + Ofrendas Generales):', summary.tithesAndOfferingsBase],
    ['Porcentaje para Sede Nacional:', `${config.tithePercentageToDenomination}%`],
    ['Aporte Causado (Teórico del período):', summary.denominationFee],
    ['(-) Ya Girado / Pagado en Egresos:', summary.denominationalPaid],
    ['(=) Saldo Pendiente por Girar a Sede:', summary.pendingDenominationFee],
    [''],
    ['III. RESUMEN DE EGRESOS (GASTOS OPERATIVOS)', 'MONTO ($)'],
    ...expenseRowsSummary,
    ['TOTAL SALIDAS (EGRESOS):', summary.totalExpenses],
    [''],
    ['IV. BALANCE Y DISPONIBILIDAD LÍQUIDA', 'MONTO ($)'],
    ['SUPERÁVIT / DÉFICIT DEL PERÍODO (Ingresos - Gastos):', summary.netBalance],
    ['(-) Saldo Pendiente por Girar a Sede:', summary.pendingDenominationFee],
    ['(=) Saldo Neto Disponible en Caja Local:', summary.finalLocalCash],
    [''],
    ['V. SEPARACIÓN DE FONDOS CON DESTINACIÓN ESPECÍFICA', 'SALDO ($)', 'DETALLE'],
    ...restrictedFundRows,
    ['Total Fondos Restringidos (Positivos):', summary.totalRestrictedFunds, ''],
    ['Saldo Fondo General (Libre Destinación):', summary.unrestrictedGeneralBalance, ''],
    [''],
    ['CERTIFICACIÓN Y FIRMAS DE RESPONSABILIDAD'],
    [
      'Damos fe de que la información aquí consignada es fiel copia de los libros contables, actas de arqueo de cultos y comprobantes de caja archivados.',
    ],
    [''],
    ['________________________', '________________________', '________________________'],
    [`Pastor: ${config.pastorName}`, `Tesorero: ${config.tesoreroName}`, `Auxiliar: ${config.auxiliar1Name}`],
  ];

  addSanitizedSheet(wb, 'Resumen_Balance', summaryData, [50, 24, 34], [0, 1, 16, 22, 24, 29, 31, 35]);

  // --- HOJA 2: DETALLE DE INGRESOS ACTIVOS ---
  const incomeHeaders = [
    'ID',
    'Fecha',
    'Culto / Reunión',
    'Concepto',
    'Feligrés / Donante',
    'N° Sobre / Recibo',
    'Medio de Pago',
    'Monto ($)',
    'Observación',
    'Petición de Oración',
    'Registrado Por',
    'Estado',
  ];
  const incomeRows = incomes.map((t) => [
    t.id,
    t.date,
    t.serviceName,
    getCategoryLabel(t.category, 'income', config.customCategories),
    t.memberOrPayee,
    t.receiptNumber,
    t.paymentMethod.toUpperCase(),
    t.amount,
    t.description || '',
    t.prayerRequest || '',
    t.recordedBy,
    t.status.toUpperCase(),
  ]);
  addSanitizedSheet(
    wb,
    'Libro_Ingresos',
    [incomeHeaders, ...incomeRows],
    [18, 12, 28, 24, 28, 16, 14, 14, 26, 34, 22, 16],
    [0]
  );

  // --- HOJA 3: DETALLE DE EGRESOS ACTIVOS ---
  const expenseHeaders = [
    'ID',
    'Fecha',
    'Categoría de Gasto',
    'Beneficiario / Proveedor',
    'N° Factura / Comprobante',
    'Detalle y Justificación',
    'Medio de Pago',
    'Monto ($)',
    'Registrado Por',
    'Estado',
  ];
  const expenseRows = expenses.map((t) => [
    t.id,
    t.date,
    getCategoryLabel(t.category, 'expense', config.customCategories),
    t.memberOrPayee,
    t.receiptNumber,
    t.description,
    t.paymentMethod.toUpperCase(),
    t.amount,
    t.recordedBy,
    t.status.toUpperCase(),
  ]);
  addSanitizedSheet(
    wb,
    'Libro_Egresos',
    [expenseHeaders, ...expenseRows],
    [18, 12, 26, 26, 18, 36, 14, 14, 22, 16],
    [0]
  );

  // --- HOJA 4: ACTAS DE CONTEO ACTIVAS ---
  const actasHeaders = [
    'Acta N°',
    'Fecha',
    'Culto / Servicio',
    'Auxiliar 1',
    'Auxiliar 2',
    'Tesorero',
    'Total Diezmos ($)',
    'Total Ofrendas ($)',
    'Total Especiales ($)',
    'Bancos ($)',
    'TOTAL ARQUEO ($)',
    'Observaciones',
  ];
  const actasRows = filteredActas.map((a) => [
    a.id,
    a.date,
    a.serviceName,
    a.auxiliar1,
    a.auxiliar2,
    a.tesorero,
    a.totalDiezmos,
    a.totalOfrendas,
    a.totalEspeciales,
    a.transfersAmount,
    a.grandTotal,
    a.observations,
  ]);
  addSanitizedSheet(
    wb,
    'Actas_Conteo_Cultos',
    [actasHeaders, ...actasRows],
    [18, 12, 28, 20, 20, 20, 16, 16, 16, 14, 16, 36],
    [0]
  );

  // --- HOJA 5: MIEMBROS / FELIGRESÍA ---
  const membersHeaders = [
    'ID',
    'Nombre Completo',
    'Cédula / Documento',
    'Teléfono',
    'Correo',
    'Ministerio',
    'Estado',
  ];
  const membersRows = members.map((m) => [
    m.id,
    m.fullName,
    m.documentNumber || '',
    m.phone || '',
    m.email || '',
    m.ministry || '',
    m.active ? 'ACTIVO' : 'INACTIVO',
  ]);
  addSanitizedSheet(
    wb,
    'Directorio_Miembros',
    [membersHeaders, ...membersRows],
    [18, 28, 18, 16, 26, 22, 12],
    [0]
  );

  // --- HOJA 6 (Opcional): REGISTROS ANULADOS PARA TRAZABILIDAD ---
  if (voidedTx.length > 0) {
    const voidHeaders = [
      'Fecha',
      'Comprobante N°',
      'Tipo',
      'Concepto',
      'Tercero',
      'Monto Original ($)',
      'Motivo de Anulación',
      'Anulado Por',
      'Fecha Anulación',
    ];
    const voidRows = voidedTx.map((t) => [
      t.date,
      t.receiptNumber,
      t.type === 'income' ? 'INGRESO' : t.type === 'expense' ? 'EGRESO' : 'TRASLADO',
      getCategoryLabel(t.category, t.type, config.customCategories),
      t.memberOrPayee,
      t.amount,
      t.voidReason || 'Sin motivo',
      t.voidedBy || '',
      t.voidedAt ? t.voidedAt.slice(0, 10) : '',
    ]);
    addSanitizedSheet(
      wb,
      'Movimientos_Anulados',
      [voidHeaders, ...voidRows],
      [12, 16, 12, 24, 26, 18, 36, 22, 14],
      [0]
    );
  }

  const churchNameClean = config.churchName.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const dateTag =
    startDate && endDate
      ? `${startDate}_al_${endDate}`
      : startDate
      ? `desde_${startDate}`
      : endDate
      ? `hasta_${endDate}`
      : 'Historico';

  await downloadWorkbook(wb, `Informe_Tesoreria_${churchNameClean}_${dateTag}.xlsx`);
}

/**
 * Exports the Annual Budget & 12-Month Execution workbook to Excel (.xlsx).
 */
export async function exportBudgetExcel(
  report: AnnualBudgetReport,
  config: ChurchConfig
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ekklesia Tesorería';

  const pctSign = report.defaultProjectionPercent >= 0 ? '+' : '';
  const pctTag = `${pctSign}${report.defaultProjectionPercent}%`;

  const summaryHeaders: (string | number)[] = [
    'CONCEPTO',
    `PRESUPUESTO ANUAL ${report.year}`,
    `MENSUAL ${report.year} (÷12)`,
    `PROYECCIÓN ANUAL ${report.nextYear} (${pctTag})`,
    `PROY. MENSUAL ${report.nextYear} (÷12)`,
    `EJECUTADO ${report.year}`,
    '% EJECUCIÓN',
  ];

  const mapSimpleRow = (row: BudgetRowReport): (string | number)[] => [
    row.label,
    Math.round(row.annualBudget),
    Math.round(row.monthlyBudget),
    Math.round(row.projectedNextYear),
    Math.round(row.projectedMonthly),
    Math.round(row.totalExecutedYtd),
    formatExecutionPercent(row.annualExecutionPercent),
  ];

  const mapSimpleTotal = (label: string, totals: BudgetSectionTotals): (string | number)[] => [
    label,
    Math.round(totals.annualBudget),
    Math.round(totals.monthlyBudget),
    Math.round(totals.projectedNextYear),
    Math.round(totals.projectedMonthly),
    Math.round(totals.totalExecutedYtd),
    formatExecutionPercent(totals.annualExecutionPercent),
  ];

  const summaryRows: (string | number)[][] = [
    [`PRESUPUESTO ${report.year} — ${config.churchName.toUpperCase()}`],
    [
      `Denominación: ${config.denomination}`,
      `Moneda: ${config.currency}`,
      `% Proyección Anual (${report.nextYear}): ${pctTag}`,
    ],
    [''],
    summaryHeaders,
    ['INGRESOS'],
    ...report.incomeRows.map(mapSimpleRow),
    mapSimpleTotal('TOTAL INGRESOS', report.incomeTotals),
    [''],
    ['EGRESOS'],
    ['Gastos de personal'],
    ...report.personalExpenseRows.map(mapSimpleRow),
    mapSimpleTotal('Total gastos de personal', report.personalExpenseTotals),
    ...(report.denominationalExpenseRow
      ? [
          [`Obligación denominacional (Automático ${report.denominationalPercentage}%)`],
          mapSimpleRow({
            ...report.denominationalExpenseRow,
            label: `${report.denominationalExpenseRow.label} (${report.denominationalPercentage}% automático)`,
          }),
        ]
      : []),
    ['Gastos generales'],
    ...report.generalExpenseRows.map(mapSimpleRow),
    mapSimpleTotal('Total gastos generales', report.generalExpenseTotals),
    mapSimpleTotal('TOTAL EGRESOS', report.expenseTotals),
    [''],
    [
      'BALANCE NETO (INGRESOS - EGRESOS)',
      Math.round(report.netAnnualBudget),
      Math.round(report.netAnnualBudget / 12),
      Math.round(report.netProjectedNextYear),
      Math.round(report.netProjectedMonthly),
      Math.round(report.netExecutedYtd),
      '',
    ],
  ];

  addSanitizedSheet(
    wb,
    `Presupuesto_${report.year}`,
    summaryRows,
    [38, 22, 20, 24, 22, 20, 15],
    [0, 3]
  );

  // --- HOJA 2: EJECUCIÓN MENSUAL (12 MESES) ---
  const matrixHeaderRow: (string | number)[] = [
    'CONCEPTO',
    `PRESUPUESTO ANUAL ${report.year}`,
    'META MENSUAL (÷12)',
  ];

  for (const monthName of MONTH_NAMES_ES) {
    matrixHeaderRow.push(
      `${monthName.toUpperCase()} PRESUP.`,
      `${monthName.toUpperCase()} EJECUTADO`,
      `${monthName.toUpperCase()} %`
    );
  }
  matrixHeaderRow.push(
    `TOTAL EJECUTADO ${report.year}`,
    '% EJECUCIÓN ANUAL',
    `PROY. ANUAL ${report.nextYear} (${pctTag})`,
    `PROY. MENSUAL ${report.nextYear} (÷12)`
  );

  const mapMatrixRow = (row: BudgetRowReport): (string | number)[] => {
    const cells: (string | number)[] = [
      row.label,
      Math.round(row.annualBudget),
      Math.round(row.monthlyBudget),
    ];
    for (const m of row.months) {
      cells.push(
        Math.round(m.budgeted),
        Math.round(m.executed),
        formatExecutionPercent(m.executionPercent)
      );
    }
    cells.push(
      Math.round(row.totalExecutedYtd),
      formatExecutionPercent(row.annualExecutionPercent),
      Math.round(row.projectedNextYear),
      Math.round(row.projectedMonthly)
    );
    return cells;
  };

  const mapMatrixTotals = (label: string, totals: BudgetSectionTotals): (string | number)[] => {
    const cells: (string | number)[] = [
      label,
      Math.round(totals.annualBudget),
      Math.round(totals.monthlyBudget),
    ];
    for (const m of totals.months) {
      cells.push(
        Math.round(m.budgeted),
        Math.round(m.executed),
        formatExecutionPercent(m.executionPercent)
      );
    }
    cells.push(
      Math.round(totals.totalExecutedYtd),
      formatExecutionPercent(totals.annualExecutionPercent),
      Math.round(totals.projectedNextYear),
      Math.round(totals.projectedMonthly)
    );
    return cells;
  };

  const netRow: (string | number)[] = [
    'BALANCE NETO (INGRESOS - EGRESOS)',
    Math.round(report.netAnnualBudget),
    Math.round(report.netAnnualBudget / 12),
  ];
  for (const m of report.netMonthly) {
    netRow.push(Math.round(m.budgeted), Math.round(m.executed), '');
  }
  netRow.push(
    Math.round(report.netExecutedYtd),
    '',
    Math.round(report.netProjectedNextYear),
    Math.round(report.netProjectedMonthly)
  );

  const matrixRows: (string | number)[][] = [
    [`EJECUCIÓN MENSUAL DEL PRESUPUESTO ${report.year} — ${config.churchName.toUpperCase()}`],
    [
      `Denominación: ${config.denomination}`,
      `Moneda: ${config.currency}`,
      `% Proyección Anual (${report.nextYear}): ${pctTag}`,
    ],
    [''],
    matrixHeaderRow,
    ['INGRESOS'],
    ...report.incomeRows.map(mapMatrixRow),
    mapMatrixTotals('TOTAL INGRESOS', report.incomeTotals),
    [''],
    ['EGRESOS — GASTOS DE PERSONAL'],
    ...report.personalExpenseRows.map(mapMatrixRow),
    mapMatrixTotals('TOTAL GASTOS DE PERSONAL', report.personalExpenseTotals),
    ...(report.denominationalExpenseRow
      ? [
          [''],
          [`EGRESOS — OBLIGACIÓN DENOMINACIONAL (AUTO ${report.denominationalPercentage}%)`],
          mapMatrixRow({
            ...report.denominationalExpenseRow,
            label: `${report.denominationalExpenseRow.label} (${report.denominationalPercentage}% automático)`,
          }),
        ]
      : []),
    [''],
    ['EGRESOS — GASTOS GENERALES'],
    ...report.generalExpenseRows.map(mapMatrixRow),
    mapMatrixTotals('TOTAL GASTOS GENERALES', report.generalExpenseTotals),
    mapMatrixTotals('TOTAL EGRESOS', report.expenseTotals),
    [''],
    netRow,
  ];

  const cols: number[] = [36, 20, 18];
  for (let i = 0; i < 12; i++) {
    cols.push(15, 15, 11);
  }
  cols.push(18, 15, 22, 22);
  addSanitizedSheet(wb, `Ejecucion_${report.year}`, matrixRows, cols, [0, 3]);

  const churchNameClean = config.churchName.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  await downloadWorkbook(wb, `Presupuesto_${report.year}_${churchNameClean}.xlsx`);
}

/**
 * Exports Prayer Requests collected from tithe/offering envelopes for the Intercession Ministry.
 */
export async function exportPrayerRequestsExcel(
  items: PrayerRequestItem[],
  config: ChurchConfig,
  periodLabel = 'Histórico'
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ekklesia Tesorería';

  const rows: (string | number)[][] = [
    [`PETICIONES DE ORACIÓN — ${config.churchName.toUpperCase()}`],
    ['MINISTERIO DE ORACIÓN E INTERCESIÓN'],
    [`Período: ${periodLabel}`, `Total Peticiones: ${items.length}`],
    [''],
    ['#', 'Fecha', 'Feligrés / Hermano(a)', 'Culto / Reunión', 'N° Sobre', 'Petición de Oración'],
    ...items.map((item, idx) => [
      idx + 1,
      item.date,
      item.memberName,
      item.serviceName,
      item.receiptNumber,
      item.prayerRequest,
    ]),
  ];

  addSanitizedSheet(wb, 'Peticiones_Oracion', rows, [6, 12, 28, 28, 14, 56], [0, 4]);

  const churchNameClean = config.churchName.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  await downloadWorkbook(
    wb,
    `Peticiones_Oracion_${churchNameClean}_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

/**
 * Exports the Consolidated Accounting Ledger (Ingresos, Egresos, Traslados, Saldo Caja, Saldo Banco, Saldo Total).
 */
export async function exportConsolidatedLedgerExcel(
  ledgerAsc: ConsolidatedLedgerResult,
  config: ChurchConfig,
  periodLabel = 'Histórico'
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ekklesia Tesorería';

  const headerRows: (string | number)[][] = [
    [`CONSOLIDADO CONTABLE (CAJA Y BANCOS) — ${config.churchName.toUpperCase()}`],
    [`Denominación: ${config.denomination}`, `Período: ${periodLabel}`],
    [''],
    ['RESUMEN DE SALDOS', 'CAJA (EFECTIVO)', 'BANCOS', 'TOTAL CONSOLIDADO'],
    ['Saldo Anterior / Inicial', ledgerAsc.openingCash, ledgerAsc.openingBank, ledgerAsc.openingTotal],
    ['(+) Ingresos del Período', ledgerAsc.periodCashIncomes, ledgerAsc.periodBankIncomes, ledgerAsc.periodIncomes],
    ['(-) Egresos del Período', ledgerAsc.periodCashExpenses, ledgerAsc.periodBankExpenses, ledgerAsc.periodExpenses],
    [
      '(↔) Traslados Netos Caja ↔ Banco',
      ledgerAsc.periodTransfersBankToCash - ledgerAsc.periodTransfersCashToBank,
      ledgerAsc.periodTransfersCashToBank - ledgerAsc.periodTransfersBankToCash,
      0,
    ],
    ['(=) Saldo Final Disponible', ledgerAsc.endingCash, ledgerAsc.endingBank, ledgerAsc.endingTotal],
    [''],
    [
      'Fecha',
      'Comprobante N°',
      'Tipo',
      'Categoría / Rubro',
      'Feligrés / Beneficiario',
      'Cuenta',
      'Medio de Pago',
      'Detalle',
      'Ingreso (+)',
      'Egreso (-)',
      'Traslado (↔)',
      'Saldo Caja',
      'Saldo Bancos',
      'Saldo Total',
    ],
    ...ledgerAsc.entries.map((entry) => [
      entry.transaction.date,
      entry.transaction.receiptNumber,
      entry.transaction.type === 'income'
        ? 'INGRESO'
        : entry.transaction.type === 'expense'
        ? 'EGRESO'
        : 'TRASLADO',
      getCategoryLabel(entry.transaction.category, entry.transaction.type, config.customCategories),
      entry.transaction.memberOrPayee,
      entry.account === 'cash'
        ? 'CAJA (EFECTIVO)'
        : entry.account === 'bank'
        ? 'BANCOS'
        : entry.transferDirection === 'bank_to_cash'
        ? 'BANCO → CAJA'
        : 'CAJA → BANCO',
      entry.transaction.paymentMethod.toUpperCase(),
      entry.transaction.description || entry.transaction.serviceName || '',
      entry.incomeAmount || '',
      entry.expenseAmount || '',
      entry.transferAmount || '',
      entry.cashBalanceAfter,
      entry.bankBalanceAfter,
      entry.totalBalanceAfter,
    ]),
  ];

  addSanitizedSheet(
    wb,
    'Consolidado_Contable',
    headerRows,
    [12, 15, 11, 28, 26, 16, 15, 30, 15, 15, 15, 16, 16, 16],
    [0, 3, 10]
  );

  const churchNameClean = config.churchName.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  await downloadWorkbook(
    wb,
    `Consolidado_Contable_${churchNameClean}_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

/**
 * Exports a Cash & Bank Reconciliation Audit Certificate to Excel.
 */
export async function exportReconciliationExcel(
  rec: CashBankReconciliation,
  config: ChurchConfig
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ekklesia Tesorería';

  const billRows = STANDARD_BILLS.map((denom) => {
    const qty = Number(rec.bills?.[String(denom)] || 0);
    return [`Billete $${denom.toLocaleString('es-CO')}`, qty, qty * denom];
  });
  const coinRows = STANDARD_COINS.map((denom) => {
    const qty = Number(rec.coins?.[String(denom)] || 0);
    return [`Moneda $${denom.toLocaleString('es-CO')}`, qty, qty * denom];
  });

  const rows: (string | number)[][] = [
    [`ACTA DE ARQUEO DE CAJA Y CONCILIACIÓN BANCARIA — ${config.churchName.toUpperCase()}`],
    [`Denominación: ${config.denomination}`, `Período / Referencia: ${rec.periodLabel}`],
    [`Fecha de Auditoría: ${rec.auditDate}`, `Fecha de Corte Contable: ${rec.cutoffDate}`],
    [
      `Estado de Auditoría: ${
        rec.recordStatus === 'anulada'
          ? 'ACTA ANULADA — SIN VALIDEZ CONTABLE'
          : rec.status === 'cuadrado'
          ? 'CUADRADO SIN DIFERENCIAS'
          : 'CON DIFERENCIAS POR REVISAR'
      }`,
    ],
    [''],
    ['I. ARQUEO FÍSICO DE CAJA (EFECTIVO)', 'VALOR ($)', ''],
    ['Saldo en Libros — Caja Efectivo al corte', rec.systemCashBalance, ''],
    ['Total Efectivo Físico Contado', rec.physicalCashTotal, ''],
    ['Diferencia en Caja (Físico - Libros)', rec.cashDifference, ''],
    [''],
    ['DETALLE DE DENOMINACIONES CONTADAS', 'CANTIDAD', 'SUBTOTAL ($)'],
    ...billRows,
    ...coinRows,
    [''],
    ['II. CONCILIACIÓN BANCARIA', 'VALOR ($)', ''],
    ['Saldo en Libros — Bancos al corte', rec.systemBankBalance, ''],
    ['Saldo según Extracto Bancario', rec.bankStatementBalance, ''],
    ['(+) Consignaciones / Transferencias en tránsito', rec.pendingDeposits, ''],
    ['(-) Cheques / Pagos en tránsito', rec.pendingWithdrawals, ''],
    ['(±) Comisiones / Notas débito o crédito', rec.bankAdjustments, ''],
    ['(=) Saldo Bancario Conciliado', rec.adjustedBankBalance, ''],
    ['Diferencia Bancaria (Conciliado - Libros)', rec.bankDifference, ''],
    [''],
    ['III. RESUMEN CONSOLIDADO Y FIRMAS', 'VALOR ($)', ''],
    ['Diferencia Total de Auditoría', rec.totalDifference, ''],
    ['Observaciones del Fiscal:', rec.observations || 'Sin novedades', ''],
    [''],
    [`Fiscal / Revisor: ${rec.fiscalName}`, `Tesorero: ${rec.tesoreroName}`, `Pastor: ${rec.pastorName}`],
  ];

  addSanitizedSheet(wb, 'Arqueo_Conciliacion', rows, [44, 22, 24], [0, 5, 10, 14, 23]);

  const churchNameClean = config.churchName.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  await downloadWorkbook(wb, `Arqueo_Conciliacion_${churchNameClean}_${rec.cutoffDate}.xlsx`);
}
