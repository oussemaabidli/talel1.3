import type { ActivityLog, Category, Client, Offer, Order, Seller, SparePartRequest, Transaction } from '../types';
import { normalizeHostRequestBudget } from '../utils/requestBudget';
import { useStore } from '../store/useStore';
const configuredApiBase = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || '/api/v1';
const apiBaseUrl = new URL(configuredApiBase, window.location.origin);
if (window.location.hostname === '127.0.0.1' && apiBaseUrl.hostname === 'localhost') {
  apiBaseUrl.hostname = '127.0.0.1';
}
export const API_BASE = apiBaseUrl.toString().replace(/\/$/, '');

export class HostApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export type HostStepUpScope = 'ACCOUNT_STATUS' | 'SELLER_DECISION' | 'ACCOUNT_CLOSURE' | 'ACCOUNT_APPEAL' | 'PHONE_RECOVERY';
export type HostStepUpProof = { code: string; challengeId: string };
type HostStepUpHandler = (scope: HostStepUpScope, issueChallenge: (password: string) => Promise<string>) => Promise<HostStepUpProof>;
let hostStepUpHandler: HostStepUpHandler | null = null;

export function registerHostStepUpHandler(handler: HostStepUpHandler) {
  hostStepUpHandler = handler;
  return () => { if (hostStepUpHandler === handler) hostStepUpHandler = null; };
}

async function issueHostStepUpChallenge(scope: HostStepUpScope, password: string) {
  const response = await fetch(`${API_BASE}/account/step-up/challenge`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'HOST_ADMIN', scope, password }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new HostApiError(body?.error?.message ?? 'Host verification could not be started.', response.status);
  const challengeId = body?.data?.challengeId;
  if (typeof challengeId !== 'string' || !challengeId) throw new HostApiError('Host verification could not be started.', 502);
  return challengeId;
}

async function satisfyHostStepUp(scope: HostStepUpScope): Promise<HostStepUpProof> {
  if (!hostStepUpHandler) throw new HostApiError('Host verification is unavailable. Reload the Admin workspace and try again.', 428);
  return hostStepUpHandler(scope, (password) => issueHostStepUpChallenge(scope, password));
}

