import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { runPendingRegistrationExpiryCycle } from '../src/auth/pending-registration-worker.js';

function transactionClient(userUpdateCount = 1) {
  return {
    user: { updateMany: vi.fn(async (_args: unknown) => ({ count: userUpdateCount })) },
    clientProfile: { updateMany: vi.fn(async () => ({ count: 1 })) },
    sellerProfile: { updateMany: vi.fn(async () => ({ count: 1 })) },
    userCredential: { deleteMany: vi.fn(async () => ({ count: 1 })) },
    passwordHistory: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    authChallenge: {
      findMany: vi.fn(async () => [{ id: 'challenge-1' }]),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    notificationOutbox: { updateMany: vi.fn(async () => ({ count: 1 })) },
    auditEvent: { create: vi.fn(async () => ({ id: 'audit-1' })) },
  };
}

function prismaClient(tx: ReturnType<typeof transactionClient>, users: unknown[][]) {
  return {
    user: { findMany: vi.fn(async () => users.shift() ?? []) },
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    reservedIdentifier: { deleteMany: vi.fn(async () => ({ count: 0 })) },
  } as unknown as PrismaClient;
}

describe('pending registration expiry', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');

  it('closes expired registrations, releases unverified contacts and removes credential material', async () => {
    const tx = transactionClient();
    const prisma = prismaClient(tx, [[{ id: 'pending-user' }], []]);

    const result = await runPendingRegistrationExpiryCycle(prisma, now);

    expect(result).toEqual({ expiredCount: 1, releasedCount: 0 });
    expect(tx.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'pending-user', identityStatus: 'PENDING_VERIFICATION', pendingExpiresAt: { lte: now } },
      data: expect.objectContaining({
        identityStatus: 'CLOSED', isActive: false, closedAt: now, pendingExpiresAt: null,
        email: 'expired-pending-user@expired.invalid', emailNormalized: 'expired-pending-user@expired.invalid',
        phone: null, phoneNormalized: null,
      }),
    }));
    expect(tx.userCredential.deleteMany).toHaveBeenCalledWith({ where: { userId: 'pending-user' } });
    expect(tx.passwordHistory.deleteMany).toHaveBeenCalledWith({ where: { userId: 'pending-user' } });
    expect(tx.authChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'EXPIRED' } }));
    expect(tx.notificationOutbox.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'FAILED', processingAt: null, lastError: 'CHALLENGE_EXPIRED' } }));
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'PENDING_REGISTRATION_EXPIRED', entityId: 'pending-user' }) }));
  });

  it('does not erase credentials if verification activated the account before expiry acquired the row', async () => {
    const tx = transactionClient(0);
    const prisma = prismaClient(tx, [[{ id: 'raced-user' }], []]);

    const result = await runPendingRegistrationExpiryCycle(prisma, now);

    expect(result).toEqual({ expiredCount: 0, releasedCount: 0 });
    expect(tx.userCredential.deleteMany).not.toHaveBeenCalled();
    expect(tx.passwordHistory.deleteMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('releases only identifiers whose 30-day reservation has elapsed', async () => {
    const tx = transactionClient();
    const emailReservedUntil = new Date(now.getTime() - 1);
    const phoneReservedUntil = new Date(now.getTime() + 1);
    const prisma = prismaClient(tx, [[], [{ id: 'closed-user', emailReservedUntil, phoneReservedUntil }]]);

    const result = await runPendingRegistrationExpiryCycle(prisma, now);

    expect(result).toEqual({ expiredCount: 0, releasedCount: 1 });
    expect(tx.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'closed-user', identityStatus: 'CLOSED', emailReservedUntil: { lte: now } },
      data: expect.objectContaining({
        email: 'closed-closed-user@closed.invalid', emailNormalized: 'closed-closed-user@closed.invalid',
        emailVerifiedAt: null, emailReservedUntil: null,
      }),
    }));
    const updateArgs = tx.user.updateMany.mock.calls[0]?.[0] as { data?: Record<string, unknown> } | undefined;
    expect(updateArgs?.data).not.toHaveProperty('phone');
    expect(tx.clientProfile.updateMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'CLOSED_ACCOUNT_IDENTIFIERS_RELEASED', details: { email: true, phone: false } }),
    }));
  });
});
