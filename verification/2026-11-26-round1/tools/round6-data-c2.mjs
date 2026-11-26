// Round6 C2/C10/F6 probe: asset technical mapping -> versioned commit, unknown-field rejection,
// stale-version conflict without half-write, and recovery. Writes evidence only.
import { openSession, save, brief } from './round6-data-lib.mjs';

const stamp = Date.now();
const csv = [
  '编号,名称,金额',
  'R6-1001,Alpha,100',
  'R6-1002,Beta,200',
  'R6-1003,Gamma,300',
].join('\n');
const MODEL = { modelId: 'local-ontology', version: 'snapshot-5' };
const TYPE = 'object-poc-finished-product';
const PROP = {
  code: 'property-poc-fp-code',
  name: 'property-poc-fp-name',
  cycle: 'property-poc-fp-cycle',
};

const { call } = await openSession();
const steps = [];
const record = (name, response, extra = {}) => {
  const body = response?.body;
  const item = {
    name,
    status: response?.status ?? null,
    code: body?.code ?? body?.error?.code ?? null,
    message: body?.message ?? body?.error?.message ?? null,
    ...extra,
  };
  steps.push(item);
  console.error(name, JSON.stringify(item).slice(0, 500));
  return item;
};
const json = async (name, method, path, body) => {
  const response = await call('semantic-data-api', method, path, body);
  return { response, item: record(name, response) };
};

async function context() {
  const r = await call('semantic-data-api', 'GET', '/mapping/context');
  return r.body;
}
async function importCsv(name) {
  const r = await call('data-api', 'POST', '/integration/imports', {
    requestId: crypto.randomUUID(),
    files: [{ name, base64: Buffer.from(csv, 'utf8').toString('base64') }],
  });
  record(`import:${name}`, r, { assetIds: r.body?.assetIds ?? null });
  return r.body?.assetIds?.[0] ?? null;
}
function planFor(asset, fields) {
  return {
    datasetId: asset.datasetId,
    sourceRunId: asset.runId,
    assetId: asset.assetId,
    assetRevision: asset.assetRevision,
    model: MODEL,
    typeId: TYPE,
    identityColumnId: 'column-1',
    fields,
  };
}
async function check(name, plan, previousRunId) {
  const { response, item } = await json(name, 'POST', '/mapping/checks', {
    requestId: crypto.randomUUID(),
    plan,
    ...(previousRunId ? { previousRunId } : {}),
  });
  const run = response.body;
  item.runId = run?.id ?? null;
  item.runStatus = run?.status ?? null;
  item.planDigest = run?.planDigest ?? run?.input?.planDigest ?? null;
  item.revision = run?.revision ?? null;
  item.summary = run?.summary ?? null;
  item.issueCodes = (run?.issues ?? []).map((i) => i.code);
  return { response, run };
}
async function apply(name, runId, revision) {
  const { response } = await json(name, 'POST', `/mapping/runs/${runId}/apply`, { revision });
  const item = steps[steps.length - 1];
  item.state = response.body?.state ?? null;
  item.operationId = response.body?.operationId ?? null;
  item.receipt = response.body?.receipt ?? null;
  item.actualRevision = response.body?.actualRevision ?? null;
  return response;
}
async function getRun(name, runId) {
  const { response } = await json(name, 'GET', `/mapping/runs/${runId}`);
  const run = response.body;
  const item = steps[steps.length - 1];
  item.runStatus = run?.status ?? null;
  item.revision = run?.revision ?? null;
  item.summary = run?.summary ?? null;
  item.outcome = run?.outcome ?? run?.result ?? null;
  return run;
}
async function objectsSnapshot(name, objectIds) {
  const { response } = await json(name, 'GET', `/objects?modelId=${MODEL.modelId}&version=${MODEL.version}&typeId=${TYPE}&pageSize=50`);
  const items = (response.body?.items ?? []).filter((o) => objectIds.includes(o.objectId));
  const item = steps[steps.length - 1];
  item.count = items.length;
  item.objects = items.map((o) => ({ objectId: o.objectId, revision: o.revision, values: o.values, source: o.source }));
  return items;
}

// A. Import isolated asset and resolve mapping context.
const assetId = await importCsv(`round6-map-${stamp}.csv`);
const ctx = await context();
const assets = (ctx.sources || []).filter((s) => s.kind === 'asset' && s.assetId === assetId);
const asset = assets[0];
const target = (ctx.targets || []).find((t) => t.model.modelId === MODEL.modelId && t.model.version === MODEL.version);
const type = target?.objectTypes?.find((t) => t.id === TYPE);
steps.push({ name: 'context', status: ctx ? 200 : null, asset: asset ? { assetId: asset.assetId, datasetId: asset.datasetId, runId: asset.runId, assetRevision: asset.assetRevision, rowCount: asset.rowCount, columns: asset.columns.map((c) => c.id) } : null, typeFound: Boolean(type), modelDigest: target?.model?.digest ?? null });
MODEL.digest = target?.model?.digest;
console.error('context', JSON.stringify(steps[steps.length - 1]).slice(0, 700));

