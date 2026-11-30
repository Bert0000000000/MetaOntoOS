// Round7 #85 probe: materialize >1000 objects into the dedicated ZZ verification type,
// then serve them through a filtered semantic data service and check exact totals / offset windows.
import { randomUUID } from 'node:crypto';
import { login, makeCaller, save, slim, uniq } from './lib.mjs';

const tag = process.env.R7_TAG || uniq('r7big');
const ROWS = 1200;
const MATCH_EVERY = 4; // 300 matches
const typeId = 'object-2e18def6-79d7-4457-891b-c91e379fd1f8';
const propertyId = 'property-33acbd1b-96a4-4c2e-bea1-c7e3c6db815f';
const steps = [];
const record = (id, r, extra = {}) => { steps.push({ id, ...slim(r, extra) }); console.log(id, r.status, r.ms + 'ms', r.bytes, extra.note ?? ''); return r; };

const session = await login();
const call = makeCaller(session.cookie);
const state = { tag, loginStatus: session.status, rows: ROWS, matchEvery: MATCH_EVERY, steps };

// --- baseline: kernel model list (workspaceActive), semantic state before ---
const models = record('kernel.models.before', await call('/ontology-kernel-api/models'));
state.modelsBefore = (models.body?.items ?? models.body?.models ?? []).map(m => ({
  modelId: m.modelId, version: m.version, workspaceActive: m.workspaceActive, active: m.active, digest: m.digest,
}));
const sem0 = record('semantic.zz.before', await call(`/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=${typeId}&page=1&pageSize=5`));
state.semanticBefore = { status: sem0.status, total: sem0.body?.pagination?.total, dataRevision: sem0.body?.dataRevision };

// --- 1. CSV with ROWS unique rows; every 4th row carries TARGET ---
const lines = ['编号,名称,备注'];
for (let i = 1; i <= ROWS; i += 1) {
  const id = `${tag.toUpperCase()}-${String(i).padStart(4, '0')}`;
  const name = i % MATCH_EVERY === 0 ? `TARGET-${id}` : `FILLER-${id}`;
  lines.push(`${id},${name},round7-big`);
}
const csv = lines.join('\r\n');
state.csvBytes = Buffer.byteLength(csv);
const imp = record('import.csv.big', await call('/data-api/integration/imports', {
  method: 'POST',
  body: { requestId: randomUUID(), files: [{ name: `${tag}.csv`, base64: Buffer.from(csv, 'utf8').toString('base64') }] },
}));
state.import = { status: imp.status, body: imp.body };
if (imp.status !== 200) { save('flow85-cross7.json', state); process.exit(0); }
const assetIds = imp.body?.assetIds ?? [];

// --- 2. mapping context ---
const ctx = record('mapping.context', await call('/semantic-data-api/mapping/context'));
const sources = ctx.body?.sources ?? [];
const asset = sources.filter(s => s.kind === 'asset').find(s => assetIds.includes(s.assetId));
state.mappingSource = asset ? {
  datasetId: asset.datasetId, datasetName: asset.datasetName, runId: asset.runId, assetId: asset.assetId,
  assetRevision: asset.assetRevision, rowCount: asset.rowCount, columns: asset.columns,
} : null;
if (!asset) { state.error = 'imported asset not found'; save('flow85-cross7.json', state); process.exit(0); }

const target = (ctx.body?.targets ?? []).find(t => t.model?.modelId === 'local-ontology' && t.model?.version === 'snapshot-5');
const plan = {
  datasetId: asset.datasetId,
  sourceRunId: asset.runId,
  assetId: asset.assetId,
  assetRevision: asset.assetRevision,
  model: { modelId: 'local-ontology', version: 'snapshot-5', digest: target?.model?.digest },
  typeId,
  identityColumnId: 'column-1',
  fields: [{ propertyId, columnId: 'column-2', conversion: 'string' }],
};
state.plan = plan;

// --- 3. mapping check + apply ---
const check = record('mapping.check.big', await call('/semantic-data-api/mapping/checks', { method: 'POST', body: { requestId: randomUUID(), plan } }));
state.mappingCheck = { status: check.status, body: check.body };
if (check.status !== 200 || check.body?.status !== 'ready') { save('flow85-cross7.json', state); process.exit(0); }
const apply = record('mapping.apply.big', await call(`/semantic-data-api/mapping/runs/${check.body.id}/apply`, { method: 'POST', body: { revision: check.body.revision } }));
state.mappingApply = { status: apply.status, body: apply.body };

