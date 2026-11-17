import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveClientApiBase } from '../src/api/apiBase.ts';

test('Client defaults to server1.1 on port 4101 for both local host aliases', () => {
  assert.equal(resolveClientApiBase(undefined, 'localhost'), 'http://localhost:4101/api/v1');
  assert.equal(resolveClientApiBase(undefined, '127.0.0.1'), 'http://127.0.0.1:4101/api/v1');
});

test('Client rejects absolute and protocol-relative API bases on the legacy backend port', () => {
  for (const base of [
    'http://localhost:4000/api/v1',
    'https://localhost:4000/api/v1',
    '//localhost:4000/api/v1',
    '//127.0.0.1:4000/api/v1',
    'https://api.example.test:4000/api/v1',
    '//api.example.test:4000/api/v1',
  ]) {
    assert.throws(() => resolveClientApiBase(base, 'localhost'), /server1\.1 on port 4101/);
  }
});

test('Client preserves valid server1.1 and no-explicit-port API bases', () => {
  assert.equal(resolveClientApiBase('http://localhost:4101/api/v1/', 'localhost'), 'http://localhost:4101/api/v1');
  assert.equal(resolveClientApiBase('https://api.example.test:4101/api/v1', 'localhost'), 'https://api.example.test:4101/api/v1');
  assert.equal(resolveClientApiBase('https://api.example.test/api/v1', 'localhost'), 'https://api.example.test/api/v1');
});

test('Client preserves ordinary relative configuration and the default API base', () => {
  assert.equal(resolveClientApiBase('/api/v1', 'localhost'), '/api/v1');
  assert.equal(resolveClientApiBase(undefined, 'localhost'), 'http://localhost:4101/api/v1');
});

test('Client rejects malformed and unsupported API base configuration', () => {
  assert.throws(() => resolveClientApiBase('http://[invalid/api/v1', 'localhost'), /API base URL is invalid/);
  assert.throws(() => resolveClientApiBase('http:localhost:4000/api/v1', 'localhost'), /API base URL is invalid/);
  assert.throws(() => resolveClientApiBase('localhost:4000/api/v1', 'localhost'), /API base URL is invalid/);
});
