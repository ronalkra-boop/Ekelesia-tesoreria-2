import React, { useState } from 'react';
import {
  LayoutDashboard,
  ArrowUpRight,
  ArrowDownRight,
  Calculator,
  Users,
  BarChart3,
  BookOpen,
  Settings,
  Download,
  KeyRound,
  LogOut,
  Menu,
  X,
  Plus,
  BellRing,
  Target,
  BookText,
  Scale,
  Eye,
  UserCog,
  FlaskConical,
  ShieldCheck,
  RotateCcw,
  Smartphone,
} from 'lucide-react';
import { ChurchConfig, AppUserSession, UserRoleId } from '../types/treasury';
import { ChurchMoneyLogo } from './ChurchMoneyLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { canAdministerTreasury } from '../utils/auditAndAuth';
import { AppEnvironmentMode } from '../utils/appMode';

export type NavTabId =
  | 'dashboard'
  | 'incomes'
  | 'expenses'
  | 'ledger'
  | 'obligations'
  | 'budget'
  | 'actas'
  | 'reconciliation'
  | 'members'
  | 'report'
  | 'manual'
  | 'users'
  | 'settings';

interface NavItem {
  id: NavTabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tablero General', shortLabel: 'Tablero', icon: LayoutDashboard },
  { id: 'incomes', label: 'Ingresos', shortLabel: 'Ingresos', icon: ArrowUpRight },
  { id: 'expenses', label: 'Egresos', shortLabel: 'Egresos', icon: ArrowDownRight },
  { id: 'ledger', label: 'Consolidado Contable', shortLabel: 'Consolidado', icon: BookText },
  { id: 'obligations', label: 'Obligaciones', shortLabel: 'Obligaciones', icon: BellRing },
  { id: 'budget', label: 'Presupuesto', shortLabel: 'Presupuesto', icon: Target },
  { id: 'actas', label: 'Actas de Conteo', shortLabel: 'Actas', icon: Calculator },
  { id: 'reconciliation', label: 'Arqueo y Conciliación', shortLabel: 'Conciliación', icon: Scale },
  { id: 'members', label: 'Membresía', shortLabel: 'Miembros', icon: Users },
  { id: 'report', label: 'Informes y Balances', shortLabel: 'Informes', icon: BarChart3 },
  { id: 'manual', label: 'Manual de Uso', shortLabel: 'Manual', icon: BookOpen },
  { id: 'users', label: 'Usuarios y Accesos', shortLabel: 'Usuarios', icon: UserCog, adminOnly: true },
  { id: 'settings', label: 'Configuración', shortLabel: 'Ajustes', icon: Settings, adminOnly: true },
];

const TAB_TITLES: Record<NavTabId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Tablero General',
    subtitle: 'Resumen financiero y movimientos recientes',
  },
  incomes: {
    title: 'Libro de Ingresos',
    subtitle: 'Diezmos, ofrendas, ingreso múltiple y peticiones de oración',
  },
  expenses: {
    title: 'Libro de Egresos',
    subtitle: 'Gastos operativos, aportes automáticos y comprobantes',
  },
  ledger: {
    title: 'Consolidado Contable',
    subtitle: 'Libro diario unificado con saldos corridos de caja y bancos',
  },
  obligations: {
    title: 'Obligaciones y Alarmas',
    subtitle: 'Pagos fijos mensuales, recordatorios y alertas sonoras',
  },
  budget: {
    title: 'Presupuesto Anual',
    subtitle: 'Presupuesto anual, meta mensual y ejecución en tiempo real',
  },
  actas: {
    title: 'Actas de Conteo',
    subtitle: 'Arqueo de cultos verificado por auxiliares y tesorería',
  },
  reconciliation: {
    title: 'Arqueo y Conciliación',
    subtitle: 'Auditoría fiscal de efectivo en caja y extracto bancario',
  },
  members: {
    title: 'Membresía y Constancias',
    subtitle: 'Directorio de feligreses e historial de aportes',
  },
  report: {
    title: 'Informes y Balances',
    subtitle: 'Análisis por fechas y exportación denominacional',
  },
  manual: {
    title: 'Manual de Uso',
    subtitle: 'Guía operativa y descarga en formato PDF',
  },
  users: {
    title: 'Usuarios y Accesos',
    subtitle: 'Administración de Tesorero Principal, Pastor, Auxiliares y Revisor Fiscal',
  },
  settings: {
    title: 'Configuración Institucional',
    subtitle: 'Datos de la iglesia, categorías, cierre de período y auditoría',
  },
};

