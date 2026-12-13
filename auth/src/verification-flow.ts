export function pendingVerificationMessage(phoneVerificationAvailable: boolean, emailRequired: boolean): string {
  if (emailRequired && phoneVerificationAvailable) return 'Check your email to activate your account. Phone verification is optional and can be skipped.';
  if (emailRequired) return 'Check your email to activate your account. You can sign in without verifying your phone.';
  if (phoneVerificationAvailable) return 'Your account is active. You can verify your phone now or sign in without it.';
  return 'Your account is active. Sign in now; phone verification can be completed later.';
}
