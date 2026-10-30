import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';
import { createAuthRouter } from '../src/auth/routes.js';
import { requireRole } from '../src/auth/authorize.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { hashSessionToken, newSessionToken, readSessionToken, sessionCookieOptions } from '../src/auth/session.js';
import type { AuthStore, PublicUserRecord } from '../src/auth/store.js';

const password = 'correct horse battery staple';

function makeUser(role: 'CLIENT' | 'SELLER' | 'HOST' = 'CLIENT', passwordHash?: string): PublicUserRecord & { credential?: { passwordHash: string } } {
  return {
    id: 'user_1', email: 'person@example.tn', phone: null, isActive: true, roles: [{ role }],
    clientProfile: role === 'CLIENT' ? { name: 'Person', phone: null, address: null, city: null } : null,
    sellerProfile: role === 'SELLER' ? {
      name: 'Person', shopName: 'Shop', verificationStatus: 'PENDING_VERIFICATION',
      description: '', address: null, city: null, specialties: [],
    } : null,
    ...(passwordHash ? { credential: { passwordHash } } : {}),
  };
}

function fakeStore(user = makeUser(), encodedPassword = 'not-used'): AuthStore & { sessions: Map<string, string>; revokeSession: ReturnType<typeof vi.fn> } {
  const sessions = new Map<string, string>();
  return {
    sessions,
    findByEmail: vi.fn(async () => ({ ...user, credential: { passwordHash: encodedPassword } })),
    createAccount: vi.fn(async (role, input) => ({ ...makeUser(role), email: String(input.email).trim() })),
    createSession: vi.fn(async (userId, tokenHash) => { sessions.set(tokenHash, userId); }),
    findSession: vi.fn(async (tokenHash) => {
      const userId = sessions.get(tokenHash);
      return userId ? user : null;
    }),
    revokeSession: vi.fn(async (tokenHash) => { sessions.delete(tokenHash); }),
  };
}

function app(store?: AuthStore, production = false) {
  const config = parseConfig({
    NODE_ENV: production ? 'production' : 'test',
    ALLOWED_ORIGINS: production ? 'https://client.example.tn' : 'http://localhost:3001',
    ...(production ? { DATABASE_URL: 'postgresql://offline:offline@127.0.0.1:5432/talel_server_1_1_dev' } : {}),
    ...(production ? { DOCUMENT_STORAGE_DIR: 'D:/private-documents' } : {}),
    ...(production ? { REQUEST_IMAGE_STORAGE_DIR: 'D:/private-request-images' } : {}),
    SESSION_TTL_HOURS: '12',
  });
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createAuthRouter(config, store));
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

  it('generates unguessable-format tokens and hashes them before persistence', () => {
    const first = newSessionToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newSessionToken()).not.toBe(first);
    expect(hashSessionToken(first)).not.toBe(first);
    expect(hashSessionToken(first)).toHaveLength(64);
  });

  it('reads only the named well-formed cookie and uses secure production flags', () => {
    const token = newSessionToken();
    const req = { headers: { cookie: `other=x; talel_session=${token}` } } as express.Request;
    expect(readSessionToken(req)).toBe(token);
    expect(readSessionToken({ headers: { cookie: `talel_session=${token}.bad` } } as express.Request)).toBeUndefined();
    expect(sessionCookieOptions(true)).toMatchObject({ httpOnly: true, secure: true, sameSite: 'none', path: '/api/v1' });
    expect(sessionCookieOptions(false)).toMatchObject({ httpOnly: true, secure: false, sameSite: 'lax', path: '/api/v1' });
  });
});

