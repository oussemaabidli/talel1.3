import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createRequireTrustedOrigin } from '../src/http/middleware/require-origin.js';

describe('state-changing request origin guard', () => {
  const app = express();
  app.use(createRequireTrustedOrigin(['https://client.example.tn']));
  app.post('/mutate', (_request, response) => response.status(204).end());
  app.get('/read', (_request, response) => response.status(204).end());

  it('requires an exact configured Origin for all unsafe methods', async () => {
    expect((await request(app).post('/mutate').set('Origin', 'https://client.example.tn')).status).toBe(204);
    expect((await request(app).post('/mutate').set('Origin', 'https://evil.example')).status).toBe(403);
    expect((await request(app).post('/mutate')).status).toBe(403);
    expect((await request(app).delete('/mutate').set('Origin', 'https://client.example.tn')).status).toBe(404);
  });

  it('allows read-only requests without Origin', async () => {
    expect((await request(app).get('/read')).status).toBe(204);
  });
});
