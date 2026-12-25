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
  const stopOfferExpirationWorker = config.DATABASE_URL
    ? startOfferExpirationWorker(getPrismaClient(config.DATABASE_URL), (error) => logger.error('Offer expiration worker failed', { errorName: error instanceof Error ? error.name : 'UnknownError' }), 60_000, config)
    : () => undefined;
  const stopNotificationOutboxWorker = config.DATABASE_URL && config.NOTIFICATION_ENCRYPTION_KEY
    ? startNotificationOutboxWorker(
      getPrismaClient(config.DATABASE_URL),
      createNotificationChannels(config),
      config.NOTIFICATION_ENCRYPTION_KEY,
      (error) => {
        const resendError = error instanceof ResendProviderError ? error : undefined;
        logger.error('Notification outbox delivery failed', {
          errorName: error instanceof Error ? error.name : 'UnknownError',
          httpStatus: resendError?.httpStatus ?? 'UNKNOWN',
          providerErrorCode: resendError?.providerErrorCode ?? 'UNKNOWN',
        });
      },
    )
    : () => undefined;
  const stopPendingRegistrationExpiryWorker = config.DATABASE_URL
    ? startPendingRegistrationExpiryWorker(getPrismaClient(config.DATABASE_URL), (error) => logger.error('Pending registration expiry failed', { errorName: error instanceof Error ? error.name : 'UnknownError' }))
    : () => undefined;
  const server = createServer(createApp(config));
  const graceMs = 10_000;
  let shuttingDown: Promise<void> | undefined;

  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return shuttingDown;
    shuttingDown = new Promise((resolve) => {
      stopOfferExpirationWorker();
      stopNotificationOutboxWorker();
      stopPendingRegistrationExpiryWorker();
      logger.info('Shutdown started', { signal });
      const timeout = setTimeout(() => {
        logger.warn('Graceful shutdown deadline reached');
        server.closeAllConnections();
      }, graceMs);
      timeout.unref();
      server.close(async (error) => {
        clearTimeout(timeout);
        if (error) {
          logger.error('HTTP listener shutdown failed', { errorName: error.name });
          process.exitCode = 1;
        } else {
          logger.info('Shutdown complete');
        }
        try {
          await disconnectDatabase();
        } catch (disconnectError) {
          logger.error('Database shutdown failed', { errorName: disconnectError instanceof Error ? disconnectError.name : 'UnknownError' });
          process.exitCode = 1;
        }
        resolve();
      });
    });
    return shuttingDown;
  };

  process.on('SIGINT', () => { void shutdown('SIGINT'); });
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.PORT, config.API_BIND_HOST, () => {
      server.off('error', reject);
      logger.info('HTTP listener started', { port: config.PORT, environment: config.NODE_ENV });
      resolve();
    });
  }).catch((error: unknown) => {
    logger.fatal('Server startup failed', { errorName: error instanceof Error ? error.name : 'UnknownError' });
    process.exitCode = 1;
  });
  return { server, shutdown };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  void start();
}
