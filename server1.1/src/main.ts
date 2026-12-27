import { config as loadDotEnv } from 'dotenv';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { configDiagnostic, parseConfig } from './config/env.js';
import { createApp } from './app.js';
import { createLogger } from './observability/logger.js';
import { disconnectDatabase } from './db/prisma.js';
import { getPrismaClient } from './db/prisma.js';
import { startOfferExpirationWorker } from './marketplace/offer-expiration-worker.js';
import { startNotificationOutboxWorker } from './notifications/outbox-worker.js';
import { createNotificationChannels, ResendProviderError } from './notifications/provider.js';
import { startPendingRegistrationExpiryWorker } from './auth/pending-registration-worker.js';
import { createGracefulShutdown, listenAndStartWorkers } from './server-lifecycle.js';
import type { WorkerStop } from './worker-lifecycle.js';

export async function start() {
  loadDotEnv({ path: resolve(process.cwd(), '.env') });
  let config;
  try {
    config = parseConfig();
  } catch (error) {
    console.error(configDiagnostic(error));
    process.exitCode = 1;
    return;
  }

  const logger = createLogger(config);
  const workerFactories: Array<() => WorkerStop> = [];
  if (config.DATABASE_URL) {
    workerFactories.push(() => startOfferExpirationWorker(
      getPrismaClient(config.DATABASE_URL!),
      (error) => logger.error('Offer expiration worker failed', { errorName: error instanceof Error ? error.name : 'UnknownError' }),
      60_000,
      config,
    ));
  }
  if (config.DATABASE_URL && config.NOTIFICATION_ENCRYPTION_KEY) {
    workerFactories.push(() => startNotificationOutboxWorker(
      getPrismaClient(config.DATABASE_URL!),
      createNotificationChannels(config),
      config.NOTIFICATION_ENCRYPTION_KEY!,
      (error) => {
        const resendError = error instanceof ResendProviderError ? error : undefined;
        logger.error('Notification outbox delivery failed', {
          errorName: error instanceof Error ? error.name : 'UnknownError',
          httpStatus: resendError?.httpStatus ?? 'UNKNOWN',
          providerErrorCode: resendError?.providerErrorCode ?? 'UNKNOWN',
        });
      },
    ));
  }
  if (config.DATABASE_URL) {
    workerFactories.push(() => startPendingRegistrationExpiryWorker(
      getPrismaClient(config.DATABASE_URL!),
      (error) => logger.error('Pending registration expiry failed', { errorName: error instanceof Error ? error.name : 'UnknownError' }),
    ));
  }

  const server = createServer(createApp(config));
  let workerStops: WorkerStop[];
  try {
    workerStops = await listenAndStartWorkers(server, config.PORT, config.API_BIND_HOST, workerFactories, async (error) => {
      logger.fatal('Server startup failed', { errorName: error instanceof Error ? error.name : 'UnknownError' });
      process.exitCode = 1;
      try {
        await disconnectDatabase();
      } catch (disconnectError) {
        logger.error('Database shutdown failed', { errorName: disconnectError instanceof Error ? disconnectError.name : 'UnknownError' });
      }
    });
  } catch {
    return;
  }
  logger.info('HTTP listener started', { port: config.PORT, environment: config.NODE_ENV });

  const shutdown = createGracefulShutdown({
    server,
    workerStops,
    disconnectDatabase,
    logger,
    timeoutMs: 10_000,
    setExitCode: (code) => { process.exitCode = code; },
    forceExit: (code) => { process.exit(code); },
  });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });

  return { server, shutdown };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  void start();
}
