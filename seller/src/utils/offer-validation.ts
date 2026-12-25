import { frenchLabel } from '../../../shared/frenchLabels.ts';
import type { PartCondition } from '../types';

export type OfferCompatibilityInput = { requestedQuantity: number; requestedCondition: PartCondition; offeredQuantity: number; offeredCondition: PartCondition | '' };

export function offerCompatibilityErrors(input: OfferCompatibilityInput): string[] {
  const errors: string[] = [];
  if (input.offeredQuantity !== input.requestedQuantity) errors.push(`Proposez la quantité demandée, soit ${input.requestedQuantity}.`);
  if (!input.offeredCondition) errors.push('Choisissez l’état de la pièce.');
  else if (input.requestedCondition !== 'either' && input.offeredCondition !== 'either' && input.offeredCondition !== input.requestedCondition) {
    errors.push(`L’état demandé est « ${frenchLabel(input.requestedCondition)} ». Choisissez cet état ou « Neuf ou occasion ».`);
  }
  return errors;
}

export function compatibleOfferConditions(requestedCondition: PartCondition): PartCondition[] {
  if (requestedCondition === 'either') return ['new', 'used', 'either'];
  return [requestedCondition, 'either'];
}
