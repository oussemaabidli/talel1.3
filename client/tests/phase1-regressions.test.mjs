import assert from 'node:assert/strict';
import test from 'node:test';
import { clearedClientState, clientPersistenceOptions } from '../src/store/privacy.ts';
import { mapOfferSellerTrust } from '../src/utils/offerSellerTrust.ts';
import { clientNotificationDestination } from '../src/utils/notificationDestination.ts';
import { finishClientLogout } from '../src/utils/sessionLogout.ts';
import { clientResourcesForPath, createClientResourceLoader } from '../src/utils/clientDataLoading.ts';
import { restoreClientSession } from '../src/utils/sessionRecovery.ts';
import { createRequestCache } from '../src/api/requestCache.ts';
import { mergeMessages } from '../src/utils/messageMerge.ts';
import { createMutationGate } from '../src/utils/mutationGate.ts';

test('logout reset clears private records and migration/persistence discard previous accounts', () => {
  const reset = clearedClientState();
  assert.equal(reset.isAuthenticated, false);
  assert.equal(reset.currentClient.id, '');
  assert.deepEqual(reset.currentClient.savedVehicles, []);
  for (const key of ['requests', 'offers', 'orders', 'transactions', 'conversations', 'clientNotifications', 'sellerNotifications', 'activityLogs']) {
    assert.deepEqual(reset[key], [], `${key} should be cleared`);
  }
  assert.deepEqual(clientPersistenceOptions.migrate({ isAuthenticated: true, conversations: [{ id: 'old' }] }, 0), {});
  assert.deepEqual(clientPersistenceOptions.partialize({ isAuthenticated: true, currentClient: { id: 'old' } }), {});
});

test('local logout completes and warns when server logout fails', async () => {
  const events = [];
  await finishClientLogout(
    async () => { throw new Error('network unavailable'); },
    () => events.push('clear'),
    () => events.push('navigate'),
    (message) => events.push(message),
  );
  assert.deepEqual(events, [
    'clear',
    'navigate',
    'You were signed out of this app, but Talel could not confirm your central session ended.',
  ]);
});

test('offer trust mapping follows the backend sellerProfile and omits unsupported ratings', () => {
  assert.deepEqual(mapOfferSellerTrust({ verificationStatus: 'VERIFIED' }), { sellerVerified: true });
  assert.deepEqual(mapOfferSellerTrust({ verificationStatus: 'PENDING' }), { sellerVerified: false });
  assert.deepEqual(mapOfferSellerTrust(undefined), { sellerVerified: false });
  assert.equal('sellerRating' in mapOfferSellerTrust({ verificationStatus: 'VERIFIED' }), false);
  assert.equal('sellerReviews' in mapOfferSellerTrust({ verificationStatus: 'VERIFIED' }), false);
});

test('Client notification links resolve to registered routes and preserve unrelated destinations', () => {
  assert.equal(clientNotificationDestination('/conversations/convo_123'), '/client/messages?conversationId=convo_123');
  assert.equal(clientNotificationDestination('/orders/order_123'), '/client/orders/order_123');
  assert.equal(clientNotificationDestination('/client/support'), '/client/support');
  assert.equal(clientNotificationDestination('/client/offers'), '/client/offers');
  assert.equal(clientNotificationDestination('/seller/orders/order_123'), '/seller/orders/order_123');
  assert.equal(clientNotificationDestination(undefined), undefined);
});

test('route resource selection loads only data used by each screen', () => {
  assert.deepEqual(clientResourcesForPath('/client/dashboard'), ['requests', 'offers', 'orders', 'notifications']);
  assert.deepEqual(clientResourcesForPath('/client/requests'), ['requests']);
  assert.deepEqual(clientResourcesForPath('/client/requests/new'), ['requests']);
  assert.deepEqual(clientResourcesForPath('/client/requests/request_1'), ['requests', 'offers']);
  assert.deepEqual(clientResourcesForPath('/client/offers'), ['requests', 'offers']);
  assert.deepEqual(clientResourcesForPath('/client/orders'), ['orders']);
  assert.deepEqual(clientResourcesForPath('/client/orders/order_1'), ['orders', 'conversations']);
  assert.deepEqual(clientResourcesForPath('/client/messages'), ['conversations']);
  assert.deepEqual(clientResourcesForPath('/client/notifications'), ['notifications']);
  assert.deepEqual(clientResourcesForPath('/client/profile'), ['requests', 'orders']);
  assert.deepEqual(clientResourcesForPath('/client/search'), ['requests', 'offers', 'orders', 'notifications', 'conversations']);
});

