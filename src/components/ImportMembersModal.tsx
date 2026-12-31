import React, { useState, useRef, useMemo, useEffect } from 'react';
import ExcelJS from 'exceljs';
import {
  X,
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  Users,
} from 'lucide-react';
import { Member } from '../types/treasury';
import {
  parseCsvToRows,
  rowsMatrixToRecords,
  sanitizeExcelCell,
} from '../utils/excelImportParser';

interface ImportMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingMembers: Member[];
  onImportMembers: (members: Member[]) => Promise<void>;
}

interface ColumnMapping {
  fullName: string;
  documentNumber: string;
  phone: string;
  email: string;
  ministry: string;
  active: string;
}

type DuplicateStrategy = 'update' | 'skip' | 'create';

interface ParsedRow {
  rowIndex: number;
  fullName: string;
  documentNumber: string;
  phone: string;
  email: string;
  ministry: string;
  active: boolean;
  existingMatch: Member | null;
}

function normalizeHeader(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function autoDetectColumns(headers: string[]): ColumnMapping {
  const findCol = (keywords: string[]) =>
    headers.find((h) => {
      const norm = normalizeHeader(h);
      return keywords.some((k) => norm.includes(k));
    }) || '';

  return {
    fullName: findCol(['nombre', 'feligres', 'miembro', 'hermano', 'name']),
    documentNumber: findCol(['cedula', 'documento', 'identidad', 'dni', 'cc', 'rut', 'id']),
    phone: findCol(['telefono', 'celular', 'movil', 'whatsapp', 'tel', 'phone']),
    email: findCol(['correo', 'email', 'mail']),
    ministry: findCol(['ministerio', 'area', 'grupo', 'celula', 'cargo', 'ministry']),
    active: findCol(['estado', 'activo', 'status', 'condicion']),
  };
}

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
    // ExcelJS row.values is 1-indexed (index 0 is undefined)
    const cells = rawValues.slice(1).map((cell) => unwrapExcelCellValue(cell as ExcelJS.CellValue));
    matrix.push(cells);
  });
  return rowsMatrixToRecords(matrix);
}

