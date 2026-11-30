import { login, makeCaller, save, rawFetch, API, BASE, ACCOUNT } from './lib.mjs';

const { cookie } = await login();
const call = makeCaller(cookie);
const out = {};

const semZz = await call('/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=object-2e18def6-79d7-4457-891b-c91e379fd1f8&page=1&pageSize=1');
out.semZz = { status: semZz.status, code: semZz.body?.code, pagination: semZz.body?.pagination, itemKeys: semZz.body?.items?.[0] ? Object.keys(semZz.body.items[0]) : null, item: semZz.body?.items?.[0], model: semZz.body?.model, dataRevision: semZz.body?.dataRevision };
const semPartner = await call('/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=10');
out.semPartner = { status: semPartner.status, code: semPartner.body?.code, pagination: semPartner.body?.pagination, items: semPartner.body?.items?.map(i => ({ id: i.id, typeId: i.typeId, revision: i.revision, values: i.values, source: i.source ? Object.keys(i.source) : null })) };
save('discover8i2-semantic.json', { zz: semZz.body, partner: semPartner.body });

const archive = await call('/ontology-api/archive/model');
out.archive = { status: archive.status, bodyKeys: archive.body && typeof archive.body === 'object' ? Object.keys(archive.body) : null, modelKeys: archive.body?.model && typeof archive.body.model === 'object' ? Object.keys(archive.body.model) : null, workingKeys: archive.body?.model?.working && typeof archive.body.model.working === 'object' ? Object.keys(archive.body.model.working) : null, measures: archive.body?.model?.working?.measures?.length ?? archive.body?.model?.measures?.length ?? null };

const assets = await call('/data-api/assets?page=1&pageSize=50');
out.assets = { status: assets.status, code: assets.body?.code, message: assets.body?.message, pagination: assets.body?.pagination, summary: assets.body?.summary, itemCount: Array.isArray(assets.body?.items) ? assets.body.items.length : null, itemKeys: assets.body?.items?.[0] ? Object.keys(assets.body.items[0]) : null };
if (Array.isArray(assets.body?.items) && semZz.body?.items?.[0]) {
  const src = semZz.body.items[0].source;
  out.assetMatch = assets.body.items.filter(a => src?.assetId === a.assetId || src?.datasetId === a.datasetId).map(a => ({ assetId: a.assetId, datasetId: a.datasetId, rowCount: a.rowCount, status: a.status, kind: a.kind }));
  out.zzSource = src;
}

const records = [];
for (const item of (semPartner.body?.items ?? []).slice(0, 3)) {
  const rr = await call(`/data-api/records/${encodeURIComponent(item.typeId)}/${encodeURIComponent(item.id)}`);
  records.push({ typeId: item.typeId, objectId: item.id, status: rr.status, code: rr.body?.code, keys: rr.body && typeof rr.body === 'object' ? Object.keys(rr.body) : null, typeIdBody: rr.body?.typeId, objectIdBody: rr.body?.objectId, revision: rr.body?.revision, values: rr.body?.values });
  const hi = await call(`/data-api/records/${encodeURIComponent(item.typeId)}/${encodeURIComponent(item.id)}/history?limit=5`);
  records[records.length - 1].history = { status: hi.status, code: hi.body?.code, keys: hi.body && typeof hi.body === 'object' ? Object.keys(hi.body) : null, count: Array.isArray(hi.body?.items) ? hi.body.items.length : null };
}
out.records = records;

const forged = '11111111-1111-4111-8111-111111111111';
const h = { accept: 'application/json', origin: BASE, cookie, 'x-metaontoos-account-match': forged };
const forgedAssets = await rawFetch(`${API}/data-api/assets?page=1&pageSize=25`, { headers: h });
const forgedObj = await rawFetch(`${API}/ontology-api/objects/query`, { method: 'POST', headers: h, body: { request: { objectId: 'partner', mode: 'published', pageSize: 1 } } });
const forgedMeasure = await rawFetch(`${API}/ontology-api/measures/query`, { method: 'POST', headers: h, body: { request: { measureId: 'm', mode: 'draft' } } });
out.forged = {
  assets: { status: forgedAssets.status, code: JSON.parse(forgedAssets.raw || '{}')?.code, message: JSON.parse(forgedAssets.raw || '{}')?.message },
  obj: { status: forgedObj.status, code: JSON.parse(forgedObj.raw || '{}')?.code, message: JSON.parse(forgedObj.raw || '{}')?.message },
  measure: { status: forgedMeasure.status, code: JSON.parse(forgedMeasure.raw || '{}')?.code, message: JSON.parse(forgedMeasure.raw || '{}')?.message },
};

const accounts = await call('/auth/accounts');
out.accounts = { status: accounts.status, keys: accounts.body && typeof accounts.body === 'object' ? Object.keys(accounts.body) : null, body: accounts.body };

const links = [];
for (const p of ['/metaontoos-platform/workbench/onto', '/metaontoos-platform/workbench/data', '/metaontoos-platform/workbench/app', '/metaontoos-platform/workbench/shared', '/metaontoos-platform/workbench/unknown', '/metaontoos-platform/workbench', '/workbench/onto']) {
  const r = await rawFetch(BASE + p, { headers: { accept: 'text/html', cookie } });
  links.push({ path: p, status: r.status, location: r.headers?.location, contentType: r.headers?.['content-type'] });
}
out.links = links;

save('discover8i2.json', out);
console.log(JSON.stringify(out, null, 2));
