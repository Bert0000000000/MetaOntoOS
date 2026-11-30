import { randomUUID } from 'node:crypto';
import { login, makeCaller, save } from './lib.mjs';
const call = makeCaller((await login()).cookie);
const nonce = `r8x-${Date.now().toString(36)}`;
const out = { nonce, app: { steps: [] }, policy: { steps: [] } };
const step = (bucket, name, r, extra = {}) => {
  const b = r.body ?? {};
  bucket.steps.push({ name, status: r.status, code: b.code ?? null, message: b.message ?? null, ...extra });
  console.log(name, r.status, b.code ?? '', JSON.stringify(extra).slice(0, 300));
  return r;
};
const summary = (v) => v ? ({ status: v.status, revision: v.revision, digest: v.digest, eligibility: v.eligibility?.code, executionId: v.result?.executionId, changes: v.result?.changes?.length }) : null;

// ---- chain 5: proposal confirm -> execute (idempotent replay) -> compensate ----
const appId = 'acb6ec56-66f2-461b-a041-498f579674f5';
const selection = { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
const filter = [{ propertyId: 'partner-name', op: 'eq', value: '业务伙伴示例 A' }];
const q = async (label) => {
  const r = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', filters: filter, pageSize: 10 } } });
  const row = r.body?.rows?.[0];
  const obs = { status: r.status, revision: row?.state?.revision ?? null, value: row?.values?.['partner-status'] ?? null, totalRows: r.body?.totalRows ?? null, matchingCount: r.body?.matchingCount ?? null };
  out.app[label] = obs; console.log('query', label, JSON.stringify(obs));
  return obs;
};
await q('before');
const cap = step(out.app, 'capability', await call('/application-api/capability', { method: 'POST', body: { ...selection, appId } }));
out.app.capability = cap.body;
const created = step(out.app, 'create', await call('/application-api/proposals', { method: 'POST', body: { ...selection, appId, filters: filter, parameters: {}, idempotencyKey: randomUUID() } }));
let p = created.body?.proposal ?? created.body;
out.app.proposalId = p?.id; out.app.created = summary(p);
if (p?.id) {
  const c = step(out.app, 'confirm', await call(`/application-api/proposals/${p.id}/confirm`, { method: 'POST', body: { digest: p.digest, revision: p.revision, idempotencyKey: randomUUID() } }));
  let confirmed = c.body?.proposal ?? c.body;
  out.app.confirmed = summary(confirmed);
  const afterConfirm = await call(`/application-api/proposals/${p.id}`);
  confirmed = afterConfirm.body?.proposal ?? afterConfirm.body;
  out.app.afterConfirm = summary(confirmed);
  await q('afterConfirm');
  const execBody = { digest: confirmed.digest, revision: confirmed.revision, idempotencyKey: randomUUID() };
  const e = step(out.app, 'execute', await call(`/application-api/proposals/${p.id}/execute`, { method: 'POST', body: execBody }));
  let executed = e.body?.proposal ?? e.body;
  out.app.executed = summary(executed);
  const replay = step(out.app, 'executeReplay', await call(`/application-api/proposals/${p.id}/execute`, { method: 'POST', body: execBody }));
  const replayed = replay.body?.proposal ?? replay.body;
  out.app.replay = { status: replay.status, sameExecution: executed?.result?.executionId === replayed?.result?.executionId, revision: replayed?.revision };
  await q('afterExecute');
  const fresh = (await call(`/application-api/proposals/${p.id}`)).body;
  const current = fresh?.proposal ?? fresh;
  out.app.currentBeforeCompensate = summary(current);
  const cp = step(out.app, 'compensate', await call(`/application-api/proposals/${p.id}/compensate`, { method: 'POST', body: { digest: current.digest, revision: current.revision, idempotencyKey: randomUUID() } }));
  const compensated = cp.body?.proposal ?? cp.body;
  out.app.compensated = { ...summary(compensated), reverted: compensated?.compensation?.reverted?.length ?? null, compensationAt: compensated?.compensation?.at ?? null };
  await q('afterCompensate');
  const final = (await call(`/application-api/proposals/${p.id}`)).body;
  out.app.final = summary(final?.proposal ?? final);
}

// ---- chain 6: shared policy draft -> publish -> rollback (disable) ----
const st0 = await call('/shared-api/state');
const s0 = st0.body?.state ?? st0.body;
out.policy.initialRevision = s0?.revision;
const groupId = s0?.groups?.[0]?.id ?? '718544ed-223a-4ffa-9abb-763dff158311';
const resourceId = `${nonce}-resource`;
const policyId = `${nonce}-policy`;
let rev = s0.revision;
const cmd = async (name, action, payload, expectRevision = rev) => {
  const r = await call('/shared-api/commands', { method: 'POST', body: { revision: expectRevision, action, payload } });
  const b = r.body ?? {};
  step(out.policy, name, r, { action, payload, responseRevision: b.revision ?? b.state?.revision ?? null });
  if ((b.revision ?? b.state?.revision) !== undefined) rev = b.revision ?? b.state?.revision;
  out.policy[name] = { status: r.status, code: b.code ?? null, revision: b.revision ?? b.state?.revision ?? null, message: b.message ?? null };
  return r;
};
await cmd('resource-save', 'resource-save', { id: resourceId, name: `R8 验证资源 ${nonce}`, centre: 'DATA', kind: 'business' });
await cmd('policy-save', 'policy-save', { id: policyId, name: `R8 验证策略 ${nonce}`, resourceId, mode: 'manual', maxAmount: 0, confirmGroupId: groupId, validMinutes: 30 });
await cmd('policy-publish', 'policy-publish', { id: policyId });
let stP = (await call('/shared-api/state')).body; stP = stP?.state ?? stP;
const polP = stP.policies.find(x => x.id === policyId);
out.policy.afterPublish = { status: polP?.status, version: polP?.version, effectiveMatchesDraft: JSON.stringify(polP?.effective) === JSON.stringify(polP?.draft), effective: polP?.effective, policyRevision: stP.revision };
const evP = await call('/shared-api/evaluate', { method: 'POST', body: { subjectId: 'local-operator', resourceId, action: 'manage', amount: 0, sessionAgeMinutes: 0 } });
out.policy.evaluateAfterPublish = { status: evP.status, body: evP.body };
await cmd('policy-disable', 'policy-status', { id: policyId, status: 'disabled' }, out.policy.afterPublish.policyRevision);
let stD = (await call('/shared-api/state')).body; stD = stD?.state ?? stD;
const polD = stD.policies.find(x => x.id === policyId);
out.policy.afterDisable = { status: polD?.status, version: polD?.version, effectivePreserved: !!polD?.effective, policyRevision: stD.revision };
const evD = await call('/shared-api/evaluate', { method: 'POST', body: { subjectId: 'local-operator', resourceId, action: 'manage', amount: 0, sessionAgeMinutes: 0 } });
out.policy.evaluateAfterDisable = { status: evD.status, body: evD.body };
const hist = await call('/shared-api/history?limit=20');
out.policy.history = { status: hist.status, entries: (hist.body?.entries ?? hist.body?.history ?? []).slice?.(0, 12)?.map?.(e => ({ revision: e.revision, action: e.action, targetId: e.targetId })) ?? null };
const file = save('probe-app-shared.json', out);
console.log('saved', file, 'proposal', out.app.proposalId, 'policy', policyId);
