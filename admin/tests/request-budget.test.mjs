import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTndBudgetRange } from '../../shared/money.ts';
import { normalizeHostRequestBudget } from '../src/utils/requestBudget.ts';

test('Host request budgets preserve unspecified values and distinguish them from zero', () => {
  const unspecified = normalizeHostRequestBudget({ minBudget: null, maxBudget: null });
  assert.deepEqual(unspecified, { minBudget: null, maxBudget: null });
  assert.equal(formatTndBudgetRange(unspecified.minBudget, unspecified.maxBudget), 'Non précisé');

  const minimumZero = normalizeHostRequestBudget({ minBudget: '0', maxBudget: null });
  assert.deepEqual(minimumZero, { minBudget: '0', maxBudget: null });
  assert.equal(formatTndBudgetRange(minimumZero.minBudget, minimumZero.maxBudget), '0,000 DT – Non précisé');

  const maximumZero = normalizeHostRequestBudget({ minBudget: null, maxBudget: '0.000' });
  assert.deepEqual(maximumZero, { minBudget: null, maxBudget: '0.000' });
  assert.equal(formatTndBudgetRange(maximumZero.minBudget, maximumZero.maxBudget), 'Non précisé – 0,000 DT');
});

test('Host request budgets format one-sided and decimal ranges without dropping millimes', () => {
  const minimumOnly = normalizeHostRequestBudget({ minBudget: '125.750' });
  assert.equal(formatTndBudgetRange(minimumOnly.minBudget, minimumOnly.maxBudget), '125,750 DT – Non précisé');

  const maximumOnly = normalizeHostRequestBudget({ maxBudget: '125.500' });
  assert.equal(formatTndBudgetRange(maximumOnly.minBudget, maximumOnly.maxBudget), 'Non précisé – 125,500 DT');

  const decimalRange = normalizeHostRequestBudget({ minBudget: '125.500', maxBudget: '125.750' });
  assert.equal(formatTndBudgetRange(decimalRange.minBudget, decimalRange.maxBudget), '125,500 DT – 125,750 DT');
});

test('Host request budget formatting preserves the maximum supported amount', () => {
  const budget = normalizeHostRequestBudget({ minBudget: '999999.999', maxBudget: '1000000.000' });
  assert.equal(formatTndBudgetRange(budget.minBudget, budget.maxBudget), '999 999,999 DT – 1 000 000,000 DT');
});

test('Host request budget mapping rejects numeric values instead of coercing them', () => {
  assert.throws(() => normalizeHostRequestBudget({ minBudget: 0, maxBudget: 125.75 }), /montant en TND au format invalide/);
});
