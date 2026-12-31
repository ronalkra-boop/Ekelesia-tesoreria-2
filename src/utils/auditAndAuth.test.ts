import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  canAdministerTreasury,
  canApprovePendingTransaction,
  canViewPrayerRequests,
  canWriteTreasury,
  formatAuditTimestampLocal,
  formatConsecutiveNumber,
  getMaxConsecutiveNumber,
  isActiveActa,
  isActiveReconciliation,
  isActiveTransaction,
  isBootstrapAdminEmail,
  isDateInClosedPeriod,
  isReadOnlyRole,
  isValidEmailAddress,
  normalizeEmail,
  resolveAuthorizedSession,
  serializeTransactionAuditSnapshot,
} from './auditAndAuth';
import { AuthorizedUser, Transaction } from '../types/treasury';

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: overrides.id || 'tx-1',
    type: overrides.type || 'income',
    category: overrides.category || 'diezmo',
    amount: overrides.amount ?? 100000,
    date: overrides.date || '2026-04-01',
    serviceName: overrides.serviceName || 'Culto Dominical',
    memberOrPayee: overrides.memberOrPayee || 'Carlos Mendoza',
    paymentMethod: overrides.paymentMethod || 'efectivo',
    receiptNumber: overrides.receiptNumber || 'ING-0001',
    description: overrides.description || '',
    recordedBy: 'Tesorero',
    recordedByRole: 'Tesorero Principal',
    recordedByUid: overrides.recordedByUid ?? 'uid-1',
    status: overrides.status || 'aprobado',
    createdAt: '2026-04-01T10:00:00.000Z',
  };
}

