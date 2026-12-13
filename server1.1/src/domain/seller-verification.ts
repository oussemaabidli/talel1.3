export const sellerVerificationStates = [
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'UNDER_REVIEW',
  'ADDITIONAL_INFORMATION_REQUIRED',
  'APPROVED',
  'REJECTED',
  'REVOKED',
] as const;

export type SellerVerificationState = typeof sellerVerificationStates[number];

const aliases: Record<string, SellerVerificationState> = {
  PENDING_VERIFICATION: 'PENDING_REVIEW',
  VERIFIED: 'APPROVED',
};

export function canonicalSellerVerificationState(value: string): SellerVerificationState {
  if ((sellerVerificationStates as readonly string[]).includes(value)) return value as SellerVerificationState;
  return aliases[value] ?? 'REVOKED';
}

export function isSellerCommerciallyApproved(value: string): boolean {
  return canonicalSellerVerificationState(value) === 'APPROVED';
}

export function canTransitionSellerVerification(fromValue: string, to: SellerVerificationState): boolean {
  const from = canonicalSellerVerificationState(fromValue);
  if (to === 'UNDER_REVIEW') return ['PENDING_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECTED', 'REVOKED'].includes(from);
  if (to === 'APPROVED' || to === 'REJECTED' || to === 'ADDITIONAL_INFORMATION_REQUIRED') return from === 'UNDER_REVIEW';
  if (to === 'REVOKED') return from === 'APPROVED';
  return false;
}
