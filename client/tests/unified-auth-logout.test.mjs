import assert from 'node:assert/strict';
import test from 'node:test';
import { signOutEverywhere } from '../../shared/unifiedAuth.ts';

test('workspace logout posts to both cookie origins with credentials', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const statuses = [204, 204];
  globalThis.fetch = async (url, options) => {
    calls.push([String(url), options]);
    return new Response(null, { status: statuses.shift() });
  };
  try {
    await signOutEverywhere('http://127.0.0.1:3002/api/v1', 'SELLER', 'http://localhost:3004/api/v1');
    assert.deepEqual(calls.map(([url, options]) => [url, options.method]), [
      ['http://127.0.0.1:3002/api/v1/sso/logout?application=SELLER', 'POST'],
      ['http://localhost:3004/api/v1/sso/logout?application=SELLER', 'POST'],
    ]);
    assert.ok(calls.every(([, options]) => options.credentials === 'include'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('workspace logout rejects if either API origin cannot confirm the logout request', async () => {
  const originalFetch = globalThis.fetch;
  const statuses = [204, 503];
  globalThis.fetch = async () => new Response(null, { status: statuses.shift() });
  try {
    await assert.rejects(
      signOutEverywhere('http://127.0.0.1:3002/api/v1', 'SELLER', 'http://localhost:3004/api/v1'),
      /sign-out could not be completed/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('workspace logout sends one request when workspace and Auth API bases are the same origin and path', async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const calls = [];
  globalThis.window = { location: { origin: 'http://localhost:3000' } };
  globalThis.fetch = async (url, options) => {
    calls.push([String(url), options]);
    return new Response(null, { status: 204 });
  };
  try {
    await signOutEverywhere('/api/v1', 'CLIENT', 'http://localhost:3000/api/v1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'http://localhost:3000/api/v1/sso/logout?application=CLIENT');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});
