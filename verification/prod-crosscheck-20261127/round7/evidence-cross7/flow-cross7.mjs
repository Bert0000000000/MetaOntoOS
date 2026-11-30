// Round7 chain probe: import CSV -> mapping check/apply -> semantic read -> service invoke -> cross-surface.
import { randomUUID } from 'node:crypto';
import { login, makeCaller, save, slim, uniq } from './lib.mjs';

const tag = process.env.R7_TAG || uniq('r7cross');
const steps = [];
const record = (id, r, extra = {}) => { steps.push({ id, ...slim(r, extra) }); console.log(id, r.status, r.ms + 'ms', r.bytes, extra.note ?? ''); return r; };

const session = await login();
const call = makeCaller(session.cookie);
const state = { tag, loginStatus: session.status, steps };

// --- 0. baseline catalog + kernel snapshot digests (pointers) ---
const cat0 = record('catalog.before', await call('/semantic-data-api/catalog'));
const modelsOf = (body) => {
  const out = [];
  const walk = (v, p = '') => {
    if (!v || typeof v !== 'object') return;
    if (typeof v.modelId === 'string' && typeof v.version === 'string' && typeof v.digest === 'string') out.push({ where: p, ...v });
    for (const [k, child] of Object.entries(v)) if (child && typeof child === 'object') walk(child, p + '.' + k);
  };
  walk(body);
  const seen = new Set();
  return out.filter(m => { const k = m.modelId + '@' + m.version; const d = m.digest; const id = k + '#' + d; if (seen.has(id)) return false; seen.add(id); return true; });
};
const catModels0 = modelsOf(cat0.body);
state.catalogBefore = catModels0.map(m => ({ modelId: m.modelId, version: m.version, digest: m.digest, workspaceActive: m.workspaceActive, objectTypes: m.objectTypes, revision: m.revision }));

const active0 = record('kernel.active.before', await call('/ontology-kernel-api/models/active'));
const v5Before = record('kernel.snapshot5.before', await call('/ontology-kernel-api/models/local-ontology/versions/snapshot-5'));
const v6Before = record('kernel.snapshot6.before', await call('/ontology-kernel-api/models/local-ontology/versions/snapshot-6'));
state.kernelBefore = {
  active: { revision: active0.body?.revision, digest: active0.body?.digest, version: active0.body?.definition?.version },
  v5: { revision: v5Before.body?.revision, digest: v5Before.body?.digest, status: v5Before.body?.status, objectTypes: v5Before.body?.definition?.objectTypes?.length },
  v6: { revision: v6Before.body?.revision, digest: v6Before.body?.digest, status: v6Before.body?.status, objectTypes: v6Before.body?.definition?.objectTypes?.length },
};

// --- collect object-release pointers (snapshotVersion/snapshotDigest) before ---
const pointers = (value) => {
  const out = [];
  let seen = 0;
  const walk = (v, path = '') => {
    if (!v || typeof v !== 'object' || seen > 200000) return;
    seen += 1;
    if (typeof v.snapshotVersion === 'string' && typeof v.snapshotDigest === 'string') out.push({
      path, objectId: v.objectId, version: v.version, snapshotVersion: v.snapshotVersion, snapshotRevision: v.snapshotRevision,
      snapshotDigest: v.snapshotDigest, publishedAt: v.publishedAt, publication: v.publication,
    });
    for (const [k, child] of Object.entries(v)) if (child && typeof child === 'object') walk(child, path + '.' + k);
  };
  walk(value);
  const dedup = new Map();
  for (const p of out) dedup.set(`${p.objectId}|${p.version}|${p.snapshotVersion}`, p);
  return [...dedup.values()].sort((a, b) => `${a.objectId}|${a.version}`.localeCompare(`${b.objectId}|${b.version}`));
};
const ptr5Before = pointers(v5Before.body);
const ptr6Before = pointers(v6Before.body);
state.pointersBefore = { snapshot5: ptr5Before, snapshot6: ptr6Before };

// --- 1. import CSV (unique prefix, 3 rows) ---
const csv = [
  '编号,名称,备注',
  `${tag}-A,跨中心验证甲,round7-import`,
  `${tag}-B,跨中心验证乙,round7-import`,
  `${tag}-C,跨中心验证丙,round7-import`,
].join('\r\n');
const importRes = record('import.csv', await call('/data-api/integration/imports', {
  method: 'POST',
  body: { requestId: randomUUID(), files: [{ name: `${tag}.csv`, base64: Buffer.from(csv, 'utf8').toString('base64') }] },
}));
state.import = { status: importRes.status, body: importRes.body };
if (importRes.status !== 200) { save('flow-cross7.json', state); process.exit(0); }
const assetIds = importRes.body?.assetIds ?? [];
state.import.assetIds = assetIds;

// --- 2. mapping context: resolve imported asset ---
const ctx = record('mapping.context', await call('/semantic-data-api/mapping/context'));
const sources = ctx.body?.sources ?? [];
const asset = sources.filter(s => s.kind === 'asset').find(s => assetIds.includes(s.assetId))
  ?? sources.filter(s => s.kind === 'asset').find(s => s.columns?.some(c => c.name === '编号') && s.rowCount === 3 && s.datasetName?.includes(tag));
state.mappingSource = asset ? {
  datasetId: asset.datasetId, datasetName: asset.datasetName, runId: asset.runId, assetId: asset.assetId,
  assetRevision: asset.assetRevision, rowCount: asset.rowCount, columns: asset.columns,
} : null;
if (!asset) { state.error = 'imported asset not found in mapping context'; save('flow-cross7.json', state); process.exit(0); }

