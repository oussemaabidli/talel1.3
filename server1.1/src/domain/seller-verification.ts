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
