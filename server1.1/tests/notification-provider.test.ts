import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createNotificationChannels,
  RESEND_EMAIL_API_URL,
  ResendEmailNotificationChannel,
  ResendProviderError,
} from '../src/notifications/provider.js';

const emailUrl = 'https://auth.example.test/verify-email?token=fake-token&source=signup';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('notification delivery providers', () => {
  it('sends a verification email through Resend with the configured recipient, sender, link, and idempotency key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { email } = createNotificationChannels({
      EMAIL_DELIVERY_URL: RESEND_EMAIL_API_URL,
      EMAIL_DELIVERY_TOKEN: 'test-only-resend-api-key',
      EMAIL_DELIVERY_FROM: 'Talel Verification <verify@example.test>',
    });

    await email.send({
      to: 'new-user@example.test',
      template: 'VERIFY_EMAIL',
      payload: { url: emailUrl },
      idempotencyKey: 'verify-email:challenge-1',
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe(RESEND_EMAIL_API_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      authorization: 'Bearer test-only-resend-api-key',
      'content-type': 'application/json',
      'Idempotency-Key': 'verify-email:challenge-1',
    });
    const body = JSON.parse(init.body as string) as Record<string, string>;
    expect(body).toMatchObject({
      from: 'Talel Verification <verify@example.test>',
      to: 'new-user@example.test',
      subject: 'Vérifiez votre adresse e-mail Talel',
    });
    expect(body.html).toContain('href="https://auth.example.test/verify-email?token=fake-token&amp;source=signup"');
    expect(body.html).toContain('Vérifier l’adresse e-mail');
    expect(body.text).toContain(emailUrl);
  });

  it('retains the temporary Resend sender when EMAIL_DELIVERY_FROM is not set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const channel = new ResendEmailNotificationChannel('test-only-resend-api-key');

    await channel.send({ to: 'new-user@example.test', template: 'VERIFY_EMAIL', payload: { url: emailUrl } });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ from: 'onboarding@resend.dev' });
  });

  it.each(['VERIFY_EMAIL', 'CONTACT_CHANGE_EMAIL'])('renders a six-digit code for the %s email template', async (template) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const channel = new ResendEmailNotificationChannel('test-only-resend-api-key');

    await channel.send({ to: 'new-user@example.test', template, payload: { code: '004217' } });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string) as { html: string; text: string };
    expect(body.html).toContain('004217');
    expect(body.text).toContain('Code de vérification : 004217');
    expect(body.html).not.toContain('href=');
  });

  it('escapes HTML in verification links', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const channel = new ResendEmailNotificationChannel('test-only-resend-api-key');

    await channel.send({
      to: 'user@example.test',
      template: 'PASSWORD_RESET',
      payload: { url: 'https://auth.example.test/reset?next=token&source=signup' },
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string) as { html: string };
    expect(body.html).toContain('href="https://auth.example.test/reset?next=token&amp;source=signup"');
    expect(body.html).not.toContain('href="https://auth.example.test/reset?next=token&source=signup"');
  });

  it.each([
    { status: 400, body: JSON.stringify({ name: 'invalid_idempotency_key', message: 'private provider details' }), code: 'invalid_idempotency_key' },
    { status: 401, body: JSON.stringify({ name: 'missing_api_key', message: 're_private_api_key private-recipient@example.test' }), code: 'missing_api_key' },
    { status: 403, body: JSON.stringify({ name: 'validation_error', code: 'private-recipient@example.test', message: 'https://auth.example.test/verify?token=fake-token OTP 654321' }), code: 'validation_error' },
    { status: 429, body: 'malformed response: re_private_api_key private-recipient@example.test fake-token 654321', code: undefined },
    { status: 500, body: JSON.stringify({ name: 'application_error', message: 'private provider details' }), code: 'application_error' },
  ])('captures safe diagnostics from Resend HTTP $status responses', async ({ status, body, code }) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(body, { status }));
    vi.stubGlobal('fetch', fetchMock);
    const channel = new ResendEmailNotificationChannel('test-only-resend-api-key');

    let caught: unknown;
    try {
      await channel.send({ to: 'user@example.test', template: 'VERIFY_EMAIL', payload: { url: emailUrl } });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ResendProviderError);
    const safeError = caught as ResendProviderError;
    expect(safeError.name).toBe('ResendProviderError');
    expect(safeError.message).toBe(`RESEND_EMAIL_PROVIDER_HTTP_${status}`);
    expect(safeError.httpStatus).toBe(status);
    expect(safeError.providerErrorCode).toBe(code);
    const diagnostics = JSON.stringify({ name: safeError.name, message: safeError.message, httpStatus: safeError.httpStatus, providerErrorCode: safeError.providerErrorCode });
    for (const sensitiveValue of ['test-only-resend-api-key', 're_private_api_key', 'private-recipient@example.test', 'fake-token', 'https://auth.example.test/verify', '654321', 'private provider details']) {
      expect(diagnostics).not.toContain(sensitiveValue);
    }
  });

  it('ignores unknown error identifiers that could contain sensitive data', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: 're_private_api_key', message: 'private provider details' }), { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    const channel = new ResendEmailNotificationChannel('test-only-resend-api-key');

    let caught: unknown;
    try {
      await channel.send({ to: 'user@example.test', template: 'VERIFY_EMAIL', payload: { url: emailUrl } });
    } catch (error) {
      caught = error;
    }

    expect((caught as ResendProviderError).providerErrorCode).toBeUndefined();
    expect((caught as Error).message).toBe('RESEND_EMAIL_PROVIDER_HTTP_400');
  });

  it('normalizes network errors without exposing their details', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('request included private token and URL'));
    vi.stubGlobal('fetch', fetchMock);
    const channel = new ResendEmailNotificationChannel('test-only-resend-api-key');

    await expect(channel.send({ to: 'user@example.test', template: 'VERIFY_EMAIL', payload: { url: emailUrl } }))
      .rejects.toThrow('RESEND_EMAIL_PROVIDER_REQUEST_FAILED');
  });

  it('keeps the legacy SMS JSON request unchanged', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    const { sms } = createNotificationChannels({
      SMS_DELIVERY_URL: 'https://sms.example.test/send',
      SMS_DELIVERY_TOKEN: 'test-only-sms-token',
      EMAIL_DELIVERY_URL: RESEND_EMAIL_API_URL,
      EMAIL_DELIVERY_TOKEN: 'test-only-resend-api-key',
    });

    await sms.send({
      to: '+21612345678',
      template: 'HOST_EMERGENCY_RECOVERY_COMPLETED',
      payload: { occurredAt: '2026-12-21T12:00:00.000Z' },
      idempotencyKey: 'host-emergency-sms:challenge-1',
    });

    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe('https://sms.example.test/send');
    expect(init.headers).toEqual({
      authorization: 'Bearer test-only-sms-token',
      'content-type': 'application/json',
      'idempotency-key': 'host-emergency-sms:challenge-1',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      channel: 'sms',
      to: '+21612345678',
      template: 'HOST_EMERGENCY_RECOVERY_COMPLETED',
      payload: { occurredAt: '2026-12-21T12:00:00.000Z' },
    });
  });

  it('keeps non-Resend email endpoints on the legacy JSON provider contract', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    const { email } = createNotificationChannels({
      EMAIL_DELIVERY_URL: 'https://legacy-email.example.test/send',
      EMAIL_DELIVERY_TOKEN: 'test-only-email-token',
    });

    await email.send({ to: 'user@example.test', template: 'VERIFY_EMAIL', payload: { url: emailUrl } });

    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe('https://legacy-email.example.test/send');
    expect(JSON.parse(init.body as string)).toEqual({
      channel: 'email',
      to: 'user@example.test',
      template: 'VERIFY_EMAIL',
      payload: { url: emailUrl },
    });
  });
});
