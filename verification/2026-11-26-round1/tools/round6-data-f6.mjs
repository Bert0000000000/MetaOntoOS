// Round6 F6 probe: visible, recoverable, no-half-success failure chain.
// 1) failed sync run keeps the last good version readable and exposes no rows;
// 2) credential/permission denial is explicit and creates nothing;
// 3) stale mapping version conflicts without object writes, then recovers on re-check.
import { openSession, save, waitRun } from './round6-data-lib.mjs';

const stamp = Date.now();
const DATASET = 'd73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d';
const FAILED_RUN = '9bdc225c-c8af-47d9-9bff-bcd71b70dff2';
const GOOD_RUN = '4b5f4774-a914-4255-be52-c2d00efa2f8b';
const CONFLICT_RUN = 'eedfdafd-c220-45d2-b272-2ce1ccef424f';
const RECOVERY_RUN = '56795ade-b424-411f-8bcb-3faf4fc8a3fd';
const MODEL = { modelId: 'local-ontology', version: 'snapshot-5', digest: '111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee' };
const TYPE = 'object-poc-finished-product';
const PROP = { code: 'property-poc-fp-code', name: 'property-poc-fp-name', cycle: 'property-poc-fp-cycle' };

const { call } = await openSession();
const steps = [];
const record = (name, response, extra = {}) => {
  const b = response?.body;
  const item = { name, status: response?.status ?? null, code: b?.code ?? b?.error?.code ?? null, message: b?.message ?? b?.error?.message ?? null, ...extra };
  steps.push(item);
  console.error(name, JSON.stringify(item).slice(0, 420));
  return item;
};
const api = async (name, prefix, method, path, body) => {
  const r = await call(prefix, method, path, body);
  return { r, item: record(name, r) };
};

// 1. Failed sync stays visible and does not replace the last good version.
const failedRun = await call('data-api', 'GET', `/integration/runs/${FAILED_RUN}`);
record('sync:failedRun', failedRun, { runStatus: failedRun.body?.run?.status, runError: failedRun.body?.run?.error ?? failedRun.body?.error, complete: failedRun.body?.run?.complete, rowCount: failedRun.body?.run?.rowCount });
const failedEvidence = await call('data-api', 'GET', `/integration/runs/${FAILED_RUN}/evidence`);
record('sync:failedEvidence', failedEvidence, { keys: Object.keys(failedEvidence.body || {}), complete: failedEvidence.body?.run?.complete, checkpoint: failedEvidence.body?.checkpoint ?? null, events: (failedEvidence.body?.events || []).map((e) => e.status) });
const dataset = await call('data-api', 'GET', `/integration/datasets/${DATASET}`);
record('sync:datasetAfterFailure', dataset, { currentRunId: dataset.body?.dataset?.currentRunId, revision: dataset.body?.dataset?.revision, rowCount: dataset.body?.dataset?.rowCount, mode: dataset.body?.dataset?.mode });
const goodRows = await call('data-api', 'GET', `/integration/datasets/${DATASET}/rows?runId=${GOOD_RUN}&page=1&pageSize=5`);
record('sync:lastGoodRows', goodRows, { total: goodRows.body?.pagination?.total, rows: goodRows.body?.rows ?? null, scope: goodRows.body?.scope });
const failedRows = await call('data-api', 'GET', `/integration/datasets/${DATASET}/rows?runId=${FAILED_RUN}&page=1&pageSize=5`);
record('sync:failedRunRows', failedRows);

// 2. Credential/permission denial is explicit and creates nothing.
const before = await call('data-api', 'GET', '/integration/sources');
const deniedName = `round6-f6-denied-${stamp}`;
const denied = await call('data-api', 'POST', '/integration/sources', {
  requestId: crypto.randomUUID(),
  name: deniedName,
  description: 'round6 F6 credential denial probe',
  status: 'active',
  config: {
    url: 'http://127.0.0.1:3137/items', method: 'GET', query: {}, body: null,
    auth: { kind: 'bearer', credentialRef: `round6-missing-cred-${stamp}` },
    recordsPath: '/data', keyPath: '', pagination: { kind: 'none' },
  },
});
record('permission:createWithMissingCredential', denied);
const after = await call('data-api', 'GET', '/integration/sources');
record('permission:sourceCountAfterDenial', after, {
  before: (before.body?.items || []).length,
  after: (after.body?.items || []).length,
  leaked: (after.body?.items || []).some((s) => s.name === deniedName),
});

