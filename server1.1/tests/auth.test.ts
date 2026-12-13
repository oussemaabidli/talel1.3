import express from 'express';
import { generateKeyPairSync } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createAuthRouter } from '../src/auth/routes.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { requireRole } from '../src/auth/authorize.js';
import { hashPassword, isCommonPassword, isPasswordReused, verifyPassword } from '../src/auth/password.js';
import { hashSessionToken, newSessionToken, readApplicationSessionToken, sessionCookieOptions } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';

const password = 'correct horse battery staple';

function makeUser(role: 'CLIENT' | 'SELLER' | 'HOST' = 'CLIENT'): PublicUserRecord {
  return {
    id: 'user_1', email: 'person@example.tn', phone: null, isActive: true, roles: [{ role }],
    clientProfile: role === 'CLIENT' ? { name: 'Person', phone: null, address: null, city: null } : null,
    sellerProfile: role === 'SELLER' ? { name: 'Person', shopName: 'Shop', verificationStatus: 'PENDING_VERIFICATION', description: '', address: null, city: null, specialties: [] } : null,
  };
}

function fakeStore(user = makeUser()): AuthStore & { sessions: Map<string, string>; revokeSession: ReturnType<typeof vi.fn> } {
  const sessions = new Map<string, string>();
  return {
    sessions,
    findByEmail: vi.fn(async () => null),
    createAccount: vi.fn(async () => user),
    createSession: vi.fn(async (userId, tokenHash) => { sessions.set(tokenHash, userId); }),
    findSession: vi.fn(async (tokenHash) => sessions.has(tokenHash) ? user : null),
    revokeSession: vi.fn(async (tokenHash) => { sessions.delete(tokenHash); }),
  };
}

function app(store?: AuthStore, production = false) {
  const ownerKeys = production ? [1, 2].map(() => generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')) : [];
  const config = parseConfig(production ? {
    NODE_ENV: 'production',
    ALLOWED_ORIGINS: 'https://auth.example.tn,https://client.example.tn,https://seller.example.tn,https://admin.example.tn',
    DATABASE_URL: 'postgresql://offline:offline@127.0.0.1:5432/talel_server_1_1_dev',
    DOCUMENT_STORAGE_DIR: 'D:/private-documents',
    REQUEST_IMAGE_STORAGE_DIR: 'D:/private-request-images',
    TRUST_PROXY_HOPS: '1',
    AUTH_APP_URL: 'https://auth.example.tn',
    SSO_REDIRECT_URIS: JSON.stringify({
      CLIENT: ['https://client.example.tn/sso/callback'],
      SELLER: ['https://seller.example.tn/sso/callback'],
      ADMIN: ['https://admin.example.tn/sso/callback'],
    }),
    AUTH_CHALLENGE_SECRET: 'challenge-secret-for-production-tests',
    NOTIFICATION_ENCRYPTION_KEY: 'notification-encryption-key-for-tests',
    SMS_DELIVERY_URL: 'https://sms.example.tn/send',
    SMS_DELIVERY_TOKEN: 'sms-test-token',
    EMAIL_DELIVERY_URL: 'https://email.example.tn/send',
    EMAIL_DELIVERY_TOKEN: 'email-test-token',
    HOST_EMERGENCY_PUBLIC_KEY_1: ownerKeys[0],
    HOST_EMERGENCY_PUBLIC_KEY_2: ownerKeys[1],
  } : {
    NODE_ENV: 'test',
    ALLOWED_ORIGINS: 'http://localhost:3001,http://localhost:3004',
  });
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createAuthRouter(config, store), createCentralAuthRouter(config));
  return instance;
}

describe('password and session primitives', () => {
  it('stores a salted scrypt hash and verifies only the right password', async () => {
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    expect(first).not.toBe(password);
    expect(first).not.toBe(second);
    expect(await verifyPassword(password, first)).toBe(true);
    expect(await verifyPassword('wrong password', first)).toBe(false);
    expect(await verifyPassword(password, 'malformed')).toBe(false);
  });

  it('uses opaque tokens, hashes at rest, and reads only the matching application cookie', () => {
    const token = newSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashSessionToken(token)).toHaveLength(64);
    const requestWithCookies = { headers: { cookie: `other=x; talel_seller_session=${token}; talel_client_session=wrong` } } as express.Request;
    expect(readApplicationSessionToken(requestWithCookies, 'SELLER')).toBe(token);
    expect(readApplicationSessionToken(requestWithCookies, 'CLIENT')).toBeUndefined();
    expect(sessionCookieOptions(true)).toMatchObject({ httpOnly: true, secure: true, path: '/api/v1' });
  });
});

describe('password policy primitives', () => {
  it('normalizes common-password checks consistently', () => {
    expect(isCommonPassword('PASSWORD123456')).toBe(true);
    expect(isCommonPassword('ＰＡＳＳＷＯＲＤ１２３４５６')).toBe(true);
    expect(isCommonPassword('a-unique-passphrase-with-several-words')).toBe(false);
  });

  it('checks current and historical passwords through stored scrypt hashes', async () => {
    const current = await hashPassword('Current password 2026');
    const previous = await hashPassword('Previous password 2025');
    expect(await isPasswordReused('Previous password 2025', [current, previous])).toBe(true);
    expect(await isPasswordReused('A new password for 2027', [current, previous])).toBe(false);
  });
});

