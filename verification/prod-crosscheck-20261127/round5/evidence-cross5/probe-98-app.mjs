// Round5 #98: application center chain — published app capability, proposal, confirm, execute.
import { login, makeCaller, save, slim, uniq } from './lib.mjs';

const APP = 'acb6ec56-66f2-461b-a041-498f579674f5';
const base = { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
const stamp = Date.now().toString(36);
const out = { generatedAt: new Date().toISOString(), issue: '#98', appId: APP, steps: {}, asserts: {}, result: 'blocked' };
const { cookie, status: loginStatus } = await login();
const call = makeCaller(cookie);
out.loginStatus = loginStatus;
const step = (k, r, extra = {}) => { out.steps[k] = slim(r, extra); return out.steps[k]; };

const list = await call('/application-api/apps/list', { method: 'POST', body: { limit: 50 } });
step('apps.list', list, { count: Array.isArray(list.body?.items) ? list.body.items.length : null, apps: (list.body?.items ?? []).map(a => ({ id: a.id, name: a.name, status: a.status, objectId: a.objectId, objectVersion: a.objectVersion, actionId: a.actionId })) });

const detail = await call(`/application-api/apps/${APP}`);
step('app.detail', detail, { detail: detail.body?.app ? { id: detail.body.app.id, name: detail.body.app.name, status: detail.body.app.status, revision: detail.body.app.revision, modelVersion: detail.body.app.modelVersion, objectVersion: detail.body.app.objectVersion, publishedDefinition: detail.body.app.publishedDefinition, publishedDefinitionVersion: detail.body.app.publishedDefinitionVersion ?? null, provider: detail.body.app.provider } : null });

const cap = await call('/application-api/capability', { method: 'POST', body: { ...base, appId: APP } });
step('capability', cap);
const stale = JSON.stringify(cap.body ?? '').includes('APPLICATION_APP_STALE') || cap.status === 409;
out.asserts.capabilityNoStale = cap.status === 200 && !stale;
out.asserts.capabilityExecutable = cap.status === 200 && cap.body?.status === 'executable';

if (out.asserts.capabilityExecutable) {
  const createKey = uniq(`r5c-app-${stamp}`);
  const create = await call('/application-api/proposals', { method: 'POST', body: { ...base, appId: APP, filters: [], parameters: {}, idempotencyKey: createKey } });
  const created = step('proposal.create', create, { idempotencyKey: createKey });
  const pid = create.body?.proposal?.id;
  out.proposalId = pid;
  out.asserts.createAccepted = create.status === 200 || create.status === 201;
  out.asserts.createNotStale = !JSON.stringify(create.body ?? '').includes('APPLICATION_APP_STALE');

  if (pid) {
    const read = await call(`/application-api/proposals/${pid}`);
    const readStep = step('proposal.read', read, { eligibility: read.body?.eligibility ?? null });
    const proposal = read.body?.proposal;
    out.proposal = proposal ? { id: proposal.id, status: proposal.status, revision: proposal.revision, digest: proposal.digest, amount: proposal.amount, targets: Array.isArray(proposal.targets) ? proposal.targets.length : null } : null;
    out.asserts.eligibility = read.body?.eligibility ?? null;

    const confirmKey = uniq(`r5c-confirm-${stamp}`);
    const confirm = proposal ? await call(`/application-api/proposals/${pid}/confirm`, { method: 'POST', body: { digest: proposal.digest, revision: proposal.revision, idempotencyKey: confirmKey } }) : null;
    if (confirm) step('proposal.confirm', confirm, { idempotencyKey: confirmKey });
    const afterConfirm = await call(`/application-api/proposals/${pid}`);
    step('proposal.read.after-confirm', afterConfirm, { eligibility: afterConfirm.body?.eligibility ?? null });
    const p2 = afterConfirm.body?.proposal;
    out.asserts.confirmed = p2?.status === 'confirmed' && afterConfirm.body?.eligibility?.canExecute === true;

    const execKey = uniq(`r5c-exec-${stamp}`);
    const execute = p2 ? await call(`/application-api/proposals/${pid}/execute`, { method: 'POST', body: { digest: p2.digest, revision: p2.revision, idempotencyKey: execKey } }) : null;
    if (execute) step('proposal.execute', execute, { idempotencyKey: execKey });
    const finalRead = await call(`/application-api/proposals/${pid}`);
    step('proposal.read.final', finalRead, { eligibility: finalRead.body?.eligibility ?? null });
    out.final = finalRead.body?.proposal ? { status: finalRead.body.proposal.status, revision: finalRead.body.proposal.revision, receipt: finalRead.body.proposal.receipt ?? null, result: finalRead.body.proposal.result ?? null } : null;
    out.asserts.executed = ['executed', 'succeeded'].includes(finalRead.body?.proposal?.status);
    out.asserts.executionStatus = finalRead.body?.proposal?.status ?? null;
    // one post-execute published read must still show the partner rows (write is reflected, not corrupting)
    const after = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5 } } });
    step('published.partner.1.1.after-execute', after, { totalRows: after.body?.totalRows, matchingCount: after.body?.matchingCount });
    out.asserts.publishedIntact = after.status === 200 && after.body?.totalRows === 3;
  }
} else {
  out.asserts.capabilityBody = cap.body ?? null;
  out.asserts.staleFlag = stale;
}

out.result = ['capabilityNoStale', 'capabilityExecutable', 'createAccepted', 'createNotStale', 'confirmed', 'executed'].every(k => out.asserts[k] === true) ? 'pass' : 'fail';
save('probe-98-app.json', out);
console.log(JSON.stringify({ result: out.result, asserts: out.asserts, proposal: out.proposal, final: out.final, capability: out.steps.capability?.body }, null, 1).slice(0, 2200));
