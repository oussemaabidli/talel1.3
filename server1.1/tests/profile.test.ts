import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { parseConfig } from '../src/config/env.js';
import { createProfileRouter } from '../src/marketplace/profile-routes.js';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';

const user: PublicUserRecord = {
  id: 'client_1', email: 'client@example.tn', phone: null, isActive: true, roles: [{ role: 'CLIENT' }],
  clientProfile: { name: 'Client', phone: null, address: null, city: null }, sellerProfile: null,
};

function createTestApp(prisma: object) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const sessions = new Map<string, string>([[hashSessionToken(token), user.id]]);
  const store: AuthStore = {
    findByEmail: async () => null,
    createAccount: async () => user,
    createSession: async () => undefined,
    findSession: async (hash) => sessions.has(hash) ? user : null,
    revokeSession: async () => undefined,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createProfileRouter(config, { authStore: store, prisma: prisma as PrismaClient }));
  return { app, cookie: `talel_client_session=${token}` };
}

const sellerUser: PublicUserRecord = {
  id: 'seller_1', email: 'seller@example.tn', phone: '+21612345678', isActive: true, roles: [{ role: 'SELLER' }],
  clientProfile: null, sellerProfile: {
    name: 'Seller', shopName: 'Shop', verificationStatus: 'VERIFIED',
    description: '', address: null, city: null, specialties: [],
  },
};

function createSellerTestApp(prisma: object) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const store: AuthStore = {
    findByEmail: async () => null,
    createAccount: async () => sellerUser,
    createSession: async () => undefined,
    findSession: async (hash) => hash === hashSessionToken(token) ? sellerUser : null,
    revokeSession: async () => undefined,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createProfileRouter(config, { authStore: store, prisma: prisma as PrismaClient }));
  return { app, cookie: `talel_seller_session=${token}` };
}

describe('profile and reference-data routes', () => {
  it('requires a valid client session before returning reference data', async () => {
    const findMany = vi.fn(async () => [{ id: 'cat_1', name: 'Brakes', description: '', icon: 'box' }]);
    const target = createTestApp({ category: { findMany } });
    const denied = await request(target.app).get('/api/v1/client/categories');
    expect(denied.status).toBe(401);
    const response = await request(target.app).get('/api/v1/client/categories').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([{ id: 'cat_1', name: 'Brakes', description: '', icon: 'box' }]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true } }));
  });

  it('returns active governorates as the legacy string array', async () => {
    const target = createTestApp({ governorate: { findMany: vi.fn(async () => [{ name: 'Tunis' }, { name: 'Sfax' }]) } });
    const response = await request(target.app).get('/api/v1/client/governorates').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual(['Tunis', 'Sfax']);
  });

  it('replaces the client vehicle list atomically and syncs the contact phone', async () => {
    const updatedProfile = { ...user.clientProfile, userId: user.id, vehicles: [{ make: 'Toyota', model: 'Yaris', year: 2020, engine: null }] };
    const tx = {
      clientProfile: { update: vi.fn(async () => ({})), findUnique: vi.fn(async () => updatedProfile) },
      user: { update: vi.fn(async () => ({})) },
      clientVehicle: { deleteMany: vi.fn(async () => ({})), createMany: vi.fn(async () => ({ count: 1 })) },
    };
    const transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) => callback(tx));
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).patch('/api/v1/client/profile')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie)
      .send({ phone: '+21612345678', vehicles: [{ make: 'Toyota', model: 'Yaris', year: 2020 }] });
    expect(response.status).toBe(200);
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: user.id }, data: { phone: '+21612345678' } });
    expect(tx.clientVehicle.deleteMany).toHaveBeenCalledWith({ where: { clientId: user.id } });
    expect(tx.clientVehicle.createMany).toHaveBeenCalledWith({ data: [{ clientId: user.id, make: 'Toyota', model: 'Yaris', year: 2020 }] });
    expect(transaction).toHaveBeenCalledOnce();
  });

  it('rejects malformed profile changes before any database transaction', async () => {
    const transaction = vi.fn();
    const target = createTestApp({ $transaction: transaction });
    const response = await request(target.app).patch('/api/v1/client/profile')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie)
      .send({ vehicles: [{ make: '', model: 'Yaris' }] });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns seller profile email and portal-compatible verification status', async () => {
    const findUnique = vi.fn(async () => ({
      name: 'Seller',
      shopName: 'Shop',
      description: '',
      address: null,
      city: null,
      specialties: [],
      businessPhone: null,
      verificationStatus: 'VERIFIED',
      user: { email: 'seller@example.tn', phone: '+21612345678' },
      categoryLinks: [],
    }));
    const target = createSellerTestApp({ sellerProfile: { findUnique } });
    const response = await request(target.app).get('/api/v1/seller/profile').set('Cookie', target.cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      verificationStatus: 'approved',
      user: { email: 'seller@example.tn', phone: '+21612345678' },
    });
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ include: expect.objectContaining({ user: { select: { email: true, phone: true } } }) }));
  });

  it('saves supported vehicle makes on the seller profile for later matching', async () => {
    const supportedMakes = ['Peugeot', 'Renault', 'Volkswagen'];
    const update = vi.fn(async () => ({}));
    const findUnique = vi.fn(async () => ({ ...sellerUser.sellerProfile, userId: sellerUser.id, supportedMakes }));
    const transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) => callback({ sellerProfile: { update, findUnique } }));
    const target = createSellerTestApp({ $transaction: transaction });
    const response = await request(target.app).patch('/api/v1/seller/profile')
      .set('Origin', 'http://localhost:3002').set('Cookie', target.cookie).send({ supportedMakes });
    expect(response.status).toBe(200);
    expect(response.body.data.supportedMakes).toEqual(supportedMakes);
    expect(update).toHaveBeenCalledWith({ where: { userId: sellerUser.id }, data: { supportedMakes } });
    expect(transaction).toHaveBeenCalledOnce();
  });
});