describe('auditAndAuth RBAC and email normalization', () => {
  it('normalizes and validates emails including Hotmail, Outlook, and Gmail', () => {
    assert.equal(normalizeEmail('  Ronalkra@GMAIL.com '), 'ronalkra@gmail.com');
    assert.equal(isBootstrapAdminEmail('RONALKRA@gmail.com'), true);
    assert.equal(isBootstrapAdminEmail('otro@hotmail.com'), false);
    assert.equal(isValidEmailAddress('tesoreria@hotmail.com'), true);
    assert.equal(isValidEmailAddress('auxiliar@outlook.es'), true);
    assert.equal(isValidEmailAddress('not-an-email'), false);
  });

  it('grants bootstrap admin session to ronalkra@gmail.com even before authorizedUsers doc exists', () => {
    const session = resolveAuthorizedSession(
      { uid: 'uid-admin', email: BOOTSTRAP_ADMIN_EMAIL.toUpperCase(), displayName: 'Pastor Admin' },
      null
    );
    assert.ok(session);
    assert.equal(session.isAdmin, true);
    assert.equal(canAdministerTreasury(session), true);
  });

  it('denies unauthorized or deactivated users', () => {
    const stranger = resolveAuthorizedSession(
      { uid: 'uid-x', email: 'desconocido@hotmail.com' },
      null
    );
    assert.equal(stranger, null);

    const inactiveDoc: AuthorizedUser = {
      id: 'exaux@hotmail.com',
      email: 'exaux@hotmail.com',
      displayName: 'Ex Auxiliar',
      roleId: 'auxiliar1',
      roleName: 'Auxiliar 1',
      isAdmin: false,
      active: false,
      addedBy: BOOTSTRAP_ADMIN_EMAIL,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const revoked = resolveAuthorizedSession(
      { uid: 'uid-revoked', email: 'exaux@hotmail.com' },
      inactiveDoc
    );
    assert.equal(revoked, null);
  });

  it('enforces non-admin restriction for auxiliaries while granting admin to tesorero/pastor', () => {
    const auxDoc: AuthorizedUser = {
      id: 'aux1@hotmail.com',
      email: 'aux1@hotmail.com',
      displayName: 'Ana Gómez',
      roleId: 'auxiliar1',
      roleName: 'Auxiliar 1',
      isAdmin: false,
      active: true,
      addedBy: BOOTSTRAP_ADMIN_EMAIL,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const auxSession = resolveAuthorizedSession(
      { uid: 'uid-aux', email: 'aux1@hotmail.com' },
      auxDoc
    );
    assert.ok(auxSession);
    assert.equal(auxSession.isAdmin, false);
    assert.equal(canAdministerTreasury(auxSession), false);

    const treasDoc: AuthorizedUser = {
      ...auxDoc,
      id: 'tesorero@hotmail.com',
      email: 'tesorero@hotmail.com',
      roleId: 'tesorero',
      roleName: 'Tesorero Principal',
      isAdmin: true,
    };
    const treasSession = resolveAuthorizedSession(
      { uid: 'uid-t', email: 'tesorero@hotmail.com' },
      treasDoc
    );
    assert.ok(treasSession);
    assert.equal(canAdministerTreasury(treasSession), true);
  });
});

describe('soft-void filtering and consecutive numbering preservation', () => {
  it('excludes voided transactions and actas from active calculations', () => {
    assert.equal(isActiveTransaction(makeTx({ status: 'aprobado' })), true);
    assert.equal(isActiveTransaction(makeTx({ status: 'pendiente_revision' })), true);
    assert.equal(isActiveTransaction(makeTx({ status: 'anulado' })), false);

    assert.equal(isActiveActa({ status: 'activa' }), true);
    assert.equal(isActiveActa({ status: undefined }), true);
    assert.equal(isActiveActa({ status: 'anulada' }), false);
  });

  it('preserves voided consecutive numbers so they are never recycled', () => {
    const txs = [
      makeTx({ id: '1', type: 'income', receiptNumber: 'ING-0004', status: 'aprobado' }),
      makeTx({ id: '2', type: 'income', receiptNumber: 'ING-0005', status: 'anulado' }),
      makeTx({ id: '3', type: 'expense', receiptNumber: '10001', status: 'aprobado' }),
    ];
    assert.equal(getMaxConsecutiveNumber(txs, 'income'), 5);
    assert.equal(formatConsecutiveNumber('income', 6), 'ING-0006');
    assert.equal(getMaxConsecutiveNumber(txs, 'expense'), 0);
    assert.equal(formatConsecutiveNumber('expense', 1), 'EGR-0001');
  });

  it('serializes compact audit snapshot cleanly', () => {
    const snap = serializeTransactionAuditSnapshot(makeTx({ amount: 250000, receiptNumber: 'ING-0010' }));
    assert.ok(snap.includes('250000'));
    assert.ok(snap.includes('ING-0010'));
  });
});

describe('read-only revisor role, period closing, soft-void reconciliations, and transfer numbering', () => {
  it('enforces read-only privileges for Revisor Fiscal even if isAdmin is mistakenly true on doc', () => {
    const revisorDoc: AuthorizedUser = {
      id: 'revisor@church.org',
      email: 'revisor@church.org',
      displayName: 'Revisor Externo',
      roleId: 'revisor',
      roleName: 'Revisor Fiscal (Solo Lectura)',
      isAdmin: true,
      active: true,
      addedBy: BOOTSTRAP_ADMIN_EMAIL,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const session = resolveAuthorizedSession(
      { uid: 'uid-rev', email: 'revisor@church.org' },
      revisorDoc
    );
    assert.ok(session);
    assert.equal(session.isAdmin, false);
    assert.equal(isReadOnlyRole(session), true);
    assert.equal(canWriteTreasury(session), false);
    assert.equal(canAdministerTreasury(session), false);
  });

  it('evaluates closed accounting period cutoffs inclusively', () => {
    assert.equal(isDateInClosedPeriod('2026-03-31', '2026-03-31'), true);
    assert.equal(isDateInClosedPeriod('2026-02-15', '2026-03-31'), true);
    assert.equal(isDateInClosedPeriod('2026-04-01', '2026-03-31'), false);
    assert.equal(isDateInClosedPeriod('2026-03-15', ''), false);
  });

  it('tracks active vs voided reconciliations and formats TRL transfer consecutives', () => {
    assert.equal(isActiveReconciliation({ recordStatus: 'activa' }), true);
    assert.equal(isActiveReconciliation({ recordStatus: undefined }), true);
    assert.equal(isActiveReconciliation({ recordStatus: 'anulada' }), false);

    assert.equal(formatConsecutiveNumber('transfer', 1), 'TRL-0001');
    const txs = [
      makeTx({ id: 't1', type: 'transfer', receiptNumber: 'TRL-0002', status: 'aprobado' }),
      makeTx({ id: 't2', type: 'transfer', receiptNumber: 'TRL-0003', status: 'anulado' }),
    ];
    assert.equal(getMaxConsecutiveNumber(txs, 'transfer'), 3);
  });

  it('enforces strict dual control on pending approvals and hides pastoral prayers from read-only revisors', () => {
    const adminA = resolveAuthorizedSession(
      { uid: 'uid-admin-a', email: BOOTSTRAP_ADMIN_EMAIL, displayName: 'Admin A' },
      null
    );
    const adminB = resolveAuthorizedSession(
      { uid: 'uid-admin-b', email: 'pastor@church.org', displayName: 'Pastor B' },
      {
        id: 'pastor@church.org',
        email: 'pastor@church.org',
        displayName: 'Pastor B',
        roleId: 'pastor',
        roleName: 'Pastor / Revisor',
        isAdmin: true,
        active: true,
        addedBy: BOOTSTRAP_ADMIN_EMAIL,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      }
    );
    const revisor = resolveAuthorizedSession(
      { uid: 'uid-rev', email: 'revisor@church.org', displayName: 'Revisor' },
      {
        id: 'revisor@church.org',
        email: 'revisor@church.org',
        displayName: 'Revisor',
        roleId: 'revisor',
        roleName: 'Revisor Fiscal (Solo Lectura)',
        isAdmin: false,
        active: true,
        addedBy: BOOTSTRAP_ADMIN_EMAIL,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      }
    );

    const pendingByAdminA = makeTx({
      status: 'pendiente_revision',
      recordedByUid: 'uid-admin-a',
    });
    const pendingByAux = makeTx({
      status: 'pendiente_revision',
      recordedByUid: 'uid-aux-1',
    });
    const alreadyApproved = makeTx({
      status: 'aprobado',
      recordedByUid: 'uid-aux-1',
    });

    // Strict dual control: Admin A cannot self-approve, Admin B can
    assert.equal(canApprovePendingTransaction(adminA, pendingByAdminA), false);
    assert.equal(canApprovePendingTransaction(adminB, pendingByAdminA), true);
    assert.equal(canApprovePendingTransaction(adminA, pendingByAux), true);
    assert.equal(canApprovePendingTransaction(adminA, alreadyApproved), false);
    assert.equal(canApprovePendingTransaction(revisor, pendingByAux), false);

    // Pastoral prayer privacy: Revisor Fiscal cannot view sensitive prayer text
    assert.equal(canViewPrayerRequests(revisor), false);
    assert.equal(canViewPrayerRequests(adminA), true);
    assert.equal(canViewPrayerRequests(adminB), true);
  });

  it('formats UTC audit timestamps into local timezone including midnight edge cases', () => {
    // 2026-12-31 00:26:55 UTC is 2026-12-30 19:26:55 in Colombia (UTC-5)
    assert.equal(
      formatAuditTimestampLocal('2026-12-31T00:26:55.000Z', 'America/Bogota'),
      '2026-12-30 19:26:55'
    );
    // 2026-12-31 05:00:00 UTC is 2026-12-31 00:00:00 (not 24:00:00) in Colombia
    assert.equal(
      formatAuditTimestampLocal('2026-12-31T05:00:00.000Z', 'America/Bogota'),
      '2026-12-31 00:00:00'
    );
    // Graceful fallbacks for empty/invalid inputs
    assert.equal(formatAuditTimestampLocal(''), '—');
    assert.equal(formatAuditTimestampLocal(null), '—');
    assert.equal(formatAuditTimestampLocal('not-a-date'), 'not-a-date');
  });
});


