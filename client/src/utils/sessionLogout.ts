const SERVER_LOGOUT_WARNING = 'Talel n’a pas pu confirmer la déconnexion. Réessayez avant de changer d’espace.';

export async function finishClientLogout(
  serverLogout: () => Promise<unknown>,
  clearLocalSession: () => void,
  redirectAfterLogout: () => void,
  reportServerFailure: (message: string) => void,
): Promise<void> {
  try {
    await serverLogout();
  } catch (error) {
    reportServerFailure(error instanceof Error ? error.message : SERVER_LOGOUT_WARNING);
    return;
  }
  clearLocalSession();
  redirectAfterLogout();
}
