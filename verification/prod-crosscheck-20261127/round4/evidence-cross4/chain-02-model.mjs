// E2E chain step 2: read model, mapping coverage and pick a draft/release strategy.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { login, makeCaller, save, slim, brief, EVID } from './lib.mjs';

const imp = JSON.parse(readFileSync(join(EVID, 'chain-01-import.json'), 'utf8'));
const assetId = imp.assetId;
const source = imp.mappingSource;
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { assetId, source, steps: [] };
const log = (label, r, extra = {}) => {
  const item = { label, ...slim(r, extra) };
  out.steps.push(item);
  console.log(label, '->', r.status, r.ms + 'ms', brief(r.body, 200));
  return item;
};

const coverage = await call(`/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(assetId)}`);
log('mapping.coverage', coverage);
out.coverage = coverage.body;
const runs = await call(`/semantic-data-api/mapping/runs?assetId=${encodeURIComponent(assetId)}&page=1&pageSize=20`);
log('mapping.runs', runs);
out.runs = runs.body;

const active = await call('/ontology-kernel-api/models/active');
log('kernel.active', active, { revision: active.body?.revision, digest: active.body?.digest });
const def = active.body?.definition;
out.active = {
  modelId: active.body?.modelId, version: active.body?.version, revision: active.body?.revision,
  digest: active.body?.digest, status: active.body?.status,
};
out.objectTypes = (def?.objectTypes ?? []).map(o => ({
  id: o.id, name: o.name, key: o.key,
  properties: (o.properties ?? []).map(p => ({ id: p.id, name: p.name, kind: p.kind, required: p.required })),
}));
out.partner = out.objectTypes.find(o => o.id === 'partner');
out.smallTypes = out.objectTypes.filter(o => o.properties.length <= 4);
console.log('active', JSON.stringify(out.active));
console.log('partner', JSON.stringify(out.partner));
const working = def?.sections?.source?.working ?? {};
out.working = { objects: (working.objects ?? []).length, relations: (working.relations ?? []).length, bindings: (working.bindings ?? []).length, identityRules: (working.identityRules ?? []).length };
console.log('working', JSON.stringify(out.working));
const bindings = (working.bindings ?? []).filter(b => ['partner', 'equipment', 'inventory'].includes(b.objectId));
out.bindingsSample = bindings.map(b => ({ objectId: b.objectId, source: b.source, datasetId: b.datasetId, fields: (b.fields ?? []).length }));
console.log('bindings', JSON.stringify(out.bindingsSample));
const models = await call('/ontology-kernel-api/models');
log('kernel.models', models);
out.models = (models.body?.items ?? models.body?.models ?? []).map(m => ({ modelId: m.modelId, version: m.version, revision: m.revision, status: m.status, active: m.active }));
console.log('models', JSON.stringify(out.models));
save('chain-02-model.json', out);
console.log('saved chain-02-model.json');
