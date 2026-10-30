import { describe, expect, it } from 'vitest';
import { millimesToTnd, tndToMillimes } from '../src/domain/money.js';

describe('TND money conversion', () => {
  it.each([
    ['0', 0n], ['1', 1000n], ['1.2', 1200n], ['12.345', 12345n], [0.005, 5n],
  ] as const)('converts %s TND to millimes exactly', (value, expected) => {
    expect(tndToMillimes(value)).toBe(expected);
    expect(millimesToTnd(expected)).toBe(`${(expected / 1000n).toString()}.${(expected % 1000n).toString().padStart(3, '0')}`);
  });

  it.each(['-1', '1.0001', '01.00', '1e3', '1,25', '', '9223372036854775.808'])('rejects unsupported amount %s', (value) => {
    expect(() => tndToMillimes(value)).toThrow();
  });
});
