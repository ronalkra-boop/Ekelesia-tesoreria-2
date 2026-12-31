import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  Edit3,
  AlertCircle,
  Calculator,
  Lock,
  Unlock,
  HeartHandshake,
} from 'lucide-react';
import {
  Transaction,
  LedgerCategoryType,
  Member,
  ChurchConfig,
  AppUserSession,
  PaymentMethod,
} from '../types/treasury';
import { SERVICE_NAMES } from '../utils/constants';
import { getActiveCategories } from '../utils/categoriesCatalog';
import { getLocalDateString } from '../utils/dateFilters';
import {
  filterMembersForAutocomplete,
  formatCurrency,
  getCategoryLabel,
} from '../utils/treasuryCalculations';
import {
  calculateDenominationalContributionForMonth,
  getNextConsecutiveReceiptNumber,
  isDenominationalContributionCategory,
} from '../utils/accountingLogic';
import { canAdministerTreasury, isDateInClosedPeriod } from '../utils/auditAndAuth';

interface TransactionModalProps {
  isOpen: boolean;
  initialType?: LedgerCategoryType;
  transactionToEdit?: Transaction | null;
  onClose: () => void;
  members: Member[];
  transactions: Transaction[];
  config: ChurchConfig;
  session: AppUserSession;
  onSaveTransaction: (tx: Transaction) => Promise<void>;
}

