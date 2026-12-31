import {
  CategoryDefinition,
  LedgerCategoryType,
  PaymentMethod,
  Transaction,
} from '../types/treasury';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './constants';

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 2000;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) by prefixing cells
 * beginning with =, +, -, @, tab, or carriage return with a single apostrophe.
 */
export function sanitizeExcelCell(value: unknown): string | number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Parses Colombian/Latin-American currency strings and numeric values robustly.
 * Examples: "$ 150.000", "1.250.500,50", "1,250,500.50", "250000", 250000 -> numeric amount.
 * Returns null if the input cannot be parsed into a finite positive number.
 */
export function parseColombianNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (raw === null || raw === undefined) return null;

  let cleaned = String(raw)
    .trim()
    .replace(/\s+/g, '')
    .replace(/^(COP|USD|MXN|CLP|PEN|EUR|\$)+/i, '')
    .replace(/\$/g, '');

  if (!cleaned) return null;

  const isNegative = cleaned.startsWith('-') || (cleaned.startsWith('(') && cleaned.endsWith(')'));
  cleaned = cleaned.replace(/[()+-]/g, '');
  if (!cleaned || !/^\d[\d.,]*$/.test(cleaned)) return null;

  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');

  let normalized = cleaned;

  if (lastDot !== -1 && lastComma !== -1) {
    // Both separators present: whichever appears last is the decimal separator
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const parts = cleaned.split(',');
    const lastPart = parts[parts.length - 1];
    // If single comma with 1-2 decimals (e.g. 1500,50), treat comma as decimal; if 3 digits (1,500), treat as thousands
    if (parts.length === 2 && lastPart.length > 0 && lastPart.length <= 2) {
      normalized = `${parts[0]}.${lastPart}`;
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const parts = cleaned.split('.');
    const lastPart = parts[parts.length - 1];
    // In Colombia "150.000" or "1.250.000" uses dot as thousands separator (3 digits after dot)
    if (parts.length > 2 || lastPart.length === 3) {
      normalized = cleaned.replace(/\./g, '');
    } else {
      normalized = cleaned;
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return isNegative ? -parsed : parsed;
}

/**
 * Parses a date from Excel (Date object, Excel serial number, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY).
 * Returns YYYY-MM-DD or null when invalid (never silently defaults to today).
 */
export function parseExcelDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const d = String(raw.getUTCDate()).padStart(2, '0');
    if (y >= 1990 && y <= 2100) return `${y}-${m}-${d}`;
    return null;
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 80000) {
    // Excel serial date (days since 1899-12-30 UTC)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400 * 1000;
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      if (y >= 1990 && y <= 2100) return `${y}-${m}-${d}`;
    }
    return null;
  }

  const text = String(raw).trim();
  if (!text) return null;

  // ISO YYYY-MM-DD or YYYY/MM/DD (optionally with time)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(text);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY (Colombian standard)
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Reverse-maps a Spanish category label or raw ID from an imported spreadsheet to a valid category ID.
 */
