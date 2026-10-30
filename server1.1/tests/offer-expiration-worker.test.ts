import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { expireOffersOnce } from '../src/marketplace/offer-expiration-worker.js';

describe('scheduled offer expiration', () => {
  it('uses the supplied instant, conditionally expires rows, and writes events only for changed offers', async () => {
    const now = new Date('2026-10-25T12:00:00.000Z');
    const updateMany = vi.fn(async ({ where }: any) => ({ count: where.id === 'expired_1' ? 1 : 0 }));
    const createEvent = vi.fn(async () => ({}));
    const tx = {
      offer: {
        findMany: vi.fn(async () => [{ id: 'expired_1', sellerId: 'seller_1', request: { clientId: 'client_1' } }, { id: 'raced_2', sellerId: 'seller_2', request: { clientId: 'client_2' } }]),
        updateMany,
      },
      offerEvent: { create: createEvent },
      notification: { create: vi.fn(async () => ({})) },
    };
    const prisma = { $transaction: async (callback: (tx: any) => Promise<unknown>, options: unknown) => { expect(options).toEqual({ isolationLevel: 'Serializable' }); return callback(tx); } };
    const result = await expireOffersOnce(prisma as unknown as PrismaClient, now, 30);
    expect(result).toBe(1);
    expect(tx.offer.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'PENDING', expiresAt: { lte: now } }, take: 30 }));
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(createEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: { offerId: 'expired_1', fromState: 'PENDING', toState: 'EXPIRED', note: 'Offer expired by scheduled worker.' } }));
  });
});
