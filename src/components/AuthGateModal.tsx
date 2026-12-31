import React, { useState } from 'react';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  UserPlus,
  KeyRound,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  LogOut,
  ArrowLeft,
  FlaskConical,
} from 'lucide-react';
import {
  User,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithPopup,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase/config';
import { ChurchMoneyLogo } from './ChurchMoneyLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { isValidEmailAddress, normalizeEmail } from '../utils/auditAndAuth';

type AuthMode = 'login' | 'register' | 'reset';

interface AuthGateModalProps {
  firebaseUser: User | null;
  authState: 'loading' | 'unauthenticated' | 'needs_verification' | 'unauthorized';
  onCheckVerification: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onEnterSandbox?: () => void;
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos. Si es tu primera vez, usa "Activar Cuenta".';
    case 'auth/email-already-in-use':
      return 'Este correo ya tiene una cuenta activa. Inicia sesión con tu contraseña o usa "¿Olvidaste tu contraseña?".';
    case 'auth/weak-password':
      return 'La contraseña es demasiado débil. Usa al menos 8 caracteres combinando letras y números.';
    case 'auth/invalid-email':
      return 'El formato del correo electrónico no es válido.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos seguidos. Espera unos minutos antes de intentar nuevamente.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de Google antes de completar el acceso.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes o ingresa con tu correo y contraseña.';
    case 'auth/network-request-failed':
      return 'No hay conexión a internet para verificar tus credenciales.';
    default:
      return 'No se pudo completar el acceso. Verifica tus datos e inténtalo de nuevo.';
  }
}

