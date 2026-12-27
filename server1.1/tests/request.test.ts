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
  return { app, cookie: `talel_client_session=${token}` };
}

const validBody = {
  partName: 'Brake pad', category: 'Brakes', referenceUnavailable: true,
  governorate: 'Tunis', location: 'Tunis', deliveryPhone: '+216 20 123 456', vin: '1HGCM82633A004352',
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
      minBudgetMinor: 1250n, maxBudgetMinor: 20000n, governorateId: 'gov_1', location: 'Tunis', deliveryPhone: validBody.deliveryPhone, vin: validBody.vin,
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
    expect(response.body.data).toMatchObject({ minBudget: '1.250', maxBudget: '20.000' });
    expect(tx.marketplaceRequest.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ minBudgetMinor: 1250n, maxBudgetMinor: 20000n, deliveryPhone: validBody.deliveryPhone, vin: validBody.vin }),
    }));
    expect(response.body.data.vin).toBe(validBody.vin);
    expect(tx.governorate.findFirst).toHaveBeenCalledWith({ where: { isActive: true, OR: [{ name: 'Tunis' }, { nameLatin: 'Tunis' }] }, select: { id: true } });
  });

  it('presents legacy fulfillment statuses as accepted without changing stored history', async () => {
    const legacyRequest = {
      id: 'request_legacy', clientId: client.id, status: 'COMPLETED',
      minBudgetMinor: null, maxBudgetMinor: null, category: { id: 'cat_1', name: 'Brakes' },
      images: [], _count: { offers: 0 },
    };
    const target = createTestApp({ marketplaceRequest: { findMany: vi.fn(async () => [legacyRequest]) } });

    const response = await request(target.app).get('/api/v1/client/requests').set('Cookie', target.cookie);

    expect(response.status).toBe(200);
    expect(response.body.data[0].status).toBe('OFFER_ACCEPTED');
    expect(legacyRequest.status).toBe('COMPLETED');
  });

  it('accepts a valid VIN and stores it for the owning Client', async () => {
    const create = vi.fn(async () => ({ id: 'request_vin' }));
    const record = {
      id: 'request_vin', clientId: client.id, partName: 'Brake pad', condition: 'EITHER', quantity: 1,
      minBudgetMinor: 1250n, maxBudgetMinor: 20000n, governorateId: 'gov_1', location: 'Tunis',
      vin: '1HGCM82633A004352', category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 },
    };
    const tx = {
      idempotencyRecord: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => ({ id: 'gov_1' })) },
      marketplaceRequest: { create, findUnique: vi.fn(async () => record) },
      requestEvent: { create: vi.fn(async () => ({})) },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'client-request-with-vin')
      .send({ ...validBody, vin: '1hgcm82633a004352' });
    expect(response.status).toBe(201);
    expect(response.body.data.vin).toBe('1HGCM82633A004352');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ vin: '1HGCM82633A004352' }) }));
  });

  it('keeps a Client’s VIN available on their own request detail response', async () => {
    const findFirst = vi.fn(async () => ({
      id: 'request_vin', clientId: client.id, partName: 'Brake pad', vin: '1HGCM82633A004352',
      minBudgetMinor: null, maxBudgetMinor: null, category: { id: 'cat_1', name: 'Brakes' },
      images: [], _count: { offers: 0 },
    }));
    const target = createTestApp({ marketplaceRequest: { findFirst } });
    const response = await request(target.app).get('/api/v1/client/requests/request_vin').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data.vin).toBe('1HGCM82633A004352');
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'request_vin', clientId: client.id } }));
  });

  it('replays a same-key submission without creating a duplicate and rejects key reuse with different content', async () => {
    let idempotencyRecord: { requestHash: string; response: { requestId: string }; expiresAt: Date } | null = null;
    const requestRecord = {
      id: 'request_once', clientId: client.id, partName: 'Brake pad', condition: 'EITHER', quantity: 1,
      minBudgetMinor: 1250n, maxBudgetMinor: 20000n, governorateId: 'gov_1', location: 'Tunis', deliveryPhone: validBody.deliveryPhone, vin: validBody.vin,
      category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 },
    };
    const createRequest = vi.fn(async () => ({ id: requestRecord.id }));
    const createEvent = vi.fn(async () => ({}));
    const createIdempotencyRecord = vi.fn(async ({ data }: { data: { requestHash: string; response: { requestId: string }; expiresAt: Date } }) => {
      idempotencyRecord = data;
      return {};
    });
    const tx = {
      idempotencyRecord: {
        findUnique: vi.fn(async () => idempotencyRecord),
        create: createIdempotencyRecord,
      },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => ({ id: 'gov_1' })) },
      marketplaceRequest: { create: createRequest, findUnique: vi.fn(async () => requestRecord) },
      requestEvent: { create: createEvent },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const submit = (body: typeof validBody) => request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'client-request-replay')
      .send(body);

    const first = await submit(validBody);
    const duplicate = await submit(validBody);
    const keyConflict = await submit({ ...validBody, partName: 'Different part' });

    expect(first.status).toBe(201);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.id).toBe('request_once');
    expect(keyConflict.status).toBe(409);
    expect(keyConflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(createRequest).toHaveBeenCalledOnce();
    expect(createEvent).toHaveBeenCalledOnce();
    expect(createIdempotencyRecord).toHaveBeenCalledOnce();
  });

  it('notifies only approved sellers covering the requested make, without exposing Client details, and avoids replay duplicates', async () => {
    let idempotencyRecord: { requestHash: string; response: { requestId: string }; expiresAt: Date } | null = null;
    const privateVin = '1HGCM82633A004352';
    const record = {
      id: 'request_make', clientId: client.id, partName: 'Brake pad', vehicleMake: 'Peugeot', vehicleModel: '208', vehicleYear: 2022,
      condition: 'NEW', quantity: 1, vin: privateVin, minBudgetMinor: null, maxBudgetMinor: null,
      category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 },
    };
    const sellerProfiles = [
      { userId: 'seller_peugeot', supportedMakes: ['peugeot'], verificationStatus: 'APPROVED' },
      { userId: 'seller_multi_make', supportedMakes: ['PEUGEOT', 'Renault'], verificationStatus: 'VERIFIED' },
      { userId: 'seller_renault', supportedMakes: ['Renault'], verificationStatus: 'APPROVED' },
    ];
    const sellerQuery = vi.fn(async (_query: TemplateStringsArray, requestedMake: string) => sellerProfiles
      .filter((profile) => profile.supportedMakes.some((make) => make.trim().toLowerCase() === requestedMake.trim().toLowerCase()) && ['APPROVED', 'VERIFIED'].includes(profile.verificationStatus))
      .map(({ userId }) => ({ userId })));
    const notificationCreate = vi.fn(async ({ data }: { data: Record<string, string> }) => ({ id: `notification_${data.userId}`, ...data }));
    const requestCreate = vi.fn(async () => ({ id: record.id }));
    const tx = {
      idempotencyRecord: {
        findUnique: vi.fn(async () => idempotencyRecord),
        create: vi.fn(async ({ data }: { data: typeof idempotencyRecord }) => { idempotencyRecord = data; return {}; }),
      },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => ({ id: 'gov_1' })) },
      $queryRaw: sellerQuery,
      notification: { create: notificationCreate },
      marketplaceRequest: { create: requestCreate, findUnique: vi.fn(async () => record) },
      requestEvent: { create: vi.fn(async () => ({})) },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const submit = () => request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'make-notification-once')
      .send({ ...validBody, vehicleMake: 'Peugeot', vehicleModel: '208', vin: privateVin });

    const first = await submit();
    const duplicate = await submit();

    expect(first.status).toBe(201);
    expect(duplicate.status).toBe(200);
    expect(sellerQuery).toHaveBeenCalledOnce();
    expect(sellerQuery.mock.calls[0]?.[0].join(' ')).toContain('lower(btrim(supported.make))');
    expect(sellerQuery.mock.calls[0]?.[1]).toBe('Peugeot');
    expect(notificationCreate).toHaveBeenCalledTimes(2);
    const notificationData = notificationCreate.mock.calls.map(([input]) => input.data);
    expect(notificationData).toHaveLength(2);
    expect(notificationData).toMatchObject([
      { userId: 'seller_peugeot', type: 'NEW_REQUEST', title: 'Nouvelle demande pour Peugeot', link: '/seller/requests/request_make' },
      { userId: 'seller_multi_make', type: 'NEW_REQUEST', title: 'Nouvelle demande pour Peugeot', link: '/seller/requests/request_make' },
    ]);
    expect(notificationData.map((item) => item.userId)).toEqual(['seller_peugeot', 'seller_multi_make']);
    expect(notificationData.filter((item) => item.userId === 'seller_multi_make')).toHaveLength(1);
    expect(JSON.stringify(notificationData)).not.toContain(privateVin);
    expect(JSON.stringify(notificationData)).not.toContain(client.email);
    expect(JSON.stringify(notificationData)).not.toContain(client.id);
    expect(requestCreate).toHaveBeenCalledOnce();
  });

  it.each([
    ['a different make', [{ userId: 'seller_renault', supportedMakes: ['Renault'], verificationStatus: 'APPROVED' }]],
    ['a partial make name', [{ userId: 'seller_partial', supportedMakes: ['Peugeot 208'], verificationStatus: 'APPROVED' }]],
    ['an unapproved seller', [{ userId: 'seller_pending', supportedMakes: ['Peugeot'], verificationStatus: 'PENDING_VERIFICATION' }]],
    ['empty make preferences', [{ userId: 'seller_empty', supportedMakes: [], verificationStatus: 'APPROVED' }]],
    ['no sellers', []],
  ])('does not create a make notification for %s', async (_scenario, profiles) => {
    const notificationCreate = vi.fn(async (_input: { data: Record<string, string> }) => ({ id: 'notification_no_match' }));
    const sellerQuery = vi.fn(async (_query: TemplateStringsArray, requestedMake: string) => profiles
      .filter((profile) => profile.supportedMakes.some((make) => make.trim().toLowerCase() === requestedMake.trim().toLowerCase()) && ['APPROVED', 'VERIFIED'].includes(profile.verificationStatus))
      .map(({ userId }) => ({ userId })));
    const tx = {
      idempotencyRecord: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => ({ id: 'gov_1' })) },
      $queryRaw: sellerQuery,
      notification: { create: notificationCreate },
      marketplaceRequest: {
        create: vi.fn(async () => ({ id: 'request_no_match' })),
        findUnique: vi.fn(async () => ({ id: 'request_no_match', clientId: client.id, partName: validBody.partName, vehicleMake: 'Peugeot', minBudgetMinor: null, maxBudgetMinor: null, category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 } })),
      },
      requestEvent: { create: vi.fn(async () => ({})) },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', `make-no-match-${profiles.length}`)
      .send({ ...validBody, vehicleMake: 'Peugeot' });
    expect(response.status).toBe(201);
    expect(sellerQuery).toHaveBeenCalledOnce();
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it('rejects a malformed VIN before database work when one is provided', async () => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'client-request-bad-vin')
      .send({ ...validBody, vin: 'INVALID-VIN' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['125', 125000n, '125.000'],
    ['125.5', 125500n, '125.500'],
    ['125.750', 125750n, '125.750'],
    ['0.001', 1n, '0.001'],
    ['0', 0n, '0.000'],
    ['1000000', 1000000000n, '1000000.000'],
    ['999999.999', 999999999n, '999999.999'],
  ])('stores and serializes %s TND exactly as integer millimes', async (amount, expectedMinor, expectedText) => {
    let storedMin = 0n;
    let storedMax = 0n;
    const tx = {
      idempotencyRecord: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => ({ id: 'gov_1' })) },
      marketplaceRequest: {
        create: vi.fn(async ({ data }: { data: { minBudgetMinor: bigint | null; maxBudgetMinor: bigint | null } }) => {
          storedMin = data.minBudgetMinor ?? 0n;
          storedMax = data.maxBudgetMinor ?? 0n;
          return { id: 'request_1' };
        }),
        findUnique: vi.fn(async () => ({
          id: 'request_1', minBudgetMinor: storedMin, maxBudgetMinor: storedMax,
          category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 },
        })),
      },
      requestEvent: { create: vi.fn(async () => ({})) },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', `request-budget-${String(expectedMinor)}`)
      .send({ ...validBody, minBudget: amount, maxBudget: amount });
    expect(response.status).toBe(201);
    expect(storedMin).toBe(expectedMinor);
    expect(storedMax).toBe(expectedMinor);
    expect(response.body.data).toMatchObject({ minBudget: expectedText, maxBudget: expectedText });
  });

  it('stores blank and null request budgets as unspecified null values', async () => {
    const create = vi.fn(async () => ({ id: 'request_1' }));
    const tx = {
      idempotencyRecord: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
      category: { findFirst: vi.fn(async () => ({ id: 'cat_1' })) },
      governorate: { findFirst: vi.fn(async () => ({ id: 'gov_1' })) },
      marketplaceRequest: {
        create,
        findUnique: vi.fn(async () => ({ id: 'request_1', minBudgetMinor: null, maxBudgetMinor: null, category: { id: 'cat_1', name: 'Brakes' }, images: [], _count: { offers: 0 } })),
      },
      requestEvent: { create: vi.fn(async () => ({})) },
    };
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'request-budget-null')
      .send({ ...validBody, minBudget: '  ', maxBudget: null });
    expect(response.status).toBe(201);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ minBudgetMinor: null, maxBudgetMinor: null }),
    }));
    expect(response.body.data).toMatchObject({ minBudget: null, maxBudget: null });
  });

  it.each(['-0.001', 'malformed', '1.0001', '1000000.001'])('rejects invalid create budget %s before opening a transaction', async (amount) => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', `invalid-budget-${amount.replaceAll('.', '-')}`)
      .send({ ...validBody, vin: '1HGCM82633A004352', minBudget: amount });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects a reversed create range before opening a transaction', async () => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'reversed-budget-range')
      .send({ ...validBody, vin: '1HGCM82633A004352', minBudget: '125.751', maxBudget: '125.750' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects numeric JSON budget values so monetary precision is supplied as a decimal string', async () => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).post('/api/v1/client/requests')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Idempotency-Key', 'numeric-budget-rejected')
      .send({ ...validBody, vin: '1HGCM82633A004352', minBudget: 125.75 });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(['-1', 'malformed', '1.0001', '1000000.001'])('rejects invalid PATCH budget %s before opening a transaction', async (amount) => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).patch('/api/v1/client/requests/request_1')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ minBudget: amount });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_BUDGET');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('validates a partial PATCH against the persisted budget counterpart and preserves stored values on failure', async () => {
    const persisted = { minBudgetMinor: 125750n, maxBudgetMinor: 130000n };
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) => callback({
      marketplaceRequest: {
        findFirst: vi.fn(async () => ({ status: 'PUBLISHED', ...persisted, _count: { offers: 0 } })),
        updateMany,
      },
    }));
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).patch('/api/v1/client/requests/request_1')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ minBudget: '130.001' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_BUDGET');
    expect(updateMany).not.toHaveBeenCalled();
    expect(persisted).toEqual({ minBudgetMinor: 125750n, maxBudgetMinor: 130000n });
  });

  it('leaves omitted PATCH budget fields unchanged and explicitly null clears the supplied field', async () => {
    let current = { minBudgetMinor: 125750n as bigint | null, maxBudgetMinor: 130000n as bigint | null };
    const updatedRecords: Array<typeof current> = [];
    const updateMany = vi.fn(async ({ data }: { data: Partial<typeof current> }) => {
      current = { ...current, ...data };
      updatedRecords.push(current);
      return { count: 1 };
    });
    const findFirst = vi.fn(async () => ({
      id: 'request_1', status: 'PUBLISHED', ...current, _count: { offers: 0 },
      category: { id: 'cat_1', name: 'Brakes' }, images: [],
    }));
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback({ marketplaceRequest: { findFirst, updateMany } }) });
    const response = await request(target.app).patch('/api/v1/client/requests/request_1')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ minBudget: null });
    expect(response.status).toBe(200);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { minBudgetMinor: null },
    }));
    expect(Object.keys(updateMany.mock.calls[0]![0].data)).toEqual(['minBudgetMinor']);
    expect(response.body.data).toMatchObject({ minBudget: null, maxBudget: '130.000' });
    expect(updatedRecords).toHaveLength(1);
  });

  it('preserves existing budgets when a conditional PATCH update loses a race', async () => {
    const persisted = { minBudgetMinor: 125750n, maxBudgetMinor: 130000n };
    const updateMany = vi.fn(async () => ({ count: 0 }));
    const target = createTestApp({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback({
      marketplaceRequest: {
        findFirst: vi.fn(async () => ({ id: 'request_1', status: 'PUBLISHED', ...persisted, _count: { offers: 0 } })),
        updateMany,
      },
    }) });
    const response = await request(target.app).patch('/api/v1/client/requests/request_1')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ maxBudget: '140.000' });
    expect(response.status).toBe(409);
    expect(persisted).toEqual({ minBudgetMinor: 125750n, maxBudgetMinor: 130000n });
    expect(updateMany).toHaveBeenCalledOnce();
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
    const tx = { marketplaceRequest: { findFirst: vi.fn(async () => ({ status: 'CANCELLED' })), updateMany } };
    const target = createTestApp({ $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/requests/request_1/cancel')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ reason: 'Changed my mind' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REQUEST_NOT_CANCELLABLE');
    expect(updateMany).not.toHaveBeenCalled();
  });
});
