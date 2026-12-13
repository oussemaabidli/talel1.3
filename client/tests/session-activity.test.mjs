import assert from 'node:assert/strict';
import test from 'node:test';
import { installTalelActivityHeartbeat } from '../../shared/unifiedAuth.ts';

test('workspace activity heartbeat only records trusted user input and cleans up listeners', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const handlers = new Map();
  const removed = [];
  const calls = [];
  globalThis.window = {
    location: { origin: 'https://client.example.test' },
    addEventListener(name, handler) { handlers.set(name, handler); },
    removeEventListener(name) { removed.push(name); handlers.delete(name); },
  };
  globalThis.fetch = async (url, options) => { calls.push({ url: String(url), options }); return { ok: true }; };

  try {
    const cleanup = installTalelActivityHeartbeat('/api/v1', '/sessions/activity');
    assert.deepEqual([...handlers.keys()], ['pointerdown', 'keydown', 'touchstart', 'wheel']);
    handlers.get('pointerdown')({ isTrusted: false });
    assert.equal(calls.length, 0);
    handlers.get('pointerdown')({ isTrusted: true });
    handlers.get('keydown')({ isTrusted: true });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://client.example.test/api/v1/sessions/activity');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.credentials, 'include');
    cleanup();
    assert.equal(handlers.size, 0);
    assert.equal(removed.length, 4);
  } finally {
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test('activity heartbeat refuses to send session cookies to a different origin', () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const handlers = new Map();
  let calls = 0;
  globalThis.window = {
    location: { origin: 'https://client.example.test' },
    addEventListener(name, handler) { handlers.set(name, handler); },
    removeEventListener(name) { handlers.delete(name); },
  };
  globalThis.fetch = async () => { calls += 1; return { ok: true }; };
  try {
    const cleanup = installTalelActivityHeartbeat('https://api.example.test/api/v1', '/sessions/activity');
    assert.equal(handlers.size, 0);
    cleanup();
    assert.equal(calls, 0);
  } finally {
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});
