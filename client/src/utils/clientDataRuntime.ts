import { useStore } from '../store/useStore';
import { clientApiRoutes, clearClientApiGetCache } from '../api/client';
import { mapOfferSellerTrust } from './offerSellerTrust';
import { createClientResourceLoader, type ClientResource } from './clientDataLoading';
import { normalizeTndAmount } from '../../../shared/money.ts';

async function fetchClientResource(resource: ClientResource) {
  const state = useStore.getState();
  const clientId = state.currentClient.id;
  const clientName = state.currentClient.name;
  if (resource === 'requests') {
    const rows = await clientApiRoutes.requests();
    if (!Array.isArray(rows)) throw new Error('The requests service returned an invalid response.');
    return rows.map((r: any) => ({ ...r, clientId, category: typeof r.category === 'string' ? r.category : r.category?.name ?? '', clientName, vehicle: { id: r.id, brand: r.vehicleMake ?? '', model: r.vehicleModel ?? '', year: r.vehicleYear ?? 0, engine: r.vehicleEngine ?? '' }, referenceNumber: r.oemReference, status: String(r.status).toLowerCase(), minBudget: normalizeTndAmount(r.minBudget), maxBudget: normalizeTndAmount(r.maxBudget), offersCount: r._count?.offers ?? 0, images: (r.images ?? []).map((image: { id: string }) => image.id) }));
  }
  if (resource === 'offers') {
    const rows = await clientApiRoutes.offers();
    if (!Array.isArray(rows)) throw new Error('The offers service returned an invalid response.');
    return rows.map((o: any) => ({ ...o, orderStatus: o.order?.status ? String(o.order.status).toLowerCase() : undefined, sellerName: o.seller?.sellerProfile?.name ?? o.seller?.profile?.name ?? 'Seller', sellerShop: o.seller?.sellerProfile?.shopName ?? o.seller?.profile?.shopName ?? 'Seller', ...mapOfferSellerTrust(o.seller?.sellerProfile), sellerAvatar: '', partBrand: o.brand ?? '', referenceNumber: o.referenceNumber ?? '', condition: String(o.condition).toLowerCase(), price: Number(o.price), deliveryCost: Number(o.deliveryFee ?? 0), deliveryTime: o.estimatedDelivery ?? '', availability: 'Available', deliveryMethod: 'delivery', images: [], expiresAt: o.expiresAt ?? '', status: String(o.status).toLowerCase(), request: o.request ? { ...o.request, status: String(o.request.status).toLowerCase(), vehicle: { brand: o.request.vehicleMake ?? '', model: o.request.vehicleModel ?? '', year: o.request.vehicleYear ?? 0, engine: o.request.vehicleEngine ?? '' } } : undefined }));
  }
  if (resource === 'orders') {
    const rows = await clientApiRoutes.orders();
    if (!Array.isArray(rows)) throw new Error('The orders service returned an invalid response.');
    return rows.map((o: any) => ({ ...o, clientId, clientName, sellerName: o.seller?.sellerProfile?.name ?? o.seller?.profile?.name ?? 'Seller', sellerShop: o.seller?.sellerProfile?.shopName ?? o.seller?.profile?.shopName ?? 'Seller', partName: o.request?.partName ?? '', partBrand: o.offer?.brand ?? '', referenceNumber: o.offer?.referenceNumber ?? '', condition: String(o.offer?.condition ?? 'EITHER').toLowerCase(), quantity: o.offer?.quantity ?? 1, price: Number(o.offer?.price ?? 0), deliveryCost: Number(o.offer?.deliveryFee ?? 0), totalAmount: Number(o.total ?? o.totalAmount), deliveryMethod: o.request?.deliveryMethod ?? 'delivery', location: o.request?.location ?? '', governorate: o.request?.governorate ?? '', status: String(o.status).toLowerCase().replace('dispatched','delivery'), timeline: (o.events ?? []).map((event: any) => { const eventStatus = String(event.toState ?? event.status); return { status: eventStatus.toLowerCase().replace('dispatched','delivery'), label: eventStatus.replaceAll('_',' '), date: event.createdAt, description: event.note, completed: true }; }) }));
  }
  if (resource === 'notifications') {
    const rows = await clientApiRoutes.notifications();
    if (!Array.isArray(rows)) throw new Error('The notifications service returned an invalid response.');
    return rows.map((n: any) => ({ ...n, isRead: !!n.readAt }));
  }
  const rows = await clientApiRoutes.conversations();
  if (!Array.isArray(rows)) throw new Error('The conversations service returned an invalid response.');
  return rows.map((c: any) => {
    const rawMessages = c.messages ?? [];
    const participants = c.participants.map((p: any) => ({ id: p.user.id, name: p.user.clientProfile?.name ?? p.user.profile?.shopName ?? p.user.profile?.name ?? 'Talel member', role: String(p.user.role).toLowerCase(), avatar: '' }));
    const contextType = (c.orderId ? 'order' : 'request') as 'order'|'request';
    const messages = rawMessages.map((m: any) => { const sender = participants.find((p: any) => p.id === m.senderId); return { id: m.id, contextType, contextId: c.orderId ?? c.requestId ?? c.id, contextLabel: c.request?.partName ?? `Order ${c.orderId ?? ''}`, senderId: m.senderId, senderName: sender?.name ?? 'Talel member', senderRole: sender?.role ?? 'seller', senderAvatar: '', content: m.body, timestamp: m.createdAt, isRead: true }; });
    return { id: c.id, contextType, contextId: c.orderId ?? c.requestId ?? c.id, contextLabel: c.request?.partName ?? `Order ${c.orderId ?? ''}`, participants, messages, lastMessage: messages.at(-1)?.content ?? '', lastMessageTime: messages.at(-1)?.timestamp ?? c.createdAt, unreadCount: 0 };
  });
}

function applyClientResource(resource: ClientResource, value: unknown) {
  if (!Array.isArray(value)) throw new Error(`The ${resource} service returned an invalid response.`);
  if (resource === 'requests') useStore.getState().hydrateClientData({ requests: value as any });
  else if (resource === 'offers') useStore.getState().hydrateClientData({ offers: value as any });
  else if (resource === 'orders') useStore.getState().hydrateClientData({ orders: value as any });
  else if (resource === 'notifications') useStore.getState().hydrateClientData({ clientNotifications: value as any });
  else useStore.getState().hydrateClientData({ conversations: value as any });
}

export const clientResourceLoader = createClientResourceLoader({
  getSession: () => {
    const state = useStore.getState();
    return { userId: state.currentClient.id, generation: state.clientSessionGeneration };
  },
  getStatus: (resource) => useStore.getState().clientDataLoadState[resource],
  setStatus: (resource, status, message) => useStore.getState().setClientResourceLoadState(resource, status, message),
  fetchResource: fetchClientResource,
  applyResource: applyClientResource,
  onAuthenticationFailure: () => { clearClientApiGetCache(); useStore.getState().logout(); },
});

export const retryClientResource = clientResourceLoader.retry;
export const getClientResourceRevision = clientResourceLoader.getRevision;
export const isClientResourceRevisionCurrent = clientResourceLoader.isRevisionCurrent;
export const markClientResourceChanged = clientResourceLoader.markChanged;
export const invalidateClientResource = clientResourceLoader.invalidate;
export const getClientSessionSnapshot = () => {
  const state = useStore.getState();
  return { userId: state.currentClient.id, generation: state.clientSessionGeneration };
};
export const isClientSessionCurrent = (snapshot: { userId: string; generation: number }) => {
  const current = getClientSessionSnapshot();
  return current.userId === snapshot.userId && current.generation === snapshot.generation;
};
