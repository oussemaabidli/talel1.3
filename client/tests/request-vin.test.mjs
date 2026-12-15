import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOptionalVin } from '../src/utils/vehicleVin.ts';

test('request VIN is optional and normalized when supplied', () => {
  assert.deepEqual(parseOptionalVin(''), { valid: true, value: undefined });
  assert.deepEqual(parseOptionalVin(' 1hgcm82633a004352 '), { valid: true, value: '1HGCM82633A004352' });
});

test('provided request VIN still requires 17 permitted characters', () => {
  assert.deepEqual(parseOptionalVin('1HGCM82633A00435'), { valid: false });
  assert.deepEqual(parseOptionalVin('1HGCM82633A00435I'), { valid: false });
});