// --- 3. mapping check + apply ---
const target = (ctx.body?.targets ?? []).find(t => t.model?.modelId === 'local-ontology' && t.model?.version === 'snapshot-5');
const plan = {
  datasetId: asset.datasetId,
  sourceRunId: asset.runId,
  assetId: asset.assetId,
  assetRevision: asset.assetRevision,
  model: { modelId: 'local-ontology', version: 'snapshot-5', digest: target?.model?.digest },
  typeId: 'object-2e18def6-79d7-4457-891b-c91e379fd1f8',
  identityColumnId: 'column-1',
  fields: [{ propertyId: 'property-33acbd1b-96a4-4c2e-bea1-c7e3c6db815f', columnId: 'column-2', conversion: 'string' }],
};
state.plan = plan;
const check = record('mapping.check', await call('/semantic-data-api/mapping/checks', { method: 'POST', body: { requestId: randomUUID(), plan } }));
state.mappingCheck = { status: check.status, body: check.body };
let applyBody = null;
const checkId = check.body?.id ?? check.body?.runId;
const checkRevision = check.body?.revision;
const checkState = check.body?.state ?? check.body?.status;
if (check.status === 200 && checkId && checkRevision !== undefined && (checkState === 'ready' || checkState === 'checked' || checkState === undefined)) {
  const apply = record('mapping.apply', await call(`/semantic-data-api/mapping/runs/${checkId}/apply`, { method: 'POST', body: { revision: checkRevision } }));
  applyBody = { status: apply.status, body: apply.body };
} else {
  state.mappingBlocked = { reason: 'check not ready', status: check.status, state: checkState, summary: check.body?.summary };
}
state.mappingApply = applyBody;

// --- 4. semantic read of imported objects (snapshot-5 ZZ type) ---
const semPath = '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=object-2e18def6-79d7-4457-891b-c91e379fd1f8&page=1&pageSize=50';
const sem = record('semantic.zz.after', await call(semPath));
state.semanticZz = {
  status: sem.status, pagination: sem.body?.pagination, total: sem.body?.pagination?.total ?? sem.body?.total,
  items: (sem.body?.items ?? []).map(i => ({ objectId: i.objectId, revision: i.revision, values: i.values })),
  dataRevision: sem.body?.dataRevision,
};

// --- 5. semantic partner (should stay 0 rows in workspaceActive snapshot-5) ---
const semPartner = record('semantic.partner.snapshot5', await call('/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=5'));
state.semanticPartner = { status: semPartner.status, total: semPartner.body?.pagination?.total ?? semPartner.body?.total, dataRevision: semPartner.body?.dataRevision };

// --- 6. published partner via ontology query (version difference explanation) ---
const pub = record('ontology.partner.published', await call('/ontology-api/objects/query', {
  method: 'POST', body: { request: { objectId: 'partner', mode: 'published', pageSize: 10 } },
}));
state.publishedPartner = {
  status: pub.status, modelVersion: pub.body?.modelVersion, totalRows: pub.body?.totalRows, matchingCount: pub.body?.matchingCount,
  complete: pub.body?.complete, revision: pub.body?.revision,
};

// --- 7. existing semantic service invocation (pagination + total) ---
const svcId = '68fdbe31-d07b-497e-b853-8707f6397b39';
const consumers = record('service.consumers', await call(`/data-api/services/${svcId}/consumers`));
const consumer = (consumers.body?.items ?? []).find(c => c.status === 'active' || c.state === 'active') ?? consumers.body?.items?.[0];
state.serviceConsumers = { status: consumers.status, items: consumers.body?.items };
const invoke1 = record('service.invoke.page1', await call(`/data-api/services/${svcId}/invoke`, {
  method: 'POST', body: { requestId: randomUUID(), consumerId: consumer?.id, page: 1, pageSize: 5 },
}));
const invoke2 = record('service.invoke.page2', await call(`/data-api/services/${svcId}/invoke`, {
  method: 'POST', body: { requestId: randomUUID(), consumerId: consumer?.id, page: 2, pageSize: 5 },
}));
state.serviceInvoke = {
  page1: { status: invoke1.status, body: invoke1.body },
  page2: { status: invoke2.status, body: invoke2.body },
};

// --- 8. catalog + pointers after ---
const cat1 = record('catalog.after', await call('/semantic-data-api/catalog'));
state.catalogAfter = modelsOf(cat1.body).map(m => ({ modelId: m.modelId, version: m.version, digest: m.digest, workspaceActive: m.workspaceActive, objectTypes: m.objectTypes, revision: m.revision }));
const active1 = record('kernel.active.after', await call('/ontology-kernel-api/models/active'));
const v5After = record('kernel.snapshot5.after', await call('/ontology-kernel-api/models/local-ontology/versions/snapshot-5'));
const v6After = record('kernel.snapshot6.after', await call('/ontology-kernel-api/models/local-ontology/versions/snapshot-6'));
state.kernelAfter = {
  active: { revision: active1.body?.revision, digest: active1.body?.digest, version: active1.body?.definition?.version },
  v5: { revision: v5After.body?.revision, digest: v5After.body?.digest, status: v5After.body?.status, objectTypes: v5After.body?.definition?.objectTypes?.length },
  v6: { revision: v6After.body?.revision, digest: v6After.body?.digest, status: v6After.body?.status, objectTypes: v6After.body?.definition?.objectTypes?.length },
};
state.pointersAfter = { snapshot5: pointers(v5After.body), snapshot6: pointers(v6After.body) };

// --- 9. shared config read ---
const shared = record('shared.state', await call('/shared-api/state'));
state.shared = { status: shared.status, bytes: shared.bytes, topKeys: shared.body && typeof shared.body === 'object' ? Object.keys(shared.body).slice(0, 20) : null };

const file = save('flow-cross7.json', state);
console.log('saved', file);
