export type DatabaseOperation = 'devRuntime' | 'devMigration' | 'devShadow' | 'testRuntime' | 'testMigration';
export type DatabaseCommand = 'dev' | 'migrate-dev' | 'deploy-test' | 'test' | 'seed-dev' | 'create-host-dev' | 'reset-host-password-dev';
export function databaseOperationsForCommand(command: DatabaseCommand): {
  migration?: Extract<DatabaseOperation, 'devMigration' | 'testMigration'>;
  shadow?: Extract<DatabaseOperation, 'devShadow'>;
  runtime?: Extract<DatabaseOperation, 'devRuntime' | 'testRuntime'>;
};

export function resolveDatabaseConnection(operation: DatabaseOperation, environment?: Record<string, string | undefined>): string;
export function childDatabaseEnvironment(
  databaseUrl: string,
  environment?: Record<string, string | undefined>,
  extra?: Record<string, string | undefined>,
): Record<string, string | undefined>;
