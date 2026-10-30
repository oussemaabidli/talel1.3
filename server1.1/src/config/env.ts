import { z } from 'zod';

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
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']).default('info'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3001,http://localhost:3002,http://localhost:3003,http://127.0.0.1:3001,http://127.0.0.1:3002,http://127.0.0.1:3003'),
  DATABASE_URL: z.string().optional(),
  TEST_DATABASE_URL: z.string().optional(),
  DOCUMENT_STORAGE_DIR: z.string().trim().min(1).optional(),
  REQUEST_IMAGE_STORAGE_DIR: z.string().trim().min(1).optional(),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(24 * 30),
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
  if (value.NODE_ENV === 'production' && value.allowedOrigins.some((origin) => !origin.startsWith('https://'))) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOWED_ORIGINS'], message: 'Production allowed origins must use HTTPS.' });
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
