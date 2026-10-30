import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createRequestRouter } from '../src/marketplace/request-routes.js';

const client: PublicUserRecord = {
  id: 'client_1', email: 'client@example.tn', phone: null, isActive: true, roles: [{ role: 'CLIENT' }],
  clientProfile: { name: 'Client', phone: null, address: null, city: null }, sellerProfile: null,
};

function createTestApp(prisma: object) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const tokenHash = hashSessionToken(token);
  const authStore: AuthStore = {
    findByEmail: async () => null,
    createAccount: async () => client,
    createSession: async () => undefined,
    findSession: async (value) => value === tokenHash ? client : null,
    revokeSession: async () => undefined,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createRequestRouter(config, { authStore, prisma: prisma as PrismaClient }));
  return { app, cookie: `talel_session=${token}` };
}

const validBody = {
  partName: 'Brake pad', category: 'Brakes', referenceUnavailable: true,
  governorate: 'Tunis', location: 'Tunis',
  quantity: 1, condition: 'EITHER', minBudget: '1.250', maxBudget: '20.000',
};

describe('client spare-part request routes', () => {
  it('requires an authenticated Client and an idempotency key before transaction work', async () => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const denied = await request(target.app).post('/api/v1/client/requests').set('Origin', 'http://localhost:3001').send(validBody);
    expect(denied.status).toBe(401);
    const missingKey = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send(validBody);
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects invalid money precision and incomplete references before a database write', async () => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'client-request-001')
      .send({ ...validBody, minBudget: '1.0001', referenceUnavailable: false });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects missing or blank governorate and city before a database write', async () => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const invalidBodies = [
      { ...validBody, governorate: undefined },
      { ...validBody, location: undefined },
      { ...validBody, governorate: '  ' },
      { ...validBody, location: '  ' },
    ];
    for (const [index, body] of invalidBodies.entries()) {
      const response = await request(target.app).post('/api/v1/client/requests')
        .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', `client-request-invalid-location-${index}`)
        .send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('creates a request with an active category and governorate', async () => {
    const record = {
      id: 'request_1', clientId: client.id, partName: 'Brake pad', condition: 'EITHER', quantity: 1,
      minBudgetMinor: 1250n, maxBudgetMinor: 20000n, governorateId: 'gov_1', location: 'Tunis',
      category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 },
    };
    const tx = {
      idempotencyRecord: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => ({ id: 'gov_1' })) },
      marketplaceRequest: { create: vi.fn(async () => ({ id: 'request_1' })), findUnique: vi.fn(async () => record) },
      requestEvent: { create: vi.fn(async () => ({})) },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'client-request-valid')
      .send(validBody);
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ id: 'request_1', governorateId: 'gov_1', location: 'Tunis' });
    expect(tx.governorate.findFirst).toHaveBeenCalledWith({ where: { isActive: true, OR: [{ name: 'Tunis' }, { nameLatin: 'Tunis' }] }, select: { id: true } });
  });

  it('rejects a governorate that is not active', async () => {
    const requestCreate = vi.fn();
    const tx = {
      idempotencyRecord: { findUnique: vi.fn(async () => null) },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => null) },
      marketplaceRequest: { create: requestCreate },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'client-request-invalid-location')
      .send({ ...validBody, governorate: 'Unsupported Place' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_GOVERNORATE');
    expect(requestCreate).not.toHaveBeenCalled();
  });

  it('resolves category and governorate inside the transaction before creating records', async () => {
    const tx = {
      idempotencyRecord: { findUnique: vi.fn(async () => null) },
      category: { findFirst: vi.fn(async () => null) },
    };
    const transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) => callback(tx));
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'client-request-001')
      .send(validBody);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CATEGORY');
    expect(tx.category.findFirst).toHaveBeenCalledOnce();
    expect(transaction).toHaveBeenCalledOnce();
  });

  it('paginates client-owned requests without leaking another client’s records', async () => {
    const row = { id: 'request_1', clientId: client.id, minBudgetMinor: 1000n, maxBudgetMinor: 2500n, createdAt: new Date(), category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 } };
    const findMany = vi.fn(async () => [row]);
    const count = vi.fn(async () => 7);
    const target = createTestApp({ marketplaceRequest: { findMany, count } });
    const response = await request(target.app).get('/api/v1/client/requests?page=2&limit=3').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      items: [{ id: 'request_1', minBudget: '1.000', maxBudget: '2.500' }],
      pagination: { page: 2, limit: 3, total: 7, totalPages: 3 },
    });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 3, take: 3, where: { clientId: client.id } }));
    expect(count).toHaveBeenCalledWith({ where: { clientId: client.id } });
  });

  it('hides detail records owned by another client', async () => {
    const findFirst = vi.fn(async () => null);
    const target = createTestApp({ marketplaceRequest: { findFirst } });
    const response = await request(target.app).get('/api/v1/client/requests/someone-elses-id').set('Cookie', target.cookie);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('REQUEST_NOT_FOUND');
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'someone-elses-id', clientId: client.id } }));
  });

  it('refuses edits once any offer exists and does not attempt an update', async () => {
    const updateMany = vi.fn();
    const tx = {
      marketplaceRequest: { findFirst: vi.fn(async () => ({ status: 'PUBLISHED', _count: { offers: 1 } })), updateMany },
    };
    const target = createTestApp({ $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).patch('/api/v1/client/requests/request_1')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ partName: 'Changed name' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REQUEST_NOT_EDITABLE');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('rejects cancellation after the request has progressed beyond the cancellable states', async () => {
    const updateMany = vi.fn();
    const tx = { marketplaceRequest: { findFirst: vi.fn(async () => ({ status: 'IN_PROGRESS' })), updateMany } };
    const target = createTestApp({ $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests/request_1/cancel')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ reason: 'Changed my mind' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REQUEST_NOT_CANCELLABLE');
    expect(updateMany).not.toHaveBeenCalled();
  });
});
