import { describe, expect, it } from 'vitest';
import { summarizeMigrationStatus } from '../scripts/migration-status.mjs';

describe('guarded migration status summary', () => {
  const local = ['202610_initial', '202611_seller', '202612_recovery'];

  it('distinguishes applied, rolled-back, and pending migration files', () => {
    const result = summarizeMigrationStatus(local, [
      { migrationName: '202610_initial', startedAt: '2026-10-01T00:00:00Z', finishedAt: '2026-10-01T00:00:01Z', rolledBackAt: null },
      { migrationName: '202611_seller', startedAt: '2026-11-01T00:00:00Z', finishedAt: null, rolledBackAt: '2026-11-01T00:00:01Z' },
    ]);
    expect(result).toEqual([
      { migrationName: '202610_initial', status: 'APPLIED' },
      { migrationName: '202611_seller', status: 'ROLLED_BACK' },
      { migrationName: '202612_recovery', status: 'PENDING' },
    ]);
  });

  it('treats a later successful retry as applied', () => {
    const result = summarizeMigrationStatus(['202611_seller'], [
      { migrationName: '202611_seller', startedAt: '2026-11-01T00:00:00Z', finishedAt: null, rolledBackAt: '2026-11-01T00:00:01Z' },
      { migrationName: '202611_seller', startedAt: '2026-11-02T00:00:00Z', finishedAt: '2026-11-02T00:00:02Z', rolledBackAt: null },
    ]);
    expect(result).toEqual([{ migrationName: '202611_seller', status: 'APPLIED' }]);
  });
});
