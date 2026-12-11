// One-off production demo seed. Runs inside a release bundle with the backend's tsx:
// it reads the private shared config and writes one published type model + sample instances
// directly through the kernel service (no HTTP session, no browser credentials).
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Neo4jKernelStore} from '../../backend/src/ontology-kernel/neo4j/store.ts';
import {OntologyKernelService} from '../../backend/src/ontology-kernel/service.ts';

const shared = process.env.METAONTOOS_SHARED_ROOT ?? '/srv/metaontoos/shared';
const config = JSON.parse(await readFile(shared + '/backend-config.json', 'utf8'));
if (!config.ontologyKernel || !config.workspaceId || !config.operatorId) throw new Error('Shared config lacks kernel/workspace/operator identity');
const workspaceId = config.workspaceId;
const actor = {principalId: config.operatorId};
const store = new Neo4jKernelStore(config.ontologyKernel);
const service = new OntologyKernelService(store, async () => ({revision: 'demo-seed'}));

const modelId = 'ot-demo-0001';
const version = '1.0';
const property = (key, name, kind = 'string', required = false) => ({id: `${modelId}-${key}`, name, key, kind, required, origin: 'source'});
const definition = {
  modelId,
  version,
  objectTypes: [{
    id: modelId,
    name: '演示设备台账',
    key: 'demo_device',
    description: '线上演示场景：设备编码、名称、状态、金额与位置。',
    properties: [property('code', '设备编码', 'string', true), property('name', '设备名称'), property('status', '运行状态'), property('amount', '金额', 'number'), property('location', '位置编码')],
  }],
  relationTypes: [{
    id: 'rel-demo-linked-device',
    name: '关联设备',
    roles: [{id: 'from', objectTypeIds: [modelId], min: 0, max: 1}, {id: 'to', objectTypeIds: [modelId], min: 0, max: 1}],
  }],
  sections: {},
};

async function command(kind, payload) {
  const result = await service.execute(actor, {workspaceId, operationId: `demo-seed:${kind}:${randomUUID()}`, expectedRevision: 0, kind, payload});
  if (result.state !== 'committed') throw new Error(`demo seed ${kind} rejected: ${JSON.stringify(result).slice(0, 300)}`);
  return result;
}

const existing = await store.transaction(workspaceId, false, tx => tx.getModel({modelId, version}));
if (!existing) {
  const saved = await command('saveModel', definition);
  const published = await service.execute(actor, {workspaceId, operationId: `demo-seed:publish:${randomUUID()}`, expectedRevision: saved.receipt.revision, kind: 'publishModel', payload: {modelId, version}});
  if (published.state !== 'committed') throw new Error('demo seed publish rejected: ' + JSON.stringify(published).slice(0, 300));
}
const active = await store.transaction(workspaceId, false, tx => tx.getActiveModel(modelId));
if (!active) throw new Error('demo seed has no active model');
const model = {modelId, version, digest: active.digest};
const rows = [
  ['demo-device-001', 'DEV-001', '空压机', '运行', 4580, 'L-01'],
  ['demo-device-002', 'DEV-002', '冷却泵', '运行', 3320, 'L-01'],
  ['demo-device-003', 'DEV-003', '输送线', '停机', 2100, 'L-02'],
  ['demo-device-004', 'DEV-004', '包装机', '维护', 1750, 'L-02'],
  ['demo-device-005', 'DEV-005', '检测台', '运行', 960, 'L-03'],
];
let objects = 0;
for (const [objectId, code, name, status, amount, location] of rows) {
  const current = await store.transaction(workspaceId, false, tx => tx.getObject(objectId));
  if (current) continue;
  const values = {[`${modelId}-code`]: code, [`${modelId}-name`]: name, [`${modelId}-status`]: status, [`${modelId}-amount`]: amount, [`${modelId}-location`]: location};
  await command('putObject', {objectId, model, typeId: modelId, values});
  objects++;
}
const relationId = 'demo-device-link-001';
const relation = await store.transaction(workspaceId, false, tx => tx.getRelation?.(relationId));
if (!relation) {
  await command('putRelation', {relationId, model, typeId: 'rel-demo-linked-device', participants: [{roleId: 'from', objectId: 'demo-device-001'}, {roleId: 'to', objectId: 'demo-device-002'}], authority: {kind: 'platform'}});
}
console.log(JSON.stringify({modelId, version, objects, relationId, digest: active.digest}));
await store.close?.();