export function resolveImportedCategoryId(
  raw: unknown,
  type: LedgerCategoryType,
  customCategories?: CategoryDefinition[]
): string {
  const defaultId = type === 'income' ? 'ofrenda_general' : 'otro_gasto';
  const text = String(raw || '').trim();
  if (!text) return defaultId;

  const norm = normalizeKey(text);
  if (!norm) return defaultId;

  const catalog = [
    ...(customCategories || []).filter((c) => c.type === type),
    ...(type === 'income'
      ? INCOME_CATEGORIES.map((c) => ({ id: c.id, label: c.label }))
      : EXPENSE_CATEGORIES.map((c) => ({ id: c.id, label: c.label }))),
  ];

  // 1. Exact ID or normalized label match
  for (const cat of catalog) {
    if (normalizeKey(cat.id) === norm || normalizeKey(cat.label) === norm) {
      return cat.id;
    }
  }

  // 2. Partial inclusion match (e.g. "Diezmos" -> "diezmo", "Servicios" -> "servicios_publicos")
  for (const cat of catalog) {
    const labelNorm = normalizeKey(cat.label);
    if (labelNorm.includes(norm) || norm.includes(labelNorm)) {
      return cat.id;
    }
  }

  // 3. Common Spanish keywords fallback
  if (type === 'income') {
    if (norm.includes('diezm')) return 'diezmo';
    if (norm.includes('mision')) return 'ofrenda_misionera';
    if (norm.includes('templo') || norm.includes('construc')) return 'pro_templo';
    if (norm.includes('primic')) return 'primicias';
    if (norm.includes('social') || norm.includes('misericord')) return 'accion_social';
    if (norm.includes('escuela') || norm.includes('nino')) return 'escuela_dominical';
    if (norm.includes('donac')) return 'donacion_especial';
    return 'ofrenda_general';
  } else {
    if (norm.includes('denominac') || norm.includes('circuito') || norm.includes('sede nacional')) {
      return 'aporte_denominacion';
    }
    if (norm.includes('pastor') || norm.includes('salario') || /\bnomina\b/.test(norm)) {
      return 'pastoral';
    }
    if (norm.includes('arriend') || norm.includes('alquiler')) return 'alquiler_sede';
    if (norm.includes('servicio') || norm.includes('luz') || norm.includes('agua') || norm.includes('energia')) {
      return 'servicios_publicos';
    }
    if (norm.includes('manten') || norm.includes('aseo')) return 'mantenimiento_templo';
    if (norm.includes('alaban') || norm.includes('sonido')) return 'ministerio_alabanza';
    if (norm.includes('mision') || norm.includes('evangel')) return 'misiones_evangelismo';
    if (norm.includes('escuela') || norm.includes('infantil')) return 'escuela_infantil';
    if (norm.includes('social') || norm.includes('mercado')) return 'accion_social_mercados';
    if (norm.includes('papeler') || norm.includes('admin')) return 'papeleria_administracion';
    if (norm.includes('evento') || norm.includes('conferenc')) return 'evento_conferencia';
    return 'otro_gasto';
  }
}

/**
 * Maps spreadsheet payment method labels to valid PaymentMethod union values.
 */
export function parsePaymentMethod(raw: unknown): PaymentMethod {
  const norm = normalizeKey(String(raw || ''));
  if (!norm) return 'efectivo';
  if (norm.includes('transfer') || norm.includes('nequi') || norm.includes('daviplata') || norm.includes('pse') || norm.includes('banco')) {
    return 'transferencia';
  }
  if (norm.includes('consign') || norm.includes('deposit')) {
    return 'consignacion';
  }
  if (norm.includes('chequ')) {
    return 'cheque';
  }
  if (norm.includes('efectiv') || norm.includes('caja')) {
    return 'efectivo';
  }
  return 'otro';
}

/**
 * RFC-4180 compliant CSV parser (supports comma or semicolon delimiter, quoted fields, escaped quotes).
 */
export function parseCsvToRows(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const firstLine = cleanText.split(/\r?\n/, 1)[0] || '';
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = semicolonCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && cleanText[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

/**
 * Converts a matrix (first row = headers) into an array of keyed record objects.
 */
export function rowsMatrixToRecords(rows: unknown[][]): Record<string, unknown>[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h ?? '').trim());
  const records: Record<string, unknown>[] = [];

  for (let i = 1; i < rows.length; i++) {
    const line = rows[i];
    if (!line || line.every((cell) => cell === null || cell === undefined || String(cell).trim() === '')) {
      continue;
    }
    const rec: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      rec[header] = line[c] ?? '';
    }
    records.push(rec);
  }

  return records;
}

export interface SheetImportBatch {
  sheetName: string;
  rows: Record<string, unknown>[];
  forcedType?: LedgerCategoryType;
}

export interface RejectedImportRow {
  sheetName: string;
  rowNumber: number;
  reason: string;
  rawSummary: string;
}

export interface DuplicateImportRow {
  sheetName: string;
  rowNumber: number;
  transactionId: string;
  summary: string;
}

export interface ImportPreviewResult {
  readyTransactions: Transaction[];
  duplicateRows: DuplicateImportRow[];
  rejectedRows: RejectedImportRow[];
  totalRowsScanned: number;
  totalIncome: number;
  totalExpense: number;
  truncatedByRowLimit: boolean;
}

/**
 * Computes a deterministic 64-bit hex fingerprint (dual FNV-1a) for idempotent Excel imports.
 * Re-uploading the same file produces identical IDs so duplicates are reliably detected and skipped.
 */
function fnv1aDualHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

