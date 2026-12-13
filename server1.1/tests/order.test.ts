import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createOrderRouter } from '../src/marketplace/order-routes.js';

function testApp(role: 'CLIENT' | 'SELLER', id: string, prisma: object) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const hash = hashSessionToken(token);
  const user: PublicUserRecord = {
    id, email: `${id}@example.tn`, phone: null, isActive: true, roles: [{ role }],
    clientProfile: role === 'CLIENT' ? { name: 'Client', phone: null, address: null, city: null } : null,
    sellerProfile: role === 'SELLER' ? {
      name: 'Seller', shopName: 'Parts', verificationStatus: 'VERIFIED',
      description: '', address: null, city: null, specialties: [],
    } : null,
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

const baseOrder = { id: 'order_1', clientId: 'client_1', sellerId: 'seller_1', requestId: 'request_1', status: 'OFFER_ACCEPTED', request: { id: 'request_1', status: 'OFFER_ACCEPTED' } };

describe('order workflow routes', () => {
  it('allows only the verified owning seller to confirm an accepted order', async () => {
    const createNotification = vi.fn(async () => ({}));
    const tx = {
      order: { findUnique: vi.fn(async () => baseOrder), updateMany: vi.fn(async () => ({ count: 1 })) },
      orderEvent: { create: vi.fn(async () => ({})) }, notification: { create: createNotification },
      marketplaceRequest: { updateMany: vi.fn(async () => ({ count: 1 })) }, requestEvent: { create: vi.fn(async () => ({})) },
    };
    const prisma = { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) };
    const seller = testApp('SELLER', 'seller_1', prisma);
    const success = await request(seller.app).patch('/api/v1/orders/order_1/status').set('Origin', 'http://localhost:3001').set('Cookie', seller.cookie).send({ status: 'SELLER_CONFIRMED' });
    expect(success.status).toBe(200);
    expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'order_1', status: 'OFFER_ACCEPTED', sellerId: 'seller_1' } }));
    expect(tx.orderEvent.create).toHaveBeenCalledOnce();
    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'client_1', link: '/client/orders/order_1' }) }));

    const stranger = testApp('SELLER', 'seller_2', prisma);
    const denied = await request(stranger.app).patch('/api/v1/orders/order_1/status').set('Origin', 'http://localhost:3001').set('Cookie', stranger.cookie).send({ status: 'SELLER_CONFIRMED' });
    expect(denied.status).toBe(404);
  });

  it('keeps order notifications addressed to a Seller on Seller routes', async () => {
    const createNotification = vi.fn(async () => ({}));
    const tx = {
      order: { findUnique: vi.fn(async () => baseOrder), updateMany: vi.fn(async () => ({ count: 1 })) },
      orderEvent: { create: vi.fn(async () => ({})) }, notification: { create: createNotification },
      marketplaceRequest: { updateMany: vi.fn(async () => ({ count: 1 })) }, requestEvent: { create: vi.fn(async () => ({})) },
    };
    const prisma = { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) };
    const client = testApp('CLIENT', 'client_1', prisma);
    const response = await request(client.app).post('/api/v1/client/orders/order_1/cancel')
      .set('Origin', 'http://localhost:3001').set('Cookie', client.cookie);
    expect(response.status).toBe(200);
    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'seller_1', link: '/seller/orders/order_1' }) }));
  });

  it('dispatches a ready order only for its verified owning seller and records the event', async () => {
    const order = { ...baseOrder, status: 'READY', request: { id: 'request_1', status: 'IN_PROGRESS' }, updatedAt: new Date() };
    const updateMany = vi.fn(async ({ where, data }: { where: { status: string }; data: { status: string } }) => {
      if (where.status !== order.status) return { count: 0 };
      order.status = data.status;
      return { count: 1 };
    });
    const createEvent = vi.fn(async () => ({}));
    const tx = {
      order: { findUnique: vi.fn(async () => ({ ...order, request: { ...order.request } })), updateMany },
      orderEvent: { create: createEvent }, notification: { create: vi.fn(async () => ({})) },
      marketplaceRequest: { updateMany: vi.fn(async () => ({ count: 1 })) }, requestEvent: { create: vi.fn(async () => ({})) },
    };
    const prisma = { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) };
    const seller = testApp('SELLER', 'seller_1', prisma);
    const response = await request(seller.app).post('/api/v1/seller/orders/order_1/events')
      .set('Origin', 'http://localhost:3002').set('Cookie', seller.cookie).send({ status: 'DISPATCHED' });
    expect(response.status).toBe(200);
    expect(order.status).toBe('DISPATCHED');
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'order_1', status: 'READY', sellerId: 'seller_1' }, data: { status: 'DISPATCHED' } }));
    expect(createEvent).toHaveBeenCalledWith({ data: { orderId: 'order_1', actorId: 'seller_1', fromState: 'READY', toState: 'DISPATCHED' } });

    const client = testApp('CLIENT', 'client_1', prisma);
    const denied = await request(client.app).patch('/api/v1/orders/order_1/status')
      .set('Origin', 'http://localhost:3001').set('Cookie', client.cookie).send({ status: 'DISPATCHED' });
    expect(denied.status).toBe(403);
    expect(updateMany).toHaveBeenCalledOnce();
  });

  it('rejects illegal transitions without writing', async () => {
    const updateMany = vi.fn();
    const tx = { order: { findUnique: vi.fn(async () => ({ ...baseOrder, status: 'OFFER_ACCEPTED' })), updateMany }, orderEvent: { create: vi.fn() } };
    const target = testApp('CLIENT', 'client_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).patch('/api/v1/orders/order_1/status').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'COMPLETED' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INVALID_ORDER_TRANSITION');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('validates requested states before database access', async () => {
    const transaction = vi.fn();
    const target = testApp('CLIENT', 'client_1', { $transaction: transaction });
    const response = await request(target.app).patch('/api/v1/orders/order_1/status').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'REFUNDED' });
    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns details only through a participant-scoped query', async () => {
    const findFirst = vi.fn(async () => null);
    const target = testApp('CLIENT', 'client_1', { order: { findFirst } });
    const response = await request(target.app).get('/api/v1/client/orders/order_1').set('Cookie', target.cookie);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ORDER_NOT_FOUND');
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'order_1', clientId: 'client_1' } }));
  });
});
