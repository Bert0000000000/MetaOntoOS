import { login, makeCaller, save, rawFetch, API, BASE, ACCOUNT, uniq } from './lib.mjs';

const { cookie } = await login();
const call = makeCaller(cookie);
const out = { nonce: uniq('r8x-p9') };

async function shared(action, payload) {
  const state = await call('/shared-api/state');
  const revision = state.body?.state?.revision;
  const r = await call('/shared-api/commands', { method: 'POST', body: { revision, action, payload } });
  return { revision, status: r.status, code: r.body?.code, message: r.body?.message, responseRevision: r.body?.revision };
}

const resourceId = `${out.nonce}-resource`;
const policyId = `${out.nonce}-policy`;
out.resource = await shared('resource-save', { id: resourceId, name: `R8 P9 资源 ${out.nonce}`, centre: 'DATA', kind: 'business' });
out.policySave = await shared('policy-save', { id: policyId, name: `R8 P9 策略 ${out.nonce}`, resourceId, mode: 'manual', maxAmount: 0, confirmGroupId: '718544ed-223a-4ffa-9abb-763dff158311', validMinutes: 30 });
out.policyPublish = await shared('policy-publish', { id: policyId });
const evalActive = await call('/shared-api/evaluate', { method: 'POST', body: { subjectId: 'local-operator', resourceId, action: 'write', amount: 5, sessionAgeMinutes: 1 } });
out.evaluateActive = { status: evalActive.status, code: evalActive.body?.code, decision: evalActive.body?.decision, reason: evalActive.body?.reason, reviewers: evalActive.body?.reviewers, policyVersion: evalActive.body?.policyVersion };
const policyOn = await call('/shared-api/state');
out.policyOn = (policyOn.body?.state?.policies ?? []).filter(p => p.id === policyId).map(p => ({ status: p.status, version: p.version, effective: p.effective }));
out.policyDisable = await shared('policy-status', { id: policyId, status: 'disabled' });
const evalOff = await call('/shared-api/evaluate', { method: 'POST', body: { subjectId: 'local-operator', resourceId, action: 'write', amount: 5, sessionAgeMinutes: 1 } });
out.evaluateDisabled = { status: evalOff.status, code: evalOff.body?.code, decision: evalOff.body?.decision, reason: evalOff.body?.reason };
const policyOff = await call('/shared-api/state');
out.policyOff = (policyOff.body?.state?.policies ?? []).filter(p => p.id === policyId).map(p => ({ status: p.status, version: p.version, effective: p.effective }));

// Chain 3 roundtrip: activate snapshot-1 then 0.9, release must survive, workspace untouched.
const modelId = 'r8x-objrelease-mx2piedz';
async function modelList() {
  const r = await call('/ontology-kernel-api/models?page=1&pageSize=50');
  return { status: r.status, items: (r.body?.items ?? []).filter(m => m.modelId === modelId).map(m => ({ version: m.version, revision: m.revision, status: m.status, activeInModel: m.activeInModel })) };
}
async function activate(version, expectedRevision) {
  const r = await call('/ontology-kernel-api/commands', { method: 'POST', body: { operationId: uniq('r8x-act'), expectedRevision, kind: 'activateModel', payload: { modelId, version } } });
  return { version, expectedRevision, status: r.status, state: r.body?.state, code: r.body?.code, receipt: r.body?.receipt };
}
async function snapshotRelease() {
  const r = await call(`/ontology-kernel-api/models/${modelId}/versions/snapshot-1`);
  return { status: r.status, revision: r.body?.revision, releases: r.body?.definition?.sections?.source?.releases?.length, versions: r.body?.definition?.sections?.source?.releases?.map(x => x.version) };
}
async function workspaceActive() {
  const r = await call('/ontology-kernel-api/models/active');
  return { status: r.status, revision: r.body?.revision, modelId: r.body?.definition?.modelId, version: r.body?.definition?.version, digest: r.body?.digest };
}
out.modelBefore = await modelList();
out.activationToSnapshot = await activate('snapshot-1', 2);
out.modelAfterSnapshot = await modelList();
out.releaseAfterSnapshot = await snapshotRelease();
out.workspaceAfterSnapshot = await workspaceActive();
out.activationBack = await activate('0.9', 3);
out.modelAfterBack = await modelList();
out.releaseAfterBack = await snapshotRelease();
out.workspaceAfterBack = await workspaceActive();

// Chain 14 object metadata.
const q = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', pageSize: 2 } } });
out.objectQuery = { status: q.status, code: q.body?.code, complete: q.body?.complete, page: q.body?.page, pageSize: q.body?.pageSize, totalRows: q.body?.totalRows, matchingCount: q.body?.matchingCount, rows: q.body?.rows?.length, fields: q.body?.fields?.length, limits: q.body?.limits };
const mq = await call('/ontology-api/measures/query', { method: 'POST', body: { request: { measureId: 'partner-count', mode: 'published' } } });
out.measureQuery = { status: mq.status, code: mq.body?.code, message: mq.body?.message };

// Chain 12: security headers and rate limit.
const loginPage = await rawFetch(BASE + '/login');
out.headers = { status: loginPage.status, csp: loginPage.headers?.['content-security-policy'], hsts: loginPage.headers?.['strict-transport-security'], xfo: loginPage.headers?.['x-frame-options'], nosniff: loginPage.headers?.['x-content-type-options'] };
out.rate = { attempts: 0, first429: null, statuses: {} };
const burst = await Promise.all(Array.from({ length: 150 }, () => rawFetch(`${API}/auth/session`, { headers: { accept: 'application/json', cookie } })));
for (const r of burst) {
  out.rate.attempts += 1;
  out.rate.statuses[r.status] = (out.rate.statuses[r.status] ?? 0) + 1;
  if (r.status === 429 && !out.rate.first429) out.rate.first429 = { status: r.status, retryAfter: r.headers?.['retry-after'], body: r.body };
}

save('probe9c.json', out);
console.log(JSON.stringify(out, null, 2));
