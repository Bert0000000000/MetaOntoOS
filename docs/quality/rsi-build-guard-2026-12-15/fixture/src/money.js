// Money helpers shared by the pricing pipeline.

export function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

export function formatMoney(value) {
  return roundMoney(value).toFixed(2);
}
