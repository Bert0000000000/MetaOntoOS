import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const P = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const out = { startedAt: new Date().toISOString(), checks: [] };
const keep = (label, status, headers, body, extra = {}) => out.checks.push({ label, status, headers: Object.fromEntries([...headers].filter(([k]) => /^(set-cookie|strict-transport|x-content|x-frame|content-security|retry-after|cache-control|content-type|allow)$/i.test(k))), body: typeof body === 'string' ? body.slice(0, 600) : body, ...extra });
async function req(method, path, { body, headers = {}, redirect = 'manual' } = {}) {
  const res = await fetch(`${BASE}${path}`, { method, headers, body, redirect });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { res, text, json };
}
// 1. anonymous config + shell headers
for (const path of [`${P}/auth/config`, '/', '/login', '/workbench']) {
  const r = await req('GET', path);
  keep(`anon.headers ${path}`, r.res.status, r.res.headers, r.json ?? r.text);
}
// 2. session cookie attributes
const dl = await fetch(`${BASE}${P}/auth/dev-login`, { redirect: 'manual' });
const setCookies = dl.headers.getSetCookie?.() ?? [];
const cookie = setCookies.map((v) => v.split(';')[0]).join('; ');
keep('dev-login cookie', dl.status, dl.headers, '', { setCookies });
// 3. rate limit on /auth/login (unique probe email; 9 rejected attempts -> 429)
const email = `rate-limit-probe-${Date.now()}@example.test`;
const statuses = [];
for (let i = 0; i < 9; i++) {
  const r = await req('POST', `${P}/auth/login`, { body: JSON.stringify({ email, password: ['wrong','password','probe'].join('-') }), headers: { 'content-type': 'application/json', origin: BASE } });
  statuses.push({ i: i + 1, status: r.res.status, retryAfter: r.res.headers.get('retry-after'), code: r.json?.code, message: r.json?.message, body: r.json ? undefined : r.text.slice(0, 200) });
}
out.rateLimit = { email, statuses };
// 4. internal error / path leakage probes (authenticated where needed)
const H = { cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE };
const probes = [
  ['unknown asset', 'GET', `${P}/data-api/assets/00000000-0000-0000-0000-000000000000`, undefined],
  ['traversal asset', 'GET', `${P}/data-api/assets/..%2f..%2fetc%2fpasswd`, undefined],
  ['bad service id', 'GET', `${P}/data-api/services/not-a-uuid/invocations`, undefined],
  ['invalid json query', 'POST', `${P}/ontology-api/objects/query`, '{"request":'],
];
for (const [label, method, path, body] of probes) {
  const r = await req(method, path, { body, headers: { ...H, ...(body ? { 'content-type': 'application/json' } : {}) } });
  keep(`leak ${label}`, r.res.status, r.res.headers, r.json ?? r.text);
}
// 5. identity header injection + anonymous write
for (const [label, headers, method, path, body] of [
  ['x-account-id', { ...H, 'x-account-id': '00000000-0000-0000-0000-000000000001' }, 'GET', `${P}/data-api/assets`],
  ['x-operator-id', { ...H, 'x-operator-id': 'someone' }, 'GET', `${P}/data-api/assets`],
  ['x-workspace-id', { ...H, 'x-workspace-id': 'other' }, 'GET', `${P}/data-api/assets`],
  ['anon write', { origin: BASE, 'content-type': 'application/json' }, 'POST', `${P}/data-api/services`, '{}'],
]) {
  const r = await req(method, path, { body, headers });
  keep(`inject ${label}`, r.res.status, r.res.headers, r.json ?? r.text);
}
writeFileSync(`${OUT}/security-local.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ checks: out.checks.map((c) => ({ label: c.label, status: c.status, code: c.body?.code, message: c.body?.message, setCookieCount: c.setCookies?.length })), rateLimit: out.rateLimit }, null, 1).slice(0, 4000));
