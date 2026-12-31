import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Users,
  Search,
  UserPlus,
  FileSpreadsheet,
  Pencil,
  Trash2,
  Award,
  Printer,
  X,
  Save,
} from 'lucide-react';
import { Member, Transaction, ChurchConfig } from '../types/treasury';
import { ChurchMoneyLogo } from './ChurchMoneyLogo';
import { ImportMembersModal } from './ImportMembersModal';
import { ToastVariant } from './FeedbackUI';
import {
  calculateMemberGivingStats,
  formatCurrency,
} from '../utils/treasuryCalculations';
import { isActiveTransaction } from '../utils/auditAndAuth';

interface MembersViewProps {
  members: Member[];
  transactions: Transaction[];
  config: ChurchConfig;
  canAdmin?: boolean;
  canWrite?: boolean;
  onSaveMember: (member: Member) => Promise<void>;
  onImportMembers: (members: Member[]) => Promise<void>;
  onDeleteMember: (member: Member) => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

export const MembersView: React.FC<MembersViewProps> = ({
  members,
  transactions,
  config,
  canAdmin = true,
  canWrite = true,
  onSaveMember,
  onImportMembers,
  onDeleteMember,
  onNotify,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [certificateMember, setCertificateMember] = useState<Member | null>(null);
  const [certificateYear, setCertificateYear] = useState<number | 'all'>(() =>
    new Date().getFullYear()
  );

  // Form fields
  const [fullName, setFullName] = useState('');
  const [documentNumber, setDocumentNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [ministry, setMinistry] = useState('');
  const [active, setActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const currency = config.currency || 'COP';
  const formatMoney = (val: number) => formatCurrency(val, currency);

  const statsByMemberId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateMemberGivingStats>>();
    for (const m of members) {
      map.set(m.id, calculateMemberGivingStats(m.fullName, transactions, { memberId: m.id }));
    }
    return map;
  }, [members, transactions]);

  const availableCertificateYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    for (const tx of transactions) {
      if (!isActiveTransaction(tx) || tx.type !== 'income') continue;
      const y = Number((tx.date || '').slice(0, 4));
      if (Number.isFinite(y) && y >= 2000 && y <= 2100) {
        years.add(y);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [transactions]);

  useEffect(() => {
    if (!certificateMember) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCertificateMember(null);
    };
    const cleanupPrint = () => {
      document.body.classList.remove('printing-modal');
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('afterprint', cleanupPrint);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('afterprint', cleanupPrint);
      cleanupPrint();
    };
  }, [certificateMember]);

  const handlePrintCertificate = () => {
    document.body.classList.add('printing-modal');
    window.print();
    window.setTimeout(() => {
      document.body.classList.remove('printing-modal');
    }, 600);
  };

  const filteredMembers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter === 'active' && !m.active) return false;
      if (statusFilter === 'inactive' && m.active) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        (m.documentNumber || '').toLowerCase().includes(q) ||
        (m.ministry || '').toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q)
      );
    });
  }, [members, searchTerm, statusFilter]);

  const activeCount = useMemo(() => members.filter((m) => m.active).length, [members]);
  const totalCertifiedGiving = useMemo(
    () =>
      Array.from(statsByMemberId.values()).reduce((sum, s) => sum + s.total, 0),
    [statsByMemberId]
  );

  const openCreateModal = () => {
    setEditingMember(null);
    setFullName('');
    setDocumentNumber('');
    setPhone('');
    setEmail('');
    setMinistry('');
    setActive(true);
    setIsFormModalOpen(true);
  };

  const openEditModal = (member: Member) => {
    setEditingMember(member);
    setFullName(member.fullName);
    setDocumentNumber(member.documentNumber || '');
    setPhone(member.phone || '');
    setEmail(member.email || '');
    setMinistry(member.ministry || '');
    setActive(member.active);
    setIsFormModalOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    if (!cleanName) return;

    setIsSubmitting(true);
    try {
      const payload: Member = {
        id: editingMember?.id || `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fullName: cleanName,
        documentNumber: documentNumber.trim(),
        phone: phone.trim(),
        email: email.trim(),
        ministry: ministry.trim(),
        active,
        ...(editingMember?.notes ? { notes: editingMember.notes } : {}),
        createdAt: editingMember?.createdAt || new Date().toISOString(),
      };
      await onSaveMember(payload);
      setIsFormModalOpen(false);
      setEditingMember(null);
    } catch {
      // App.tsx notifies the user on cloud save error
    } finally {
      setIsSubmitting(false);
    }
  };

  const openCertificateModal = (member: Member) => {
    const currentYear = new Date().getFullYear();
    const currentYearStats = calculateMemberGivingStats(member.fullName, transactions, {
      memberId: member.id,
      year: currentYear,
    });
    setCertificateYear(currentYearStats.count > 0 ? currentYear : 'all');
    setCertificateMember(member);
  };

  const certificateStats = certificateMember
    ? calculateMemberGivingStats(certificateMember.fullName, transactions, {
        memberId: certificateMember.id,
        year: certificateYear,
      })
    : null;

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 print:hidden">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-semibold text-slate-500">Feligreses Registrados</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {members.length}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            <span className="font-mono tabular-nums font-semibold text-emerald-700">
              {activeCount}
            </span>{' '}
            activos ·{' '}
            <span className="font-mono tabular-nums">{members.length - activeCount}</span> inactivos
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-semibold text-slate-500">Aportes Identificados</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {formatMoney(totalCertifiedGiving)}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Diezmos y ofrendas vinculados a miembros del directorio
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500">Gestión del Directorio</span>
            <p className="text-xs text-slate-500 mt-1">
              Añade feligreses manualmente o importa tu listado desde Excel.
            </p>
          </div>
          {canWrite ? (
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Nuevo Feligrés</span>
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>Importar Excel</span>
              </button>
            </div>
          ) : (
            <p className="text-xs font-medium text-slate-400 mt-3">
              Modo consulta (solo lectura)
            </p>
          )}
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden print:hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Buscar feligrés por nombre, cédula o ministerio"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nombre, documento, teléfono o ministerio..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
            {(
              [
                ['all', 'Todos'],
                ['active', 'Activos'],
                ['inactive', 'Inactivos'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Feligrés</th>
                <th className="py-3 px-4">Documento</th>
                <th className="py-3 px-4">Contacto y Ministerio</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Aportes Registrados</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredMembers.map((member) => {
                const stats = statsByMemberId.get(member.id) || {
                  total: 0,
                  tithes: 0,
                  offerings: 0,
                  count: 0,
                  lastDate: null,
                };
                return (
                  <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 text-sm">{member.fullName}</div>
                      {stats.lastDate && (
                        <div className="text-xs text-slate-500">
                          Último aporte:{' '}
                          <span className="font-mono tabular-nums">{stats.lastDate}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {member.documentNumber || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="font-medium text-slate-800">
                        {member.ministry || 'Congregación General'}
                      </div>
                      <div className="text-slate-500">
                        {[member.phone, member.email].filter(Boolean).join(' · ') || 'Sin contacto'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          member.active ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {member.active ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums font-bold text-slate-900">
                        {formatMoney(stats.total)}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {stats.count} {stats.count === 1 ? 'aporte' : 'aportes'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openCertificateModal(member)}
                          aria-label={`Generar constancia de aportes de ${member.fullName}`}
                          className="p-2 rounded-lg text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                          title="Certificado de aportes"
                        >
                          <Award className="w-4 h-4" />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEditModal(member)}
                            aria-label={`Editar feligrés ${member.fullName}`}
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Editar"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {canAdmin && (
                          <button
                            type="button"
                            onClick={() => onDeleteMember(member)}
                            aria-label={`Eliminar feligrés ${member.fullName}`}
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredMembers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">
                      {members.length === 0
                        ? 'Aún no hay feligreses registrados'
                        : 'Ningún feligrés coincide con la búsqueda'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {members.length === 0
                        ? 'Registra un miembro manualmente o importa tu directorio desde una hoja de Excel.'
                        : 'Prueba otro término de búsqueda o cambia el filtro de estado.'}
                    </p>
                    {members.length === 0 && canWrite && (
                      <div className="mt-4 flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={openCreateModal}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Registrar Primer Feligrés</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowImportModal(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Importar Excel</span>
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Member Modal */}
      {isFormModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-form-title"
          className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 id="member-form-title" className="text-base font-bold">
                {editingMember ? 'Editar Feligrés' : 'Registrar Nuevo Feligrés'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormModalOpen(false)}
                aria-label="Cerrar formulario de feligrés"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-6 space-y-4 text-sm">
              <div>
                <label
                  htmlFor="mem-fullname"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Nombre Completo *
                </label>
                <input
                  id="mem-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ej: Carlos Eduardo Gómez"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="mem-doc"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Cédula / Documento
                  </label>
                  <input
                    id="mem-doc"
                    type="text"
                    value={documentNumber}
                    onChange={(e) => setDocumentNumber(e.target.value)}
                    placeholder="Ej: 1098765432"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="mem-ministry"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Ministerio o Área
                  </label>
                  <input
                    id="mem-ministry"
                    type="text"
                    value={ministry}
                    onChange={(e) => setMinistry(e.target.value)}
                    placeholder="Ej: Alabanza, Ujieres..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="mem-phone"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Teléfono
                  </label>
                  <input
                    id="mem-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="310 123 4567"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="mem-email"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Correo Electrónico
                  </label>
                  <input
                    id="mem-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="mem-status"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Estado de Membresía
                </label>
                <select
                  id="mem-status"
                  value={active ? 'active' : 'inactive'}
                  onChange={(e) => setActive(e.target.value === 'active')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="active">Activo en la congregación</option>
                  <option value="inactive">Inactivo / Trasladado</option>
                </select>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !fullName.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? 'Guardando...' : 'Guardar Feligrés'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Certificate Modal */}
      {certificateMember &&
        certificateStats &&
        createPortal(
          <div
            data-print-modal-root="true"
            role="dialog"
            aria-modal="true"
            aria-labelledby="certificate-modal-title"
            className="fixed inset-0 z-[75] overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 print:bg-white print:p-0 print:block"
          >
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xl max-w-xl w-full overflow-hidden print:shadow-none print:border-0 print:max-w-none">
              <div className="print:hidden px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                <span id="certificate-modal-title" className="text-xs font-semibold text-slate-200">
                  Constancia Informativa Interna de Aportes
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                    <span>Año fiscal:</span>
                    <select
                      aria-label="Año fiscal de la constancia"
                      value={certificateYear}
                      onChange={(e) =>
                        setCertificateYear(
                          e.target.value === 'all' ? 'all' : Number(e.target.value)
                        )
                      }
                      className="px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-white text-xs font-mono cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      <option value="all">Histórico (Todos)</option>
                      {availableCertificateYears.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={handlePrintCertificate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCertificateMember(null)}
                    aria-label="Cerrar constancia"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-8 space-y-6 text-slate-800 text-xs print:p-2">
                <div className="text-center border-b border-slate-200 pb-4">
                  <div className="flex items-center justify-center gap-2.5 mb-1.5">
                    <ChurchMoneyLogo size="sm" variant="badge" logoUrl={config.logoUrl} />
                    <h2 className="text-lg font-extrabold text-slate-900">{config.churchName}</h2>
                  </div>
                  <p className="text-slate-500">
                    {config.denomination}
                    {config.district ? ` · ${config.district}` : ''}
                  </p>
                  <div className="mt-3 text-xs font-bold text-slate-800 tracking-wide">
                    CONSTANCIA INFORMATIVA DE APORTES VOLUNTARIOS Y DIEZMOS
                    {certificateYear !== 'all' ? ` — AÑO FISCAL ${certificateYear}` : ''}
                  </div>
                </div>

                <div className="space-y-3 leading-relaxed text-justify">
                  <p>
                    El suscrito Pastor Titular y el Tesorero Principal de la congregación{' '}
                    <strong>{config.churchName}</strong>, perteneciente a la{' '}
                    <strong>{config.denomination}</strong>:
                  </p>
                  <p className="font-bold text-center text-sm py-1">HACEN CONSTAR:</p>
                  <p>
                    Que el hermano(a) <strong>{certificateMember.fullName}</strong>, identificado(a)
                    con documento de identidad{' '}
                    <strong className="font-mono">
                      N° {certificateMember.documentNumber || 'S/N'}
                    </strong>
                    , figura en los registros de tesorería de esta congregación como miembro
                    aportante.
                  </p>
                  <p>
                    {certificateYear === 'all'
                      ? 'En los libros contables vigentes constan aportes voluntarios acumulados'
                      : `Durante el año fiscal ${certificateYear} constan en los libros contables aportes voluntarios`}{' '}
                    por concepto de diezmos ({formatMoney(certificateStats.tithes)}) y ofrendas (
                    {formatMoney(certificateStats.offerings)}) por un valor total de:
                  </p>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center my-3">
                    <span className="text-slate-500 block text-xs">
                      {certificateYear === 'all'
                        ? 'Valor total histórico registrado'
                        : `Valor total registrado · Año fiscal ${certificateYear}`}
                    </span>
                    <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatMoney(certificateStats.total)}
                    </div>
                    <span className="text-[11px] text-slate-500 block mt-1">
                      Moneda oficial: {config.currency} · {certificateStats.count} movimientos activos
                    </span>
                  </div>

                  <p>
                    Se expide la presente constancia informativa a solicitud del interesado(a) el{' '}
                    <strong>
                      {new Date().toLocaleDateString('es-CO', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </strong>
                    .
                  </p>

                  <div className="p-3 rounded-lg bg-amber-50/80 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
                    <strong>Nota aclaratoria:</strong> Este documento es una constancia informativa interna de tesorería eclesiástica basada en el libro contable filtrado del período indicado. No constituye certificado tributario ni reemplaza certificaciones con efectos fiscales (DIAN) sin revisión formal de contador público o revisoría fiscal.
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-200 grid grid-cols-2 gap-8 text-center text-xs">
                  <div>
                    <div className="border-b border-slate-400 h-10 mb-1.5" />
                    <strong className="block text-slate-900">{config.pastorName}</strong>
                    <span className="text-[11px] text-slate-500">Pastor Titular</span>
                  </div>
                  <div>
                    <div className="border-b border-slate-400 h-10 mb-1.5" />
                    <strong className="block text-slate-900">{config.tesoreroName}</strong>
                    <span className="text-[11px] text-slate-500">Tesorero Principal</span>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Excel Batch Import Modal */}
      <ImportMembersModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        existingMembers={members}
        onImportMembers={onImportMembers}
      />
    </div>
  );
};
