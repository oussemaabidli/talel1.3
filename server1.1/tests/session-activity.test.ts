import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { PrismaAuthStore } from '../src/auth/store.js';

const user = {
  id: 'user-1', email: 'client@example.test', phone: '+21612345678', isActive: true,
  roles: [{ role: 'CLIENT' as const }], clientProfile: { name: 'Client', phone: null, address: null, city: null }, sellerProfile: null,
};

describe('authenticated session activity', () => {
  it('validates ordinary protected requests without refreshing the inactivity timer', async () => {
    const updateMany = vi.fn();
    const prisma = {
      session: { findFirst: vi.fn().mockResolvedValue({ user }), updateMany },
      ssoSession: { updateMany },
    } as unknown as PrismaClient;
    const store = new PrismaAuthStore(prisma, 30, 90);
    await expect(store.findSession('session-hash', new Date(), 'CLIENT')).resolves.toEqual(user);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('refreshes application and central inactivity deadlines only on explicit activity', async () => {
    const now = new Date('2026-11-23T12:00:00.000Z');
    const absoluteExpiresAt = new Date(now.getTime() + 90 * 86_400_000);
    const sessionFind = vi.fn().mockResolvedValue({
      id: 'app-session-1', userId: user.id, ssoSessionId: 'sso-session-1', createdAt: now,
      absoluteExpiresAt, ssoSession: { createdAt: now, absoluteExpiresAt },
    });
    const touchSso = vi.fn().mockResolvedValue({ count: 1 });
    const touchApp = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      session: { findFirst: sessionFind },
      $transaction: vi.fn(async (work: (tx: unknown) => Promise<boolean>) => work({
        ssoSession: { updateMany: touchSso }, session: { updateMany: touchApp },
      })),
    } as unknown as PrismaClient;
    const store = new PrismaAuthStore(prisma, 30, 90);

    await expect(store.touchSession('session-hash', now, 'CLIENT')).resolves.toBe(true);
    expect(touchSso).toHaveBeenCalledOnce();
    expect(touchApp).toHaveBeenCalledOnce();
    expect(touchSso.mock.calls[0]?.[0].data).toEqual({ lastActivityAt: now, expiresAt: new Date(now.getTime() + 30 * 86_400_000) });
    expect(touchApp.mock.calls[0]?.[0].data).toEqual({ lastActivityAt: now, expiresAt: new Date(now.getTime() + 30 * 86_400_000) });
  });

  it('does not refresh the central timer when the app session was revoked concurrently', async () => {
    const now = new Date('2026-11-23T12:00:00.000Z');
    const sessionFind = vi.fn().mockResolvedValue({
      id: 'app-session-1', userId: user.id, ssoSessionId: 'sso-session-1', createdAt: now,
      absoluteExpiresAt: null, ssoSession: { createdAt: now, absoluteExpiresAt: null },
    });
    const touchSso = vi.fn().mockResolvedValue({ count: 1 });
    const touchApp = vi.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      session: { findFirst: sessionFind },
      $transaction: vi.fn(async (work: (tx: unknown) => Promise<boolean>) => work({
        ssoSession: { updateMany: touchSso }, session: { updateMany: touchApp },
      })),
    } as unknown as PrismaClient;
    const store = new PrismaAuthStore(prisma, 30, 90);

    await expect(store.touchSession('session-hash', now, 'CLIENT')).resolves.toBe(false);
    expect(touchSso).toHaveBeenCalledOnce();
    expect(touchApp).toHaveBeenCalledOnce();
  });
});
