import type { PartCondition } from '../types';

export type OfferCompatibilityInput = { requestedQuantity: number; requestedCondition: PartCondition; offeredQuantity: number; offeredCondition: PartCondition | '' };

export function offerCompatibilityErrors(input: OfferCompatibilityInput): string[] {
  const errors: string[] = [];
  if (input.offeredQuantity !== input.requestedQuantity) errors.push(`Offer the requested quantity of ${input.requestedQuantity}.`);
  if (!input.offeredCondition) errors.push('Choose the part condition.');
  else if (input.requestedCondition !== 'either' && input.offeredCondition !== 'either' && input.offeredCondition !== input.requestedCondition) {
    errors.push(`The requested condition is ${input.requestedCondition}; choose that condition or either.`);
  }
  return errors;
}

export function compatibleOfferConditions(requestedCondition: PartCondition): PartCondition[] {
  if (requestedCondition === 'either') return ['new', 'used', 'either'];
  return [requestedCondition, 'either'];
}
