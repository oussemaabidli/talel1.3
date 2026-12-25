import type { Prisma } from '@prisma/client';
import type { AppConfig } from '../config/env.js';
import { sealNotificationPayload } from './envelope.js';

export type UserNotificationInput = {
  userId: string;
  type: string;
  title: string;
  message: string;
  link?: string | null;
};

export type NotificationEmailConfig = Pick<AppConfig,
  'AUTH_APP_URL' | 'SSO_REDIRECT_URIS' | 'EMAIL_DELIVERY_URL' | 'EMAIL_DELIVERY_TOKEN' | 'NOTIFICATION_ENCRYPTION_KEY'
>;

function targetRole(link: string | null | undefined, accountRole: string | undefined) {
  if (link?.startsWith('/client/')) return 'CLIENT';
  if (link?.startsWith('/seller/')) return 'SELLER';
  if (link?.startsWith('/admin/') || link?.startsWith('/host/')) return 'ADMIN';
  if (accountRole === 'HOST') return 'ADMIN';
  return accountRole === 'SELLER' ? 'SELLER' : 'CLIENT';
}

function notificationUrl(config: NotificationEmailConfig, role: string, link: string | null | undefined) {
  const safePath = typeof link === 'string' && link.startsWith('/') && !link.startsWith('//')
    ? link
    : role === 'SELLER' ? '/seller/notifications' : role === 'CLIENT' ? '/client/notifications' : '/admin/overview';
  const path = safePath.startsWith('/host/support/conversations/') ? '/admin/support' : safePath;
  try {
    const redirects = JSON.parse(config.SSO_REDIRECT_URIS) as Record<string, string[]>;
    const callback = redirects[role]?.[0];
    const origin = callback ? new URL(callback).origin : config.AUTH_APP_URL;
    return new URL(path, origin).toString();
  } catch {
    return new URL(role === 'SELLER' ? '/seller/notifications' : role === 'CLIENT' ? '/client/notifications' : '/admin/overview', config.AUTH_APP_URL).toString();
  }
}

export async function createInAppNotification(
  tx: Prisma.TransactionClient,
  config: NotificationEmailConfig | undefined,
  data: UserNotificationInput,
) {
  const notification = await tx.notification.create({ data });
  if (!config?.EMAIL_DELIVERY_URL || !config.EMAIL_DELIVERY_TOKEN || !config.NOTIFICATION_ENCRYPTION_KEY) return notification;

  const recipient = await tx.user.findUnique({
    where: { id: data.userId },
    select: { emailNormalized: true, roles: { select: { role: true } } },
  });
  if (!recipient?.emailNormalized) return notification;

  const role = targetRole(data.link, recipient.roles[0]?.role);
  await tx.notificationOutbox.create({
    data: {
      dedupeKey: `in-app-email:${notification.id}`,
      channel: 'email',
      recipient: recipient.emailNormalized,
      template: 'IN_APP_NOTIFICATION',
      payload: sealNotificationPayload({
        title: data.title,
        message: data.message,
        ...(data.link ? { url: notificationUrl(config, role, data.link) } : {}),
      }, config.NOTIFICATION_ENCRYPTION_KEY),
    },
  });
  return notification;
}