// 3. Version conflict without object writes, then recovery on a fresh check.
const csv = ['编号,名称,金额', 'R6-F6-1,Alpha,100', 'R6-F6-2,Beta,200', 'R6-F6-3,Gamma,300'].join('\n');
const assetName = `round6-f6-${stamp}.csv`;
const imported = await call('data-api', 'POST', '/integration/imports', {
  requestId: crypto.randomUUID(),
  files: [{ name: assetName, base64: Buffer.from(csv, 'utf8').toString('base64') }],
});
record('mapping:import', imported, { assetIds: imported.body?.assetIds ?? null });
const assetId = imported.body?.assetIds?.[0];
const ctx = await call('semantic-data-api', 'GET', '/mapping/context');
const asset = (ctx.body?.sources || []).find((s) => s.assetId === assetId);
record('mapping:asset', ctx, { datasetId: asset?.datasetId, runId: asset?.runId, assetRevision: asset?.assetRevision, rowCount: asset?.rowCount });
const planFor = (fields) => ({ datasetId: asset.datasetId, sourceRunId: asset.runId, assetId: asset.assetId, assetRevision: asset.assetRevision, model: MODEL, typeId: TYPE, identityColumnId: 'column-1', fields });
const planA = planFor([
  { propertyId: PROP.code, columnId: 'column-1', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-2', conversion: 'string' },
  { propertyId: PROP.cycle, columnId: 'column-3', conversion: 'number' },
]);
const planB = planFor([
  { propertyId: PROP.code, columnId: 'column-1', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-3', conversion: 'string' },
  { propertyId: PROP.cycle, columnId: 'column-3', conversion: 'number' },
]);
const check = async (name, plan, previousRunId) => {
  const r = await call('semantic-data-api', 'POST', '/mapping/checks', { requestId: crypto.randomUUID(), plan, ...(previousRunId ? { previousRunId } : {}) });
  record(name, r, { runId: r.body?.id, runStatus: r.body?.status, summary: r.body?.summary });
  return r.body;
};
const apply = async (name, runId, revision) => {
  const r = await call('semantic-data-api', 'POST', `/mapping/runs/${runId}/apply`, { revision });
  record(name, r, { state: r.body?.state, operationId: r.body?.operationId, receipt: r.body?.receipt, actualRevision: r.body?.actualRevision });
  return r.body;
};
const runs = await call('semantic-data-api', 'GET', '/mapping/runs?pageSize=50');
const assetRuns = (runs.body?.items || []).filter((i) => i.assetId === assetId || (i.plan && i.plan.assetId === assetId));
record('mapping:listAssetRuns', runs, { assetRunCount: assetRuns.length });
const objectIdsOf = async () => {
  const r = await call('semantic-data-api', 'GET', `/objects?modelId=${MODEL.modelId}&version=${MODEL.version}&typeId=${TYPE}&pageSize=50`);
  return (r.body?.items || []).filter((o) => o.source?.assetId === assetId);
};
const snapshot = async (name) => {
  const items = await objectIdsOf();
  record(name, { status: 200, body: {} }, { objects: items.map((o) => ({ objectId: o.objectId, revision: o.revision, values: o.values, planDigest: o.source?.planDigest, mappingRunId: o.source?.mappingRunId, row: o.source?.row })) });
  return items;
};

const planC = planFor([
  { propertyId: PROP.code, columnId: 'column-2', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-1', conversion: 'string' },
  { propertyId: PROP.cycle, columnId: 'column-3', conversion: 'number' },
]);
const planD = planFor([
  { propertyId: PROP.code, columnId: 'column-2', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-3', conversion: 'string' },
  { propertyId: PROP.cycle, columnId: 'column-3', conversion: 'number' },
]);
const run1 = await check('mapping:checkA', planA);
await apply('mapping:applyA', run1.id, 0);
await snapshot('mapping:objectsAfterA');
// Two mapping versions are pre-checked against the same graph revision, then only one is committed.
const runC = await check('mapping:checkC', planC);
const runD = await check('mapping:checkD', planD, runC.id);
await apply('mapping:applyC', runC.id, 0);
await snapshot('mapping:objectsAfterC');
const stale = await apply('mapping:applyD-stale', runD.id, 0);
await snapshot('mapping:objectsAfterConflict');
const runConf = await call('semantic-data-api', 'GET', `/mapping/runs/${runD.id}`);
record('mapping:conflictRunRecord', runConf, { runStatus: runConf.body?.status, revision: runConf.body?.revision, outcome: runConf.body?.outcome });
const recovered = await check('mapping:checkDRecovery', planD, runC.id);
await apply('mapping:applyDRecovery', recovered.id, 0);
await snapshot('mapping:objectsAfterRecovery');

// Historical read-back of the earlier C2 conflict/recovery chain (same fixed instance).
for (const [name, id] of [['mapping:priorConflictRun', CONFLICT_RUN], ['mapping:priorRecoveryRun', RECOVERY_RUN]]) {
  const r = await call('semantic-data-api', 'GET', `/mapping/runs/${id}`);
  record(name, r, { runStatus: r.body?.status, revision: r.body?.revision, outcome: r.body?.outcome });
}
const priorBadge = await waitRun(call, FAILED_RUN, { timeoutMs: 2000 });
steps.push({ name: 'sync:waitRunTerminal', status: priorBadge.status, states: priorBadge.states, runStatus: priorBadge.body?.run?.status ?? null });

const file = save(`f6-${stamp}.json`, { stamp, dataset: DATASET, failedRun: FAILED_RUN, goodRun: GOOD_RUN, assetId, steps });
console.log(JSON.stringify({ stamp, file, stepCount: steps.length, chain: steps.map((s) => ({ name: s.name, status: s.status, code: s.code, runStatus: s.runStatus, state: s.state, total: s.total, before: s.before, after: s.after })) }, null, 1));
process.exit(0);
