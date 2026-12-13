import assert from 'node:assert/strict';
import test from 'node:test';
import { beginTalelSso, completeTalelSso } from '../../shared/unifiedAuth.ts';

test('central authorize stays on Auth origin and code exchange stays on the workspace origin', async () => {
  const originalWindow = globalThis.window;
  const originalSessionStorage = globalThis.sessionStorage;
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  const storage = new Map();
  let assignedUrl = '';
  let exchangedUrl = '';
  let exchangedBody;
  let exchangedCredentials = '';
  globalThis.window = {
    location: {
      origin: 'https://client.example.test',
      search: '',
      assign(url) { assignedUrl = url; },
    },
    sessionStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { storage.set(key, value); },
      removeItem(key) { storage.delete(key); },
    },
    history: { replaceState() {} },
    document: { title: 'Client' },
  };
  globalThis.sessionStorage = globalThis.window.sessionStorage;
  globalThis.document = { title: 'Client' };
  globalThis.fetch = async (url, options) => {
    exchangedUrl = String(url);
    exchangedCredentials = options.credentials;
    exchangedBody = JSON.parse(options.body);
    return { ok: true, json: async () => ({ data: { authenticated: true } }) };
  };

  try {
    await beginTalelSso('CLIENT', 'https://auth.example.test', { mode: 'register', role: 'CLIENT' });
    const loginUrl = new URL(assignedUrl);
    assert.equal(loginUrl.origin, 'https://auth.example.test');
    const authorizationUrl = new URL(loginUrl.searchParams.get('continue'));
    assert.equal(authorizationUrl.origin, 'https://auth.example.test');
    assert.equal(authorizationUrl.pathname, '/api/v1/sso/authorize');
    assert.equal(authorizationUrl.searchParams.get('redirect_uri'), 'https://client.example.test/sso/callback');
    assert.equal(authorizationUrl.searchParams.get('client_id'), 'CLIENT');

    const pending = JSON.parse(storage.get('talel.sso.pending.CLIENT'));
    window.location.search = `?code=${'C'.repeat(43)}&state=${encodeURIComponent(pending.state)}`;
    await completeTalelSso('CLIENT', '/api/v1');

    assert.equal(exchangedUrl, '/api/v1/sso/token');
    assert.equal(exchangedCredentials, 'include');
    assert.equal(exchangedBody.redirect_uri, 'https://client.example.test/sso/callback');
    assert.equal(exchangedBody.nonce, pending.nonce);
    assert.equal(exchangedBody.state, pending.state);
    assert.equal(storage.has('talel.sso.pending.CLIENT'), false);
  } finally {
    globalThis.window = originalWindow;
    globalThis.sessionStorage = originalSessionStorage;
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
  }
});
