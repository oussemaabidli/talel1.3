export function createRequestPhotoLifecycle(removePhoto: (id: string) => Promise<unknown>) {
  const unattached = new Set<string>();
  let active = false;
  let submissionPending = false;

  const removeIds = async (ids: string[]) => {
    await Promise.allSettled(ids.map(async (id) => {
      try { await removePhoto(id); } catch { /* Best effort; the server owns and guards image deletion. */ }
    }));
  };

  const cleanIfAbandoned = async () => {
    if (active || submissionPending || unattached.size === 0) return;
    const ids = [...unattached];
    unattached.clear();
    await removeIds(ids);
  };

  return {
    activate() { active = true; },
    async cleanup() {
      active = false;
      await cleanIfAbandoned();
    },
    track(id: string) {
      if (active || submissionPending) {
        unattached.add(id);
        return true;
      }
      void removeIds([id]);
      return false;
    },
    remove(id: string) { unattached.delete(id); },
    beginSubmission() { submissionPending = true; },
    markAttached(ids: readonly string[]) {
      submissionPending = false;
      ids.forEach((id) => unattached.delete(id));
      void cleanIfAbandoned();
    },
    submissionFailed() {
      submissionPending = false;
      void cleanIfAbandoned();
    },
  };
}
