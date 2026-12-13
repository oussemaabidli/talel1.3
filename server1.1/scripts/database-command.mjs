import { config as loadDotEnv } from 'dotenv';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { childDatabaseEnvironment, databaseOperationsForCommand, resolveDatabaseConnection } from './database-connections.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
loadDotEnv({ path: resolve(root, '.env') });
const mode = process.argv[2];
const cli = resolve(root, 'node_modules/prisma/build/index.js');

function run(args, databaseUrl, extraEnv = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    env: childDatabaseEnvironment(databaseUrl, process.env, extraEnv),
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[DATABASE_URL_REDACTED]');
  if (output) process.stdout.write(output);
  if (result.error) {
    console.error(`Command could not run: ${result.error.name}`);
    process.exit(1);
  }
  return result.status ?? 1;
}

if (mode === 'test') {
  let migrationUrl;
  let testUrl;
  try {
    const operations = databaseOperationsForCommand(mode);
    migrationUrl = resolveDatabaseConnection(operations.migration);
    testUrl = resolveDatabaseConnection(operations.runtime);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.');
    process.exit(2);
  }
  let status = run([cli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], migrationUrl);
  if (status === 0) status = run([resolve(root, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'vitest.integration.config.ts', 'tests/database.integration.test.ts'], testUrl, { TEST_DATABASE_URL: testUrl });
  process.exit(status);
}

if (mode === 'deploy-test') {
  let databaseUrl;
  try { databaseUrl = resolveDatabaseConnection(databaseOperationsForCommand(mode).migration); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  process.exit(run([cli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], databaseUrl));
}

if (mode === 'seed-dev') {
  let databaseUrl;
  try { databaseUrl = resolveDatabaseConnection(databaseOperationsForCommand(mode).runtime); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  process.exit(run([resolve(root, 'node_modules/tsx/dist/cli.mjs'), 'prisma/seed.ts'], databaseUrl));
}

if (mode === 'create-host-dev') {
  let databaseUrl;
  try { databaseUrl = resolveDatabaseConnection(databaseOperationsForCommand(mode).runtime); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  process.exit(run([resolve(root, 'node_modules/tsx/dist/cli.mjs'), 'scripts/create-host.ts'], databaseUrl));
}

if (mode === 'reset-host-password-dev') {
  let databaseUrl;
  try { databaseUrl = resolveDatabaseConnection(databaseOperationsForCommand(mode).runtime); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  let hostname;
  try { hostname = new URL(databaseUrl).hostname.toLowerCase(); } catch { hostname = ''; }
  if (!['localhost', '127.0.0.1'].includes(hostname)
    || [...new URL(databaseUrl).searchParams.keys()].some((key) => ['host', 'hostaddr', 'port', 'dbname', 'service', 'servicefile'].includes(key.toLowerCase()))) {
    console.error('Host password reset requires a local development database. No database was contacted.');
    process.exit(2);
  }
  process.exit(run([resolve(root, 'node_modules/tsx/dist/cli.mjs'), 'scripts/reset-host-password.ts'], databaseUrl));
}

if (mode === 'dev' || mode === 'migrate-dev') {
  let databaseUrl;
  let shadowDatabaseUrl;
  try {
    const operations = databaseOperationsForCommand(mode);
    databaseUrl = resolveDatabaseConnection(operations.migration);
    if (operations.shadow) shadowDatabaseUrl = resolveDatabaseConnection(operations.shadow);
  }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  const args = mode === 'dev'
    ? [cli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma']
    : [cli, 'migrate', 'dev', '--schema', 'prisma/schema.prisma', ...process.argv.slice(3)];
  process.exit(run(args, databaseUrl, shadowDatabaseUrl ? { SHADOW_DATABASE_URL: shadowDatabaseUrl } : {}));
}

if (mode === 'status-dev') {
  let databaseUrl;
  try { databaseUrl = resolveDatabaseConnection(databaseOperationsForCommand(mode).migration); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  process.exit(run([resolve(root, 'node_modules/tsx/dist/cli.mjs'), 'scripts/migration-status.mjs'], databaseUrl));
}

if (mode === 'resolve-dev-rolled-back') {
  let databaseUrl;
  try { databaseUrl = resolveDatabaseConnection(databaseOperationsForCommand(mode).migration); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  const failedMigration = '20261123100000_add_seller_verification_states';
  process.exit(run([cli, 'migrate', 'resolve', '--rolled-back', failedMigration, '--schema', 'prisma/schema.prisma'], databaseUrl));
}

if (mode === 'resolve-dev-map-rolled-back') {
  let databaseUrl;
  try { databaseUrl = resolveDatabaseConnection(databaseOperationsForCommand(mode).migration); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Database configuration is invalid. No database was contacted.'); process.exit(2); }
  const failedMigration = '20261123101000_map_seller_verification_states';
  process.exit(run([cli, 'migrate', 'resolve', '--rolled-back', failedMigration, '--schema', 'prisma/schema.prisma'], databaseUrl));
}

console.error('Unknown database command. No database was contacted.');
process.exit(2);
