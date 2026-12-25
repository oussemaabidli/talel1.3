import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createAdminRouter } from '../src/marketplace/admin-routes.js';


function hostApp(role: 'HOST' | 'CLIENT', id: string, prisma: object) {
  const config = parseConfig({ NODE_ENV: 'test' }); const token = newSessionToken(); const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = { id, email: `${id}@example.tn`, phone: null, isActive: true, roles: [{ role }], clientProfile: role === 'CLIENT' ? { name: 'Client', phone: null, address: null, city: null } : null, sellerProfile: null };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express(); app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createAdminRouter(config, { authStore, prisma: prisma as PrismaClient }));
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


});
