import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const P = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const SVC = 'd25a8606-717d-4b94-8cbc-09cd178eaf8f';
const login = await fetch(`${BASE}${P}/auth/dev-login`, { redirect: 'manual' });
const cookie = (login.headers.getSetCookie?.() ?? []).map((v) => v.split(';')[0]).join('; ');
const H = { cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE };

async function one(kind, i) {
  const t = Date.now();
  let path, opts;
  if (kind === 'auth') { path = '/auth/session'; opts = { method: 'GET' }; }
  else if (kind === 'read') { path = '/ontology-api/objects/query'; opts = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request: { objectId: 'partner', mode: 'published', pageSize: 5 } }) }; }
  else if (kind === 'shared') { path = '/shared-api/state'; opts = { method: 'GET' }; }
  else { path = `/data-api/services/${SVC}/invoke`; opts = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: `r3-conc-${i}-${Date.now()}`, consumerId: 'local-operator', pageSize: 1, page: 1 }) }; }
  try {
    const res = await fetch(`${BASE}${P}${path}`, { ...opts, headers: { ...H, ...(opts.headers || {}) } });
    const text = await res.text();
    let code = null, n = null; try { const j = JSON.parse(text); code = j.code || (j.state && typeof j.state === 'object' ? `rev:${j.state.revision}` : j.state); n = j.rows?.length ?? j.items?.length ?? (j.user ? 1 : null); } catch {}
    return { i, status: res.status, ms: Date.now() - t, code, n };
  } catch (e) { return { i, status: 0, ms: Date.now() - t, code: 'FETCH_FAIL', error: String(e) }; }
}
async function measure(kind, width = 16) {
  const rows = await Promise.all(Array.from({ length: width }, (_, i) => one(kind, i)));
  const times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const statuses = {};
  for (const r of rows) statuses[r.status] = (statuses[r.status] || 0) + 1;
  return { kind, width, statuses, min: times[0], p50: times[Math.floor(times.length / 2)], max: times.at(-1), total: Math.max(...rows.map((r) => r.ms)), rows };
}
const out = { startedAt: new Date().toISOString(), calls: [] };
// sequential baselines
for (const kind of ['auth', 'read', 'shared']) out.calls.push({ label: `seq.${kind}`, ...(await one(kind, 0)) });
out.seqWrite = await one('write', 'seq');
console.log('seq', JSON.stringify({ auth: out.calls[0], read: out.calls[1], shared: out.calls[2], write: out.seqWrite }));
// parallel waves
out.auth16 = await measure('auth');
out.shared16 = await measure('shared');
out.read16 = await measure('read');
out.write16 = await measure('write');
for (const k of ['auth16', 'shared16', 'read16', 'write16']) {
  const m = out[k]; console.log(k, JSON.stringify({ statuses: m.statuses, min: m.min, p50: m.p50, max: m.max, total: m.total, codes: [...new Set(m.rows.map((r) => r.code))] }));
}
// second auth wave to see whether the first was a cold-start artifact
out.auth16b = await measure('auth');
console.log('auth16b', JSON.stringify({ statuses: out.auth16b.statuses, min: out.auth16b.min, p50: out.auth16b.p50, max: out.auth16b.max, total: out.auth16b.total }));
writeFileSync(`${OUT}/concurrency.json`, JSON.stringify(out, null, 2));
console.log('wrote concurrency.json');