test('resource loader deduplicates in-flight requests and retains ready data on navigation', async () => {
  let status = 'idle';
  let fetchCount = 0;
  const loader = createClientResourceLoader({
    getSession: () => ({ userId: 'client_1', generation: 1 }),
    getStatus: () => status,
    setStatus: (_resource, next) => { status = next; },
    fetchResource: async () => { fetchCount += 1; await new Promise((resolve) => setTimeout(resolve, 0)); return []; },
    applyResource: () => {},
    onAuthenticationFailure: () => assert.fail('A successful resource load must not expire the session'),
  });
  const first = loader.load('requests');
  const second = loader.load('requests');
  assert.equal(first, second);
  await first;
  await loader.load('requests');
  assert.equal(fetchCount, 1);
  assert.equal(status, 'ready');
});

test('resource retry retries only a failed resource and keeps errors until retry begins', async () => {
  const statuses = new Map();
  let attempts = 0;
  const loader = createClientResourceLoader({
    getSession: () => ({ userId: 'client_1', generation: 1 }),
    getStatus: (resource) => statuses.get(resource) ?? 'idle',
    setStatus: (resource, status, message) => statuses.set(resource, status === 'error' ? { status, message } : status),
    fetchResource: async () => { attempts += 1; if (attempts === 1) throw new Error('Temporary service failure'); return []; },
    applyResource: () => {},
    onAuthenticationFailure: () => assert.fail('Temporary failures must not log the user out'),
  });
  await loader.load('orders');
  assert.deepEqual(statuses.get('orders'), { status: 'error', message: 'Temporary service failure' });
  assert.equal(statuses.has('requests'), false);
  await loader.retry('orders');
  assert.equal(statuses.get('orders'), 'ready');
  assert.equal(attempts, 2);
});

test('stale resource results cannot overwrite a newer account session', async () => {
  let session = { userId: 'old_client', generation: 2 };
  let finishFetch;
  let applied = false;
  let status = 'idle';
  const loader = createClientResourceLoader({
    getSession: () => session,
    getStatus: () => status,
    setStatus: (_resource, next) => { status = next; },
    fetchResource: () => new Promise((resolve) => { finishFetch = resolve; }),
    applyResource: () => { applied = true; },
    onAuthenticationFailure: () => assert.fail('Stale results must not expire the new session'),
  });
  const pending = loader.load('conversations');
  session = { userId: 'new_client', generation: 3 };
  status = 'idle';
  finishFetch([]);
  await pending;
  assert.equal(applied, false);
  assert.equal(status, 'idle');
});

test('a resource GET started before a successful mutation cannot overwrite its newer local state', async () => {
  let finishFetch;
  let resource = ['server-before-mutation'];
  let status = 'idle';
  const loader = createClientResourceLoader({
    getSession: () => ({ userId: 'client_1', generation: 1 }),
    getStatus: () => status,
    setStatus: (_resource, next) => { status = next; },
    fetchResource: () => new Promise((resolve) => { finishFetch = resolve; }),
    applyResource: (_resource, value) => { resource = value; },
    onAuthenticationFailure: () => assert.fail('Successful resource loads must not expire the session'),
  });
  const pending = loader.load('requests');
  resource = ['created-request'];
  loader.markChanged('requests');
  finishFetch(['stale-server-snapshot']);
  await pending;
  assert.deepEqual(resource, ['created-request']);
  assert.equal(status, 'ready');
});

test('invalidated resources ignore old reads and allow a replacement read', async () => {
  const pendingFetches = [];
  let resource = [];
  let status = 'idle';
  const loader = createClientResourceLoader({
    getSession: () => ({ userId: 'client_1', generation: 1 }),
    getStatus: () => status,
    setStatus: (_resource, next) => { status = next; },
    fetchResource: () => new Promise((resolve) => pendingFetches.push(resolve)),
    applyResource: (_resource, value) => { resource = value; },
    onAuthenticationFailure: () => assert.fail('Successful reads must not expire the session'),
  });
  const oldRead = loader.load('offers');
  loader.invalidate('offers');
  const newRead = loader.load('offers');
  pendingFetches[1](['current-offers']);
  await newRead;
  pendingFetches[0](['stale-offers']);
  await oldRead;
  assert.deepEqual(resource, ['current-offers']);
  assert.equal(status, 'ready');
});

test('failed mutations leave resource state unchanged and do not suppress the in-flight GET', async () => {
  let finishFetch;
  let resource = ['existing'];
  let status = 'idle';
  const loader = createClientResourceLoader({
    getSession: () => ({ userId: 'client_1', generation: 1 }),
    getStatus: () => status,
    setStatus: (_resource, next) => { status = next; },
    fetchResource: () => new Promise((resolve) => { finishFetch = resolve; }),
    applyResource: (_resource, value) => { resource = value; },
    onAuthenticationFailure: () => assert.fail('GET success must not expire the session'),
  });
  const pending = loader.load('requests');
  await assert.rejects((async () => { throw new Error('mutation failed'); })());
  finishFetch(['server-state']);
  await pending;
  assert.deepEqual(resource, ['server-state']);
  assert.equal(status, 'ready');
});

