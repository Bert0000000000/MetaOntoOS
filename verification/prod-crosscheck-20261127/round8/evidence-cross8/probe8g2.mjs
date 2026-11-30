import { randomUUID } from 'node:crypto';
import { login, makeCaller, save } from './lib.mjs';
const call = makeCaller((await login()).cookie);
const fs = await import('node:fs');
const out = JSON.parse(fs.readFileSync('probe-obj-release.json','utf8'));
const nonce = out.nonce;
const r = await call('/ontology-kernel-api/commands', { method: 'POST', body: { operationId: randomUUID(), expectedRevision: 3, kind: 'activateModel', payload: { modelId: nonce, version: '0.9' } } });
console.log('activate', r.status, JSON.stringify(r.body).slice(0,400));
out.rollback = { status: r.status, body: r.body };
const list = await call('/ontology-kernel-api/models?page=1&pageSize=50');
out.afterRollbackVersions = (list.body?.items ?? []).filter(m=>m.modelId===nonce).map(m=>({version:m.version,revision:m.revision,status:m.status,active:m.active,activeInModel:m.activeInModel,workspaceActive:m.workspaceActive}));
const snap = await call(`/ontology-kernel-api/models/${nonce}/versions/snapshot-1`);
out.snapshot1 = { status: snap.status, revision: snap.body?.revision, status: snap.body?.status, releases: (snap.body?.definition?.sections?.source?.releases ?? []).length, release: (snap.body?.definition?.sections?.source?.releases ?? [])[0] };
const v09 = await call(`/ontology-kernel-api/models/${nonce}/versions/0.9`);
out.v09 = { revision: v09.body?.revision, digest: v09.body?.digest };
out.assertions = {
  releaseCommitted: out.steps?.find?.(s=>s.name==='publish-object-release')?.state === 'committed',
  snapshotCreated: out.afterRollbackVersions.some(v=>v.version==='snapshot-1'&&v.revision===3),
  rollbackMovedActive: out.afterRollbackVersions.filter(v=>v.activeInModel).map(v=>v.version).join(',') === '0.9',
  releaseRetained: (snap.body?.definition?.sections?.source?.releases ?? []).length === 1 && out.snapshot1.release?.version === '2.0',
  activeSnapshotChanged: out.snapshot1.release?.snapshotVersion === 'snapshot-1' && out.v09.digest !== snap.body?.digest,
  workspaceUntouched: (await call('/ontology-kernel-api/models/active')).body?.definition?.modelId === 'local-ontology',
};
console.log('assertions', JSON.stringify(out.assertions));
save('probe-obj-release.json', out);
