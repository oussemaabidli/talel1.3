import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPrismaClient, disconnectDatabase } from '../src/db/prisma.js';
import type { PrismaClient } from '@prisma/client';
import { normalizeEmailAddress } from '../src/domain/email.js';
import { isServer11DatabaseTarget } from '../src/config/database-target.js';

const suffix = randomUUID().replaceAll('-', '');
const trackedUsers: string[] = [];
const trackedRequests: string[] = [];
const trackedOffers: string[] = [];
const trackedOrders: string[] = [];
const trackedInventory: string[] = [];
let categoryId = '';
let prisma: PrismaClient;

async function createUser(role: 'CLIENT' | 'SELLER', prefix: string) {
  const emailNormalized = normalizeEmailAddress(`${prefix}-${suffix}@example.test`);
  const user = await prisma.user.create({
    data: {
      email: emailNormalized,
      emailNormalized,
      roles: { create: [{ role }] },
      ...(role === 'CLIENT' ? { clientProfile: { create: { name: 'Integration test client' } } } : { sellerProfile: { create: { name: 'Integration test seller', shopName: 'Integration test shop' } } }),
    },
  });
  trackedUsers.push(user.id);
  return user;
}

describe('PostgreSQL integrity (dedicated server1.1 test database only)', () => {
  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL || process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL || !isServer11DatabaseTarget(process.env.TEST_DATABASE_URL, 'test')) {
      throw new Error('Integration tests require TEST_DATABASE_URL to be the active DATABASE_URL. No tests were skipped.');
    }
    prisma = getPrismaClient(process.env.TEST_DATABASE_URL);
    await prisma.$connect();
    const category = await prisma.category.create({ data: { name: `Integration ${suffix}`, normalizedName: `integration-${suffix}` } });
    categoryId = category.id;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.$transaction(async (tx) => {
        await tx.orderEvent.deleteMany({ where: { orderId: { in: trackedOrders } } });
        await tx.order.deleteMany({ where: { id: { in: trackedOrders } } });
        await tx.offerEvent.deleteMany({ where: { offerId: { in: trackedOffers } } });
        await tx.offer.deleteMany({ where: { id: { in: trackedOffers } } });
        await tx.requestEvent.deleteMany({ where: { requestId: { in: trackedRequests } } });
        await tx.requestImage.deleteMany({ where: { requestId: { in: trackedRequests }, clientId: { in: trackedUsers } } });
        await tx.marketplaceRequest.deleteMany({ where: { id: { in: trackedRequests } } });
        await tx.inventoryEvent.deleteMany({ where: { inventoryItemId: { in: trackedInventory } } });
        await tx.inventoryItem.deleteMany({ where: { id: { in: trackedInventory } } });
        await tx.idempotencyRecord.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.notification.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.sellerDocument.deleteMany({ where: { sellerId: { in: trackedUsers } } });
        await tx.sellerVerificationEvent.deleteMany({ where: { sellerId: { in: trackedUsers } } });
        await tx.sellerCategory.deleteMany({ where: { sellerId: { in: trackedUsers } } });
        await tx.platformSetting.deleteMany({ where: { editorId: { in: trackedUsers } } });
        await tx.auditEvent.deleteMany({ where: { actorId: { in: trackedUsers } } });
        await tx.session.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.authIdentity.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.userCredential.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.userRoleAssignment.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.clientProfile.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.sellerProfile.deleteMany({ where: { userId: { in: trackedUsers } } });
        await tx.user.deleteMany({ where: { id: { in: trackedUsers } } });
        if (categoryId) await tx.category.delete({ where: { id: categoryId } });
      });
      await disconnectDatabase();
    }
  });

  it('enforces unique normalized email values', async () => {
    const normalized = normalizeEmailAddress(` UNIQUE-${suffix}@EXAMPLE.TEST `);
    const first = await prisma.user.create({ data: { email: normalized, emailNormalized: normalized } });
    trackedUsers.push(first.id);
    await expect(prisma.user.create({ data: { email: normalized.toUpperCase(), emailNormalized: normalized } })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects a request whose client foreign key does not exist', async () => {
    await expect(prisma.marketplaceRequest.create({ data: { clientId: `missing-${suffix}`, categoryId, partName: 'Test part' } })).rejects.toThrow();
  });

  it('prevents two orders from consuming the same accepted offer', async () => {
    const client = await createUser('CLIENT', 'client');
    const seller = await createUser('SELLER', 'seller');
    const marketplaceRequest = await prisma.marketplaceRequest.create({ data: { clientId: client.id, categoryId, partName: 'Test part', status: 'OFFER_ACCEPTED' } });
    trackedRequests.push(marketplaceRequest.id);
    const offer = await prisma.offer.create({ data: { sellerId: seller.id, requestId: marketplaceRequest.id, partName: 'Test part', condition: 'NEW', unitPriceMinor: 1250n, status: 'ACCEPTED', expiresAt: new Date(Date.now() + 60_000) } });
    trackedOffers.push(offer.id);
    const orderData = { clientId: client.id, sellerId: seller.id, requestId: marketplaceRequest.id, offerId: offer.id, totalMinor: 1250n };
    const order = await prisma.order.create({ data: orderData });
    trackedOrders.push(order.id);
    await expect(prisma.order.create({ data: orderData })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects negative inventory quantities and monetary amounts at the database', async () => {
    const seller = await createUser('SELLER', 'inventory-seller');
    await expect(prisma.inventoryItem.create({ data: { sellerId: seller.id, partName: 'Invalid stock', sku: `NEG-${suffix}`, brand: 'Test', categoryId, unitPriceMinor: 1n, stockQuantity: -1 } })).rejects.toThrow();
    const client = await createUser('CLIENT', 'money-client');
    const marketplaceRequest = await prisma.marketplaceRequest.create({ data: { clientId: client.id, categoryId, partName: 'Money test' } });
    trackedRequests.push(marketplaceRequest.id);
    await expect(prisma.offer.create({ data: { sellerId: seller.id, requestId: marketplaceRequest.id, partName: 'Money test', condition: 'NEW', unitPriceMinor: -1n, expiresAt: new Date(Date.now() + 60_000) } })).rejects.toThrow();
  });

  it('enforces idempotency uniqueness within user and operation scope', async () => {
    const client = await createUser('CLIENT', 'idem-client');
    const data = { userId: client.id, scope: 'client.request.create', key: suffix, requestHash: 'test-hash', expiresAt: new Date(Date.now() + 60_000) };
    await prisma.idempotencyRecord.create({ data });
    await expect(prisma.idempotencyRecord.create({ data })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rolls back all changes when a transaction fails', async () => {
    const emailNormalized = `rollback-${suffix}@example.test`;
    await expect(prisma.$transaction(async (tx) => {
      await tx.user.create({ data: { email: emailNormalized, emailNormalized } });
      throw new Error('intentional test rollback');
    })).rejects.toThrow('intentional test rollback');
    await expect(prisma.user.findUnique({ where: { emailNormalized } })).resolves.toBeNull();
  });

  it('disconnects the Prisma client in suite cleanup', async () => {
    expect(prisma).toBeDefined();
    await disconnectDatabase();
    prisma = getPrismaClient(process.env.TEST_DATABASE_URL!);
    await prisma.$connect();
  });
});
