import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImportedTransactionId,
  parseColombianNumber,
  parseCsvToRows,
  parseExcelDate,
  parseImportedTransactionsBatch,
  parsePaymentMethod,
  resolveImportedCategoryId,
  rowsMatrixToRecords,
  sanitizeExcelCell,
} from './excelImportParser';
import type { CategoryDefinition } from '../types/treasury';

test('sanitizeExcelCell neutralizes formula injection prefixes while preserving safe values', () => {
  assert.equal(sanitizeExcelCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(sanitizeExcelCell('+cmd|"/C calc"!A0'), "'+cmd|\"/C calc\"!A0");
  assert.equal(sanitizeExcelCell('-10+20'), "'-10+20");
  assert.equal(sanitizeExcelCell('@HYPERLINK("http://evil")'), "'@HYPERLINK(\"http://evil\")");
  assert.equal(sanitizeExcelCell('\tformula'), "'\tformula");
  assert.equal(sanitizeExcelCell('\rformula'), "'\rformula");

  assert.equal(sanitizeExcelCell('Carlos Mendoza'), 'Carlos Mendoza');
  assert.equal(sanitizeExcelCell(250000), 250000);
  assert.equal(sanitizeExcelCell(Number.NaN), 0);
  assert.equal(sanitizeExcelCell(null), '');
  assert.equal(sanitizeExcelCell(undefined), '');
});

test('parseColombianNumber handles COP/USD currency symbols, thousands dots, decimal commas, and rejects junk', () => {
  assert.equal(parseColombianNumber(450000), 450000);
  assert.equal(parseColombianNumber('$ 1.250.000'), 1250000);
  assert.equal(parseColombianNumber('COP 150.000'), 150000);
  assert.equal(parseColombianNumber('1.250.500,50'), 1250500.5);
  assert.equal(parseColombianNumber('1,250,000.75'), 1250000.75);
  assert.equal(parseColombianNumber('1,500'), 1500);
  assert.equal(parseColombianNumber('1500,50'), 1500.5);
  assert.equal(parseColombianNumber('450000'), 450000);
  assert.equal(parseColombianNumber('(50.000)'), -50000);

  assert.equal(parseColombianNumber('N/A'), null);
  assert.equal(parseColombianNumber(''), null);
  assert.equal(parseColombianNumber(null), null);
});

test('parseExcelDate handles ISO, DD/MM/YYYY, JS Date, Excel serials, and rejects invalid dates', () => {
  assert.equal(parseExcelDate('2026-03-15'), '2026-03-15');
  assert.equal(parseExcelDate('2026/3/5'), '2026-03-05');
  assert.equal(parseExcelDate('15/03/2026'), '2026-03-15');
  assert.equal(parseExcelDate('05-11-2026'), '2026-11-05');
  assert.equal(parseExcelDate(new Date(Date.UTC(2026, 10, 27))), '2026-11-27');
  // Excel serial 46096 -> 2026-03-15 (days since 1899-12-30)
  assert.equal(parseExcelDate(46096), '2026-03-15');

  // Invalid dates must return null rather than defaulting to today
  assert.equal(parseExcelDate('31/02/2026'), null);
  assert.equal(parseExcelDate('no-es-fecha'), null);
  assert.equal(parseExcelDate(''), null);
  assert.equal(parseExcelDate(123), null);
});

test('resolveImportedCategoryId reverse-maps Spanish labels, custom categories, and keywords', () => {
  const customCats: CategoryDefinition[] = [
    {
      id: 'mision_internacional',
      label: 'Ofrenda Misión Internacional',
      type: 'income',
      active: true,
    },
  ];

  assert.equal(resolveImportedCategoryId('Diezmo', 'income', customCats), 'diezmo');
  assert.equal(resolveImportedCategoryId('Ofrenda Misión Internacional', 'income', customCats), 'mision_internacional');
  assert.equal(resolveImportedCategoryId('Aporte Pro-Templo Construcción', 'income'), 'pro_templo');
  assert.equal(resolveImportedCategoryId('Factura de energía y agua', 'expense'), 'servicios_publicos');
  assert.equal(resolveImportedCategoryId('Aporte 10% Sede Denominacional', 'expense'), 'aporte_denominacion');
  assert.equal(resolveImportedCategoryId('', 'income'), 'ofrenda_general');
  assert.equal(resolveImportedCategoryId('', 'expense'), 'otro_gasto');
});

test('parsePaymentMethod maps Colombian channels accurately', () => {
  assert.equal(parsePaymentMethod('Nequi'), 'transferencia');
  assert.equal(parsePaymentMethod('Transferencia Bancolombia'), 'transferencia');
  assert.equal(parsePaymentMethod('Consignación bancaria'), 'consignacion');
  assert.equal(parsePaymentMethod('Cheque'), 'cheque');
  assert.equal(parsePaymentMethod('Efectivo en caja'), 'efectivo');
  assert.equal(parsePaymentMethod(''), 'efectivo');
  assert.equal(parsePaymentMethod('Trueque'), 'otro');
});

test('parseCsvToRows and rowsMatrixToRecords parse RFC-4180 quoted commas, semicolons, and escaped quotes', () => {
  const commaCsv = 'Nombre,Valor,Notas\n"Pérez, Carlos","$ 150.000","Dijo ""bendiciones"""\nAna Gómez,200000,Diezmo';
  const rows = parseCsvToRows(commaCsv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['Pérez, Carlos', '$ 150.000', 'Dijo "bendiciones"']);

  const records = rowsMatrixToRecords(rows);
  assert.equal(records.length, 2);
  assert.equal(records[0]['Nombre'], 'Pérez, Carlos');
  assert.equal(records[0]['Notas'], 'Dijo "bendiciones"');

  const semiCsv = 'Fecha;Monto;Concepto\n15/03/2026;500.000;Diezmo\n\n';
  const semiRecords = rowsMatrixToRecords(parseCsvToRows(semiCsv));
  assert.equal(semiRecords.length, 1);
  assert.equal(semiRecords[0]['Fecha'], '15/03/2026');
  assert.equal(semiRecords[0]['Monto'], '500.000');
});

test('parseImportedTransactionsBatch is idempotent, reports rejected rows, excludes ANULADO, and enforces maxRows', () => {
  const rawRows = [
    // Row 2: Valid income with COP format & Excel serial date (46096 -> 2026-03-15)
    {
      Fecha: 46096,
      Tipo: 'Ingreso',
      Categoría: 'Diezmo',
      'Feligrés / Proveedor': 'Carlos Mendoza',
      'Medio Pago': 'Transferencia Nequi',
      Consecutivo: 'ING-0010',
      'Monto (COP)': '$ 50.000',
      Estado: 'aprobado',
    },
    // Row 3: Legitimate identical second row in same file (must get occurrence 2 distinct ID)
    {
      Fecha: '2026-03-15',
      Tipo: 'Ingreso',
      Categoría: 'Diezmo',
      'Feligrés / Proveedor': 'Carlos Mendoza',
      'Medio Pago': 'Transferencia',
      Consecutivo: 'ING-0010',
      'Monto (COP)': '50.000',
      Estado: 'aprobado',
    },
    // Row 4: Valid expense
    {
      Fecha: '16/03/2026',
      Tipo: 'Egreso',
      Categoría: 'Servicios públicos',
      'Feligrés / Proveedor': 'EPM Energía',
      'Medio Pago': 'Efectivo',
      Consecutivo: 'EGR-0005',
      'Monto (COP)': '1.234.567',
      Estado: 'aprobado',
    },
    // Row 5: Invalid date -> rejected
    {
      Fecha: '31/02/2026',
      Tipo: 'Ingreso',
      Categoría: 'Ofrenda General',
      'Feligrés / Proveedor': 'Ana Ruiz',
      'Monto (COP)': '20.000',
    },
    // Row 6: Invalid amount -> rejected
    {
      Fecha: '2026-03-18',
      Tipo: 'Ingreso',
      Categoría: 'Diezmo',
      'Feligrés / Proveedor': 'Pedro López',
      'Monto (COP)': 'N/A',
    },
    // Row 7: Voided row -> rejected cleanly
    {
      Fecha: '2026-03-19',
      Tipo: 'Ingreso',
      Categoría: 'Diezmo',
      'Feligrés / Proveedor': 'Anulado Test',
      'Monto (COP)': '100.000',
      Estado: 'ANULADO',
    },
  ];

  const firstPass = parseImportedTransactionsBatch(
    [{ sheetName: 'Libro Diario', rows: rawRows }],
    [],
    {
      defaultRecordedBy: 'Tesorero',
      defaultRecordedByRole: 'Tesorero Principal',
    }
  );

  assert.equal(firstPass.readyTransactions.length, 3);
  assert.equal(firstPass.duplicateRows.length, 0);
  assert.equal(firstPass.rejectedRows.length, 3);
  assert.equal(firstPass.totalIncome, 100000);
  assert.equal(firstPass.totalExpense, 1234567);
  assert.equal(firstPass.readyTransactions[0].date, '2026-03-15');
  assert.equal(firstPass.readyTransactions[0].paymentMethod, 'transferencia');
  assert.equal(firstPass.readyTransactions[2].amount, 1234567);
  assert.equal(firstPass.readyTransactions[2].category, 'servicios_publicos');

  // Distinct deterministic IDs for identical rows in same file
  assert.notEqual(firstPass.readyTransactions[0].id, firstPass.readyTransactions[1].id);
  assert.ok(firstPass.readyTransactions[0].id.startsWith('tx_imp_'));

  // Exact row numbers in rejected rows (Excel 1-based + header row = index + 2)
  assert.equal(firstPass.rejectedRows[0].rowNumber, 5);
  assert.equal(firstPass.rejectedRows[1].rowNumber, 6);
  assert.equal(firstPass.rejectedRows[2].rowNumber, 7);

  // Second import with already-saved transactions -> 0 ready, 3 duplicates (strict idempotency!)
  const secondPass = parseImportedTransactionsBatch(
    [{ sheetName: 'Libro Diario', rows: rawRows }],
    firstPass.readyTransactions
  );
  assert.equal(secondPass.readyTransactions.length, 0);
  assert.equal(secondPass.duplicateRows.length, 3);
  assert.equal(secondPass.rejectedRows.length, 3);

  // Deterministic ID helper stability (0-based occurrenceIndex)
  const idA = buildImportedTransactionId(
    {
      date: '2026-03-15',
      type: 'income',
      category: 'diezmo',
      amount: 50000,
      paymentMethod: 'transferencia',
      memberOrPayee: 'Carlos Mendoza',
      receiptNumber: 'ING-0010',
      description: 'Registro importado desde Excel',
    },
    0
  );
  assert.equal(idA, firstPass.readyTransactions[0].id);

  // Row limit truncation guard
  const truncated = parseImportedTransactionsBatch(
    [{ sheetName: 'Libro Diario', rows: rawRows }],
    [],
    { maxRows: 2 }
  );
  assert.equal(truncated.truncatedByRowLimit, true);
  assert.equal(truncated.totalRowsScanned, 2);
});

