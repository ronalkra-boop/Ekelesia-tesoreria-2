import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-md z-40 rounded-lg bg-amber-950/95 border border-amber-500/40 px-3.5 py-2.5 text-amber-100 shadow-lg flex items-center gap-2.5 text-xs print:hidden"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>
        Sin conexión a internet — Modo solo lectura. Puedes consultar datos guardados; los registros financieros se habilitarán al recuperar señal.
      </span>
    </div>
  );
};
