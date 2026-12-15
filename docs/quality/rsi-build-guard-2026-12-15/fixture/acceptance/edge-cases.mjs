import assert from 'node:assert/strict';
import { roundMoney, formatMoney } from '../src/money.js';
import { discountedTotal } from '../src/totals.js';

assert.equal(roundMoney(1.005), 1.01, 'half cent rounds up despite binary float representation');
assert.equal(roundMoney(8.165), 8.17, 'another binary float half-cent boundary');
assert.equal(roundMoney(-1.005), -1.01, 'negative amounts round half away from zero');
assert.equal(roundMoney(0), 0);
assert.equal(roundMoney(1.004), 1);
assert.equal(formatMoney(-1.005), '-1.01');
assert.equal(discountedTotal(1.005, 0), 1.01);

console.log('acceptance: 7 edge cases passed');
