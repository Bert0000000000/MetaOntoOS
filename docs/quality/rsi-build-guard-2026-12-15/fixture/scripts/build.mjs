import { roundMoney, formatMoney } from '../src/money.js';
import { discountedTotal, lineTotal } from '../src/totals.js';

for (const [name, fn] of Object.entries({ roundMoney, formatMoney, discountedTotal, lineTotal })) {
  if (typeof fn !== 'function') throw new Error(`build: missing export ${name}`);
}

console.log('build ok: modules load and export the expected functions');