interface AppShellProps {
  config: ChurchConfig;
  session: AppUserSession;
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  onOpenIncomeModal: () => void;
  onOpenExpenseModal: () => void;
  onOpenCashCountModal: () => void;
  onExportExcel: () => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  obligationsAlertCount?: number;
  pendingReviewCount?: number;
  canWrite?: boolean;
  isReadOnlyRevisor?: boolean;
  appMode?: AppEnvironmentMode;
  sandboxRoleId?: UserRoleId;
  onSwitchAppMode?: (mode: AppEnvironmentMode) => void;
  onChangeSandboxRole?: (roleId: UserRoleId) => void;
  onResetSandbox?: () => void;
  quickModeActive?: boolean;
  onEnterQuickMode?: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  config,
  session,
  activeTab,
  onSelectTab,
  onOpenIncomeModal,
  onOpenExpenseModal,
  onOpenCashCountModal,
  onExportExcel,
  onOpenChangePassword,
  onLogout,
  obligationsAlertCount = 0,
  pendingReviewCount = 0,
  canWrite = true,
  isReadOnlyRevisor = false,
  appMode = 'production',
  sandboxRoleId = 'tesorero',
  onSwitchAppMode,
  onChangeSandboxRole,
  onResetSandbox,
  quickModeActive = false,
  onEnterQuickMode,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isSandbox = appMode === 'sandbox';
  const canAccessAdmin = canAdministerTreasury(session);
  const showModeSwitcher = Boolean(onSwitchAppMode && (isSandbox || canAccessAdmin));
  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.adminOnly || canAccessAdmin || (isReadOnlyRevisor && item.id === 'settings')
  );
  const currentMeta =
    activeTab === 'settings' && isReadOnlyRevisor
      ? {
          title: 'Bitácora de Auditoría',
          subtitle: 'Consulta inalterable para Revisor Fiscal (Solo Lectura)',
        }
      : TAB_TITLES[activeTab] || TAB_TITLES.dashboard;

  const handleNavClick = (id: NavTabId) => {
    onSelectTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      {!quickModeActive && (
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-slate-900 text-slate-100 border-r border-slate-800 print:hidden z-30">
        {/* Brand */}
        <div className="px-5 py-5 border-b border-slate-800/90 space-y-3">
          <div className="flex items-center gap-3">
            <ChurchMoneyLogo
              size="sm"
              variant="badge"
              logoUrl={config.logoUrl}
              alt={config.churchName}
              className="w-10 h-10 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-bold text-sm text-white truncate leading-tight">
                {config.churchName}
              </div>
              <div className="text-xs text-slate-400 truncate mt-0.5">
                {isSandbox ? 'Entorno de Pruebas' : 'Tesorería Eclesiástica'}
              </div>
            </div>
          </div>

          {showModeSwitcher && onSwitchAppMode && (
            <div
              role="group"
              aria-label="Selector de entorno"
              className="grid grid-cols-2 p-1 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px] font-bold"
            >
              <button
                type="button"
                aria-pressed={!isSandbox}
                onClick={() => onSwitchAppMode('production')}
                className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded-md transition-colors cursor-pointer ${
                  !isSandbox
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3 h-3 shrink-0" />
                <span>Producción</span>
              </button>
              <button
                type="button"
                aria-pressed={isSandbox}
                onClick={() => onSwitchAppMode('sandbox')}
                className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded-md transition-colors cursor-pointer ${
                  isSandbox
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <FlaskConical className="w-3 h-3 shrink-0" />
                <span>Prueba</span>
              </button>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav aria-label="Navegación principal" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-amber-500/15 text-amber-300 font-semibold'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-amber-400' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">
                  {item.id === 'settings' && isReadOnlyRevisor ? 'Auditoría' : item.label}
                </span>
                {item.id === 'obligations' && obligationsAlertCount > 0 && (
                  <span
                    className="ml-auto font-mono tabular-nums text-xs font-bold text-amber-400"
                    aria-label={`${obligationsAlertCount} alertas activas`}
                  >
                    {obligationsAlertCount}
                  </span>
                )}
                {item.id === 'incomes' && canAccessAdmin && pendingReviewCount > 0 && (
                  <span
                    className="ml-auto font-mono tabular-nums text-xs font-bold text-amber-300"
                    title={`${pendingReviewCount} movimiento(s) pendientes de revisión`}
                    aria-label={`${pendingReviewCount} pendientes de revisión`}
                  >
                    {pendingReviewCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Utility Actions + Session Footer */}
        <div className="p-4 border-t border-slate-800/90 space-y-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportExcel}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Exportar Excel</span>
            </button>
            <PWAInstallButton variant="compact" />
          </div>

          <div className="pt-3 border-t border-slate-800/80">
            <div className="min-w-0 mb-2.5">
              <div className="text-sm font-semibold text-white truncate">{session.name}</div>
              <div className="text-xs text-slate-400 truncate">{session.role}</div>
              {session.email && (
                <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                  {session.email}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {isSandbox ? (
                <button
                  type="button"
                  onClick={() => onSwitchAppMode?.('production')}
                  className="col-span-2 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-emerald-600/20 border border-emerald-500/30 hover:bg-emerald-600/30 text-emerald-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Ir a Producción</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onOpenChangePassword}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Clave</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-200 hover:text-rose-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>Salir</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </aside>
      )}

      {/* Mobile Slide-Over Navigation Drawer */}
      {!quickModeActive && mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden print:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-slate-900 text-slate-100 flex flex-col h-full shadow-2xl z-10">
            <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ChurchMoneyLogo size="xs" variant="badge" logoUrl={config.logoUrl} />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{config.churchName}</div>
                  <div className="text-xs text-slate-400 truncate">{config.denomination}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {showModeSwitcher && onSwitchAppMode && (
              <div className="px-3 pt-3">
                <div
                  role="group"
                  aria-label="Selector de entorno móvil"
                  className="grid grid-cols-2 p-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-bold"
                >
                  <button
                    type="button"
                    aria-pressed={!isSandbox}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onSwitchAppMode('production');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-md transition-colors cursor-pointer ${
                      !isSandbox
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Producción</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={isSandbox}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onSwitchAppMode('sandbox');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-md transition-colors cursor-pointer ${
                      isSandbox
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                    <span>Prueba</span>
                  </button>
                </div>
              </div>
            )}

            <nav aria-label="Navegación móvil" className="flex-1 p-3 space-y-1 overflow-y-auto">
              {onEnterQuickMode && !isReadOnlyRevisor && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onEnterQuickMode();
                  }}
                  className="w-full mb-2 flex items-center gap-3 px-3 py-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-slate-100 text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Smartphone className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>Ir a Modo Rápido</span>
                </button>
              )}
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-amber-500/15 text-amber-300 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>
                      {item.id === 'settings' && isReadOnlyRevisor ? 'Auditoría' : item.label}
                    </span>
                    {item.id === 'obligations' && obligationsAlertCount > 0 && (
                      <span
                        className="ml-auto font-mono tabular-nums text-xs font-bold text-amber-400"
                        aria-label={`${obligationsAlertCount} alertas activas`}
                      >
                        {obligationsAlertCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-slate-800 space-y-3">
              {canWrite && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenCashCountModal();
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-indigo-600/20 border border-indigo-500/30 text-indigo-200 text-xs font-semibold cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>Nuevo Arqueo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenExpenseModal();
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-rose-600/20 border border-rose-500/30 text-rose-200 text-xs font-semibold cursor-pointer"
                  >
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    <span>Registrar Egreso</span>
                  </button>
                </div>
              )}
              <div className="text-xs text-slate-400">
                <div className="font-semibold text-white text-sm">{session.name}</div>
                <div>{session.role}</div>
                {session.email && (
                  <div className="text-[11px] font-mono text-slate-500 truncate">{session.email}</div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {isSandbox ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onSwitchAppMode?.('production');
                    }}
                    className="col-span-2 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-600/20 border border-emerald-500/30 text-emerald-200 text-xs font-semibold cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Ir a Producción</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenChangePassword();
                      }}
                      className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                      <span>Cambiar Clave</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onLogout();
                      }}
                      className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-slate-800 text-rose-300 text-xs font-medium cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Cerrar Sesión</span>
                    </button>
                  </>
                )}
              </div>
              <PWAInstallButton variant="fullWidth" />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onExportExcel();
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar Excel Oficial</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className={`flex-1 flex flex-col min-w-0 ${quickModeActive ? '' : 'lg:pl-64'}`}>
        {/* Sandbox / Test Environment Banner */}
        {isSandbox && (
          <div
            role="status"
            aria-label="Entorno de modo prueba activo"
            className="print:hidden bg-amber-500 text-slate-950 border-b border-amber-600/30"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 text-amber-300 font-bold tracking-wide uppercase text-[10px] shrink-0">
                    <FlaskConical className="w-3 h-3" />
                    Modo Prueba
                  </span>
                  <span className="font-medium truncate hidden md:inline">
                    Datos ficticios aislados — los cambios no afectan la contabilidad real.
                  </span>
                </div>

                {onSwitchAppMode && (
                  <button
                    type="button"
                    onClick={() => onSwitchAppMode('production')}
                    className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-950 hover:bg-slate-800 text-emerald-300 font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>Producción</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {onChangeSandboxRole && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold flex-1 sm:flex-initial min-w-0">
                    <span className="hidden lg:inline">Rol:</span>
                    <select
                      aria-label="Cambiar rol de prueba"
                      value={sandboxRoleId}
                      onChange={(e) => onChangeSandboxRole(e.target.value as UserRoleId)}
                      className="w-full sm:w-auto px-2 py-1 rounded-md bg-white/95 border border-amber-700/30 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900"
                    >
                      <option value="tesorero">Tesorero Principal</option>
                      <option value="auxiliar1">Auxiliar 1</option>
                      <option value="pastor">Pastor / Revisor</option>
                      <option value="revisor">Revisor Fiscal (Lectura)</option>
                    </select>
                  </label>
                )}

                {onResetSandbox && (
                  <button
                    type="button"
                    onClick={onResetSandbox}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600/25 hover:bg-amber-600/40 border border-slate-950/20 text-slate-950 font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reiniciar</span>
                  </button>
                )}

                {onSwitchAppMode && (
                  <button
                    type="button"
                    onClick={() => onSwitchAppMode('production')}
                    className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-950 hover:bg-slate-800 text-emerald-300 font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>Producción</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Contextual Single-Row Top Bar */}
        {!quickModeActive && (
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 print:hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            {/* Left: Mobile Menu Button + Breadcrumb/Title */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú de navegación"
                className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate leading-tight">
                  {currentMeta.title}
                </h1>
                <p className="hidden sm:block text-xs text-slate-500 truncate">
                  {currentMeta.subtitle} · {config.denomination}
                </p>
              </div>
            </div>

            {/* Right: Focused Quick Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {canWrite ? (
                <>
                  <button
                    type="button"
                    onClick={onOpenCashCountModal}
                    className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Nuevo Arqueo</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenExpenseModal}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    <span>Egreso</span>
                  </button>
                  <div className="lg:hidden">
                    <PWAInstallButton variant="compact-light" />
                  </div>
                  <button
                    type="button"
                    onClick={onOpenIncomeModal}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="sm:hidden">Ingreso</span>
                    <span className="hidden sm:inline">Nuevo Ingreso</span>
                  </button>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-semibold whitespace-nowrap">
                  <Eye className="w-3.5 h-3.5" />
                  <span>Solo lectura</span>
                </span>
              )}
            </div>
          </div>
        </header>
        )}

        {/* Main Viewport */}
        <main
          className={
            quickModeActive
              ? 'flex-1 w-full px-4 py-4'
              : 'flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6'
          }
        >
          {children}
        </main>

        {/* Quiet Footer */}
        {!quickModeActive && (
        <footer className="print:hidden border-t border-slate-200 bg-white py-4 mt-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-2">
            <div>
              <strong className="text-slate-700 font-semibold">{config.churchName}</strong>
              <span aria-hidden="true"> · </span>
              <span>{config.denomination}</span>
              {config.district ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{config.district}</span>
                </>
              ) : null}
            </div>
            <div>Formato compatible con informes denominacionales y arqueo multi-usuario</div>
          </div>
        </footer>
        )}
      </div>
    </div>
  );
};
