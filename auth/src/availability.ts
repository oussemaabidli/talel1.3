export type AuthCapabilities = {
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
        ? 'Vérification de la disponibilité de l’envoi d’e-mails…'
        : 'Vérification du service d’authentification…',
    };
  }

  if (status !== 'ready' || !capabilities) {
    return {
      available: false,
      message: action === 'password-recovery'
        ? 'Impossible de confirmer la disponibilité de l’envoi d’e-mails. La récupération du mot de passe est indisponible.'
        : 'Impossible de confirmer la disponibilité du service d’authentification. La connexion et l’inscription sont indisponibles.',
    };
  }

  if (action === 'password-recovery' && !capabilities.emailConfigured) {
    return { available: false, message: "L’envoi d’e-mails n’est pas configuré. La réinitialisation du mot de passe est indisponible." };
  }

  return { available: true, message: '' };
}
