const LEGACY_SERVER_PORT = '4000';

function defaultClientApiBase(hostname: string): string {
  const preferredHost = hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
  return `http://${preferredHost}:4101/api/v1`;
}

function validateConfiguredApiBase(apiBase: string, hostname: string): void {
  let parsed: URL;
  try {
    const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(apiBase);
    // Protocol-relative and path-relative bases need a base; scheme-like forms
    // must parse as complete URLs so they cannot be reinterpreted by fetch.
    if (hasScheme && !/^https?:\/\//i.test(apiBase)) {
      throw new Error('Ambiguous URL scheme.');
    }
    parsed = hasScheme ? new URL(apiBase) : new URL(apiBase, defaultClientApiBase(hostname));
  } catch {
    throw new Error('The configured Client API base URL is invalid.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('The configured Client API base URL must use HTTP or HTTPS.');
  }
  if (parsed.port === LEGACY_SERVER_PORT) {
    throw new Error('The Client supports server1.1 on port 4101. The legacy backend on port 4000 is not supported.');
  }
}

export function resolveClientApiBase(configuredBase: string | undefined, hostname: string): string {
  if (configuredBase) {
    const normalized = configuredBase.trim().replace(/\/$/, '');
    if (!normalized) throw new Error('The configured Client API base URL is invalid.');
    validateConfiguredApiBase(normalized, hostname);
    return normalized;
  }

  return defaultClientApiBase(hostname);
}
