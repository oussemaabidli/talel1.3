import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createAdminRouter } from '../src/marketplace/admin-routes.js';

const testHostStepUp = { ACCOUNT_STATUS: (_request: express.Request, _response: express.Response, next: express.NextFunction) => next(), SELLER_DECISION: (_request: express.Request, _response: express.Response, next: express.NextFunction) => next() };

function hostApp(role: 'HOST' | 'CLIENT', id: string, prisma: object) {
  const config = parseConfig({ NODE_ENV: 'test' }); const token = newSessionToken(); const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = { id, email: `${id}@example.tn`, phone: null, isActive: true, roles: [{ role }], clientProfile: role === 'CLIENT' ? { name: 'Client', phone: null, address: null, city: null } : null, sellerProfile: null };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express(); app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createAdminRouter(config, { authStore, prisma: prisma as PrismaClient, hostStepUp: testHostStepUp }));
  return { app, cookie: `talel_${role === 'HOST' ? 'admin' : 'client'}_session=${token}` };
}

describe('Host moderation routes', () => {
  it('denies non-Host moderation before querying data', async () => {
    const findMany = vi.fn();
    const target = hostApp('CLIENT', 'client_1', { offer: { findMany } });
    const response = await request(target.app).get('/api/v1/admin/offers').set('Cookie', target.cookie);
    expect(response.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('provides paginated offer oversight to a Host', async () => {
    const findMany = vi.fn(async () => [{ id: 'offer_1', unitPriceMinor: 1250n, deliveryFeeMinor: 0n }]);
    const count = vi.fn(async () => 1);
    const target = hostApp('HOST', 'host_1', { offer: { findMany, count } });
    const response = await request(target.app).get('/api/v1/admin/offers?page=1&limit=10').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ items: [{ id: 'offer_1', price: '1.250', deliveryFee: '0.000' }], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 10 }));
  });

  it('does not allow review to start until all four required document kinds are submitted', async () => {
    const update = vi.fn();
    const tx = { sellerProfile: { findUnique: vi.fn(async () => ({ verificationStatus: 'PENDING_REVIEW' })), update }, sellerDocument: { findMany: vi.fn(async () => [{ kind: 'RNE_DOC', status: 'PENDING' }, { kind: 'TAX_DOC', status: 'PENDING' }, { kind: 'ADDRESS_DOC', status: 'PENDING' }]) } };
    const target = hostApp('HOST', 'host_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/admin/sellers/seller_1/verification').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'UNDER_REVIEW' });
    expect(response.status, response.text).toBe(409);
    expect(response.body.error.code).toBe('DOCUMENTS_NOT_READY');
    expect(update).not.toHaveBeenCalled();
  });

  it('requires the Host review transition and approves only after all latest required documents pass', async () => {
    const tx = {
      sellerProfile: { findUnique: vi.fn().mockResolvedValueOnce({ verificationStatus: 'PENDING_REVIEW' }).mockResolvedValueOnce({ verificationStatus: 'UNDER_REVIEW' }), update: vi.fn(async () => ({})) },
      sellerDocument: { findMany: vi.fn().mockResolvedValueOnce([{ kind: 'RNE_DOC', status: 'PENDING' }, { kind: 'TAX_DOC', status: 'PENDING' }, { kind: 'ADDRESS_DOC', status: 'PENDING' }, { kind: 'AUTHORIZATION_DOC', status: 'PENDING' }]).mockResolvedValueOnce([{ kind: 'RNE_DOC', status: 'APPROVED' }, { kind: 'TAX_DOC', status: 'APPROVED' }, { kind: 'ADDRESS_DOC', status: 'APPROVED' }, { kind: 'AUTHORIZATION_DOC', status: 'APPROVED' }]) },
      sellerVerificationEvent: { create: vi.fn(async () => ({})) },
      auditEvent: { create: vi.fn(async () => ({})) },
      notification: { create: vi.fn(async () => ({})) },
    };
    const target = hostApp('HOST', 'host_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const started = await request(target.app).post('/api/v1/admin/sellers/seller_1/verification').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'UNDER_REVIEW' });
    const response = await request(target.app).post('/api/v1/admin/sellers/seller_1/verification').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'APPROVED' });
    expect(started.status).toBe(200);
    expect(started.body.data.verificationStatus).toBe('under_review');
    expect(response.status).toBe(200);
    expect(response.body.data.verificationStatus).toBe('approved');
    expect(tx.sellerProfile.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ verificationStatus: 'APPROVED' }) }));
    expect(tx.sellerVerificationEvent.create).toHaveBeenCalledTimes(2);
  });

  it('requires a reason when rejecting a verification document', async () => {
    const transaction = vi.fn();
    const target = hostApp('HOST', 'host_1', { $transaction: transaction });
    const response = await request(target.app).patch('/api/v1/admin/seller-documents/doc_1/review').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'REJECTED' });
    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('records Host rejection, audit, seller status change, and seller notification', async () => {
    const tx = {
      sellerDocument: {
        findUnique: vi.fn().mockResolvedValueOnce({ id: 'doc_1', sellerId: 'seller_1', status: 'PENDING' }).mockResolvedValueOnce({ id: 'doc_1', sellerId: 'seller_1', status: 'REJECTED', rejectionReason: 'Unreadable scan', reviewedAt: new Date() }),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      auditEvent: { create: vi.fn(async () => ({})) },
      sellerProfile: { findUnique: vi.fn(async () => ({ verificationStatus: 'UNDER_REVIEW' })), update: vi.fn(async () => ({})) },
      sellerVerificationEvent: { create: vi.fn(async () => ({})) },
      notification: { create: vi.fn(async () => ({})) },
    };
    const target = hostApp('HOST', 'host_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).patch('/api/v1/admin/seller-documents/doc_1/review').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'REJECTED', rejectionReason: 'Unreadable scan' });
    expect(response.status).toBe(200);
    expect(tx.sellerDocument.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'doc_1', status: 'PENDING' }, data: expect.objectContaining({ status: 'REJECTED', reviewerId: 'host_1', rejectionReason: 'Unreadable scan' }) }));
    expect(tx.sellerProfile.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ verificationStatus: 'ADDITIONAL_INFORMATION_REQUIRED' }) }));
    expect(tx.notification.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'seller_1', type: 'SELLER_DOCUMENT_REJECTED' }) }));
  });

  it('approves a pending document and records the reviewer identity', async () => {
    const tx = {
      sellerDocument: {
        findUnique: vi.fn().mockResolvedValueOnce({ id: 'doc_1', sellerId: 'seller_1', status: 'PENDING' }).mockResolvedValueOnce({ id: 'doc_1', sellerId: 'seller_1', status: 'APPROVED', rejectionReason: null, reviewedAt: new Date() }),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      auditEvent: { create: vi.fn(async () => ({})) }, notification: { create: vi.fn(async () => ({})) },
    };
    const target = hostApp('HOST', 'host_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).patch('/api/v1/admin/seller-documents/doc_1/review').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ status: 'APPROVED' });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('APPROVED');
    expect(tx.sellerDocument.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'doc_1', status: 'PENDING' }, data: expect.objectContaining({ reviewerId: 'host_1', status: 'APPROVED' }) }));
  });
});
