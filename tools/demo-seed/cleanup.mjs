#!/usr/bin/env node
/**
 * demo-only 探针清理（精确 ID，默认 dry-run）。
 *
 * 只处理本轮验证 putObject/putRelation 时写入的 3 条探针，不接受任意 ID：
 *   - demo-material-PROBE-0001
 *   - demo-inventory-PROBE-0001
 *   - demo-rel-PROBE-0001
 *
 * 守卫：config.demo=true、workspaceId=demo-ontology、namespace=metaontoos_demo、
 * bucket=metaontoos-demo、port=3108。删除只按 namespace+workspace+精确 ID。
 *
 * 用法：
 *   node tools/demo-seed/cleanup.mjs                 # dry-run（默认）
 *   node tools/demo-seed/cleanup.mjs --execute --confirm=demo-ontology
 *
 * 退出码：0 成功/计划；1 校验失败；2 守卫或确认失败。
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertDemoTarget, loadDemoConfig } from './lib/http-client.mjs';
import { neo4jClient } from './lib/neo4j-http.mjs';

const DEFAULT_CONFIG = 'D:/Hermes/Runtime/MetaOntoOS/demo/backend-config.json';
export const PROBE_IDS = Object.freeze({
  objects: ['demo-material-PROBE-0001', 'demo-inventory-PROBE-0001'],
  relations: ['demo-rel-PROBE-0001'],
  operations: ['demo-seed:probe:object:1', 'demo-seed:probe:object:2', 'demo-seed:probe:relation:1'],
});
export const CONFIRM_PHRASE = 'demo-ontology';

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const inline = argv.find((item) => item.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

export async function inspectProbeState(client, namespace, workspaceId) {
  const ns = { namespace, workspaceId };
  const total = await client.query('MATCH (n {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(n) AS nodes', ns);
  const objects = await client.query(
    `MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId})
     WHERE i.objectId IN $ids
     OPTIONAL MATCH (i)-[:HAS_REVISION]->(r)
     RETURN i.objectId AS objectId, count(r) AS revisions ORDER BY objectId`,
    { ...ns, ids: PROBE_IDS.objects },
  );
  const relations = await client.query(
    `MATCH (i:OntoKernelRelation {namespace:$namespace,workspaceId:$workspaceId})
     WHERE i.relationId IN $ids
     OPTIONAL MATCH (i)-[:HAS_REVISION]->(r)
     RETURN i.relationId AS relationId, count(r) AS revisions ORDER BY relationId`,
    { ...ns, ids: PROBE_IDS.relations },
  );
  const operations = await client.query(
    `MATCH (o:OntoKernelOperation {namespace:$namespace,workspaceId:$workspaceId})
     WHERE o.operationId IN $ids RETURN o.operationId AS operationId ORDER BY operationId`,
    { ...ns, ids: PROBE_IDS.operations },
  );
  return {
    totalNodes: Number(total.rows[0]?.[0] ?? 0),
    objects: objects.rows.map(([objectId, revisions]) => ({ objectId, revisions: Number(revisions) })),
    relations: relations.rows.map(([relationId, revisions]) => ({ relationId, revisions: Number(revisions) })),
    operations: operations.rows.map(([operationId]) => operationId),
  };
}

export async function executeProbeCleanup(client, namespace, workspaceId) {
  const ns = { namespace, workspaceId };
  return client.run([
    {
      statement: `MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId})
        WHERE i.objectId IN $ids
        OPTIONAL MATCH (i)-[:HAS_REVISION]->(r)
        DETACH DELETE i, r`,
      parameters: { ...ns, ids: PROBE_IDS.objects },
    },
    {
      statement: `MATCH (i:OntoKernelRelation {namespace:$namespace,workspaceId:$workspaceId})
        WHERE i.relationId IN $ids
        OPTIONAL MATCH (i)-[:HAS_REVISION]->(r)
        DETACH DELETE i, r`,
      parameters: { ...ns, ids: PROBE_IDS.relations },
    },
    {
      statement: `MATCH (o:OntoKernelOperation {namespace:$namespace,workspaceId:$workspaceId})
        WHERE o.operationId IN $ids
        DETACH DELETE o`,
      parameters: { ...ns, ids: PROBE_IDS.operations },
    },
  ]);
}

function auditPath(configPath, stamp) {
  const dir = join(dirname(configPath), 'audit');
  mkdirSync(dir, { recursive: true });
  return join(dir, `cleanup-probes-${stamp}.json`);
}

async function main() {
  const configPath = resolve(arg('config', DEFAULT_CONFIG));
  const execute = has('execute');
  const confirm = arg('confirm', '');
  try {
    const config = loadDemoConfig(configPath);
    const guard = assertDemoTarget(config);
    if (execute && confirm !== CONFIRM_PHRASE) {
      throw Object.assign(new Error(`--execute 需要 --confirm=${CONFIRM_PHRASE}`), { code: 'CONFIRM_REQUIRED' });
    }
    const client = await neo4jClient({
      origin: config.ontologyKernel.origin,
      username: config.ontologyKernel.username,
      password: config.ontologyKernel.password,
      timeoutMs: 30000,
    });
    const before = await inspectProbeState(client, guard.neo4j.namespace, guard.workspaceId);
    const plan = {
      mode: execute ? 'execute' : 'dry-run',
      target: guard,
      probes: PROBE_IDS,
      before,
      guardChecks: {
        demo: guard.demo === true,
        workspace: guard.workspaceId === 'demo-ontology',
        namespace: guard.neo4j.namespace === 'metaontoos_demo',
        bucket: guard.bucket === 'metaontoos-demo',
      },
    };
    let after = null;
    let executed = false;
    if (execute) {
      if (!before.objects.length && !before.relations.length) {
        plan.result = 'already-clean';
      } else {
        await executeProbeCleanup(client, guard.neo4j.namespace, guard.workspaceId);
        executed = true;
        after = await inspectProbeState(client, guard.neo4j.namespace, guard.workspaceId);
        if (after.objects.length || after.relations.length) {
          throw new Error(`清理后仍有探针残留：${JSON.stringify({ objects: after.objects, relations: after.relations })}`);
        }
        plan.result = 'cleaned';
      }
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const audit = {
      auditVersion: '1.0',
      action: 'demo-seed-cleanup-probes',
      at: new Date().toISOString(),
      mode: execute ? 'execute' : 'dry-run',
      executed,
      target: guard,
      probes: PROBE_IDS,
      before,
      after,
      delta: after ? { nodes: after.totalNodes - before.totalNodes } : null,
      result: plan.result ?? 'planned',
      note: '只删 3 条精确探针及其 revision/关系；不按标签批量删，不碰 local-ontology/生产。',
    };
    const path = auditPath(configPath, stamp);
    writeFileSync(path, `${JSON.stringify(audit, null, 2)}\n`, 'utf8');
    plan.auditPath = path;
    if (has('json')) console.log(JSON.stringify(plan, null, 2));
    else {
      console.log(`[cleanup] ${execute ? (executed ? 'CLEANED' : 'ALREADY CLEAN') : 'DRY-RUN'} · ${guard.workspaceId} / ${guard.neo4j.namespace}`);
      console.log(`  before: nodes=${before.totalNodes} objects=${before.objects.length} relations=${before.relations.length} ops=${before.operations.length}`);
      if (after) console.log(`  after:  nodes=${after.totalNodes} objects=${after.objects.length} relations=${after.relations.length} ops=${after.operations.length}`);
      console.log(`  audit: ${path}`);
    }
    process.exitCode = 0;
  } catch (error) {
    const code = error?.code === 'CONFIRM_REQUIRED' ? 2 : error?.code === 'NOT_DEMO_TARGET' || error?.code === 'CONFIG_UNREADABLE' ? 2 : 1;
    if (has('json')) console.log(JSON.stringify({ ok: false, code: error?.code ?? 'ERROR', message: String(error?.message ?? error) }, null, 2));
    else console.error(`[cleanup] ${error?.code ?? 'ERROR'}: ${error?.message ?? error}`);
    process.exitCode = code;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
