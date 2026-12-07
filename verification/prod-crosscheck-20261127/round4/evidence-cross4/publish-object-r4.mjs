import { readFileSync, writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const P = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round4/evidence-cross4';
const TARGET = 'engine_ebbb526fb5bb0648263376f20d727560';
const active0 = JSON.parse(readFileSync('verification/prod-crosscheck-20261127/round3/evidence-cross/active-model.json', 'utf8'));
const head = JSON.parse(readFileSync('verification/prod-crosscheck-20261127/round3/evidence-cross/head-auto23.json', 'utf8'));
const login = await fetch(`${BASE}${P}/auth/dev-login`, { redirect: 'manual' });
const cookie = (login.headers.getSetCookie?.() ?? []).map((v) => v.split(';')[0]).join('; ');

async function rpc(label, body) {
  const started = Date.now();
  const res = await fetch(`${BASE}${P}/ontology-kernel-api/commands`, { method: 'POST', headers: { cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch {}
  console.log(`${label} -> HTTP ${res.status} ${Date.now() - started}ms ${JSON.stringify(json ?? text).slice(0, 220)}`);
  return { label, request: body, status: res.status, response: json ?? text };
}
async function active() {
  const res = await fetch(`${BASE}${P}/ontology-kernel-api/models/active`, { headers: { cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE } });
  return { status: res.status, json: await res.json() };
}
async function partner() {
  const res = await fetch(`${BASE}${P}/ontology-api/objects/query`, { method: 'POST', headers: { cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ request: { objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5 } }) });
  return { status: res.status, json: await res.json() };
}
const working = head.definition.sections.source.working;
const owner = working.objects.find((o) => o.id === TARGET);
if (!owner) throw new Error('target not in head working objects');
const activeIds = new Set((active0.definition.objectTypes || []).map((o) => o.id));
if (activeIds.has(TARGET)) throw new Error('target already in active');
const owned = (key) => key === 'objects' ? (working.objects ?? []).filter((o) => o.id === TARGET)
  : key === 'relations' ? (working.relations ?? []).filter((r) => (r.from ?? r.roles?.[0]?.objectTypeIds?.[0]) === TARGET)
  : (working[key] ?? []).filter((x) => x.objectId === TARGET);
const snapshot = {
  objects: owned('objects'),
  relations: owned('relations'),
  actions: owned('actions'),
  flows: owned('flows'),
  bindings: owned('bindings'),
  rules: owned('rules'),
  identityRules: owned('identityRules'),
  valueRules: owned('valueRules'),
  measures: owned('measures'),
  references: [],
  sources: [],
  semantics: { items: [] },
};
console.log('target owner:', JSON.stringify(owner).slice(0, 400));
console.log('owned counts:', Object.fromEntries(['relations', 'actions', 'flows', 'bindings', 'rules', 'identityRules', 'valueRules', 'measures'].map((k) => [k, owned(k).length])));
const basePayload = {
  modelId: 'local-ontology',
  objectId: TARGET,
  version: '1.0.0',
  source: { modelId: 'local-ontology', version: 'auto-23', revision: 28 },
  release: { objectId: TARGET, objectName: owner.name, objectKey: owner.key, version: '1.0.0', note: 'round3 cross-center verification', scope: 'object', publication: 'formal', snapshot },
};
const results = [];
const before = await active();
results.push({ step: 'active.before', status: before.status, revision: before.json.revision, version: before.json.definition.version, objects: before.json.definition.objectTypes.length });
const beforePartner = await partner();
results.push({ step: 'partner.before', status: beforePartner.status, count: beforePartner.json.rows?.length, matching: beforePartner.json.matchingCount });

// failure paths: none may move the active pointer
results.push(await rpc('fail.expectedRevision5', { operationId: `r3-rel-wrong-rev-${Date.now()}`, expectedRevision: 5, kind: 'publishObjectRelease', payload: basePayload }));
results.push(await rpc('fail.sourceOutdated', { operationId: `r3-rel-outdated-${Date.now()}`, expectedRevision: 6, kind: 'publishObjectRelease', payload: { ...basePayload, source: { ...basePayload.source, revision: 27 } } }));
results.push(await rpc('fail.sourceNotFound', { operationId: `r3-rel-nosource-${Date.now()}`, expectedRevision: 6, kind: 'publishObjectRelease', payload: { ...basePayload, source: { ...basePayload.source, version: 'auto-99' } } }));
results.push(await rpc('fail.objectNotFound', { operationId: `r3-rel-noobj-${Date.now()}`, expectedRevision: 6, kind: 'publishObjectRelease', payload: { ...basePayload, objectId: 'no-such-object', release: { ...basePayload.release, objectId: 'no-such-object' } } }));
results.push(await rpc('fail.versionExists', { operationId: `r3-rel-verexists-${Date.now()}`, expectedRevision: 6, kind: 'publishObjectRelease', payload: { ...basePayload, objectId: 'partner', version: '1.1', release: { ...basePayload.release, objectId: 'partner', objectName: '业务伙伴', objectKey: 'partner', version: '1.1', snapshot } } }));
const afterFails = await active();
results.push({ step: 'active.afterFailures', status: afterFails.status, revision: afterFails.json.revision, version: afterFails.json.definition.version, digest: afterFails.json.digest, objects: afterFails.json.definition.objectTypes.length });

// real publish
const published = await rpc('publish.valid', { operationId: `r3-rel-publish-${Date.now()}`, expectedRevision: 6, kind: 'publishObjectRelease', payload: basePayload });
results.push(published);
const after = await active();
let verify = null;
if (after.status === 200 && after.json.definition?.version === 'snapshot-6') {
  const ad = active0.definition, nd = after.json.definition;
  const canon = (v) => JSON.stringify(v, Object.keys(v || {}).sort());
  const byId = (arr) => Object.fromEntries((arr || []).map((o) => [o.id, o]));
  const oldObjects = byId(ad.objectTypes), newObjects = byId(nd.objectTypes);
  const unchanged = Object.keys(oldObjects).every((id) => canon(oldObjects[id]) === canon(newObjects[id]));
  const targetAdded = !!newObjects[TARGET] && !oldObjects[TARGET];
  const relUnchanged = (nd.relationTypes || []).length === (ad.relationTypes || []).length && (nd.relationTypes || []).every((r, i) => canon(r) === canon(ad.relationTypes[i]));
  const release = (nd.sections?.releases || []).at(-1);
  const partnerAfter = await partner();
  verify = {
    revision: after.json.revision, version: nd.version, objectCount: nd.objectTypes.length,
    unchangedOtherObjects: unchanged, targetAdded, relationTypesUnchanged: relUnchanged,
    releaseTail: release ? { objectId: release.objectId, version: release.version, publication: release.publication, snapshotVersion: release.snapshotVersion, hasSnapshot: !!release.snapshot } : null,
    partner: { status: partnerAfter.status, rows: partnerAfter.json.rows?.length, matching: partnerAfter.json.matchingCount, modelVersion: partnerAfter.json.modelVersion },
  };
  console.log('after publish:', JSON.stringify(verify));
}
results.push({ step: 'active.afterPublish', status: after.status, revision: after.json.revision, version: after.json.definition?.version, digest: after.json.digest, objects: after.json.definition?.objectTypes?.length, verify });

// rollback pointer (always attempt if publish moved active)
let rollback = null;
if (after.status === 200 && after.json.definition?.version !== 'snapshot-5') {
  rollback = await rpc('rollback.activate-snapshot5', { operationId: `r3-rel-rollback-${Date.now()}`, expectedRevision: after.json.revision, kind: 'activateModel', payload: { modelId: 'local-ontology', version: 'snapshot-5' } });
  const back = await active();
  const backPartner = await partner();
  rollback.check = { status: back.status, revision: back.json.revision, version: back.json.definition?.version, digest: back.json.digest, objects: back.json.definition?.objectTypes?.length, partnerStatus: backPartner.status, partnerRows: backPartner.json.rows?.length };
  console.log('rollback:', JSON.stringify(rollback.check));
  results.push(rollback);
}
writeFileSync(`${OUT}/publish-object-r4.json`, JSON.stringify({ target: TARGET, snapshot, basePayload, results, verify, rollback }, null, 2));
console.log('wrote publish-object.json');
