import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { verifyOtp } from '../src/auth/challenge.js';
import { parseConfig } from '../src/config/env.js';
import { openNotificationPayload } from '../src/notifications/envelope.js';

const prismaMock = vi.hoisted(() => ({
  authChallenge: { findUnique: vi.fn() },
  notificationOutbox: { findFirst: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: () => prismaMock }));

function app(includeChallengeSecret = true) {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    ...(includeChallengeSecret ? { AUTH_CHALLENGE_SECRET: 'test-only-resend-challenge-secret-123456' } : {}),
    NOTIFICATION_ENCRYPTION_KEY: 'test-only-notification-encryption-key',
    SMS_DELIVERY_URL: 'https://sms.example.test/send',
    SMS_DELIVERY_TOKEN: 'test-sms-token',
    EMAIL_DELIVERY_URL: 'https://email.example.test/send',
    EMAIL_DELIVERY_TOKEN: 'test-email-token',
  })));
  return instance;
}

function challenge() {
  return {
    id: 'verify-phone-challenge',
    userId: 'pending-user',
    purpose: 'VERIFY_PHONE',
    identifier: '+21620123456',
    actionScope: null,
    status: 'CREATED',
    attempts: 0,
    resendCount: 0,
    resendWindowStartedAt: new Date(Date.now() - 30_000),
    lastSentAt: null,
    expiresAt: new Date(Date.now() + 5 * 60_000),
    user: {
      id: 'pending-user',
      emailNormalized: 'person@example.tn',
      phoneNormalized: '+21620123456',
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
      pendingExpiresAt: new Date(Date.now() + 24 * 60 * 60_000),
      identityStatus: 'PENDING_VERIFICATION',
      isActive: true,
    },
  };
}

function emailChallenge() {
  const phone = challenge();
  return {
    ...phone,
    id: 'verify-email-challenge',
    purpose: 'VERIFY_EMAIL',
    identifier: 'person@example.tn',
    tokenHash: 'old-link-hash',
    user: { ...phone.user, emailVerifiedAt: null },
  };
}

describe('verification challenge resend cooldown', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps cooldown responses indistinguishable from an unknown challenge', async () => {
    prismaMock.authChallenge.findUnique.mockResolvedValue(challenge());
    prismaMock.notificationOutbox.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 10_000) });

    const server = app();
    const coolingDown = await request(server).post('/api/v1/central/challenges/verify-phone-challenge/resend').send({});
    prismaMock.authChallenge.findUnique.mockResolvedValueOnce(null);
    const unknown = await request(server).post('/api/v1/central/challenges/opaque-placeholder/resend').send({});

    expect(coolingDown.status).toBe(202);
    expect(coolingDown.body).toEqual({ data: { accepted: true } });
    expect(unknown.status).toBe(coolingDown.status);
    expect(unknown.body).toEqual(coolingDown.body);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('returns the generic accepted response when the resend limit has been reached', async () => {
    prismaMock.authChallenge.findUnique.mockResolvedValue({
      ...challenge(),
      resendCount: 5,
      resendWindowStartedAt: new Date(Date.now() - 30 * 60_000),
      lastSentAt: new Date(Date.now() - 61_000),
    });
    prismaMock.notificationOutbox.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 61_000) });

    const response = await request(app()).post('/api/v1/central/challenges/verify-phone-challenge/resend').send({});

    expect(response.status).toBe(202);
    expect(response.body).toEqual({ data: { accepted: true } });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('allows a new request after the queued delivery cooldown has elapsed', async () => {
    prismaMock.authChallenge.findUnique.mockResolvedValue(challenge());
    prismaMock.notificationOutbox.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 61_000) });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const outboxCreate = vi.fn().mockResolvedValue({ id: 'outbox_1' });
    const tx = { authChallenge: { updateMany }, notificationOutbox: { create: outboxCreate } };
    prismaMock.$transaction.mockImplementation(async (operation: (transaction: typeof tx) => Promise<unknown>) => operation(tx));

    const response = await request(app()).post('/api/v1/central/challenges/verify-phone-challenge/resend').send({});

    expect(response.status).toBe(202);
    expect(response.body.data).toEqual({ accepted: true });
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'verify-phone-challenge', status: 'CREATED', resendCount: 0 }),
      data: expect.objectContaining({ status: 'CREATED', resendCount: { increment: 1 } }),
    }));
    expect(outboxCreate).toHaveBeenCalledOnce();
  });

  it('resends email verification as a six-digit code and retires the previous link hash', async () => {
    prismaMock.authChallenge.findUnique.mockResolvedValue(emailChallenge());
    prismaMock.notificationOutbox.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 61_000) });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const outboxCreate = vi.fn().mockResolvedValue({ id: 'outbox_email_1' });
    const tx = { authChallenge: { updateMany }, notificationOutbox: { create: outboxCreate } };
    prismaMock.$transaction.mockImplementation(async (operation: (transaction: typeof tx) => Promise<unknown>) => operation(tx));

    const response = await request(app()).post('/api/v1/central/challenges/verify-email-challenge/resend').send({});

    const update = updateMany.mock.calls[0]?.[0] as { data: { codeHash: string; tokenHash: null } };
    const outbox = outboxCreate.mock.calls[0]?.[0] as { data: { template: string; payload: unknown } };
    const payload = openNotificationPayload(outbox.data.payload, 'test-only-notification-encryption-key');
    expect(response.status).toBe(202);
    expect(outbox.data.template).toBe('VERIFY_EMAIL');
    expect(payload.code).toMatch(/^\d{6}$/);
    expect(update.data.tokenHash).toBeNull();
    expect(verifyOtp('verify-email-challenge', payload.code as string, update.data.codeHash, 'test-only-resend-challenge-secret-123456')).toBe(true);
  });

  it('does not attempt email OTP resend when the challenge hashing secret is unavailable', async () => {
    prismaMock.authChallenge.findUnique.mockResolvedValue(emailChallenge());

    const response = await request(app(false)).post('/api/v1/central/challenges/verify-email-challenge/resend').send({});

    expect(response.status).toBe(202);
    expect(response.body).toEqual({ data: { accepted: true } });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
