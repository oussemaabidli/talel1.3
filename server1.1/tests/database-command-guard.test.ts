import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const projectRoot = resolve(process.cwd());
const commandScript = resolve(projectRoot, 'scripts/database-command.mjs');

function runGuardedCommand(mode: 'deploy-test' | 'test', testDatabaseUrl: string | undefined) {
  const env = { ...process.env, DATABASE_URL: '', TEST_DATABASE_URL: testDatabaseUrl ?? '' };
  return spawnSync(process.execPath, [commandScript, mode], {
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
