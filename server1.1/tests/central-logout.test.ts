import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { hashOpaqueToken } from '../src/auth/challenge.js';

const prismaMock = vi.hoisted(() => ({
  session: { findFirst: vi.fn(), updateMany: vi.fn() },
  ssoSession: { findFirst: vi.fn(), updateMany: vi.fn() },
  auditEvent: { create: vi.fn() },
  ssoAuthorizationCode: { create: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: () => prismaMock }));

const clientToken = 'client-session-token-with-at-least-forty-three-characters';
const sellerToken = 'seller-session-token-with-at-least-forty-three-characters';
const ssoToken = 'central-sso-cookie-value-with-enough-entropy';
const state = 'state-value-that-is-long-enough';
const nonce = 'nonce-value-that-is-long-enough';
const codeChallenge = 'A'.repeat(43);
const sellerRedirect = 'http://localhost:3000/seller/sso/callback';

function app(cookieEnv: 'test' | 'production' = 'test') {
  const instance = express();
  instance.use(express.json());
  const config = parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    AUTH_APP_URL: 'http://localhost:3004',
    SSO_REDIRECT_URIS: JSON.stringify({
      CLIENT: ['http://localhost:3000/client/sso/callback'],
      SELLER: [sellerRedirect],
      ADMIN: ['http://localhost:3000/admin/sso/callback'],
    }),
  });
  if (cookieEnv === 'production') config.NODE_ENV = 'production';
  instance.use('/api/v1', createCentralAuthRouter(config));
  return instance;
}

function activeSso(userId: string, role: 'CLIENT' | 'SELLER' | 'HOST', token = ssoToken) {
  const now = new Date();
  const expiry = new Date(now.getTime() + 60 * 60_000);
  return {
    id: `sso_${userId}`,
    userId,
    tokenHash: hashOpaqueToken(token),
    revokedAt: null,
    createdAt: now,
    lastActivityAt: now,
    expiresAt: expiry,
    absoluteExpiresAt: expiry,
    deviceId: null,
    user: { id: userId, isActive: true, identityStatus: 'ACTIVE', roles: [{ role }] },
  };
}

function mockLogoutTransaction(appCount = 2, ssoCount = 1) {
  const appUpdate = vi.fn().mockResolvedValue({ count: appCount });
  const ssoUpdate = vi.fn().mockResolvedValue({ count: ssoCount });
  const auditCreate = vi.fn().mockResolvedValue({ id: 'audit_1' });
  const notificationCreate = vi.fn().mockResolvedValue({ id: 'notification_1' });
  const notificationOutboxCreate = vi.fn().mockResolvedValue({ id: 'outbox_1' });
  prismaMock.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback({
    session: { updateMany: appUpdate },
    ssoSession: { updateMany: ssoUpdate },
    auditEvent: { create: auditCreate },
    notification: { create: notificationCreate },
    notificationOutbox: { create: notificationOutboxCreate },
  }));
  return { appUpdate, ssoUpdate, auditCreate, notificationCreate, notificationOutboxCreate };
}

function sellerAuthorizationQuery() {
  return {
    response_type: 'code', client_id: 'SELLER', redirect_uri: sellerRedirect,
    code_challenge: codeChallenge, code_challenge_method: 'S256', state, nonce,
  };
}

