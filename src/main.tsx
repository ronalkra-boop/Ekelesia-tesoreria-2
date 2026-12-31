import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import {
  RECOVERY_STORAGE_KEY,
  SW_RELOAD_COOLDOWN_MS,
  SW_RELOAD_STORAGE_KEY,
  resetPwaServiceWorkersAndCaches,
  shouldAttemptAutoRecovery,
} from './utils/bootRecovery';

declare global {
  interface Window {
    __EKKLESIA_APP_MOUNTED__?: boolean;
  }
}

if (typeof window !== 'undefined') {
  // Clean up any cache-busting recovery query param from the address bar once booted
  try {
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.has('_r')) {
      currentUrl.searchParams.delete('_r');
      window.history.replaceState({}, '', currentUrl.toString());
    }
  } catch {
    // Ignore URL/history API errors
  }

  // Handle stale dynamic chunk errors after a fresh Vercel deployment
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    if (shouldAttemptAutoRecovery(window.sessionStorage, Date.now(), RECOVERY_STORAGE_KEY)) {
      resetPwaServiceWorkersAndCaches().finally(() => {
        window.location.reload();
      });
    }
  });

  // Reload once (with cooldown guard) when a newly activated Service Worker takes control
  // Never wipe Cache Storage manually here—Workbox manages precache cleanup safely on activate
  if ('serviceWorker' in navigator) {
    let hasReloaded = false;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || hasReloaded) return;
      if (
        !shouldAttemptAutoRecovery(
          window.sessionStorage,
          Date.now(),
          SW_RELOAD_STORAGE_KEY,
          SW_RELOAD_COOLDOWN_MS
        )
      ) {
        return;
      }
      hasReloaded = true;
      const attemptSafeReload = () => {
        if (document.querySelector('[role="dialog"]')) {
          window.setTimeout(attemptSafeReload, 3000);
          return;
        }
        window.location.reload();
      };
      attemptSafeReload();
    });
  }
}

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;

    registration.update().catch(() => {});

    // Check for updates every 15 minutes and whenever the app returns to foreground
    window.setInterval(() => {
      registration.update().catch(() => {});
    }, 15 * 60 * 1000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        registration.update().catch(() => {});
      }
    });
  },
});

const rootEl = document.getElementById('root');
if (rootEl) {
  window.__EKKLESIA_APP_MOUNTED__ = true;
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
}
