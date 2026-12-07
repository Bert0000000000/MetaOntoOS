import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const P = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const login = await fetch(`${BASE}${P}/auth/dev-login`, { redirect: 'manual' });
const cookie = (login.headers.getSetCookie?.() ?? []).map((v) => v.split(';')[0]).join('; ');

async function req(label, path, opts = {}) {
  const headers = { ...(opts.anon ? {} : { cookie }), 'x-metaontoos-account-match': ACCOUNT, origin: BASE, ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const started = Date.now();
  const res = await fetch(`${BASE}${opts.abs ? '' : P}${path}`, { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: 'manual' });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch {}
  const r = { label, path, status: res.status, elapsed: Date.now() - started, ct: res.headers.get('content-type'), allow: res.headers.get('allow'), loc: res.headers.get('location'), setCookie: res.headers.getSetCookie?.() ?? [], json, text: text.slice(0, 600) };
  const brief = json ? JSON.stringify(json).slice(0, 420) : text.slice(0, 240);
  console.log(`\n## ${label} -> ${r.status} (${r.elapsed}ms)${r.allow ? ' allow=' + r.allow : ''} ${brief}`);
  return r;
}
const out = [];
const p = async (...a) => { const r = await req(...a); out.push(r); return r; };

await p('deep.workbench.auth', '/workbench/ontology/model', { abs: true });
await p('deep.unknown.auth', '/workbench/no/such/page', { abs: true });
await p('app.read', '/application-api/apps/acb6ec56-66f2-461b-a041-498f579674f5');
await p('proposal.read', '/application-api/proposals/0b7b1b4b-553f-4b2c-9931-ab64a34bd134');
await p('capability.ok', '/application-api/capability', { body: { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' } });
await p('knowledge.list', '/knowledge-api/documents?page=1&pageSize=10');
await p('knowledge.search', '/knowledge-api/search', { body: { query: '演示设备台账', limit: 5 } });
const state = await p('shared.state', '/shared-api/state');
const shared = state.json;
console.log('\nshared revision=', shared.revision, 'policies=', (shared.policies || []).map((x) => ({ id: x.id, name: x.name, status: x.status, resource: x.draft?.resourceId, effective: !!x.effective, mode: x.effective?.mode })));
const history = await p('shared.history', '/shared-api/history?limit=5');
// stale-revision write must 409 without side effects
await p('shared.stale.write', '/shared-api/commands', { body: { revision: 0, action: 'settings-save', payload: { platformName: shared.settings?.effective?.platformName ?? 'MetaOntoOS', timezone: shared.settings?.effective?.timezone ?? 'Asia/Shanghai', language: shared.settings?.effective?.language ?? 'zh-CN', concurrency: shared.settings?.effective?.concurrency ?? 1, notification: shared.settings?.effective?.notification ?? 'in-app' } } });

// logout with proper JSON content type
const lo = await fetch(`${BASE}${P}/auth/logout`, { method: 'POST', headers: { cookie, origin: BASE, 'content-type': 'application/json' }, body: '{}', redirect: 'manual' });
console.log('\n## logout ->', lo.status, 'set-cookie=', (lo.headers.getSetCookie?.() ?? []).join(' | '), 'loc=', lo.headers.get('location'));
out.push({ label: 'logout', status: lo.status, setCookie: (lo.headers.getSetCookie?.() ?? []), loc: lo.headers.get('location') });
await p('session.after.logout', '/auth/session');

writeFileSync(`${OUT}/probes5.json`, JSON.stringify({ login: login.status, out }, null, 2));
console.log('\nwrote probes5.json');
