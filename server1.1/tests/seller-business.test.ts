import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from '../src/observability/logger.js';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createSellerBusinessRouter } from '../src/marketplace/seller-business-routes.js';

function setup(prisma: object, roles: Array<'CLIENT' | 'SELLER' | 'HOST'> = ['SELLER'], logger?: Pick<Logger, 'error'>) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken(); const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = {
    id: 'seller_1', email: 'seller@example.tn', phone: null, isActive: true,
    roles: roles.map((role) => ({ role })), clientProfile: null,
    sellerProfile: { name: 'Seller', shopName: 'Shop', verificationStatus: 'VERIFIED', description: '', address: null, city: null, specialties: [] },
  };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express(); app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createSellerBusinessRouter(config, { authStore, prisma: prisma as PrismaClient, ...(logger ? { logger } : {}) }));
  return { app, cookie: `talel_${roles.includes('HOST') ? 'admin' : roles[0]?.toLowerCase() ?? 'seller'}_session=${token}` };
}

describe('seller reporting routes', () => {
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
    });
    const response = await request(target.app).get('/api/v1/seller/dashboard').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data.recentRequests[0]).toMatchObject({ category: 'Brake System', minBudget: '12.500', maxBudget: '25.000' });
    expect(response.body.data.recentRequests[0]).not.toHaveProperty('minBudgetMinor');
    expect(response.body.data.recentRequests[0]).not.toHaveProperty('vin');
    expect(JSON.stringify(response.body.data.recentRequests)).not.toContain('1HGCM82633A004352');
    expect(response.body.data).not.toHaveProperty('lowStock');
  });

  it('does not expose removed Seller part-stock API routes', async () => {
    const target = setup({});
    const inventory = await request(target.app).get('/api/v1/seller/inventory').set('Cookie', target.cookie);
    const options = await request(target.app).get('/api/v1/seller/inventory-options').set('Cookie', target.cookie);
    const stock = await request(target.app).post('/api/v1/seller/inventory/item_1/stock').set('Origin', 'http://localhost:3002').set('Cookie', target.cookie).send({ delta: 1 });
    expect(inventory.status).toBe(404);
    expect(options.status).toBe(404);
    expect(stock.status).toBe(404);
  });

  it('validates sales ranges and reports order value from persistent records', async () => {
    const findMany = vi.fn(async () => [{ id: 'order_1', totalMinor: 12345n, createdAt: new Date('2026-10-01T00:00:00Z'), offer: { partName: 'Rotor' } }]);
    const aggregate = vi.fn(async () => ({ _count: { _all: 1 }, _sum: { totalMinor: 12345n } }));
    const target = setup({ order: { findMany, aggregate } });
    const invalid = await request(target.app).get('/api/v1/seller/sales?from=invalid').set('Cookie', target.cookie);
    expect(invalid.status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
    const response = await request(target.app).get('/api/v1/seller/sales').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ orderCount: 1, orderValueTnd: '12.345', averageOrderValueTnd: '12.345', history: [{ id: 'order_1', totalAmount: '12.345', offer: { partName: 'Rotor' } }] });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerId: 'seller_1' }, take: 500 }));
    expect(aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerId: 'seller_1' }, _count: { _all: true }, _sum: { totalMinor: true } }));
  });

  it('aggregates every seller order while limiting only the returned history to 500 rows', async () => {
    const history = Array.from({ length: 500 }, (_, index) => ({ id: `order_${index}`, totalMinor: 1000n, createdAt: new Date(`2026-01-${String((index % 28) + 1).padStart(2, '0')}T00:00:00Z`), offer: { partName: 'Rotor' } }));
    const aggregate = vi.fn(async () => ({ _count: { _all: 650 }, _sum: { totalMinor: 650000n } }));
    const findMany = vi.fn(async () => history);
    const target = setup({ order: { aggregate, findMany } });
    const response = await request(target.app).get('/api/v1/seller/sales?from=2026-01-01T00%3A00%3A00.000Z&to=2026-12-31T23%3A59%3A59.999Z').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ orderCount: 650, orderValueTnd: '650.000', averageOrderValueTnd: '1.000' });
    expect(response.body.data.history).toHaveLength(500);
    expect(aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerId: 'seller_1', createdAt: { gte: new Date('2026-01-01T00:00:00.000Z'), lte: new Date('2026-12-31T23:59:59.999Z') } } }));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 500, where: { sellerId: 'seller_1', createdAt: { gte: new Date('2026-01-01T00:00:00.000Z'), lte: new Date('2026-12-31T23:59:59.999Z') } } }));
  });

  it('returns zero sales totals when the selected date range has no orders', async () => {
    const aggregate = vi.fn(async () => ({ _count: { _all: 0 }, _sum: { totalMinor: null } }));
    const findMany = vi.fn(async () => []);
    const target = setup({ order: { aggregate, findMany } });
    const response = await request(target.app).get('/api/v1/seller/sales?from=2026-01-01T00%3A00%3A00.000Z&to=2026-01-02T00%3A00%3A00.000Z').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ orderCount: 0, orderValueTnd: '0.000', averageOrderValueTnd: '0.000', history: [] });
  });

  it('isolates dashboard query errors and logs the failed operation without row details', async () => {
    const errorLogger = vi.fn();
    const target = setup({
      sellerProfile: { findUnique: vi.fn(async () => ({ shopName: 'Shop' })) },
      marketplaceRequest: { count: vi.fn(async () => 3), findMany: vi.fn(async () => []) },
      offer: { count: vi.fn(async () => 2) },
      order: {
        count: vi.fn(async () => 0),
        aggregate: vi.fn(async () => { throw new Error('database error with connection details'); }),
        findMany: vi.fn(async () => []),
      },
      $queryRaw: vi.fn(async () => []),
    }, ['SELLER'], { error: errorLogger });
    const response = await request(target.app).get('/api/v1/seller/dashboard').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data.activeRequests).toBe(3);
    expect(response.body.data.sectionErrors.orderValue).toMatchObject({ code: 'DASHBOARD_SECTION_UNAVAILABLE' });
    expect(response.body.data.orderValueTnd).toBeNull();
    expect(errorLogger).toHaveBeenCalledWith('Seller dashboard operation failed', expect.objectContaining({ operation: 'orderValue', errorName: 'Error' }));
    expect(JSON.stringify(errorLogger.mock.calls)).not.toContain('connection details');
  });
});
