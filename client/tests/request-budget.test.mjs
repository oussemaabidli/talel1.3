import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareTndAmountsDescending,
  formatTndAmount,
  formatTndBudgetRange,
  parseTndToMillimes,
  validateRequestBudgetRange,
} from '../../shared/money.ts';

test('Client request inputs preserve supported TND precision as decimal strings', () => {
  for (const [input, minor] of [['125', 125000n], ['125.5', 125500n], ['125.750', 125750n], ['0', 0n], ['1000000', 1000000000n], ['999999.999', 999999999n]]) {
    const result = validateRequestBudgetRange(input, input);
    assert.deepEqual(result, { valid: true, minBudget: input, maxBudget: input });
    assert.equal(parseTndToMillimes(result.minBudget), minor);
  }
});

test('Client blank and one-sided budgets remain distinct from zero', () => {
  assert.deepEqual(validateRequestBudgetRange('', ''), { valid: true, minBudget: null, maxBudget: null });
  assert.deepEqual(validateRequestBudgetRange('0', ''), { valid: true, minBudget: '0', maxBudget: null });
  assert.deepEqual(validateRequestBudgetRange('', '125.750'), { valid: true, minBudget: null, maxBudget: '125.750' });
  assert.notEqual(formatTndAmount('0'), formatTndAmount(null));
  assert.equal(formatTndBudgetRange(null, null), 'Not specified');
});

test('Client rejects reversed, negative, malformed, over-precise and over-limit budgets', () => {
  for (const pair of [['20', '19.999'], ['-0.001', '1'], ['12,5', '20'], ['1.0001', '2'], ['1000000.001', '1000000.001']]) {
    assert.equal(validateRequestBudgetRange(pair[0], pair[1]).valid, false, pair.join(' / '));
  }
  assert.equal(validateRequestBudgetRange('1e2', '200').valid, false);
  assert.equal(validateRequestBudgetRange('  ', '  ').valid, true);
});

test('Client range formatter is exact, consistent, and sorts decimal amounts without Number conversion', () => {
  const formatted = formatTndAmount('125.750');
  assert.equal(formatted, '125,750 DT');
  assert.equal(formatTndAmount('125.5'), formatTndAmount('125.500'));
  assert.notEqual(formatted, formatTndAmount('125.751'));
  assert.equal(formatTndBudgetRange('125.750', '999999.999'), `${formatted} – ${formatTndAmount('999999.999')}`);
  assert.equal(formatTndBudgetRange('0', '0'), `${formatTndAmount('0')} – ${formatTndAmount('0')}`);
  assert.equal(formatTndBudgetRange(null, '125.750'), `Not specified – ${formatted}`);
  assert.ok(compareTndAmountsDescending('125.750', '125.5') < 0);
  assert.ok(compareTndAmountsDescending('125.5', null) < 0);
});
