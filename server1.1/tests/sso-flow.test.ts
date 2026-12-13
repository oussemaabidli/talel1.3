import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { hashOpaqueToken } from '../src/auth/challenge.js';

const prismaMock = vi.hoisted(() => ({
  ssoSession: { findFirst: vi.fn() },
  ssoAuthorizationCode: { create: vi.fn(), findUnique: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: () => prismaMock }));

const redirectUri = 'http://localhost:3000/client/sso/callback';
const ssoCookie = 'central-sso-cookie-value-with-enough-entropy';
const state = 'state-value-that-is-long-enough';
const nonce = 'nonce-value-that-is-long-enough';
const verifier = 'code-verifier-value-with-at-least-forty-three-characters';
const codeChallenge = createHash('sha256').update(verifier).digest('base64url');

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    AUTH_APP_URL: 'http://localhost:3000',
    SSO_REDIRECT_URIS: JSON.stringify({
      CLIENT: [redirectUri],
      SELLER: ['http://localhost:3000/seller/sso/callback'],
      ADMIN: ['http://localhost:3000/admin/sso/callback'],
    }),
  })));
  return instance;
}

function activeSso(roles: Array<{ role: string }>) {
  const now = new Date();
  const expiry = new Date(now.getTime() + 60 * 60_000);
  return {
    id: 'sso_1',
    userId: 'user_1',
    tokenHash: hashOpaqueToken(ssoCookie),
    revokedAt: null,
    createdAt: now,
    lastActivityAt: now,
    expiresAt: expiry,
    absoluteExpiresAt: expiry,
    deviceId: null,
    user: { id: 'user_1', isActive: true, identityStatus: 'ACTIVE', roles },
  };
}

describe('central SSO authorization and exchange', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reuses an active central session and exchanges a PKCE-bound single-use code for a host-only app session', async () => {
    const sso = activeSso([{ role: 'CLIENT' }]);
    let issuedCode: Record<string, unknown> = {};
    prismaMock.ssoSession.findFirst.mockResolvedValue(sso);
    prismaMock.ssoAuthorizationCode.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      issuedCode = { ...data, id: 'authorization_1', consumedAt: null, ssoSession: sso };
      return { id: 'authorization_1' };
    });

    const txSessionCreate = vi.fn().mockResolvedValue({ id: 'app_session_1' });
    const tx = {
      ssoAuthorizationCode: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      session: { create: txSessionCreate },
      ssoSession: { update: vi.fn().mockResolvedValue(sso) },
    };
    prismaMock.$transaction.mockImplementation(async (operation: (transaction: typeof tx) => Promise<unknown>) => operation(tx));

    const client = request(app());
    const authorize = await client.get('/api/v1/sso/authorize')
      .set('Cookie', `talel_sso=${ssoCookie}`)
      .query({
        response_type: 'code', client_id: 'CLIENT', redirect_uri: redirectUri,
        code_challenge: codeChallenge, code_challenge_method: 'S256', state, nonce,
      });

    expect(authorize.status).toBe(302);
    const location = authorize.headers.location;
    expect(location).toBeTypeOf('string');
    const callback = new URL(location!);
    expect(callback.origin + callback.pathname).toBe(redirectUri);
    expect(callback.searchParams.get('state')).toBe(state);
    const authorizationCode = callback.searchParams.get('code');
    expect(authorizationCode).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(prismaMock.ssoSession.findFirst).toHaveBeenCalledOnce();

    prismaMock.ssoAuthorizationCode.findUnique.mockResolvedValue({
      ...issuedCode,
      codeHash: hashOpaqueToken(authorizationCode!),
      clientId: 'CLIENT',
      redirectUri,
      codeChallenge,
      stateHash: hashOpaqueToken(state),
      nonce,
      ssoSessionId: sso.id,
      expiresAt: new Date(Date.now() + 60_000),
      ssoSession: sso,
    });

    const exchange = await client.post('/api/v1/sso/token').send({
      client_id: 'CLIENT', redirect_uri: redirectUri, code: authorizationCode,
      code_verifier: verifier, state, nonce,
    });

    expect(exchange.status).toBe(200);
    expect(exchange.body).toEqual({ data: { authenticated: true } });
    const cookie = exchange.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/^talel_client_session=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/api/v1');
    expect(cookie).not.toMatch(/Domain=/i);
    const appToken = decodeURIComponent(cookie.split(';', 1)[0]!.split('=', 2)[1]!);
    const createdSession = txSessionCreate.mock.calls[0]?.[0].data;
    expect(createdSession).toMatchObject({
      userId: 'user_1',
      kind: 'APPLICATION',
      application: 'CLIENT',
      ssoSessionId: 'sso_1',
      tokenHash: hashOpaqueToken(appToken),
    });
    expect(JSON.stringify(exchange.body)).not.toContain(appToken);
  });

  it('denies an active SSO session the account role does not authorize', async () => {
    prismaMock.ssoSession.findFirst.mockResolvedValue(activeSso([{ role: 'CLIENT' }]));
    const response = await request(app())
      .get('/api/v1/sso/authorize')
      .set('Cookie', `talel_sso=${ssoCookie}`)
      .query({
        response_type: 'code', client_id: 'ADMIN', redirect_uri: 'http://localhost:3000/admin/sso/callback',
        code_challenge: codeChallenge, code_challenge_method: 'S256', state, nonce,
      });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ROLE_REQUIRED');
    expect(prismaMock.ssoAuthorizationCode.create).not.toHaveBeenCalled();
  });
});
