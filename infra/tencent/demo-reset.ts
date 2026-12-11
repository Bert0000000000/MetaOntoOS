// One-off production demo seed + reset. Runs inside a release bundle as root with the backend's
// tsx. It backs up PostgreSQL in release.sh before this step and copies the Neo4j data directory
// best-effort, then truncates the business schemas, clears the kernel namespace, recreates the
// workspace row and seeds one published demo type with sample instances.
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {Neo4jKernelStore} from '../../backend/src/ontology-kernel/neo4j/store.ts';
import {OntologyKernelService} from '../../backend/src/ontology-kernel/service.ts';

const shared = process.env.METAONTOOS_SHARED_ROOT ?? '/srv/metaontoos/shared';
const config = JSON.parse(await readFile(shared + '/backend-config.json', 'utf8'));
const admin = JSON.parse(await readFile(shared + '/database-admin.json', 'utf8'));
if (!config.ontologyKernel || !config.workspaceId || !config.operatorId) throw new Error('Shared config lacks kernel/workspace/operator identity');
const workspaceId = config.workspaceId, operatorId = config.operatorId;
if (process.env.DEMO_RESET_CHECK === '1') {
  console.log(JSON.stringify({shared, workspaceId, operatorId, kernel: Boolean(config.ontologyKernel), adminUrl: Boolean(admin.databaseUrl)}));
  process.exit(0);
}
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
const backupDir = `${shared}/demo-reset-backups/${stamp}`;
await mkdir(backupDir, {recursive: true});

// Best-effort Neo4j data copy. The authoritative business rollback is the release.sh pg_dumpall;
// this copy preserves graph bytes for manual recovery when docker access is available.
try {
  const container = execFileSync('docker', ['ps', '--format', '{{.Names}}'], {encoding: 'utf8'}).split('\n').find(name => name.includes('ontology'));
  if (!container) throw new Error('no ontology container');
  execFileSync('docker', ['cp', `${container}:/data`, `${backupDir}/neo4j-data`], {stdio: 'inherit'});
  console.log('NEO4J_BACKUP', `${backupDir}/neo4j-data`);
} catch (error) {
  console.error('NEO4J_BACKUP_WARNING', error instanceof Error ? error.message : String(error));
}

// PostgreSQL business reset: ontology/data/application schemas only. Identity, shared configuration,
// personal AI credentials and storage object records are left untouched.
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const postgres = require('postgres');
const sql = postgres(admin.databaseUrl, {max: 1, onnotice: () => {}});
try {
  const rows = await sql`select schemaname, tablename from pg_tables where schemaname in ('metaontoos_ontology','metaontoos_data','metaontoos_application') order by schemaname, tablename`;
  const tables = rows.map(row => {
    if (!/^[a-z_]+$/.test(row.schemaname) || !/^[a-z_]+$/.test(row.tablename)) throw new Error('unexpected table name');
    return `"${row.schemaname}"."${row.tablename}"`;
  });
  if (tables.length) await sql.unsafe(`TRUNCATE TABLE ${tables.join(', ')} CASCADE`);
  await sql`insert into metaontoos_shared.workspaces(id,operator_id,revision,state) values(${workspaceId},${operatorId},0,'{}'::jsonb) on conflict (id) do nothing`;
  await sql`insert into metaontoos_ontology.workspaces(id,operator_id,revision,snapshot) values(${workspaceId},${operatorId},0,'{}'::jsonb) on conflict (id) do update set operator_id=excluded.operator_id,revision=0,snapshot='{}'::jsonb`;
  console.log('PG_RESET', JSON.stringify({tables: tables.length, workspaceId}));
} finally {
  await sql.end();
}

// Kernel namespace clear. Neo4j HTTP is loopback-only and authenticated by the private kernel config.
async function cypher(statement, parameters = {}) {
  const origin = config.ontologyKernel.origin.replace(/\/$/, '');
  const auth = 'Basic ' + Buffer.from(`${config.ontologyKernel.username}:${config.ontologyKernel.password}`).toString('base64');
  const response = await fetch(origin + '/db/neo4j/tx/commit', {
    method: 'POST',
    headers: {Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify({statements: [{statement, parameters}]}),
  });
  const body = await response.json();
  if (!response.ok || body.errors?.length) throw new Error('neo4j reset failed: ' + JSON.stringify(body).slice(0, 400));
  return body;
}
await cypher('MATCH (n {namespace:$namespace}) DETACH DELETE n', {namespace: config.ontologyKernel.namespace});
console.log('NEO4J_RESET', config.ontologyKernel.namespace);

// Seed one published demo type and five instances through the kernel service.
const store = new Neo4jKernelStore(config.ontologyKernel);
const service = new OntologyKernelService(store, async () => ({revision: 'demo-seed'}));
const actor = {principalId: operatorId};
const modelId = 'ot-demo-0001', version = '1.0';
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
const saved = await command('saveModel', definition);
const published = await service.execute(actor, {workspaceId, operationId: `demo-seed:publish:${randomUUID()}`, expectedRevision: saved.receipt.revision, kind: 'publishModel', payload: {modelId, version}});
if (published.state !== 'committed') throw new Error('demo seed publish rejected: ' + JSON.stringify(published).slice(0, 300));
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
for (const [objectId, code, name, status, amount, location] of rows) {
  const values = {[`${modelId}-code`]: code, [`${modelId}-name`]: name, [`${modelId}-status`]: status, [`${modelId}-amount`]: amount, [`${modelId}-location`]: location};
  await command('putObject', {objectId, model, typeId: modelId, values});
}
await command('putRelation', {relationId: 'demo-device-link-001', model, typeId: 'rel-demo-linked-device', participants: [{roleId: 'from', objectId: 'demo-device-001'}, {roleId: 'to', objectId: 'demo-device-002'}], authority: {kind: 'platform'}});
const receipt = {at: new Date().toISOString(), workspaceId, modelId, version, digest: active.digest, objects: rows.length, relation: 'demo-device-link-001', backupDir};
await writeFile(`${backupDir}/demo-reset-receipt.json`, JSON.stringify(receipt, null, 2));
await store.close?.();
console.log(JSON.stringify(receipt));