export const AuthGateModal: React.FC<AuthGateModalProps> = ({
  firebaseUser,
  authState,
  onCheckVerification,
  onSignOut,
  onEnterSandbox,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg('');
    setInfoMsg('');
    setPassword('');
    setConfirmPassword('');
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanEmail = normalizeEmail(email);
    if (!isValidEmailAddress(cleanEmail)) {
      setErrorMsg('Ingresa un correo electrónico válido (Hotmail, Outlook, Gmail, Yahoo, etc.).');
      return;
    }

    if (mode === 'reset') {
      setIsSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfoMsg(
          `Si existe una cuenta asociada a ${cleanEmail}, recibirás un enlace de recuperación en tu correo (revisa también Correo no deseado / Spam).`
        );
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'register') {
      if (password.length < 8) {
        setErrorMsg('La contraseña debe tener al menos 8 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Las contraseñas no coinciden.');
        return;
      }

      setIsSubmitting(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await sendEmailVerification(cred.user);
        setInfoMsg(
          'Cuenta creada. Te enviamos un enlace de verificación a tu correo para activar el ingreso seguro.'
        );
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Login mode
    if (!password) {
      setErrorMsg('Ingresa tu contraseña.');
      return;
    }

    setIsSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setIsSubmitting(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setErrorMsg('');
    setInfoMsg('');
    setIsSubmitting(true);
    try {
      await sendEmailVerification(firebaseUser);
      setInfoMsg(
        `Nuevo enlace enviado a ${firebaseUser.email}. Abre tu bandeja de entrada (o carpeta de Spam) y haz clic en el enlace.`
      );
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyReload = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setIsSubmitting(true);
    try {
      await onCheckVerification();
    } catch {
      setErrorMsg('Aún no detectamos la verificación del correo. Abre el enlace enviado y vuelve a intentar.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authState === 'loading') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-8 text-center space-y-4">
          <div className="flex justify-center">
            <ChurchMoneyLogo size="md" variant="badge" />
          </div>
          <h1 className="text-base font-bold text-slate-900">Ekklesia Tesorería</h1>
          <p className="text-xs text-slate-500">Verificando credenciales de seguridad...</p>
          <div className="w-8 h-8 border-2 border-slate-200 border-t-amber-600 rounded-full animate-spin mx-auto" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
        {/* Institutional Header */}
        <div className="bg-slate-900 px-6 py-6 text-white text-center space-y-2">
          <div className="flex justify-center">
            <ChurchMoneyLogo size="md" variant="badge" />
          </div>
          <h1 className="text-lg font-bold tracking-tight">Ekklesia Tesorería</h1>
          <p className="text-xs text-slate-400">
            Acceso protegido para el equipo de tesorería y auditoría
          </p>
        </div>

        {/* STATE 1: EMAIL VERIFICATION GATE */}
        {authState === 'needs_verification' && firebaseUser && (
          <div className="p-6 space-y-4">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
              <Mail className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-sm text-amber-950">Verifica tu correo electrónico</p>
                <p className="mt-1">
                  Para proteger la información financiera de la iglesia, necesitamos confirmar que{' '}
                  <strong className="font-mono break-all">{firebaseUser.email}</strong> te pertenece.
                </p>
              </div>
            </div>

            <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-5">
              <li>Abre tu bandeja de entrada (Hotmail, Outlook, Gmail u otro) y revisa Spam.</li>
              <li>Haz clic en el enlace de verificación enviado por Ekklesia Tesorería.</li>
              <li>Regresa a esta ventana y presiona <strong>&quot;Ya verifiqué mi correo&quot;</strong>.</li>
            </ol>

            {errorMsg && (
              <div role="alert" className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleVerifyReload}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isSubmitting ? 'animate-spin' : ''}`} />
                <span>Ya verifiqué mi correo</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleResendVerification}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Reenviar enlace de verificación
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className="w-full flex items-center justify-center gap-1.5 py-2 text-xs text-slate-500 hover:text-rose-700 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Usar otro correo electrónico</span>
              </button>
            </div>
          </div>
        )}

        {/* STATE 2: VERIFIED BUT NOT IN AUTHORIZED TEAM ALLOWLIST */}
        {authState === 'unauthorized' && firebaseUser && (
          <div className="p-6 space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs leading-relaxed">
              <ShieldCheck className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-sm text-rose-950">Cuenta pendiente de autorización</p>
                <p className="mt-1">
                  El correo <strong className="font-mono break-all">{firebaseUser.email}</strong> inició sesión correctamente, pero aún no está habilitado en el equipo de tesorería.
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Solicita al Tesorero Principal o al Pastor que registre tu correo en{' '}
              <strong>Usuarios y Accesos</strong> y asigne tu rol. Luego vuelve a presionar el botón de comprobación.
            </p>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleVerifyReload}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isSubmitting ? 'animate-spin' : ''}`} />
                <span>Comprobar autorización de nuevo</span>
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Cerrar sesión e ingresar con otro correo</span>
              </button>
            </div>
          </div>
        )}

        {/* STATE 3: UNAUTHENTICATED — OFFICIAL EMAIL/PASSWORD & GOOGLE LOGIN */}
        {authState === 'unauthenticated' && (
          <div className="p-6 space-y-5">
            {mode !== 'reset' ? (
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Iniciar Sesión</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Activar Cuenta</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver a Iniciar Sesión</span>
              </button>
            )}

            <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Correo electrónico (Hotmail, Outlook, Gmail, etc.)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@hotmail.com"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-900"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                      Contraseña
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-xs font-medium text-amber-700 hover:text-amber-800 cursor-pointer"
                      >
                        ¿Olvidaste tu contraseña?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        mode === 'register' ? 'Mínimo 8 caracteres' : 'Ingresa tu contraseña'
                      }
                      className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Confirmar contraseña
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite tu contraseña"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-900"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Usa el mismo correo autorizado por el administrador de tu iglesia.
                  </p>
                </div>
              )}

              {errorMsg && (
                <div role="alert" className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {mode === 'login' && <LogIn className="w-4 h-4 text-amber-400" />}
                {mode === 'register' && <UserPlus className="w-4 h-4 text-amber-400" />}
                {mode === 'reset' && <Mail className="w-4 h-4 text-amber-400" />}
                <span>
                  {isSubmitting
                    ? 'Procesando...'
                    : mode === 'login'
                    ? 'Ingresar a Tesorería'
                    : mode === 'register'
                    ? 'Crear Contraseña y Verificar Correo'
                    : 'Enviar Enlace de Recuperación'}
                </span>
              </button>
            </form>

            {mode !== 'reset' && (
              <>
                <div className="relative flex items-center">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="px-3 text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    o acceso rápido
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleGoogleSignIn}
                  className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  <span>Continuar con Google</span>
                </button>
              </>
            )}

            {onEnterSandbox && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <div className="flex items-start gap-2.5 text-xs text-amber-950">
                  <FlaskConical className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="leading-snug">
                    <strong>¿Quieres practicar o probar cambios?</strong> Explora un entorno aislado con datos ficticios sin afectar la contabilidad real.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onEnterSandbox}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  <span>Entrar en Modo Prueba (Sandbox)</span>
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">
                Conexión cifrada · Roles protegidos
              </span>
              <PWAInstallButton variant="compact-light" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
