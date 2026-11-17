import { normalizeTndAmount } from '../../../shared/money.ts';
import type { TndAmount } from '../../../shared/money.ts';

export type HostRequestBudget = { minBudget: TndAmount; maxBudget: TndAmount };

export function normalizeHostRequestBudget(value: { minBudget?: unknown; maxBudget?: unknown }): HostRequestBudget {
  return {
    minBudget: normalizeTndAmount(value.minBudget),
    maxBudget: normalizeTndAmount(value.maxBudget),
  };
}
