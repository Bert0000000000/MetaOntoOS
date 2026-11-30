import { login, makeCaller, save, slim, rawFetch, API, BASE, ACCOUNT } from './lib.mjs';

const { cookie, status: loginStatus } = await login();
const call = makeCaller(cookie);
const out = { loginStatus };

async function get(path, opts) {
  const r = await call(path, opts);
  return { status: r.status, code: r.body?.code, message: r.body?.message, ms: r.ms, bytes: r.bytes, body: r.body, headers: r.headers };
}

// catalog
const catalog = await get('/semantic-data-api/catalog');
out.catalog = {
  status: catalog.status,
  keys: catalog.body && typeof catalog.body === 'object' ? Object.keys(catalog.body) : null,
  count: Array.isArray(catalog.body?.models) ? catalog.body.models.length : null,
  workspaceActive: Array.isArray(catalog.body?.models) ? catalog.body.models.filter(m => m.workspaceActive === true).map(m => `${m.model.modelId}@${m.model.version}`) : null,
  activeTrue: Array.isArray(catalog.body?.models) ? catalog.body.models.filter(m => m.active === true).length : null,
  dataRevision: catalog.body?.dataRevision,
  modelIds: Array.isArray(catalog.body?.models) ? catalog.body.models.map(m => `${m.model.modelId}@${m.model.version}:a=${m.active},wa=${m.workspaceActive}`) : null,
};
save('discover8i-catalog.json', catalog.body);

// kernel active
const active = await get('/ontology-kernel-api/models/active');
out.kernelActive = { status: active.status, revision: active.body?.revision, modelId: active.body?.definition?.modelId, version: active.body?.definition?.version, digest: active.body?.digest };

// legacy archive model + measures
const archive = await get('/ontology-api/archive/model');
const working = archive.body?.model?.working ?? archive.body?.working ?? null;
const measures = Array.isArray(working?.measures) ? working.measures : [];
out.archive = { status: archive.status, keys: archive.body && typeof archive.body === 'object' ? Object.keys(archive.body).slice(0, 12) : null, measuresCount: measures.length, measures: measures.slice(0, 5).map(m => m.id) };
save('discover8i-measures.json', measures.slice(0, 20));

// chain 1 candidate: zz first object source
const zzQuery = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'object-2e18def6-79d7-4457-891b-c91e379fd1f8', mode: 'published', pageSize: 1 } } });
out.zz = { status: zzQuery.status, code: zzQuery.body?.code, totalRows: zzQuery.body?.totalRows, source: zzQuery.body?.rows?.[0]?.source ?? null, rowKeys: zzQuery.body?.rows?.[0] ? Object.keys(zzQuery.body.rows[0]) : null, valueKeys: zzQuery.body?.rows?.[0]?.values ? Object.keys(zzQuery.body.rows[0].values) : null };
const assets = await get('/data-api/assets?page=1&pageSize=100');
out.assets = { status: assets.status, pagination: assets.body?.pagination, summary: assets.body?.summary, firstKeys: assets.body?.items?.[0] ? Object.keys(assets.body.items[0]) : null, itemCount: Array.isArray(assets.body?.items) ? assets.body.items.length : null };
if (assets.body?.items) {
  const zzSource = out.zz.source;
  out.assetMatch = assets.body.items.filter(a => zzSource && (a.assetId === zzSource.assetId || a.datasetId === zzSource.datasetId)).map(a => ({ assetId: a.assetId, datasetId: a.datasetId, rowCount: a.rowCount, status: a.status }));
}

// chain 9 lists
out.governance = await get('/data-api/governance');
out.operations = await get('/data-api/operations');
out.computeRuns = await get('/data-api/compute/runs');
out.serviceCalls = await get('/data-api/service-calls?limit=5');

// chain 14 object page and measure
const partnerPage = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', page: 1, pageSize: 2 } } });
out.partnerPage = { status: partnerPage.status, code: partnerPage.body?.code, keys: partnerPage.body ? Object.keys(partnerPage.body) : null, page: partnerPage.body?.page, pageSize: partnerPage.body?.pageSize, totalRows: partnerPage.body?.totalRows, matchingCount: partnerPage.body?.matchingCount, rows: partnerPage.body?.rows?.length, complete: partnerPage.body?.complete, fields: partnerPage.body?.fields?.length, limits: partnerPage.body?.limits };
if (measures[0]?.id) {
  const measure = await call('/ontology-api/measures/query', { method: 'POST', body: { request: { measureId: measures[0].id, mode: 'published' } } });
  out.measure = { id: measures[0].id, status: measure.status, code: measure.body?.code, body: measure.body };
}

