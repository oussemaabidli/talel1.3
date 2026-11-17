import { describe, expect, it } from 'vitest';
import { childDatabaseEnvironment, databaseOperationsForCommand, resolveDatabaseConnection } from '../scripts/database-connections.mjs';

const config = {
  DATABASE_URL: 'postgresql://talel_dev_app:app-secret@127.0.0.1:5432/talel_server_1_1_dev',
  MIGRATOR_DATABASE_URL: 'postgresql://talel_dev_migrator:migrate-secret@127.0.0.1:5432/talel_server_1_1_dev',
  SHADOW_DATABASE_URL: 'postgresql://talel_dev_migrator:shadow-secret@127.0.0.1:55433/talel_server_1_1_shadow',
  TEST_DATABASE_URL: 'postgresql://talel_test_agent:test-secret@127.0.0.1:55433/talel_server_1_1_test',
  TEST_MIGRATOR_DATABASE_URL: 'postgresql://talel_test_migrator:test-migrate-secret@127.0.0.1:55433/talel_server_1_1_test',
};

describe('database connection selection', () => {
  it.each([
    ['dev', 'devMigration', undefined, undefined],
    ['migrate-dev', 'devMigration', undefined, 'devShadow'],
    ['deploy-test', 'testMigration', undefined, undefined],
    ['test', 'testMigration', 'testRuntime', undefined],
    ['seed-dev', undefined, 'devRuntime', undefined],
    ['create-host-dev', undefined, 'devRuntime', undefined],
    ['reset-host-password-dev', undefined, 'devRuntime', undefined],
  ] as const)('maps %s to migration=%s runtime=%s shadow=%s', (command, migration, runtime, shadow) => {
    expect(databaseOperationsForCommand(command)).toEqual({
      ...(migration ? { migration } : {}),
      ...(runtime ? { runtime } : {}),
      ...(shadow ? { shadow } : {}),
    });
  });

  it.each([
    ['devRuntime', 'DATABASE_URL', 'talel_dev_app'],
    ['devMigration', 'MIGRATOR_DATABASE_URL', 'talel_dev_migrator'],
    ['devShadow', 'SHADOW_DATABASE_URL', 'talel_dev_migrator'],
    ['testRuntime', 'TEST_DATABASE_URL', 'talel_test_agent'],
    ['testMigration', 'TEST_MIGRATOR_DATABASE_URL', 'talel_test_migrator'],
  ] as const)('selects %s from %s and validates the expected account', (operation, variable, username) => {
    const selected = resolveDatabaseConnection(operation, config);
    expect(new URL(selected).username).toBe(username);
    expect(selected).toBe(config[variable]);
  });

  it.each([
    ['devRuntime', 'DATABASE_URL', 'postgresql://wrong_user:secret@127.0.0.1/talel_server_1_1_dev'],
    ['devMigration', 'MIGRATOR_DATABASE_URL', 'postgresql://wrong_user:secret@127.0.0.1/talel_server_1_1_dev'],
    ['testRuntime', 'TEST_DATABASE_URL', 'postgresql://wrong_user:secret@127.0.0.1/talel_server_1_1_test'],
    ['testMigration', 'TEST_MIGRATOR_DATABASE_URL', 'postgresql://wrong_user:secret@127.0.0.1/talel_server_1_1_test'],
  ] as const)('rejects an incorrect username for %s without exposing credentials', (operation, variable, value) => {
    expect(() => resolveDatabaseConnection(operation, { ...config, [variable]: value })).toThrow(/account .*loopback database/);
    try { resolveDatabaseConnection(operation, { ...config, [variable]: value }); }
    catch (error) {
      expect((error as Error).message).not.toContain('secret');
      expect((error as Error).message).not.toContain(value);
    }
  });

  it.each([
    ['devRuntime', 'DATABASE_URL', 'postgresql://talel_dev_app:secret@127.0.0.1/talel_server_1_1_test'],
    ['devMigration', 'MIGRATOR_DATABASE_URL', 'postgresql://talel_dev_migrator:secret@127.0.0.1/talel_server_1_1_test'],
    ['testRuntime', 'TEST_DATABASE_URL', 'postgresql://talel_test_agent:secret@127.0.0.1/talel_server_1_1_dev'],
    ['testMigration', 'TEST_MIGRATOR_DATABASE_URL', 'postgresql://talel_test_migrator:secret@127.0.0.1/talel_server_1_1_dev'],
  ] as const)('rejects a wrong environment database for %s', (operation, variable, value) => {
    expect(() => resolveDatabaseConnection(operation, { ...config, [variable]: value })).toThrow(/loopback database/);
  });

  it('rejects URL parameters that can override the authenticated account or connection target', () => {
    for (const suffix of ['?user=postgres', '?password=secret', '?host=example.com', '?options=-c%20role%3Dpostgres']) {
      const value = `${config.MIGRATOR_DATABASE_URL}${suffix}`;
      expect(() => resolveDatabaseConnection('devMigration', { ...config, MIGRATOR_DATABASE_URL: value })).toThrow(/loopback database/);
    }
  });

  it.each([
    ['wrong port', 'postgresql://talel_dev_migrator:fixture@127.0.0.1:5432/talel_server_1_1_shadow'],
    ['wrong host', 'postgresql://talel_dev_migrator:fixture@db.example.test:55433/talel_server_1_1_shadow'],
    ['wrong database', 'postgresql://talel_dev_migrator:fixture@127.0.0.1:55433/talel_server_1_1_dev'],
    ['wrong username', 'postgresql://postgres:fixture@127.0.0.1:55433/talel_server_1_1_shadow'],
  ])('rejects a shadow URL with %s', (_reason, value) => {
    expect(() => resolveDatabaseConnection('devShadow', { ...config, SHADOW_DATABASE_URL: value })).toThrow(/SHADOW_DATABASE_URL/);
  });

  it.each(['DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'TEST_DATABASE_URL', 'TEST_MIGRATOR_DATABASE_URL'] as const)(
    'rejects a shadow URL identical to %s',
    (variable) => {
      expect(() => resolveDatabaseConnection('devShadow', { ...config, SHADOW_DATABASE_URL: config[variable] }))
        .toThrow(/must be separate from development and test database URLs/);
    },
  );

  it('rejects the same shadow database endpoint even when the URL username differs', () => {
    const sameEndpoint = 'postgresql://talel_dev_app:fixture@127.0.0.1:55433/talel_server_1_1_shadow';
    expect(() => resolveDatabaseConnection('devShadow', { ...config, DATABASE_URL: sameEndpoint }))
      .toThrow(/must be separate from development and test database URLs/);
  });

  it.each([
    ['devRuntime', 'DATABASE_URL'],
    ['devMigration', 'MIGRATOR_DATABASE_URL'],
    ['testRuntime', 'TEST_DATABASE_URL'],
    ['testMigration', 'TEST_MIGRATOR_DATABASE_URL'],
  ] as const)('rejects missing %s configuration', (operation, variable) => {
    const environment = { ...config } as Record<string, string | undefined>;
    delete environment[variable];
    expect(() => resolveDatabaseConnection(operation, environment)).toThrow(`${variable} is required`);
  });

  it('sets Prisma DATABASE_URL to the selected test runtime URL, even when a development URL exists', () => {
    const selected = resolveDatabaseConnection('testRuntime', config);
    const childEnvironment = childDatabaseEnvironment(selected, config, { TEST_DATABASE_URL: selected });
    expect(childEnvironment.DATABASE_URL).toBe(config.TEST_DATABASE_URL);
    expect(childEnvironment.TEST_DATABASE_URL).toBe(config.TEST_DATABASE_URL);
    expect(childEnvironment.MIGRATOR_DATABASE_URL).toBeUndefined();
    expect(childEnvironment.TEST_MIGRATOR_DATABASE_URL).toBeUndefined();
  });

  it('sets Prisma DATABASE_URL to the selected test migration URL for migration deployment', () => {
    const selected = resolveDatabaseConnection('testMigration', config);
    const childEnvironment = childDatabaseEnvironment(selected, config);
    expect(childEnvironment.DATABASE_URL).toBe(config.TEST_MIGRATOR_DATABASE_URL);
    expect(childEnvironment.MIGRATOR_DATABASE_URL).toBeUndefined();
    expect(childEnvironment.TEST_DATABASE_URL).toBeUndefined();
  });

  it('passes the validated shadow URL explicitly to Prisma migrate dev', () => {
    const migrationUrl = resolveDatabaseConnection('devMigration', config);
    const shadowUrl = resolveDatabaseConnection('devShadow', config);
    const childEnvironment = childDatabaseEnvironment(migrationUrl, config, { SHADOW_DATABASE_URL: shadowUrl });
    expect(childEnvironment.DATABASE_URL).toBe(config.MIGRATOR_DATABASE_URL);
    expect(childEnvironment.SHADOW_DATABASE_URL).toBe(config.SHADOW_DATABASE_URL);
    expect(childEnvironment.DATABASE_URL).not.toBe(childEnvironment.SHADOW_DATABASE_URL);
  });
});
