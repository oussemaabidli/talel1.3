import { describe, expect, it } from 'vitest';
import { canTransitionSellerVerification, canonicalSellerVerificationState, isSellerCommerciallyApproved } from '../src/domain/seller-verification.js';

describe('Seller business verification lifecycle', () => {
  it('maps legacy database labels to the canonical API vocabulary', () => {
    expect(canonicalSellerVerificationState('PENDING_VERIFICATION')).toBe('PENDING_REVIEW');
    expect(canonicalSellerVerificationState('VERIFIED')).toBe('APPROVED');
    expect(canonicalSellerVerificationState('ADDITIONAL_INFORMATION_REQUIRED')).toBe('ADDITIONAL_INFORMATION_REQUIRED');
  });

  it('grants commercial privileges only to an approved Seller', () => {
    expect(isSellerCommerciallyApproved('APPROVED')).toBe(true);
    expect(isSellerCommerciallyApproved('VERIFIED')).toBe(true);
    for (const state of ['NOT_SUBMITTED', 'PENDING_REVIEW', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECTED', 'REVOKED', 'UNKNOWN']) {
      expect(isSellerCommerciallyApproved(state)).toBe(false);
    }
  });

  it('allows review, correction, rejection and revocation transitions without conflating identity status', () => {
    expect(canTransitionSellerVerification('PENDING_REVIEW', 'UNDER_REVIEW')).toBe(true);
    expect(canTransitionSellerVerification('ADDITIONAL_INFORMATION_REQUIRED', 'UNDER_REVIEW')).toBe(true);
    expect(canTransitionSellerVerification('UNDER_REVIEW', 'APPROVED')).toBe(true);
    expect(canTransitionSellerVerification('UNDER_REVIEW', 'REJECTED')).toBe(true);
    expect(canTransitionSellerVerification('APPROVED', 'REVOKED')).toBe(true);
    expect(canTransitionSellerVerification('PENDING_REVIEW', 'APPROVED')).toBe(false);
    expect(canTransitionSellerVerification('NOT_SUBMITTED', 'APPROVED')).toBe(false);
  });
});
