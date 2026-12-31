import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Users,
  Plus,
  Trash2,
  Search,
  AlertCircle,
  CheckCircle2,
  Loader2,
  HeartHandshake,
  UserPlus,
} from 'lucide-react';
import {
  AppUserSession,
  ChurchConfig,
  Member,
  PaymentMethod,
  Transaction,
} from '../types/treasury';
import { SERVICE_NAMES } from '../utils/constants';
import { getActiveCategories } from '../utils/categoriesCatalog';
import { getLocalDateString } from '../utils/dateFilters';
import {
  filterMembersForAutocomplete,
  formatCurrency,
} from '../utils/treasuryCalculations';
import { getNextConsecutiveReceiptNumber } from '../utils/accountingLogic';
import { canAdministerTreasury, isDateInClosedPeriod } from '../utils/auditAndAuth';

interface BatchRow {
  tempId: string;
  memberName: string;
  memberId?: string;
  category: string;
  paymentMethod: PaymentMethod;
  amountInput: string;
  prayerRequest: string;
}

interface BatchIncomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: Member[];
  transactions: Transaction[];
  config: ChurchConfig;
  session: AppUserSession;
  onSaveTransactionsBatch: (txs: Transaction[]) => Promise<void>;
}

export const BatchIncomeModal: React.FC<BatchIncomeModalProps> = ({
  isOpen,
  onClose,
  members,
  transactions,
  config,
  session,
  onSaveTransactionsBatch,
}) => {
  const incomeCategories = useMemo(
    () => getActiveCategories(config, 'income'),
    [config]
  );

  const defaultCatId = useMemo(() => {
    if (incomeCategories.some((c) => c.id === 'diezmo')) return 'diezmo';
    return incomeCategories[0]?.id || 'diezmo';
  }, [incomeCategories]);

  const [date, setDate] = useState<string>(() => getLocalDateString());
  const [serviceName, setServiceName] = useState<string>(SERVICE_NAMES[0]);
  const [defaultCategory, setDefaultCategory] = useState<string>(defaultCatId);
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [memberSearch, setMemberSearch] = useState<string>('');
  const [showDropdown, setShowDropdown] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const amountRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const lastAddedRowIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDate(getLocalDateString());
    setServiceName(SERVICE_NAMES[0]);
    setDefaultCategory(defaultCatId);
    setDefaultPaymentMethod('efectivo');
    setRows([]);
    setMemberSearch('');
    setShowDropdown(false);
    setFormError(null);
    setIsSubmitting(false);
    lastAddedRowIdRef.current = null;
  }, [isOpen, defaultCatId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (!showDropdown) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showDropdown]);

  useEffect(() => {
    if (lastAddedRowIdRef.current) {
      const target = amountRefs.current[lastAddedRowIdRef.current];
      if (target) {
        target.focus();
      }
      lastAddedRowIdRef.current = null;
    }
  }, [rows]);

  if (!isOpen) return null;

  const currency = config.currency || 'COP';
  const periodLocked = isDateInClosedPeriod(date, config.closedPeriodUntil);
  const filteredMembers = filterMembersForAutocomplete(members, memberSearch, 12);

  const addRow = (memberName: string, memberId?: string) => {
    const tempId = `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    lastAddedRowIdRef.current = tempId;
    setRows((prev) => [
      ...prev,
      {
        tempId,
        memberName,
        ...(memberId ? { memberId } : {}),
        category: defaultCategory,
        paymentMethod: defaultPaymentMethod,
        amountInput: '',
        prayerRequest: '',
      },
    ]);
    setMemberSearch('');
    setShowDropdown(false);
    setFormError(null);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredMembers.length > 0 && memberSearch.trim().length > 0) {
        addRow(filteredMembers[0].fullName, filteredMembers[0].id);
      } else if (memberSearch.trim().length > 0) {
        addRow(memberSearch.trim());
      }
    }
  };

  const updateRow = (tempId: string, patch: Partial<BatchRow>) => {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
    if (formError) setFormError(null);
  };

  const removeRow = (tempId: string) => {
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const totalBatchAmount = rows.reduce((sum, r) => {
    const num = Number(r.amountInput);
    return sum + (Number.isFinite(num) && num > 0 ? num : 0);
  }, 0);

  const validRowCount = rows.filter((r) => {
    const num = Number(r.amountInput);
    return Number.isFinite(num) && num > 0;
  }).length;

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!date) {
      setFormError('Selecciona una fecha válida para el culto.');
      return;
    }

    if (periodLocked) {
      setFormError(
        `El período contable está cerrado hasta ${config.closedPeriodUntil}. Elige una fecha posterior.`
      );
      return;
    }

    if (rows.length === 0) {
      setFormError('Agrega al menos un feligrés o registro antes de guardar.');
      return;
    }

    const invalidRows = rows.filter((r) => {
      const num = Number(r.amountInput);
      return !Number.isFinite(num) || num <= 0;
    });

    if (invalidRows.length > 0) {
      setFormError(
        `Hay ${invalidRows.length} fila(s) sin un monto mayor a cero. Completa el valor o elimina las filas vacías.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const baseTs = Date.now();
      const initialStatus = canAdministerTreasury(session) ? 'aprobado' : 'pendiente_revision';
      const batchTxs: Transaction[] = rows.map((row, idx) => {
        const cleanPrayer = row.prayerRequest.trim().slice(0, 500);
        return {
          id: `tx_${baseTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'income',
          category: row.category || defaultCategory,
          amount: Number(row.amountInput),
          date,
          serviceName,
          memberOrPayee: row.memberName.trim() || 'Alfolí / Anónimo',
          ...(row.memberId ? { memberId: row.memberId } : {}),
          paymentMethod: row.paymentMethod,
          receiptNumber: getNextConsecutiveReceiptNumber(transactions, 'income', idx),
          description: `Ingreso múltiple · ${serviceName}`,
          ...(cleanPrayer ? { prayerRequest: cleanPrayer } : {}),
          recordedBy: session.name,
          recordedByRole: session.role,
          recordedByUid: session.uid || session.roleId || `user-${baseTs}`,
          status: initialStatus,
          createdAt: new Date(baseTs + idx).toISOString(),
          updatedAt: nowIso,
        };
      });

      await onSaveTransactionsBatch(batchTxs);
      onClose();
    } catch (err) {
      console.error('Error guardando lote de ingresos:', err);
      setFormError('No se pudo guardar el lote de ingresos. Verifica tu conexión e inténtalo nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-income-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden text-slate-800 my-auto">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="batch-income-modal-title" className="text-base font-bold truncate">
                Ingreso Múltiple de Diezmos y Ofrendas
              </h2>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                Registra varios sobres del mismo culto y guárdalos todos en un solo clic con consecutivo automático
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Cerrar ventana"
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Shared Service Context Bar */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
          <div>
            <label htmlFor="batch-date" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Fecha del Culto *
            </label>
            <input
              id="batch-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              required
            />
          </div>

          <div>
            <label htmlFor="batch-service" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Culto / Reunión
            </label>
            <select
              id="batch-service"
              value={serviceName}
              onChange={(e) => setServiceName(e.target.value)}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {SERVICE_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="batch-default-cat" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Concepto por defecto
            </label>
            <select
              id="batch-default-cat"
              value={defaultCategory}
              onChange={(e) => setDefaultCategory(e.target.value)}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {incomeCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="batch-default-method" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Medio por defecto
            </label>
            <select
              id="batch-default-method"
              value={defaultPaymentMethod}
              onChange={(e) => setDefaultPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="efectivo">Efectivo (Caja)</option>
              <option value="transferencia">Transferencia Bancaria</option>
              <option value="consignacion">Consignación</option>
              <option value="cheque">Cheque</option>
              <option value="otro">Otro</option>
            </select>
          </div>
        </div>

        {/* Fast Member Search & Quick Add Toolbar */}
        <div className="px-5 py-3 bg-white border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <div ref={searchContainerRef} className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              autoComplete="off"
              value={memberSearch}
              onFocus={() => setShowDropdown(true)}
              onChange={(e) => {
                setMemberSearch(e.target.value);
                setShowDropdown(true);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Busca un miembro por nombre o cédula y presiona Enter para agregarlo..."
              aria-label="Buscar miembro para agregar al lote de ingresos"
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />

            {showDropdown && (filteredMembers.length > 0 || memberSearch.trim().length > 0) && (
              <div
                role="listbox"
                aria-label="Seleccionar miembro para ingreso múltiple"
                className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100"
              >
                {filteredMembers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    onClick={() => addRow(m.fullName, m.id)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
                  >
                    <span className="font-semibold text-slate-900">{m.fullName}</span>
                    <span className="text-slate-400 font-mono text-[11px]">
                      {m.documentNumber || m.ministry || 'Agregar +'}
                    </span>
                  </button>
                ))}
                {memberSearch.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => addRow(memberSearch.trim())}
                    className="w-full text-left px-3.5 py-2.5 bg-slate-50 hover:bg-emerald-50 text-emerald-800 font-semibold text-xs flex items-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Agregar visitante o nombre libre: &quot;{memberSearch.trim()}&quot;</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => addRow('Alfolí / Anónimo')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-700" />
              <span>Anónimo / Alfolí</span>
            </button>
            <button
              type="button"
              onClick={() => addRow('')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Fila Vacía</span>
            </button>
          </div>
        </div>

        {/* Scrollable Rows Table */}
        <form onSubmit={handleSaveBatch} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
            {(formError || periodLocked) && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {formError ||
                    `El período contable está cerrado hasta ${config.closedPeriodUntil}. Elige una fecha posterior.`}
                </span>
              </div>
            )}

            {rows.length === 0 ? (
              <div className="border-2 border-dashed border-slate-200 rounded-xl py-12 px-6 text-center">
                <HeartHandshake className="w-9 h-9 text-emerald-600 mx-auto mb-3 opacity-80" />
                <p className="text-sm font-bold text-slate-800">
                  Agrega los feligreses de este culto para comenzar
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Escribe el nombre arriba y presiona Enter, o haz clic en &quot;Anónimo / Alfolí&quot;. Podrás ingresar todos los montos y peticiones de oración de una sola vez.
                </p>
                {members.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                    {members.slice(0, 6).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => addRow(m.fullName, m.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                      >
                        + {m.fullName}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                      <th className="py-2.5 px-3 whitespace-nowrap">Consecutivo</th>
                      <th className="py-2.5 px-3 min-w-[180px]">Feligrés / Donante</th>
                      <th className="py-2.5 px-3 min-w-[140px]">Concepto</th>
                      <th className="py-2.5 px-3 min-w-[120px]">Medio</th>
                      <th className="py-2.5 px-3 min-w-[130px] text-right">Monto ({currency}) *</th>
                      <th className="py-2.5 px-3 min-w-[190px]">Petición de Oración / Obs.</th>
                      <th className="py-2.5 px-2 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row, idx) => {
                      const nextReceipt = getNextConsecutiveReceiptNumber(
                        transactions,
                        'income',
                        idx
                      );
                      return (
                        <tr key={row.tempId} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap font-semibold">
                            {nextReceipt}
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={row.memberName}
                              onChange={(e) =>
                                updateRow(row.tempId, {
                                  memberName: e.target.value,
                                  memberId: undefined,
                                })
                              }
                              placeholder="Alfolí / Anónimo"
                              className="w-full px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <select
                              value={row.category}
                              onChange={(e) =>
                                updateRow(row.tempId, { category: e.target.value })
                              }
                              className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            >
                              {incomeCategories.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-3">
                            <select
                              value={row.paymentMethod}
                              onChange={(e) =>
                                updateRow(row.tempId, {
                                  paymentMethod: e.target.value as PaymentMethod,
                                })
                              }
                              className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            >
                              <option value="efectivo">Efectivo</option>
                              <option value="transferencia">Transferencia</option>
                              <option value="consignacion">Consignación</option>
                              <option value="cheque">Cheque</option>
                              <option value="otro">Otro</option>
                            </select>
                          </td>
                          <td className="py-2 px-3">
                            <input
                              ref={(el) => {
                                amountRefs.current[row.tempId] = el;
                              }}
                              type="number"
                              inputMode="decimal"
                              min="1"
                              step="any"
                              value={row.amountInput}
                              onChange={(e) =>
                                updateRow(row.tempId, { amountInput: e.target.value })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  searchInputRef.current?.focus();
                                }
                              }}
                              placeholder="0"
                              className="w-full px-2.5 py-1.5 text-right text-xs font-mono tabular-nums font-bold border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              maxLength={500}
                              value={row.prayerRequest}
                              onChange={(e) =>
                                updateRow(row.tempId, { prayerRequest: e.target.value })
                              }
                              placeholder="Petición de oración (opcional)..."
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                            />
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => removeRow(row.tempId)}
                              aria-label={`Quitar fila ${idx + 1}`}
                              className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Sticky Footer Summary & Save */}
          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500">Sobres cargados: </span>
                <strong className="font-mono tabular-nums text-slate-900">
                  {validRowCount} / {rows.length}
                </strong>
              </div>
              <div className="text-sm font-bold text-emerald-700 font-mono tabular-nums">
                Total Lote: {formatCurrency(totalBatchAmount, currency)}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting || rows.length === 0 || periodLocked}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>
                  {isSubmitting
                    ? 'Guardando lote...'
                    : `Guardar ${rows.length} Ingreso${rows.length === 1 ? '' : 's'}`}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
