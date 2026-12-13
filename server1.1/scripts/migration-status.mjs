import { PrismaClient } from '@prisma/client';
import { access, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function summarizeMigrationStatus(localMigrations, history) {
  const latestHistory = new Map();
  for (const row of [...history].sort((left, right) => new Date(left.startedAt).getTime() - new Date(right.startedAt).getTime())) {
    latestHistory.set(row.migrationName, row);
  }
  return localMigrations.map((migrationName) => {
    const row = latestHistory.get(migrationName);
    if (!row) return { migrationName, status: 'PENDING' };
    if (row.rolledBackAt) return { migrationName, status: 'ROLLED_BACK' };
    if (row.finishedAt) return { migrationName, status: 'APPLIED' };
    return { migrationName, status: 'IN_PROGRESS' };
  });
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const migrationRoot = resolve(process.cwd(), 'prisma/migrations');
    const directories = await readdir(migrationRoot, { withFileTypes: true });
    const localMigrations = [];
    for (const entry of directories) {
      if (!entry.isDirectory()) continue;
      try {
        await access(resolve(migrationRoot, entry.name, 'migration.sql'));
        localMigrations.push(entry.name);
      } catch { /* Ignore folders that are not Prisma migrations. */ }
    }
    localMigrations.sort();
    const history = await prisma.$queryRaw`SELECT migration_name AS "migrationName", started_at AS "startedAt", finished_at AS "finishedAt", rolled_back_at AS "rolledBackAt" FROM public."_prisma_migrations" ORDER BY started_at`;
    const statuses = summarizeMigrationStatus(localMigrations, history);
    for (const row of statuses) console.log(`${row.status.padEnd(12)} ${row.migrationName}`);
    const incomplete = statuses.filter(({ status }) => status !== 'APPLIED');
    if (incomplete.length) process.exitCode = 1;
  } catch {
    console.error('Could not read the migration history for the guarded development database.');
    process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
