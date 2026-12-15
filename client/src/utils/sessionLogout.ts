const SERVER_LOGOUT_WARNING = 'Talel could not confirm sign-out. Please retry before switching workspaces.';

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
