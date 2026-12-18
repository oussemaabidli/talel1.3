import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { hashOpaqueToken } from '../src/auth/challenge.js';
import { hashPassword } from '../src/auth/password.js';

const prismaMock = vi.hoisted(() => ({
  user: { findFirst: vi.fn() },
  device: { upsert: vi.fn() },
  ssoSession: { create: vi.fn() },
  auditEvent: { create: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: () => prismaMock }));

const password = 'correct horse battery staple';
const deviceToken = 'test-device-token-with-sufficient-randomness';

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
    AUTH_CHALLENGE_SECRET: 'test-only-login-challenge-secret-123456',
  })));
  return instance;
}

describe('password-only normal sign-in', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['CLIENT', 'SELLER'] as const)('records a device sign-in for the %s workspace without SMS delivery', async (role) => {
    const user = {
      id: `${role.toLowerCase()}_1`,
      isActive: true,
      identityStatus: 'ACTIVE',
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: null,
      phoneNormalized: null,
      credential: { passwordHash: await hashPassword(password) },
      roles: [{ role }],
    };
    prismaMock.user.findFirst.mockResolvedValue(user);
    const ssoCreate = vi.fn().mockResolvedValue({ id: 'sso_1' });
    const tx = {
      device: {
        upsert: vi.fn().mockResolvedValue({ id: 'device_1' }),
        findMany: vi.fn().mockResolvedValue([{ id: 'device_1' }]),
        update: vi.fn(),
      },
      ssoSession: { create: ssoCreate, updateMany: vi.fn() },
      session: { updateMany: vi.fn() },
      notification: { create: vi.fn() },
      auditEvent: { create: vi.fn() },
    };
    prismaMock.$transaction.mockImplementation(async (operation: (transaction: typeof tx) => Promise<unknown>) => operation(tx));

    const response = await request(app())
      .post('/api/v1/central/login')
      .set('Cookie', `talel_device=${deviceToken}`)
      .send({ identifier: 'seller@example.test', password });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ authenticated: true, roles: [role] });
    const setCookie = response.headers['set-cookie'];
    const cookies: string[] = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
    const ssoCookie = cookies.find((cookie: string) => cookie.startsWith('talel_sso=')) ?? '';
    expect(ssoCookie).toContain('HttpOnly');
    expect(ssoCookie).toContain('Path=/api/v1');
    expect(ssoCookie).not.toMatch(/Domain=/i);
    const token = decodeURIComponent(ssoCookie.split(';', 1)[0]!.split('=', 2)[1]!);
    expect(cookies.some((cookie: string) => cookie.startsWith('talel_device='))).toBe(true);
    expect(ssoCreate).toHaveBeenCalledOnce();
    expect(ssoCreate.mock.calls[0]?.[0].data).toMatchObject({
      userId: user.id,
      tokenHash: hashOpaqueToken(token),
      deviceId: 'device_1',
    });
    expect(JSON.stringify(response.body)).not.toContain(token);
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'SSO_SESSION_CREATED' }),
    }));
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'LOGIN_SUCCEEDED', details: { result: 'SUCCESS' } }),
    }));
    const workspace = role === 'CLIENT' ? 'Client' : 'Seller';
    expect(tx.notification.create).toHaveBeenCalledWith({ data: {
      userId: user.id,
      type: 'DEVICE_SIGNED_IN',
      title: 'New sign-in detected',
      message: `Your account signed in to the ${workspace} interface on a device. If this was not you, update your password.`,
      link: role === 'CLIENT' ? '/client/profile' : '/seller/profile',
    } });
  });

  it('rejects the retired login OTP endpoint', async () => {
    const response = await request(app())
      .post('/api/v1/central/login/otp')
      .send({ challengeId: 'legacy-challenge', code: '042681' });

    expect(response.status).toBe(410);
    expect(response.body.error.code).toBe('LOGIN_OTP_REMOVED');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
