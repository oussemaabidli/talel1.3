import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSellerListUrl, firstPageAfterFilterChange, loadSection, pageRange } from '../src/utils/seller-list.ts';
import { compatibleOfferConditions, offerCompatibilityErrors } from '../src/utils/offer-validation.ts';

test('seller list URLs retain active filters and sort while paging', () => {
  assert.equal(
    buildSellerListUrl('/seller/orders', 2, 20, { search: 'rotor', sort: 'amount', status: '' }),
    '/seller/orders?page=2&limit=20&search=rotor&sort=amount',
  );
});

test('changing a seller list filter resets paging to the first page', () => {
  assert.deepEqual(firstPageAfterFilterChange({ search: 'peugeot', category: 'Brakes' }), {
    page: 1,
    filters: { search: 'peugeot', category: 'Brakes' },
  });
});

test('seller list record ranges handle empty, partial and later pages', () => {
  assert.deepEqual(pageRange({ page: 1, limit: 20, total: 0, totalPages: 0 }), { first: 0, last: 0 });
  assert.deepEqual(pageRange({ page: 1, limit: 20, total: 42, totalPages: 3 }), { first: 1, last: 20 });
  assert.deepEqual(pageRange({ page: 3, limit: 20, total: 42, totalPages: 3 }), { first: 41, last: 42 });
});

test('dashboard data sections settle independently in both failure directions', async () => {
  const dashboardDown = await loadSection(async () => { throw new Error('dashboard failed'); });
  const salesUp = await loadSection(async () => ({ orderValueTnd: '12.500' }));
  const dashboardUp = await loadSection(async () => ({ activeRequests: 3 }));
  const salesDown = await loadSection(async () => { throw new Error('sales failed'); });

  assert.equal(dashboardDown.status, 'error');
  assert.deepEqual(salesUp, { status: 'success', data: { orderValueTnd: '12.500' } });
  assert.deepEqual(dashboardUp, { status: 'success', data: { activeRequests: 3 } });
  assert.equal(salesDown.status, 'error');
});

test('offer validation accepts exact quantities and compatible conditions', () => {
  assert.deepEqual(offerCompatibilityErrors({ requestedQuantity: 4, requestedCondition: 'new', offeredQuantity: 4, offeredCondition: 'new' }), []);
  assert.deepEqual(offerCompatibilityErrors({ requestedQuantity: 4, requestedCondition: 'used', offeredQuantity: 4, offeredCondition: 'either' }), []);
  assert.deepEqual(offerCompatibilityErrors({ requestedQuantity: 4, requestedCondition: 'either', offeredQuantity: 4, offeredCondition: 'used' }), []);
  assert.deepEqual(compatibleOfferConditions('new'), ['new', 'either']);
  assert.deepEqual(compatibleOfferConditions('either'), ['new', 'used', 'either']);
});

test('offer validation blocks lower and higher quantities plus incompatible conditions', () => {
  assert.deepEqual(offerCompatibilityErrors({ requestedQuantity: 4, requestedCondition: 'new', offeredQuantity: 3, offeredCondition: 'new' }), ['Proposez la quantité demandée, soit 4.']);
  assert.deepEqual(offerCompatibilityErrors({ requestedQuantity: 4, requestedCondition: 'new', offeredQuantity: 5, offeredCondition: 'new' }), ['Proposez la quantité demandée, soit 4.']);
  assert.deepEqual(offerCompatibilityErrors({ requestedQuantity: 4, requestedCondition: 'new', offeredQuantity: 4, offeredCondition: 'used' }), ['L’état demandé est « Neuf ». Choisissez cet état ou « Neuf ou occasion ».']);
});
