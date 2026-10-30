export type DatabaseTarget = 'development' | 'test';

function isLocalTestDatabaseUrl(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    const localAuthority = /^postgres(?:ql)?:\/\/(?:[^/?#@]*@)?(localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#]|$)/i.exec(databaseUrl);
    const databaseName = decodeURIComponent(parsed.pathname.slice(1));
    return ['postgres:', 'postgresql:'].includes(parsed.protocol)
      && localAuthority !== null
      && parsed.hostname.toLowerCase() === localAuthority[1]!.toLowerCase()
      && ![...parsed.searchParams.keys()].some((key) => ['host', 'hostaddr', 'port', 'dbname', 'service', 'servicefile'].includes(key.toLowerCase()))
      && databaseName === 'talel_server_1_1_test';
  } catch {
    return false;
  }
}

/** Return the database name only when the URL clearly names an isolated server1.1 database. */
export function isServer11DatabaseTarget(databaseUrl: string | undefined, target: DatabaseTarget): boolean {
  if (!databaseUrl) return false;
  if (target === 'test') return isLocalTestDatabaseUrl(databaseUrl);
  try {
    const parsed = new URL(databaseUrl);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) return false;
    const name = decodeURIComponent(parsed.pathname.slice(1)).toLowerCase();
    const hasProjectMarker = name.includes('server_1_1');
    const hasTestMarker = /(?:^|[_-])(?:test|testing|integration)(?:$|[_-])/.test(name);
    const hasDevelopmentMarker = /(?:^|[_-])(?:dev|development)(?:$|[_-])/.test(name);
    return hasProjectMarker && hasDevelopmentMarker && !hasTestMarker;
  } catch {
    return false;
  }
}

export function assertDevelopmentSeedTarget(databaseUrl: string | undefined, nodeEnv: string | undefined): void {
  if (nodeEnv !== 'development' || !isServer11DatabaseTarget(databaseUrl, 'development')) {
    throw new Error('Seed requires NODE_ENV=development and a dedicated server1.1 development database.');
  }
}
