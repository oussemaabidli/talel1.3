import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ missing: [] as string[], checkedMigrations: [] as string[][] }));

vi.mock('@prisma/client', () => ({
  PrismaClient: class {
    async $queryRaw() {
      return [{ '?column?': 1 }];
    }

    async $queryRawUnsafe(_query: string, ...migrationNames: string[]) {
      state.checkedMigrations.push(migrationNames);
      return migrationNames
        .filter((migrationName) => !state.missing.includes(migrationName))
        .map((migration_name) => ({ migration_name }));
    }

    async $disconnect() {}
  },
}));

import { disconnectDatabase, probeDatabase } from '../src/db/prisma.js';

const databaseUrl = 'postgresql://safe-user:secret@localhost:5432/talel_server_1_1_test';
const clientRequestMigration = '20261215120000_client_request_vin_and_image_kinds';
const orderStateTypesMigration = '20261215130000_restore_order_state_types';
const orderAcceptanceMigration = '20261215131000_restore_order_acceptance_schema';

describe('database readiness migration requirements', () => {
  beforeEach(() => {
    state.missing = [];
    state.checkedMigrations = [];
  });

  it('does not report database ready while the Client request schema migration is missing', async () => {
    state.missing = [clientRequestMigration];

    await expect(probeDatabase(databaseUrl)).rejects.toMatchObject({ name: 'DatabaseSchemaNotReadyError' });
    expect(state.checkedMigrations[0]).toContain(clientRequestMigration);

    state.missing = [];
    await expect(probeDatabase(databaseUrl)).resolves.toBeUndefined();
    await disconnectDatabase();
  });

  it('does not report database ready until the order acceptance schema is restored', async () => {
    state.missing = [orderStateTypesMigration, orderAcceptanceMigration];

    await expect(probeDatabase(databaseUrl)).rejects.toMatchObject({ name: 'DatabaseSchemaNotReadyError' });
    expect(state.checkedMigrations[0]).toContain(orderStateTypesMigration);
    expect(state.checkedMigrations[0]).toContain(orderAcceptanceMigration);

    state.missing = [];
    await expect(probeDatabase(databaseUrl)).resolves.toBeUndefined();
    await disconnectDatabase();
  });
});
