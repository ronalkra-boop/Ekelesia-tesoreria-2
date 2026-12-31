import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Mail,
  Phone,
  KeyRound,
  Copy,
  MessageCircle,
  Pencil,
  Trash2,
  Search,
  CheckCircle2,
  X,
  UserCheck,
  Users,
  Eye,
  Lock,
} from 'lucide-react';
import {
  AppUserSession,
  AuthorizedUser,
  ChurchConfig,
  UserRoleId,
} from '../types/treasury';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  ROLE_ID_TO_NAME,
  canAdministerTreasury,
  isBootstrapAdminEmail,
  isValidEmailAddress,
  normalizeEmail,
} from '../utils/auditAndAuth';
import { ToastVariant } from './FeedbackUI';

interface UsersManagementViewProps {
  config: ChurchConfig;
  session: AppUserSession;
  authorizedUsers: AuthorizedUser[];
  onSaveAuthorizedUser: (user: AuthorizedUser) => Promise<void>;
  onDeleteAuthorizedUser: (user: AuthorizedUser) => void;
  onOpenChangePasswordModal: () => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

const ROLE_DESCRIPTIONS: Record<UserRoleId, string> = {
  tesorero:
    'Administración general: crea y administra usuarios, aprueba movimientos, edita/anula con auditoría y configura la tesorería.',
  pastor:
    'Administración general junto al Tesorero Principal: gestiona usuarios, supervisa balances, aprueba registros y audita actas.',
  auxiliar1:
    'Registro operativo: registra ingresos, egresos, actas de conteo y feligreses (quedan en revisión para control dual).',
  auxiliar2:
    'Registro operativo: registra ingresos, egresos, actas de conteo y feligreses (quedan en revisión para control dual).',
  revisor:
    'Auditoría en solo lectura: consulta balances, libros, conciliaciones y bitácora sin modificar registros ni ver peticiones pastorales.',
};

function formatWhatsAppDigits(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  // Default Colombian mobile prefix (10 digits starting with 3) when no country code was entered
  if (digits.length === 10 && digits.startsWith('3')) {
    return `57${digits}`;
  }
  return digits;
}

function buildInvitationMessage(user: AuthorizedUser, churchName: string): string {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://eklesia-tesoreria.vercel.app';
  const isGmail = normalizeEmail(user.email).endsWith('@gmail.com');
  const activationStep = isGmail
    ? '2. Toca "Continuar con Google" seleccionando tu correo autorizado.'
    : '2. Toca "Activar Cuenta", escribe tu correo autorizado, crea tu contraseña personal (mínimo 8 caracteres) y confirma el enlace que llegará a tu bandeja de entrada (revisa también Spam).';

  return [
    `Hola ${user.displayName}, ya quedó autorizado tu acceso a Ekklesia Tesorería (${churchName}).`,
    '',
    `Correo autorizado: ${user.email}`,
    `Rol asignado: ${user.roleName}`,
    '',
    `1. Ingresa en: ${origin}`,
    activationStep,
    '',
    'Nota: Guarda este enlace en la pantalla de inicio de tu celular para acceder más rápido.',
  ].join('\n');
}

function buildWhatsAppUrl(user: AuthorizedUser, churchName: string): string {
  const message = encodeURIComponent(buildInvitationMessage(user, churchName));
  const digits = formatWhatsAppDigits(user.phone);
  return digits ? `https://wa.me/${digits}?text=${message}` : `https://wa.me/?text=${message}`;
}

export const UsersManagementView: React.FC<UsersManagementViewProps> = ({
  config,
  session,
  authorizedUsers,
  onSaveAuthorizedUser,
  onDeleteAuthorizedUser,
  onOpenChangePasswordModal,
  onNotify,
}) => {
  const isAdmin = canAdministerTreasury(session);

  // Create / Edit User Form State
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [roleId, setRoleId] = useState<UserRoleId>('auxiliar1');
  const [isSavingUser, setIsSavingUser] = useState(false);

  // Recent created/updated user for quick onboarding invite
  const [recentInvitedUser, setRecentInvitedUser] = useState<AuthorizedUser | null>(null);

  // Search & Role filter
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admins' | 'auxiliares' | 'revisor' | 'suspended'>('all');

  const teamMembers = useMemo(
    () => authorizedUsers.filter((u) => !isBootstrapAdminEmail(u.email)),
    [authorizedUsers]
  );

  const stats = useMemo(() => {
    const activeMembers = teamMembers.filter((u) => u.active);
    const adminsCount =
      1 +
      activeMembers.filter(
        (u) => u.isAdmin || u.roleId === 'tesorero' || u.roleId === 'pastor'
      ).length;
    const auxiliaresCount = activeMembers.filter(
      (u) => u.roleId === 'auxiliar1' || u.roleId === 'auxiliar2'
    ).length;
    const revisorsCount = activeMembers.filter((u) => u.roleId === 'revisor').length;
    const suspendedCount = teamMembers.filter((u) => !u.active).length;

    return {
      totalActive: 1 + activeMembers.length,
      adminsCount,
      auxiliaresCount,
      revisorsCount,
      suspendedCount,
    };
  }, [teamMembers]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teamMembers.filter((u) => {
      if (roleFilter === 'admins' && !(u.active && (u.isAdmin || u.roleId === 'tesorero' || u.roleId === 'pastor'))) {
        return false;
      }
      if (roleFilter === 'auxiliares' && !(u.active && (u.roleId === 'auxiliar1' || u.roleId === 'auxiliar2'))) {
        return false;
      }
      if (roleFilter === 'revisor' && !(u.active && u.roleId === 'revisor')) {
        return false;
      }
      if (roleFilter === 'suspended' && u.active) {
        return false;
      }
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        u.roleName.toLowerCase().includes(q)
      );
    });
  }, [teamMembers, searchQuery, roleFilter]);

  const resetForm = () => {
    setEditingEmail(null);
    setEmail('');
    setDisplayName('');
    setPhone('');
    setRoleId('auxiliar1');
  };

  const handleStartEdit = (user: AuthorizedUser) => {
    setEditingEmail(user.email);
    setEmail(user.email);
    setDisplayName(user.displayName);
    setPhone(user.phone || '');
    setRoleId(user.roleId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    const cleanEmail = normalizeEmail(email);
    const cleanName = displayName.trim();
    const cleanPhone = phone.trim().slice(0, 40);

    if (!isValidEmailAddress(cleanEmail)) {
      onNotify('Ingresa un correo electrónico válido (Gmail, Hotmail, Outlook, Yahoo, etc.).', 'error');
      return;
    }
    if (!cleanName) {
      onNotify('Ingresa el nombre completo del integrante del equipo.', 'error');
      return;
    }
    if (isBootstrapAdminEmail(cleanEmail)) {
      onNotify(
        `${BOOTSTRAP_ADMIN_EMAIL} ya es el Administrador Principal protegido y no requiere cambios.`,
        'info'
      );
      return;
    }

    const roleName = ROLE_ID_TO_NAME[roleId];
    const grantsAdmin = roleId === 'tesorero' || roleId === 'pastor';
    const existing = authorizedUsers.find((u) => normalizeEmail(u.email) === cleanEmail);
    const now = new Date().toISOString();

    const userRecord: AuthorizedUser = {
      id: cleanEmail,
      email: cleanEmail,
      displayName: cleanName.slice(0, 120),
      phone: cleanPhone || undefined,
      roleId,
      roleName,
      isAdmin: grantsAdmin,
      active: existing ? existing.active : true,
      addedBy: existing?.addedBy || session.email || session.name,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    setIsSavingUser(true);
    try {
      await onSaveAuthorizedUser(userRecord);
      setRecentInvitedUser(userRecord);
      resetForm();
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleToggleActive = async (user: AuthorizedUser) => {
    if (!isAdmin || isBootstrapAdminEmail(user.email)) return;
    await onSaveAuthorizedUser({
      ...user,
      active: !user.active,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCopyInvitation = async (user: AuthorizedUser) => {
    const text = buildInvitationMessage(user, config.churchName);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        onNotify(`Invitación copiada para ${user.displayName}. Pégala en WhatsApp o correo.`, 'success');
      } else {
        onNotify('Tu navegador no permitió copiar automáticamente. Usa el botón de WhatsApp.', 'warning');
      }
    } catch {
      onNotify('No se pudo copiar al portapapeles. Usa el botón de WhatsApp.', 'warning');
    }
  };

  if (!isAdmin) {
    return (
      <div className="max-w-3xl bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
        <Lock className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Módulo exclusivo de Administración</h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Solo el <strong>Tesorero Principal</strong> y el <strong>Pastor</strong> pueden crear usuarios, asignar roles o suspender accesos en el sistema.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Equipo Activo</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {stats.totalActive}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Con acceso autorizado a la nube
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Administradores</span>
            <ShieldCheck className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {stats.adminsCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Tesorero Principal y Pastor
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Auxiliares Activos</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {stats.auxiliaresCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Registro con control dual
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Revisor / Suspendidos</span>
            <Eye className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {stats.revisorsCount}
            <span className="text-xs font-normal text-slate-400 mx-1">/</span>
            <span className="text-rose-700">{stats.suspendedCount}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Solo lectura · Cuentas pausadas
          </div>
        </div>
      </div>

      {/* Create / Edit Authorized User Card */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-4 h-4 text-emerald-600 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {editingEmail ? `Editar usuario: ${editingEmail}` : 'Crear y Autorizar Nuevo Usuario'}
              </h2>
              <p className="text-xs text-slate-500">
                El Tesorero Principal y el Pastor pueden registrar correos de auxiliares, pastores o revisores. Compatible con Gmail, Hotmail, Outlook y Yahoo.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenChangePasswordModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-600" />
            <span>Mi Contraseña</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <label htmlFor="usr-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Correo electrónico *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="usr-email"
                  type="email"
                  required
                  disabled={Boolean(editingEmail)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="auxiliar@gmail.com o nombre@hotmail.com"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="usr-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Nombre completo *
              </label>
              <input
                id="usr-name"
                type="text"
                required
                maxLength={120}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. María Gómez"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="usr-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                WhatsApp / Teléfono
              </label>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="usr-phone"
                  type="tel"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Opcional (ej. 3001234567)"
                  className="w-full pl-8 pr-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="usr-role" className="block text-xs font-semibold text-slate-700 mb-1">
                Rol y Permisos *
              </label>
              <select
                id="usr-role"
                value={roleId}
                onChange={(e) => setRoleId(e.target.value as UserRoleId)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
              >
                <option value="tesorero">Tesorero Principal (Admin)</option>
                <option value="pastor">Pastor / Revisor (Admin)</option>
                <option value="auxiliar1">Auxiliar 1 (Registro)</option>
                <option value="auxiliar2">Auxiliar 2 (Registro)</option>
                <option value="revisor">Revisor Fiscal (Solo Lectura)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <p className="text-[11px] text-slate-600 leading-relaxed">
              <strong className="text-slate-800">{ROLE_ID_TO_NAME[roleId]}:</strong>{' '}
              {ROLE_DESCRIPTIONS[roleId]}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {editingEmail && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancelar</span>
                </button>
              )}
              <button
                type="submit"
                disabled={isSavingUser}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>
                  {isSavingUser
                    ? 'Guardando...'
                    : editingEmail
                    ? 'Guardar Cambios'
                    : 'Crear y Autorizar Usuario'}
                </span>
              </button>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600 leading-relaxed">
            <strong>¿Cómo ingresa el usuario por primera vez?</strong> El correo queda autorizado de inmediato. Si usa <strong>Gmail</strong>, entra en 1 clic con <strong>Continuar con Google</strong>. Si usa <strong>Hotmail, Outlook u otro correo</strong>, toca <strong>Activar Cuenta</strong> en la pantalla de ingreso, crea su propia contraseña personal y confirma el enlace de verificación que recibe en su correo.
          </div>
        </form>
      </div>

      {/* Onboarding Invite Banner for Newly Created / Updated User */}
      {recentInvitedUser && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-emerald-950">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Acceso listo para {recentInvitedUser.displayName} ({recentInvitedUser.roleName})
              </p>
              <p className="text-emerald-900/85 mt-0.5">
                Comparte la invitación con instrucciones de ingreso para{' '}
                <span className="font-mono">{recentInvitedUser.email}</span>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyInvitation(recentInvitedUser)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar invitación</span>
            </button>
            <a
              href={buildWhatsAppUrl(recentInvitedUser, config.churchName)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Enviar por WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => setRecentInvitedUser(null)}
              aria-label="Cerrar aviso de invitación"
              className="p-1 rounded-md text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Role Governance Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
          <div className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-amber-600" />
            <span>Tesorero Principal y Pastor (Admin)</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Administración general compartida: crean y suspenden usuarios, aprueban registros de auxiliares, editan o anulan con motivo auditado y cierran períodos contables.
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
          <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <span>Auxiliar 1 y Auxiliar 2 (Registro)</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Registran diezmos, ofrendas, egresos y actas de conteo durante o después del culto. Sus movimientos entran en estado <em>pendiente de revisión</em> hasta ser aprobados.
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
          <div className="text-xs font-bold text-indigo-800 flex items-center gap-1.5">
            <Eye className="w-4 h-4 text-indigo-600" />
            <span>Revisor Fiscal (Solo Lectura)</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Audita el consolidado, balances, arqueos y la bitácora de auditoría sin poder crear ni modificar cifras, ni leer peticiones pastorales confidenciales.
          </p>
        </div>
      </div>

      {/* Authorized Users Directory */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Equipo Autorizado ({stats.totalActive} activos)
            </h2>
            <p className="text-xs text-slate-500">
              Solo los correos listados aquí pueden leer o registrar datos en la base de datos de {config.churchName}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar nombre o correo..."
                aria-label="Buscar usuario autorizado"
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 w-48 sm:w-56"
              />
            </div>

            <select
              aria-label="Filtrar por rol"
              value={roleFilter}
              onChange={(e) =>
                setRoleFilter(
                  e.target.value as 'all' | 'admins' | 'auxiliares' | 'revisor' | 'suspended'
                )
              }
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer"
            >
              <option value="all">Todos los roles</option>
              <option value="admins">Administradores</option>
              <option value="auxiliares">Auxiliares</option>
              <option value="revisor">Revisor Fiscal</option>
              <option value="suspended">Suspendidos</option>
            </select>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {/* Bootstrap Principal Admin Protected Row */}
          <div className="px-6 py-3.5 bg-slate-50/75 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">
                Administrador Principal (Respaldo Protegido)
              </div>
              <div className="font-mono text-slate-500 mt-0.5">{BOOTSTRAP_ADMIN_EMAIL}</div>
            </div>
            <span className="text-emerald-700 font-semibold whitespace-nowrap">
              Acceso permanente · Administrador
            </span>
          </div>

          {filteredMembers.map((user) => {
            const isCurrentSession =
              normalizeEmail(session.email) === normalizeEmail(user.email);
            return (
              <div
                key={user.email}
                className={`px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs ${
                  user.active ? 'bg-white' : 'bg-slate-50/60 opacity-80'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-slate-900 text-sm">
                      {user.displayName}
                    </span>
                    {isCurrentSession && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        (Tu sesión)
                      </span>
                    )}
                    {!user.active && (
                      <span className="text-[11px] font-semibold text-rose-700">
                        · Acceso suspendido
                      </span>
                    )}
                  </div>

                  <div className="text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-slate-700">{user.email}</span>
                    {user.phone && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{user.phone}</span>
                        </span>
                      </>
                    )}
                    <span className="text-slate-300">·</span>
                    <span className="font-semibold text-slate-800">{user.roleName}</span>
                    <span className="text-slate-300">·</span>
                    <span
                      className={
                        user.isAdmin
                          ? 'text-amber-700 font-medium'
                          : user.roleId === 'revisor'
                          ? 'text-indigo-700 font-medium'
                          : 'text-emerald-700 font-medium'
                      }
                    >
                      {user.isAdmin
                        ? 'Administrador (Edita, Aprueba y Gestiona Usuarios)'
                        : user.roleId === 'revisor'
                        ? 'Solo Lectura (Auditoría)'
                        : 'Operativo (Registra pendiente de revisión)'}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-400">
                    Autorizado por {user.addedBy}
                    {user.createdAt ? ` · ${user.createdAt.slice(0, 10)}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {user.active && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopyInvitation(user)}
                        title="Copiar mensaje de invitación con enlace e instrucciones"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                        <span>Copiar</span>
                      </button>

                      <a
                        href={buildWhatsAppUrl(user, config.churchName)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Enviar invitación por WhatsApp"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-medium whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => handleStartEdit(user)}
                    title="Editar nombre, teléfono o rol"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5 text-slate-500" />
                    <span>Editar</span>
                  </button>

                  {!isCurrentSession && (
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(user)}
                      className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer whitespace-nowrap ${
                        user.active
                          ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                          : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {user.active ? 'Suspender' : 'Reactivar'}
                    </button>
                  )}

                  {!isCurrentSession && (
                    <button
                      type="button"
                      onClick={() => onDeleteAuthorizedUser(user)}
                      aria-label={`Revocar acceso de ${user.displayName}`}
                      title="Revocar acceso permanentemente"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {filteredMembers.length === 0 && (
            <div className="px-6 py-8 text-center text-xs text-slate-500">
              {teamMembers.length === 0
                ? 'Aún no has creado otros usuarios del equipo. Usa el formulario superior para autorizar al Tesorero Principal, Pastor, Auxiliares o Revisor Fiscal.'
                : 'No se encontraron usuarios que coincidan con tu búsqueda o filtro.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
