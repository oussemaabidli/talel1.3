/** Adapt shared marketplace notification links to the registered Client routes. */
export function clientNotificationDestination(link: string | null | undefined): string | undefined {
  if (!link) return undefined;

  const conversationMatch = /^\/conversations\/([^/?#]+)\/?$/.exec(link);
  if (conversationMatch) {
    let conversationId = conversationMatch[1];
    try { conversationId = decodeURIComponent(conversationId); } catch { /* Keep the opaque path segment. */ }
    return `/client/messages?conversationId=${encodeURIComponent(conversationId)}`;
  }

  const orderMatch = /^\/orders\/([^/?#]+)\/?$/.exec(link);
  if (orderMatch) {
    let orderId = orderMatch[1];
    try { orderId = decodeURIComponent(orderId); } catch { /* Keep the opaque path segment. */ }
    return `/client/orders/${encodeURIComponent(orderId)}`;
  }

  return link;
}
