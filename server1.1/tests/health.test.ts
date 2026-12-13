import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { DatabaseSchemaNotReadyError, probeDatabase } from '../src/db/prisma.js';
vi.mock('../src/db/prisma.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/db/prisma.js')>();
  return { ...actual, probeDatabase: vi.fn() };
});
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config/env.js';

const app = createApp(parseConfig({ NODE_ENV: 'test' }));

describe('health endpoints', () => {
  it('returns liveness without claiming database readiness', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('reports not-ready until database integration exists', async () => {
    const response = await request(app).get('/health/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'not_ready',
      code: 'DATABASE_NOT_CONFIGURED',
      message: 'The required database is not configured.',
    });
  });

  it('supports allowed CORS origins and rejects unknown origins', async () => {
    const allowed = await request(app).get('/health').set('Origin', 'http://localhost:3001');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3001');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(app).get('/health').set('Origin', 'https://untrusted.example');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('allows credentialed preflight requests only from configured portal origins', async () => {
    const allowed = await request(app).options('/api/v1/client/auth/login')
      .set('Origin', 'http://localhost:3001')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3001');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(app).options('/api/v1/client/auth/login')
      .set('Origin', 'https://untrusted.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(denied.status).toBe(403);
  });

  it('can be imported without opening a listening socket', () => {
    expect(typeof app.listen).toBe('function');
  });

  it('reports ready only when the configured database probe succeeds', async () => {
    vi.mocked(probeDatabase).mockResolvedValueOnce(undefined);
    const configuredApp = createApp(parseConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://safe-user:secret@localhost:5432/talel_server_1_1_test',
    }));
    const response = await request(configuredApp).get('/health/ready');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ready', checks: { database: 'ok' } });
    expect(probeDatabase).toHaveBeenCalledOnce();
  });

  it('reports not-ready when required database migrations are missing', async () => {
    vi.mocked(probeDatabase).mockRejectedValueOnce(new DatabaseSchemaNotReadyError());
    const configuredApp = createApp(parseConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://safe-user:secret@localhost:5432/talel_server_1_1_test',
    }));
    const response = await request(configuredApp).get('/health/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'not_ready',
      code: 'DATABASE_SCHEMA_NOT_READY',
      message: 'Required database migrations are not applied.',
    });
  });

  it('reports unavailable without exposing database errors or credentials', async () => {
    vi.mocked(probeDatabase).mockRejectedValueOnce(new Error('secret-password and connection details'));
    const configuredApp = createApp(parseConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://safe-user:secret@localhost:5432/talel_server_1_1_test',
    }));
    const response = await request(configuredApp).get('/health/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'not_ready',
      code: 'DATABASE_UNAVAILABLE',
      message: 'The required database is unavailable.',
    });
    expect(JSON.stringify(response.body)).not.toContain('secret');
    expect(JSON.stringify(response.body)).not.toContain('connection details');
  });
});
