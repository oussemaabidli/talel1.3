export function createRequestCache() {
  let scope = 0;
  const active = new Map<string, Promise<unknown>>();

  return {
    run<T>(key: string, operation: () => Promise<T>): Promise<T> {
      const scopedKey = `${scope}:${key}`;
      const existing = active.get(scopedKey);
      if (existing) return existing as Promise<T>;
      const pending = Promise.resolve().then(operation).finally(() => {
        if (active.get(scopedKey) === pending) active.delete(scopedKey);
      });
      active.set(scopedKey, pending);
      return pending;
    },
    clear() {
      scope += 1;
      active.clear();
    },
  };
}
