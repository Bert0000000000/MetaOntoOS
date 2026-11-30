import { randomUUID } from 'node:crypto';
import { login, makeCaller, save } from './lib.mjs';
const call = makeCaller((await login()).cookie);
const nonce = `r8x-objrelease-${Date.now().toString(36)}`;
const out = { nonce, steps: [], modelId: nonce, objectId: 'object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118' };
const slimModel = (b) => b && ({ modelId: b.modelId, version: b.version, revision: b.revision, status: b.status, digest: b.digest, snapshotVersion: b.snapshotVersion, snapshotRevision: b.snapshotRevision, releases: (b.definition?.sections?.source?.releases ?? b.sections?.source?.releases ?? []).length });
const readVersion = async (version) => {
  const r = await call(`/ontology-kernel-api/models/${encodeURIComponent(nonce)}/versions/${encodeURIComponent(version)}`);
  return { status: r.status, code: r.body?.code ?? null, body: r.body?.definition ? { ...r.body, definition: undefined } : r.body, full: r.body };
};
const readActive = async () => { const r = await call('/ontology-kernel-api/models/active'); return { status: r.status, body: r.body }; };
const cmd = async (name, kind, payload, expectedRevision) => {
  const operationId = randomUUID();
  const r = await call('/ontology-kernel-api/commands', { method: 'POST', body: { operationId, expectedRevision, kind, payload } });
  const b = r.body ?? {};
  const rec = { name, status: r.status, code: b.code ?? null, state: b.state ?? null, receipt: b.receipt ?? null, message: b.message ?? null, operationId };
  out.steps.push(rec); console.log(name, r.status, b.code ?? '', b.state ?? '', JSON.stringify(b.receipt ?? {}).slice(0, 200));
  if (r.status !== 200) out.failed = { ...rec, body: b };
  return r;
};
const baseResp = await call('/ontology-kernel-api/models/acceptance-r6-f1-20261126000349/versions/1');
const base = baseResp.body?.definition ?? baseResp.body;
out.baseStatus = baseResp.status;
console.log('base', baseResp.status, base?.modelId, base?.version, 'objects', base?.objectTypes?.length, 'source', !!base?.sections?.source);
if (!base?.sections?.source) { out.blocked = 'base definition is not workbench-shaped'; }
else {
  const def09 = structuredClone(base); def09.modelId = nonce; def09.version = '0.9';
  await cmd('save-0.9', 'saveModel', def09, 0);
  await cmd('publish-0.9', 'publishModel', { modelId: nonce, version: '0.9' }, 1);
  const v09 = await readVersion('0.9'); out.v09 = slimModel(v09.full); out.v09Revision = v09.full?.revision;
  await cmd('save-1.0', 'saveModel', (() => { const d = structuredClone(base); d.modelId = nonce; d.version = '1.0'; return d; })(), 0);
  await cmd('publish-1.0', 'publishModel', { modelId: nonce, version: '1.0' }, 1);
  const v10 = await readVersion('1.0'); out.v10 = slimModel(v10.full);
  const activeBefore = await readActive(); out.activeBeforeRelease = slimModel(activeBefore.body);
  // draft source v1.1 differs from active in the owned object projection
  const draft = structuredClone(base); draft.modelId = nonce; draft.version = '1.1';
  const prop = { id: 'property-r8x-release-check', kind: 'string', required: false, name: '发布验证属性' };
  draft.objectTypes[0] = { ...draft.objectTypes[0], properties: [...(draft.objectTypes[0].properties ?? []), prop] };
  const workingObjects = draft.sections.source.working.objects;
  const idx = workingObjects.findIndex(o => o.id === out.objectId);
  workingObjects[idx] = { ...workingObjects[idx], properties: [...(workingObjects[idx].properties ?? []), { id: prop.id, kind: 'string', required: false, name: prop.name }] };
  await cmd('save-1.1-draft', 'saveModel', draft, 0);
  const v11 = await readVersion('1.1'); out.v11Draft = { ...slimModel(v11.full), revision: v11.full?.revision, status: v11.full?.status };
  const releaseBody = {
    modelId: nonce, objectId: out.objectId, version: '2.0',
    source: { modelId: nonce, version: '1.1', revision: v11.full?.revision },
    release: { objectId: out.objectId, version: '2.0', objectName: '验收设备甲', objectKey: 'equipment-a-release-check', note: `round8 ${nonce}`, scope: 'verification', publication: 'formal', snapshot: { marker: nonce, capturedAt: new Date().toISOString(), objectId: out.objectId } },
  };
  await cmd('publish-object-release', 'publishObjectRelease', releaseBody, out.v10?.revision);
  const activeAfterRelease = await readActive(); out.activeAfterRelease = slimModel(activeAfterRelease.body);
  const v10After = await readVersion('1.0'); out.v10AfterRelease = { ...slimModel(v10After.full), releaseLog: (v10After.full?.definition?.sections?.source?.releases ?? []).map(r => ({ objectId: r.objectId, version: r.version, snapshotVersion: r.snapshotVersion, snapshotRevision: r.snapshotRevision, publication: r.publication })) };
  out.releaseRetained = out.v10AfterRelease.releaseLog.some(r => r.objectId === out.objectId && r.version === '2.0');
  await cmd('rollback-activate-0.9', 'activateModel', { modelId: nonce, version: '0.9' }, out.activeAfterRelease?.revision ?? 3);
  const activeAfterRollback = await readActive(); out.activeAfterRollback = slimModel(activeAfterRollback.body);
  const v09After = await readVersion('0.9'); out.v09AfterRollback = slimModel(v09After.full);
  const v10Still = await readVersion('1.0'); out.v10AfterRollback = { ...slimModel(v10Still.full), releaseLog: (v10Still.full?.definition?.sections?.source?.releases ?? []).length };
  out.snapshotChanged = out.activeBeforeRelease?.digest !== out.activeAfterRelease?.digest && out.activeAfterRelease?.digest !== out.activeAfterRollback?.digest;
  out.activeRestored = JSON.stringify(out.activeAfterRollback) === JSON.stringify(out.v09AfterRollback);
  out.assertions = {
    releaseCommitted: out.steps.find(s => s.name === 'publish-object-release')?.state === 'committed',
    activeSnapshotVersionIncreased: out.activeAfterRelease?.snapshotVersion > out.activeBeforeRelease?.snapshotVersion,
    rollbackMovedPointer: out.activeAfterRollback?.version === '0.9' && out.activeAfterRollback?.digest === out.v09?.digest,
    releaseRetained: out.releaseRetained === true,
  };
  console.log('assertions', JSON.stringify(out.assertions));
}
save('probe-obj-release.json', out);
console.log('saved; model', nonce);
