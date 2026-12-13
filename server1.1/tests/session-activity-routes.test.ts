import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOpaqueToken } from '../src/auth/challenge.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { parseConfig } from '../src/config/env.js';
import { getPrismaClient } from '../src/db/prisma.js';

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: vi.fn() }));

const config = parseConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test' });
const ssoToken = 'S'.repeat(43);
const clientToken = 'C'.repeat(43);
const user = {
  id: 'client-1', isActive: true, identityStatus: 'ACTIVE', roles: [{ role: 'CLIENT' }],
  clientProfile: { name: 'Client', phone: null, address: null, city: null }, sellerProfile: null,
};

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(config));
  return instance;
}

describe('explicit authenticated activity routes', () => {
  beforeEach(() => vi.mocked(getPrismaClient).mockReset());

  it('refreshes only the central session at the Auth origin and preserves its absolute expiry', async () => {
    const now = new Date();
    const absoluteExpiresAt = new Date(now.getTime() + 45 * 86_400_000);
    const ssoSession = {
      id: 'sso-1', userId: user.id, tokenHash: hashOpaqueToken(ssoToken), revokedAt: null,
      createdAt: new Date(now.getTime() - 30 * 86_400_000), expiresAt: new Date(now.getTime() + 10 * 86_400_000),
      absoluteExpiresAt, lastActivityAt: now,
    };
    const updateMany = vi.fn(async (_args: { where: Record<string, unknown>; data: Record<string, unknown> }) => ({ count: 1 }));
    const prisma = {
      ssoSession: {
        findFirst: vi.fn(async () => ({ ...ssoSession, user: { ...user } })),
        updateMany,
      },
    };
    vi.mocked(getPrismaClient).mockReturnValue(prisma as never);

    const response = await request(app()).post('/api/v1/central/activity').set('Cookie', `talel_sso=${ssoToken}`);

    expect(response.status).toBe(204);
    expect(updateMany).toHaveBeenCalledOnce();
    const update = updateMany.mock.calls[0]![0];
    expect(update.data.lastActivityAt).toBeInstanceOf(Date);
    expect((update.data.expiresAt as Date).getTime()).toBeLessThanOrEqual(absoluteExpiresAt.getTime());
    const setCookies = response.headers['set-cookie'];
    const cookies = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
    expect(cookies[0]).toContain('talel_sso=');
    const maxAge = Number(/Max-Age=(\d+)/.exec(cookies[0] ?? '')?.[1]);
    expect(maxAge).toBeGreaterThan(3_880_000);
    expect(maxAge).toBeLessThanOrEqual(3_888_000);
    expect(cookies[0]).not.toMatch(/Domain=/i);
  });

  it('refreshes the app session and central inactivity window only on authenticated workspace activity', async () => {
    const now = new Date();
    const absoluteExpiresAt = new Date(now.getTime() + 60 * 86_400_000);
    const appSession = {
      id: 'app-1', userId: user.id, ssoSessionId: 'sso-1', createdAt: now,
      absoluteExpiresAt, ssoSession: { createdAt: now, absoluteExpiresAt },
    };
    const ssoUpdate = vi.fn(async (_args: { where: Record<string, unknown>; data: Record<string, unknown> }) => ({ count: 1 }));
    const appUpdate = vi.fn(async (_args: { where: Record<string, unknown>; data: Record<string, unknown> }) => ({ count: 1 }));
    const sessionFind = vi.fn()
      .mockResolvedValueOnce({ user })
      .mockResolvedValueOnce(appSession);
    const prisma = {
      session: { findFirst: sessionFind, updateMany: appUpdate },
      ssoSession: { updateMany: ssoUpdate },
      $transaction: vi.fn(async (work: (tx: unknown) => Promise<boolean>) => work({
        session: { updateMany: appUpdate }, ssoSession: { updateMany: ssoUpdate },
      })),
    };
    vi.mocked(getPrismaClient).mockReturnValue(prisma as never);

    const response = await request(app()).post('/api/v1/sessions/activity').set('Cookie', `talel_client_session=${clientToken}`);

    expect(response.status).toBe(204);
    expect(sessionFind).toHaveBeenCalledTimes(2);
    expect(ssoUpdate).toHaveBeenCalledOnce();
    expect(appUpdate).toHaveBeenCalledOnce();
    const setCookies = response.headers['set-cookie'];
    const cookies = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
    expect(cookies[0]).toContain('talel_client_session=');
    expect(cookies[0]).not.toMatch(/Domain=/i);
    expect(cookies.some((cookie) => cookie.startsWith('talel_sso='))).toBe(false);
  });
});
