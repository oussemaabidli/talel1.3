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
  it('returns an empty page for a Client with no orders', async () => {
    const findMany = vi.fn(async (_args: any) => []);
    const count = vi.fn(async (_args: any) => 0);
    const target = testApp('client_1', { order: { findMany, count } });
    const response = await request(target.app).get('/api/v1/client/orders').set('Cookie', target.cookie);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { clientId: 'client_1' } }));
    expect(count).toHaveBeenCalledWith({ where: { clientId: 'client_1' } });
  });

  it('returns Client orders with normalized amounts and delivery contact details', async () => {
    const findMany = vi.fn(async (_args: any) => [{
      id: 'order_1', clientId: 'client_1', sellerId: 'seller_1', requestId: 'request_1', offerId: 'offer_1',
      totalMinor: 207500n, createdAt: new Date('2026-12-15T12:00:00.000Z'), status: 'OFFER_ACCEPTED',
      deliveryInfo: '', updatedAt: new Date('2026-12-15T12:00:00.000Z'),
      request: { id: 'request_1', partName: 'Brake pad', location: 'Ariana', deliveryMethod: 'DELIVERY', deliveryPhone: '+216 20 123 456', governorate: { name: 'Ariana' } },
      offer: { id: 'offer_1', brand: 'Talel', unitPriceMinor: 200500n, deliveryFeeMinor: 7000n, quantity: 1 },
      seller: { id: 'seller_1', sellerProfile: { name: 'Seller', shopName: 'Parts Shop' } },
    }]);
    const target = testApp('client_1', { order: { findMany, count: vi.fn(async () => 1) } });
    const response = await request(target.app).get('/api/v1/client/orders').set('Cookie', target.cookie);

    expect(response.status).toBe(200);
    expect(response.body.data.items).toHaveLength(1);
    expect(response.body.data.items[0]).toMatchObject({
      id: 'order_1',
      total: '207.500',
      request: { deliveryPhone: '+216 20 123 456', governorate: { name: 'Ariana' } },
      offer: { price: '200.500', deliveryFee: '7.000' },
    });
    expect(response.body.data.items[0].offer).not.toHaveProperty('unitPriceMinor');
    expect(response.body.data.items[0].offer).not.toHaveProperty('deliveryFeeMinor');
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { clientId: 'client_1' },
      include: { request: { select: expect.objectContaining({ deliveryPhone: true, governorate: { select: { name: true } } }) } },
    });
  });

  it('serializes multiple orders with nullable legacy delivery fields', async () => {
    const findMany = vi.fn(async (_args: any) => [
      {
        id: 'order_new', clientId: 'client_1', sellerId: 'seller_1', requestId: 'request_new', offerId: 'offer_new',
        totalMinor: 13000n, createdAt: new Date('2026-12-16T12:00:00.000Z'), status: 'OFFER_ACCEPTED',
        deliveryInfo: '', updatedAt: new Date('2026-12-16T12:00:00.000Z'),
        request: { id: 'request_new', partName: 'Part with no delivery data', location: null, deliveryMethod: null, deliveryPhone: null, governorate: null },
        offer: { id: 'offer_new', brand: 'Test', unitPriceMinor: 13000n, deliveryFeeMinor: 0n, quantity: 1 },
        seller: { id: 'seller_1', sellerProfile: null },
      },
      {
        id: 'order_old', clientId: 'client_1', sellerId: 'seller_1', requestId: 'request_old', offerId: 'offer_old',
        totalMinor: 207500n, createdAt: new Date('2026-12-15T12:00:00.000Z'), status: 'OFFER_ACCEPTED',
        deliveryInfo: '', updatedAt: new Date('2026-12-15T12:00:00.000Z'),
        request: { id: 'request_old', partName: 'Part with delivery data', location: 'Ariana', deliveryMethod: 'DELIVERY', deliveryPhone: '+216 20 123 456', governorate: { name: 'Ariana' } },
        offer: { id: 'offer_old', brand: 'Test', unitPriceMinor: 200500n, deliveryFeeMinor: 7000n, quantity: 1 },
        seller: { id: 'seller_1', sellerProfile: { name: 'Seller', shopName: 'Parts Shop' } },
      },
    ]);
    const target = testApp('client_1', { order: { findMany, count: vi.fn(async (_args: any) => 2) } });
    const response = await request(target.app).get('/api/v1/client/orders').set('Cookie', target.cookie);

    expect(response.status).toBe(200);
    expect(response.body.data.items).toHaveLength(2);
    expect(response.body.data.items[0]).toMatchObject({
      id: 'order_new', total: '13.000', request: { deliveryPhone: null, governorate: null },
      offer: { price: '13.000', deliveryFee: '0.000' },
    });
    expect(response.body.data.items[1]).toMatchObject({
      id: 'order_old', total: '207.500', request: { deliveryPhone: '+216 20 123 456', governorate: { name: 'Ariana' } },
      offer: { price: '200.500', deliveryFee: '7.000' },
    });
    expect(response.body.data.pagination.total).toBe(2);
  });

  it('rejects missing and invalid Client sessions', async () => {
    const target = testApp('client_1', { order: { findMany: vi.fn(async (_args: any) => []) } });
    const missing = await request(target.app).get('/api/v1/client/orders');
    const invalid = await request(target.app).get('/api/v1/client/orders').set('Cookie', `talel_client_session=${newSessionToken()}`);

    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
  });

  it('returns details only through a participant-scoped query', async () => {
    const findFirst = vi.fn(async (_args: any) => null);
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

  it('searches and paginates seller orders using a stable server-side sort', async () => {
    const findMany = vi.fn(async () => []);
    const count = vi.fn(async () => 18);
    const target = testApp('seller_1', { order: { findMany, count } }, 'SELLER');
    const response = await request(target.app).get('/api/v1/seller/orders?page=2&limit=5&search=rotor&sort=amount').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ items: [], pagination: { page: 2, limit: 5, total: 18, totalPages: 4 } });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 5,
      take: 5,
      orderBy: [{ totalMinor: 'desc' }, { id: 'desc' }],
      where: { sellerId: 'seller_1', OR: expect.arrayContaining([
        { id: { contains: 'rotor', mode: 'insensitive' } },
        { request: { is: { partName: { contains: 'rotor', mode: 'insensitive' } } } },
        { offer: { is: { OR: expect.arrayContaining([{ partName: { contains: 'rotor', mode: 'insensitive' } }]) } } },
      ]) },
    }));
    expect(count).toHaveBeenCalledWith({ where: expect.objectContaining({ sellerId: 'seller_1', OR: expect.any(Array) }) });
  });
});
