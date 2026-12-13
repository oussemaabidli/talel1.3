import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const projectRoot = resolve(process.cwd());
const commandScript = resolve(projectRoot, 'scripts/database-command.mjs');
const DEV_FALLBACK_FIXTURE = 'postgresql://talel_dev_app:fixture@192.0.2.1:5432/talel_server_1_1_dev';
const TEST_MIGRATOR_FIXTURE = 'postgresql://talel_test_migrator:fixture@127.0.0.1:1/talel_server_1_1_test';

function runGuardedCommand(mode: 'deploy-test' | 'test', candidateUrl: string | undefined) {
  // Defined empty values prevent dotenv from reloading real DB URLs from .env.
  const env = {
    ...process.env,
    DATABASE_URL: DEV_FALLBACK_FIXTURE,
    MIGRATOR_DATABASE_URL: '',
    TEST_DATABASE_URL: mode === 'test' ? candidateUrl ?? '' : '',
    TEST_MIGRATOR_DATABASE_URL: mode === 'deploy-test' ? candidateUrl ?? '' : TEST_MIGRATOR_FIXTURE,
  };
  return spawnSync(process.execPath, [commandScript, mode], {
    cwd: projectRoot,
    encoding: 'utf8',
    env,
    timeout: 5_000,
    windowsHide: true,
  });
}

function runDevResolutionGuard(candidateUrl: string | undefined) {
  const env = {
    ...process.env,
    DATABASE_URL: DEV_FALLBACK_FIXTURE,
    MIGRATOR_DATABASE_URL: candidateUrl ?? '',
    TEST_DATABASE_URL: '',
    TEST_MIGRATOR_DATABASE_URL: '',
  };
  return spawnSync(process.execPath, [commandScript, 'resolve-dev-rolled-back'], {
    cwd: projectRoot,
    encoding: 'utf8',
    env,
    timeout: 5_000,
    windowsHide: true,
  });
}

function runDevMapResolutionGuard(candidateUrl: string | undefined) {
  const env = {
    ...process.env,
    DATABASE_URL: DEV_FALLBACK_FIXTURE,
    MIGRATOR_DATABASE_URL: candidateUrl ?? '',
    TEST_DATABASE_URL: '',
    TEST_MIGRATOR_DATABASE_URL: '',
  };
  return spawnSync(process.execPath, [commandScript, 'resolve-dev-map-rolled-back'], {
    cwd: projectRoot,
    encoding: 'utf8',
    env,
    timeout: 5_000,
    windowsHide: true,
  });
}

function runDevStatusGuard(candidateUrl: string | undefined) {
  const env = {
    ...process.env,
    DATABASE_URL: DEV_FALLBACK_FIXTURE,
    MIGRATOR_DATABASE_URL: candidateUrl ?? '',
    TEST_DATABASE_URL: '',
    TEST_MIGRATOR_DATABASE_URL: '',
  };
  return spawnSync(process.execPath, [commandScript, 'status-dev'], {
    cwd: projectRoot,
    encoding: 'utf8',
    env,
    timeout: 5_000,
    windowsHide: true,
  });
}

describe.each([
  ['db:deploy:test', 'deploy-test'],
  ['test:integration', 'test'],
] as const)('%s database-target guard', (_scriptName, mode) => {
  it.each([
    ['missing URL', undefined],
    ['malformed URL', 'not-a-postgres-url'],
    ['development database', 'postgresql://user:secret@127.0.0.1:5432/talel_server_1_1_dev'],
    ['ambiguous development/test database', 'postgresql://user:secret@localhost:5432/talel_server_1_1_dev_test'],
    ['unrelated database', 'postgresql://user:secret@localhost:5432/acme_server_1_1_test'],
    ['remote database', 'postgresql://user:secret@db.example.test:5432/talel_server_1_1_test'],
    ['non-literal loopback alias', 'postgresql://user:secret@2130706433:5432/talel_server_1_1_test'],
    ['query host override', 'postgresql://user:secret@localhost:5432/talel_server_1_1_test?host=db.example.test'],
    ['case-varied query host override', 'postgresql://user:secret@localhost:5432/talel_server_1_1_test?HOST=db.example.test'],
    ['query database override', 'postgresql://user:secret@localhost:5432/talel_server_1_1_test?dbname=unrelated'],
  ])('refuses %s before invoking Prisma', (_caseName, url) => {
    const result = runGuardedCommand(mode, url);
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    expect(result.status).toBe(2);
    expect(output).toContain('No database was contacted.');
    expect(output).not.toContain('secret');
    expect(output).not.toContain('Prisma schema loaded');
  });
});

