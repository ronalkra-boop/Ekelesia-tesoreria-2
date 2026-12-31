import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeFirestoreData } from './firestoreSanitizer.ts';

test('sanitizeFirestoreData strips top-level undefined keys like actaId on new transactions', () => {
  const tx = {
    id: 'tx-123',
    type: 'income',
    category: 'diezmo',
    amount: 50000,
    date: '2026-11-22',
    actaId: undefined,
    description: '',
  };

  const cleaned = sanitizeFirestoreData(tx);
  assert.equal('actaId' in cleaned, false);
  assert.equal(cleaned.amount, 50000);
  assert.equal(cleaned.description, '');
});

test('sanitizeFirestoreData strips undefined optional member fields while preserving falsy values', () => {
  const member = {
    id: 'mem-1',
    fullName: 'María Gómez',
    documentNumber: undefined,
    phone: undefined,
    email: '',
    ministry: undefined,
    notes: undefined,
    active: false,
    count: 0,
    nullable: null,
  };

  const cleaned = sanitizeFirestoreData(member);
  assert.equal('documentNumber' in cleaned, false);
  assert.equal('phone' in cleaned, false);
  assert.equal('ministry' in cleaned, false);
  assert.equal('notes' in cleaned, false);
  assert.equal(cleaned.email, '');
  assert.equal(cleaned.active, false);
  assert.equal(cleaned.count, 0);
  assert.equal(cleaned.nullable, null);
});

test('sanitizeFirestoreData recursively strips nested undefined and NaN values', () => {
  const payload = {
    id: 'acta-1',
    bills: { '100000': 2, '50000': undefined, '20000': Number.NaN },
    tags: ['diezmo', undefined, 'culto'],
  };

  const cleaned = sanitizeFirestoreData(payload);
  assert.deepEqual(cleaned.bills, { '100000': 2 });
  assert.deepEqual(cleaned.tags, ['diezmo', 'culto']);
});

test('sanitizeFirestoreData preserves non-plain class instances such as Firestore serverTimestamp() sentinels and Dates', () => {
  class MockServerTimestampSentinel {
    readonly _methodName = 'serverTimestamp';
  }
  const sentinel = new MockServerTimestampSentinel();
  const createdDate = new Date('2026-12-04T12:00:00.000Z');

  const auditDoc = {
    id: 'audit-1',
    reason: undefined,
    serverCreatedAt: sentinel,
    exactDate: createdDate,
  };

  const cleaned = sanitizeFirestoreData(auditDoc);
  assert.equal('reason' in cleaned, false);
  assert.equal(cleaned.serverCreatedAt, sentinel);
  assert.equal(cleaned.serverCreatedAt instanceof MockServerTimestampSentinel, true);
  assert.equal(cleaned.exactDate, createdDate);
});