describe('authentication routes', () => {
  it('registers clients transactionally through the store and returns only safe fields', async () => {
    const store = fakeStore();
    const response = await request(app(store)).post('/api/v1/client/auth/register').set('Origin', 'http://localhost:3001').send({
      email: ' PERSON@example.tn ', password, name: ' Person ', phone: '+21612345678',
    });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ id: 'user_1', roles: ['CLIENT'], clientProfile: { name: 'Person' } });
    expect(response.body.data.user).toMatchObject({ id: 'user_1', email: 'PERSON@example.tn', role: 'CLIENT', name: 'Person' });
    expect(JSON.stringify(response.body)).not.toMatch(/password|credential/i);
    expect(store.createAccount).toHaveBeenCalledWith('CLIENT', expect.objectContaining({ email: 'PERSON@example.tn' }), expect.stringMatching(/^scrypt\$/));
    expect(vi.mocked(store.createAccount).mock.calls[0]?.[1]).not.toHaveProperty('password');
    expect(store.createSession).toHaveBeenCalledOnce();
    expect(response.headers['set-cookie']?.[0]).toMatch(/HttpOnly/);
    expect(response.headers['set-cookie']?.[0]).toMatch(/SameSite=Lax/);
    expect(response.headers['set-cookie']?.[0]).toMatch(/Path=\/api\/v1/);
  });

  it('rejects weak passwords and unexpected privilege fields before account creation', async () => {
    const store = fakeStore();
    const weak = await request(app(store)).post('/api/v1/client/auth/register').set('Origin', 'http://localhost:3001').send({ email: 'a@example.tn', password: 'short', name: 'A' });
    const escalation = await request(app(store)).post('/api/v1/client/auth/register').set('Origin', 'http://localhost:3001').send({ email: 'a@example.tn', password, name: 'A', role: 'HOST' });
    expect(weak.status).toBe(400);
    expect(escalation.status).toBe(400);
    expect(store.createAccount).not.toHaveBeenCalled();
  });

  it('accepts seller registration profile fields and preserves categories as specialties', async () => {
    const store = fakeStore(makeUser('SELLER'));
    const response = await request(app(store)).post('/api/v1/auth/register').set('Origin', 'http://localhost:3001').send({
      email: 'seller@example.tn', password, phone: '+21612345678', name: 'Seller', shopName: 'Seller Shop',
      categories: ['Mécanique', 'Filtres'], governorate: 'Tunis', postalCode: '1000',
    });
    expect(response.status).toBe(201);
    expect(store.createAccount).toHaveBeenCalledWith('SELLER', expect.objectContaining({ categories: ['Mécanique', 'Filtres'], governorate: 'Tunis', postalCode: '1000' }), expect.stringMatching(/^scrypt\$/));
    expect(response.body.data).toMatchObject({ verificationStatus: 'pending_verification', profile: { verificationStatus: 'pending_verification' } });
  });

  it('returns seller auth profile fields and verification status in the portal contract', async () => {
    const encoded = await hashPassword(password);
    const response = await request(app(fakeStore(makeUser('SELLER'), encoded)))
      .post('/api/v1/auth/login').set('Origin', 'http://localhost:3001')
      .send({ email: 'person@example.tn', password });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      verificationStatus: 'pending_verification',
      profile: { name: 'Person', shopName: 'Shop', verificationStatus: 'pending_verification' },
    });
  });

  it('logs in with normalized email and enforces the portal role', async () => {
    const encoded = await hashPassword(password);
    const store = fakeStore(makeUser('CLIENT'), encoded);
    const client = request(app(store));
    const ok = await client.post('/api/v1/client/auth/login').set('Origin', 'http://localhost:3001').send({ email: ' PERSON@example.tn ', password });
    expect(ok.status).toBe(200);
    expect(ok.headers['set-cookie']?.[0]).toMatch(/HttpOnly/);
    const forbidden = await client.post('/api/v1/host/auth/login').set('Origin', 'http://localhost:3001').send({ email: 'person@example.tn', password });
    expect(forbidden.status).toBe(403);
    const invalid = await client.post('/api/v1/client/auth/login').set('Origin', 'http://localhost:3001').send({ email: 'person@example.tn', password: 'incorrect password' });
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('keeps a valid session role-scoped when the same API cookie is used by another portal', async () => {
    const encoded = await hashPassword(password);
    const sellerApp = app(fakeStore(makeUser('SELLER'), encoded));
    const signedIn = await request(sellerApp).post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:3001').send({ email: 'person@example.tn', password });
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers['set-cookie']?.[0]?.split(';')[0];
    expect(cookie).toMatch(/^talel_session=/);
    const sellerMe = await request(sellerApp).get('/api/v1/auth/me').set('Cookie', cookie!);
    const clientMe = await request(sellerApp).get('/api/v1/client/auth/me').set('Cookie', cookie!);
    expect(sellerMe.status).toBe(200);
    expect(clientMe.status).toBe(403);
    expect(clientMe.body.error.code).toBe('ROLE_REQUIRED');
  });

  it('rejects inactive accounts and reflects revoked sessions from /me', async () => {
    const encoded = await hashPassword(password);
    const inactive = { ...makeUser('CLIENT'), isActive: false };
    const inactiveResponse = await request(app(fakeStore(inactive, encoded))).post('/api/v1/client/auth/login').set('Origin', 'http://localhost:3001').send({ email: 'person@example.tn', password });
    expect(inactiveResponse.status).toBe(401);

    const store = fakeStore();
    const client = app(store);
    const signedIn = await request(client).post('/api/v1/client/auth/register').set('Origin', 'http://localhost:3001').send({ email: 'person@example.tn', password, name: 'Person' });
    const cookieHeader = signedIn.headers['set-cookie']?.[0];
    if (!cookieHeader) throw new Error('Expected a session cookie.');
    const cookie = cookieHeader.split(';')[0]!;
    const me = await request(client).get('/api/v1/client/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.data.roles).toEqual(['CLIENT']);
    expect(me.body.data.clientProfile.name).toBe('Person');
    const loggedOut = await request(client).post('/api/v1/auth/logout').set('Origin', 'http://localhost:3001').set('Cookie', cookie);
    expect(loggedOut.status).toBe(204);
    expect(store.revokeSession).toHaveBeenCalledOnce();
    const afterLogout = await request(client).get('/api/v1/client/auth/me').set('Cookie', cookie);
    expect(afterLogout.status).toBe(401);
  });

  it('uses production Secure and SameSite=None cookie attributes', async () => {
    const store = fakeStore();
    const response = await request(app(store, true)).post('/api/v1/client/auth/register').set('Origin', 'https://client.example.tn').send({ email: 'person@example.tn', password, name: 'Person' });
    expect(response.status).toBe(201);
    expect(response.headers['set-cookie']?.[0]).toMatch(/Secure/);
    expect(response.headers['set-cookie']?.[0]).toMatch(/SameSite=None/);
  });

  it('applies role and verified-seller middleware using the server-side session record', async () => {
    const seller = makeUser('SELLER');
    const store = fakeStore(seller);
    const config = parseConfig({ NODE_ENV: 'test' });
    const token = newSessionToken();
    store.sessions.set(hashSessionToken(token), seller.id);
    const protectedApp = express();
    protectedApp.get('/client', requireRole(config, 'CLIENT', { store }), (_req, res) => res.status(204).end());
    protectedApp.get('/seller', requireRole(config, 'SELLER', { store }), (_req, res) => res.status(204).end());
    protectedApp.get('/seller/verified', requireRole(config, 'SELLER', { store, verifiedSeller: true }), (_req, res) => res.status(204).end());
    const cookie = `talel_session=${token}`;
    expect((await request(protectedApp).get('/client').set('Cookie', cookie)).status).toBe(403);
    expect((await request(protectedApp).get('/seller').set('Cookie', cookie)).status).toBe(204);
    const pending = await request(protectedApp).get('/seller/verified').set('Cookie', cookie);
    expect(pending.status).toBe(403);
    expect(pending.body.error.code).toBe('SELLER_VERIFICATION_REQUIRED');
    seller.sellerProfile!.verificationStatus = 'VERIFIED';
    expect((await request(protectedApp).get('/seller/verified').set('Cookie', cookie)).status).toBe(204);
  });

  it('limits repeated sign-in attempts by client address', async () => {
    const store = fakeStore();
    const client = request(app(store));
    let last;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      last = await client.post('/api/v1/client/auth/login').set('Origin', 'http://localhost:3001').send({ email: 'unknown@example.tn', password });
    }
    expect(last?.status).toBe(429);
    expect(last?.headers['retry-after']).toBeDefined();
  });
});
