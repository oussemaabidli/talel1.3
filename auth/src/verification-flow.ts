export function pendingVerificationMessage(emailDeliveryAvailable: boolean): string {
  return emailDeliveryAvailable
    ? 'Consultez votre boîte e-mail et saisissez le code de vérification pour activer votre compte.'
    : 'Votre compte attend une activation par e-mail. L’envoi d’e-mails n’est pas encore configuré. Réessayez une fois le service disponible.';
}
