import { Prisma, PrismaClient } from '@prisma/client';
import type { NotificationEmailConfig } from '../notifications/user-notification.js';
import { createInAppNotification } from '../notifications/user-notification.js';
import { startDrainableWorker } from '../worker-lifecycle.js';

export async function expireOffersOnce(prisma: PrismaClient, now: Date, batchSize = 100, notificationConfig?: NotificationEmailConfig): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const expired = await tx.offer.findMany({ where: { status: 'PENDING', expiresAt: { lte: now } }, orderBy: { expiresAt: 'asc' }, take: batchSize, select: { id: true, sellerId: true, request: { select: { clientId: true } } } });
        let count = 0;
        for (const offer of expired) {
          const changed = await tx.offer.updateMany({ where: { id: offer.id, status: 'PENDING', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });
          if (!changed.count) continue;
          await tx.offerEvent.create({ data: { offerId: offer.id, fromState: 'PENDING', toState: 'EXPIRED', note: 'Offer expired by scheduled worker.' } });
          await createInAppNotification(tx, notificationConfig, { userId: offer.sellerId, type: 'OFFER_EXPIRED', title: 'Offre expirée', message: 'Votre offre a expiré avant que le client ne réponde.', link: '/seller/offers' });
          await createInAppNotification(tx, notificationConfig, { userId: offer.request.clientId, type: 'OFFER_EXPIRED', title: 'Offre expirée', message: 'Une offre de vendeur liée à votre demande a expiré.', link: '/client/offers' });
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

export function startOfferExpirationWorker(prisma: PrismaClient, onError: (error: unknown) => void = () => undefined, intervalMs = 60_000, notificationConfig?: NotificationEmailConfig) {
  return startDrainableWorker(
    async () => { await expireOffersOnce(prisma, new Date(), 100, notificationConfig); },
    onError,
    intervalMs,
  );
}
