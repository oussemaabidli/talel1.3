import { Router } from 'express';
import { DatabaseSchemaNotReadyError, probeDatabase } from '../db/prisma.js';

export function createHealthRouter(databaseUrl?: string) {
  const router = Router();

  router.get('/health', (_request, response) => {
    response.status(200).json({ status: 'ok' });
  });

  router.get('/health/ready', async (_request, response) => {
    if (!databaseUrl) {
      response.status(503).json({ status: 'not_ready', code: 'DATABASE_NOT_CONFIGURED', message: 'The required database is not configured.' });
      return;
    }
    try {
      await probeDatabase(databaseUrl);
      response.status(200).json({ status: 'ready', checks: { database: 'ok' } });
    } catch (error) {
      if (error instanceof DatabaseSchemaNotReadyError) {
        response.status(503).json({ status: 'not_ready', code: 'DATABASE_SCHEMA_NOT_READY', message: 'Required database migrations are not applied.' });
        return;
      }
      response.status(503).json({ status: 'not_ready', code: 'DATABASE_UNAVAILABLE', message: 'The required database is unavailable.' });
    }
  });
  return router;
}