export const ImportMembersModal: React.FC<ImportMembersModalProps> = ({
  isOpen,
  onClose,
  existingMembers,
  onImportMembers,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [sheetsData, setSheetsData] = useState<Record<string, Record<string, unknown>[]> | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({
    fullName: '',
    documentNumber: '',
    phone: '',
    email: '',
    ministry: '',
    active: '',
  });
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('update');
  const [parseError, setParseError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const handleReset = () => {
    setSheetsData(null);
    setSheetNames([]);
    setSelectedSheet('');
    setFileName('');
    setRawRows([]);
    setHeaders([]);
    setParseError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const loadSheetData = (
    sheets: Record<string, Record<string, unknown>[]>,
    sheetName: string
  ) => {
    const jsonRows = sheets[sheetName] || [];
    if (jsonRows.length === 0) {
      setRawRows([]);
      setHeaders([]);
      setParseError(`La hoja "${sheetName}" no contiene filas de datos.`);
      return;
    }
    const cols = Object.keys(jsonRows[0]);
    setHeaders(cols);
    setRawRows(jsonRows);
    setMapping(autoDetectColumns(cols));
    setParseError(null);
  };

  const handleFile = async (file: File) => {
    setParseError(null);
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.xls')) {
      setParseError(
        'El formato binario antiguo (.xls) no es compatible por seguridad. Guárdalo en Excel como .xlsx o .csv y vuelve a subirlo.'
      );
      return;
    }

    try {
      const parsedSheets: Record<string, Record<string, unknown>[]> = {};

      if (lowerName.endsWith('.csv')) {
        const text = await file.text();
        const matrix = parseCsvToRows(text);
        parsedSheets['CSV'] = rowsMatrixToRecords(matrix);
      } else {
        const buffer = await file.arrayBuffer();
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buffer);
        wb.worksheets.forEach((ws) => {
          parsedSheets[ws.name] = worksheetToRecords(ws);
        });
      }

      const names = Object.keys(parsedSheets);
      if (!names.length) {
        setParseError('El archivo no contiene hojas válidas.');
        return;
      }

      setSheetsData(parsedSheets);
      setSheetNames(names);
      setFileName(file.name);
      setSelectedSheet(names[0]);
      loadSheetData(parsedSheets, names[0]);
    } catch {
      setParseError('No se pudo leer el archivo. Asegúrate de subir un .xlsx o .csv válido.');
    }
  };

  const handleDownloadTemplate = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Feligresia');
    ws.columns = [
      { header: 'Nombre Completo', key: 'fullName', width: 28 },
      { header: 'Cédula / Documento', key: 'documentNumber', width: 20 },
      { header: 'Teléfono', key: 'phone', width: 16 },
      { header: 'Correo Electrónico', key: 'email', width: 28 },
      { header: 'Ministerio', key: 'ministry', width: 18 },
      { header: 'Estado', key: 'active', width: 12 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.addRow([
      sanitizeExcelCell('María Fernanda Gómez'),
      sanitizeExcelCell('1045678912'),
      sanitizeExcelCell('310 456 7890'),
      sanitizeExcelCell('maria.gomez@ejemplo.com'),
      sanitizeExcelCell('Alabanza'),
      sanitizeExcelCell('Activo'),
    ]);
    ws.addRow([
      sanitizeExcelCell('Carlos Eduardo Ramírez'),
      sanitizeExcelCell('79845123'),
      sanitizeExcelCell('315 222 3344'),
      sanitizeExcelCell('carlos.ramirez@ejemplo.com'),
      sanitizeExcelCell('Ujieres'),
      sanitizeExcelCell('Activo'),
    ]);

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Plantilla_Membresia_Ekklesia.xlsx';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const parsedRows: ParsedRow[] = useMemo(() => {
    if (!mapping.fullName || rawRows.length === 0) return [];

    const byDoc = new Map<string, Member>();
    const byName = new Map<string, Member>();
    for (const m of existingMembers) {
      if (m.documentNumber?.trim()) {
        byDoc.set(m.documentNumber.trim().toLowerCase(), m);
      }
      byName.set(m.fullName.trim().toLowerCase(), m);
    }

    const result: ParsedRow[] = [];
    rawRows.forEach((row, idx) => {
      const fullName = String(row[mapping.fullName] ?? '').trim();
      if (!fullName) return;

      const documentNumber = mapping.documentNumber
        ? String(row[mapping.documentNumber] ?? '').trim()
        : '';
      const phone = mapping.phone ? String(row[mapping.phone] ?? '').trim() : '';
      const email = mapping.email ? String(row[mapping.email] ?? '').trim() : '';
      const ministry = mapping.ministry ? String(row[mapping.ministry] ?? '').trim() : '';
      const rawStatus = mapping.active ? String(row[mapping.active] ?? '').trim().toLowerCase() : '';
      const active =
        rawStatus === '' ||
        (!rawStatus.includes('inact') && !rawStatus.includes('traslad') && rawStatus !== 'no' && rawStatus !== '0');

      const existingMatch =
        (documentNumber ? byDoc.get(documentNumber.toLowerCase()) : undefined) ||
        byName.get(fullName.toLowerCase()) ||
        null;

      result.push({
        rowIndex: idx + 2,
        fullName,
        documentNumber,
        phone,
        email,
        ministry,
        active,
        existingMatch,
      });
    });

    return result;
  }, [rawRows, mapping, existingMembers]);

  const duplicateCount = parsedRows.filter((r) => r.existingMatch !== null).length;
  const newCount = parsedRows.length - duplicateCount;
  const effectiveImportCount =
    duplicateStrategy === 'skip' ? newCount : parsedRows.length;

  const handleConfirmImport = async () => {
    if (effectiveImportCount === 0) return;
    setIsImporting(true);
    try {
      const now = new Date().toISOString();
      const batch: Member[] = [];

      parsedRows.forEach((row, idx) => {
        if (row.existingMatch && duplicateStrategy === 'skip') return;

        const id =
          row.existingMatch && duplicateStrategy === 'update'
            ? row.existingMatch.id
            : `mem-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;

        batch.push({
          id,
          fullName: row.fullName,
          documentNumber: row.documentNumber || row.existingMatch?.documentNumber || '',
          phone: row.phone || row.existingMatch?.phone || '',
          email: row.email || row.existingMatch?.email || '',
          ministry: row.ministry || row.existingMatch?.ministry || '',
          active: row.active,
          ...(row.existingMatch?.notes ? { notes: row.existingMatch.notes } : {}),
          createdAt: row.existingMatch?.createdAt || now,
        });
      });

      await onImportMembers(batch);
      handleReset();
      onClose();
    } catch {
      setParseError('No se pudieron guardar los miembros en la nube. Intenta nuevamente.');
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-members-title"
      className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 id="import-members-title" className="text-base font-bold truncate">
                Importar Directorio de Feligresía desde Excel
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Compatible con .xlsx y .csv · Detección automática de columnas
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar importador de Excel"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {!sheetsData ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleFile(file);
                }}
                className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center bg-slate-50/70 space-y-3"
              >
                <Upload className="w-8 h-8 text-slate-400 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    Arrastra tu archivo Excel aquí o selecciónalo desde tu dispositivo
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Columnas recomendadas: Nombre Completo, Cédula, Teléfono, Correo, Ministerio y Estado
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Seleccionar Archivo Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadTemplate()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Descargar Plantilla (.xlsx)</span>
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFile(file);
                  }}
                  className="hidden"
                />
              </div>

              {parseError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Loaded File Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-slate-900 truncate">{fileName}</span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {rawRows.length} filas leídas
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {sheetNames.length > 1 && (
                    <select
                      aria-label="Seleccionar hoja de Excel"
                      value={selectedSheet}
                      onChange={(e) => {
                        setSelectedSheet(e.target.value);
                        if (sheetsData) loadSheetData(sheetsData, e.target.value);
                      }}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-xs text-slate-800"
                    >
                      {sheetNames.map((s) => (
                        <option key={s} value={s}>
                          Hoja: {s}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
                  >
                    Cambiar archivo
                  </button>
                </div>
              </div>

              {/* Column Mapping */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {(
                  [
                    ['fullName', 'Nombre Completo *'],
                    ['documentNumber', 'Cédula / Documento'],
                    ['phone', 'Teléfono'],
                    ['email', 'Correo Electrónico'],
                    ['ministry', 'Ministerio / Área'],
                    ['active', 'Estado (Activo/Inactivo)'],
                  ] as const
                ).map(([field, label]) => (
                  <div key={field}>
                    <label
                      htmlFor={`map-${field}`}
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {label}
                    </label>
                    <select
                      id={`map-${field}`}
                      value={mapping[field]}
                      onChange={(e) => setMapping((prev) => ({ ...prev, [field]: e.target.value }))}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">— No importar —</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Duplicate Handling */}
              {duplicateCount > 0 && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2 text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Se detectaron{' '}
                      <strong className="font-mono tabular-nums">{duplicateCount}</strong> registros
                      que coinciden con feligreses existentes.
                    </span>
                  </div>
                  <select
                    aria-label="Estrategia para duplicados"
                    value={duplicateStrategy}
                    onChange={(e) => setDuplicateStrategy(e.target.value as DuplicateStrategy)}
                    className="px-2.5 py-1.5 border border-amber-300 rounded-lg bg-white text-slate-800 font-medium"
                  >
                    <option value="update">Actualizar datos existentes</option>
                    <option value="skip">Omitir duplicados</option>
                    <option value="create">Crear como nuevo registro</option>
                  </select>
                </div>
              )}

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Vista previa ({Math.min(parsedRows.length, 8)} de{' '}
                    <span className="font-mono tabular-nums">{parsedRows.length}</span> válidos)
                  </span>
                  <span className="text-slate-500 font-mono tabular-nums">
                    Nuevos: {newCount} · Existentes: {duplicateCount}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 bg-white">
                        <th className="py-2 px-3">Nombre</th>
                        <th className="py-2 px-3">Documento</th>
                        <th className="py-2 px-3">Ministerio</th>
                        <th className="py-2 px-3">Teléfono</th>
                        <th className="py-2 px-3">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRows.slice(0, 8).map((r) => (
                        <tr key={r.rowIndex}>
                          <td className="py-2 px-3 font-medium text-slate-900">{r.fullName}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                            {r.documentNumber || '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-600">{r.ministry || '—'}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                            {r.phone || '—'}
                          </td>
                          <td className="py-2 px-3">
                            {r.existingMatch ? (
                              <span
                                className={`font-medium ${
                                  duplicateStrategy === 'skip'
                                    ? 'text-slate-400'
                                    : duplicateStrategy === 'update'
                                    ? 'text-amber-700'
                                    : 'text-sky-700'
                                }`}
                              >
                                {duplicateStrategy === 'skip'
                                  ? 'Omitir'
                                  : duplicateStrategy === 'update'
                                  ? 'Actualizar'
                                  : 'Crear nuevo'}
                              </span>
                            ) : (
                              <span className="text-emerald-700 font-medium">Nuevo</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {parsedRows.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-slate-500">
                            Selecciona la columna correspondiente al Nombre Completo para previsualizar.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            <span>
              Listos para importar:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {effectiveImportCount}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={isImporting || effectiveImportCount === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {isImporting
                  ? 'Importando...'
                  : `Confirmar e Importar (${effectiveImportCount})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
