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

async function makeClosureRequest(role: 'CLIENT' | 'SELLER', blockers: Array<{ id: string; status: string }>) {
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
  const orderFind = vi.fn(async () => blockers);
  const tx = {
    authChallenge: { updateMany: stepUpConsume },
    order: { findMany: orderFind },
    supportCase: { findMany: vi.fn(async () => []) },
    marketplaceRequest: { findMany: vi.fn(async () => []) },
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

  it('keeps a Client active and returns a visible blocker result for current obligations', async () => {
    const result = await makeClosureRequest('CLIENT', [{ id: 'order-1', status: 'IN_PROGRESS' }]);

    expect(result.response.status).toBe(200);
    expect(result.response.body.data).toMatchObject({
      status: 'BLOCKED',
      blockers: [{ type: 'ACTIVE_ORDER', id: 'order-1', status: 'IN_PROGRESS' }],
    });
    expect(result.closureCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'BLOCKED' }) }));
    expect(result.updateIdentity).not.toHaveBeenCalled();
    expect(result.stepUpConsume).toHaveBeenCalledOnce();
  });

  it('routes Seller closure with active orders to Host coordination instead of blocking it', async () => {
    const result = await makeClosureRequest('SELLER', [{ id: 'seller-order-1', status: 'READY' }]);

    expect(result.response.status).toBe(202);
    expect(result.response.body.data).toMatchObject({ status: 'PENDING_HOST_REVIEW' });
    expect(result.response.body.data.blockers).toContainEqual({ type: 'ACTIVE_ORDER', id: 'seller-order-1', status: 'READY' });
    expect(result.closureCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PENDING_HOST_REVIEW' }) }));
    expect(result.hostNotification).toHaveBeenCalledOnce();
    expect(result.updateIdentity).not.toHaveBeenCalled();
  });
});

describe('Seller closure blocker snapshots', () => {
  it('treats order order as irrelevant but detects added, removed, or changed open orders', () => {
    const reviewed = [
      { type: 'ACTIVE_ORDER', id: 'order-2', status: 'READY' },
      { type: 'ACTIVE_ORDER', id: 'order-1', status: 'IN_PROGRESS' },
    ];
    expect(closureBlockersChanged(reviewed, [...reviewed].reverse())).toBe(false);
    expect(closureBlockersChanged(reviewed, [...reviewed, { type: 'ACTIVE_ORDER', id: 'order-3', status: 'READY' }])).toBe(true);
    expect(closureBlockersChanged(reviewed, [{ type: 'ACTIVE_ORDER', id: 'order-2', status: 'COMPLETED' }])).toBe(true);
    expect(closureBlockersChanged(null, [])).toBe(true);
  });
});
