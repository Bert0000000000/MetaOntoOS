import { randomUUID } from 'node:crypto';
import { login, makeCaller, save } from './lib.mjs';
const { cookie } = await login();
const call = makeCaller(cookie);
const stamp = Date.now();
const out = { startedAt: new Date().toISOString(), steps: [] };
const step = (label, r, extra = {}) => { const rec = { label, status: r.status, body: r.body ?? r.text, ...extra }; out.steps.push(rec); console.log(label, '->', r.status, JSON.stringify(extra).slice(0, 240)); return r; };
const post = (p, m, body) => call(p, { method: m, body });
const base = { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };

// A) published aggregate
const rows = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { ...base, page: 1, pageSize: 5 } } });
const props = Object.keys(rows.body?.rows?.[0]?.values ?? {});
step('published.partner.rows', rows, { rows: rows.body?.rows?.length, props });
const qty = props.find(k => k.includes('quantity'));
if (qty) {
  const agg = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { ...base, page: 1, pageSize: 5, aggregates: [{ propertyId: qty, op: 'sum' }, { propertyId: qty, op: 'avg' }] } } });
  step('published.aggregate.sumAvg', agg, { aggregates: agg.body?.aggregates, matching: agg.body?.matchingCount });
  const cnt = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { ...base, page: 1, pageSize: 5, aggregates: [{ propertyId: qty, op: 'count' }] } } });
  step('published.aggregate.count', cnt, { aggregates: cnt.body?.aggregates });
  const empty = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { ...base, filters: [{ propertyId: 'property-partner-status', op: 'eq', value: 'not-a-real-status-xyz' }], page: 1, pageSize: 5, aggregates: [{ propertyId: qty, op: 'avg' }] } } });
  step('published.aggregate.emptyAvg', empty, { aggregate: empty.body?.aggregates, matching: empty.body?.matchingCount });
}

// B) application proposal chain
const create = await call('/application-api/proposals', { method: 'POST', body: { ...base, filters: [], parameters: {}, idempotencyKey: `r4c-app-${stamp}` } });
step('app.create', create, { code: create.body?.code, id: create.body?.proposal?.id, status: create.body?.proposal?.status, revision: create.body?.proposal?.revision });
const p = create.body?.proposal;
if (p?.id && p?.digest) {
  const read = await call(`/application-api/proposals/${p.id}`);
  step('app.read', read, { status: read.body?.proposal?.status, canConfirm: read.body?.eligibility?.canConfirm, canExecute: read.body?.eligibility?.canExecute, code: read.body?.eligibility?.code });
  const conf = await call(`/application-api/proposals/${p.id}/confirm`, { method: 'POST', body: { digest: p.digest, revision: p.revision, idempotencyKey: `r4c-confirm-${stamp}` } });
  step('app.confirm', conf, { code: conf.body?.code, status: conf.body?.proposal?.status, revision: conf.body?.proposal?.revision });
  const cp = conf.body?.proposal;
  if (cp) {
    const exec = await call(`/application-api/proposals/${p.id}/execute`, { method: 'POST', body: { digest: cp.digest, revision: cp.revision, idempotencyKey: `r4c-exec-${stamp}` } });
    step('app.execute', exec, { code: exec.body?.code, status: exec.body?.proposal?.status, result: exec.body?.proposal?.result });
    const replay = await call('/application-api/proposals', { method: 'POST', body: { ...base, filters: [], parameters: {}, idempotencyKey: `r4c-app-${stamp}` } });
    step('app.create.replay', replay, { sameId: replay.body?.proposal?.id === p.id, status: replay.body?.proposal?.status });
    if (exec.body?.proposal?.status === 'succeeded') {
      const comp = await call(`/application-api/proposals/${p.id}/compensate`, { method: 'POST', body: { digest: exec.body?.proposal?.digest, revision: exec.body?.proposal?.revision, idempotencyKey: `r4c-comp-${stamp}` } });
      step('app.compensate', comp, { status: comp.body?.proposal?.status, code: comp.body?.code });
    }
  }
}

// C) knowledge ingest + search (source = r4c asset)
const token = `R4CKNOW${stamp}`;
const content = `R4C 验收知识段落一。设备 ${token} 由数据中心导入并映射。\n\n第二段：用于检索组合验证，空压机与输送机。`;
const ing = await post('/knowledge-api/documents', 'POST', { title: `r4c-验收知识-${stamp}`, content, source: { kind: 'asset', id: '8c98cbc50f139fe75cac2d1c07446e3a875385f896b46383ba5bc4478da4f824.t.Q1NW' } });
step('knowledge.ingest', ing, { id: ing.body?.document?.id, reused: ing.body?.reused, chunks: ing.body?.document?.chunkCount, code: ing.body?.code });
const ing2 = await post('/knowledge-api/documents', 'POST', { title: `r4c-验收知识-${stamp}`, content, source: { kind: 'asset', id: '8c98cbc50f139fe75cac2d1c07446e3a875385f896b46383ba5bc4478da4f824.t.Q1NW' } });
step('knowledge.ingest.replay', ing2, { reused: ing2.body?.reused, sameId: ing2.body?.document?.id === ing.body?.document?.id });
const search = await post('/knowledge-api/search', 'POST', { query: token, limit: 5 });
step('knowledge.search.token', search, { hits: search.body?.items?.length, first: search.body?.items?.[0]?.title });
const combined = await post('/knowledge-api/combined', 'POST', { query: '空压机 R4C', limit: 5 });
step('knowledge.combined', combined, { hits: combined.body?.items?.length, mode: combined.body?.mode });
const manual = await post('/knowledge-api/documents', 'POST', { title: 'r4c-无来源', content: 'x', source: { kind: 'manual', id: 'x' } });
step('knowledge.manual.rejected', manual, { code: manual.body?.code });

// D) shared policy toggle gates writes
const st0 = await call('/shared-api/state');
const rev0 = st0.body?.state?.revision;
const off = await post('/shared-api/commands', 'POST', { revision: rev0, action: 'policy-status', payload: { id: 'policy-application-default', status: 'disabled' } });
step('shared.policy.disable', off, { revision: off.body?.revision, state: off.body?.state });
const capOff = await post('/application-api/capability', 'POST', { ...base, appId: 'acb6ec56-66f2-461b-a041-498f579674f5' });
step('capability.policyDisabled', capOff, { capabilityStatus: capOff.body?.status, code: capOff.body?.code });
const createOff = await post('/application-api/proposals', 'POST', { ...base, filters: [], parameters: {}, idempotencyKey: `r4c-off-${stamp}` });
step('app.create.policyDisabled', createOff, { code: createOff.body?.code });
const on = await post('/shared-api/commands', 'POST', { revision: off.body?.revision, action: 'policy-status', payload: { id: 'policy-application-default', status: 'active' } });
step('shared.policy.restore', on, { revision: on.body?.revision, state: on.body?.state, policy: on.body?.state?.policies?.find(p => p.id === 'policy-application-default')?.status });
const stale = await post('/shared-api/commands', 'POST', { revision: rev0, action: 'policy-status', payload: { id: 'policy-application-default', status: 'active' } });
step('shared.policy.staleRevision', stale, { code: stale.body?.code, message: stale.body?.message });
save('chain-08-rest.json', out);
console.log('saved chain-08-rest.json');
