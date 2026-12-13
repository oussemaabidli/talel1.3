import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { configDiagnostic, parseConfig } from '../src/config/env.js';

function encodedOwnerPublicKeys() {
  return [1, 2].map(() => generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'));
}

describe('environment configuration', () => {
  it('provides safe development defaults', () => {
    const config = parseConfig({});
    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4101);
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.allowedOrigins).toEqual([
      'http://localhost:3001', 'http://localhost:3002', 'http://localhost:3003', 'http://localhost:3004',
      'http://127.0.0.1:3001', 'http://127.0.0.1:3002', 'http://127.0.0.1:3003', 'http://127.0.0.1:3004',
    ]);
    expect(() => parseConfig({ ALLOWED_ORIGINS: 'http://localhost:3001,http://localhost:3001' })).toThrow();
  });

  it('requires a database and HTTPS origins for production configuration', () => {
    const [ownerKey1, ownerKey2] = encodedOwnerPublicKeys();
    expect(() => parseConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://client.example.tn' })).toThrow();
    expect(() => parseConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://client.example.tn', DATABASE_URL: 'postgresql://app:secret@db.example.tn:5432/talel_prod' })).toThrow();
    expect(() => parseConfig({
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'https://auth.example.tn,https://client.example.tn,https://seller.example.tn,https://admin.example.tn',
      DATABASE_URL: 'postgresql://app:secret@db.example.tn:5432/talel_prod',
      DOCUMENT_STORAGE_DIR: 'D:/private-documents',
      REQUEST_IMAGE_STORAGE_DIR: 'D:/private-request-images',
      TRUST_PROXY_HOPS: '1',
      AUTH_APP_URL: 'https://auth.example.tn',
      SSO_REDIRECT_URIS: JSON.stringify({
        CLIENT: ['https://client.example.tn/sso/callback'],
        SELLER: ['https://seller.example.tn/sso/callback'],
        ADMIN: ['https://admin.example.tn/sso/callback'],
      }),
      AUTH_CHALLENGE_SECRET: 'challenge-secret-'.repeat(3),
      NOTIFICATION_ENCRYPTION_KEY: 'notification-key-'.repeat(3),
      SMS_DELIVERY_URL: 'https://sms.example.tn/send',
      SMS_DELIVERY_TOKEN: 'sms-test-token',
      EMAIL_DELIVERY_URL: 'https://email.example.tn/send',
      EMAIL_DELIVERY_TOKEN: 'email-test-token',
      HOST_EMERGENCY_PUBLIC_KEY_1: ownerKey1,
      HOST_EMERGENCY_PUBLIC_KEY_2: ownerKey2,
    })).not.toThrow();
  });

  it('requires production delivery, secret and HTTPS callback configuration', () => {
    const [ownerKey1, ownerKey2] = encodedOwnerPublicKeys();
    const validConfig = {
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'https://auth.example.tn,https://client.example.tn,https://seller.example.tn,https://admin.example.tn',
      DATABASE_URL: 'postgresql://app:secret@db.example.tn:5432/talel_prod',
      DOCUMENT_STORAGE_DIR: 'D:/private-documents',
      REQUEST_IMAGE_STORAGE_DIR: 'D:/private-request-images',
      TRUST_PROXY_HOPS: '1',
      AUTH_APP_URL: 'https://auth.example.tn',
      SSO_REDIRECT_URIS: JSON.stringify({
        CLIENT: ['https://client.example.tn/sso/callback'],
        SELLER: ['https://seller.example.tn/sso/callback'],
        ADMIN: ['https://admin.example.tn/sso/callback'],
      }),
      AUTH_CHALLENGE_SECRET: 'challenge-secret-'.repeat(3),
      NOTIFICATION_ENCRYPTION_KEY: 'notification-key-'.repeat(3),
      SMS_DELIVERY_URL: 'https://sms.example.tn/send',
      SMS_DELIVERY_TOKEN: 'sms-test-token',
      EMAIL_DELIVERY_URL: 'https://email.example.tn/send',
      EMAIL_DELIVERY_TOKEN: 'email-test-token',
      HOST_EMERGENCY_PUBLIC_KEY_1: ownerKey1,
      HOST_EMERGENCY_PUBLIC_KEY_2: ownerKey2,
    };
    expect(() => parseConfig({ ...validConfig, SMS_DELIVERY_URL: undefined, SMS_DELIVERY_TOKEN: undefined })).toThrow();
    expect(() => parseConfig({ ...validConfig, AUTH_CHALLENGE_SECRET: undefined })).toThrow();
    expect(() => parseConfig({ ...validConfig, AUTH_APP_URL: 'http://auth.example.tn' })).toThrow();
    expect(() => parseConfig({
      ...validConfig,
      SSO_REDIRECT_URIS: JSON.stringify({
        CLIENT: ['http://client.example.tn/sso/callback'],
        SELLER: ['https://seller.example.tn/sso/callback'],
        ADMIN: ['https://admin.example.tn/sso/callback'],
      }),
    })).toThrow();
  });

  it.each([
    { PORT: '0' },
    { PORT: '65536' },
    { PORT: 'not-a-port' },
    { NODE_ENV: 'staging' },
    { LOG_LEVEL: 'trace' },
    { ALLOWED_ORIGINS: '*' },
    { ALLOWED_ORIGINS: 'http://localhost:3001/path' },
    { ALLOWED_ORIGINS: 'http://localhost:3001,' },
    { ALLOWED_ORIGINS: 'http://localhost:3001,http://localhost:3001' },
    { NODE_ENV: 'production', ALLOWED_ORIGINS: 'http://localhost:3001' },
    { NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://client.example.tn' },
    { DATABASE_URL: 'https://not-postgres.example/db' },
    { TEST_DATABASE_URL: 'postgresql://test:test@localhost:5432/talel_seller?schema=public' },
  ])('rejects invalid input %o', (input) => {
    expect(() => parseConfig(input)).toThrow();
  });

  it('reports configuration errors without echoing supplied values', () => {
    let error: unknown;
    try {
      parseConfig({ PORT: 'secret-value' });
    } catch (caught) {
      error = caught;
    }
    expect(configDiagnostic(error)).toContain('PORT');
    expect(configDiagnostic(error)).not.toContain('secret-value');
  });
});
