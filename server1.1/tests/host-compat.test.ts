import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createHostCompatRouter } from '../src/marketplace/host-compat-routes.js';

const testHostStepUp = { ACCOUNT_STATUS: (_request: express.Request, _response: express.Response, next: express.NextFunction) => next(), SELLER_DECISION: (_request: express.Request, _response: express.Response, next: express.NextFunction) => next() };

function setup(prisma: object, role: 'HOST' | 'CLIENT' = 'HOST') {
  const config = parseConfig({ NODE_ENV: 'test' }); const token = newSessionToken(); const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = { id: 'host_1', email: 'host@example.tn', phone: null, isActive: true, roles: [{ role }], clientProfile: null, sellerProfile: null };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express(); app.use(express.json()); app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createHostCompatRouter(config, { authStore, prisma: prisma as PrismaClient, hostStepUp: testHostStepUp }));
  return { app, cookie: `talel_${role === 'HOST' ? 'admin' : 'client'}_session=${token}` };
}

describe('Host frontend compatibility routes', () => {
  it('requires a Host session before accessing Host user data', async () => {
    const findMany = vi.fn(async () => []);
    const target = setup({ user: { findMany, count: vi.fn(async () => 0) } });
    const anonymous = await request(target.app).get('/api/v1/host/users?role=CLIENT');
    expect(anonymous.status).toBe(401);
    const forbidden = setup({ user: { findMany, count: vi.fn(async () => 0) } }, 'CLIENT');
    const denied = await request(forbidden.app).get('/api/v1/host/users?role=CLIENT').set('Cookie', forbidden.cookie);
    expect(denied.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('returns a bounded host user list in the array shape used by the portal', async () => {
    const rows = [{ id: 'client_1', email: 'client@example.tn', isActive: true, roles: [{ role: 'CLIENT' }], clientProfile: { name: 'Client', vehicles: [] }, sellerProfile: null, _count: { clientOrders: 0, orders: 0, clientRequests: 1 } }];
    const findMany = vi.fn(async () => rows); const count = vi.fn(async () => 1);
    const target = setup({ user: { findMany, count } });
    const response = await request(target.app).get('/api/v1/host/users?role=CLIENT').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual(rows);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { roles: { some: { role: 'CLIENT' } } }, take: 50 }));
  });

  it('deactivates a category instead of hard-deleting referenced records', async () => {
    const updateMany = vi.fn(async () => ({ count: 1 })); const auditCreate = vi.fn(async () => ({}));
    const tx = { category: { updateMany }, auditEvent: { create: auditCreate } };
    const target = setup({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).delete('/api/v1/host/categories/cat_1').set('Origin', 'http://localhost:3003').set('Cookie', target.cookie);
    expect(response.status).toBe(204);
    expect(updateMany).toHaveBeenCalledWith({ where: { id: 'cat_1', isActive: true }, data: { isActive: false } });
    expect(auditCreate).toHaveBeenCalled();
  });
});
