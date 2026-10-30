import { config as loadDotEnv } from 'dotenv';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
loadDotEnv({ path: resolve(root, '.env') });
const mode = process.argv[2];
const cli = resolve(root, 'node_modules/prisma/build/index.js');

function databaseUrlFor(target) {
  const raw = target === 'test' ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
  if (!raw) {
    console.error(target === 'test'
      ? 'TEST_DATABASE_URL is required for database integration. No database was contacted.'
      : 'DATABASE_URL is required for this migration command. No database was contacted.');
    process.exit(2);
  }
  let parsed;
  try { parsed = new URL(raw); } catch {
    console.error(`${target === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL'} is not a valid PostgreSQL URL. No database was contacted.`);
    process.exit(2);
  }
  let isSafeTarget = false;
  if (target === 'test') {
    try {
      const localAuthority = /^postgres(?:ql)?:\/\/(?:[^/?#@]*@)?(localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#]|$)/i.exec(raw);
      const databaseName = decodeURIComponent(parsed.pathname.slice(1));
      isSafeTarget = ['postgres:', 'postgresql:'].includes(parsed.protocol)
        && localAuthority !== null
        && parsed.hostname.toLowerCase() === localAuthority[1].toLowerCase()
        && ![...parsed.searchParams.keys()].some((key) => ['host', 'hostaddr', 'port', 'dbname', 'service', 'servicefile'].includes(key.toLowerCase()))
        && databaseName === 'talel_server_1_1_test';
    } catch {
      isSafeTarget = false;
    }
  } else {
    try {
      const name = decodeURIComponent(parsed.pathname.slice(1)).toLowerCase();
      const hasProjectMarker = name.includes('server_1_1');
      const hasTestMarker = /(?:^|[_-])(?:test|testing|integration)(?:$|[_-])/.test(name);
      isSafeTarget = ['postgres:', 'postgresql:'].includes(parsed.protocol)
        && Boolean(parsed.hostname)
        && hasProjectMarker
        && !hasTestMarker
        && /(?:^|[_-])(?:dev|development)(?:$|[_-])/.test(name);
    } catch {
      isSafeTarget = false;
    }
  }
  if (!isSafeTarget) {
    console.error(`Database name is not approved for server1.1 ${target} use. Expected a dedicated server_1_1 ${target} database. No database was contacted.`);
    process.exit(2);
  }
  return raw;
}

function run(args, databaseUrl, extraEnv = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv, DATABASE_URL: databaseUrl },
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
  const databaseUrl = databaseUrlFor('test');
  let status = run([cli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], databaseUrl);
  if (status === 0) status = run([resolve(root, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'vitest.integration.config.ts', 'tests/database.integration.test.ts'], databaseUrl, { TEST_DATABASE_URL: databaseUrl });
  process.exit(status);
}

if (mode === 'deploy-test') {
  const databaseUrl = databaseUrlFor('test');
  process.exit(run([cli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], databaseUrl));
}

if (mode === 'seed-dev') {
  const databaseUrl = databaseUrlFor('dev');
  process.exit(run([resolve(root, 'node_modules/tsx/dist/cli.mjs'), 'prisma/seed.ts'], databaseUrl));
}

if (mode === 'create-host-dev') {
  const databaseUrl = databaseUrlFor('dev');
  process.exit(run([resolve(root, 'node_modules/tsx/dist/cli.mjs'), 'scripts/create-host.ts'], databaseUrl));
}

if (mode === 'reset-host-password-dev') {
  const databaseUrl = databaseUrlFor('dev');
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
  const databaseUrl = databaseUrlFor('dev');
  const args = mode === 'dev'
    ? [cli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma']
    : [cli, 'migrate', 'dev', '--schema', 'prisma/schema.prisma', ...process.argv.slice(3)];
  process.exit(run(args, databaseUrl));
}

console.error('Unknown database command. No database was contacted.');
process.exit(2);
