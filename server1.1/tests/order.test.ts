import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createOrderRouter } from '../src/marketplace/order-routes.js';

function testApp(id: string, prisma: object, role: 'CLIENT' | 'SELLER' = 'CLIENT') {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const hash = hashSessionToken(token);
  const user: PublicUserRecord = {
    id, email: `${id}@example.tn`, phone: null, isActive: true, roles: [{ role }],
    clientProfile: role === 'CLIENT' ? { name: 'Client', phone: null, address: null, city: null } : null,
    sellerProfile: role === 'SELLER' ? { name: 'Seller', shopName: 'Shop', verificationStatus: 'VERIFIED', description: '', address: null, city: null, specialties: [] } : null,
  };
  const authStore: AuthStore = {
    findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined,
    findSession: async (value) => value === hash ? user : null, revokeSession: async () => undefined,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createOrderRouter(config, { authStore, prisma: prisma as PrismaClient }));
  return { app, cookie: `talel_${role.toLowerCase()}_session=${token}` };
}

describe('order read routes', () => {
  it('returns details only through a participant-scoped query', async () => {
    const findFirst = vi.fn(async () => null);
    const target = testApp('client_1', { order: { findFirst } });
    const response = await request(target.app).get('/api/v1/client/orders/order_1').set('Cookie', target.cookie);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ORDER_NOT_FOUND');
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'order_1', clientId: 'client_1' } }));
  });

  it('omits VIN from a Seller order and its nested request', async () => {
    const privateVin = '1HGCM82633A004352';
    const findMany = vi.fn(async (_args: any) => [{
      id: 'order_1', sellerId: 'seller_1', totalMinor: 1000n, createdAt: new Date(),
      status: 'PREPARING', deliveryInfo: 'Private delivery instructions', updatedAt: new Date(),
      request: { id: 'request_1', partName: 'Brake pad', vin: privateVin },
      offer: { id: 'offer_1', unitPriceMinor: 1000n, deliveryFeeMinor: 0n, partName: 'Brake pad' },
      client: { id: 'client_1', clientProfile: { name: 'Client' } },
    }]);
    const target = testApp('seller_1', { order: { findMany, count: vi.fn(async () => 1) } }, 'SELLER');
    const response = await request(target.app).get('/api/v1/seller/orders').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data.items[0].request).not.toHaveProperty('vin');
    expect(response.body.data.items[0]).not.toHaveProperty('status');
    expect(response.body.data.items[0]).not.toHaveProperty('deliveryInfo');
    expect(response.body.data.items[0]).not.toHaveProperty('updatedAt');
    expect(JSON.stringify(response.body)).not.toContain(privateVin);
    expect(JSON.stringify(response.body)).not.toContain('Private delivery instructions');
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({ include: { request: { select: expect.not.objectContaining({ vin: true }) } } });
  });
});
