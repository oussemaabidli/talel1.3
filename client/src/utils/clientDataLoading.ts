export type ClientResource = 'requests' | 'offers' | 'orders' | 'notifications';
export type ClientResourceStatus = 'idle' | 'loading' | 'ready' | 'error';

export const isClientResourcePending = (status: ClientResourceStatus) => status === 'idle' || status === 'loading';

export function clientResourcesForPath(pathname: string): ClientResource[] {
  if (pathname === '/client/search' || pathname === '/client/search/') return ['requests', 'offers', 'orders', 'notifications'];
  if (pathname === '/client/dashboard') return ['requests', 'offers', 'orders', 'notifications'];
  if (pathname === '/client/requests/new') return ['requests'];
  if (/^\/client\/requests\/[^/]+\/?$/.test(pathname)) return ['requests', 'offers'];
  if (pathname === '/client/requests' || pathname === '/client/requests/') return ['requests'];
  if (pathname === '/client/profile' || pathname === '/client/profile/') return ['requests', 'orders'];
  if (/^\/client\/offers\/[^/]+\/?$/.test(pathname)) return ['requests', 'offers'];
  if (pathname === '/client/offers' || pathname === '/client/offers/') return ['requests', 'offers'];
  if (/^\/client\/orders\/[^/]+\/?$/.test(pathname)) return ['orders'];
  if (pathname === '/client/orders' || pathname === '/client/orders/') return ['orders'];
  if (pathname === '/client/notifications') return ['notifications'];
  return [];
}

interface ResourceLoaderDependencies {
  getSession: () => { userId: string; generation: number };
  getStatus: (resource: ClientResource) => ClientResourceStatus;
  setStatus: (resource: ClientResource, status: ClientResourceStatus, message?: string) => void;
  fetchResource: (resource: ClientResource) => Promise<unknown>;
  applyResource: (resource: ClientResource, value: unknown) => void;
  onAuthenticationFailure: () => void;
}

export function createClientResourceLoader(dependencies: ResourceLoaderDependencies) {
  const inFlight = new Map<string, Promise<void>>();
  const revisions = new Map<string, number>();

  const sessionKeyFor = (resource: ClientResource) => {
    const session = dependencies.getSession();
    return `${session.userId}:${session.generation}:${resource}`;
  };
  const getRevision = (resource: ClientResource) => revisions.get(sessionKeyFor(resource)) ?? 0;
  const isRevisionCurrent = (resource: ClientResource, revision: number) => getRevision(resource) === revision;
  const advanceRevision = (resource: ClientResource) => {
    const key = sessionKeyFor(resource);
    revisions.set(key, (revisions.get(key) ?? 0) + 1);
    return resource;
  };
  const markChanged = (resource: ClientResource) => {
    advanceRevision(resource);
    // Mutation handlers update local state from the successful server response.
    dependencies.setStatus(resource, 'ready');
  };
  const invalidate = (resource: ClientResource) => {
    advanceRevision(resource);
    dependencies.setStatus(resource, 'idle');
  };

  const load = (resource: ClientResource, retry = false): Promise<void> => {
    const session = dependencies.getSession();
    if (!session.userId) return Promise.resolve();

    const sessionKey = `${session.userId}:${session.generation}:${resource}`;
    const revision = revisions.get(sessionKey) ?? 0;
    const key = `${sessionKey}:${revision}`;
    const existing = inFlight.get(key);
    if (existing) return existing;

    const status = dependencies.getStatus(resource);
    if (!retry && (status === 'ready' || status === 'error')) return Promise.resolve();

    dependencies.setStatus(resource, 'loading');
    const isCurrentSession = () => {
      const current = dependencies.getSession();
      return current.userId === session.userId && current.generation === session.generation;
    };

    const promise = (async () => {
      try {
        const value = await dependencies.fetchResource(resource);
        if (isCurrentSession() && isRevisionCurrent(resource, revision)) {
          dependencies.applyResource(resource, value);
          dependencies.setStatus(resource, 'ready');
        }
      } catch (error) {
        if (!isCurrentSession()) return;
        if ((error as { status?: number })?.status === 401) {
          dependencies.onAuthenticationFailure();
          return;
        }
        const resourceLabel = { requests: 'les demandes', offers: 'les offres', orders: 'les commandes', notifications: 'les notifications' }[resource];
        const rawMessage = error instanceof Error && error.message ? error.message : '';
        const message = /unexpected error occurred|failed to fetch|networkerror|load failed/i.test(rawMessage)
          ? `Impossible de charger ${resourceLabel}. Le service est peut-être indisponible. Vérifiez votre connexion et réessayez.`
          : rawMessage || `Impossible de charger ${resourceLabel}. Vérifiez votre connexion et réessayez.`;
        dependencies.setStatus(resource, 'error', message);
      } finally {
        inFlight.delete(key);
      }
    })();

    inFlight.set(key, promise);
    return promise;
  };

  return { load, retry: (resource: ClientResource) => load(resource, true), getRevision, isRevisionCurrent, markChanged, invalidate };
}
