import { PrismaClient } from '@prisma/client';

let client: PrismaClient | undefined;
let configuredUrl: string | undefined;

const REQUIRED_MIGRATIONS = [
  '20261024120000_initial_foundation',
  '20261122090000_unified_auth_foundation',
  '20261123100000_add_seller_verification_states',
  '20261123101000_map_seller_verification_states',
  '20261123110000_add_host_emergency_recovery',
  '20261215120000_client_request_vin_and_image_kinds',
  '20261215130000_restore_order_state_types',
  '20261215131000_restore_order_acceptance_schema',
] as const;

export class DatabaseSchemaNotReadyError extends Error {
  constructor() {
    super('Required database migrations are not applied.');
    this.name = 'DatabaseSchemaNotReadyError';
  }
}

export function getPrismaClient(databaseUrl: string): PrismaClient {
  if (!client) {
    configuredUrl = databaseUrl;
    client = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  } else if (configuredUrl !== databaseUrl) {
    throw new Error('Prisma client is already configured for a different database.');
  }
  return client;
}

export async function probeDatabase(databaseUrl: string): Promise<void> {
  const prisma = getPrismaClient(databaseUrl);
  await prisma.$queryRaw`SELECT 1`;

  let appliedMigrations: Array<{ migration_name: string }>;
  try {
    const placeholders = REQUIRED_MIGRATIONS.map((_, index) => `$${index + 1}`).join(', ');
    appliedMigrations = await prisma.$queryRawUnsafe<Array<{ migration_name: string }>>(
      `SELECT "migration_name" FROM "_prisma_migrations"
       WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
         AND "migration_name" IN (${placeholders})`,
      ...REQUIRED_MIGRATIONS,
    );
  } catch {
    throw new DatabaseSchemaNotReadyError();
  }

  if (appliedMigrations.length !== REQUIRED_MIGRATIONS.length) {
    throw new DatabaseSchemaNotReadyError();
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (!client) return;
  const existing = client;
  client = undefined;
  configuredUrl = undefined;
  await existing.$disconnect();
}
