import { frenchApiMessage } from './frenchMessages.ts';
export type TalelApplication = 'CLIENT' | 'SELLER' | 'ADMIN';
export type TalelActivityEndpoint = '/sessions/activity' | '/central/activity';

type PendingAuthorization = { state: string; nonce: string; verifier: string; clientId: TalelApplication; redirectUri: string };

function randomUrlSafe(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

const pendingKey = (clientId: TalelApplication) => `talel.sso.pending.${clientId}`;
const callbackFlights = new Map<TalelApplication, Promise<void>>();

export function talelSsoCallbackPath(basePath = '/'): string {
  const normalizedBase = `/${basePath.split('/').filter(Boolean).join('/')}${basePath.split('/').filter(Boolean).length ? '/' : ''}`;
  return `${normalizedBase}sso/callback`;
}

export function installTalelActivityHeartbeat(apiBase: string, endpoint: TalelActivityEndpoint, minimumIntervalMs = 60_000): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const base = new URL(apiBase, window.location.origin);
  if (base.origin !== window.location.origin || !Number.isFinite(minimumIntervalMs) || minimumIntervalMs < 1_000) return () => undefined;
  const target = new URL(`${base.pathname.replace(/\/$/, '')}${endpoint}`, base.origin).toString();
  let lastSentAt = 0;
  let inFlight = false;
  const onActivity = (event: Event) => {
    if (!event.isTrusted) return;
    const now = Date.now();
    if (inFlight || now - lastSentAt < minimumIntervalMs) return;
    lastSentAt = now;
    inFlight = true;
    void fetch(target, {
      method: 'POST', credentials: 'include', cache: 'no-store',
      headers: { 'X-Talel-Activity': '1' },
    }).catch(() => undefined).finally(() => { inFlight = false; });
  };
  const options: AddEventListenerOptions = { passive: true };
  const events = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
  events.forEach((name) => window.addEventListener(name, onActivity, options));
  return () => events.forEach((name) => window.removeEventListener(name, onActivity, options));
}

export function centralAuthApiBase(authBase: string): string {
  return new URL('/api/v1', new URL(authBase, window.location.origin)).toString().replace(/\/$/, '');
}

export async function signOutEverywhere(apiBase: string, application?: TalelApplication, centralApiBase?: string): Promise<void> {
  const apiBases = [...new Set([apiBase, centralApiBase ?? ''].map((base) => {
    const trimmed = base.trim();
    if (!trimmed) return '';
    return typeof window === 'undefined'
      ? trimmed.replace(/\/+$/, '')
      : new URL(trimmed, window.location.origin).toString().replace(/\/+$/, '');
  }).filter(Boolean))];
  if (!apiBases.length) throw new Error('Impossible de terminer la déconnexion de Talel.');
  const workspaceQuery = application ? `?application=${encodeURIComponent(application)}` : '';
  let logoutFailed = false;
  for (const base of apiBases) {
    try {
      const response = await fetch(`${base}/sso/logout${workspaceQuery}`, {
        method: 'POST', credentials: 'include', cache: 'no-store',
      });
      if (!response.ok) logoutFailed = true;
    } catch { logoutFailed = true; }
  }
  if (logoutFailed) throw new Error('Impossible de terminer la déconnexion de Talel.');
}

export async function beginTalelSso(clientId: TalelApplication, authBase: string, options: { mode?: 'login' | 'register'; role?: 'CLIENT' | 'SELLER' } = {}, appBasePath = '/'): Promise<void> {
  const state = randomUrlSafe();
  const nonce = randomUrlSafe();
  const verifier = randomUrlSafe();
  const redirectUri = `${window.location.origin}${talelSsoCallbackPath(appBasePath)}`;
  const challenge = await pkceChallenge(verifier);
  const pending: PendingAuthorization = { state, nonce, verifier, clientId, redirectUri };
  sessionStorage.setItem(pendingKey(clientId), JSON.stringify(pending));
  const authApiBase = centralAuthApiBase(authBase);
  const authorize = new URL(`${authApiBase}/sso/authorize`);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('client_id', clientId);
  authorize.searchParams.set('redirect_uri', redirectUri);
  authorize.searchParams.set('code_challenge', challenge);
  authorize.searchParams.set('code_challenge_method', 'S256');
  authorize.searchParams.set('state', state);
  authorize.searchParams.set('nonce', nonce);
  const authUrl = new URL(authBase, window.location.origin);
  authUrl.searchParams.set('continue', authorize.toString());
  if (options.mode === 'register') authUrl.searchParams.set('mode', 'register');
  if (options.role) authUrl.searchParams.set('role', options.role);
  window.location.assign(authUrl.toString());
}

export function completeTalelSso(clientId: TalelApplication, apiBase: string): Promise<void> {
  const existing = callbackFlights.get(clientId);
  if (existing) return existing;
  const flight = completeTalelSsoOnce(clientId, apiBase);
  callbackFlights.set(clientId, flight);
  return flight;
}

async function completeTalelSsoOnce(clientId: TalelApplication, apiBase: string): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const stored = sessionStorage.getItem(pendingKey(clientId));
  let pending: PendingAuthorization | null = null;
  try { pending = stored ? JSON.parse(stored) as PendingAuthorization : null; } catch { pending = null; }
  if (!code || !returnedState || !pending || pending.clientId !== clientId || pending.state !== returnedState) throw new Error('Impossible de vérifier la réponse de connexion. Recommencez.');
  const response = await fetch(`${apiBase.replace(/\/$/, '')}/sso/token`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, redirect_uri: pending.redirectUri, code, code_verifier: pending.verifier, state: pending.state, nonce: pending.nonce }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(frenchApiMessage(body?.error?.message, 'Impossible de terminer la connexion.'));
  sessionStorage.removeItem(pendingKey(clientId));
}

export function centralAuthUrl(authBase: string, options: { mode?: 'login' | 'register'; role?: 'CLIENT' | 'SELLER'; continueTo?: string } = {}): string {
  const url = new URL(authBase, window.location.origin);
  if (options.mode && options.mode !== 'login') url.searchParams.set('mode', options.mode);
  if (options.role) url.searchParams.set('role', options.role);
  if (options.continueTo) url.searchParams.set('continue', options.continueTo);
  else url.searchParams.delete('continue');
  return url.toString();
}