type DenomSplitMode = 'full_config' | 'half_5_circuito' | 'half_5_mision';

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  initialType = 'income',
  transactionToEdit = null,
  onClose,
  members,
  transactions,
  config,
  session,
  onSaveTransaction,
}) => {
  const [type, setType] = useState<LedgerCategoryType>(initialType);
  const [category, setCategory] = useState<string>(
    initialType === 'income' ? 'diezmo' : 'servicios_publicos'
  );
  const [amountInput, setAmountInput] = useState<string>('');
  const [date, setDate] = useState<string>(() => getLocalDateString());
  const [serviceName, setServiceName] = useState<string>(SERVICE_NAMES[0]);
  const [memberOrPayee, setMemberOrPayee] = useState<string>('');
  const [selectedMemberId, setSelectedMemberId] = useState<string | undefined>(undefined);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [receiptNumber, setReceiptNumber] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [prayerRequest, setPrayerRequest] = useState<string>('');
  const [denomSplitMode, setDenomSplitMode] = useState<DenomSplitMode>('full_config');
  const [allowManualDenomOverride, setAllowManualDenomOverride] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showMemberDropdown, setShowMemberDropdown] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const memberContainerRef = useRef<HTMLDivElement | null>(null);

  const pickDefaultCategory = (targetType: LedgerCategoryType) => {
    const activeList = getActiveCategories(config, targetType);
    const preferred = targetType === 'income' ? 'diezmo' : 'servicios_publicos';
    if (activeList.some((c) => c.id === preferred)) return preferred;
    return activeList[0]?.id || preferred;
  };

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setShowMemberDropdown(false);
    setAllowManualDenomOverride(false);
    setDenomSplitMode('full_config');

    if (transactionToEdit && transactionToEdit.type !== 'transfer') {
      setType(transactionToEdit.type);
      setCategory(transactionToEdit.category);
      setAmountInput(String(transactionToEdit.amount));
      setDate(transactionToEdit.date || getLocalDateString());
      setServiceName(transactionToEdit.serviceName || SERVICE_NAMES[0]);
      setMemberOrPayee(transactionToEdit.memberOrPayee || '');
      setSelectedMemberId(transactionToEdit.memberId);
      setSearchTerm(transactionToEdit.memberOrPayee || '');
      setPaymentMethod(transactionToEdit.paymentMethod || 'efectivo');
      setReceiptNumber(transactionToEdit.receiptNumber || '');
      setDescription(transactionToEdit.description || '');
      setPrayerRequest(transactionToEdit.prayerRequest || '');
      setAllowManualDenomOverride(true);
    } else {
      setType(initialType);
      setCategory(pickDefaultCategory(initialType));
      setAmountInput('');
      setDate(getLocalDateString());
      setServiceName(SERVICE_NAMES[0]);
      setMemberOrPayee('');
      setSelectedMemberId(undefined);
      setSearchTerm('');
      setPaymentMethod('efectivo');
      setReceiptNumber('');
      setDescription('');
      setPrayerRequest('');
    }
  }, [transactionToEdit, initialType, isOpen, config]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!showMemberDropdown) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        memberContainerRef.current &&
        !memberContainerRef.current.contains(e.target as Node)
      ) {
        setShowMemberDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showMemberDropdown]);

  const selectedCategoryLabel = useMemo(
    () => getCategoryLabel(category, type, config.customCategories),
    [category, type, config.customCategories]
  );

  const isDenominationalExpense =
    type === 'expense' && isDenominationalContributionCategory(category, selectedCategoryLabel);

  // Auto-select 5% mode if user picked a custom 5% category (e.g., "Aporte 5% Circuito" / "Aporte 5% Palabra de Vida")
  useEffect(() => {
    if (!isOpen || transactionToEdit || !isDenominationalExpense) return;
    const lower = `${category} ${selectedCategoryLabel}`.toLowerCase();
    if (lower.includes('5%')) {
      setDenomSplitMode(lower.includes('circuito') ? 'half_5_circuito' : 'half_5_mision');
    } else {
      setDenomSplitMode('full_config');
    }
    setAllowManualDenomOverride(false);
  }, [category, selectedCategoryLabel, isDenominationalExpense, isOpen, transactionToEdit]);

  const effectiveDenomPercentage = useMemo(() => {
    if (denomSplitMode === 'half_5_circuito' || denomSplitMode === 'half_5_mision') {
      return 5;
    }
    return config.tithePercentageToDenomination || 10;
  }, [denomSplitMode, config.tithePercentageToDenomination]);

  const monthKey = (date || getLocalDateString()).slice(0, 7);

  const denomSummary = useMemo(() => {
    if (!isDenominationalExpense) return null;
    return calculateDenominationalContributionForMonth(
      transactions,
      monthKey,
      effectiveDenomPercentage,
      {
        excludeTransactionId: transactionToEdit?.id,
        categoryId: category,
        categoryLabelLookup: (id) => getCategoryLabel(id, 'expense', config.customCategories),
      }
    );
  }, [
    isDenominationalExpense,
    transactions,
    monthKey,
    effectiveDenomPercentage,
    transactionToEdit?.id,
    category,
    config.customCategories,
  ]);

  // Automatically populate amount (and suggested payee/description) for denominational percentage expenses
  useEffect(() => {
    if (!isOpen || !isDenominationalExpense || !denomSummary || allowManualDenomOverride) return;
    const autoValue = denomSummary.pendingAmount;
    setAmountInput(autoValue > 0 ? String(autoValue) : '0');

    if (!transactionToEdit) {
      if (denomSplitMode === 'half_5_circuito') {
        setMemberOrPayee(config.district || 'Circuito Denominacional');
        setDescription(`Aporte automático 5% Circuito (${monthKey})`);
      } else if (denomSplitMode === 'half_5_mision') {
        setMemberOrPayee(config.denomination || 'Sede Nacional / Misión');
        setDescription(`Aporte automático 5% Sede Nacional / Misión (${monthKey})`);
      } else {
        setMemberOrPayee(config.denomination || 'Sede Nacional Denominacional');
        setDescription(
          `Aporte automático ${effectiveDenomPercentage}% Sede Denominacional (${monthKey})`
        );
      }
    }
  }, [
    isOpen,
    isDenominationalExpense,
    denomSummary,
    allowManualDenomOverride,
    denomSplitMode,
    monthKey,
    effectiveDenomPercentage,
    config.denomination,
    config.district,
    transactionToEdit,
  ]);

  const nextConsecutivePreview = useMemo(
    () => getNextConsecutiveReceiptNumber(transactions, type),
    [transactions, type]
  );

  if (!isOpen) return null;

  const currentCategories = getActiveCategories(
    config,
    type,
    transactionToEdit?.type === type ? transactionToEdit.category : undefined
  );
  const quickAmounts = [20000, 50000, 100000, 200000, 500000];
  const parsedAmount = Number(amountInput);
  const isAmountLocked = isDenominationalExpense && !allowManualDenomOverride;
  const periodLocked =
    isDateInClosedPeriod(date, config.closedPeriodUntil) ||
    (transactionToEdit ? isDateInClosedPeriod(transactionToEdit.date, config.closedPeriodUntil) : false);
  const willBePending = !transactionToEdit && !canAdministerTreasury(session);

  const filteredMembers = filterMembersForAutocomplete(members, searchTerm, 8);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (periodLocked) {
      setFormError(
        `El período contable está cerrado hasta ${config.closedPeriodUntil}. No se pueden registrar ni editar movimientos en esa fecha.`
      );
      return;
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError(
        isAmountLocked
          ? `No hay saldo pendiente por aportar para el período ${monthKey} (base de diezmos y ofrendas en $0 o ya pagado).`
          : 'Ingresa un monto válido mayor a cero.'
      );
      return;
    }

    if (!date) {
      setFormError('Selecciona una fecha válida para el movimiento.');
      return;
    }

    try {
      setIsSubmitting(true);
      const cleanPrayer = type === 'income' ? prayerRequest.trim().slice(0, 500) : '';
      const newTx: Transaction = {
        id: transactionToEdit?.id || `tx-${Date.now()}`,
        type,
        category,
        amount: parsedAmount,
        date,
        serviceName:
          type === 'income'
            ? serviceName
            : transactionToEdit?.serviceName || 'Gasto Operativo',
        memberOrPayee:
          memberOrPayee.trim() ||
          (type === 'income' ? 'Alfolí / Anónimo' : 'Proveedor de Servicios'),
        ...(type === 'income' && selectedMemberId ? { memberId: selectedMemberId } : {}),
        paymentMethod,
        receiptNumber:
          receiptNumber.trim() ||
          transactionToEdit?.receiptNumber ||
          getNextConsecutiveReceiptNumber(transactions, type),
        description:
          description.trim() ||
          (type === 'income'
            ? 'Ingreso registrado en culto'
            : 'Salida de caja menor / banco'),
        ...(cleanPrayer ? { prayerRequest: cleanPrayer } : {}),
        recordedBy: transactionToEdit?.recordedBy || session.name,
        recordedByRole: transactionToEdit?.recordedByRole || session.role,
        recordedByUid:
          transactionToEdit?.recordedByUid ||
          session.uid ||
          session.roleId ||
          `user-${Date.now()}`,
        ...(transactionToEdit
          ? { updatedBy: session.name, updatedByUid: session.uid || '' }
          : {}),
        status:
          transactionToEdit?.status ||
          (canAdministerTreasury(session) ? 'aprobado' : 'pendiente_revision'),
        ...(transactionToEdit?.actaId ? { actaId: transactionToEdit.actaId } : {}),
        createdAt: transactionToEdit?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await onSaveTransaction(newTx);
      onClose();
    } catch (err) {
      console.error(err);
      setFormError('No se pudo guardar la transacción. Verifica tu conexión e inténtalo de nuevo.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="transaction-modal-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    >
      <div className="bg-white rounded-xl shadow-2xl max-w-xl w-full overflow-hidden border border-slate-200 text-slate-800 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                type === 'income'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {type === 'income' ? (
                <ArrowUpRight className="w-5 h-5" />
              ) : (
                <ArrowDownRight className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="transaction-modal-title"
                className="text-base font-bold flex items-center gap-2 truncate"
              >
                {transactionToEdit && <Edit3 className="w-4 h-4 text-amber-400 shrink-0" />}
                <span>
                  {transactionToEdit
                    ? type === 'income'
                      ? 'Editar Ingreso'
                      : 'Editar Egreso'
                    : type === 'income'
                    ? 'Registrar Ingreso'
                    : 'Registrar Egreso'}
                </span>
              </h2>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                Responsable: {session.name} · {session.role}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Type Switch */}
        <div className="grid grid-cols-2 gap-1 p-1.5 bg-slate-100 border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => {
              setType('income');
              setCategory(pickDefaultCategory('income'));
              setAllowManualDenomOverride(false);
              setFormError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              type === 'income'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>Ingreso (Diezmo / Ofrenda)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setType('expense');
              setCategory(pickDefaultCategory('expense'));
              setAllowManualDenomOverride(false);
              setFormError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              type === 'expense'
                ? 'bg-white text-rose-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowDownRight className="w-4 h-4" />
            <span>Egreso (Gasto / Salida)</span>
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4 text-sm">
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

          {willBePending && !periodLocked && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              Este registro quedará en estado <strong>Pendiente de Revisión</strong> hasta aprobación del Tesorero Principal o Pastor.
            </div>
          )}

          {/* Category + Date first so denominational auto-calculation is immediately clear */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Categoría *
              </label>
              <select
                id="tx-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                required
              >
                {currentCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tx-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fecha *
              </label>
              <input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                required
              />
            </div>
          </div>

          {/* Automatic Denominational Contribution Panel (10% / 5% Circuito / 5% Misión) */}
          {isDenominationalExpense && denomSummary && (
            <div className="p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                  <Calculator className="w-4 h-4 text-indigo-700 shrink-0" />
                  <span>Cálculo Automático de Aporte ({monthKey})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAllowManualDenomOverride((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
                >
                  {allowManualDenomOverride ? (
                    <>
                      <Lock className="w-3 h-3" />
                      <span>Volver a automático</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3 h-3" />
                      <span>Ajuste manual</span>
                    </>
                  )}
                </button>
              </div>

              {/* Quick Split Selector: Full Config (10%) | 5% Circuito | 5% Misión */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-white rounded-lg border border-indigo-200">
                {[
                  { id: 'full_config', label: `${config.tithePercentageToDenomination || 10}% Completo` },
                  { id: 'half_5_circuito', label: '5% Circuito' },
                  { id: 'half_5_mision', label: '5% Misión / Sede' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setDenomSplitMode(opt.id as DenomSplitMode);
                      setAllowManualDenomOverride(false);
                    }}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      denomSplitMode === opt.id
                        ? 'bg-indigo-700 text-white'
                        : 'text-slate-600 hover:bg-indigo-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-indigo-950">
                <div className="flex justify-between">
                  <span className="text-indigo-700">Base (Diezmos + Ofrendas):</span>
                  <strong className="font-mono tabular-nums">
                    {formatCurrency(denomSummary.baseTotal, config.currency)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-indigo-700">Cálculo ({denomSummary.percentage}%):</span>
                  <strong className="font-mono tabular-nums">
                    {formatCurrency(denomSummary.calculatedAmount, config.currency)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-indigo-700">Pagado en este rubro:</span>
                  <strong className="font-mono tabular-nums">
                    {formatCurrency(denomSummary.alreadyPaidSameCategory, config.currency)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-indigo-900">Pendiente automático:</span>
                  <strong className="font-mono tabular-nums text-indigo-950">
                    {formatCurrency(denomSummary.pendingAmount, config.currency)}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* Amount */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="tx-amount" className="block text-xs font-semibold text-slate-700">
                Monto ({config.currency || 'COP'}) *
              </label>
              {isAmountLocked && (
                <span className="text-[11px] font-semibold text-indigo-700 flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  Valor automático según recaudo del mes
                </span>
              )}
            </div>
            <input
              id="tx-amount"
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              readOnly={isAmountLocked}
              value={amountInput}
              onChange={(e) => {
                if (isAmountLocked) return;
                setAmountInput(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Ej: 150000"
              autoFocus={!isAmountLocked}
              required
              className={`w-full px-3.5 py-2.5 text-lg font-mono tabular-nums font-bold border rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                isAmountLocked
                  ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950 cursor-not-allowed'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
            {Number.isFinite(parsedAmount) && parsedAmount > 0 && (
              <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                Valor: {formatCurrency(parsedAmount, config.currency)}
              </p>
            )}
            {!isAmountLocked && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {quickAmounts.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setAmountInput(String(val));
                      setFormError(null);
                    }}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-mono tabular-nums text-xs font-medium transition-colors cursor-pointer"
                  >
                    +{formatCurrency(val, config.currency)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Service Name (Incomes only) */}
          {type === 'income' && (
            <div>
              <label htmlFor="tx-service" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Culto o Reunión
              </label>
              <select
                id="tx-service"
                value={serviceName}
                onChange={(e) => setServiceName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              >
                {SERVICE_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Member / Payee */}
          <div ref={memberContainerRef} className="relative">
            <label htmlFor="tx-member" className="block text-xs font-semibold text-slate-700 mb-1.5">
              {type === 'income'
                ? 'Feligrés / Donante (deja vacío para Alfolí / Anónimo)'
                : 'Beneficiario o Proveedor *'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="tx-member"
                type="text"
                autoComplete="off"
                value={memberOrPayee}
                onFocus={() => {
                  if (type === 'income' && members.length > 0) setShowMemberDropdown(true);
                }}
                onChange={(e) => {
                  setMemberOrPayee(e.target.value);
                  setSelectedMemberId(undefined);
                  setSearchTerm(e.target.value);
                  if (type === 'income' && members.length > 0) setShowMemberDropdown(true);
                }}
                placeholder={
                  type === 'income'
                    ? 'Escribe el nombre o busca en membresía...'
                    : 'Ej: Empresa de Energía, Papelería Central...'
                }
                required={type === 'expense'}
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {showMemberDropdown && type === 'income' && filteredMembers.length > 0 && (
              <div
                role="listbox"
                aria-label="Sugerencias de membresía"
                className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-44 overflow-y-auto divide-y divide-slate-100"
              >
                {filteredMembers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    onClick={() => {
                      setMemberOrPayee(m.fullName);
                      setSelectedMemberId(m.id);
                      setSearchTerm(m.fullName);
                      setShowMemberDropdown(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                  >
                    <span className="font-semibold text-slate-800">{m.fullName}</span>
                    {m.documentNumber && (
                      <span className="font-mono text-slate-400">{m.documentNumber}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Payment Method + Consecutive Receipt */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-method" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Medio de Pago
              </label>
              <select
                id="tx-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              >
                <option value="efectivo">Efectivo (Caja)</option>
                <option value="transferencia">Transferencia Bancaria</option>
                <option value="consignacion">Consignación</option>
                <option value="cheque">Cheque</option>
                <option value="otro">Otro</option>
              </select>
            </div>

            <div>
              <label htmlFor="tx-receipt" className="block text-xs font-semibold text-slate-700 mb-1.5">
                {type === 'income' ? 'N° Consecutivo / Sobre' : 'N° Consecutivo / Factura'}
              </label>
              <input
                id="tx-receipt"
                type="text"
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                placeholder={`Auto consecutivo: ${nextConsecutivePreview}`}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          {/* Observations + Prayer Request (for Incomes) */}
          {type === 'income' ? (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="tx-prayer-request"
                  className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 mb-1.5"
                >
                  <HeartHandshake className="w-3.5 h-3.5 text-amber-600" />
                  <span>Petición de Oración (para Ministerio de Intercesión)</span>
                </label>
                <textarea
                  id="tx-prayer-request"
                  rows={2}
                  maxLength={500}
                  value={prayerRequest}
                  onChange={(e) => setPrayerRequest(e.target.value)}
                  placeholder="Si el sobre trae una petición de oración, escríbela aquí para exportarla al equipo de intercesión..."
                  className="w-full px-3 py-2 text-xs border border-amber-300 bg-amber-50/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                />
              </div>

              <div>
                <label htmlFor="tx-description" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Observaciones / Nota Contable
                </label>
                <input
                  id="tx-description"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ej: Diezmo quincenal, ofrenda misionera especial..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="tx-description" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Observación o Justificación
              </label>
              <textarea
                id="tx-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej: Pago de factura de energía mes actual..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
              />
            </div>
          )}

          {/* Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || periodLocked}
              className={`px-5 py-2 rounded-lg text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                type === 'income'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-rose-700 hover:bg-rose-800'
              }`}
            >
              {isSubmitting
                ? 'Guardando...'
                : transactionToEdit
                ? 'Guardar Cambios'
                : type === 'income'
                ? 'Guardar Ingreso'
                : 'Guardar Egreso'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

