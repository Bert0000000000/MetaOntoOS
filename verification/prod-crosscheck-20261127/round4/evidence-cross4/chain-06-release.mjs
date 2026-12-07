// E2E chain step 4: publish an object release for the mapped type, read it in published mode, then roll back.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { login, makeCaller, save, slim, brief, EVID } from './lib.mjs';

const T = 'object-excel-demo-workshop-1015';
const VERSION = '1.0';
const active0 = JSON.parse(readFileSync(join(EVID, 'active-before-release.json'), 'utf8'));
const working = active0.definition.sections.source.working;
const owner = (working.objects ?? []).find(o => o.id === T);
if (!owner) throw new Error('target owner missing');
const own = key => key === 'objects' ? (working.objects ?? []).filter(o => o.id === T)
  : key === 'relations' ? (working.relations ?? []).filter(r => (r.from ?? r.roles?.[0]?.objectTypeIds?.[0]) === T)
  : (working[key] ?? []).filter(x => x.objectId === T);
const snapshot = {
  objects: own('objects'), relations: own('relations'), actions: own('actions'), flows: own('flows'),
  bindings: own('bindings'), rules: own('rules'), identityRules: own('identityRules'),
  valueRules: own('valueRules'), measures: own('measures'), references: [], sources: [],
  semantics: { items: [] },
};
const stamp = Date.now();
const payload = {
  modelId: 'local-ontology', objectId: T, version: VERSION,
  source: { modelId: 'local-ontology', version: active0.definition.version, revision: active0.revision },
  release: { objectId: T, objectName: owner.name, objectKey: owner.key, version: VERSION, note: 'r4c 端到端验收：资产导入→映射→对象发布', scope: 'object', publication: 'formal', snapshot },
};
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { pre: { version: active0.definition.version, revision: active0.revision, digest: active0.digest, objects: active0.definition.objectTypes.length }, payloadSummary: { objectId: T, version: VERSION, source: payload.source, owned: Object.fromEntries(Object.entries(snapshot).map(([k, v]) => [k, Array.isArray(v) ? v.length : k])) }, steps: [] };
const log = (label, r, extra = {}) => { const item = { label, ...slim(r, extra) }; out.steps.push(item); console.log(label, '->', r.status, r.ms + 'ms', brief(r.body, 220)); return item; };
const cmd = (kind, expectedRevision, body) => call('/ontology-kernel-api/commands', { method: 'POST', body: { operationId: `r4c-${kind}-${stamp}-${randomUUID().slice(0, 8)}`, expectedRevision, kind, payload: body } });
const active = () => call('/ontology-kernel-api/models/active');
const published = (version, extra = {}) => call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: T, mode: 'published', ...(version ? { version } : {}), pageSize: 20, ...extra } } });

log('published.before', await published(VERSION));
log('fail.wrongRevision', await cmd('publishObjectRelease', 5, payload));
log('fail.sourceRevision', await cmd('publishObjectRelease', 6, { ...payload, source: { ...payload.source, revision: 27 } }));
log('fail.sourceNotFound', await cmd('publishObjectRelease', 6, { ...payload, source: { ...payload.source, version: 'local-99' } }));
log('fail.objectNotFound', await cmd('publishObjectRelease', 6, { ...payload, objectId: 'no-such-object', release: { ...payload.release, objectId: 'no-such-object' } }));
log('fail.oversizedSnapshot', await cmd('publishObjectRelease', 6, { ...payload, version: '0.9', release: { ...payload.release, version: '0.9', snapshot: { ...snapshot, padding: 'x'.repeat(300 * 1024) } } }));
let moved = false;
try {
  const pub = await cmd('publishObjectRelease', 6, payload);
  log('publish.valid', pub, { ok: pub.status === 200, errorCode: pub.body?.error?.code ?? pub.body?.code });
  const after = await active();
  const d = after.body.definition;
  const beforeIds = new Set(active0.definition.objectTypes.map(o => o.id));
  const afterIds = new Set(d.objectTypes.map(o => o.id));
  const unchangedOther = after.body.definition && active0.definition.objectTypes.every(o => {
    const now = d.objectTypes.find(x => x.id === o.id);
    return now && JSON.stringify(now, Object.keys(now).sort()) === JSON.stringify(o, Object.keys(o).sort());
  });
  out.afterPublish = {
    status: after.status, revision: after.body.revision, version: d.version, digest: after.body.digest,
    objects: d.objectTypes.length, added: [...afterIds].filter(id => !beforeIds.has(id)), removed: [...beforeIds].filter(id => !afterIds.has(id)),
    unchangedOther, releaseTail: (d.sections?.releases ?? []).filter(r => r.objectId === T),
  };
  console.log('afterPublish', JSON.stringify({ ...out.afterPublish, releaseTail: out.afterPublish.releaseTail.map(r => ({ obj: r.objectId, v: r.version, snapshot: !!r.snapshot })) }));
  if (after.status === 200 && after.body.revision !== active0.revision) {
    moved = true;
    const pubQ = await published(VERSION);
    log('published.query.1.0', pubQ, { rows: pubQ.body?.rows?.length, matching: pubQ.body?.matchingCount, total: pubQ.body?.totalRows, complete: pubQ.body?.complete, aggregates: pubQ.body?.aggregates, evidence: pubQ.body?.evidence?.sources?.length });
    out.publishedQuery = { status: pubQ.status, rows: pubQ.body?.rows, matching: pubQ.body?.matchingCount, totalRows: pubQ.body?.totalRows, aggregates: pubQ.body?.aggregates, modelVersion: pubQ.body?.modelVersion, sources: pubQ.body?.evidence?.sources };
    log('published.query.default', await published(undefined), { rows: 0 });
    log('published.aggregate.avgString', await published(VERSION, { aggregates: [{ propertyId: 'property-excel-demo-workshop-1015-code', op: 'avg' }] }));
    log('published.aggregate.count', await published(VERSION, { aggregates: [{ propertyId: 'property-excel-demo-workshop-1015-code', op: 'count' }] }), { aggregates: 0 });
    log('published.query.unknownVersion', await published('9.9'));
    log('publish.duplicate', await cmd('publishObjectRelease', after.body.revision, payload));
  }
} finally {
  if (moved) {
    const cur = await active();
    const rb = await cmd('activateModel', cur.body.revision, { modelId: 'local-ontology', version: 'snapshot-5' });
    log('rollback.activate.snapshot-5', rb);
    const back = await active();
    out.afterRollback = { status: back.status, revision: back.body.revision, version: back.body.definition?.version, digest: back.body.digest, sameDigest: back.body.digest === active0.digest, objects: back.body.definition?.objectTypes?.length };
    console.log('afterRollback', JSON.stringify(out.afterRollback));
    log('published.afterRollback', await published(VERSION));
    log('semantic.afterRollback', await call(`/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=${encodeURIComponent(T)}&page=1&pageSize=10`), { total: 0 });
  }
}
save('chain-06-release.json', out);
console.log('saved chain-06-release.json');
