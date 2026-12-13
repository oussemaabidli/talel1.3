const SERVER_LOGOUT_WARNING = 'You were signed out of this app, but Talel could not confirm your central session ended.';

export async function finishClientLogout(
  serverLogout: () => Promise<unknown>,
  clearLocalSession: () => void,
  redirectAfterLogout: () => void,
  reportServerFailure: (message: string) => void,
): Promise<void> {
  let serverLogoutFailed = false;
  try {
    await serverLogout();
  } catch {
    serverLogoutFailed = true;
  } finally {
    clearLocalSession();
    redirectAfterLogout();
  }
  if (serverLogoutFailed) reportServerFailure(SERVER_LOGOUT_WARNING);
}
