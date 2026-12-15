import test from 'node:test';
import assert from 'node:assert/strict';
import { discountedTotal, lineTotal } from '../src/totals.js';

test('discountedTotal applies a percentage discount', () => {
  assert.equal(discountedTotal(100, 15), 85);
  assert.equal(discountedTotal(200, 25), 150);
});

test('lineTotal multiplies quantity by unit price', () => {
  assert.equal(lineTotal(3, 2.5), 7.5);
  assert.equal(lineTotal(2, 0.05), 0.1);
});
