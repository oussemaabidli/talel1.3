import { z } from 'zod';
import { createPublicKey } from 'node:crypto';

function isEd25519PublicKey(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const key = createPublicKey({ key: Buffer.from(value, 'base64url'), format: 'der', type: 'spki' });
    return value === Buffer.from(value, 'base64url').toString('base64url') && key.asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}

const originSchema = z.string().trim().url().refine((value) => {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === value;
  } catch {
    return false;
  }
}, 'Each allowed origin must be an explicit HTTP or HTTPS origin without a path.');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4101),
  API_BIND_HOST: z.string().trim().min(1).default('0.0.0.0'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']).default('info'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3001,http://localhost:3002,http://localhost:3003,http://localhost:3004,http://127.0.0.1:3001,http://127.0.0.1:3002,http://127.0.0.1:3003,http://127.0.0.1:3004'),
  DATABASE_URL: z.string().optional(),
  TEST_DATABASE_URL: z.string().optional(),
  DOCUMENT_STORAGE_DIR: z.string().trim().min(1).optional(),
  REQUEST_IMAGE_STORAGE_DIR: z.string().trim().min(1).optional(),
  SESSION_INACTIVITY_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  SESSION_ABSOLUTE_DAYS: z.coerce.number().int().min(1).max(365).default(90),
  AUTH_APP_URL: originSchema.default('http://localhost:3004'),
  SSO_REDIRECT_URIS: z.string().default('{"CLIENT":["http://localhost:3001/sso/callback","http://127.0.0.1:3001/sso/callback"],"SELLER":["http://localhost:3002/sso/callback","http://127.0.0.1:3002/sso/callback"],"ADMIN":["http://localhost:3003/sso/callback","http://127.0.0.1:3003/sso/callback"]}'),
  AUTH_CHALLENGE_SECRET: z.string().optional(),
  NOTIFICATION_ENCRYPTION_KEY: z.string().optional(),
  SMS_DELIVERY_URL: z.string().url().optional(),
  SMS_DELIVERY_TOKEN: z.string().optional(),
  EMAIL_DELIVERY_URL: z.string().url().optional(),
  EMAIL_DELIVERY_TOKEN: z.string().optional(),
  EMAIL_DELIVERY_FROM: z.string().trim().min(1).optional(),
  HOST_EMERGENCY_PUBLIC_KEY_1: z.string().optional(),
  HOST_EMERGENCY_PUBLIC_KEY_2: z.string().optional(),
}).transform((value) => ({
  ...value,
  DOCUMENT_STORAGE_DIR: value.DOCUMENT_STORAGE_DIR ?? (value.NODE_ENV === 'production' ? '' : './var/private-documents'),
  REQUEST_IMAGE_STORAGE_DIR: value.REQUEST_IMAGE_STORAGE_DIR ?? (value.NODE_ENV === 'production' ? '' : './var/private-request-images'),
  allowedOrigins: value.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()),
})).superRefine((value, context) => {
  if (value.NODE_ENV === 'production' && !value.DATABASE_URL) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['DATABASE_URL'], message: 'DATABASE_URL is required in production.' });
  }
  if (value.NODE_ENV === 'production' && !value.DOCUMENT_STORAGE_DIR) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['DOCUMENT_STORAGE_DIR'], message: 'DOCUMENT_STORAGE_DIR is required in production.' });
  }
  if (value.NODE_ENV === 'production' && !value.REQUEST_IMAGE_STORAGE_DIR) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['REQUEST_IMAGE_STORAGE_DIR'], message: 'REQUEST_IMAGE_STORAGE_DIR is required in production.' });
  }
  if (value.NODE_ENV === 'production' && value.TRUST_PROXY_HOPS < 1) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['TRUST_PROXY_HOPS'], message: 'TRUST_PROXY_HOPS must trust the configured HTTPS reverse proxy in production.' });
  }
  if (value.NODE_ENV === 'production' && !value.AUTH_APP_URL.startsWith('https://')) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['AUTH_APP_URL'], message: 'AUTH_APP_URL must use HTTPS in production.' });
  }
  if (value.NODE_ENV === 'production' && !value.AUTH_CHALLENGE_SECRET) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['AUTH_CHALLENGE_SECRET'], message: 'AUTH_CHALLENGE_SECRET is required in production.' });
  }
  if (value.NODE_ENV === 'production' && !value.NOTIFICATION_ENCRYPTION_KEY) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['NOTIFICATION_ENCRYPTION_KEY'], message: 'NOTIFICATION_ENCRYPTION_KEY is required in production.' });
  }
  if (value.NODE_ENV === 'production' && (!value.SMS_DELIVERY_URL || !value.SMS_DELIVERY_TOKEN)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['SMS_DELIVERY_URL'], message: 'A configured SMS provider is required in production.' });
  }
  if (value.NODE_ENV === 'production' && (!value.EMAIL_DELIVERY_URL || !value.EMAIL_DELIVERY_TOKEN)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['EMAIL_DELIVERY_URL'], message: 'A configured email provider is required in production.' });
  }
  if (value.allowedOrigins.length === 0 || value.allowedOrigins.some((origin) => origin.length === 0)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOWED_ORIGINS'], message: 'At least one allowed origin is required.' });
  }
  value.allowedOrigins.forEach((origin, index) => {
    if (!originSchema.safeParse(origin).success) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOWED_ORIGINS', index], message: 'Each allowed origin must be a valid HTTP or HTTPS origin without a path.' });
    }
  });
  for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL'] as const) {
    const valueForKey = value[key];
    if (!valueForKey) continue;
    try {
      const parsed = new URL(valueForKey);
      if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname || parsed.pathname.length < 2) throw new Error();
    } catch {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} must be a valid PostgreSQL connection URL.` });
    }
  }
  if (value.TEST_DATABASE_URL) {
    try {
      const databaseName = decodeURIComponent(new URL(value.TEST_DATABASE_URL).pathname.slice(1)).toLowerCase();
      if (!databaseName.includes('server_1_1') || !/(?:^|[_-])(?:test|testing|integration)(?:$|[_-])/.test(databaseName)) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['TEST_DATABASE_URL'], message: 'TEST_DATABASE_URL must identify a dedicated server_1_1 test database.' });
      }
    } catch {
      // DATABASE_URL validation above has already produced a safe field-level issue.
    }
  }
  if (new Set(value.allowedOrigins).size !== value.allowedOrigins.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOWED_ORIGINS'], message: 'Allowed origins must not contain duplicates.' });
  }
  let callbackOrigins: string[] = [];
  try {
    const redirects: unknown = JSON.parse(value.SSO_REDIRECT_URIS);
    if (!redirects || typeof redirects !== 'object' || Array.isArray(redirects)) throw new Error();
    const redirectMap = redirects as Record<string, unknown>;
    callbackOrigins = [];
    for (const [client, uris] of Object.entries(redirectMap)) {
      if (!['CLIENT', 'SELLER', 'ADMIN'].includes(client) || !Array.isArray(uris) || uris.length === 0 || uris.some((uri) => {
        if (typeof uri !== 'string') return true;
        const parsed = new URL(uri);
        callbackOrigins.push(parsed.origin);
        return !originSchema.safeParse(parsed.origin).success
          || parsed.origin + parsed.pathname !== uri
          || (value.NODE_ENV === 'production' && (parsed.protocol !== 'https:' || ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)));
      })) throw new Error();
    }
    if (value.NODE_ENV === 'production' && ['CLIENT', 'SELLER', 'ADMIN'].some((client) => !Array.isArray(redirectMap[client]) || (redirectMap[client] as unknown[]).length === 0)) {
      throw new Error();
    }
  } catch {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['SSO_REDIRECT_URIS'], message: 'SSO_REDIRECT_URIS must be a JSON object of exact callback URI allowlists by application.' });
  }
  if (value.NODE_ENV === 'production' && [...new Set([value.AUTH_APP_URL, ...callbackOrigins])].some((origin) => !value.allowedOrigins.includes(origin))) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOWED_ORIGINS'], message: 'Production ALLOWED_ORIGINS must include the Auth origin and every SSO callback application origin.' });
  }
  if (value.AUTH_CHALLENGE_SECRET && value.AUTH_CHALLENGE_SECRET.length < 32) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['AUTH_CHALLENGE_SECRET'], message: 'AUTH_CHALLENGE_SECRET must contain at least 32 characters.' });
  }
  if (value.NOTIFICATION_ENCRYPTION_KEY && value.NOTIFICATION_ENCRYPTION_KEY.length < 32) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['NOTIFICATION_ENCRYPTION_KEY'], message: 'NOTIFICATION_ENCRYPTION_KEY must contain at least 32 characters.' });
  }
  for (const [urlKey, tokenKey] of [['SMS_DELIVERY_URL', 'SMS_DELIVERY_TOKEN'], ['EMAIL_DELIVERY_URL', 'EMAIL_DELIVERY_TOKEN']] as const) {
    if (Boolean(value[urlKey]) !== Boolean(value[tokenKey])) context.addIssue({ code: z.ZodIssueCode.custom, path: [urlKey], message: `${urlKey} and ${tokenKey} must be configured together.` });
  }
  if (value.NODE_ENV === 'production' && value.allowedOrigins.some((origin) => !origin.startsWith('https://'))) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOWED_ORIGINS'], message: 'Production allowed origins must use HTTPS.' });
  }
  const ownerKey1 = value.HOST_EMERGENCY_PUBLIC_KEY_1;
  const ownerKey2 = value.HOST_EMERGENCY_PUBLIC_KEY_2;
  if (Boolean(ownerKey1) !== Boolean(ownerKey2)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['HOST_EMERGENCY_PUBLIC_KEY_2'], message: 'Both owner recovery public keys must be configured together.' });
  }
  if (value.NODE_ENV === 'production' && (!ownerKey1 || !ownerKey2)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['HOST_EMERGENCY_PUBLIC_KEY_1'], message: 'Both owner recovery public keys are required in production.' });
  }
  if (ownerKey1 && !isEd25519PublicKey(ownerKey1)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['HOST_EMERGENCY_PUBLIC_KEY_1'], message: 'The first owner recovery key must be a base64url DER Ed25519 public key.' });
  }
  if (ownerKey2 && !isEd25519PublicKey(ownerKey2)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['HOST_EMERGENCY_PUBLIC_KEY_2'], message: 'The second owner recovery key must be a base64url DER Ed25519 public key.' });
  }
  if (ownerKey1 && ownerKey2 && ownerKey1 === ownerKey2) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['HOST_EMERGENCY_PUBLIC_KEY_2'], message: 'Owner recovery keys must be independent and distinct.' });
  }
});

export type AppConfig = z.infer<typeof envSchema>;

export function parseConfig(input: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): AppConfig {
  return envSchema.parse(input);
}

export function configDiagnostic(error: unknown): string {
  if (error instanceof z.ZodError) {
    return `Invalid configuration: ${error.issues.map((issue) => `${issue.path.join('.') || 'configuration'}: ${issue.message}`).join('; ')}`;
  }
  return 'Invalid configuration.';
}
