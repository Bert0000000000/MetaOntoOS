// E2E chain step 2c: is the materialized mapping visible through semantic read + published query?
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { login, makeCaller, save, slim, brief, EVID } from './lib.mjs';

const map = JSON.parse(readFileSync(join(EVID, 'chain-03-mapping.json'), 'utf8'));
const typeId = map.target.id;
const version = map.model.version;
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { typeId, version, steps: [] };
const log = (label, r, extra = {}) => {
  const item = { label, ...slim(r, extra) };
  out.steps.push(item);
  console.log(label, '->', r.status, r.ms + 'ms', brief(r.body, 300));
  return item;
};
const sem = await call(`/semantic-data-api/objects?modelId=local-ontology&version=${encodeURIComponent(version)}&typeId=${encodeURIComponent(typeId)}&page=1&pageSize=10`);
log('semantic.objects.type', sem, { total: sem.body?.pagination?.total, items: sem.body?.items?.length });
const semAll = await call('/semantic-data-api/objects?modelId=local-ontology&version=' + encodeURIComponent(version) + '&page=1&pageSize=5');
log('semantic.objects.all', semAll, { total: semAll.body?.pagination?.total });
const rels = await call('/semantic-data-api/relations?modelId=local-ontology&version=' + encodeURIComponent(version) + '&page=1&pageSize=5');
log('semantic.relations', rels, { total: rels.body?.pagination?.total });
const qPublished = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: typeId, mode: 'published', pageSize: 10 } } });
log('published.query.default', qPublished, { rows: qPublished.body?.rows?.length, matching: qPublished.body?.matchingCount, code: qPublished.body?.code });
const qVersion = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: typeId, mode: 'published', version: version, pageSize: 10 } } });
log('published.query.version', qVersion, { rows: qVersion.body?.rows?.length, matching: qVersion.body?.matchingCount, code: qVersion.body?.code });
const qAgg = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: typeId, mode: 'published', version: version, pageSize: 1, aggregates: [{ propertyId: map.target.properties[0].id, op: 'count' }] } } });
log('published.aggregate.count', qAgg, { aggregates: qAgg.body?.aggregates, matching: qAgg.body?.matchingCount, code: qAgg.body?.code });
const mat = await call(`/semantic-data-api/mapping/runs/${map.check.id}`);
log('mapping.run.receipt', mat, { statusValue: mat.body?.status, revision: mat.body?.revision, receipt: mat.body?.result?.receipt });
out.semanticTotalAfterMap = semAll.body?.pagination?.total ?? null;
out.mappingStatus = mat.body?.status;
save('chain-04-visibility.json', out);
console.log('saved chain-04-visibility.json');
