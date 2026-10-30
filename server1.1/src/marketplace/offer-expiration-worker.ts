import { Prisma, PrismaClient } from '@prisma/client';

export async function expireOffersOnce(prisma: PrismaClient, now: Date, batchSize = 100): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const expired = await tx.offer.findMany({ where: { status: 'PENDING', expiresAt: { lte: now } }, orderBy: { expiresAt: 'asc' }, take: batchSize, select: { id: true, sellerId: true, request: { select: { clientId: true } } } });
        let count = 0;
        for (const offer of expired) {
          const changed = await tx.offer.updateMany({ where: { id: offer.id, status: 'PENDING', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });
          if (!changed.count) continue;
          await tx.offerEvent.create({ data: { offerId: offer.id, fromState: 'PENDING', toState: 'EXPIRED', note: 'Offer expired by scheduled worker.' } });
          await tx.notification.create({ data: { userId: offer.sellerId, type: 'OFFER_EXPIRED', title: 'Offer expired', message: 'Your offer expired before the Client responded.', link: '/seller/offers' } });
          await tx.notification.create({ data: { userId: offer.request.clientId, type: 'OFFER_EXPIRED', title: 'Offer expired', message: 'A seller offer on your request has expired.', link: '/client/offers' } });
          count += changed.count;
        }
        return count;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (caught) {
      if (!(caught instanceof Prisma.PrismaClientKnownRequestError && caught.code === 'P2034') || attempt === 2) throw caught;
    }
  }
  return 0;
}

export function startOfferExpirationWorker(prisma: PrismaClient, onError: (error: unknown) => void = () => undefined, intervalMs = 60_000) {
  let active = false;
  let stopped = false;
  const run = async () => {
    if (active || stopped) return;
    active = true;
    try { await expireOffersOnce(prisma, new Date()); } catch (error) { onError(error); }
    finally { active = false; }
  };
  const timer = setInterval(() => { void run(); }, intervalMs);
  timer.unref();
  void run();
  return () => { stopped = true; clearInterval(timer); };
}
