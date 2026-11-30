import { login, makeCaller, save, rawFetch, API, BASE, ACCOUNT, uniq } from './lib.mjs';

const { cookie } = await login();
const call = makeCaller(cookie);
const out = {};

out.assetPages = [];
for (const page of [1, 2, 3]) {
  const r = await call(`/data-api/assets?page=${page}&pageSize=50`);
  const items = r.body?.items ?? [];
  out.assetPages.push({ page, status: r.status, total: r.body?.pagination?.total, count: items.length, match: items.filter(a => a.id === '6deb76901b29fce05b97ee402bc0057ab4d6e5b01bed5733be648612ec27e4ba.t.Q1NW' || a.datasetId === '21bd6f75597b61988f68e3428f5acfcc7af5b29e9f96695aee4127a8c8c03cdb').map(a => ({ id: a.id, datasetId: a.datasetId, rowCount: a.rowCount, name: a.name, status: a.status })) });
}
const asset = await call('/data-api/assets/6deb76901b29fce05b97ee402bc0057ab4d6e5b01bed5733be648612ec27e4ba.t.Q1NW');
out.assetDetail = { status: asset.status, asset: asset.body?.asset, sources: asset.body?.sources, columns: asset.body?.columns?.length, consumers: asset.body?.consumers };

const zzType = 'object-2e18def6-79d7-4457-891b-c91e379fd1f8';
const zzObj = 'src_0016f11cfda56beb8e222496c5c2e257aed2372576df9eea1178560208b6ac9a';
for (const q of ['', '?limit=20', '?limit=1', '?limit=abc']) {
  const r = await call(`/data-api/records/${encodeURIComponent(zzType)}/${encodeURIComponent(zzObj)}/history${q}`);
  out[`recordHistory${q || 'none'}`] = { status: r.status, code: r.body?.code, message: r.body?.message, keys: r.body && typeof r.body === 'object' ? Object.keys(r.body) : null, count: Array.isArray(r.body?.items) ? r.body.items.length : null };
}

const models = await call('/ontology-kernel-api/models?page=1&pageSize=50');
const list = models.body?.items ?? models.body?.models ?? [];
out.modelsPage = { status: models.status, keys: Object.keys(models.body ?? {}), total: models.body?.pagination?.total, count: list.length };
out.r8x = list.filter(m => String(m.modelId ?? m.model?.modelId).startsWith('r8x-objrelease'));
const r8xId = 'r8x-objrelease-mx2piedz';
for (const version of ['0.9', 'snapshot-1']) {
  const r = await call(`/ontology-kernel-api/models/${encodeURIComponent(r8xId)}/versions/${encodeURIComponent(version)}`);
  out[`r8x_${version}`] = { status: r.status, code: r.body?.code, keys: r.body && typeof r.body === 'object' ? Object.keys(r.body) : null, active: r.body?.active, activeInModel: r.body?.activeInModel, statusField: r.body?.status, revision: r.body?.revision, releases: r.body?.definition?.sections?.source?.releases?.length, releaseVersions: r.body?.definition?.sections?.source?.releases?.map(x => x.version), releaseSnapshot: r.body?.definition?.sections?.source?.releases?.[0]?.snapshotVersion };
}

const catalog = await call('/semantic-data-api/catalog');
const cm = catalog.body?.models ?? [];
out.catalog = { status: catalog.status, dataRevision: catalog.body?.dataRevision, count: cm.length, workspaceActive: cm.filter(m => m.workspaceActive).map(m => ({ model: m.model?.modelId, version: m.model?.version, digest: m.model?.digest })), activeCount: cm.filter(m => m.active).length, activeInModelCount: cm.filter(m => m.activeInModel).length, hasTotal: Object.hasOwn(catalog.body ?? {}, 'total') };
const kernelActive = await call('/ontology-kernel-api/models/active');
out.kernelActive = { status: kernelActive.status, revision: kernelActive.body?.revision, model: kernelActive.body?.definition?.modelId, version: kernelActive.body?.definition?.version, digest: kernelActive.body?.digest };

const appId = 'acb6ec56-66f2-461b-a041-498f579674f5';
const app = await call(`/application-api/apps/${appId}`);
out.app = { status: app.status, inner: app.body?.app ? { status: app.body.app.status, revision: app.body.app.revision, modelVersion: app.body.app.modelVersion, appId: app.body.app.id } : null, keys: Object.keys(app.body ?? {}) };
const cap = await call('/application-api/capability', { method: 'POST', body: { appId, objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' } });
out.capability = { status: cap.status, code: cap.body?.code, body: cap.body };

const state = await call('/shared-api/state');
const policies = state.body?.state?.policies ?? [];
out.policies = { revision: state.body?.state?.revision, all: policies.map(p => ({ id: p.id, status: p.status, version: p.version, mode: p.effective?.mode, resourceId: p.effective?.resourceId })), ours: policies.filter(p => p.id.startsWith('r8x-mx2pfe08')) };

const evalBody = { subjectId: 'local-operator', resourceId: 'r8x-mx2pfe08-resource', action: 'write', amount: 5, sessionAgeMinutes: 1 };
const ev = await call('/shared-api/evaluate', { method: 'POST', body: evalBody });
out.evaluateDisabled = { status: ev.status, code: ev.body?.code, decision: ev.body?.decision, reason: ev.body?.reason };

save('probe9b.json', out);
console.log(JSON.stringify(out, null, 2));
