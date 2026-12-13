export type AuthCapabilities = {
  smsConfigured: boolean;
  emailConfigured: boolean;
};

export type AuthCapabilityStatus = 'loading' | 'ready' | 'unavailable';
export type AuthAction = 'login' | 'registration' | 'password-recovery';

export function getAuthActionAvailability(
  action: AuthAction,
  status: AuthCapabilityStatus,
  capabilities: AuthCapabilities | null,
): { available: boolean; message: string } {
  if (status === 'loading') {
    return {
      available: false,
      message: action === 'password-recovery'
        ? 'Checking email delivery availability…'
        : 'Checking authentication service availability…',
    };
  }

  if (status !== 'ready' || !capabilities) {
    return {
      available: false,
      message: action === 'password-recovery'
        ? 'Email delivery availability could not be confirmed. Password recovery is unavailable.'
        : 'Authentication service availability could not be confirmed. Sign-in and registration are unavailable.',
    };
  }

  if (action === 'password-recovery' && !capabilities.emailConfigured) {
    return { available: false, message: 'Email delivery is not configured. Password recovery is unavailable.' };
  }

  return { available: true, message: '' };
}
