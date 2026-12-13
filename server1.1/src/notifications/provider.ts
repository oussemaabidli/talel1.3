export type DeliveryMessage = { to: string; template: string; payload: Record<string, unknown>; idempotencyKey?: string };

export const RESEND_EMAIL_API_URL = 'https://api.resend.com/emails';
const RESEND_SENDER = 'onboarding@resend.dev';

export interface NotificationChannel {
  send(message: DeliveryMessage): Promise<void>;
}

export class HttpJsonNotificationChannel implements NotificationChannel {
  constructor(private readonly endpoint: string, private readonly bearerToken: string, private readonly channel: 'sms' | 'email') {}

  async send(message: DeliveryMessage): Promise<void> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.bearerToken}`, 'content-type': 'application/json', ...(message.idempotencyKey ? { 'idempotency-key': message.idempotencyKey } : {}) },
      body: JSON.stringify({ channel: this.channel, to: message.to, template: message.template, payload: message.payload }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`NOTIFICATION_PROVIDER_HTTP_${response.status}`);
  }
}

const RESEND_ERROR_CODES = new Set([
  'invalid_idempotency_key',
  'validation_error',
  'missing_api_key',
  'restricted_api_key',
  'suspended_api_key',
  'email_above_quota',
  'invalid_permission',
  'not_found',
  'method_not_allowed',
  'concurrent_idempotent_requests',
  'invalid_idempotent_request',
  'resource_locked',
  'forge_not_enabled',
  'forge_unavailable',
  'invalid_attachment',
  'invalid_parameter',
  'missing_required_field',
  'missing_required_parameter',
  'return_path_unavailable',
  'daily_quota_exceeded',
  'daily_search_quota_exceeded',
  'monthly_quota_exceeded',
  'rate_limit_exceeded',
  'application_error',
  'dns_lookup_failed',
  'service_unavailable',
]);

export class ResendProviderError extends Error {
  readonly httpStatus: number | undefined;
  readonly providerErrorCode: string | undefined;

  constructor(message: string, httpStatus?: number, providerErrorCode?: string) {
    super(message);
    this.name = 'ResendProviderError';
    this.httpStatus = httpStatus;
    this.providerErrorCode = providerErrorCode;
  }
}

function safeResendErrorCode(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const nested = record.error && typeof record.error === 'object' && !Array.isArray(record.error)
    ? record.error as Record<string, unknown>
    : undefined;
  const candidates = [record.name, record.code, record.type, record.error, nested?.name, nested?.code, nested?.type];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const normalized = candidate.toLowerCase();
    if (RESEND_ERROR_CODES.has(normalized)) return normalized;
  }
  return undefined;
}

async function readSafeResendErrorCode(response: Response): Promise<string | undefined> {
  try {
    return safeResendErrorCode(await response.json());
  } catch {
    return undefined;
  }
}

type RenderedEmail = { subject: string; title: string; message: string; actionLabel?: string; actionUrl?: string; verificationCode?: string; detail?: string };

function htmlEscape(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return value.replace(/[&<>"']/g, (character) => entities[character]!);
}

function payloadString(payload: Record<string, unknown>, key: string): string | undefined {
  return typeof payload[key] === 'string' ? payload[key] as string : undefined;
}

function emailUrl(payload: Record<string, unknown>): string {
  const value = payloadString(payload, 'url');
  if (!value) throw new ResendProviderError('RESEND_EMAIL_PAYLOAD_INVALID');
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
    return parsed.href;
  } catch {
    throw new ResendProviderError('RESEND_EMAIL_PAYLOAD_INVALID');
  }
}

function renderResendEmail(message: DeliveryMessage): RenderedEmail {
  const link = (subject: string, title: string, copy: string, actionLabel: string): RenderedEmail => ({
    subject, title, message: copy, actionLabel, actionUrl: emailUrl(message.payload),
  });
  const code = (subject: string, title: string, copy: string): RenderedEmail => {
    const value = payloadString(message.payload, 'code');
    if (!value || !/^\d{6}$/.test(value)) throw new ResendProviderError('RESEND_EMAIL_PAYLOAD_INVALID');
    return { subject, title, message: copy, verificationCode: value };
  };
  const notice = (subject: string, title: string, copy: string): RenderedEmail => ({ subject, title, message: copy });

  switch (message.template) {
    case 'VERIFY_EMAIL':
      return payloadString(message.payload, 'code')
        ? code('Verify your Talel email address', 'Verify your email address', 'Enter this code in Talel to activate your account. It expires in five minutes.')
        : link('Verify your Talel email address', 'Verify your email address', 'Confirm this email address to activate your Talel account.', 'Verify email address');
    case 'PASSWORD_RESET':
      return link('Reset your Talel password', 'Reset your password', 'Use this link to choose a new password for your Talel account.', 'Reset password');
    case 'CONTACT_CHANGE_EMAIL':
      return payloadString(message.payload, 'code')
        ? code('Verify your new Talel email address', 'Verify your new email address', 'Enter this code in Talel to confirm your new email address. It expires in five minutes.')
        : link('Verify your new Talel email address', 'Verify your new email address', 'Confirm this address to finish changing the email on your Talel account.', 'Verify new email address');
    case 'LOST_PHONE_RECOVERY_EMAIL':
      return link('Confirm your Talel recovery request', 'Confirm your recovery request', 'Use this link to verify your identity and continue your account recovery request.', 'Continue recovery');
    case 'LOST_PHONE_RECOVERY_APPROVED':
      return link('Complete your Talel account recovery', 'Complete your account recovery', 'Your recovery request was approved. Use this link to complete account recovery.', 'Complete recovery');
    case 'PASSWORD_RESET_COMPLETED':
      return notice('Talel password reset complete', 'Password reset complete', 'The password for your Talel account was reset. If you did not do this, contact Talel support.');
    case 'PASSWORD_CHANGED':
      return notice('Your Talel password changed', 'Password changed', 'The password for your Talel account was changed. If you did not do this, contact Talel support.');
    case 'HOST_EMERGENCY_RECOVERY_COMPLETED':
      return notice('Talel Host account recovery completed', 'Host account recovery completed', 'Emergency recovery was completed for your Talel Host account. If you did not expect this, contact the project owner immediately.');
    case 'ACCOUNT_CLOSED':
      return notice('Your Talel account was closed', 'Account closed', 'Your Talel account has been closed.');
    case 'CONTACT_CHANGED': {
      const kind = payloadString(message.payload, 'kind');
      if (kind !== 'EMAIL' && kind !== 'PHONE') throw new ResendProviderError('RESEND_EMAIL_PAYLOAD_INVALID');
      return notice('Your Talel contact details changed', 'Contact details changed', `The ${kind.toLowerCase()} contact detail on your Talel account was changed. If you did not do this, contact Talel support.`);
    }
    case 'LOST_PHONE_RECOVERY_DECISION': {
      const decision = payloadString(message.payload, 'decision');
      if (decision !== 'REJECTED') throw new ResendProviderError('RESEND_EMAIL_PAYLOAD_INVALID');
      const reason = payloadString(message.payload, 'reason');
      return { ...notice('Update on your Talel recovery request', 'Recovery request update', 'Your Talel account recovery request was not approved.'), ...(reason ? { detail: reason } : {}) };
    }
    case 'ACCOUNT_APPEAL_APPROVED':
      return { ...notice('Your Talel account appeal was approved', 'Account appeal approved', 'Your account appeal was approved.'), ...(payloadString(message.payload, 'reason') ? { detail: payloadString(message.payload, 'reason') } : {}) };
    case 'ACCOUNT_APPEAL_REJECTED':
      return { ...notice('Update on your Talel account appeal', 'Account appeal update', 'Your account appeal was not approved.'), ...(payloadString(message.payload, 'reason') ? { detail: payloadString(message.payload, 'reason') } : {}) };
    default:
      throw new ResendProviderError('RESEND_EMAIL_TEMPLATE_UNSUPPORTED');
  }
}

export class ResendEmailNotificationChannel implements NotificationChannel {
  constructor(private readonly apiKey: string, private readonly sender = RESEND_SENDER) {}

  async send(message: DeliveryMessage): Promise<void> {
    const rendered = renderResendEmail(message);
    const actionHtml = rendered.actionUrl && rendered.actionLabel
      ? `<p><a href="${htmlEscape(rendered.actionUrl)}">${htmlEscape(rendered.actionLabel)}</a></p><p>If the link does not open, copy this address into your browser:</p><p>${htmlEscape(rendered.actionUrl)}</p>`
      : '';
    const codeHtml = rendered.verificationCode
      ? `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${htmlEscape(rendered.verificationCode)}</p>`
      : '';
    const detailHtml = rendered.detail ? `<p>${htmlEscape(rendered.detail)}</p>` : '';
    const html = `<html><body><main><h1>${htmlEscape(rendered.title)}</h1><p>${htmlEscape(rendered.message)}</p>${actionHtml}${codeHtml}${detailHtml}<p>Talel</p></main></body></html>`;
    const text = [rendered.title, rendered.message, ...(rendered.actionUrl && rendered.actionLabel ? [`${rendered.actionLabel}: ${rendered.actionUrl}`] : []), ...(rendered.verificationCode ? [`Verification code: ${rendered.verificationCode}`] : []), ...(rendered.detail ? [rendered.detail] : []), 'Talel'].join('\n\n');

    let response: Response;
    try {
      response = await fetch(RESEND_EMAIL_API_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json',
          ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
        },
        body: JSON.stringify({ from: this.sender, to: message.to, subject: rendered.subject, html, text }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ResendProviderError('RESEND_EMAIL_PROVIDER_REQUEST_FAILED');
    }
    if (!response.ok) {
      const providerErrorCode = await readSafeResendErrorCode(response);
      throw new ResendProviderError(`RESEND_EMAIL_PROVIDER_HTTP_${response.status}`, response.status, providerErrorCode);
    }
  }
}

export class UnconfiguredNotificationChannel implements NotificationChannel {
  constructor(private readonly channel: 'sms' | 'email') {}
  async send(): Promise<void> {
    throw new Error(`${this.channel.toUpperCase()}_PROVIDER_NOT_CONFIGURED`);
  }
}

export function createNotificationChannels(config: {
  SMS_DELIVERY_URL?: string;
  SMS_DELIVERY_TOKEN?: string;
  EMAIL_DELIVERY_URL?: string;
  EMAIL_DELIVERY_TOKEN?: string;
  EMAIL_DELIVERY_FROM?: string;
}): { sms: NotificationChannel; email: NotificationChannel } {
  return {
    sms: config.SMS_DELIVERY_URL && config.SMS_DELIVERY_TOKEN
      ? new HttpJsonNotificationChannel(config.SMS_DELIVERY_URL, config.SMS_DELIVERY_TOKEN, 'sms')
      : new UnconfiguredNotificationChannel('sms'),
    email: config.EMAIL_DELIVERY_URL && config.EMAIL_DELIVERY_TOKEN
      ? config.EMAIL_DELIVERY_URL === RESEND_EMAIL_API_URL
        ? new ResendEmailNotificationChannel(config.EMAIL_DELIVERY_TOKEN, config.EMAIL_DELIVERY_FROM)
        : new HttpJsonNotificationChannel(config.EMAIL_DELIVERY_URL, config.EMAIL_DELIVERY_TOKEN, 'email')
      : new UnconfiguredNotificationChannel('email'),
  };
}