test('an order-detail GET snapshot cannot revert a successful cancellation', async () => {
  let session = { userId: 'client_1', generation: 4 };
  let order = { id: 'order_1', status: 'seller_confirmed' };
  let status = 'idle';
  const loader = createClientResourceLoader({
    getSession: () => session,
    getStatus: () => status,
    setStatus: (_resource, next) => { status = next; },
    fetchResource: async () => [],
    applyResource: (_resource, value) => { order = value[0]; },
    onAuthenticationFailure: () => assert.fail('Successful order load must not expire the session'),
  });
  const detailRevision = loader.getRevision('orders');
  let finishDetail;
  const pending = new Promise((resolve) => { finishDetail = resolve; }).then((snapshot) => {
    if (session.userId === 'client_1' && session.generation === 4 && loader.isRevisionCurrent('orders', detailRevision)) order = snapshot;
  });
  order = { ...order, status: 'cancelled' };
  loader.markChanged('orders');
  finishDetail({ id: 'order_1', status: 'seller_confirmed' });
  await pending;
  assert.equal(loader.isRevisionCurrent('orders', detailRevision), false);
  assert.equal(order.status, 'cancelled');
  assert.equal(session.generation, 4);
});

test('old message history merges with a successful send once and in timestamp order', async () => {
  let finishHistory;
  let messages = [];
  const historyLoad = new Promise((resolve) => { finishHistory = resolve; });
  const sent = { id: 'message_2', contextType: 'request', contextId: 'request_1', contextLabel: 'Request', senderId: 'client_1', senderName: 'Client', senderRole: 'client', senderAvatar: '', content: 'new message', timestamp: '2026-01-01T00:00:02.000Z', isRead: true };
  messages = mergeMessages(messages, [sent]);
  finishHistory([
    { ...sent, content: 'new message from server' },
    { ...sent, id: 'message_1', content: 'older message', timestamp: '2026-01-01T00:00:01.000Z' },
  ]);
  const history = await historyLoad;
  messages = mergeMessages(messages, history);
  assert.deepEqual(messages.map((message) => message.id), ['message_1', 'message_2']);
  assert.equal(messages.filter((message) => message.id === 'message_2').length, 1);
  assert.equal(messages[1].content, 'new message from server');
});

test('profile and vehicle submissions are serialized instead of overwriting a newer submission', async () => {
  const gate = createMutationGate();
  let finishFirst;
  let persisted = [];
  const first = gate.run(() => new Promise((resolve) => { finishFirst = () => { persisted = ['vehicle-A']; resolve(); }; }));
  const second = await gate.run(async () => { persisted = ['vehicle-A', 'vehicle-B']; });
  assert.equal(second, false);
  assert.deepEqual(persisted, []);
  finishFirst();
  assert.equal(await first, true);
  assert.deepEqual(persisted, ['vehicle-A']);
  assert.equal(gate.isBusy, false);
});

test('resource 401 expires the session, while temporary failures do not', async () => {
  let status = 'idle';
  let expired = 0;
  const loader = createClientResourceLoader({
    getSession: () => ({ userId: 'client_1', generation: 1 }),
    getStatus: () => status,
    setStatus: (_resource, next) => { status = next; },
    fetchResource: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); },
    applyResource: () => {},
    onAuthenticationFailure: () => { expired += 1; status = 'idle'; },
  });
  await loader.load('notifications');
  assert.equal(expired, 1);
  assert.equal(status, 'idle');
});

test('API GET deduplication is isolated when the session changes', async () => {
  const cache = createRequestCache();
  let finishOld;
  let finishNew;
  let operations = 0;
  const oldRequest = cache.run('/client/requests', () => { operations += 1; return new Promise((resolve) => { finishOld = resolve; }); });
  cache.clear();
  const newRequest = cache.run('/client/requests', () => { operations += 1; return new Promise((resolve) => { finishNew = resolve; }); });
  assert.notEqual(oldRequest, newRequest);
  assert.equal(operations, 0); // operations start in a microtask, but each request has its own cache scope
  await Promise.resolve();
  assert.equal(operations, 2);
  finishOld('old account data');
  await oldRequest;
  assert.equal(cache.run('/client/requests', () => Promise.resolve('duplicate')), newRequest);
  finishNew('new account data');
  assert.equal(await newRequest, 'new account data');
});

test('session restoration expires only on 401 and leaves transient failures retryable', async () => {
  let cleared = 0;
  const expired = await restoreClientSession(async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }, () => { cleared += 1; });
  assert.deepEqual(expired, { kind: 'unauthenticated' });
  assert.equal(cleared, 1);

  const temporary = await restoreClientSession(async () => { throw Object.assign(new Error('Service unavailable'), { status: 503 }); }, () => { cleared += 1; });
  assert.deepEqual(temporary, { kind: 'error', message: 'Service unavailable' });
  assert.equal(cleared, 1);

  const forbidden = await restoreClientSession(async () => { throw Object.assign(new Error('Forbidden'), { status: 403 }); }, () => { cleared += 1; });
  assert.deepEqual(forbidden, { kind: 'error', message: 'This account does not have access to the Client portal.' });
  assert.equal(cleared, 1);
});
