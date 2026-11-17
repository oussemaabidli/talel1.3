/** Serializes related submissions and reports when a newer attempt is blocked. */
export function createMutationGate() {
  let busy = false;
  return {
    get isBusy() { return busy; },
    async run(operation: () => Promise<void>): Promise<boolean> {
      if (busy) return false;
      busy = true;
      try {
        await operation();
        return true;
      } finally {
        busy = false;
      }
    },
  };
}
