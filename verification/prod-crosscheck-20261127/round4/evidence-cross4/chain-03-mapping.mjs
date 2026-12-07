// E2E chain step 2b: field mapping check + apply for the freshly imported asset.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { login, makeCaller, save, slim, brief, EVID } from './lib.mjs';

const imp = JSON.parse(readFileSync(join(EVID, 'chain-01-import.json'), 'utf8'));
const assetId = imp.assetId;
const source = imp.mappingSource;
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { assetId, steps: [] };
const log = (label, r, extra = {}) => {
  const item = { label, ...slim(r, extra) };
  out.steps.push(item);
  console.log(label, '->', r.status, r.ms + 'ms', brief(r.body, 260));
  return item;
};

const activeR = await call('/ontology-kernel-api/models/active');
const active = activeR.body;
const model = { modelId: active.definition.modelId, version: active.definition.version, digest: active.digest };
const target = (active.definition.objectTypes ?? []).find(o => o.id === 'object-excel-demo-workshop-1015');
if (!target) throw new Error('target type missing from active model');
out.model = model;
out.target = { id: target.id, properties: (target.properties ?? []).map(p => ({ id: p.id, kind: p.kind, required: p.required })) };
console.log('model', JSON.stringify(model));
console.log('target', JSON.stringify(out.target));

const fields = [
  { propertyId: target.properties[0].id, columnId: 'column-1', conversion: target.properties[0].kind },
  ...(target.properties[1] ? [{ propertyId: target.properties[1].id, columnId: 'column-2', conversion: target.properties[1].kind }] : []),
];
const plan = {
  datasetId: source.datasetId,
  sourceRunId: source.runId,
  model,
  typeId: target.id,
  identityColumnId: 'column-1',
  fields,
  ruleIds: [],
  assetId,
  assetRevision: 0,
};
out.plan = plan;
const check = await call('/semantic-data-api/mapping/checks', { method: 'POST', body: { requestId: randomUUID(), plan } });
log('mapping.check', check, { runId: check.body?.id, statusValue: check.body?.status, revision: check.body?.revision, issues: check.body?.issues?.length, objects: check.body?.result?.objects });
out.check = check.body;
const runId = check.body?.id;

// negatives around the same run (must not alter it)
if (runId) {
  log('mapping.apply.wrongRevision', await call(`/semantic-data-api/mapping/runs/${runId}/apply`, { method: 'POST', body: { revision: 999 } }));
  const badPlan = { ...plan, fields: [{ propertyId: 'no-such-property', columnId: 'column-1', conversion: 'string' }] };
  log('mapping.check.unknownProperty', await call('/semantic-data-api/mapping/checks', { method: 'POST', body: { requestId: randomUUID(), plan: badPlan } }));
  const badType = { ...plan, fields: [{ ...fields[0], conversion: 'number' }] };
  log('mapping.check.wrongConversion', await call('/semantic-data-api/mapping/checks', { method: 'POST', body: { requestId: randomUUID(), plan: badType } }));
  log('mapping.check.badSourceRun', await call('/semantic-data-api/mapping/checks', { method: 'POST', body: { requestId: randomUUID(), plan: { ...plan, sourceRunId: randomUUID() } } }));
  log('mapping.check.queryParam', await call('/semantic-data-api/mapping/checks?x=1', { method: 'POST', body: { requestId: randomUUID(), plan } }));
  const runNow = await call(`/semantic-data-api/mapping/runs/${runId}`);
  log('mapping.run.afterNegatives', runNow, { statusValue: runNow.body?.status, revision: runNow.body?.revision });
  out.afterNegatives = { status: runNow.body?.status, revision: runNow.body?.revision, attempts: runNow.body?.attempts ?? runNow.body?.result?.attempts };
  if (runNow.body?.status === 'ready') {
    const apply = await call(`/semantic-data-api/mapping/runs/${runId}/apply`, { method: 'POST', body: { revision: runNow.body.revision } });
    log('mapping.apply', apply, { statusValue: apply.body?.status, revision: apply.body?.revision, committed: apply.body?.result?.committed, issues: apply.body?.issues?.length });
    out.apply = apply.body;
    const replay = await call(`/semantic-data-api/mapping/runs/${runId}/apply`, { method: 'POST', body: { revision: apply.body?.revision } });
    log('mapping.apply.replay', replay);
    const after = await call(`/semantic-data-api/mapping/runs/${runId}`);
    log('mapping.run.afterApply', after, { statusValue: after.body?.status, revision: after.body?.revision });
    const cov = await call(`/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(assetId)}`);
    log('mapping.coverage.afterApply', cov);
    out.coverageAfter = cov.body;
  }
  if (runId && runNow.body?.status !== 'ready') {
    out.blockedApply = { status: runNow.body?.status, issues: runNow.body?.issues };
  }
}
save('chain-03-mapping.json', out);
console.log('saved chain-03-mapping.json');
