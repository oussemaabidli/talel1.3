import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { hashOpaqueToken, hashOtp, verifyOtp } from '../src/auth/challenge.js';
import { parseConfig } from '../src/config/env.js';
import { openNotificationPayload } from '../src/notifications/envelope.js';

const prismaMock = vi.hoisted(() => ({
  authChallenge: { findUnique: vi.fn() },
  user: { update: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: () => prismaMock }));

function app(withSms = true, withEmail = true) {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    AUTH_CHALLENGE_SECRET: 'test-only-registration-challenge-secret-123456',
    NOTIFICATION_ENCRYPTION_KEY: 'test-only-notification-encryption-key',
    ...(withSms ? { SMS_DELIVERY_URL: 'https://sms.example.test/send', SMS_DELIVERY_TOKEN: 'test-sms-token' } : {}),
    ...(withEmail ? { EMAIL_DELIVERY_URL: 'https://email.example.test/send', EMAIL_DELIVERY_TOKEN: 'test-email-token' } : {}),
  })));
  return instance;
}

const registration = {
  role: 'CLIENT',
  email: 'person@example.tn',
  phone: '+21620123456',
  password: 'TALEL-test-password-43!with-more-entropy',
  name: 'Test Person',
};

function transactionClient() {
  return {
    reservedIdentifier: { findFirst: vi.fn().mockResolvedValue(null) },
    user: { create: vi.fn().mockResolvedValue({ id: 'created-user' }) },
    authChallenge: { create: vi.fn().mockResolvedValue({ id: 'email-challenge' }) },
    notificationOutbox: { create: vi.fn().mockResolvedValue({ id: 'outbox-message' }) },
    auditEvent: { create: vi.fn().mockResolvedValue({ id: 'audit-event' }) },
  };
}

describe('registration response enumeration protection', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns the same public response shape for accepted and duplicate registrations', async () => {
    const tx = transactionClient();
    prismaMock.$transaction.mockImplementationOnce(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx));
    prismaMock.$transaction.mockRejectedValueOnce(Object.assign(new Error('Unique constraint violation'), { code: 'P2002' }));

    const server = app();
    const accepted = await request(server).post('/api/v1/central/register').send(registration);
    const duplicate = await request(server).post('/api/v1/central/register').send(registration);

    expect(accepted.status).toBe(202);
    expect(duplicate.status).toBe(202);
    expect(accepted.body.data).toEqual(expect.objectContaining({
      status: 'PENDING_VERIFICATION',
      message: 'If these details can be registered, the account will be created pending email activation. Phone verification comes afterward and is optional.',
      emailChallengeId: expect.stringMatching(/^[A-Za-z0-9_-]{24}$/),
      phoneChallengeId: null,
      phoneVerificationAvailable: false,
      phoneVerificationRequired: false,
      emailVerificationRequired: true,
      emailVerificationAvailable: true,
    }));
    expect(duplicate.body.data).toEqual(expect.objectContaining({
      status: accepted.body.data.status,
      message: accepted.body.data.message,
      emailChallengeId: expect.stringMatching(/^[A-Za-z0-9_-]{24}$/),
      phoneChallengeId: null,
      phoneVerificationAvailable: false,
      phoneVerificationRequired: false,
      emailVerificationRequired: true,
      emailVerificationAvailable: true,
    }));
    expect(Object.keys(duplicate.body.data).sort()).toEqual(Object.keys(accepted.body.data).sort());
  });

  it('creates a pending account without email or SMS delivery configured', async () => {
    const tx = transactionClient();
    prismaMock.$transaction.mockImplementationOnce(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx));

    const response = await request(app(false, false)).post('/api/v1/central/register').send(registration);

    expect(response.status).toBe(202);
    expect(response.body.data).toMatchObject({
      status: 'PENDING_VERIFICATION',
      phoneVerificationAvailable: false,
      phoneVerificationRequired: false,
      emailVerificationRequired: true,
      emailVerificationAvailable: false,
      phoneChallengeId: null,
    });
    expect(tx.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ phoneNormalized: null }) }));
    expect(tx.authChallenge.create).toHaveBeenCalledWith({ data: expect.objectContaining({ purpose: 'VERIFY_EMAIL', status: 'CREATED' }) });
    expect(tx.notificationOutbox.create).not.toHaveBeenCalled();
  });

  it('queues an encrypted six-digit email code and stores only its keyed hash', async () => {
    const tx = transactionClient();
    prismaMock.$transaction.mockImplementationOnce(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx));

    const response = await request(app()).post('/api/v1/central/register').send(registration);

    const challengeArgs = tx.authChallenge.create.mock.calls[0]?.[0] as { data: { id: string; codeHash: string; tokenHash?: string } };
    const outboxArgs = tx.notificationOutbox.create.mock.calls[0]?.[0] as { data: { payload: unknown } };
    const payload = openNotificationPayload(outboxArgs.data.payload, 'test-only-notification-encryption-key');
    expect(response.status).toBe(202);
    expect(payload.code).toMatch(/^\d{6}$/);
    expect(verifyOtp(challengeArgs.data.id, payload.code as string, challengeArgs.data.codeHash, 'test-only-registration-challenge-secret-123456')).toBe(true);
    expect(challengeArgs.data).not.toHaveProperty('tokenHash');
  });

  it('activates the identity after email verification even when no phone is verified', async () => {
    const token = 'test-email-verification-token-that-is-long-enough';
    prismaMock.authChallenge.findUnique.mockResolvedValue({
      id: 'email_challenge', userId: 'created-user', purpose: 'VERIFY_EMAIL', status: 'SENT',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const tx = {
      authChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      user: { update: vi.fn().mockResolvedValueOnce({ identityStatus: 'PENDING_VERIFICATION' }).mockResolvedValueOnce({ identityStatus: 'ACTIVE' }) },
      auditEvent: { create: vi.fn().mockResolvedValue({ id: 'audit-event' }) },
    };
    prismaMock.$transaction.mockImplementationOnce(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx));

    const response = await request(app()).post('/api/v1/central/verify-email').send({ token });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ verified: true, phoneVerificationAvailable: false, phoneChallengeId: null });
    expect(prismaMock.authChallenge.findUnique).toHaveBeenCalledWith({ where: { tokenHash: hashOpaqueToken(token) } });
    expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { identityStatus: 'ACTIVE', pendingExpiresAt: null } }));
  });

  it('activates the identity with a valid email code bound to its challenge', async () => {
    const code = '042817';
    const challengeId = 'email_challenge';
    prismaMock.authChallenge.findUnique.mockResolvedValue({
      id: challengeId, userId: 'created-user', purpose: 'VERIFY_EMAIL', status: 'SENT',
      codeHash: hashOtp(challengeId, code, 'test-only-registration-challenge-secret-123456'),
      attempts: 0, expiresAt: new Date(Date.now() + 60_000),
    });
    const tx = {
      authChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      user: { update: vi.fn().mockResolvedValueOnce({ identityStatus: 'PENDING_VERIFICATION' }).mockResolvedValueOnce({ identityStatus: 'ACTIVE' }) },
      auditEvent: { create: vi.fn().mockResolvedValue({ id: 'audit-event' }) },
    };
    prismaMock.$transaction.mockImplementationOnce(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx));

    const response = await request(app()).post('/api/v1/central/verify-email').send({ challengeId, code });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ verified: true, phoneVerificationAvailable: false, phoneChallengeId: null });
    expect(prismaMock.authChallenge.findUnique).toHaveBeenCalledWith({ where: { id: challengeId } });
    expect(tx.authChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: challengeId, attempts: { lt: 5 } }) }));
  });
});
