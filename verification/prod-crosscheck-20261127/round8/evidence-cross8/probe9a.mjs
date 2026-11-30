import { login, makeCaller, save, rawFetch, API, BASE } from './lib.mjs';

const { cookie } = await login();
const call = makeCaller(cookie);
const out = {};

async function probeAssets(search) {
  const r = await call(`/data-api/assets?page=1&pageSize=25&search=${encodeURIComponent(search)}`);
  return { status: r.status, code: r.body?.code, message: r.body?.message, pagination: r.body?.pagination, items: (r.body?.items ?? []).map(a => ({ id: a.id, datasetId: a.datasetId, rowCount: a.rowCount, name: a.name, sourceName: a.sourceName, status: a.status })) };
}
out.assetSearchAssetId = await probeAssets('6deb76901b29fce05b97ee402bc0057ab4d6e5b01bed5733be648612ec27e4ba.t.Q1NW');
out.assetSearchDatasetId = await probeAssets('21bd6f75597b61988f68e3428f5acfcc7af5b29e9f96695aee4127a8c8c03cdb');
const direct = await call('/data-api/assets/6deb76901b29fce05b97ee402bc0057ab4d6e5b01bed5733be648612ec27e4ba.t.Q1NW');
out.assetDirect = { status: direct.status, code: direct.body?.code, keys: direct.body && typeof direct.body === 'object' ? Object.keys(direct.body) : null, rows: direct.body?.rows, rowCount: direct.body?.rowCount };

const zzType = 'object-2e18def6-79d7-4457-891b-c91e379fd1f8';
const zzObj = 'src_0016f11cfda56beb8e222496c5c2e257aed2372576df9eea1178560208b6ac9a';
const rec = await call(`/data-api/records/${encodeURIComponent(zzType)}/${encodeURIComponent(zzObj)}`);
out.recordZz = { status: rec.status, code: rec.body?.code, message: rec.body?.message, keys: rec.body && typeof rec.body === 'object' ? Object.keys(rec.body) : null, body: rec.body };
const hist = await call(`/data-api/records/${encodeURIComponent(zzType)}/${encodeURIComponent(zzObj)}/history?limit=5`);
out.recordZzHistory = { status: hist.status, code: hist.body?.code, message: hist.body?.message, keys: hist.body && typeof hist.body === 'object' ? Object.keys(hist.body) : null, count: Array.isArray(hist.body?.items) ? hist.body.items.length : null, body: hist.body };

const links = [];
for (const p of ['/workbench/ontology/model', '/workbench/data/assets', '/workbench/application/tasks', '/workbench/shared', '/workbench/ai/knowledge', '/workbench/unknown', '/workbench']) {
  const r = await rawFetch(BASE + p, { headers: { accept: 'text/html', cookie } });
  links.push({ path: p, status: r.status, location: r.headers?.location, contentType: r.headers?.['content-type'] });
}
out.links = links;

const html = await rawFetch(BASE + '/login');
out.loginHeaders = { status: html.status, csp: html.headers?.['content-security-policy'], hsts: html.headers?.['strict-transport-security'], xfo: html.headers?.['x-frame-options'], nosniff: html.headers?.['x-content-type-options'], retryAfter: html.headers?.['retry-after'] };

const anonConfig = await rawFetch(`${API}/auth/config`, { headers: { accept: 'application/json' } });
const anonSession = await rawFetch(`${API}/auth/session`, { headers: { accept: 'application/json' } });
out.anon = { config: { status: anonConfig.status, body: JSON.parse(anonConfig.raw || '{}') }, session: { status: anonSession.status, body: JSON.parse(anonSession.raw || '{}') } };

const app = await call('/application-api/apps/acb6ec56-66f2-461b-a041-498f579674f5');
out.app = { status: app.status, code: app.body?.code, keys: app.body && typeof app.body === 'object' ? Object.keys(app.body) : null, statusField: app.body?.status, revision: app.body?.revision, modelVersion: app.body?.modelVersion, published: app.body?.published };
const cap = await call('/application-api/capability', { method: 'POST', body: { appId: 'acb6ec56-66f2-461b-a041-498f579674f5' } });
out.appCapability = { status: cap.status, code: cap.body?.code, body: cap.body };

const ksearch = await call('/knowledge-api/search', { method: 'POST', body: { query: '采购', limit: 5 } });
out.knowledgeSearch = { status: ksearch.status, code: ksearch.body?.code, keys: ksearch.body && typeof ksearch.body === 'object' ? Object.keys(ksearch.body) : null, count: (ksearch.body?.items ?? ksearch.body?.documents ?? []).length };
const kcombined = await call('/knowledge-api/combined', { method: 'POST', body: { query: '采购', limit: 5 } });
out.knowledgeCombined = { status: kcombined.status, code: kcombined.body?.code, keys: kcombined.body && typeof kcombined.body === 'object' ? Object.keys(kcombined.body) : null, count: (kcombined.body?.items ?? kcombined.body?.documents ?? []).length };

const state = await call('/shared-api/state');
out.sharedState = { status: state.status, code: state.body?.code, revision: state.body?.state?.revision, topKeys: Object.keys(state.body ?? {}) };

const measure = await call('/ontology-api/measures/query', { method: 'POST', body: { request: { measureId: 'partner-count', mode: 'published' } } });
out.measure = { status: measure.status, code: measure.body?.code, message: measure.body?.message };

save('probe9a.json', out);
console.log(JSON.stringify(out, null, 2));
