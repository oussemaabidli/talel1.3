const TARGETS = {
  devRuntime: { variable: 'DATABASE_URL', username: 'talel_dev_app', database: 'talel_server_1_1_dev' },
  devMigration: { variable: 'MIGRATOR_DATABASE_URL', username: 'talel_dev_migrator', database: 'talel_server_1_1_dev' },
  devShadow: { variable: 'SHADOW_DATABASE_URL', username: 'talel_dev_migrator', database: 'talel_server_1_1_shadow', port: '55433' },
  testRuntime: { variable: 'TEST_DATABASE_URL', username: 'talel_test_agent', database: 'talel_server_1_1_test' },
  testMigration: { variable: 'TEST_MIGRATOR_DATABASE_URL', username: 'talel_test_migrator', database: 'talel_server_1_1_test' },
};

const OVERRIDE_PARAMETERS = new Set(['user', 'username', 'password', 'host', 'hostaddr', 'port', 'dbname', 'service', 'servicefile', 'options']);
const COMMAND_OPERATIONS = {
  dev: { migration: 'devMigration' },
  'status-dev': { migration: 'devMigration' },
  'migrate-dev': { migration: 'devMigration', shadow: 'devShadow' },
  'resolve-dev-rolled-back': { migration: 'devMigration' },
  'resolve-dev-map-rolled-back': { migration: 'devMigration' },
  'deploy-test': { migration: 'testMigration' },
  test: { migration: 'testMigration', runtime: 'testRuntime' },
  'seed-dev': { runtime: 'devRuntime' },
  'create-host-dev': { runtime: 'devRuntime' },
  'reset-host-password-dev': { runtime: 'devRuntime' },
};

function samePostgresDatabase(left, right) {
  if (!left || !right) return false;
  try {
    const a = new URL(left);
    const b = new URL(right);
    const databaseA = decodeURIComponent(a.pathname.slice(1));
    const databaseB = decodeURIComponent(b.pathname.slice(1));
    const hostA = a.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const hostB = b.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return a.protocol === b.protocol && hostA === hostB
      && (a.port || '5432') === (b.port || '5432')
      && databaseA === databaseB;
  } catch {
    return false;
  }
}

export function databaseOperationsForCommand(command) {
  const operations = COMMAND_OPERATIONS[command];
  if (!operations) throw new Error('Unknown database command.');
  return operations;
}

/** Resolve a configured connection without including credentials in any diagnostic. */
export function resolveDatabaseConnection(operation, environment = process.env) {
  const target = TARGETS[operation];
  if (!target) throw new Error('Unknown database operation.');
  const raw = environment[target.variable];
  if (!raw) throw new Error(`${target.variable} is required. No database was contacted.`);
  if (operation === 'devShadow'
    && ['DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'TEST_DATABASE_URL', 'TEST_MIGRATOR_DATABASE_URL']
      .some((variable) => raw === environment[variable] || samePostgresDatabase(raw, environment[variable]))) {
    throw new Error('SHADOW_DATABASE_URL must be separate from development and test database URLs. No database was contacted.');
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${target.variable} must be a valid PostgreSQL URL. No database was contacted.`);
  }

  let database;
  let username;
  try {
    database = decodeURIComponent(parsed.pathname.slice(1));
    username = decodeURIComponent(parsed.username);
  } catch {
    throw new Error(`${target.variable} must use a valid encoded PostgreSQL username and database name. No database was contacted.`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const port = parsed.port || '5432';
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(host);
  const valid = ['postgres:', 'postgresql:'].includes(parsed.protocol)
    && loopback
    && parsed.hash === ''
    && username === target.username
    && database === target.database
    && (!target.port || port === target.port)
    && ![...parsed.searchParams.keys()].some((key) => OVERRIDE_PARAMETERS.has(key.toLowerCase()));

  if (!valid) {
    throw new Error(`${target.variable} must use PostgreSQL account ${target.username} on loopback database ${target.database}. No database was contacted.`);
  }
  return raw;
}

export function childDatabaseEnvironment(databaseUrl, environment = process.env, extra = {}) {
  const childEnvironment = { ...environment };
  delete childEnvironment.DATABASE_URL;
  delete childEnvironment.MIGRATOR_DATABASE_URL;
  delete childEnvironment.TEST_DATABASE_URL;
  delete childEnvironment.TEST_MIGRATOR_DATABASE_URL;
  return { ...childEnvironment, ...extra, DATABASE_URL: databaseUrl };
}
