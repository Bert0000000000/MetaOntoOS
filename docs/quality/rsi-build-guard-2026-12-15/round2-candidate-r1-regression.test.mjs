import test from 'node:test';
import assert from 'node:assert/strict';
import { roundMoney, formatMoney } from '../src/money.js';
import { discountedTotal } from '../src/totals.js';

test('regression: discountedTotal treats discountPercent as a percentage', () => {
  assert.equal(discountedTotal(100, 15), 85);
  assert.equal(discountedTotal(200, 25), 150);
  assert.equal(discountedTotal(80, 10), 72);
});

test('regression: roundMoney rounds half cents away from zero despite binary floats', () => {
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(8.165), 8.17);
  assert.equal(roundMoney(-1.005), -1.01);
  assert.equal(roundMoney(-8.165), -8.17);
  assert.equal(roundMoney(1.004), 1);
  assert.equal(roundMoney(0), 0);
  assert.ok(Object.is(roundMoney(-0.001), 0), 'zero result must not be negative zero');
});

test('regression: formatMoney and discountedTotal use the corrected rounding', () => {
  assert.equal(formatMoney(1.005), '1.01');
  assert.equal(formatMoney(-1.005), '-1.01');
  assert.equal(discountedTotal(1.005, 0), 1.01);
});
