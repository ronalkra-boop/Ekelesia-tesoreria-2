export const RECOVERY_STORAGE_KEY = 'ekklesia_boot_recovery_ts';
export const SW_RELOAD_STORAGE_KEY = 'ekklesia_sw_reload_ts';
export const DEFAULT_RECOVERY_COOLDOWN_MS = 30_000;
export const SW_RELOAD_COOLDOWN_MS = 15_000;

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

/**
 * Pure guard that allows at most one automatic recovery reload within cooldownMs,
 * preventing infinite reload loops if the device is offline or a server is down.
 */
export function shouldAttemptAutoRecovery(
  storage: StorageLike | null | undefined,
  nowMs: number,
  key: string = RECOVERY_STORAGE_KEY,
  cooldownMs: number = DEFAULT_RECOVERY_COOLDOWN_MS
): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(key);
    const lastAttempt = raw ? Number(raw) : 0;
    if (Number.isFinite(lastAttempt) && lastAttempt > 0 && nowMs - lastAttempt < cooldownMs) {
      return false;
    }
    storage.setItem(key, String(nowMs));
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely unregisters all Service Workers and deletes Cache Storage entries
 * without touching user data stored in Firestore.
 */
export async function resetPwaServiceWorkersAndCaches(): Promise<void> {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
    } catch {
      // Ignore unregister errors in restricted contexts
    }
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name).catch(() => false)));
    } catch {
      // Ignore cache deletion errors in private browsing modes
    }
  }
}