// chain 15 records
const records = [];
for (const typeId of ['partner', 'object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118']) {
  for (const objectId of ['partner-001', 'object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118']) {
    const rr = await call(`/data-api/records/${encodeURIComponent(typeId)}/${encodeURIComponent(objectId)}`);
    records.push({ typeId, objectId, status: rr.status, code: rr.body?.code, message: rr.body?.message, keys: rr.body && typeof rr.body === 'object' ? Object.keys(rr.body) : null, bytes: rr.bytes });
  }
}
out.records = records;

// chain 7 knowledge
const kSearch = await call('/knowledge-api/search', { method: 'POST', body: { query: '采购', limit: 3 } });
const kCombined = await call('/knowledge-api/combined', { method: 'POST', body: { query: '采购', limit: 3 } });
out.knowledge = {
  search: { status: kSearch.status, code: kSearch.body?.code, keys: kSearch.body ? Object.keys(kSearch.body) : null, bytes: kSearch.bytes, count: Array.isArray(kSearch.body?.results) ? kSearch.body.results.length : (Array.isArray(kSearch.body?.items) ? kSearch.body.items.length : null) },
  combined: { status: kCombined.status, code: kCombined.body?.code, keys: kCombined.body ? Object.keys(kCombined.body) : null, bytes: kCombined.bytes, count: Array.isArray(kCombined.body?.results) ? kCombined.body.results.length : (Array.isArray(kCombined.body?.items) ? kCombined.body.items.length : null) },
};

// chain 8 auth/forged
const anon = await rawFetch(`${API}/semantic-data-api/catalog`, { headers: { accept: 'application/json', origin: BASE } });
const anonObj = await rawFetch(`${API}/ontology-api/objects/query`, { method: 'POST', headers: { accept: 'application/json', origin: BASE }, body: { request: { objectId: 'partner', mode: 'published', pageSize: 1 } } });
const forged = '11111111-1111-4111-8111-111111111111';
const forgedAssets = await call('/data-api/assets?page=1&pageSize=1', { headers: { 'x-metaontoos-account-match': forged } });
const forgedObj = await call('/ontology-api/objects/query', { method: 'POST', headers: { 'x-metaontoos-account-match': forged }, body: { request: { objectId: 'partner', mode: 'published', pageSize: 1 } } });
const forgedMeasure = await call('/ontology-api/measures/query', { method: 'POST', headers: { 'x-metaontoos-account-match': forged }, body: { request: { measureId: measures[0]?.id ?? 'm', mode: 'published' } } });
const accounts = await get('/auth/accounts');
out.auth = {
  anon: { status: anon.status, code: (() => { try { return JSON.parse(anon.raw)?.code; } catch { return undefined; } })() },
  anonObj: { status: anonObj.status, body: (() => { try { return JSON.parse(anonObj.raw); } catch { return anonObj.raw?.slice(0, 120); } })() },
  forgedAssets: { status: forgedAssets.status, code: forgedAssets.body?.code, message: forgedAssets.body?.message },
  forgedObj: { status: forgedObj.status, code: forgedObj.body?.code, message: forgedObj.body?.message },
  forgedMeasure: { status: forgedMeasure.status, code: forgedMeasure.body?.code, message: forgedMeasure.body?.message },
  accounts: { status: accounts.status, count: Array.isArray(accounts.body) ? accounts.body.length : null, ids: Array.isArray(accounts.body) ? accounts.body.map(a => a.principalId ?? a.id) : null },
};

// chain 13 deep links
const links = [];
for (const p of ['/workbench/onto', '/workbench/data', '/workbench/app', '/workbench/shared', '/workbench/unknown', '/workbench']) {
  links.push({ path: p, ...(await get(p)) });
}
out.deepLinks = links.map(l => ({ path: l.path, status: l.status, location: l.headers?.location }));

// chain 12 headers anonymous
const home = await rawFetch(`${BASE}/login`, { headers: { accept: 'text/html' } });
out.securityHeaders = { status: home.status, headers: home.headers };

// chain 16
const config = await rawFetch(`${API}/auth/config`, { headers: { accept: 'application/json', origin: BASE } });
const session = await rawFetch(`${API}/auth/session`, { headers: { accept: 'application/json', origin: BASE } });
out.anonAuth = {
  config: { status: config.status, body: (() => { try { return JSON.parse(config.raw); } catch { return null; } })() },
  session: { status: session.status, body: (() => { try { return JSON.parse(session.raw); } catch { return null; } })() },
};

// chain 11 capability on existing app
const cap = await call('/application-api/capability', { method: 'POST', body: { appId: 'acb6ec56-66f2-461b-a041-498f579674f5', objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' } });
out.capability = { status: cap.status, code: cap.body?.code, eligibility: cap.body?.eligibility, executable: cap.body?.executable, body: cap.body };

save('discover8i.json', out);
console.log(JSON.stringify(out, null, 2));
