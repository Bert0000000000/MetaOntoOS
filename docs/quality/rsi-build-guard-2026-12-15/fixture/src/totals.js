import { roundMoney } from './money.js';

export function discountedTotal(price, discountPercent) {
  return roundMoney(price * (1 - discountPercent));
}

export function lineTotal(quantity, unitPrice) {
  return roundMoney(quantity * unitPrice);
}
