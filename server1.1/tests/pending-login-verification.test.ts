import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { hashPassword } from '../src/auth/password.js';
import { parseConfig } from '../src/config/env.js';

const prismaMock = vi.hoisted(() => ({
  user: { findFirst: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: () => prismaMock }));

const password = 'test-only-password-that-is-long-enough-1';

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    AUTH_CHALLENGE_SECRET: 'test-only-challenge-secret-at-least-32-chars',
    NOTIFICATION_ENCRYPTION_KEY: 'test-only-notification-encryption-key',
    SMS_DELIVERY_URL: 'https://sms.example.test/send',
    SMS_DELIVERY_TOKEN: 'test-sms-token',
    EMAIL_DELIVERY_URL: 'https://email.example.test/send',
    EMAIL_DELIVERY_TOKEN: 'test-email-token',
  })));
  return instance;
}

async function submitPendingLogin(overrides: { phoneVerifiedAt: Date | null; emailVerifiedAt: Date | null }) {
  const user = {
    id: 'pending_user',
    email: 'pending@example.tn',
    emailNormalized: 'pending@example.tn',
    phone: '+21620123456',
    phoneNormalized: '+21620123456',
    phoneVerifiedAt: overrides.phoneVerifiedAt,
    emailVerifiedAt: overrides.emailVerifiedAt,
    identityStatus: 'PENDING_VERIFICATION',
    pendingExpiresAt: new Date(Date.now() + 24 * 60 * 60_000),
    isActive: true,
    credential: { passwordHash: await hashPassword(password) },
    roles: [{ role: 'CLIENT' }],
  };

  prismaMock.user.findFirst.mockReset().mockResolvedValueOnce(user);
  const tx = {
    user: { update: vi.fn().mockResolvedValue({}) },
    authChallenge: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
    notificationOutbox: { create: vi.fn().mockResolvedValue({}) },
    auditEvent: { create: vi.fn().mockResolvedValue({}) },
  };
  prismaMock.$transaction.mockImplementation(async (operation: (transaction: typeof tx) => Promise<unknown>) => operation(tx));

  return request(app())
    .post('/api/v1/central/login')
    .send({ identifier: user.email, password });
}

describe('pending identity sign-in verification guidance', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires email activation but never requires phone verification to activate the account', async () => {
    const response = await submitPendingLogin({ phoneVerifiedAt: new Date(), emailVerifiedAt: null });

    expect(response.status).toBe(202);
    expect(response.body.data).toMatchObject({
      status: 'PENDING_VERIFICATION',
      phoneVerificationRequired: false,
      emailVerificationRequired: true,
    });
  });
});
