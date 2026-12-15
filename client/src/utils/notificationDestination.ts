/** Adapt shared marketplace notification links to the registered Client routes. */
export function clientNotificationDestination(link: string | null | undefined): string | undefined {
  if (!link) return undefined;

  if (/^\/conversations\/[^/?#]+\/?$/.test(link)) return '/client/notifications';

  const orderMatch = /^\/orders\/([^/?#]+)\/?$/.exec(link);
  if (orderMatch) {
    let orderId = orderMatch[1];
    try { orderId = decodeURIComponent(orderId); } catch { /* Keep the opaque path segment. */ }
    return `/client/orders/${encodeURIComponent(orderId)}`;
  }

  return link;
}
