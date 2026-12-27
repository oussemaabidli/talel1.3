import assert from 'node:assert/strict';
import test from 'node:test';
import { discoveryBase, isGuestRoute } from '../src/content.ts';
import { sellerExampleResponse } from '../../../seller/src/data/guestWorkspace.ts';

test('discovery paths work in standalone and gateway applications', () => {
  assert.equal(discoveryBase('/'), '/decouvrir');
  assert.equal(discoveryBase('/client/'), '/client/decouvrir');
  assert.equal(discoveryBase('/seller/'), '/seller/decouvrir');
  assert.equal(isGuestRoute('/client/decouvrir/client/dashboard', '/client/'), true);
  assert.equal(isGuestRoute('/client/decouvrir-autre', '/client/'), false);
  assert.equal(isGuestRoute('/client/dashboard', '/client/'), false);
});

test('Seller examples match the existing page data shapes', () => {
  const dashboard = sellerExampleResponse('/seller/dashboard').data;
  const requests = sellerExampleResponse('/seller/requests?page=1').data.items;
  assert.equal(dashboard.recentRequests.length, requests.length);
  assert.equal(sellerExampleResponse('/seller/requests/' + requests[0].id).data.id, requests[0].id);
  assert.equal(sellerExampleResponse('/seller/requests?search=Renault').data.items.length, 1);
  assert.ok(sellerExampleResponse('/seller/sales?from=2026-01-01').data.history.length);
  assert.throws(() => sellerExampleResponse('/unavailable'));
});
