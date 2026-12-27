import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken, newSessionToken } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createCommunicationRouter } from '../src/marketplace/communication-routes.js';

function targetFor(userId: string, prisma: object, role: 'CLIENT' | 'HOST' = 'CLIENT') {
  const config = parseConfig({ NODE_ENV: 'test' });
  const token = newSessionToken(); const tokenHash = hashSessionToken(token);
  const user: PublicUserRecord = { id: userId, email: `${userId}@example.tn`, phone: null, isActive: true, roles: [{ role }], clientProfile: role === 'CLIENT' ? { name: 'Client', phone: null, address: null, city: null } : null, sellerProfile: null };
  const authStore: AuthStore = { findByEmail: async () => null, createAccount: async () => user, createSession: async () => undefined, findSession: async (hash) => hash === tokenHash ? user : null, revokeSession: async () => undefined };
  const app = express(); app.use(express.json());
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createCommunicationRouter(config, { authStore, prisma: prisma as PrismaClient }));
  return { app, cookie: `talel_${role === 'HOST' ? 'admin' : 'client'}_session=${token}` };
}

describe('support and notification routes', () => {
  it('filters the notification feed to unread rows when requested', async () => {
    const findMany = vi.fn(async () => []);
    const target = targetFor('client_1', { notification: { findMany } });
    const response = await request(target.app).get('/api/v1/notifications?unread=true').set('Cookie', target.cookie);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 'client_1', type: { notIn: ['MESSAGE_RECEIVED', 'DEVICE_SIGNED_IN', 'DEVICE_SIGNED_OUT', 'DEVICE_SESSION_REVOKED'] }, readAt: null },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
  });

  it('does not register marketplace conversation or message endpoints', async () => {
    const conversation = { findMany: vi.fn(), findFirst: vi.fn() };
    const message = { findMany: vi.fn(), create: vi.fn() };
    const target = targetFor('client_1', { conversation, message });
    const list = await request(target.app).get('/api/v1/conversations').set('Cookie', target.cookie);
    const history = await request(target.app).get('/api/v1/conversations/convo_1/messages').set('Cookie', target.cookie);
    const send = await request(target.app).post('/api/v1/conversations/convo_1/messages').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({ body: 'hello' });
    expect(list.status).toBe(404);
    expect(history.status).toBe(404);
    expect(send.status).toBe(404);
    expect(conversation.findMany).not.toHaveBeenCalled();
    expect(message.create).not.toHaveBeenCalled();
  });

  it('marks only the authenticated user notification as read', async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const target = targetFor('client_1', { notification: { updateMany } });
    const response = await request(target.app).patch('/api/v1/notifications/note_1/read').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({});
    expect(response.status).toBe(200);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'note_1', userId: 'client_1' }, data: { readAt: expect.any(Date) } }));
  });

  it('marks all unread notifications for only the authenticated user as read', async () => {
    const updateMany = vi.fn(async () => ({ count: 3 }));
    const target = targetFor('client_1', { notification: { updateMany } });
    const response = await request(target.app).patch('/api/v1/notifications/read-all')
      .set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({});
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { updated: 3 } });
    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: 'client_1', readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });

  it('creates one support conversation for the Client and returns it on subsequent reads', async () => {
    const created = { id: 'support_1', type: 'SUPPORT', createdAt: new Date('2026-10-01T00:00:00Z') };
    const findFirst = vi.fn(async () => null);
    const create = vi.fn(async () => created);
    const tx = { supportCase: { findFirst }, conversation: { create } };
    const target = targetFor('client_1', { supportCase: { findFirst: vi.fn(async () => ({ conversation: created })) }, $transaction: (callback: (tx: any) => Promise<unknown>) => callback(tx) });
    const response = await request(target.app).post('/api/v1/client/support/conversation').set('Origin', 'http://localhost:3001').set('Cookie', target.cookie).send({});
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ id: 'support_1', type: 'SUPPORT' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'SUPPORT', supportCase: { create: { clientId: 'client_1' } } }) }));
    const current = await request(target.app).get('/api/v1/client/support/conversation').set('Cookie', target.cookie);
    expect(current.status).toBe(200);
    expect(current.body.data.id).toBe('support_1');
  });

  it('keeps Host support oversight behind the Host role', async () => {
    const findMany = vi.fn(async () => []);
    const client = targetFor('client_1', { supportCase: { findMany } });
    const forbidden = await request(client.app).get('/api/v1/host/support/conversations').set('Cookie', client.cookie);
    expect(forbidden.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
    const host = targetFor('host_1', { supportCase: { findMany } }, 'HOST');
    const allowed = await request(host.app).get('/api/v1/host/support/conversations').set('Cookie', host.cookie);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data).toEqual([]);
  });
});