export async function hostApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${API_BASE}${path}`, { ...init, credentials: 'include', headers });
  if (response.status === 204) return undefined as T;
  let body = await response.json().catch(() => null);
  if (response.status === 428 && body?.error?.code === 'STEP_UP_REQUIRED' && isHostStepUpScope(body.error.scope)) {
    const proof = await satisfyHostStepUp(body.error.scope);
    headers.set('X-Talel-Step-Up-Challenge', proof.challengeId);
    headers.set('X-Talel-Step-Up-Code', proof.code);
    const retried = await fetch(`${API_BASE}${path}`, { ...init, credentials: 'include', headers });
    if (retried.status === 204) return undefined as T;
    body = await retried.json().catch(() => null);
    if (!retried.ok) throw new HostApiError(body?.error?.message ?? 'Host API request failed.', retried.status);
    return body?.data as T;
  }
  if (!response.ok) throw new HostApiError(body?.error?.message ?? 'Host API request failed.', response.status);
  return body?.data as T;
}

function isHostStepUpScope(value: unknown): value is HostStepUpScope {
  return value === 'ACCOUNT_STATUS' || value === 'SELLER_DECISION' || value === 'ACCOUNT_CLOSURE' || value === 'ACCOUNT_APPEAL' || value === 'PHONE_RECOVERY';
}

export async function hydrateHostStore() {
  const [rawUsers, rawSellers, rawRequests, rawOffers, rawOrders, rawTransactions, categories, rawActivity] = await Promise.all([
    hostApi<any[]>('/host/users?role=CLIENT'), hostApi<any[]>('/host/sellers'), hostApi<any[]>('/host/requests'),
    hostApi<any[]>('/host/offers'), hostApi<any[]>('/host/orders'), hostApi<any>('/host/transactions?page=1&limit=50'),
    hostApi<Category[]>('/host/categories'), hostApi<any[]>('/host/activity'),
  ]);
  const clients = rawUsers.map((u): Client => ({ id: u.id, name: u.clientProfile?.name ?? u.email, email: u.email, phone: u.clientProfile?.phone ?? u.phone ?? '', avatar: '', role: 'client', isVerified: false, isActive: u.isActive, createdAt: u.createdAt, lastActive: u.createdAt, address: u.clientProfile?.address ?? '', city: u.clientProfile?.city ?? '', savedVehicles: Array.isArray(u.clientProfile?.vehicles) ? u.clientProfile.vehicles : [], totalRequests: 0, totalOrders: u._count.orders }));
  const sellers = rawSellers.map((u): Seller => ({ id: u.id, name: u.profile?.name ?? u.email, email: u.email, phone: u.phone ?? '', avatar: '', role: 'seller', verificationStatus: u.profile?.verificationStatus ?? 'not_submitted', isVerified: u.profile?.verificationStatus === 'approved' || u.profile?.verificationStatus === 'verified', isActive: u.isActive, createdAt: u.createdAt, lastActive: u.createdAt, shopName: u.profile?.shopName ?? u.email, shopDescription: u.profile?.description ?? '', shopLogo: '', address: u.profile?.address ?? '', city: u.profile?.city ?? '', rating: 0, totalReviews: 0, totalSales: u._count.orders, revenue: Number(u.completedRevenueTnd ?? 0), responseRate: 0, responseTime: '', specialties: u.profile?.specialties ?? [], joinedAt: u.createdAt }));
  const requests = rawRequests.map((r): SparePartRequest => ({ id: r.id, clientId: r.clientId ?? '', clientName: r.clientId ?? 'Unknown buyer', vehicle: { id: '', brand: r.vehicleMake ?? '', model: r.vehicleModel ?? '', year: r.vehicleYear ?? 0, engine: '' }, category: r.category, partName: r.partName, referenceNumber: r.oemReference ?? '', quantity: r.quantity, condition: r.condition.toLowerCase(), description: r.description, images: [], ...normalizeHostRequestBudget(r), deliveryMethod: r.deliveryMethod ?? 'delivery', location: r.location ?? '', status: r.status.toLowerCase(), offersCount: r._count.offers, createdAt: r.createdAt, updatedAt: r.updatedAt } as SparePartRequest));
  const offers = rawOffers.map((o): Offer => ({ id: o.id, requestId: o.requestId, sellerId: o.sellerId, sellerName: o.seller.profile?.name ?? o.seller.email, sellerShop: o.seller.profile?.shopName ?? o.seller.email, sellerRating: 0, sellerReviews: 0, sellerVerified: o.seller.profile?.verificationStatus === 'approved' || o.seller.profile?.verificationStatus === 'verified', sellerAvatar: '', partName: o.partName, partBrand: o.brand, referenceNumber: o.referenceNumber, condition: o.condition.toLowerCase(), price: Number(o.price), quantity: o.quantity, availability: '', warranty: o.warranty, deliveryMethod: 'delivery', deliveryCost: Number(o.deliveryFee), deliveryTime: o.estimatedDelivery, description: o.description, images: [], status: o.status.toLowerCase(), createdAt: o.createdAt, expiresAt: '' }));
  const orders = rawOrders.map((o): Order => ({ id: o.id, requestId: o.requestId, offerId: o.offerId, clientId: o.request.clientId ?? '', clientName: o.request.clientId ?? 'Unknown buyer', sellerId: o.sellerId, sellerName: o.seller.sellerProfile?.name ?? o.seller.email, sellerShop: o.seller.sellerProfile?.shopName ?? o.seller.email, partName: o.offer.partName, partBrand: o.offer.brand, referenceNumber: o.offer.referenceNumber, condition: o.offer.condition.toLowerCase(), quantity: o.offer.quantity, price: Number(o.offer.price), deliveryCost: Number(o.offer.deliveryFee), totalAmount: Number(o.totalAmount), deliveryMethod: o.request.deliveryMethod ?? 'delivery', location: o.request.location ?? '', status: o.status === 'DISPATCHED' ? 'delivery' : o.status.toLowerCase(), timeline: o.events.map((e: any) => { const status = e.toState ?? e.status; return { status: status === 'DISPATCHED' ? 'delivery' : status.toLowerCase(), label: status, date: e.createdAt, completed: true }; }), createdAt: o.createdAt, updatedAt: o.updatedAt } as Order));
  const transactions = rawTransactions.items.map((t: any): Transaction => ({ id: t.id, orderId: t.orderId, clientId: t.clientId ?? '', clientName: t.clientName, sellerId: t.sellerId, sellerName: t.sellerName, amount: Number(t.amountTnd), platformFee: 0, sellerAmount: Number(t.amountTnd), status: t.status.toLowerCase() as Transaction['status'], createdAt: t.createdAt }));
  const activityLogs = rawActivity.map((a): ActivityLog => ({ id: a.id, userId: a.actorId ?? 'system', userName: a.actor?.email ?? 'System', userRole: 'host', action: a.action, details: `${a.entityType} ${a.entityId}`, timestamp: a.createdAt }));
  useStore.setState({ clients, sellers, requests, offers, orders, transactions, categories, activityLogs, transactionPagination: rawTransactions.pagination, transactionTotals: rawTransactions.totals });
}

export async function loadHostTransactions(page: number, status = 'all') {
  const statusParam = status === 'all' ? '' : `&status=${encodeURIComponent(status.toUpperCase())}`;
  const result = await hostApi<any>(`/host/transactions?page=${page}&limit=50${statusParam}`);
  const transactions = result.items.map((t: any): Transaction => ({ id: t.id, orderId: t.orderId, clientId: t.clientId ?? '', clientName: t.clientName, sellerId: t.sellerId, sellerName: t.sellerName, amount: Number(t.amountTnd), platformFee: 0, sellerAmount: Number(t.amountTnd), status: t.status.toLowerCase() as Transaction['status'], createdAt: t.createdAt }));
  useStore.setState({ transactions, transactionPagination: result.pagination, transactionTotals: result.totals });
}

export async function hostLogin(email: string, password: string) {
  return hostApi<{ user: { id: string; email: string; role: 'HOST' } }>('/host/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
}

export type SupportConversation = {
  id: string; createdAt: string; supportClient: { id: string; email: string; clientProfile: { name: string } | null } | null;
  messages: Array<{ createdAt: string; sender: { role: 'CLIENT' | 'HOST' } }>;
};
export type SupportMessage = { id: string; conversationId: string; senderId: string; body: string; createdAt: string; sender: { id: string; email: string; role: 'CLIENT' | 'HOST'; clientProfile?: { name: string } | null } };
export const listSupportConversations = () => hostApi<SupportConversation[]>('/host/support/conversations');
export const listSupportMessages = (id: string) => hostApi<SupportMessage[]>(`/host/support/conversations/${encodeURIComponent(id)}/messages`);
export const replyToSupportConversation = (id: string, body: string) => hostApi<SupportMessage>(`/host/support/conversations/${encodeURIComponent(id)}/messages`, { method: 'POST', body: JSON.stringify({ body }) });

export type HostSellerDocument = {
  id: string; kind: string; originalName: string; mimeType: string; size: number;
  status: 'pending' | 'approved' | 'rejected'; rejectionReason: string | null;
  submittedAt: string; reviewedAt: string | null; reviewer?: { email: string } | null;
};

type HostDocumentReviewResult = {
  id: string; sellerId: string; kind: string; status: 'approved' | 'rejected'; rejectionReason: string | null; reviewedAt: string | null;
};

export type HostRegistration = {
  id: string;
  email: string;
  phone: string | null;
  role: 'CLIENT' | 'SELLER';
  isActive: boolean;
  createdAt: string;
  clientProfile: null | { name: string; phone: string | null; address: string | null; city: string | null; vehicles: unknown };
  profile: null | {
    name: string; shopName: string; legalName: string | null; commercialName: string | null; legalForm: string | null;
    rneNumber: string | null; taxIdentifier: string | null; address: string | null; city: string | null; governorate: string | null;
    postalCode: string | null; businessPhone: string | null; businessEmail: string | null; website: string | null;
    categories: string[]; productsSold: string | null; salesType: string | null; locationType: string | null;
    experienceYears: number | null; businessHours: string | null; supportedMakes: string[]; specialties: string[];
    paymentTerms: string[]; description: string; verificationStatus: string; verificationRejectionReason: string | null;
  };
};

export async function getHostRegistration(userId: string) {
  return hostApi<HostRegistration>(`/host/users/${encodeURIComponent(userId)}/registration`);
}

export async function listSellerDocuments(sellerId: string) {
  const documents = await hostApi<HostSellerDocument[]>(`/host/sellers/${encodeURIComponent(sellerId)}/documents`);
  const kindAliases: Record<string, string> = {
    RNE_DOC: 'rneDoc',
    TAX_DOC: 'taxDoc',
    ADDRESS_DOC: 'addressDoc',
    AUTHORIZATION_DOC: 'authorizationDoc',
  };
  return documents.map((document) => ({ ...document, kind: kindAliases[document.kind] ?? document.kind }));
}

export async function reviewSellerDocument(sellerId: string, documentId: string, status: 'approved' | 'rejected', rejectionReason?: string) {
  return hostApi<HostDocumentReviewResult>(
    `/host/sellers/${encodeURIComponent(sellerId)}/documents/${encodeURIComponent(documentId)}/review`,
    { method: 'PATCH', body: JSON.stringify({ status, ...(rejectionReason ? { rejectionReason } : {}) }) },
  );
}

export async function downloadSellerDocument(sellerId: string, documentId: string) {
  const response = await fetch(`${API_BASE}/host/sellers/${encodeURIComponent(sellerId)}/documents/${encodeURIComponent(documentId)}/file`, { credentials: 'include' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new HostApiError(body?.error?.message ?? 'Unable to download document.', response.status);
  }
  return response.blob();
}
