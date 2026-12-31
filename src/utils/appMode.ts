export type AppEnvironmentMode = 'production' | 'sandbox';

export const APP_MODE_STORAGE_KEY = 'ekklesia_app_mode_v1';

/**
 * Strictly parses a stored mode string. Always defaults to 'production'
 * so fresh sessions never accidentally record real church funds in test mode.
 */
export function parseAppMode(raw: string | null | undefined): AppEnvironmentMode {
  return raw === 'sandbox' ? 'sandbox' : 'production';
}

export function isSandboxEnvironment(mode: AppEnvironmentMode): boolean {
  return mode === 'sandbox';
}

export function getSavedAppMode(): AppEnvironmentMode {
  try {
    if (typeof window === 'undefined') return 'production';
    return parseAppMode(window.sessionStorage.getItem(APP_MODE_STORAGE_KEY));
  } catch {
    return 'production';
  }
}

export function setSavedAppMode(mode: AppEnvironmentMode): void {
  try {
    if (typeof window === 'undefined') return;
    if (mode === 'sandbox') {
      window.sessionStorage.setItem(APP_MODE_STORAGE_KEY, 'sandbox');
    } else {
      window.sessionStorage.removeItem(APP_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
