import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RECOVERY_COOLDOWN_MS,
  RECOVERY_STORAGE_KEY,
  StorageLike,
  resetPwaServiceWorkersAndCaches,
  shouldAttemptAutoRecovery,
} from './bootRecovery';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('shouldAttemptAutoRecovery', () => {
  it('permits recovery on first failure and blocks repeated attempts within cooldown window', () => {
    const storage = createMemoryStorage();
    const t0 = 1_700_000_000_000;

    assert.equal(shouldAttemptAutoRecovery(storage, t0), true);
    assert.equal(storage.getItem(RECOVERY_STORAGE_KEY), String(t0));

    // Immediate retry (e.g., 2 seconds later) must be blocked to prevent infinite reload loops
    assert.equal(shouldAttemptAutoRecovery(storage, t0 + 2_000), false);
    assert.equal(shouldAttemptAutoRecovery(storage, t0 + DEFAULT_RECOVERY_COOLDOWN_MS - 1), false);

    // Once cooldown expires, recovery is allowed again
    assert.equal(shouldAttemptAutoRecovery(storage, t0 + DEFAULT_RECOVERY_COOLDOWN_MS), true);
  });

  it('handles missing or throwing storage gracefully without crashing', () => {
    assert.equal(shouldAttemptAutoRecovery(null, Date.now()), false);
    const brokenStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    assert.equal(shouldAttemptAutoRecovery(brokenStorage, Date.now()), false);
  });
});

describe('resetPwaServiceWorkersAndCaches', () => {
  it('resolves cleanly in non-browser Node environment without throwing', async () => {
    await assert.doesNotReject(async () => {
      await resetPwaServiceWorkersAndCaches();
    });
  });
});
