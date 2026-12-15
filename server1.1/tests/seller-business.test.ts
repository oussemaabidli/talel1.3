import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createSellerBusinessRouter } from '../src/marketplace/seller-business-routes.js';

function setup(prisma: object, roles: Array<'CLIENT' | 'SELLER' | 'HOST'> = ['SELLER']) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken(); const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = {
    id: 'seller_1', email: 'seller@example.tn', phone: null, isActive: true,
    roles: roles.map((role) => ({ role })), clientProfile: null,
    sellerProfile: { name: 'Seller', shopName: 'Shop', verificationStatus: 'VERIFIED', description: '', address: null, city: null, specialties: [] },
  };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express(); app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createSellerBusinessRouter(config, { authStore, prisma: prisma as PrismaClient }));
  return { app, cookie: `talel_${roles.includes('HOST') ? 'admin' : roles[0]?.toLowerCase() ?? 'seller'}_session=${token}` };
}

describe('seller inventory and reporting routes', () => {
  it('serializes recent request budgets in Seller dashboard responses', async () => {
    const target = setup({
      sellerProfile: { findUnique: vi.fn(async () => ({ shopName: 'Shop' })) },
      marketplaceRequest: {
        count: vi.fn(async () => 1),
        findMany: vi.fn(async () => [{ id: 'request_1', partName: 'Rotor', category: { name: 'Brake System' }, minBudgetMinor: 12500n, maxBudgetMinor: 25000n, vehicleMake: 'Peugeot', vehicleModel: '208', vehicleYear: 2021, createdAt: new Date('2026-10-29T12:00:00Z'), vin: '1HGCM82633A004352' }]),
      },
      offer: { count: vi.fn(async () => 2) },
      order: {
        count: vi.fn(async () => 0),
        aggregate: vi.fn(async () => ({ _sum: { totalMinor: null } })),
        findMany: vi.fn(async () => []),
      },
      $queryRaw: vi.fn(async () => []),
    });
    const response = await request(target.app).get('/api/v1/seller/dashboard').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data.recentRequests[0]).toMatchObject({ category: 'Brake System', minBudget: '12.500', maxBudget: '25.000' });
    expect(response.body.data.recentRequests[0]).not.toHaveProperty('minBudgetMinor');
    expect(response.body.data.recentRequests[0]).not.toHaveProperty('vin');
    expect(JSON.stringify(response.body.data.recentRequests)).not.toContain('1HGCM82633A004352');
  });

  it('requires a seller session and lists only active inventory owned by the session seller', async () => {
    const findMany = vi.fn(async () => [{ id: 'item_1', unitPriceMinor: 12500n, stockQuantity: 4, status: 'ACTIVE', category: { name: 'Brakes' }, partName: 'Rotor' }]);
    const target = setup({ inventoryItem: { findMany, count: vi.fn(async () => 1) }, category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) } });
    expect((await request(target.app).get('/api/v1/seller/inventory')).status).toBe(401);
    const response = await request(target.app).get('/api/v1/seller/inventory?limit=10&category=Brakes').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({ id: 'item_1', category: 'Brakes', price: '12.500', stock: 4, isActive: true });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerId: 'seller_1', status: 'ACTIVE', categoryId: 'cat_1' } }));
  });

  it('rejects stock changes that would go negative and does not append an event', async () => {
    const updateMany = vi.fn(async () => ({ count: 0 })); const create = vi.fn();
    const tx = { inventoryItem: { updateMany, findUnique: vi.fn() }, inventoryEvent: { create } };
    const prisma = { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) };
    const target = setup(prisma);
    const response = await request(target.app).post('/api/v1/seller/inventory/item_1/stock').set('Origin', 'http://localhost:3002').set('Cookie', target.cookie).send({ delta: -5 });
    expect(response.status).toBe(409);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ sellerId: 'seller_1', stockQuantity: { gte: 5 } }) }));
    expect(create).not.toHaveBeenCalled();
  });

  it('updates stock and writes its inventory event in one transaction', async () => {
    const updateMany = vi.fn(async () => ({ count: 1 })); const create = vi.fn(async () => ({}));
    const item = { id: 'item_1', unitPriceMinor: 9900n, stockQuantity: 7, status: 'ACTIVE', category: { name: 'Brakes' } };
    const tx = { inventoryItem: { updateMany, findUnique: vi.fn(async () => item) }, inventoryEvent: { create } };
    const target = setup({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/seller/inventory/item_1/stock').set('Origin', 'http://localhost:3002').set('Cookie', target.cookie).send({ delta: 2 });
    expect(response.status).toBe(200);
    expect(response.body.data.stock).toBe(7);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'item_1', sellerId: 'seller_1', status: 'ACTIVE', stockQuantity: { gte: 0 } }, data: { stockQuantity: { increment: 2 } } }));
    expect(create).toHaveBeenCalledWith({ data: { inventoryItemId: 'item_1', actorId: 'seller_1', quantityDelta: 2, reason: 'SELLER_ADJUSTMENT' } });
  });

  it('validates sales ranges and reports order value from persistent records', async () => {
    const findMany = vi.fn(async () => [{ id: 'order_1', totalMinor: 12345n, createdAt: new Date('2026-10-01T00:00:00Z'), offer: { partName: 'Rotor' } }]);
    const target = setup({ order: { findMany } });
    const invalid = await request(target.app).get('/api/v1/seller/sales?from=invalid').set('Cookie', target.cookie);
    expect(invalid.status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
    const response = await request(target.app).get('/api/v1/seller/sales').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ orderCount: 1, orderValueTnd: '12.345', averageOrderValueTnd: '12.345', history: [{ id: 'order_1', totalAmount: '12.345', offer: { partName: 'Rotor' } }] });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerId: 'seller_1' } }));
  });
});
