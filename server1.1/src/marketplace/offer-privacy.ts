type DatedOffer = { id: string; requestId: string; createdAt: Date | string };

/** Assign stable, request-local labels without revealing seller identity. */
export function clientOfferLabels<T extends DatedOffer>(offers: readonly T[]): string[] {
  const sorted = offers
    .map((offer, index) => ({ offer, index }))
    .sort((left, right) => left.offer.requestId.localeCompare(right.offer.requestId)
      || new Date(left.offer.createdAt).getTime() - new Date(right.offer.createdAt).getTime()
      || left.offer.id.localeCompare(right.offer.id));
  const counts = new Map<string, number>();
  const labels = new Array<string>(offers.length);

  for (const { offer, index } of sorted) {
    const ordinal = (counts.get(offer.requestId) ?? 0) + 1;
    counts.set(offer.requestId, ordinal);
    labels[index] = `Offer ${ordinal}`;
  }

  return labels;
}
