import React, { useState, useEffect } from 'react';

const DEFAULT_APP_LOGO = '/pwa-512x512.png';
const LEGACY_CHURCH_LOGO = '/assets/aistudio/logo_CDD5_45ac2aa5.png';
const APP_ICON_PATHS = new Set([
  '/pwa-512x512.png',
  '/pwa-192x192.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/logo.jpg',
]);

interface ChurchMoneyLogoProps {
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  withBorder?: boolean;
  variant?: 'badge' | 'full' | 'emblem';
  logoUrl?: string;
  alt?: string;
}

export const ChurchMoneyLogo: React.FC<ChurchMoneyLogoProps> = ({
  className = '',
  size = 'md',
  withBorder = true,
  variant = 'badge',
  logoUrl = DEFAULT_APP_LOGO,
  alt = 'Ekklesia Tesorería',
}) => {
  const resolvedLogoUrl =
    !logoUrl || logoUrl.trim() === '' || logoUrl === LEGACY_CHURCH_LOGO
      ? DEFAULT_APP_LOGO
      : logoUrl;

  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [resolvedLogoUrl]);

  const sizeMap: Record<NonNullable<ChurchMoneyLogoProps['size']>, string> = {
    xs: 'w-7 h-7',
    sm: 'w-9 h-9',
    md: 'w-12 h-12',
    lg: 'w-16 h-16',
    xl: 'w-20 h-20',
  };

  const currentSize = sizeMap[size] || sizeMap.md;
  const activeSrc = hasError ? DEFAULT_APP_LOGO : resolvedLogoUrl;
  const isOfficialAppIcon = APP_ICON_PATHS.has(activeSrc);

  if (variant === 'emblem') {
    return (
      <div
        className={`${currentSize} rounded-xl overflow-hidden bg-slate-950 flex items-center justify-center shrink-0 ${
          withBorder ? 'border border-amber-500/35' : ''
        } ${className}`}
        title="Ekklesia Tesorería"
      >
        <img
          src={DEFAULT_APP_LOGO}
          alt={alt}
          className="w-full h-full object-cover select-none"
          loading="eager"
        />
      </div>
    );
  }

  return (
    <div
      className={`${currentSize} rounded-xl overflow-hidden flex items-center justify-center shrink-0 ${
        isOfficialAppIcon
          ? `bg-slate-950 ${withBorder ? 'border border-amber-500/35' : ''}`
          : `bg-white p-1 ${withBorder ? 'border border-slate-200' : ''}`
      } ${className}`}
    >
      <img
        src={activeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => {
          if (!hasError) setHasError(true);
        }}
        className={`w-full h-full select-none ${
          isOfficialAppIcon ? 'object-cover' : 'object-contain'
        }`}
        loading="eager"
      />
    </div>
  );
};
