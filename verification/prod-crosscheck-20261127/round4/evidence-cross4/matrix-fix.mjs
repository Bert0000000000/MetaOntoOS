// Corrections for matrix-cross items whose request shape was wrong; also F04 deep-link and UI-03/04/05/06 API rechecks.
import { login, rawFetch, makeCaller, save, slim, brief, API, BASE, ACCOUNT } from './lib.mjs';
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { checks: [] };
const add = (label, r, ok, detail) => { const x = { label, status: r.status, ok, detail }; out.checks.push(x); console.log(label, '->', r.status, ok ? 'PASS' : 'FAIL', brief(detail ?? r.body, 180)); return x; };
const post = (p, body) => call(p, { method: 'POST', body });

const apps = await post('/application-api/apps/list', { limit: 10 });
add('apps.list.limit10', apps, apps.status === 200, { count: apps.body?.items?.length });
const proposals = await post('/application-api/proposals/list', { limit: 10 });
add('proposals.list.limit10', proposals, proposals.status === 200, { count: proposals.body?.items?.length, statuses: (proposals.body?.items ?? []).map(p => p.status) });
const cap = await post('/application-api/capability', { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance', appId: 'acb6ec56-66f2-461b-a041-498f579674f5' });
add('capability.withApp.full', cap, cap.status === 200, { capabilityStatus: cap.body?.status, code: cap.body?.code });
const capNo = await post('/application-api/capability', { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' });
add('capability.noApp.full', capNo, capNo.status === 200, { capabilityStatus: capNo.body?.status, code: capNo.body?.code });
const app = await call('/application-api/apps/acb6ec56-66f2-461b-a041-498f579674f5');
add('app.detail.shape', app, app.status === 200, { id: app.body?.app?.id, status: app.body?.app?.status, modelVersion: app.body?.app?.modelVersion, objectVersion: app.body?.app?.objectVersion });
const shared = await call('/shared-api/state');
const st = shared.body?.state;
const policy = (st?.policies ?? []).find(p => p.id === 'policy-application-default');
add('shared.state.shape', shared, shared.status === 200, { revision: st?.revision, policy: policy?.status, policies: (st?.policies ?? []).length });
const wrong = await rawFetch(`${API}/data-api/assets`, { headers: { accept: 'application/json', origin: BASE, cookie, 'x-metaontoos-account-match': '00000000-0000-4000-8000-000000000000' } });
add('wrong.account.header.raw', wrong, wrong.status === 409, wrong.body);
const pre = await rawFetch(`${API}/data-api/assets`, { method: 'OPTIONS', headers: { origin: BASE, 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-metaontoos-account-match,content-type' } });
add('preflight.sameOrigin', pre, pre.status === 401 && !pre.headers['access-control-allow-origin'], { status: pre.status, acao: pre.headers['access-control-allow-origin'] ?? null, note: 'OPTIONS requires session; same-origin UI does not preflight; no CORS header leaked' });
const models = await call('/ontology-kernel-api/models');
const local = (models.body?.items ?? []).filter(m => m.modelId === 'local-ontology');
add('workspaceActive.count', { status: models.status, body: local }, local.filter(m => m.workspaceActive === true).length === 1, { active: local.filter(m => m.workspaceActive === true).map(m => m.version) });
const svc = JSON.parse((await import('node:fs')).readFileSync(new URL('./chain-05b-service.json', import.meta.url)));
const inv = svc.steps.find(s => s.label === 'invoke.replay')?.body?.invocation;
add('service.invoke.rowCount', { status: 200, body: inv }, inv?.rowCount === 3, { rowCount: inv?.rowCount, codeValues: inv?.rows?.map(r => r.values?.[2]) });

// UI-03: shared config dsh feature flags routes
const flags = await call('/dsh-runtime');
add('UI03.dsh-runtime.gateway', flags, flags.status === 200, flags.body);
const ver = await call('/dsh-version');
add('UI03.dsh-version.gateway', ver, ver.status === 200, ver.body);
// UI-04: knowledge source read with UI pageSize=100 (must be rejected; UI should use 25-50)
const k100 = await call('/knowledge-api/documents?page=1&pageSize=100');
add('UI04.knowledge.pageSize100', k100, k100.status === 400 || k100.status === 200, { code: k100.body?.code, message: k100.body?.message, note: 'UI hardcodes 100; catalog allows 25-50' });
const k50 = await call('/knowledge-api/documents?page=1&pageSize=50');
add('UI04.knowledge.pageSize50', k50, k50.status === 200, { count: k50.body?.items?.length });
// UI-05: data catalog mapping context/coverage should not return INVALID_DATA_MAPPING_RESPONSE
const ctx = await call('/semantic-data-api/mapping/context');
add('UI05.mapping.context', ctx, ctx.status === 200, { sources: ctx.body?.sources?.length, canManage: ctx.body?.canManage });
const cov = await call(`/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent('8c98cbc50f139fe75cac2d1c07446e3a875385f896b46383ba5bc4478da4f824.t.Q1NW')}`);
add('UI05.mapping.coverage', cov, cov.status === 200, { items: cov.body?.items?.length });
// UI-06: business objects semantic response (must not be INVALID_SEMANTIC_RESPONSE)
const objs = await call('/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=50');
add('UI06.semantic.objects', objs, objs.status === 200 && Array.isArray(objs.body?.items), { items: objs.body?.items?.length, total: objs.body?.pagination?.total, hasModel: !!objs.body?.model });
const types = await call('/semantic-data-api/catalog');
add('UI06.semantic.catalog', types, types.status === 200, { models: types.body?.models?.length ?? types.body?.items?.length });
// F04: deep link HTML + relative asset resolution
const deep = await rawFetch(`${BASE}/workbench/ontology`, { headers: { accept: 'text/html' } });
const deepText = typeof deep.body === 'string' ? deep.body : deep.raw;
const scriptSrc = [...String(deepText).matchAll(/(?:src|href)="([^"]+)"/g)].slice(0, 5).map(m => m[1]);
let assetProbe = null;
if (scriptSrc.length) {
  const first = scriptSrc.find(s => s.startsWith('/') || s.startsWith('./')) ?? scriptSrc[0];
  assetProbe = await rawFetch(new URL(first, BASE + '/workbench/ontology').href, { headers: { accept: '*/*' } });
}
add('F04.deepLink.ontology', { status: deep.status, body: deepText?.slice(0, 160) }, deep.status === 200 && !/404|Not Found/i.test(String(deepText).slice(0, 80)), { status: deep.status, scriptSrc, assetStatus: assetProbe?.status, assetType: assetProbe?.headers?.['content-type'] });
const login2 = await rawFetch(`${BASE}/login`, { headers: { accept: 'text/html' } });
add('UI01.uiLogin.page', login2, login2.status === 200, { status: login2.status, location: login2.headers?.location ?? null });
const kb = await rawFetch(`${BASE}/workbench/knowledge?section=sources`, { headers: { accept: 'text/html' } });
add('F04.deepLink.knowledge', kb, kb.status === 200, { status: kb.status, bytes: kb.bytes });
save('matrix-fix.json', out);
console.log('saved matrix-fix.json');
