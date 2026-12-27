import type { Server } from 'node:http';
import type { Logger } from './observability/logger.js';
import type { WorkerStop } from './worker-lifecycle.js';

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      server.close((error) => error ? reject(error) : resolve());
    } catch (error) {
      reject(error);
    }
  });
}

export async function listenAndStartWorkers(
  server: Server,
  port: number,
  host: string,
  workerFactories: readonly (() => WorkerStop)[],
  onStartupFailure: (error: unknown) => Promise<void>,
): Promise<WorkerStop[]> {
  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        server.off('error', onError);
        reject(error);
      };
      server.once('error', onError);
      try {
        server.listen(port, host, () => {
          server.off('error', onError);
          resolve();
        });
      } catch (error) {
        server.off('error', onError);
        reject(error);
      }
    });
  } catch (error) {
    await onStartupFailure(error);
    throw error;
  }

  const workerStops: WorkerStop[] = [];
  try {
    for (const startWorker of workerFactories) workerStops.push(startWorker());
  } catch (error) {
    const cleanup = [
      closeServer(server),
      ...workerStops.map((stopWorker) => Promise.resolve().then(stopWorker)),
    ];
    await Promise.allSettled(cleanup);
    await onStartupFailure(error);
    throw error;
  }
  return workerStops;
}

export function createGracefulShutdown(options: {
  server: Server;
  workerStops: readonly WorkerStop[];
  disconnectDatabase: () => Promise<void>;
  logger: Logger;
  timeoutMs: number;
  setExitCode: (code: number) => void;
  forceExit: (code: number) => void;
}) {
  let shutdownPromise: Promise<void> | undefined;

  return (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;

    shutdownPromise = (async () => {
      let timedOut = false;
      options.logger.info('Shutdown started', { signal });
      const timeout = setTimeout(() => {
        timedOut = true;
        options.logger.warn('Graceful shutdown deadline reached');
        try { options.server.closeAllConnections(); } catch { /* The process exit below is the final bound. */ }
        options.setExitCode(1);
        options.forceExit(1);
      }, options.timeoutMs);

      try {
        const workerDrain = Promise.allSettled(
          options.workerStops.map((stopWorker) => Promise.resolve().then(stopWorker)),
        ).then((results) => {
          for (const result of results) {
            if (result.status === 'rejected') {
              options.logger.error('Background worker failed while draining', {
                errorName: result.reason instanceof Error ? result.reason.name : 'UnknownError',
              });
            }
          }
        });
        const [httpResult] = await Promise.allSettled([closeServer(options.server), workerDrain]);
        if (httpResult.status === 'rejected') {
          options.logger.error('HTTP listener shutdown failed', {
            errorName: httpResult.reason instanceof Error ? httpResult.reason.name : 'UnknownError',
          });
          options.setExitCode(1);
        }
        if (timedOut) return;

        try {
          await options.disconnectDatabase();
        } catch (error) {
          options.logger.error('Database shutdown failed', {
            errorName: error instanceof Error ? error.name : 'UnknownError',
          });
          options.setExitCode(1);
        }
        if (!timedOut) options.logger.info('Shutdown complete');
      } finally {
        clearTimeout(timeout);
      }
    })();
    return shutdownPromise;
  };
}
