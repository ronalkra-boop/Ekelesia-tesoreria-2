import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSandboxEnvironment, parseAppMode } from './appMode';

describe('appMode environment parsing', () => {
  it('defaults to production for null, undefined, empty, or unknown values', () => {
    assert.equal(parseAppMode(null), 'production');
    assert.equal(parseAppMode(undefined), 'production');
    assert.equal(parseAppMode(''), 'production');
    assert.equal(parseAppMode('dev'), 'production');
    assert.equal(parseAppMode('SANDBOX'), 'production');
  });

  it('activates sandbox only for exact lowercase sandbox value', () => {
    assert.equal(parseAppMode('sandbox'), 'sandbox');
    assert.equal(isSandboxEnvironment('sandbox'), true);
    assert.equal(isSandboxEnvironment('production'), false);
  });
});