it('rejects a missing TEST_DATABASE_URL before launching Prisma migrations', () => {
  const result = runGuardedCommand('test', undefined);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  expect(result.status).toBe(2);
  expect(output).toContain('TEST_DATABASE_URL is required. No database was contacted.');
  expect(output).not.toContain('Prisma schema loaded');
});

it('rejects invalid test credentials instead of falling back to a development URL', () => {
  const invalidTestCredential = 'postgresql://talel_dev_app:fixture@192.0.2.1:5432/talel_server_1_1_dev';
  const result = runGuardedCommand('test', invalidTestCredential);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  expect(result.status).toBe(2);
  expect(output).toContain('TEST_DATABASE_URL must use PostgreSQL account talel_test_agent');
  expect(output).toContain('No database was contacted.');
  expect(output).not.toContain('Prisma schema loaded');
  expect(output).not.toContain('fixture');
  expect(output).not.toContain('192.0.2.1');
});

it.each([
  ['missing URL', undefined],
  ['wrong migration role', 'postgresql://talel_dev_app:fixture@127.0.0.1:5432/talel_server_1_1_dev'],
  ['remote database', 'postgresql://talel_dev_migrator:fixture@db.example.test:5432/talel_server_1_1_dev'],
  ['unrelated database', 'postgresql://talel_dev_migrator:fixture@127.0.0.1:5432/talel_server_1_1_test'],
])('refuses dev migration recovery with %s before invoking Prisma', (_caseName, url) => {
  const result = runDevResolutionGuard(url);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  expect(result.status).toBe(2);
  expect(output).toContain('No database was contacted.');
  expect(output).not.toContain('fixture');
  expect(output).not.toContain('Prisma schema loaded');
});

it.each([
  ['missing URL', undefined],
  ['wrong migration role', 'postgresql://talel_dev_app:fixture@127.0.0.1:5432/talel_server_1_1_dev'],
  ['remote database', 'postgresql://talel_dev_migrator:fixture@db.example.test:5432/talel_server_1_1_dev'],
  ['unrelated database', 'postgresql://talel_dev_migrator:fixture@127.0.0.1:5432/talel_server_1_1_test'],
])('refuses Seller status-mapping migration recovery with %s before invoking Prisma', (_caseName, url) => {
  const result = runDevMapResolutionGuard(url);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  expect(result.status).toBe(2);
  expect(output).toContain('No database was contacted.');
  expect(output).not.toContain('fixture');
  expect(output).not.toContain('Prisma schema loaded');
});

it.each([
  ['missing URL', undefined],
  ['wrong migration role', 'postgresql://talel_dev_app:fixture@127.0.0.1:5432/talel_server_1_1_dev'],
  ['remote database', 'postgresql://talel_dev_migrator:fixture@db.example.test:5432/talel_server_1_1_dev'],
  ['unrelated database', 'postgresql://talel_dev_migrator:fixture@127.0.0.1:5432/talel_server_1_1_test'],
])('refuses dev migration status with %s before invoking Prisma', (_caseName, url) => {
  const result = runDevStatusGuard(url);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  expect(result.status).toBe(2);
  expect(output).toContain('No database was contacted.');
  expect(output).not.toContain('fixture');
  expect(output).not.toContain('Prisma schema loaded');
});
