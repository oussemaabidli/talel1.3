import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createSellerDocumentRouter } from '../src/marketplace/seller-document-routes.js';
import { createLocalPrivateDocumentStorage, DOCUMENT_MAX_BYTES, type PrivateDocumentStorage } from '../src/storage/private-document-storage.js';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

function appAs(role: 'SELLER' | 'HOST', id: string, prisma: object, storage?: PrivateDocumentStorage) {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken();
  const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = {
    id, email: `${id}@example.tn`, phone: null, isActive: true, roles: [{ role }],
    clientProfile: null, sellerProfile: role === 'SELLER' ? {
      name: 'Seller', shopName: 'Shop', verificationStatus: 'NOT_SUBMITTED',
      description: '', address: null, city: null, specialties: [],
    } : null,
  };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createSellerDocumentRouter(config, { authStore, prisma: prisma as PrismaClient, ...(storage ? { storage } : {}) }));
  return { app, cookie: `talel_${role === 'HOST' ? 'admin' : 'seller'}_session=${token}` };
}

function pdf() { return Buffer.from('%PDF-1.7\nverified test fixture\n%%EOF'); }

describe('private seller document storage and routes', () => {
  it('stores real files privately, exposes safe metadata only, and permits owner download', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'talel-private-docs-'));
    dirs.push(directory);
    const local = createLocalPrivateDocumentStorage(directory);
    let storedKey = '';
    const storage: PrivateDocumentStorage = {
      put: async (bytes) => { const result = await local.put(bytes); storedKey = result.storageKey; return result; },
      read: local.read, remove: local.remove,
    };
    const metadata = { id: 'doc_1', kind: 'RNE_DOC', originalName: 'registry.pdf', mimeType: 'application/pdf', sizeBytes: pdf().length, status: 'PENDING', rejectionReason: null, submittedAt: new Date().toISOString(), reviewedAt: null };
    const tx = {
      sellerProfile: { findUnique: vi.fn(async () => ({ verificationStatus: 'NOT_SUBMITTED' })), update: vi.fn(async () => ({})) },
      sellerDocument: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async () => metadata),
        findFirst: vi.fn(async ({ where }: any) => where.kind ? null : where.sellerId === 'seller_1' ? { storageKey: storedKey, sha256: (await import('node:crypto')).createHash('sha256').update(pdf()).digest('hex'), mimeType: 'application/pdf', originalName: 'registry.pdf', sizeBytes: pdf().length } : null),
      },
      auditEvent: { create: vi.fn(async () => ({})) },
      sellerVerificationEvent: { create: vi.fn(async () => ({})) },
    };
    const prisma = { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx), sellerDocument: tx.sellerDocument };
    const seller = appAs('SELLER', 'seller_1', prisma, storage);
    const uploaded = await request(seller.app).post('/api/v1/seller/documents?kind=RNE_DOC')
      .set('Origin', 'http://localhost:3001').set('Cookie', seller.cookie).set('Content-Type', 'application/pdf').set('X-File-Name', '..\\registry.pdf').send(pdf());
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.data).toMatchObject({ id: 'doc_1', kind: 'RNE_DOC', originalName: 'registry.pdf', status: 'PENDING' });
    expect(uploaded.body.data).not.toHaveProperty('storageKey');
    expect(uploaded.body.data).not.toHaveProperty('sha256');
    expect(tx.sellerProfile.update).toHaveBeenCalledWith({ where: { userId: 'seller_1' }, data: { verificationStatus: 'PENDING_REVIEW', verificationRejectionReason: null } });
    expect(tx.sellerVerificationEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ fromState: 'NOT_SUBMITTED', toState: 'PENDING_REVIEW' }) }));
    expect(storedKey).toMatch(/^[0-9a-f-]+\.doc$/);
    await expect(local.read(storedKey)).resolves.toEqual(pdf());

    const downloaded = await request(seller.app).get('/api/v1/seller/documents/doc_1/content').set('Cookie', seller.cookie);
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers['cache-control']).toContain('no-store');
    expect(downloaded.headers['content-disposition']).toContain('attachment');
    expect(downloaded.body).toEqual(pdf());
  });

  it('rejects forged content types and does not store invalid bytes', async () => {
    const put = vi.fn();
    const storage: PrivateDocumentStorage = { put, read: vi.fn(), remove: vi.fn() };
    const tx = { sellerProfile: { findUnique: vi.fn() }, sellerDocument: { findUnique: vi.fn(), create: vi.fn() } };
    const target = appAs('SELLER', 'seller_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) }, storage);
    const response = await request(target.app).post('/api/v1/seller/documents?kind=RNE_DOC')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Content-Type', 'application/pdf').send('not a pdf');
    expect(response.status).toBe(415);
    expect(put).not.toHaveBeenCalled();
    expect(tx.sellerDocument.create).not.toHaveBeenCalled();
  });

  it('enforces the upload size ceiling in the HTTP parser before database work', async () => {
    const put = vi.fn();
    const storage: PrivateDocumentStorage = { put, read: vi.fn(), remove: vi.fn() };
    const create = vi.fn();
    const tx = { sellerProfile: { findUnique: vi.fn() }, sellerDocument: { findUnique: vi.fn(), create } };
    const target = appAs('SELLER', 'seller_1', { $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) }, storage);
    const tooLargePdf = Buffer.concat([pdf(), Buffer.alloc(DOCUMENT_MAX_BYTES)]);
    const response = await request(target.app).post('/api/v1/seller/documents?kind=RNE_DOC')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).set('Content-Type', 'application/pdf').send(tooLargePdf);
    expect(response.status).toBe(413);
    expect(put).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('does not allow another seller to download an owned document', async () => {
    const read = vi.fn();
    const storage: PrivateDocumentStorage = { put: vi.fn(), read, remove: vi.fn() };
    const findFirst = vi.fn(async () => null);
    const stranger = appAs('SELLER', 'seller_2', { sellerDocument: { findFirst } }, storage);
    const response = await request(stranger.app).get('/api/v1/seller/documents/doc_1/content').set('Cookie', stranger.cookie);
    expect(response.status).toBe(404);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'doc_1', sellerId: 'seller_2' } }));
    expect(read).not.toHaveBeenCalled();
  });

  it('allows an authenticated Host reviewer to download private document bytes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'talel-private-docs-host-'));
    dirs.push(directory);
    const storage = createLocalPrivateDocumentStorage(directory);
    const saved = await storage.put(pdf());
    const findUnique = vi.fn(async () => ({ storageKey: saved.storageKey, sha256: saved.sha256, mimeType: 'application/pdf', originalName: 'registry.pdf', sizeBytes: pdf().length }));
    const host = appAs('HOST', 'host_1', { sellerDocument: { findUnique } }, storage);
    const response = await request(host.app).get('/api/v1/admin/seller-documents/doc_1/content').set('Cookie', host.cookie);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(pdf());
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'doc_1' } }));
  });

  it('rejects traversal keys in the storage adapter', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'talel-private-docs-traversal-'));
    dirs.push(directory);
    const storage = createLocalPrivateDocumentStorage(directory);
    await expect(storage.read('../outside.pdf')).rejects.toThrow('Invalid private document key.');
  });
});
