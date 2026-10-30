import { PrismaClient } from '@prisma/client';

let client: PrismaClient | undefined;
let configuredUrl: string | undefined;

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
}

export async function disconnectDatabase(): Promise<void> {
  if (!client) return;
  const existing = client;
  client = undefined;
  configuredUrl = undefined;
  await existing.$disconnect();
}
