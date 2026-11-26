import { openSession } from './round6-data-lib.mjs';
const { call } = await openSession();
const r = await call('semantic-data-api', 'GET', '/mapping/context');
const b = r.body || {};
const out = (b.targets || []).map((t) => ({
  model: t.model,
  types: (t.objectTypes || []).map((o) => ({ id: o.id, props: (o.properties || []).map((p) => `${p.id}:${p.kind}${p.required ? '!' : ''}`) })),
  rules: (t.rules || []).length,
}));
console.log(JSON.stringify({ status: r.status, targets: out }, null, 1).slice(0, 7000));
process.exit(0);
