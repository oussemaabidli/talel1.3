import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTndAmount, formatTndBudgetRange, normalizeTndAmount } from '../../shared/money.ts';

test('Seller request mapping preserves decimal strings, nulls and zero', () => {
  assert.equal(normalizeTndAmount('125.750'), '125.750');
  assert.equal(normalizeTndAmount(null), null);
  assert.equal(formatTndBudgetRange(null, null), 'Not specified');
  assert.equal(formatTndBudgetRange('0', '0'), `${formatTndAmount('0')} – ${formatTndAmount('0')}`);
});

test('Seller displays minimum-only, maximum-only and full ranges using the Client formatter', () => {
  assert.equal(formatTndAmount('125.750'), '125,750 DT');
  assert.equal(formatTndBudgetRange('125.750', null), `${formatTndAmount('125.750')} – Not specified`);
  assert.equal(formatTndBudgetRange(null, '125.750'), `Not specified – ${formatTndAmount('125.750')}`);
  assert.equal(formatTndBudgetRange('125', '125.750'), `${formatTndAmount('125')} – ${formatTndAmount('125.750')}`);
});
