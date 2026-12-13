import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';

const prismaMock = vi.hoisted(() => ({
  user: { findFirst: vi.fn() },
  auditEvent: { create: vi.fn() },
}));

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: () => prismaMock }));

function app(config: ReturnType<typeof parseConfig>) {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(config));
  return instance;
}

function config(withSms = true) {
  return parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    ...(withSms ? {
      AUTH_CHALLENGE_SECRET: 'challenge-secret-for-test-only-123456',
      NOTIFICATION_ENCRYPTION_KEY: 'notification-key-for-test-only-123456',
      SMS_DELIVERY_URL: 'https://sms.example.test/send',
      SMS_DELIVERY_TOKEN: 'provider-test-token',
    } : {}),
  });
}

describe('central login audit events', () => {
  beforeEach(() => {
    prismaMock.user.findFirst.mockReset().mockResolvedValue(null);
    prismaMock.auditEvent.create.mockReset().mockResolvedValue({ id: 'audit_1' });
  });

  it('records a rejected login without storing the submitted identifier or password', async () => {
    const response = await request(app(config()))
      .post('/api/v1/central/login')
      .send({ identifier: 'probe@example.invalid', password: 'test-only-dummy-password-42' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(response.headers['set-cookie']).toBeUndefined();
    const audit = prismaMock.auditEvent.create.mock.calls[0]?.[0].data;
    expect(audit).toMatchObject({
      actorId: null,
      action: 'LOGIN_REJECTED',
      entityType: 'AuthenticationAttempt',
      entityId: 'unresolved',
      details: { result: 'FAILURE', reason: 'INVALID_CREDENTIALS' },
    });
    expect(audit.ipAddress).toBeTruthy();
    expect(JSON.stringify(audit)).not.toContain('probe@example.invalid');
    expect(JSON.stringify(audit)).not.toContain('test-only-dummy-password-42');
  });

  it('does not require SMS delivery to evaluate a normal login', async () => {
    const response = await request(app(config(false)))
      .post('/api/v1/central/login')
      .send({ identifier: 'probe@example.invalid', password: 'test-only-dummy-password-42' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(prismaMock.user.findFirst).toHaveBeenCalledOnce();
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'LOGIN_REJECTED',
        entityType: 'AuthenticationAttempt',
        details: { result: 'FAILURE', reason: 'INVALID_CREDENTIALS' },
      }),
    }));
  });
});
