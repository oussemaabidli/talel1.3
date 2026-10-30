import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config/env.js';
import { createErrorHandler } from '../src/http/middleware/error-handler.js';
import { createLogger } from '../src/observability/logger.js';

const productionConfig = { NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://client.example.tn', DATABASE_URL: 'postgresql://offline:offline@127.0.0.1:5432/talel_server_1_1_dev', DOCUMENT_STORAGE_DIR: 'D:/private-documents' };
Object.assign(productionConfig, { REQUEST_IMAGE_STORAGE_DIR: 'D:/private-request-images' });
const app = createApp(parseConfig(productionConfig));

describe('HTTP errors', () => {
  it('returns a stable not-found error', async () => {
    const response = await request(app).get('/missing');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  });

  it('rejects malformed JSON safely', async () => {
    const response = await request(app).post('/health').set('Content-Type', 'application/json').send('{bad');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('MALFORMED_JSON');
    expect(JSON.stringify(response.body)).not.toMatch(/stack|SyntaxError|node_modules/i);
  });

  it('rejects oversized JSON', async () => {
    const response = await request(app).post('/health').set('Content-Type', 'application/json').send(JSON.stringify({ value: 'x'.repeat(270_000) }));
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('does not expose internal errors in production responses', async () => {
    const failingApp = express();
    failingApp.get('/explode', () => { throw new Error('database password=private-value'); });
    failingApp.use(createErrorHandler(createLogger(parseConfig(productionConfig)), true));

    const response = await request(failingApp).get('/explode');
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
    expect(JSON.stringify(response.body)).not.toMatch(/private-value|password|stack|Error:/i);
  });
});
