import type { PrismaClient } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sealNotificationPayload } from '../src/notifications/envelope.js';
import { startNotificationOutboxWorker } from '../src/notifications/outbox-worker.js';
import { createNotificationChannels, RESEND_EMAIL_API_URL, UnconfiguredNotificationChannel } from '../src/notifications/provider.js';

let stopWorker: (() => Promise<void>) | undefined;

afterEach(async () => {
  await stopWorker?.();
  stopWorker = undefined;
  vi.unstubAllGlobals();
});

describe('notification outbox worker', () => {
  it('returns rejected Resend deliveries to pending state for a retry without storing provider details', async () => {
    const encryptionKey = 'test-only-notification-encryption-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: 'service_unavailable', message: 'private provider response fake-token' }), { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    let resolveRetry!: () => void;
    const retryUpdated = new Promise<void>((resolve) => { resolveRetry = resolve; });
    let resolveErrorReported!: () => void;
    const errorReported = new Promise<void>((resolve) => { resolveErrorReported = resolve; });
    let retryData: Record<string, unknown> | undefined;
    const updateMany = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      if (data.status === 'PENDING' && data.lastError) {
        retryData = data;
        resolveRetry();
      }
      return { count: 1 };
    });
    const row = {
      id: 'outbox-1',
      dedupeKey: 'verify-email:challenge-1',
      channel: 'email',
      recipient: 'user@example.test',
      template: 'VERIFY_EMAIL',
      payload: sealNotificationPayload({ url: 'https://auth.example.test/verify-email?token=fake-token' }, encryptionKey),
      attempts: 0,
      challengeId: null,
    };
    const findFirst = vi.fn().mockResolvedValueOnce(row).mockResolvedValue(null);
    const tx = { notificationOutbox: { updateMany }, authChallenge: { updateMany: vi.fn() } };
    const prisma = {
      notificationOutbox: { findFirst, updateMany },
      $transaction: (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
    } as unknown as PrismaClient;
    const onError = vi.fn((_error: unknown) => resolveErrorReported());
    stopWorker = startNotificationOutboxWorker(prisma, {
      sms: new UnconfiguredNotificationChannel('sms'),
      email: createNotificationChannels({ EMAIL_DELIVERY_URL: RESEND_EMAIL_API_URL, EMAIL_DELIVERY_TOKEN: 'test-only-key' }).email,
    }, encryptionKey, onError);

    await retryUpdated;
    await errorReported;

    expect(retryData?.status).toBe('PENDING');
    expect(retryData?.lastError).toBe('ResendProviderError');
    expect(retryData?.availableAt).toBeInstanceOf(Date);
    expect((retryData?.availableAt as Date).getTime()).toBeGreaterThan(Date.now());
    expect(onError).toHaveBeenCalledOnce();
    const callbackError = onError.mock.calls[0]?.[0] as Error & { httpStatus?: number; providerErrorCode?: string };
    expect(callbackError.message).toBe('RESEND_EMAIL_PROVIDER_HTTP_503');
    expect(callbackError.httpStatus).toBe(503);
    expect(callbackError.providerErrorCode).toBe('service_unavailable');
    expect(JSON.stringify(retryData)).not.toContain('fake-token');
    expect(JSON.stringify(retryData)).not.toContain('private provider response');
  });

  it('drains the current delivery and does not claim another outbox row after stop', async () => {
    const encryptionKey = 'test-only-notification-encryption-key';
    const deliveryStarted = deferred<void>();
    const finishDelivery = deferred<void>();
    const row = {
      id: 'outbox-active',
      dedupeKey: 'verify-email:challenge-active',
      channel: 'email',
      recipient: 'user@example.test',
      template: 'VERIFY_EMAIL',
      payload: sealNotificationPayload({ url: 'https://auth.example.test/verify-email?token=fake-token' }, encryptionKey),
      attempts: 0,
      challengeId: null,
    };
    const findFirst = vi.fn().mockResolvedValueOnce(row).mockResolvedValue(null);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = { notificationOutbox: { updateMany }, authChallenge: { updateMany: vi.fn() } };
    const prisma = {
      notificationOutbox: { findFirst, updateMany },
      $transaction: (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
    } as unknown as PrismaClient;
    const email = {
      send: vi.fn(async () => {
        deliveryStarted.resolve();
        await finishDelivery.promise;
      }),
    };
    stopWorker = startNotificationOutboxWorker(prisma, {
      sms: new UnconfiguredNotificationChannel('sms'),
      email,
    }, encryptionKey, vi.fn());

    await deliveryStarted.promise;
    let drained = false;
    const drain = stopWorker().then(() => { drained = true; });
    await Promise.resolve();
    expect(drained).toBe(false);

    finishDelivery.resolve();
    await drain;

    expect(email.send).toHaveBeenCalledOnce();
    expect(findFirst).toHaveBeenCalledOnce();
    expect(updateMany).toHaveBeenCalledTimes(3);
  });
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}
