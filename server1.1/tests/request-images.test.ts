import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createRequestImageRouter } from '../src/marketplace/request-image-routes.js';
import type { PrivateDocumentStorage } from '../src/storage/private-document-storage.js';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
function setup(prisma: object, storage: PrivateDocumentStorage) {
  const config = parseConfig({ NODE_ENV: 'test' }); const token = newSessionToken(); const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = { id: 'client_1', email: 'client@example.tn', phone: null, isActive: true, roles: [{ role: 'CLIENT' }], clientProfile: { name: 'Client', phone: null, address: null, city: null }, sellerProfile: null };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express(); app.use(express.json()); app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createRequestImageRouter(config, { authStore, prisma: prisma as PrismaClient, storage }));
  return { app, cookie: `talel_client_session=${token}` };
}

describe('Client request image routes', () => {
  it('validates bytes and stores private metadata without returning the private storage key', async () => {
    const put = vi.fn(async () => ({ storageKey: 'private-key.doc', sha256: createHash('sha256').update(png).digest('hex') }));
    const storage: PrivateDocumentStorage = { put, read: vi.fn(), remove: vi.fn() };
    const create = vi.fn(async ({ data }: any) => ({ id: 'image_1', originalName: data.originalName, mimeType: data.mimeType, sizeBytes: data.sizeBytes }));
    const tx = { requestImage: { count: vi.fn(async () => 0), create } };
    const target = setup({ $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) }, storage);
    const response = await request(target.app).post('/api/v1/client/request-photos').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Content-Type', 'image/png').set('X-File-Name', encodeURIComponent('part.png')).send(png);
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ id: 'image_1', mimeType: 'image/png', size: png.length });
    expect(JSON.stringify(response.body)).not.toContain('storageKey');
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ clientId: 'client_1', storageKey: 'private-key.doc', sha256: expect.any(String) }), select: { id: true, originalName: true, mimeType: true, sizeBytes: true } });
  });

  it('rejects spoofed image content before touching private storage', async () => {
    const put = vi.fn(); const storage: PrivateDocumentStorage = { put, read: vi.fn(), remove: vi.fn() };
    const target = setup({ requestImage: { count: vi.fn(), create: vi.fn() } }, storage);
    const response = await request(target.app).post('/api/v1/client/request-photos').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Content-Type', 'image/png').send(Buffer.from('not an image'));
    expect(response.status).toBe(415);
    expect(put).not.toHaveBeenCalled();
  });

  it('hides another Client image and refuses deletion after a request has claimed it', async () => {
    const storage: PrivateDocumentStorage = { put: vi.fn(), read: vi.fn(), remove: vi.fn() };
    const findFirst = vi.fn(async () => ({ id: 'image_1', requestId: 'request_1', storageKey: 'private-key.doc' }));
    const target = setup({ requestImage: { findFirst, deleteMany: vi.fn() } }, storage);
    const response = await request(target.app).delete('/api/v1/client/request-photos/image_1').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie);
    expect(response.status).toBe(409);
    expect(storage.remove).not.toHaveBeenCalled();
  });
});
