export function discoveryBase(appBase: string) {
  return appBase.replace(/\/$/, '') + '/decouvrir';
}

export function isGuestRoute(pathname: string, appBase: string) {
  const base = discoveryBase(appBase);
  return pathname === base || pathname.startsWith(base + '/');
}
