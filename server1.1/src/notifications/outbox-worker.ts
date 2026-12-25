import type { PrismaClient } from '@prisma/client';
import { openNotificationPayload } from './envelope.js';
import type { NotificationChannel } from './provider.js';

type OutboxRow = { id: string; dedupeKey: string; channel: string; recipient: string; template: string; payload: unknown; attempts: number; challengeId: string | null };

export function startNotificationOutboxWorker(
  prisma: PrismaClient,
  providers: { sms: NotificationChannel; email: NotificationChannel },
  encryptionKey: string,
  onError: (error: unknown) => void,
  intervalMs = 1_000,
) {
  let stopped = false;
  let running = false;
  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const staleBefore = new Date(Date.now() - 2 * 60_000);
      await prisma.notificationOutbox.updateMany({ where: { status: 'PROCESSING', processingAt: { lt: staleBefore } }, data: { status: 'PENDING', processingAt: null, availableAt: new Date() } });
      for (let i = 0; i < 20 && !stopped; i += 1) {
        const row = await prisma.notificationOutbox.findFirst({ where: { status: 'PENDING', availableAt: { lte: new Date() } }, orderBy: { createdAt: 'asc' } }) as OutboxRow | null;
        if (!row) break;
        const claimed = await prisma.notificationOutbox.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'PROCESSING', processingAt: new Date(), attempts: { increment: 1 } } });
        if (!claimed.count) continue;
        try {
          if (row.channel === 'sms' && ['VERIFY_PHONE', 'CONTACT_CHANGE_PHONE', 'SENSITIVE_ACTION'].includes(row.template)) {
            await prisma.$transaction(async (tx) => {
              await tx.notificationOutbox.updateMany({ where: { id: row.id, status: 'PROCESSING' }, data: { status: 'CANCELLED', processingAt: null, lastError: 'SMS_VERIFICATION_REMOVED' } });
              if (row.challengeId) await tx.authChallenge.updateMany({ where: { id: row.challengeId, status: { in: ['CREATED', 'SENT', 'DELIVERY_FAILED'] } }, data: { status: 'EXPIRED' } });
            });
            continue;
          }
          const provider = row.channel === 'sms' ? providers.sms : row.channel === 'email' ? providers.email : null;
          if (!provider) throw new Error('NOTIFICATION_CHANNEL_UNSUPPORTED');
          const payload = openNotificationPayload(row.payload, encryptionKey);
          if (row.template === 'IN_APP_NOTIFICATION' && row.dedupeKey.startsWith('in-app-email:')) {
            const notificationId = row.dedupeKey.slice('in-app-email:'.length);
            const notification = await prisma.notification.findUnique({ where: { id: notificationId }, select: { type: true } });
            if (!notification || ['DEVICE_SIGNED_IN', 'DEVICE_SIGNED_OUT', 'DEVICE_SESSION_REVOKED'].includes(notification.type)) {
              await prisma.notificationOutbox.updateMany({ where: { id: row.id, status: 'PROCESSING' }, data: { status: 'CANCELLED', processingAt: null, lastError: 'NOTIFICATION_SUPPRESSED' } });
              continue;
            }
          }
          await provider.send({ to: row.recipient, template: row.template, payload, idempotencyKey: row.dedupeKey });
          const sentAt = new Date();
          await prisma.$transaction(async (tx) => {
            const marked = await tx.notificationOutbox.updateMany({ where: { id: row.id, status: 'PROCESSING' }, data: { status: 'SENT', sentAt, processingAt: null, lastError: null } });
            if (!marked.count || !row.challengeId) return;
            const challenge = await tx.authChallenge.findUnique({ where: { id: row.challengeId }, include: { user: { select: { pendingExpiresAt: true } } } });
            if (challenge && ['CREATED', 'DELIVERY_FAILED'].includes(challenge.status)) {
              await tx.authChallenge.updateMany({ where: { id: challenge.id, status: challenge.status }, data: {
                status: 'SENT', lastSentAt: sentAt,
                expiresAt: challenge.codeHash
                  ? new Date(sentAt.getTime() + 5 * 60_000)
                  : challenge.purpose === 'VERIFY_EMAIL'
                  ? challenge.user?.pendingExpiresAt ?? challenge.expiresAt
                  : challenge.purpose === 'PASSWORD_RESET' || challenge.purpose === 'CONTACT_CHANGE' && challenge.actionScope === 'EMAIL'
                    ? challenge.expiresAt
                    : new Date(sentAt.getTime() + 5 * 60_000),
              } });
            }
          });
        } catch (error) {
          const attempts = row.attempts + 1;
          const terminal = attempts >= 8;
          const delay = Math.min(30 * 60_000, 1_000 * 2 ** Math.min(attempts, 10));
          await prisma.$transaction(async (tx) => {
            await tx.notificationOutbox.updateMany({ where: { id: row.id, status: 'PROCESSING' }, data: {
              status: terminal ? 'FAILED' : 'PENDING',
              processingAt: null,
              availableAt: new Date(Date.now() + delay),
              lastError: error instanceof Error ? error.name.slice(0, 80) : 'DELIVERY_FAILED',
            } });
            if (terminal && row.challengeId) await tx.authChallenge.updateMany({ where: { id: row.challengeId, status: { in: ['CREATED', 'SENT'] } }, data: { status: 'DELIVERY_FAILED' } });
          });
          onError(error);
        }
      }
    } catch (error) {
      onError(error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, intervalMs);
  timer.unref();
  void tick();
  return () => { stopped = true; clearInterval(timer); };
}