describe('central authentication routes', () => {
  it('reports delivery readiness without returning provider URLs or credentials', async () => {
    const unavailableConfig = parseConfig({ NODE_ENV: 'test' });
    const unavailableApp = express(); unavailableApp.use('/api/v1', createCentralAuthRouter(unavailableConfig));
    const unavailable = await request(unavailableApp).get('/api/v1/central/capabilities');
    expect(unavailable.status).toBe(200);
    expect(unavailable.body.data).toEqual({ smsConfigured: false, emailConfigured: false });

    const configuredConfig = parseConfig({
      NODE_ENV: 'test',
      AUTH_CHALLENGE_SECRET: 'c'.repeat(40),
      NOTIFICATION_ENCRYPTION_KEY: 'n'.repeat(40),
      SMS_DELIVERY_URL: 'https://sms.example.test/send',
      SMS_DELIVERY_TOKEN: 'private-sms-token',
      EMAIL_DELIVERY_URL: 'https://email.example.test/send',
      EMAIL_DELIVERY_TOKEN: 'private-email-token',
    });
    const configuredApp = express(); configuredApp.use('/api/v1', createCentralAuthRouter(configuredConfig));
    const configured = await request(configuredApp).get('/api/v1/central/capabilities');
    expect(configured.status).toBe(200);
    expect(configured.body.data).toEqual({ smsConfigured: true, emailConfigured: true });
    expect(JSON.stringify(configured.body)).not.toContain('private-sms-token');
    expect(JSON.stringify(configured.body)).not.toContain('https://sms.example.test');
  });

  it('permanently disables the legacy password-only registration and login endpoints', async () => {
    const store = fakeStore();
    const client = request(app(store));
    const login = await client.post('/api/v1/client/auth/login').set('Origin', 'http://localhost:3001').send({ email: 'person@example.tn', password });
    const registration = await client.post('/api/v1/auth/register').set('Origin', 'http://localhost:3001').send({ email: 'new@example.tn', password, phone: '+21612345678', name: 'Seller', shopName: 'Shop' });
    expect(login.status).toBe(410);
    expect(registration.status).toBe(410);
    expect(login.body.error.code).toBe('CENTRAL_AUTH_REQUIRED');
    expect(store.createAccount).not.toHaveBeenCalled();
    expect(store.createSession).not.toHaveBeenCalled();
  });

  it('fails closed when the database is unavailable', async () => {
    const config = parseConfig({ NODE_ENV: 'test' });
    const instance = express(); instance.use(express.json()); instance.use('/api/v1', createCentralAuthRouter(config));
    const response = await request(instance).post('/api/v1/central/login').send({ identifier: 'person@example.tn', password });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('DATABASE_NOT_CONFIGURED');
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('returns an account-enumeration-safe response for password recovery without a configured mail provider', async () => {
    const response = await request(app()).post('/api/v1/central/password/forgot').set('Origin', 'http://localhost:3004').send({ email: 'person@example.tn' });
    expect(response.status).toBe(202);
    expect(response.body.data).toMatchObject({ accepted: true });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('requires a central SSO session for account security routes', async () => {
    const instance = app();
    expect((await request(instance).get('/api/v1/sessions')).status).toBe(401);
    expect((await request(instance).get('/api/v1/sessions').set('Cookie', `talel_client_session=${newSessionToken()}`)).status).toBe(401);
    expect((await request(instance).get('/api/v1/sessions').set('Cookie', `talel_sso=${newSessionToken()}`)).status).toBe(503);
  });

  it('rejects non-allowlisted redirects and non-PKCE authorization requests', async () => {
    const config = parseConfig({ NODE_ENV: 'test' });
    const instance = express(); instance.use(express.json()); instance.use('/api/v1', createCentralAuthRouter(config));
    const base = { response_type: 'code', client_id: 'CLIENT', redirect_uri: 'https://attacker.example/callback', code_challenge: 'A'.repeat(43), code_challenge_method: 'S256', state: 'S'.repeat(32), nonce: 'N'.repeat(32) };
    const denied = await request(instance).get('/api/v1/sso/authorize').query(base);
    expect(denied.status).toBe(400);
    const wrongMethod = await request(instance).get('/api/v1/sso/authorize').query({ ...base, redirect_uri: 'http://localhost:3001/sso/callback', code_challenge_method: 'plain' });
    expect(wrongMethod.status).toBe(400);
    const missingNonce = await request(instance).get('/api/v1/sso/authorize').query({ ...base, redirect_uri: 'http://localhost:3001/sso/callback', nonce: undefined });
    expect(missingNonce.status).toBe(400);
  });

  it('requires a role-specific application cookie on protected routes', async () => {
    const seller = makeUser('SELLER'); const store = fakeStore(seller); const token = newSessionToken();
    store.sessions.set(hashSessionToken(token), seller.id);
    const config = parseConfig({ NODE_ENV: 'test' }); const protectedApp = express();
    protectedApp.get('/seller', requireRole(config, 'SELLER', { store }), (_req, res) => res.status(204).end());
    const legacy = await request(protectedApp).get('/seller').set('Cookie', `talel_session=${token}`);
    const wrongApp = await request(protectedApp).get('/seller').set('Cookie', `talel_client_session=${token}`);
    const valid = await request(protectedApp).get('/seller').set('Cookie', `talel_seller_session=${token}`);
    expect(legacy.status).toBe(401);
    expect(wrongApp.status).toBe(401);
    expect(valid.status).toBe(204);
  });

  it('revokes the current application session at local logout', async () => {
    const store = fakeStore(); const token = newSessionToken(); store.sessions.set(hashSessionToken(token), 'user_1');
    const client = app(store); const cookie = `talel_client_session=${token}`;
    const me = await request(client).get('/api/v1/client/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    const logout = await request(client).post('/api/v1/client/auth/logout').set('Origin', 'http://localhost:3001').set('Cookie', cookie);
    expect(logout.status).toBe(204);
    expect(store.revokeSession).toHaveBeenCalledOnce();
    expect((await request(client).get('/api/v1/client/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
});