// --- 4. semantic read after materialization ---
const sem1 = record('semantic.zz.after', await call(`/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=${typeId}&page=1&pageSize=5`));
state.semanticAfter = { status: sem1.status, total: sem1.body?.pagination?.total, dataRevision: sem1.body?.dataRevision };

// --- 5. create + publish a filtered service over the ZZ type ---
const serviceName = `${tag}-#85 多页过滤复测`;
const created = record('service.create', await call('/data-api/services', {
  method: 'POST',
  body: {
    name: serviceName,
    definition: {
      source: { id: 'local-ontology', kind: 'semantic', typeId, modelVersion: 'snapshot-5' },
      columns: ['objectId', propertyId],
      filters: [{ columnId: propertyId, op: 'contains', value: 'TARGET' }],
      maxRows: 50,
    },
  },
}));
state.serviceCreate = { status: created.status, body: created.body };
const serviceId = created.body?.id ?? created.body?.service?.id;
if (!serviceId) { save('flow85-cross7.json', state); process.exit(0); }
state.serviceId = serviceId;

const published = record('service.publish', await call(`/data-api/services/${serviceId}/publish`, { method: 'POST', body: {} }));
state.servicePublish = { status: published.status, body: published.body };

const consumerId = 'cross7-big-operator';
const registered = record('service.consumer.register', await call(`/data-api/services/${serviceId}/consumers`, {
  method: 'POST', body: { consumerId, label: 'round7 #85 多页过滤复测', quotaPerHour: 200 },
}));
state.consumerRegister = { status: registered.status, body: registered.body };
const approved = record('service.consumer.approve', await call(`/data-api/services/${serviceId}/consumers/${consumerId}/approve`, { method: 'POST', body: {} }));
state.consumerApprove = { status: approved.status, body: approved.body };

// --- 6. invoke: page 1, page 2, page 1 again (stability) ---
const view = (r) => ({
  status: r.status,
  complete: r.body?.complete,
  pagination: r.body?.pagination,
  rows: (r.body?.rows ?? []).map(x => ({ row: x.row, values: x.values })),
  evidenceSource: r.body?.invocation?.evidence?.source,
  invocationStatus: r.body?.invocation?.status,
  errorCode: r.body?.invocation?.errorCode,
  message: r.body?.message,
});
const invoke = async (label, page) => {
  const r = await call(`/data-api/services/${serviceId}/invoke`, {
    method: 'POST', body: { requestId: randomUUID(), consumerId, page, pageSize: 50 },
  });
  const v = view(r);
  state[label] = v;
  console.log(label, r.status, JSON.stringify(v.pagination ?? v.message ?? ''));
  return v;
};
const page1 = await invoke('invokePage1', 1);
const page2 = await invoke('invokePage2', 2);
const page1b = await invoke('invokePage1Repeat', 1);

// --- 7. semantic state after invocations (revision stability) ---
const sem2 = record('semantic.zz.final', await call(`/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=${typeId}&page=1&pageSize=5`));
state.semanticFinal = { status: sem2.status, total: sem2.body?.pagination?.total, dataRevision: sem2.body?.dataRevision };

// --- 8. expected checks ---
const expectedTotal = Math.floor(ROWS / MATCH_EVERY);
const firstRows = page1.rows.map(x => x.row);
const secondRows = page2.rows.map(x => x.row);
const repeatSame = JSON.stringify(page1.rows) === JSON.stringify(page1b.rows);
state.checks = {
  expectedTotal,
  totalExact: page1.pagination?.total === expectedTotal && page2.pagination?.total === expectedTotal,
  complete: page1.complete === true && page2.complete === true && page1b.complete === true,
  scannedAllPages: page1.pagination?.scanned === ROWS + 3,
  page1Window: firstRows.length === 50 && firstRows[0] === 1 && firstRows[49] === 50,
  page2Window: secondRows.length === 50 && secondRows[0] === 51 && secondRows[49] === 100,
  stableRepeat: repeatSame && page1b.pagination?.total === expectedTotal,
  allRowsMatch: [...page1.rows, ...page2.rows].every(x => String(x.values?.[1] ?? '').includes('TARGET')),
  dataRevisionBefore: state.semanticBefore.dataRevision,
  dataRevisionAfter: state.semanticFinal.dataRevision,
};
state.verdict = Object.entries(state.checks)
  .filter(([k]) => !k.startsWith('dataRevision') && k !== 'expectedTotal')
  .every(([, v]) => v === true) ? 'pass' : 'fail';
console.log('verdict', state.verdict, JSON.stringify(state.checks));
const file = save('flow85-cross7.json', state);
console.log('saved', file);