const plan1 = planFor(asset, [
  { propertyId: PROP.code, columnId: 'column-1', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-2', conversion: 'string' },
  { propertyId: PROP.cycle, columnId: 'column-3', conversion: 'number' },
]);

// B. Save mapping v1.
const { run: run1 } = await check('check:v1', plan1);
const objectIds = [];
if (run1?.status === 'ready') {
  await apply('apply:v1', run1.id, 0);
  await getRun('getRun:v1', run1.id);
  const objs = await objectsSnapshot('objects:v1', await discoverObjectIds());
  objectIds.push(...objs.map((o) => o.objectId));
}
async function discoverObjectIds() {
  const r = await call('semantic-data-api', 'GET', `/objects?modelId=${MODEL.modelId}&version=${MODEL.version}&typeId=${TYPE}&pageSize=50`);
  return (r.body?.items ?? []).map((o) => o.objectId);
}

// C. Two pre-checked mapping versions (v2 vs v3) that both saw v1 revisions.
const plan2 = planFor(asset, [
  { propertyId: PROP.code, columnId: 'column-1', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-3', conversion: 'string' },
  { propertyId: PROP.cycle, columnId: 'column-3', conversion: 'number' },
]);
const plan3 = planFor(asset, [
  { propertyId: PROP.code, columnId: 'column-2', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-3', conversion: 'string' },
  { propertyId: PROP.cycle, columnId: 'column-3', conversion: 'number' },
]);
const { run: run2 } = await check('check:v2', plan2, run1?.id);
const { run: run3 } = await check('check:v3', plan3, run1?.id);

// D. Commit v2, then the stale v3 must be rejected as a version conflict without touching objects.
if (run2?.status === 'ready') {
  await apply('apply:v2', run2.id, 0);
  await getRun('getRun:v2', run2.id);
  await objectsSnapshot('objects:v2', objectIds);
}
const conflict = await apply('apply:v3-stale', run3.id, 0);
await getRun('getRun:v3', run3.id);
await objectsSnapshot('objects:v3-after-conflict', objectIds);

// E. Recovery: re-check v3 content against the new revision, then commit.
const { run: run4 } = await check('check:v4-recovery', plan3, run2?.id);
if (run4?.status === 'ready') {
  await apply('apply:v4-recovery', run4.id, 0);
  await getRun('getRun:v4', run4.id);
  await objectsSnapshot('objects:v4', objectIds);
}

// F. Explicit rejections: unknown source column and unknown target property.
const planUnknownColumn = planFor(asset, [
  { propertyId: PROP.code, columnId: 'column-1', conversion: 'string' },
  { propertyId: PROP.name, columnId: 'column-99', conversion: 'string' },
]);
const planUnknownProperty = planFor(asset, [
  { propertyId: PROP.code, columnId: 'column-1', conversion: 'string' },
  { propertyId: 'property-round6-not-exists', columnId: 'column-2', conversion: 'string' },
]);
await check('reject:unknown-column', planUnknownColumn);
await check('reject:unknown-property', planUnknownProperty);
const { response: unknownKey } = await json('reject:unknown-plan-key', 'POST', '/mapping/checks', {
  requestId: crypto.randomUUID(),
  plan: { ...plan1, round6UnknownKey: true },
});
steps[steps.length - 1].status = unknownKey.status;

// G. Recovery after an explicit stale-revision apply on a fresh ready run.
const { run: run5 } = await check('check:v5', plan1, run4?.id ?? run2?.id);
if (run5?.status === 'ready') {
  await apply('apply:v5-wrong-revision', run5.id, 7);
  await apply('apply:v5-correct-revision', run5.id, 0);
  await getRun('getRun:v5', run5.id);
  await objectsSnapshot('objects:v5', objectIds);
}

const finalResponses = await call('semantic-data-api', 'GET', '/mapping/runs?pageSize=50&status=conflict');
steps.push({ name: 'list:conflictRuns', status: finalResponses.status, count: (finalResponses.body?.items ?? []).length, codes: (finalResponses.body?.items ?? []).map((i) => i.status) });

const file = save(`c2-${stamp}.json`, { stamp, assetId, datasetId: asset?.datasetId, objectIds, steps });
console.log(JSON.stringify({ stamp, file, assetId, objectIds, stepCount: steps.length, steps: steps.map((s) => ({ name: s.name, status: s.status, code: s.code, runStatus: s.runStatus, state: s.state, revision: s.revision })) }, null, 1));
process.exit(0);
