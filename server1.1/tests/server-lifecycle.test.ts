import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGracefulShutdown, listenAndStartWorkers } from '../src/server-lifecycle.js';
import type { Logger } from '../src/observability/logger.js';
import { startDrainableWorker } from '../src/worker-lifecycle.js';

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

class FakeServer extends EventEmitter {
  listening = false;
  closeCalls = 0;
  closeAllConnections = vi.fn();
  startError: Error | undefined;
  closeAction: ((callback: (error?: Error) => void) => void) | undefined;

  listen(_port: number, _host: string, callback: () => void) {
    if (this.startError) {
      queueMicrotask(() => this.emit('error', this.startError));
    } else {
      this.listening = true;
      callback();
    }
    return this;
  }

  close(callback: (error?: Error) => void) {
    this.closeCalls += 1;
    this.closeAction?.(callback);
    if (!this.closeAction) {
      this.listening = false;
      callback();
    }
    return this;
  }
}

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as Logger;

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('backend worker and server lifecycle', () => {
  it('does not start workers after an HTTP listen failure and runs startup cleanup', async () => {
    const server = new FakeServer();
    const startError = new Error('address unavailable');
    server.startError = startError;
    const startWorker = vi.fn(() => async () => undefined);
    const disconnectDatabase = vi.fn(async () => undefined);
    const onStartupFailure = vi.fn(async () => { await disconnectDatabase(); });

    await expect(listenAndStartWorkers(
      server as unknown as Server,
      3000,
      '127.0.0.1',
      [startWorker],
      onStartupFailure,
    )).rejects.toBe(startError);

    expect(startWorker).not.toHaveBeenCalled();
    expect(onStartupFailure).toHaveBeenCalledOnce();
    expect(disconnectDatabase).toHaveBeenCalledOnce();
    expect(server.closeCalls).toBe(0);
  });

  it('starts workers only after the listener is accepting connections', async () => {
    const server = new FakeServer();
    const startWorker = vi.fn(() => {
      expect(server.listening).toBe(true);
      return async () => undefined;
    });

    const stops = await listenAndStartWorkers(server as unknown as Server, 3000, '127.0.0.1', [startWorker], async () => undefined);

    expect(startWorker).toHaveBeenCalledOnce();
    expect(stops).toHaveLength(1);
  });

  it('waits for an active worker task before disconnecting Prisma and shares shutdown across signals', async () => {
    const server = new FakeServer();
    const workerDrained = deferred();
    const order: string[] = [];
    server.closeAction = (callback) => {
      order.push('http-close');
      queueMicrotask(() => callback());
    };
    const stopWorker = vi.fn(() => {
      order.push('worker-stop');
      return workerDrained.promise;
    });
    const disconnectDatabase = vi.fn(async () => { order.push('prisma-disconnect'); });
    const shutdown = createGracefulShutdown({
      server: server as unknown as Server,
      workerStops: [stopWorker],
      disconnectDatabase,
      logger,
      timeoutMs: 1_000,
      setExitCode: vi.fn(),
      forceExit: vi.fn(),
    });

    const firstShutdown = shutdown('SIGTERM');
    const secondShutdown = shutdown('SIGINT');
    await Promise.resolve();

    expect(secondShutdown).toBe(firstShutdown);
    expect(stopWorker).toHaveBeenCalledOnce();
    expect(disconnectDatabase).not.toHaveBeenCalled();
    expect(order).toEqual(['http-close', 'worker-stop']);

    workerDrained.resolve();
    await firstShutdown;

    expect(order).toEqual(['http-close', 'worker-stop', 'prisma-disconnect']);
    expect(disconnectDatabase).toHaveBeenCalledOnce();
  });

  it('forces bounded shutdown on timeout without disconnecting Prisma while a worker is active', async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const workerDrained = deferred();
    let finishHttpClose: ((error?: Error) => void) | undefined;
    server.closeAction = (callback) => { finishHttpClose = callback; };
    const disconnectDatabase = vi.fn(async () => undefined);
    const setExitCode = vi.fn();
    const forceExit = vi.fn();
    const shutdown = createGracefulShutdown({
      server: server as unknown as Server,
      workerStops: [() => workerDrained.promise],
      disconnectDatabase,
      logger,
      timeoutMs: 100,
      setExitCode,
      forceExit,
    });

    const shutdownPromise = shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(100);

    expect(server.closeAllConnections).toHaveBeenCalledOnce();
    expect(setExitCode).toHaveBeenCalledWith(1);
    expect(forceExit).toHaveBeenCalledWith(1);
    expect(disconnectDatabase).not.toHaveBeenCalled();

    finishHttpClose?.();
    workerDrained.resolve();
    await shutdownPromise;
    expect(disconnectDatabase).not.toHaveBeenCalled();
  });

  it('drains the current task, rejects new tasks, and makes worker stop idempotent', async () => {
    vi.useFakeTimers();
    const entered = deferred();
    const taskCanFinish = deferred();
    let stoppingObserved: boolean | undefined;
    const work = vi.fn(async (isStopping: () => boolean) => {
      entered.resolve();
      await taskCanFinish.promise;
      stoppingObserved = isStopping();
    });
    const stopWorker = startDrainableWorker(work, vi.fn(), 10);
    await entered.promise;

    const firstStop = stopWorker();
    const secondStop = stopWorker();
    await vi.advanceTimersByTimeAsync(100);
    expect(secondStop).toBe(firstStop);
    expect(work).toHaveBeenCalledOnce();
    expect(stoppingObserved).toBeUndefined();

    taskCanFinish.resolve();
    await firstStop;

    expect(stoppingObserved).toBe(true);
    expect(work).toHaveBeenCalledOnce();
  });
});
