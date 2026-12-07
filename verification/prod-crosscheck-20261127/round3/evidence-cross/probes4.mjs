import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const login = await fetch(`${BASE}${PREFIX}/auth/dev-login`, { redirect: 'manual' });
const setCookies = login.headers.getSetCookie?.() ?? [];
const cookie = setCookies.map((v) => v.split(';')[0]).join('; ');
console.log('login', login.status, 'cookie attrs:', setCookies[0]);

async function req(label, path, opts = {}) {
  const started = Date.now();
  const headers = { ...(opts.anon ? {} : { cookie }), 'x-metaontoos-account-match': ACCOUNT, ...(opts.headers || {}) };
  if (opts.origin !== undefined) headers.origin = opts.origin; else headers.origin = BASE;
  if (opts.body !== undefined && !opts.contentType) headers['content-type'] = 'application/json';
  if (opts.contentType) headers['content-type'] = opts.contentType;
  try {
    const res = await fetch(`${BASE}${opts.abs ? '' : PREFIX}${path}`, { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers, body: opts.body, redirect: 'manual' });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch {}
    const r = { label, path, status: res.status, elapsed: Date.now() - started, allow: res.headers.get('allow'), ct: res.headers.get('content-type'), loc: res.headers.get('location'), setCookie: res.headers.get('set-cookie'), hsts: res.headers.get('strict-transport-security'), xcto: res.headers.get('x-content-type-options'), text: text.slice(0, 300), json: json && JSON.stringify(json).slice(0, 300) };
    console.log(`\n## ${label} -> ${r.status}${r.allow ? ' allow=' + r.allow : ''} (${r.elapsed}ms) ${r.json ?? r.text}`);
    return r;
  } catch (err) { console.log(`\n## ${label} -> FETCH_FAIL ${err}`); return { label, status: 0, error: String(err) }; }
}
const results = [];
const p = async (...a) => { const r = await req(...a); results.push(r); return r; };

// shell routes (no platform prefix)
await p('shell.website', '/website/', { abs: true, anon: true });
await p('shell.login', '/login', { abs: true, anon: true });
await p('shell.workbench', '/workbench', { abs: true, anon: true });
await p('shell.deep.ontology', '/workbench/ontology/model', { abs: true, anon: true });
await p('shell.root', '/', { abs: true, anon: true });

// gateway contract / security matrix
await p('anon.assets', '/data-api/assets', { anon: true });
await p('method.assets.post', '/data-api/assets', { body: {} });
await p('ct.services.text', '/data-api/services', { body: '{}', contentType: 'text/plain' });
await p('json.invalid.objects', '/ontology-api/objects/query', { body: '{bad' });
await p('unknown.route', '/data-api/nope', {});
await p('traversal.path', '/data-api/assets/%2e%2e%2fsecret', {});
await p('identity.header', '/data-api/assets', { headers: { 'x-account-id': 'evil' } });
await p('origin.evil', '/data-api/assets', { origin: 'http://evil.example' });
await p('options.assets', '/data-api/assets', { method: 'OPTIONS' });
await p('no.accept.json', '/data-api/assets', { headers: { accept: 'text/html' } });
await p('hdr.x-user', '/data-api/assets', { headers: { 'x-user-id': 'evil' } });

// model body limits: ~300KB and >4MiB saveModel envelopes with stale revision (no state change)
function bigEnvelope(bytes) {
  const pad = 'x'.repeat(Math.max(0, bytes - 400));
  return JSON.stringify({ operationId: `r3-big-${Date.now()}`, expectedRevision: 999999, kind: 'saveModel', payload: { pad } });
}
await p('big.300k.saveModel', '/ontology-kernel-api/commands', { body: bigEnvelope(300 * 1024) });
await p('big.4.2m.saveModel', '/ontology-kernel-api/commands', { body: bigEnvelope(4.2 * 1024 * 1024) });

// auth logout via cookie and session after
const out = await fetch(`${BASE}${PREFIX}/auth/logout`, { method: 'POST', headers: { cookie, origin: BASE }, redirect: 'manual' });
console.log('\n## auth.logout POST ->', out.status, 'set-cookie=', (out.headers.getSetCookie?.() ?? []).join(' | '));
results.push({ label: 'auth.logout.post', status: out.status, setCookie: (out.headers.getSetCookie?.() ?? []).join(' | '), loc: out.headers.get('location') });
await p('session.after.logout', '/auth/session');

writeFileSync(`${OUT}/probes4.json`, JSON.stringify({ login: { status: login.status, setCookies }, results }, null, 2));
console.log('\nwrote probes4.json');
