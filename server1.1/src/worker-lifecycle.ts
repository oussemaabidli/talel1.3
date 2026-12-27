export type WorkerStop = () => Promise<void>;

export function startDrainableWorker(
  work: (isStopping: () => boolean) => Promise<void>,
  onError: (error: unknown) => void,
  intervalMs: number,
): WorkerStop {
  let stopped = false;
  let activeTask: Promise<void> | undefined;
  let drainPromise: Promise<void> | undefined;

  const run = () => {
    if (stopped) return Promise.resolve();
    if (activeTask) return activeTask;

    const task = Promise.resolve()
      .then(() => stopped ? undefined : work(() => stopped))
      .catch((error: unknown) => {
        try { onError(error); } catch { /* Error reporting must not break worker draining. */ }
      });
    activeTask = task;
    void task.then(() => {
      if (activeTask === task) activeTask = undefined;
    });
    return task;
  };

  const timer = setInterval(() => { void run(); }, intervalMs);
  timer.unref();
  void run();

  return () => {
    if (drainPromise) return drainPromise;
    stopped = true;
    clearInterval(timer);
    drainPromise = activeTask ?? Promise.resolve();
    return drainPromise;
  };
}
