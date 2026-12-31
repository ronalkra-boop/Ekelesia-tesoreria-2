import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_SCHEMA_VERSION,
  buildBackupFilename,
  buildBackupPayload,
  computeBackupHealth,
  getLastBackupStorageKey,
  sanitizeFilenameSegment,
} from './backupExport';
import type { AppUserSession, ChurchConfig } from '../types/treasury';

const sampleConfig: ChurchConfig = {
  churchName: 'Iglesia Casa de Dios — Sede Centro',
  denomination: 'Asambleas de Dios',
  district: 'Distrito Central',
  pastorName: 'Carlos Ruiz',
  tesoreroName: 'Ana Gómez',
  auxiliar1Name: 'Luis Pérez',
  auxiliar2Name: 'María Díaz',
  currency: 'COP',
  tithePercentageToDenomination: 10,
  initialCashBalance: 0,
  initialBankBalance: 0,
  openingBalancesDate: '2026-01-01',
  closedPeriodUntil: '',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const sampleSession: AppUserSession = {
  uid: 'u1',
  name: 'Ana Gómez',
  role: 'Tesorero Principal',
  email: 'admin@iglesia.org',
  roleId: 'tesorero',
  isAdmin: true,
};

describe('backupExport helpers', () => {
  it('separates last-backup storage keys between production and sandbox', () => {
    assert.notEqual(
      getLastBackupStorageKey('production'),
      getLastBackupStorageKey('sandbox')
    );
  });

  it('sanitizes church names and builds clear dated filenames', () => {
    assert.equal(sanitizeFilenameSegment('Iglesia Acción & Vida!'), 'Iglesia_Accion_Vida');
    assert.equal(sanitizeFilenameSegment(''), 'Iglesia');
    const fixedDate = new Date(2026, 11, 30, 14, 0, 0);
    assert.equal(
      buildBackupFilename('Iglesia Casa de Dios', 'production', fixedDate),
      'Respaldo_Ekklesia_Iglesia_Casa_de_Dios_PROD_2026-12-30.json'
    );
    assert.equal(
      buildBackupFilename('Iglesia Prueba', 'sandbox', fixedDate),
      'Respaldo_Ekklesia_Iglesia_Prueba_PRUEBA_2026-12-30.json'
    );
  });

  it('builds a structured backup payload with counts and environment metadata', () => {
    const fixedDate = new Date('2026-12-30T20:00:00.000Z');
    const payload = buildBackupPayload({
      environment: 'production',
      session: sampleSession,
      config: sampleConfig,
      transactions: [{ id: 'tx1' } as never],
      actas: [],
      members: [{ id: 'm1' } as never, { id: 'm2' } as never],
      obligations: [],
      budgets: [],
      reconciliations: [],
      authorizedUsers: [],
      auditLogs: [{ id: 'a1' } as never],
      now: fixedDate,
    });

    assert.equal(payload.metadata.schemaVersion, BACKUP_SCHEMA_VERSION);
    assert.equal(payload.metadata.environment, 'production');
    assert.equal(payload.metadata.exportedAt, '2026-12-30T20:00:00.000Z');
    assert.equal(payload.metadata.exportedBy.email, 'admin@iglesia.org');
    assert.equal(payload.metadata.counts.transactions, 1);
    assert.equal(payload.metadata.counts.members, 2);
    assert.equal(payload.metadata.counts.auditLogs, 1);
    assert.equal(payload.data.churchConfig.churchName, sampleConfig.churchName);
  });

  it('computes backup reminder health accurately', () => {
    const now = new Date('2026-12-30T12:00:00.000Z');
    assert.deepEqual(computeBackupHealth(null, now), {
      status: 'never',
      daysSince: null,
      lastBackupIso: null,
    });
    assert.deepEqual(computeBackupHealth('not-a-date', now), {
      status: 'never',
      daysSince: null,
      lastBackupIso: null,
    });
    assert.equal(computeBackupHealth('2026-12-20T12:00:00.000Z', now, 30).status, 'ok');
    assert.equal(computeBackupHealth('2026-12-20T12:00:00.000Z', now, 30).daysSince, 10);
    assert.equal(computeBackupHealth('2026-11-29T12:00:00.000Z', now, 30).status, 'due');
    assert.equal(computeBackupHealth('2026-11-29T12:00:00.000Z', now, 30).daysSince, 31);
  });
});
