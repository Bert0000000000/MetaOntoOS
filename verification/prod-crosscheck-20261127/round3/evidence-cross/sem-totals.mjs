import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const P = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const login = await fetch(`${BASE}${P}/auth/dev-login`, { redirect: 'manual' });
const cookie = (login.headers.getSetCookie?.() ?? []).map((v) => v.split(';')[0]).join('; ');
const H = { cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE };
const active = JSON.parse(await (await import('node:fs')).promises.readFile(`${OUT}/active-now.json`, 'utf8'));
const types = (active.definition?.objectTypes ?? []).map((o) => ({ id: o.id, name: o.name }));
const results = {};
let i = 0;
async function worker() {
  while (i < types.length) {
    const t = types[i++];
    const t0 = Date.now();
    try {
      const res = await fetch(`${BASE}${P}/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=${encodeURIComponent(t.id)}&page=1&pageSize=1`, { headers: H });
      const j = await res.json();
      results[t.id] = { name: t.name, status: res.status, total: j.total, items: j.items?.length, ms: Date.now() - t0, code: j.code, message: j.message };
    } catch (e) { results[t.id] = { name: t.name, error: String(e) }; }
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
writeFileSync(`${OUT}/semantic-totals.json`, JSON.stringify(results, null, 2));
const rows = Object.entries(results).sort((a, b) => (b[1].total ?? -1) - (a[1].total ?? -1));
console.log(JSON.stringify(rows.slice(0, 40), null, 1).slice(0, 4000));
