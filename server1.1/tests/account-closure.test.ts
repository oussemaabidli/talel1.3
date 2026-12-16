import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOtp } from '../src/auth/challenge.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { closureBlockersChanged } from '../src/auth/closure.js';
import { parseConfig } from '../src/config/env.js';
import { hashPassword } from '../src/auth/password.js';
import { getPrismaClient } from '../src/db/prisma.js';

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: vi.fn() }));

const challengeSecret = Buffer.alloc(32, 7).toString('base64url');
const config = parseConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
  AUTH_CHALLENGE_SECRET: challengeSecret,
});
const ssoToken = 'S'.repeat(43);
const code = '123456';

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(config));
  return instance;
}

async function makeClosureRequest(role: 'CLIENT' | 'SELLER') {
  const userId = `${role.toLowerCase()}-1`;
  const challengeId = `step-up-${role.toLowerCase()}`;
  const credential = await hashPassword('Valid Current Password 2026!');
  const user = {
    id: userId, emailNormalized: `${role.toLowerCase()}@example.test`, emailVerifiedAt: null,
    phoneNormalized: '+21612345678', phoneVerifiedAt: new Date(), identityStatus: 'ACTIVE', isActive: true,
    roles: [{ role }], credential: { passwordHash: credential },
  };
  const closureCreate = vi.fn(async () => ({ id: `closure-${role.toLowerCase()}` }));
  const updateIdentity = vi.fn();
  const hostNotification = vi.fn(async () => ({}));
  const stepUpConsume = vi.fn(async () => ({ count: 1 }));
  const audit = vi.fn(async () => ({}));
  const tx = {
    authChallenge: { updateMany: stepUpConsume },
    supportCase: { findMany: vi.fn(async () => []) },
    marketplaceRequest: { findMany: vi.fn(async () => []) },
    offer: { findMany: vi.fn(async () => []) },
    accountClosureRequest: { create: closureCreate },
    user: {
      update: updateIdentity,
      findFirst: vi.fn(async () => ({ id: 'host-1' })),
    },
    session: { updateMany: vi.fn(async () => ({ count: 0 })) },
    ssoSession: { updateMany: vi.fn(async () => ({ count: 0 })) },
    notification: { create: hostNotification },
    auditEvent: { create: audit },
  };
  const prisma = {
    user: { findUnique: vi.fn(async () => user) },
    authChallenge: { findUnique: vi.fn(async () => ({
      id: challengeId, userId, purpose: 'SENSITIVE_ACTION', actionScope: 'ACCOUNT_CLOSURE',
      status: 'SENT', attempts: 0, consumedAt: null, expiresAt: new Date(Date.now() + 5 * 60_000),
      codeHash: hashOtp(challengeId, code, challengeSecret),
    })) },
    ssoSession: { findFirst: vi.fn(async () => ({ id: 'sso-1', userId, user: { ...user } })) },
    $transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
  };
  vi.mocked(getPrismaClient).mockReturnValue(prisma as never);

  const response = await request(app())
    .post('/api/v1/account/closure/request')
    .set('Cookie', `talel_sso=${ssoToken}`)
    .send({ challengeId, code, password: 'Valid Current Password 2026!', reason: 'Closing this account' });
  return { response, closureCreate, updateIdentity, hostNotification, stepUpConsume };
}

describe('account closure decisions', () => {
  beforeEach(() => vi.mocked(getPrismaClient).mockReset());

  it('allows Client closure when no request or support blockers exist', async () => {
    const result = await makeClosureRequest('CLIENT');

    expect(result.response.status).toBe(200);
    expect(result.response.body.data).toMatchObject({
      status: 'COMPLETED',
      blockers: [],
    });
    expect(result.closureCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }));
    expect(result.updateIdentity).toHaveBeenCalledOnce();
    expect(result.stepUpConsume).toHaveBeenCalledOnce();
  });

  it('routes Seller closure to Host coordination without order-status blockers', async () => {
    const result = await makeClosureRequest('SELLER');

    expect(result.response.status).toBe(202);
    expect(result.response.body.data).toMatchObject({ status: 'PENDING_HOST_REVIEW', blockers: [] });
    expect(result.closureCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PENDING_HOST_REVIEW' }) }));
    expect(result.hostNotification).toHaveBeenCalledOnce();
    expect(result.updateIdentity).not.toHaveBeenCalled();
  });
});

describe('Seller closure blocker snapshots', () => {
  it('detects added, removed, or changed request and support blockers', () => {
    const reviewed = [
      { type: 'PENDING_CLIENT_REQUEST', id: 'request-2', status: 'OFFERS_RECEIVED' },
      { type: 'UNRESOLVED_SUPPORT', id: 'case-1', status: 'OPEN' },
    ];
    expect(closureBlockersChanged(reviewed, [...reviewed].reverse())).toBe(false);
    expect(closureBlockersChanged(reviewed, [...reviewed, { type: 'UNRESOLVED_SUPPORT', id: 'case-2', status: 'IN_PROGRESS' }])).toBe(true);
    expect(closureBlockersChanged(reviewed, [{ type: 'PENDING_CLIENT_REQUEST', id: 'request-2', status: 'CANCELLED' }])).toBe(true);
    expect(closureBlockersChanged(null, [])).toBe(true);
  });
});
