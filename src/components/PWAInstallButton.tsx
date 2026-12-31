import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Smartphone,
  Share2,
  PlusSquare,
  CheckCircle2,
  X,
  Download,
  MoreVertical,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export type PWAInstallVariant = 'compact' | 'compact-light' | 'button' | 'fullWidth';

interface PWAInstallButtonProps {
  compact?: boolean;
  variant?: PWAInstallVariant;
  label?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  variant,
  label,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showModal, setShowModal] = useState(false);

  const resolvedVariant: PWAInstallVariant = variant ?? (compact ? 'compact' : 'button');

  useEffect(() => {
    if (!showModal) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowModal(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showModal]);

  if (isInstalled) {
    if (resolvedVariant === 'compact' || resolvedVariant === 'compact-light') return null;
    if (resolvedVariant === 'fullWidth') return null;
    return (
      <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>App Instalada</span>
      </div>
    );
  }

  const handleButtonClick = async () => {
    if (isInstallable) {
      const installed = await install();
      if (!installed) setShowModal(true);
    } else {
      setShowModal(true);
    }
  };

  const buttonClasses: Record<PWAInstallVariant, string> = {
    compact:
      'p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0',
    'compact-light':
      'inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0',
    button:
      'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white transition-colors cursor-pointer whitespace-nowrap',
    fullWidth:
      'w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
  };

  const buttonLabel =
    label ??
    (resolvedVariant === 'compact-light'
      ? 'Instalar'
      : resolvedVariant === 'fullWidth'
      ? isInstallable
        ? 'Instalar App Ahora'
        : 'Instalar App en Celular'
      : 'Instalar App');

  const isIconOnly = resolvedVariant === 'compact';

  const androidCard = (
    <div
      key="android"
      className={`p-3.5 rounded-lg border ${
        isAndroid
          ? 'bg-emerald-950/40 border-emerald-500/40'
          : 'bg-slate-800/80 border-slate-700'
      }`}
    >
      <div className="font-semibold text-emerald-400 mb-2 flex items-center justify-between gap-2">
        <span>Android (Google Chrome)</span>
        {isAndroid && (
          <span className="text-[11px] font-medium text-emerald-300">Tu dispositivo</span>
        )}
      </div>
      <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
        <li>
          Abre este enlace directamente en <strong>Google Chrome</strong> (si lo abriste desde
          WhatsApp, toca ⋮ y elige &ldquo;Abrir en Chrome&rdquo;).
        </li>
        <li>
          Toca el menú de 3 puntos{' '}
          <MoreVertical className="w-3.5 h-3.5 inline text-emerald-400" /> en la esquina superior
          derecha.
        </li>
        <li>
          Toca <strong>&ldquo;Instalar aplicación&rdquo;</strong> o{' '}
          <strong>&ldquo;Agregar a pantalla principal&rdquo;</strong> y confirma.
        </li>
      </ol>
    </div>
  );

  const iosCard = (
    <div
      key="ios"
      className={`p-3.5 rounded-lg border ${
        isIOS ? 'bg-sky-950/40 border-sky-500/40' : 'bg-slate-800/80 border-slate-700'
      }`}
    >
      <div className="font-semibold text-sky-400 mb-2 flex items-center justify-between gap-2">
        <span>iPhone / iPad (Safari)</span>
        {isIOS && <span className="text-[11px] font-medium text-sky-300">Tu dispositivo</span>}
      </div>
      <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
        <li>Abre el enlace en el navegador Safari.</li>
        <li>
          Toca el botón <strong>Compartir</strong>{' '}
          <Share2 className="w-3.5 h-3.5 inline mx-0.5 text-sky-400" /> en la barra inferior.
        </li>
        <li>
          Elige <strong>&ldquo;Agregar a inicio&rdquo;</strong>{' '}
          <PlusSquare className="w-3.5 h-3.5 inline mx-0.5 text-sky-400" /> y toca{' '}
          <strong>&ldquo;Agregar&rdquo;</strong>.
        </li>
      </ol>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={handleButtonClick}
        aria-label="Instalar Ekklesia como aplicación en tu celular"
        title="Instalar en celular o escritorio"
        className={buttonClasses[resolvedVariant]}
      >
        {isInstallable ? (
          <Download className="w-4 h-4 shrink-0" />
        ) : (
          <Smartphone className="w-4 h-4 shrink-0" />
        )}
        {!isIconOnly && <span>{buttonLabel}</span>}
      </button>

      {showModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-modal-title"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4 overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowModal(false);
            }}
          >
            <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 p-6 shadow-2xl text-slate-100 relative my-auto">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Cerrar instrucciones de instalación"
                className="absolute top-4 right-4 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-4 pr-6">
                <div className="w-10 h-10 rounded-lg bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="pwa-modal-title" className="text-base font-bold text-white">
                    Instalar Ekklesia en tu Celular
                  </h3>
                  <p className="text-xs text-slate-400">
                    Funciona como app nativa con ícono propio y acceso sin conexión
                  </p>
                </div>
              </div>

              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setShowModal(false);
                  }}
                  className="w-full mb-4 flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 py-2.5 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Instalar aplicación automáticamente</span>
                </button>
              )}

              <div className="space-y-3 my-4 text-xs">
                {isIOS ? (
                  <>
                    {iosCard}
                    {androidCard}
                  </>
                ) : (
                  <>
                    {androidCard}
                    {iosCard}
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="w-full rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
