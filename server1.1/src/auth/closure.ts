export type ClosureBlocker = { type: string; id: string; status: string };

function normalizeBlockers(value: unknown): ClosureBlocker[] | null {
  if (!Array.isArray(value)) return null;
  const blockers: ClosureBlocker[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const candidate = item as Record<string, unknown>;
    if (typeof candidate.type !== 'string' || typeof candidate.id !== 'string' || typeof candidate.status !== 'string') return null;
    blockers.push({ type: candidate.type, id: candidate.id, status: candidate.status });
  }
  return blockers.sort((left, right) => left.type.localeCompare(right.type) || left.id.localeCompare(right.id) || left.status.localeCompare(right.status));
}

export function closureBlockersChanged(previous: unknown, current: ClosureBlocker[]): boolean {
  const oldBlockers = normalizeBlockers(previous);
  const newBlockers = normalizeBlockers(current);
  if (!oldBlockers || !newBlockers) return true;
  return JSON.stringify(oldBlockers) !== JSON.stringify(newBlockers);
}