export function buildImportedTransactionId(
  fields: {
    date: string;
    type: LedgerCategoryType;
    category: string;
    amount: number;
    paymentMethod: PaymentMethod;
    memberOrPayee: string;
    receiptNumber: string;
    description: string;
  },
  occurrenceIndex: number = 0
): string {
  const canonical = [
    fields.date.trim(),
    fields.type,
    normalizeKey(fields.category),
    String(Math.round(fields.amount)),
    fields.paymentMethod,
    normalizeKey(fields.memberOrPayee),
    normalizeKey(fields.receiptNumber),
    normalizeKey(fields.description),
    String(occurrenceIndex),
  ].join('|');
  return `tx_imp_${fnv1aDualHex(canonical)}`;
}

/**
 * Parses uploaded Excel/CSV sheet batches into a reviewable preview with:
 * - Strict validation of date & positive COP amount (with row-by-row rejection reasons)
 * - Row cap enforcement (MAX_IMPORT_ROWS)
 * - Deterministic idempotency fingerprint deduplication against existing ledger records
 */
export function parseImportedTransactionsBatch(
  sheetBatches: SheetImportBatch[],
  existingTransactions: Array<
    Pick<
      Transaction,
      | 'id'
      | 'date'
      | 'type'
      | 'category'
      | 'amount'
      | 'paymentMethod'
      | 'memberOrPayee'
      | 'receiptNumber'
      | 'description'
      | 'status'
    >
  >,
  options: {
    customCategories?: CategoryDefinition[];
    defaultRecordedBy?: string;
    defaultRecordedByRole?: string;
    nowIso?: string;
    maxRows?: number;
  } = {}
): ImportPreviewResult {
  const maxRows = options.maxRows ?? MAX_IMPORT_ROWS;
  const nowIso = options.nowIso || new Date().toISOString();
  const existingIds = new Set(existingTransactions.map((t) => t.id));
  const existingFingerprints = new Set<string>();
  const existingCounts = new Map<string, number>();

  for (const tx of existingTransactions) {
    if (tx.status === 'anulado' || (tx.type !== 'income' && tx.type !== 'expense')) continue;
    const baseKey = [
      (tx.date || '').trim(),
      tx.type,
      normalizeKey(tx.category || ''),
      String(Math.round(tx.amount || 0)),
      tx.paymentMethod || 'efectivo',
      normalizeKey(tx.memberOrPayee || ''),
      normalizeKey(tx.receiptNumber || ''),
      normalizeKey(tx.description || ''),
    ].join('|');
    const seen = existingCounts.get(baseKey) || 0;
    existingCounts.set(baseKey, seen + 1);
    existingFingerprints.add(
      buildImportedTransactionId(
        {
          date: tx.date || '',
          type: tx.type,
          category: tx.category || '',
          amount: Math.round(tx.amount || 0),
          paymentMethod: tx.paymentMethod || 'efectivo',
          memberOrPayee: tx.memberOrPayee || '',
          receiptNumber: tx.receiptNumber || '',
          description: tx.description || '',
        },
        seen
      )
    );
  }

  const readyTransactions: Transaction[] = [];
  const duplicateRows: DuplicateImportRow[] = [];
  const rejectedRows: RejectedImportRow[] = [];
  const batchOccurrenceMap = new Map<string, number>();

  let totalRowsScanned = 0;
  let totalIncome = 0;
  let totalExpense = 0;
  let truncatedByRowLimit = false;

  for (const { sheetName, rows, forcedType } of sheetBatches) {
    for (let idx = 0; idx < rows.length; idx++) {
      if (totalRowsScanned >= maxRows) {
        truncatedByRowLimit = true;
        break;
      }
      totalRowsScanned += 1;
      const rowNumber = idx + 2; // +1 header row, +1 1-indexed spreadsheet line
      const row = rows[idx];
      const keys = Object.keys(row);

      const pickRaw = (patterns: string[]): unknown => {
        const match = keys.find((k) => {
          const norm = k
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
          return patterns.some((p) => norm.includes(p));
        });
        return match ? row[match] : '';
      };
      const pickStr = (patterns: string[]): string => String(pickRaw(patterns) ?? '').trim();

      const rawDate = pickRaw(['fecha', 'date']);
      const rawAmount = pickRaw(['monto', 'valor', 'amount', 'total']);
      const rawPayee = pickStr(['feligres', 'donante', 'miembro', 'proveedor', 'beneficiario']);
      const rawSummary = `${String(rawDate ?? '').trim() || 'Sin fecha'} · ${rawPayee || 'Sin nombre'} · ${String(rawAmount ?? '').trim() || 'Sin monto'}`;

      const rawStatus = pickStr(['estado', 'status']).toLowerCase();
      if (rawStatus.includes('anulad')) {
        rejectedRows.push({
          sheetName,
          rowNumber,
          reason: 'Fila marcada como ANULADA (se omite para no alterar saldos).',
          rawSummary,
        });
        continue;
      }

      const parsedDate = parseExcelDate(rawDate);
      if (!parsedDate) {
        rejectedRows.push({
          sheetName,
          rowNumber,
          reason: `Fecha inválida o vacía ("${String(rawDate ?? '').trim()}"). Usa YYYY-MM-DD o DD/MM/AAAA.`,
          rawSummary,
        });
        continue;
      }

      const numericAmount = parseColombianNumber(rawAmount);
      if (numericAmount === null || numericAmount <= 0) {
        rejectedRows.push({
          sheetName,
          rowNumber,
          reason: `Monto inválido o menor/igual a 0 ("${String(rawAmount ?? '').trim()}").`,
          rawSummary,
        });
        continue;
      }

      if (numericAmount > 100_000_000_000) {
        rejectedRows.push({
          sheetName,
          rowNumber,
          reason: 'El monto supera el límite permitido por movimiento.',
          rawSummary,
        });
        continue;
      }

      let type: LedgerCategoryType = forcedType || 'income';
      if (!forcedType) {
        const rawType = pickStr(['tipo', 'type']).toLowerCase();
        type =
          rawType.includes('egreso') || rawType.includes('gasto') || rawType === 'expense'
            ? 'expense'
            : 'income';
      }

      const category = resolveImportedCategoryId(
        pickRaw(['categoria', 'concepto', 'category']),
        type,
        options.customCategories
      );
      const paymentMethod = parsePaymentMethod(pickRaw(['medio', 'pago', 'metodo', 'method']));
      const memberOrPayee = (
        rawPayee || (type === 'income' ? 'Anónimo / Alfolí' : 'Proveedor General')
      ).slice(0, 160);
      const receiptNumber = (
        pickStr(['recibo', 'consecutivo', 'sobre', 'factura', 'comprobante']) ||
        `IMP-${parsedDate.replace(/-/g, '')}-${String(rowNumber).padStart(3, '0')}`
      ).slice(0, 64);
      const description = (
        pickStr(['descripcion', 'detalle', 'notas']) || 'Registro importado desde Excel'
      ).slice(0, 600);
      const serviceName = (
        pickStr(['culto', 'servicio', 'reunion']) || 'Importado desde Excel'
      ).slice(0, 160);
      const roundedAmount = Math.round(numericAmount);

      const baseDedupeKey = [
        parsedDate,
        type,
        normalizeKey(category),
        String(roundedAmount),
        paymentMethod,
        normalizeKey(memberOrPayee),
        normalizeKey(receiptNumber),
        normalizeKey(description),
      ].join('|');

      const occurrenceIndex = batchOccurrenceMap.get(baseDedupeKey) || 0;
      batchOccurrenceMap.set(baseDedupeKey, occurrenceIndex + 1);

      const deterministicId = buildImportedTransactionId(
        {
          date: parsedDate,
          type,
          category,
          amount: roundedAmount,
          paymentMethod,
          memberOrPayee,
          receiptNumber,
          description,
        },
        occurrenceIndex
      );

      if (existingIds.has(deterministicId) || existingFingerprints.has(deterministicId)) {
        duplicateRows.push({
          sheetName,
          rowNumber,
          transactionId: deterministicId,
          summary: `${parsedDate} · ${memberOrPayee} · $${roundedAmount.toLocaleString('es-CO')} (${receiptNumber})`,
        });
        continue;
      }

      const tx: Transaction = {
        id: deterministicId,
        type,
        category,
        amount: roundedAmount,
        date: parsedDate,
        serviceName,
        memberOrPayee,
        paymentMethod,
        receiptNumber,
        description,
        recordedBy: (options.defaultRecordedBy || 'Tesorería').slice(0, 120),
        recordedByRole: (options.defaultRecordedByRole || 'Tesorero Principal').slice(0, 80),
        recordedByUid: '',
        status: 'aprobado',
        createdAt: nowIso,
      };

      readyTransactions.push(tx);
      if (type === 'income') totalIncome += roundedAmount;
      else totalExpense += roundedAmount;
    }
    if (truncatedByRowLimit) break;
  }

  return {
    readyTransactions,
    duplicateRows,
    rejectedRows,
    totalRowsScanned,
    totalIncome,
    totalExpense,
    truncatedByRowLimit,
  };
}
