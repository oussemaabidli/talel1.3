import { describe, expect, it } from 'vitest';
import { configDiagnostic, parseConfig } from '../src/config/env.js';

describe('environment configuration', () => {
  it('provides safe development defaults', () => {
    const config = parseConfig({});
    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4101);
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.allowedOrigins).toEqual([
      'http://localhost:3001', 'http://localhost:3002', 'http://localhost:3003',
      'http://127.0.0.1:3001', 'http://127.0.0.1:3002', 'http://127.0.0.1:3003',
    ]);
    expect(() => parseConfig({ ALLOWED_ORIGINS: 'http://localhost:3001,http://localhost:3001' })).toThrow();
  });

  it('requires a database and HTTPS origins for production configuration', () => {
    expect(() => parseConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://client.example.tn' })).toThrow();
    expect(() => parseConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://client.example.tn', DATABASE_URL: 'postgresql://app:secret@db.example.tn:5432/talel_prod' })).toThrow();
    expect(() => parseConfig({
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'https://client.example.tn',
      DATABASE_URL: 'postgresql://app:secret@db.example.tn:5432/talel_prod',
      DOCUMENT_STORAGE_DIR: 'D:/private-documents',
      REQUEST_IMAGE_STORAGE_DIR: 'D:/private-request-images',
    })).not.toThrow();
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
