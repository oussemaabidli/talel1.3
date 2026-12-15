import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createOrderRouter } from '../src/marketplace/order-routes.js';

function testApp(id: string, prisma: object) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const hash = hashSessionToken(token);
  const user: PublicUserRecord = {
    id, email: `${id}@example.tn`, phone: null, isActive: true, roles: [{ role: 'CLIENT' }],
    clientProfile: { name: 'Client', phone: null, address: null, city: null }, sellerProfile: null,
  };
  const authStore: AuthStore = {
    findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined,
    findSession: async (value) => value === hash ? user : null, revokeSession: async () => undefined,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createOrderRouter(config, { authStore, prisma: prisma as PrismaClient }));
  return { app, cookie: `talel_client_session=${token}` };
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
});
