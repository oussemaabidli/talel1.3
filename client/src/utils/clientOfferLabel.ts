import type { Offer } from '../types';

export function clientOfferLabel(offer: Offer, offers: readonly Offer[]): string {
  if (offer.offerLabel?.trim()) return offer.offerLabel.trim();

  const sameRequest = offers
    .filter((candidate) => candidate.requestId === offer.requestId)
    .slice()
    .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime() || left.id.localeCompare(right.id));
  const index = sameRequest.findIndex((candidate) => candidate.id === offer.id);
  return `Offer ${index < 0 ? 1 : index + 1}`;
}
