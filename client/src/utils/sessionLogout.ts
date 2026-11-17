const SERVER_LOGOUT_WARNING = 'You were signed out on this device, but the server could not confirm the session ended.';

export async function finishClientLogout(
  serverLogout: () => Promise<unknown>,
  clearLocalSession: () => void,
  navigateToLogin: () => void,
  reportServerFailure: (message: string) => void,
): Promise<void> {
  let serverLogoutFailed = false;
  try {
    await serverLogout();
  } catch {
    serverLogoutFailed = true;
  } finally {
    clearLocalSession();
    navigateToLogin();
  }
  if (serverLogoutFailed) reportServerFailure(SERVER_LOGOUT_WARNING);
}
