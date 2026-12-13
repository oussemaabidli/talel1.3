import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

type Envelope = { version: 1; iv: string; tag: string; ciphertext: string };

function encryptionKey(secret: string): Buffer {
  if (secret.length < 32) throw new Error('NOTIFICATION_ENCRYPTION_KEY must contain at least 32 characters.');
  return scryptSync(secret, 'talel-notification-outbox-v1', 32);
}

export function sealNotificationPayload(value: Record<string, unknown>, secret: string): Envelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { version: 1, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), ciphertext: ciphertext.toString('base64url') };
}

export function openNotificationPayload(value: unknown, secret: string): Record<string, unknown> {
  if (!value || typeof value !== 'object') throw new Error('NOTIFICATION_PAYLOAD_INVALID');
  const envelope = value as Partial<Envelope>;
  if (envelope.version !== 1 || typeof envelope.iv !== 'string' || typeof envelope.tag !== 'string' || typeof envelope.ciphertext !== 'string') throw new Error('NOTIFICATION_PAYLOAD_INVALID');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(secret), Buffer.from(envelope.iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64url'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64url')), decipher.final()]).toString('utf8')) as Record<string, unknown>;
}