describe('central SSO logout and workspace authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.session.findFirst.mockResolvedValue(null);
    prismaMock.ssoSession.findFirst.mockResolvedValue(null);
    prismaMock.auditEvent.create.mockResolvedValue({ id: 'audit_1' });
    prismaMock.$transaction.mockReset();
  });

  it('revokes the active Client identity and audits sign-out without creating user notifications', async () => {
    prismaMock.session.findFirst.mockResolvedValue({ userId: 'client_user' });
    const { appUpdate, ssoUpdate, auditCreate, notificationCreate, notificationOutboxCreate } = mockLogoutTransaction();
    const response = await request(app())
      .post('/api/v1/sso/logout?application=CLIENT')
      .set('Cookie', `talel_client_session=${clientToken}; talel_seller_session=${sellerToken}`);

    expect(response.status).toBe(204);
    expect(prismaMock.session.findFirst).toHaveBeenCalledOnce();
    expect(prismaMock.session.findFirst.mock.calls[0]?.[0].where).toMatchObject({
      tokenHash: hashOpaqueToken(clientToken), revokedAt: null, kind: 'APPLICATION', application: 'CLIENT',
    });
    expect(appUpdate).toHaveBeenCalledWith({ where: { userId: 'client_user', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(ssoUpdate).toHaveBeenCalledWith({ where: { userId: 'client_user', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(auditCreate).toHaveBeenCalledOnce();
    expect(auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      actorId: 'client_user', action: 'GLOBAL_LOGOUT', entityType: 'User', entityId: 'client_user',
      details: { sessionsRevoked: 3 },
    }) });
    expect(notificationCreate).not.toHaveBeenCalled();
    expect(notificationOutboxCreate).not.toHaveBeenCalled();
  });

  it('revokes the active Seller identity and audits sign-out without creating user notifications', async () => {
    prismaMock.session.findFirst.mockResolvedValue({ userId: 'seller_user' });
    const { appUpdate, ssoUpdate, auditCreate, notificationCreate, notificationOutboxCreate } = mockLogoutTransaction();
    const response = await request(app()).post('/api/v1/sso/logout?application=SELLER')
      .set('Cookie', `talel_seller_session=${sellerToken}`);

    expect(response.status).toBe(204);
    expect(appUpdate).toHaveBeenCalledWith({ where: { userId: 'seller_user', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(ssoUpdate).toHaveBeenCalledWith({ where: { userId: 'seller_user', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(auditCreate).toHaveBeenCalledOnce();
    expect(auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      actorId: 'seller_user', action: 'GLOBAL_LOGOUT', entityType: 'User', entityId: 'seller_user',
      details: { sessionsRevoked: 3 },
    }) });
    expect(notificationCreate).not.toHaveBeenCalled();
    expect(notificationOutboxCreate).not.toHaveBeenCalled();
  });

  it('returns 401 from central session lookup after Client logout', async () => {
    prismaMock.session.findFirst.mockResolvedValue({ userId: 'client_user' });
    mockLogoutTransaction();
    const instance = app();
    const logout = await request(instance).post('/api/v1/sso/logout?application=CLIENT')
      .set('Cookie', `talel_sso=${ssoToken}; talel_client_session=${clientToken}`);
    expect(logout.status).toBe(204);

    prismaMock.ssoSession.findFirst.mockResolvedValue(null);
    const session = await request(instance).get('/api/v1/central/session').set('Cookie', `talel_sso=${ssoToken}`);
    expect(session.status).toBe(401);
  });

  it('Client logout returns through Auth before a fresh Seller identity can enter Seller', async () => {
    prismaMock.session.findFirst.mockResolvedValue({ userId: 'client_user' });
    mockLogoutTransaction();
    prismaMock.ssoAuthorizationCode.create.mockResolvedValue({ id: 'seller_authorization_1' });
    const instance = app();

    const logout = await request(instance).post('/api/v1/sso/logout?application=CLIENT')
      .set('Cookie', `talel_sso=${ssoToken}; talel_client_session=${clientToken}`);
    expect(logout.status).toBe(204);

    prismaMock.ssoSession.findFirst.mockResolvedValueOnce(null);
    const authSession = await request(instance).get('/api/v1/central/session').set('Cookie', `talel_sso=${ssoToken}`);
    expect(authSession.status).toBe(401);

    const sellerBeforeLogin = await request(instance).get('/api/v1/sso/authorize').query(sellerAuthorizationQuery());
    expect(sellerBeforeLogin.status).toBe(302);
    expect(sellerBeforeLogin.headers.location).toContain('http://localhost:3004/?continue=');

    const freshSellerSsoToken = 'fresh-seller-sso-cookie-value-with-enough-entropy';
    prismaMock.ssoSession.findFirst.mockResolvedValueOnce(activeSso('seller_user', 'SELLER', freshSellerSsoToken));
    const sellerAfterLogin = await request(instance).get('/api/v1/sso/authorize')
      .set('Cookie', `talel_sso=${freshSellerSsoToken}`).query(sellerAuthorizationQuery());
    expect(sellerAfterLogin.status).toBe(302);
    expect(new URL(sellerAfterLogin.headers.location!).origin + new URL(sellerAfterLogin.headers.location!).pathname).toBe(sellerRedirect);
  });

  it('redirects Seller authorization to shared Auth when no SSO cookie is present', async () => {
    const response = await request(app()).get('/api/v1/sso/authorize').query(sellerAuthorizationQuery());
    expect(response.status).toBe(302);
    expect(response.headers.location).toContain('http://localhost:3004/?continue=');
    expect(prismaMock.ssoSession.findFirst).not.toHaveBeenCalled();
  });

  it('keeps Client role denial for Seller authorization', async () => {
    prismaMock.ssoSession.findFirst.mockResolvedValue(activeSso('client_user', 'CLIENT'));
    const response = await request(app()).get('/api/v1/sso/authorize')
      .set('Cookie', `talel_sso=${ssoToken}`).query(sellerAuthorizationQuery());
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ROLE_REQUIRED');
    expect(prismaMock.ssoAuthorizationCode.create).not.toHaveBeenCalled();
  });

  it('allows a Seller identity through Seller authorization', async () => {
    prismaMock.ssoSession.findFirst.mockResolvedValue(activeSso('seller_user', 'SELLER'));
    prismaMock.ssoAuthorizationCode.create.mockResolvedValue({ id: 'authorization_1' });
    const response = await request(app()).get('/api/v1/sso/authorize')
      .set('Cookie', `talel_sso=${ssoToken}`).query(sellerAuthorizationQuery());
    expect(response.status).toBe(302);
    expect(new URL(response.headers.location!).origin + new URL(response.headers.location!).pathname).toBe(sellerRedirect);
    expect(prismaMock.ssoAuthorizationCode.create).toHaveBeenCalledOnce();
  });

  it('handles expired or already-revoked sessions idempotently and expires cookies', async () => {
    const response = await request(app()).post('/api/v1/sso/logout?application=CLIENT')
      .set('Cookie', `talel_sso=${ssoToken}; talel_client_session=${clientToken}`);
    expect(response.status).toBe(204);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toEqual(expect.arrayContaining([
      expect.stringMatching(/^talel_sso=;/), expect.stringMatching(/^talel_client_session=;/),
    ]));
  });

  it('does not claim logout succeeded or clear retryable cookies when session lookup fails', async () => {
    prismaMock.session.findFirst.mockRejectedValue(new Error('database unavailable'));
    const response = await request(app()).post('/api/v1/sso/logout?application=CLIENT')
      .set('Cookie', `talel_sso=${ssoToken}; talel_client_session=${clientToken}`);
    expect(response.status).toBe(503);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('only revokes the workspace identity selected by the active interface', async () => {
    prismaMock.session.findFirst.mockResolvedValue({ userId: 'client_user' });
    const { appUpdate, ssoUpdate } = mockLogoutTransaction();
    const response = await request(app()).post('/api/v1/sso/logout?application=CLIENT')
      .set('Cookie', `talel_client_session=${clientToken}; talel_seller_session=${sellerToken}; talel_sso=${ssoToken}`);
    expect(response.status).toBe(204);
    expect(prismaMock.session.findFirst).toHaveBeenCalledOnce();
    expect(prismaMock.ssoSession.findFirst).not.toHaveBeenCalled();
    expect(appUpdate.mock.calls.map(([input]) => input.where.userId)).toEqual(['client_user']);
    expect(ssoUpdate.mock.calls.map(([input]) => input.where.userId)).toEqual(['client_user']);
  });

  it('expires every authentication cookie with matching path and security attributes', async () => {
    const response = await request(app('production')).post('/api/v1/sso/logout?application=CLIENT');
    expect(response.status).toBe(204);
    const rawCookies = response.headers['set-cookie'];
    const cookies = Array.isArray(rawCookies) ? rawCookies : rawCookies ? [rawCookies] : [];
    for (const name of ['talel_sso', 'talel_client_session', 'talel_seller_session', 'talel_admin_session', 'talel_device', 'talel_session']) {
      const cookie = cookies.find((value) => value.startsWith(`${name}=`));
      expect(cookie).toBeDefined();
      expect(cookie).toContain('Path=/api/v1');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
      expect(cookie).not.toMatch(/Domain=/i);
      if (name === 'talel_session') expect(cookie).toContain('SameSite=None');
      else expect(cookie).toContain('SameSite=Lax');
    }
  });

  it('repeated logout requests remain safe', async () => {
    prismaMock.session.findFirst.mockResolvedValueOnce({ userId: 'client_user' }).mockResolvedValue(null);
    mockLogoutTransaction();
    const instance = app();
    const first = await request(instance).post('/api/v1/sso/logout?application=CLIENT').set('Cookie', `talel_client_session=${clientToken}`);
    const second = await request(instance).post('/api/v1/sso/logout?application=CLIENT').set('Cookie', `talel_client_session=${clientToken}`);
    expect(first.status).toBe(204);
    expect(second.status).toBe(204);
    expect(prismaMock.$transaction).toHaveBeenCalledOnce();
  });

});
