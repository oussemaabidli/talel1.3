import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createOfferRouter } from '../src/marketplace/offer-routes.js';

function appAs(role: 'CLIENT' | 'SELLER', userId: string, prisma: object, now?: () => Date) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const hash = hashSessionToken(token);
  const user: PublicUserRecord = { id: userId, email: `${userId}@example.tn`, phone: null, isActive: true, roles: [{ role }], clientProfile: role === 'CLIENT' ? { name: 'Client', phone: null, address: null, city: null } : null,   sellerProfile: role === 'SELLER' ? {
    name: 'Seller', shopName: 'Shop', verificationStatus: 'VERIFIED',
    description: '', address: null, city: null, specialties: [],
  } : null };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (value) => value === hash ? user : null, revokeSession: async () => undefined };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createOfferRouter(config, { authStore, prisma: prisma as PrismaClient, ...(now ? { now } : {}) }));
  return { app, cookie: `talel_${role.toLowerCase()}_session=${token}` };
}

describe('offer acceptance concurrency guard', () => {
  it('does not expose a Client–Seller conversation creation endpoint', async () => {
    const target = appAs('CLIENT', 'client_1', {});
    const response = await request(target.app).post('/api/v1/client/offers/offer_1/conversation')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({});
    expect(response.status).toBe(404);
  });

  it('omits Client VIN and exact delivery address from Seller request list and detail responses', async () => {
    const privateVin = '1HGCM82633A004352';
    const row = {
      id: 'request_1', clientId: 'client_1', partName: 'Brake pad', brand: null,
      vehicleMake: 'Honda', vehicleModel: 'Accord', vehicleEngine: null, vehicleYear: 2020,
      oemReference: null, referenceUnavailable: true, condition: 'EITHER', quantity: 1,
      description: '', location: '12 Example Street, Tunis', deliveryMethod: 'DELIVERY', status: 'IN_PROGRESS',
      createdAt: new Date('2026-10-29T12:00:00Z'), updatedAt: new Date('2026-10-29T12:00:00Z'),
      registrationPhotoSharedAt: null, minBudgetMinor: 1000n, maxBudgetMinor: 5000n,
      vin: privateVin, category: { id: 'cat_1', name: 'Brakes' }, governorate: { name: 'Tunis' },
      images: [], _count: { offers: 0 },
    };
    const findMany = vi.fn(async (_args: any) => [row]);
    const findFirst = vi.fn(async (_args: any) => row);
    const target = appAs('SELLER', 'seller_1', {
      marketplaceRequest: { findMany, findFirst, count: vi.fn(async () => 1) },
    });

    const list = await request(target.app).get('/api/v1/seller/requests').set('Cookie', target.cookie);
    const detail = await request(target.app).get('/api/v1/seller/requests/request_1').set('Cookie', target.cookie);

    expect(list.status).toBe(200);
    expect(detail.status).toBe(200);
    expect(list.body.data.items[0]).not.toHaveProperty('vin');
    expect(detail.body.data).not.toHaveProperty('vin');
    expect(list.body.data.items[0].status).toBe('OFFER_ACCEPTED');
    expect(detail.body.data.status).toBe('OFFER_ACCEPTED');
    expect(list.body.data.items[0]).not.toHaveProperty('location');
    expect(detail.body.data).not.toHaveProperty('location');
    expect(JSON.stringify(list.body)).not.toContain(privateVin);
    expect(JSON.stringify(detail.body)).not.toContain(privateVin);
    expect(JSON.stringify(list.body)).not.toContain('12 Example Street');
    expect(JSON.stringify(detail.body)).not.toContain('12 Example Street');
    expect(list.body.data.items[0].governorate).toEqual({ name: 'Tunis' });
    expect(detail.body.data.governorate).toEqual({ name: 'Tunis' });
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({ select: expect.not.objectContaining({ vin: true }) });
    expect(findFirst.mock.calls[0]?.[0]).toMatchObject({ select: expect.not.objectContaining({ vin: true }) });
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({ select: expect.not.objectContaining({ location: true }) });
    expect(findFirst.mock.calls[0]?.[0]).toMatchObject({ select: expect.not.objectContaining({ location: true }) });
  });

  it('omits VIN from request objects nested in Seller offer responses', async () => {
    const privateVin = '1HGCM82633A004352';
    const row = {
      id: 'offer_1', sellerId: 'seller_1', requestId: 'request_1', unitPriceMinor: 1000n,
      deliveryFeeMinor: 0n, quantity: 1, status: 'PENDING', createdAt: new Date(),
      request: { id: 'request_1', partName: 'Brake pad', status: 'COMPLETED', clientId: 'client_1', vin: privateVin },
    };
    const sellerOfferFindMany = vi.fn(async (_args: any) => [row]);
    const target = appAs('SELLER', 'seller_1', {
      $transaction: (callback: (tx: any) => Promise<unknown>) => callback({ offer: { findMany: vi.fn(async () => []) } }),
      offer: { findMany: sellerOfferFindMany, count: vi.fn(async () => 1), groupBy: vi.fn(async () => [{ status: 'PENDING', _count: { _all: 1 } }]) },
    });
    const response = await request(target.app).get('/api/v1/seller/offers').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data[0].request).not.toHaveProperty('vin');
    expect(response.body.data[0].request.status).toBe('OFFER_ACCEPTED');
    expect(JSON.stringify(response.body)).not.toContain(privateVin);
    expect(sellerOfferFindMany.mock.calls[0]?.[0]).toMatchObject({ include: { request: { select: expect.not.objectContaining({ vin: true }) } } });
  });

  it('filters and paginates seller requests using live categories and matching conditions', async () => {
    const row = {
      id: 'request_1', clientId: 'client_1', partName: 'Rotor', brand: null, vehicleMake: 'Toyota', vehicleModel: 'Corolla', vehicleEngine: null, vehicleYear: 2021,
      oemReference: null, referenceUnavailable: true, condition: 'EITHER', quantity: 2, description: '', deliveryMethod: null,
      status: 'PUBLISHED', createdAt: new Date(), updatedAt: new Date(), registrationPhotoSharedAt: null, minBudgetMinor: null, maxBudgetMinor: null,
      category: { id: 'category_1', name: 'Brakes' }, governorate: null, images: [], _count: { offers: 0 },
    };
    const findMany = vi.fn(async () => [row]);
    const count = vi.fn(async () => 7);
    const categoryFindMany = vi.fn(async () => [{ name: 'Brakes' }, { name: 'Body Parts' }]);
    const target = appAs('SELLER', 'seller_1', { marketplaceRequest: { findMany, count }, category: { findMany: categoryFindMany } });

    const response = await request(target.app).get('/api/v1/seller/requests?page=2&limit=5&search=Toyota&category=Brakes&vehicleMake=Toyota&condition=USED').set('Cookie', target.cookie);
    const options = await request(target.app).get('/api/v1/seller/request-filter-options').set('Cookie', target.cookie);

    expect(response.status).toBe(200);
    expect(response.body.data.pagination).toEqual({ page: 2, limit: 5, total: 7, totalPages: 2 });
    expect(response.body.data.items).toHaveLength(1);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 5, take: 5, where: expect.objectContaining({
      category: { is: { name: { equals: 'Brakes', mode: 'insensitive' } } }, vehicleMake: { equals: 'Toyota', mode: 'insensitive' }, condition: { in: ['USED', 'EITHER'] },
      OR: expect.arrayContaining([expect.objectContaining({ vehicleMake: { contains: 'Toyota', mode: 'insensitive' } })]),
    }) }));
    expect(options.status).toBe(200);
    expect(options.body.data.categories).toEqual(['Brakes', 'Body Parts']);
    expect(categoryFindMany).toHaveBeenCalledWith({ where: { isActive: true }, select: { name: true }, orderBy: { name: 'asc' } });
  });

  it('walks request pages without duplicate or missing records when creation times tie', async () => {
    const ordered = Array.from({ length: 45 }, (_, index) => ({
      id: `request_${String(index).padStart(2, '0')}`, clientId: 'client_1', partName: `Part ${index}`, brand: null, vehicleMake: 'Toyota', vehicleModel: 'Corolla', vehicleEngine: null, vehicleYear: 2021,
      oemReference: null, referenceUnavailable: true, condition: 'NEW', quantity: 1, description: '', deliveryMethod: null,
      status: 'PUBLISHED', createdAt: new Date('2026-12-01T00:00:00.000Z'), updatedAt: new Date('2026-12-01T00:00:00.000Z'), registrationPhotoSharedAt: null, minBudgetMinor: null, maxBudgetMinor: null,
      category: { id: 'category_1', name: 'Brakes' }, governorate: null, images: [], _count: { offers: 0 },
    })).reverse();
    const findMany = vi.fn(async ({ skip = 0, take = 20 }: { skip?: number; take?: number }) => ordered.slice(skip, skip + take));
    const target = appAs('SELLER', 'seller_1', { marketplaceRequest: { findMany, count: vi.fn(async () => ordered.length) } });
    const pages = await Promise.all([1, 2, 3].map((page) => request(target.app).get(`/api/v1/seller/requests?page=${page}&limit=20`).set('Cookie', target.cookie)));
    const ids = pages.flatMap((page) => page.body.data.items.map((item: { id: string }) => item.id));
    expect(pages.every((page) => page.status === 200)).toBe(true);
    expect(new Set(ids).size).toBe(45);
    expect(ids.sort()).toEqual(Array.from({ length: 45 }, (_, index) => `request_${String(index).padStart(2, '0')}`));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }));
  });

  it.each([
    ['quantity below', 'NEW', 1, 'NEW'],
    ['quantity above', 'NEW', 3, 'NEW'],
    ['incompatible condition', 'NEW', 2, 'USED'],
  ])('rejects an offer with %s at the API boundary', async (_label, requestedCondition, offeredQuantity, offeredCondition) => {
    const create = vi.fn();
    const tx = {
      sellerProfile: { findUnique: vi.fn(async () => ({ verificationStatus: 'VERIFIED' })) },
      marketplaceRequest: { findUnique: vi.fn(async () => ({ id: 'request_1', clientId: 'client_1', status: 'PUBLISHED', quantity: 2, condition: requestedCondition, partName: 'Rotor' })) },
      offer: { findMany: vi.fn(async () => []), create, updateMany: vi.fn() },
    };
    const target = appAs('SELLER', 'seller_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/seller/offers').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie)
      .send({ requestId: 'request_1', partName: 'Rotor', condition: offeredCondition, price: '10.000', quantity: offeredQuantity });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('OFFER_MISMATCH');
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['specific request accepts either offer', 'NEW', 'EITHER'],
    ['either request accepts a specific offer', 'EITHER', 'USED'],
  ])('accepts compatible condition semantics when %s', async (_label, requestedCondition, offeredCondition) => {
    const created = { id: 'offer_1', sellerId: 'seller_1', requestId: 'request_1', partName: 'Rotor', condition: offeredCondition, unitPriceMinor: 10000n, deliveryFeeMinor: 0n, quantity: 2, status: 'PENDING', expiresAt: new Date(), request: { id: 'request_1', partName: 'Rotor', status: 'PUBLISHED' } };
    const tx = {
      sellerProfile: { findUnique: vi.fn(async () => ({ verificationStatus: 'VERIFIED' })) },
      marketplaceRequest: { findUnique: vi.fn(async () => ({ id: 'request_1', clientId: 'client_1', status: 'PUBLISHED', quantity: 2, condition: requestedCondition, partName: 'Rotor' })), updateMany: vi.fn(async () => ({ count: 1 })) },
      offer: { findMany: vi.fn(async () => []), create: vi.fn(async () => created), updateMany: vi.fn() },
      offerEvent: { create: vi.fn(async () => ({})) }, notification: { create: vi.fn(async () => ({})) },
    };
    const target = appAs('SELLER', 'seller_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/seller/offers').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie)
      .send({ requestId: 'request_1', partName: 'Rotor', condition: offeredCondition, price: '10.000', quantity: 2 });
    expect(response.status).toBe(201);
    expect(tx.offer.create).toHaveBeenCalledOnce();
  });

  it('filters and paginates seller offers on the API while returning full status totals', async () => {
    const findMany = vi.fn(async () => []);
    const count = vi.fn(async () => 6);
    const groupBy = vi.fn(async () => [{ status: 'PENDING', _count: { _all: 4 } }, { status: 'ACCEPTED', _count: { _all: 2 } }]);
    const target = appAs('SELLER', 'seller_1', {
      $transaction: (callback: (tx: any) => Promise<unknown>) => callback({ offer: { findMany: vi.fn(async () => []) } }),
      offer: { findMany, count, groupBy },
    });
    const response = await request(target.app).get('/api/v1/seller/offers?page=2&limit=3&search=rotor&status=PENDING&sort=price').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    expect(response.body.pagination).toEqual({ page: 2, limit: 3, total: 6, totalPages: 2 });
    expect(response.body.statusCounts).toEqual({ PENDING: 4, ACCEPTED: 2 });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 3, take: 3, orderBy: [{ unitPriceMinor: 'desc' }, { id: 'desc' }], where: expect.objectContaining({ sellerId: 'seller_1', status: 'PENDING' }) }));
    expect(count).toHaveBeenCalledWith({ where: expect.objectContaining({ status: 'PENDING', sellerId: 'seller_1' }) });
    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerId: 'seller_1' } }));
  });

  it('returns a conflict and aborts the transaction when the request state loses a race', async () => {
    let transactionRejected = false;
    const updateRequest = vi.fn(async () => ({ count: 0 }));
    const createOrder = vi.fn();
    const tx = {
      offer: {
        findFirst: vi.fn(async () => ({ id: 'offer_1', requestId: 'request_1', sellerId: 'seller_1', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000), quantity: 1, unitPriceMinor: 1000n, deliveryFeeMinor: 0n, request: { id: 'request_1', clientId: 'client_1', status: 'OFFERS_RECEIVED', partName: 'Part' } })),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      marketplaceRequest: { updateMany: updateRequest },
      order: { create: createOrder },
    };
    const prisma = { $transaction: async (callback: (tx: any) => Promise<unknown>) => {
      try { return await callback(tx); } catch (caught) { transactionRejected = true; throw caught; }
    } };
    const target = appAs('CLIENT', 'client_1', prisma);
    const response = await request(target.app).post('/api/v1/client/offers/offer_1/accept')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({});
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('OFFER_NOT_ACCEPTABLE');
    expect(transactionRejected).toBe(true);
    expect(updateRequest).toHaveBeenCalledOnce();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('creates a seller offer transactionally and records its event and client notification', async () => {
    const created = { id: 'offer_1', sellerId: 'seller_1', requestId: 'request_1', partName: 'Brake pad', condition: 'NEW', unitPriceMinor: 10500n, deliveryFeeMinor: 0n, quantity: 1, status: 'PENDING', expiresAt: new Date('2026-11-01T00:00:00Z'), request: { id: 'request_1', partName: 'Brakes', status: 'PUBLISHED' } };
    const tx = {
      sellerProfile: { findUnique: vi.fn(async () => ({ verificationStatus: 'VERIFIED' })) },
      marketplaceRequest: { findUnique: vi.fn(async () => ({ id: 'request_1', clientId: 'client_1', status: 'PUBLISHED', quantity: 1, condition: 'NEW', partName: 'Brakes' })), updateMany: vi.fn(async () => ({ count: 1 })) },
      offer: { findMany: vi.fn(async () => []), create: vi.fn(async () => created), updateMany: vi.fn() },
      offerEvent: { create: vi.fn(async () => ({})) }, notification: { create: vi.fn(async () => ({})) },
    };
    const target = appAs('SELLER', 'seller_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) }, () => new Date('2026-10-25T00:00:00Z'));
    const response = await request(target.app).post('/api/v1/seller/offers').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie)
      .send({ requestId: 'request_1', partName: 'Brake pad', condition: 'NEW', price: '10.500', quantity: 1 });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ id: 'offer_1', price: '10.500', deliveryFee: '0.000' });
    expect(tx.offerEvent.create).toHaveBeenCalledOnce();
    expect(tx.notification.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'client_1', type: 'OFFER_RECEIVED' }) }));
  });

  it('updates and withdraws only a seller-owned pending offer', async () => {
    const current = { id: 'offer_1', status: 'PENDING', sellerId: 'seller_1', quantity: 1, condition: 'NEW', unitPriceMinor: 1000n, deliveryFeeMinor: 2500n, partName: 'Brake pad', brand: 'Parts', referenceNumber: 'BP-42', warranty: '12 months', estimatedDelivery: 'In Stock', description: 'Fits synthetic QA request', createdAt: new Date(), expiresAt: new Date('2026-10-26T00:00:00Z'), request: { quantity: 1, condition: 'NEW', status: 'OFFERS_RECEIVED' } };
    const updateMany = vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(current, data); return { count: 1 }; });
    const tx = {
      offer: { findFirst: vi.fn(async () => current), updateMany, findUnique: vi.fn(async () => current) },
      offerEvent: { create: vi.fn(async () => ({})) },
    };
    const target = appAs('SELLER', 'seller_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) }, () => new Date('2026-10-25T12:00:00Z'));
    const update = await request(target.app).put('/api/v1/seller/offers/offer_1').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ price: '2.000', partName: 'Updated part' });
    expect(update.status).toBe(200);
    expect(update.body.data.price).toBe('2.000');
    expect(current.unitPriceMinor).toBe(2000n);
    expect(current).toMatchObject({ deliveryFeeMinor: 2500n, partName: 'Updated part', brand: 'Parts', referenceNumber: 'BP-42', warranty: '12 months', estimatedDelivery: 'In Stock', description: 'Fits synthetic QA request' });
    const withdrawal = await request(target.app).patch('/api/v1/seller/offers/offer_1').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'WITHDRAWN' });
    expect(withdrawal.status).toBe(200);
    expect(withdrawal.body.data.status).toBe('WITHDRAWN');
    expect(current.status).toBe('WITHDRAWN');
    expect(tx.offerEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ fromState: 'PENDING', toState: 'WITHDRAWN' }) }));
    const writesAfterWithdrawal = updateMany.mock.calls.length;
    const updateAfterWithdrawal = await request(target.app).put('/api/v1/seller/offers/offer_1').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ price: '3.000' });
    const withdrawalAfterWithdrawal = await request(target.app).patch('/api/v1/seller/offers/offer_1').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'WITHDRAWN' });
    expect(updateAfterWithdrawal.status).toBe(409);
    expect(withdrawalAfterWithdrawal.status).toBe(409);
    expect(updateMany).toHaveBeenCalledTimes(writesAfterWithdrawal);
  });

  it('does not allow another seller to update or withdraw an offer', async () => {
    const current = { id: 'offer_1', status: 'PENDING', sellerId: 'seller_1' };
    const updateMany = vi.fn();
    const tx = {
      offer: { findFirst: vi.fn(async ({ where }: { where: { sellerId: string } }) => where.sellerId === current.sellerId ? current : null), updateMany },
      offerEvent: { create: vi.fn() },
    };
    const target = appAs('SELLER', 'seller_2', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const update = await request(target.app).put('/api/v1/seller/offers/offer_1').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ price: '2.000' });
    const withdrawal = await request(target.app).patch('/api/v1/seller/offers/offer_1').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'WITHDRAWN' });
    expect(update.status).toBe(404);
    expect(withdrawal.status).toBe(404);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('expires pending offers deterministically while listing for a client', async () => {
    const now = new Date('2026-10-25T12:00:00Z');
    const tx = {
      offer: { findMany: vi.fn(async () => [{ id: 'offer_expired', sellerId: 'seller_1', request: { clientId: 'client_1' } }]), updateMany: vi.fn(async () => ({ count: 1 })) },
      offerEvent: { create: vi.fn(async () => ({})) },
      notification: { create: vi.fn(async () => ({})) },
    };
    const prisma = {
      $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx),
      offer: { findMany: vi.fn(async () => []) },
    };
    const target = appAs('CLIENT', 'client_1', prisma, () => now);
    const response = await request(target.app).get('/api/v1/client/offers').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(tx.offer.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { request: { clientId: 'client_1' }, status: 'PENDING', expiresAt: { lte: now } } }));
    expect(tx.offerEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ offerId: 'offer_expired', toState: 'EXPIRED' }) }));
  });

  it('accepts one offer and rejects competing offers atomically', async () => {
    const competitor = { id: 'offer_2', sellerId: 'seller_2' };
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const tx = {
      offer: {
        findFirst: vi.fn(async () => ({ id: 'offer_1', requestId: 'request_1', sellerId: 'seller_1', status: 'PENDING', expiresAt: new Date('2026-10-25T13:00:00Z'), quantity: 1, unitPriceMinor: 10500n, deliveryFeeMinor: 1000n, request: { id: 'request_1', clientId: 'client_1', status: 'OFFERS_RECEIVED', partName: 'Brakes' } })),
        updateMany,
        findMany: vi.fn(async () => [competitor]),
      },
      marketplaceRequest: { updateMany: vi.fn(async () => ({ count: 1 })) },
      offerEvent: { create: vi.fn(async () => ({})) }, requestEvent: { create: vi.fn(async () => ({})) },
      order: { create: vi.fn(async () => ({ id: 'order_1', totalMinor: 11500n, offer: { unitPriceMinor: 10500n, deliveryFeeMinor: 1000n } })) },
      notification: { create: vi.fn(async () => ({})) },
    };
    const target = appAs('CLIENT', 'client_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) }, () => new Date('2026-10-25T12:00:00Z'));
    const response = await request(target.app).post('/api/v1/client/offers/offer_1/accept').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({});
    expect(response.status).toBe(201);
    expect(response.body.data.total).toBe('11.500');
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'offer_2', status: 'PENDING' }, data: { status: 'REJECTED' } }));
    expect(tx.offerEvent.create).toHaveBeenCalledTimes(2);
    expect(tx.notification.create).toHaveBeenCalledTimes(2);
  });

  it('lets only the owning client reject an offer that is still pending', async () => {
    const tx = {
      offer: { findFirst: vi.fn(async () => ({ status: 'PENDING', sellerId: 'seller_1' })), updateMany: vi.fn(async () => ({ count: 1 })) },
      offerEvent: { create: vi.fn(async () => ({})) }, notification: { create: vi.fn(async () => ({})) },
    };
    const target = appAs('CLIENT', 'client_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/offers/offer_1/reject').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({});
    expect(response.status).toBe(200);
    expect(tx.offer.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'offer_1', request: { clientId: 'client_1' } } }));
    expect(tx.notification.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'seller_1', type: 'OFFER_REJECTED' }) }));
  });
});
