import { describe, expect, it } from 'vitest';
import { normalizeEmailAddress } from '../src/domain/email.js';

describe('email normalization', () => {
  it('trims surrounding whitespace and applies case folding before unique storage', () => {
    expect(normalizeEmailAddress('  TALel.User@Example.TN ')).toBe('talel.user@example.tn');
  });
});
