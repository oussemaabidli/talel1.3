import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { hashOpaqueToken } from '../src/auth/challenge.js';
import { getPrismaClient } from '../src/db/prisma.js';

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: vi.fn() }));

function base64Url(value: Buffer) {
  return value.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

describe('SSO nonce binding', () => {
  beforeEach(() => vi.mocked(getPrismaClient).mockReset());

  it('rejects a code exchange with a nonce different from the authorization request', async () => {
    const state = 'state-value-that-is-long-enough';
    const verifier = 'verifier-value-that-is-at-least-forty-three-characters';
    const code = 'one-time-authorization-code-value-123456';
    const redirectUri = 'http://localhost:3001/sso/callback';
    const sessionExpiry = new Date(Date.now() + 60 * 60_000);
    const codeChallenge = base64Url(createHash('sha256').update(verifier).digest());
    const row = {
      id: 'authorization_1', codeHash: hashOpaqueToken(code), clientId: 'CLIENT', redirectUri,
      codeChallenge, stateHash: hashOpaqueToken(state), nonce: 'nonce-from-authorization-request',
      ssoSessionId: 'sso_1', expiresAt: sessionExpiry, consumedAt: null,
      ssoSession: {
        id: 'sso_1', userId: 'user_1', revokedAt: null, expiresAt: sessionExpiry,
        absoluteExpiresAt: sessionExpiry, lastActivityAt: new Date(), createdAt: new Date(), deviceId: null,
      },
    };
    const prisma = {
      ssoAuthorizationCode: { findUnique: vi.fn(async () => row) },
      $transaction: vi.fn(),
    };
    vi.mocked(getPrismaClient).mockReturnValue(prisma as never);

    const app = express();
    app.use(express.json());
    app.use('/api/v1', createCentralAuthRouter(parseConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    })));

    const response = await request(app).post('/api/v1/sso/token').send({
      client_id: 'CLIENT', redirect_uri: redirectUri, code, code_verifier: verifier,
      state, nonce: 'different-request-nonce-value',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CODE');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
