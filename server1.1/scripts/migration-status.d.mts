export type MigrationStatus = 'APPLIED' | 'ROLLED_BACK' | 'PENDING' | 'IN_PROGRESS';
export type MigrationStatusRow = { migrationName: string; status: MigrationStatus };
export type MigrationHistoryRow = {
  migrationName: string;
  startedAt: Date | string;
  finishedAt: Date | string | null;
  rolledBackAt: Date | string | null;
};
export function summarizeMigrationStatus(localMigrations: string[], history: MigrationHistoryRow[]): MigrationStatusRow[];
