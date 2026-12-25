import { createRequestCache } from './requestCache';
import { resolveClientApiBase } from './apiBase';
import type { TndAmount } from '../../../shared/money.ts';
import type { Vehicle } from '../types';
import { CLIENT_API_CONNECTION_ERROR, clientApiErrorMessage } from '../utils/clientApiErrors';

export const CLIENT_API_BASE = resolveClientApiBase(
  import.meta.env.VITE_API_BASE_URL ?? import.meta.env.VITE_API_URL,
  window.location.hostname,
);

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) { super(message); this.status = status; this.code = code; }
}

// Scope request deduplication to a session so a new account cannot reuse an old account's response.
const activeGetRequests = createRequestCache();
export const clearClientApiGetCache = () => activeGetRequests.clear();

async function fetchClientResponse(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (cause) {
    if (cause && typeof cause === 'object' && 'name' in cause && cause.name === 'AbortError') throw cause;
    throw new ApiError(CLIENT_API_CONNECTION_ERROR, 0, 'NETWORK_ERROR');
  }
}

export async function clientApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();

  const execute = async () => {
    const response = await fetchClientResponse(`${CLIENT_API_BASE}${path}`, {
      ...options,
      credentials: 'include',
      headers: { ...(options.body && !(options.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    });
    if (response.status === 204) return undefined as T;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ApiError(clientApiErrorMessage(payload, response.status, 'La demande a échoué. Réessayez.'), response.status, payload?.error?.code);
    }
    return payload.data as T;
  };

  return method === 'GET' ? activeGetRequests.run(path, execute) : execute();
}

export async function clientApiBlob(path: string): Promise<Blob> {
  const response = await fetchClientResponse(`${CLIENT_API_BASE}${path}`, { credentials: 'include' });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(clientApiErrorMessage(payload, response.status, 'Impossible de charger la photo.'), response.status, payload?.error?.code);
  }
  return response.blob();
}

function mapClientVehicle(raw: Record<string, unknown>): Vehicle {
  return {
    id: String(raw.id ?? ''),
    brand: String(raw.brand ?? raw.make ?? ''),
    model: String(raw.model ?? ''),
    year: Number(raw.year ?? 0),
    engine: String(raw.engine ?? ''),
    vin: String(raw.vin ?? ''),
  };
}

function mapClientProfile<T extends Record<string, any>>(profile: T): T {
  return { ...profile, vehicles: Array.isArray(profile.vehicles) ? profile.vehicles.map((vehicle: Record<string, unknown>) => mapClientVehicle(vehicle)) : [] };
}

function clientProfilePayload(input: Record<string, any>) {
  return {
    ...input,
    ...(Array.isArray(input.vehicles) ? {
      vehicles: input.vehicles.map((vehicle: Record<string, any>) => ({
        make: String(vehicle.make ?? vehicle.brand ?? '').trim(),
        model: String(vehicle.model ?? '').trim(),
        year: Number.isInteger(Number(vehicle.year)) && Number(vehicle.year) > 0 ? Number(vehicle.year) : null,
        engine: String(vehicle.engine ?? '').trim() || null,
        vin: String(vehicle.vin ?? '').trim().toUpperCase() || null,
      })),
    } : {}),
  };
}

export const clientAuth = {
  me: async () => {
    const result = await clientApi<any>('/client/auth/me');
    return result?.user?.clientProfile ? { ...result, user: { ...result.user, clientProfile: mapClientProfile(result.user.clientProfile) } } : result;
  },
  login: (email: string, password: string) => clientApi<any>('/client/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: (input: { email: string; password: string; name: string; phone?: string }) => clientApi<any>('/client/auth/register', { method: 'POST', body: JSON.stringify(input) }),
  logout: () => clientApi<void>('/client/auth/logout', { method: 'POST' }),
};
export const clientApiRoutes = {
  requests: () => clientApi<any[]>('/client/requests'),
  request: (id: string) => clientApi<any>(`/client/requests/${encodeURIComponent(id)}`),
  getClientProfile: async () => mapClientProfile(await clientApi<any>('/client/profile')),
  createRequest: (input: Record<string, unknown> & { vin: string; deliveryPhone: string; minBudget: TndAmount; maxBudget: TndAmount }, idempotencyKey: string) => clientApi<any>('/client/requests', { method: 'POST', body: JSON.stringify(input), headers: { 'Idempotency-Key': idempotencyKey } }),
  uploadRequestPhoto: (file: File, kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO' = 'PART_PHOTO') => clientApi<{ id: string; originalName: string; mimeType: string; size: number; kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO' }>('/client/request-photos', { method: 'POST', body: file, headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name), 'X-Request-Image-Kind': kind } }),
  deleteRequestPhoto: (id: string) => clientApi<void>(`/client/request-photos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  requestPhoto: (requestId: string, imageId: string) => clientApiBlob(`/client/requests/${encodeURIComponent(requestId)}/images/${encodeURIComponent(imageId)}`),
  editRequest: (id: string, input: Record<string, unknown> & Partial<{ minBudget: TndAmount; maxBudget: TndAmount }>) => clientApi<any>(`/client/requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  cancelRequest: (id: string, reason?: string) => clientApi<any>(`/client/requests/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
  offers: () => clientApi<any[]>('/client/offers'),
  acceptOffer: (id: string) => clientApi<any>(`/client/offers/${encodeURIComponent(id)}/accept`, { method: 'POST' }),
  rejectOffer: (id: string) => clientApi<any>(`/client/offers/${encodeURIComponent(id)}/reject`, { method: 'POST' }),
  orders: async () => (await clientApi<{ items: any[] }>('/client/orders')).items,
  order: (id: string) => clientApi<any>(`/client/orders/${encodeURIComponent(id)}`),
  profile: async (input: Record<string, any>) => mapClientProfile(await clientApi<any>('/client/profile', { method: 'PATCH', body: JSON.stringify(clientProfilePayload(input)) })),
  categories: () => clientApi<Array<{id: string; name: string; description: string; icon: string}>>('/client/categories'),
  governorates: () => clientApi<string[]>('/client/governorates'),
  startSupportConversation: () => clientApi<{ id: string; type: 'SUPPORT'; createdAt: string }>('/client/support/conversation', { method: 'POST' }),
  supportConversation: () => clientApi<{ id: string; type: 'SUPPORT'; createdAt: string } | null>('/client/support/conversation'),
  supportMessages: () => clientApi<any[]>('/client/support/conversation/messages'),
  sendSupportMessage: (body: string) => clientApi<any>('/client/support/conversation/messages', { method: 'POST', body: JSON.stringify({ body }) }),
  notifications: () => clientApi<any[]>('/client/notifications'),
  markRead: (id: string) => clientApi<void>(`/client/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  markAllRead: () => clientApi<any>('/client/notifications/read-all', { method: 'PATCH' }),
  requestAccountStepUp: (action: 'PASSWORD_CHANGE' | 'ACCOUNT_CLOSURE', password: string) => clientApi<{ challengeId: string }>('/account/step-up/challenge', { method: 'POST', body: JSON.stringify({ action, password }) }),
  changeAccountPassword: (input: { challengeId: string; code: string; currentPassword: string; newPassword: string }) => clientApi<{ changed: boolean; message: string }>('/account/password/change', { method: 'POST', body: JSON.stringify(input) }),
  requestAccountClosure: (input: { challengeId: string; code: string; password: string }) => clientApi<{ status: string; blockers?: Array<{ type: string; id: string; status?: string }>; message?: string }>('/account/closure/request', { method: 'POST', body: JSON.stringify(input) }),
};
