import { describe, expect, it } from 'vitest';
import { createOpaqueToken, createOtp, hashOpaqueToken, hashOtp, OTP_MAX_ATTEMPTS, OTP_MAX_RESENDS_PER_HOUR, OTP_RESEND_COOLDOWN_MS, OTP_TTL_MS, verifyOtp, verifyPkce } from '../src/auth/challenge.js';
import { openNotificationPayload, sealNotificationPayload } from '../src/notifications/envelope.js';

describe('central authentication primitives', () => {
  it('creates six digit one-time codes with the approved controls', () => {
    const code = createOtp();
    expect(code).toMatch(/^\d{6}$/);
    expect(OTP_TTL_MS).toBe(5 * 60_000);
    expect(OTP_MAX_ATTEMPTS).toBe(5);
    expect(OTP_RESEND_COOLDOWN_MS).toBe(60_000);
    expect(OTP_MAX_RESENDS_PER_HOUR).toBe(5);
  });

  it('binds OTP hashes to one challenge and verifies without accepting malformed codes', () => {
    const hash = hashOtp('challenge-a', '012345', 'a'.repeat(40));
    expect(verifyOtp('challenge-a', '012345', hash, 'a'.repeat(40))).toBe(true);
    expect(verifyOtp('challenge-b', '012345', hash, 'a'.repeat(40))).toBe(false);
    expect(verifyOtp('challenge-a', '12345', hash, 'a'.repeat(40))).toBe(false);
  });

  it('creates opaque random tokens and hashes them before persistence', () => {
    const token = createOpaqueToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashOpaqueToken(token)).not.toBe(token);
  });

  it('checks the RFC 7636 S256 verifier relationship', () => {
    expect(verifyPkce('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(true);
    expect(verifyPkce('a'.repeat(43), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(false);
  });

  it('encrypts outbox payloads at rest and rejects a changed envelope or key', () => {
    const envelope = sealNotificationPayload({ code: '123456' }, 'k'.repeat(40));
    expect(JSON.stringify(envelope)).not.toContain('123456');
    expect(openNotificationPayload(envelope, 'k'.repeat(40))).toEqual({ code: '123456' });
    expect(() => openNotificationPayload(envelope, 'x'.repeat(40))).toThrow();
  });
});
