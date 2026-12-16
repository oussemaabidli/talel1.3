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
    return rows.map((r: any) => ({ ...r, clientId, category: typeof r.category === 'string' ? r.category : r.category?.name ?? '', clientName, vehicle: { id: r.id, brand: r.vehicleMake ?? '', model: r.vehicleModel ?? '', year: r.vehicleYear ?? 0, engine: r.vehicleEngine ?? '', vin: r.vin ?? '' }, referenceNumber: r.oemReference, status: String(r.status).toLowerCase(), minBudget: normalizeTndAmount(r.minBudget), maxBudget: normalizeTndAmount(r.maxBudget), offersCount: r._count?.offers ?? 0, requestImages: (r.images ?? []).map((image: { id: string; kind?: 'PART_PHOTO' | 'REGISTRATION_PHOTO'; originalName?: string }) => ({ id: image.id, kind: image.kind ?? 'PART_PHOTO', originalName: image.originalName ?? 'Request image' })), images: (r.images ?? []).map((image: { id: string }) => image.id) }));
  }
  if (resource === 'offers') {
    const rows = await clientApiRoutes.offers();
    if (!Array.isArray(rows)) throw new Error('The offers service returned an invalid response.');
    return rows.map((o: any) => ({ ...o, sellerName: o.seller?.sellerProfile?.name ?? o.seller?.profile?.name ?? 'Seller', sellerShop: o.seller?.sellerProfile?.shopName ?? o.seller?.profile?.shopName ?? 'Seller', ...mapOfferSellerTrust(o.seller?.sellerProfile), sellerAvatar: '', partBrand: o.brand ?? '', referenceNumber: o.referenceNumber ?? '', condition: String(o.condition).toLowerCase(), price: Number(o.price), deliveryCost: Number(o.deliveryFee ?? 0), deliveryTime: o.estimatedDelivery ?? '', availability: 'Available', deliveryMethod: 'delivery', images: [], expiresAt: o.expiresAt ?? '', status: String(o.status).toLowerCase(), request: o.request ? { ...o.request, status: String(o.request.status).toLowerCase(), vehicle: { brand: o.request.vehicleMake ?? '', model: o.request.vehicleModel ?? '', year: o.request.vehicleYear ?? 0, engine: o.request.vehicleEngine ?? '' } } : undefined }));
  }
  if (resource === 'orders') {
    const rows = await clientApiRoutes.orders();
    if (!Array.isArray(rows)) throw new Error('The orders service returned an invalid response.');
    return rows.map((o: any) => ({ ...o, clientId, clientName, sellerName: o.seller?.sellerProfile?.name ?? o.seller?.profile?.name ?? 'Seller', sellerShop: o.seller?.sellerProfile?.shopName ?? o.seller?.profile?.shopName ?? 'Seller', partName: o.request?.partName ?? '', partBrand: o.offer?.brand ?? '', referenceNumber: o.offer?.referenceNumber ?? '', condition: String(o.offer?.condition ?? 'EITHER').toLowerCase(), quantity: o.offer?.quantity ?? 1, price: Number(o.offer?.price ?? 0), deliveryCost: Number(o.offer?.deliveryFee ?? 0), totalAmount: Number(o.total ?? o.totalAmount), deliveryMethod: o.request?.deliveryMethod ?? 'delivery', location: o.request?.location ?? '', deliveryPhone: o.request?.deliveryPhone ?? '', governorate: o.request?.governorate?.name ?? '' }));
  }
  if (resource === 'notifications') {
    const rows = await clientApiRoutes.notifications();
    if (!Array.isArray(rows)) throw new Error('The notifications service returned an invalid response.');
    return rows.map((n: any) => ({ ...n, isRead: !!n.readAt }));
  }
  throw new Error(`Unsupported Client resource: ${resource}`);
}

function applyClientResource(resource: ClientResource, value: unknown) {
  if (!Array.isArray(value)) throw new Error(`The ${resource} service returned an invalid response.`);
  if (resource === 'requests') useStore.getState().hydrateClientData({ requests: value as any });
  else if (resource === 'offers') useStore.getState().hydrateClientData({ offers: value as any });
  else if (resource === 'orders') useStore.getState().hydrateClientData({ orders: value as any });
  else if (resource === 'notifications') useStore.getState().hydrateClientData({ clientNotifications: value as any });
  else throw new Error(`Unsupported Client resource: ${resource}`);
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
