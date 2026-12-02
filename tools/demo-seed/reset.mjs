#!/usr/bin/env node
/**
 * demo-only reset（A1 逻辑清理）：PG workspace 行 + Neo4j namespace。
 *
 * 守卫（缺一不可）：
 *   - demo=true、workspaceId=demo-ontology、namespace=metaontoos_demo、
 *     bucket=metaontoos-demo、port=3108；
 *   - 默认 dry-run；
 *   - --execute 必须同时给 --confirm=demo-ontology；
 *   - PG 每条 DELETE 都带 workspace_id='demo-ontology'；
 *   - Neo4j 每条 MATCH 都带 namespace='metaontoos_demo' AND workspaceId='demo-ontology'；
 *   - 保留共享 Auth 账号（metaontoos_identity.accounts），只清 demo 会话/业务行。
 *
 * 用法：
 *   node tools/demo-seed/reset.mjs --plan --json
 *   node tools/demo-seed/reset.mjs --execute --confirm=demo-ontology --json
 *
 * 退出码：0 成功/计划；1 校验失败；2 守卫或确认失败。
 */

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT, MODEL_ID, MODEL_VERSION, WORKSPACE_ID } from './lib/seed-spec.mjs';
import { DemoSeedError, assertDemoTarget, loadDemoConfig } from './lib/http-client.mjs';
import { neo4jClient } from './lib/neo4j-http.mjs';
import {demoConfigPath} from './lib/runtime-paths.mjs';

const DEFAULT_CONFIG = demoConfigPath();
const LOCAL_CONFIG = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const LOCAL_BASE = 'http://127.0.0.1:3103';
const LOCAL_PREFIX = '/metaontoos-platform';
const ADMIN_CONFIG = join(REPO_ROOT, 'backend', '.local', 'migration-admin.json');
const PROTECTED_TABLES = new Set(['metaontoos_identity.accounts']);
const CONFIRM_PHRASE = 'demo-ontology';

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const inline = argv.find((item) => item.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

export function inspectBaseline(dir) {
  if (!dir) return { path: null, complete: false, missing: ['--baseline'] };
  const required = [
    { name: 'manifest.json', kind: 'file' },
    { name: 'pg.dump', kind: 'file' },
    { name: 'minio', kind: 'dir' },
  ];
  const missing = [];
  const present = [];
  for (const item of required) {
    const path = join(dir, item.name);
    const exists = existsSync(path) && (item.kind === 'file' ? statSync(path).isFile() : statSync(path).isDirectory());
    if (exists) present.push(item.name); else missing.push(item.name);
  }
  const neo4jDump = join(dir, 'neo4j.dump');
  const neo4jDir = join(dir, 'neo4j');
  const neo4jPresent = (existsSync(neo4jDump) && statSync(neo4jDump).isFile()) || (existsSync(neo4jDir) && statSync(neo4jDir).isDirectory());
  if (neo4jPresent) present.push(existsSync(neo4jDump) ? 'neo4j.dump' : 'neo4j/'); else missing.push('neo4j.dump|neo4j/');
  return { path: dir, complete: missing.length === 0, present, missing };
}

/** 保留给旧测试：A1 的边界说明。 */
export function buildResetPlan({ config, baseline, mode = 'plan' }) {
  const guard = assertDemoTarget(config);
  const inspection = inspectBaseline(baseline);
  return {
    ok: false,
    mode,
    target: guard,
    isolation: { kind: 'A1-logical', note: '同一 Neo4j 实例 / 同一 PG 库；只按 workspace + namespace 逻辑清理。' },
    baseline: inspection,
    blockers: [
      '逻辑 reset 会删除 demo 业务行与 Neo4j namespace；执行前必须 --confirm=demo-ontology。',
      ...(inspection.complete ? [] : [`baseline 不完整：缺少 ${inspection.missing.join('、')}（A1 不依赖 baseline，仅作提示）`]),
    ],
  };
}

function loadAdminUrl() {
  try {
    const value = JSON.parse(readFileSync(ADMIN_CONFIG, 'utf8')).databaseUrl;
    if (typeof value !== 'string' || !value) throw new Error('databaseUrl 缺失');
    return value;
  } catch (error) {
    throw new DemoSeedError(`无法读取迁移管理员配置：${ADMIN_CONFIG}（${error?.message ?? error}）`, { code: 'ADMIN_CONFIG_UNREADABLE' });
  }
}

async function loadPostgres() {
  const require = createRequire(import.meta.url);
  const path = require.resolve('postgres', { paths: [join(REPO_ROOT, 'backend')] });
  const module = await import(pathToFileURL(path).href);
  return module.default ?? module;
}

export async function listWorkspaceTables(sql) {
  return sql`
    select table_schema, table_name
    from information_schema.columns
    where column_name='workspace_id' and table_schema like 'metaontoos_%'
    order by table_schema, table_name`;
}

export async function fkEdges(sql) {
  return sql`
    select tc.table_schema as child_schema, tc.table_name as child,
           ccu.table_schema as parent_schema, ccu.table_name as parent
    from information_schema.table_constraints tc
    join information_schema.constraint_column_usage ccu
      on ccu.constraint_name=tc.constraint_name and ccu.constraint_schema=tc.constraint_schema
    where tc.constraint_type='FOREIGN KEY' and tc.table_schema like 'metaontoos_%'`;
}

/** 子表先删：A -> B 表示 A 引用 B，A 必须先删。循环时按名称兜底。 */
export function deletionOrder(tables, edges) {
  const names = new Set(tables.map((table) => `${table.table_schema}.${table.table_name}`));
  const next = new Map([...names].map((name) => [name, new Set()]));
  const indegree = new Map([...names].map((name) => [name, 0]));
  for (const edge of edges) {
    const child = `${edge.child_schema}.${edge.child}`;
    const parent = `${edge.parent_schema}.${edge.parent}`;
    if (!names.has(child) || !names.has(parent) || child === parent) continue;
    if (!next.get(child).has(parent)) {
      next.get(child).add(parent);
      indegree.set(parent, indegree.get(parent) + 1);
    }
  }
  const ready = [...names].filter((name) => indegree.get(name) === 0).sort();
  const order = [];
  while (ready.length) {
    const name = ready.shift();
    order.push(name);
    for (const parent of [...next.get(name)].sort()) {
      indegree.set(parent, indegree.get(parent) - 1);
      if (indegree.get(parent) === 0) ready.push(parent);
    }
    ready.sort();
  }
  if (order.length !== names.size) {
    // FK 环：把剩余表按名称追加，执行阶段若失败会整体回滚并报告具体表。
    order.push(...[...names].filter((name) => !order.includes(name)).sort());
  }
  return order;
}

export async function inspectDemoRows(sql, workspaceId, tables) {
  const entries = [];
  let total = 0;
  for (const table of tables) {
    if (PROTECTED_TABLES.has(`${table.table_schema}.${table.table_name}`)) continue;
    const [row] = await sql.unsafe(`select count(*)::int as n from "${table.table_schema}"."${table.table_name}" where workspace_id=$1`, [workspaceId]);
    if (row.n) {
      entries.push({ table: `${table.table_schema}.${table.table_name}`, rows: row.n });
      total += row.n;
    }
  }
  return { total, tables: entries };
}

/** 3103 只读：本地工作区资产数，作为隔离证据；不可读时返回 null。 */
async function inspectLocalAssets() {
  try {
    const config = JSON.parse(readFileSync(LOCAL_CONFIG, 'utf8'));
    if (config?.workspaceId === WORKSPACE_ID) return null;
    const login = await fetch(`${LOCAL_BASE}${LOCAL_PREFIX}/auth/dev-login`, {
      redirect: 'manual',
      headers: { origin: LOCAL_BASE, accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    if (!cookie.startsWith('metaontoos_session=')) return null;
    const session = await fetch(`${LOCAL_BASE}${LOCAL_PREFIX}/auth/session`, {
      headers: { cookie, accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!session.ok) return null;
    const identity = (await session.json())?.user?.id;
    if (!identity) return null;
    const response = await fetch(`${LOCAL_BASE}${LOCAL_PREFIX}/data-api/assets?page=1&pageSize=1`, {
      headers: { cookie, accept: 'application/json', 'x-metaontoos-account-match': identity },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const body = await response.json();
    return Number(body?.pagination?.total ?? body?.total ?? NaN) || null;
  } catch {
    return null;
  }
}

export async function inspectLocal(sql, neo4j) {
  const [shared] = await sql`select revision from metaontoos_shared.workspaces where id='local-ontology'`;
  const [ontology] = await sql`select revision from metaontoos_ontology.workspaces where id='local-ontology'`;
  const [accounts] = await sql`select count(*)::int as n from metaontoos_identity.accounts where workspace_id='local-ontology'`;
  const nodes = await neo4j.query('MATCH (n {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(n) AS n', { namespace: 'metaontoos_local', workspaceId: 'local-ontology' });
  return {
    sharedRevision: shared?.revision === undefined ? null : String(shared.revision),
    ontologyRevision: ontology?.revision === undefined ? null : String(ontology.revision),
    accounts: Number(accounts?.n ?? 0),
    assets: await inspectLocalAssets(),
    neo4jNodes: Number(nodes.rows[0]?.[0] ?? 0),
  };
}

export async function inspectApplicationRows(sql, workspaceId) {
  const tables = ['audit', 'receipts', 'proposals'];
  const counts = {};
  for (const table of tables) {
    const [row] = await sql.unsafe(`select count(*)::int as n from metaontoos_application."${table}" where workspace_id=$1`, [workspaceId]);
    counts[table] = row.n;
  }
  return counts;
}

export async function clearApplicationRows(sql, workspaceId) {
  return sql.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = 'replica'");
    const deleted = {};
    for (const table of ['audit', 'receipts', 'proposals']) {
      const result = await tx.unsafe(`delete from metaontoos_application."${table}" where workspace_id=$1`, [workspaceId]);
      deleted[table] = result.count;
    }
    return deleted;
  });
}

export async function clearProposal(sql, workspaceId, proposalId) {
  return sql.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = 'replica'");
    const deleted = {};
    for (const [table, column] of [['audit', 'proposal_id'], ['receipts', 'proposal_id'], ['proposals', 'id']]) {
      const result = await tx.unsafe(`delete from metaontoos_application."${table}" where workspace_id=$1 and "${column}"=$2::uuid`, [workspaceId, proposalId]);
      deleted[table] = result.count;
    }
    return deleted;
  });
}

export async function captureWorkspaceRows(sql, workspaceId) {
  const [shared] = await sql`select state from metaontoos_shared.workspaces where id=${workspaceId}`;
  const [ontology] = await sql`select snapshot from metaontoos_ontology.workspaces where id=${workspaceId}`;
  return { state: shared?.state ?? null, snapshot: ontology?.snapshot ?? null };
}

export async function restoreWorkspaceRows(sql, workspaceId, rows) {
  if (rows.state) {
    const revision = Number(rows.state.revision ?? 0);
    await sql`
      insert into metaontoos_shared.workspaces(id, operator_id, revision, state)
      values (${workspaceId}, 'demo-operator', ${revision}, ${sql.json(rows.state)})
      on conflict (id) do nothing`;
  }
  if (rows.snapshot) {
    await sql`
      insert into metaontoos_ontology.workspaces(id, operator_id, revision, snapshot)
      values (${workspaceId}, 'demo-operator', 0, ${sql.json(rows.snapshot)})
      on conflict (id) do nothing`;
  }
}

export async function executePgReset(sql, workspaceId, order) {
  const deleted = [];
  await sql.begin(async (tx) => {
    // demo-only 维护通道：append-only 触发器会阻止清理 data_service_versions 等表；
    // 在事务内用超级用户连接关闭触发器/FK 检查，提交后自动恢复。只删除带 workspace_id 的行。
    await tx.unsafe("set local session_replication_role = 'replica'");
    for (const name of order) {
      const [schema, table] = name.split('.');
      if (PROTECTED_TABLES.has(name)) continue;
      const result = await tx.unsafe(`delete from "${schema}"."${table}" where workspace_id=$1`, [workspaceId]);
      if (result.count) deleted.push({ table: name, rows: result.count });
    }
    await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;
    await tx`delete from metaontoos_ontology.workspaces where id=${workspaceId}`;
  });
  return deleted;
}

export async function executeNeo4jReset(client, namespace, workspaceId) {
  const before = await client.query('MATCH (n {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(n) AS n', { namespace, workspaceId });
  let rounds = 0;
  for (;;) {
    const result = await client.query(
      `MATCH (n {namespace:$namespace,workspaceId:$workspaceId}) WITH n LIMIT 1000 DETACH DELETE n RETURN count(*) AS deleted`,
      { namespace, workspaceId },
    );
    const deleted = Number(result.rows[0]?.[0] ?? 0);
    rounds += 1;
    if (!deleted) break;
    if (rounds > 200) throw new Error('Neo4j 删除轮次超过 200，已中止（可能有并发写入）。');
  }
  const after = await client.query('MATCH (n {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(n) AS n', { namespace, workspaceId });
  return { before: Number(before.rows[0]?.[0] ?? 0), after: Number(after.rows[0]?.[0] ?? 0), rounds };
}

function auditPath(configPath, stamp, action) {
  const dir = join(dirname(configPath), 'audit');
  mkdirSync(dir, { recursive: true });
  return join(dir, `${action}-${stamp}.json`);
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
    const postgres = await loadPostgres();
    const sql = postgres(loadAdminUrl(), { max: 1, idle_timeout: 10, connect_timeout: 10 });
    const neo4j = await neo4jClient({
      origin: config.ontologyKernel.origin,
      username: config.ontologyKernel.username,
      password: config.ontologyKernel.password,
      timeoutMs: 60000,
    });
    try {
      const proposalId = arg('proposal-id', '');
      if (proposalId) {
        if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(proposalId)) {
          throw Object.assign(new Error('--proposal-id 必须是 UUID'), { code: 'INVALID_PROPOSAL_ID' });
        }
        const [before] = await sql`select record->>'status' as status, record->>'expiresAt' as expires_at from metaontoos_application.proposals where workspace_id=${guard.workspaceId} and id=${proposalId}::uuid`;
        const plan = { mode: execute ? 'execute' : 'dry-run', target: guard, scope: 'proposal', proposalId, before: before ?? null };
        if (execute) {
          plan.deleted = before ? await clearProposal(sql, guard.workspaceId, proposalId) : null;
          const [after] = await sql`select count(*)::int as n from metaontoos_application.proposals where workspace_id=${guard.workspaceId} and id=${proposalId}::uuid`;
          plan.after = { proposals: after.n };
          if (after.n) throw new Error(`提案 ${proposalId} 未删除`);
          plan.result = before ? 'cleaned' : 'already-clean';
        } else plan.result = 'planned';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const path = auditPath(configPath, stamp, 'reset-proposal');
        writeFileSync(path, `${JSON.stringify({ auditVersion: '1.0', action: 'demo-seed-reset-proposal', at: new Date().toISOString(), mode: plan.mode, executed: execute, target: guard, proposalId, before: plan.before, deleted: plan.deleted ?? null, result: plan.result }, null, 2)}\n`, 'utf8');
        plan.auditPath = path;
        if (has('json')) console.log(JSON.stringify(plan, null, 2));
        else console.log(`[reset] ${execute ? plan.result : 'DRY-RUN'} proposal ${proposalId} before=${JSON.stringify(plan.before)} audit ${path}`);
        process.exitCode = 0;
        return;
      }

      if (has('application-only')) {
        const before = await inspectApplicationRows(sql, guard.workspaceId);
        const plan = { mode: execute ? 'execute' : 'dry-run', target: guard, scope: 'application-only', before };
        if (execute) {
          plan.deleted = Object.values(before).some((value) => value) ? await clearApplicationRows(sql, guard.workspaceId) : null;
          plan.after = await inspectApplicationRows(sql, guard.workspaceId);
          if (Object.values(plan.after).some((value) => value)) throw new Error(`应用表仍有 demo 行：${JSON.stringify(plan.after)}`);
          plan.result = plan.deleted ? 'cleaned' : 'already-clean';
        } else plan.result = 'planned';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const path = auditPath(configPath, stamp, 'reset-application');
        writeFileSync(path, `${JSON.stringify({
          auditVersion: '1.0', action: 'demo-seed-reset-application', at: new Date().toISOString(), mode: plan.mode,
          executed: execute, target: guard, before, after: plan.after ?? null, deleted: plan.deleted ?? null,
          result: plan.result, note: '只删 metaontoos_application 的 proposals/receipts/audit；保留模型、对象状态和种子数据。',
        }, null, 2)}\n`, 'utf8');
        plan.auditPath = path;
        if (has('json')) console.log(JSON.stringify(plan, null, 2));
        else console.log(`[reset] ${execute ? plan.result : 'DRY-RUN'} application-only ${JSON.stringify(plan.before)} -> ${JSON.stringify(plan.after ?? {})} audit ${path}`);
        process.exitCode = 0;
        return;
      }

      const tables = await listWorkspaceTables(sql);
      const edges = await fkEdges(sql);
      const order = deletionOrder(tables, edges);
      const demo = await inspectDemoRows(sql, guard.workspaceId, tables);
      const localBefore = await inspectLocal(sql, neo4j);
      const demoNodes = await neo4j.query('MATCH (n {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(n) AS n', { namespace: guard.neo4j.namespace, workspaceId: guard.workspaceId });
      const plan = {
        mode: execute ? 'execute' : 'dry-run',
        target: guard,
        isolation: { kind: 'A1-logical' },
        pg: { tables: tables.length, fkEdges: edges.length, demo, order },
        neo4j: { namespace: guard.neo4j.namespace, nodes: Number(demoNodes.rows[0]?.[0] ?? 0) },
        localBefore,
        protected: [...PROTECTED_TABLES],
      };

      if (!execute) {
        plan.result = 'planned';
      } else {
        if (!demo.total && !plan.neo4j.nodes) {
          plan.result = 'already-clean';
        } else {
          const workspaceRows = await captureWorkspaceRows(sql, guard.workspaceId);
          plan.pg.deleted = await executePgReset(sql, guard.workspaceId, order);
          await restoreWorkspaceRows(sql, guard.workspaceId, workspaceRows);
          plan.neo4j.deleted = await executeNeo4jReset(neo4j, guard.neo4j.namespace, guard.workspaceId);
          plan.pg.after = await inspectDemoRows(sql, guard.workspaceId, tables);
          plan.localAfter = await inspectLocal(sql, neo4j);
          if (plan.pg.after.total !== 0) throw new Error(`PG 仍有 demo 行：${JSON.stringify(plan.pg.after.tables)}`);
          if (plan.neo4j.deleted.after !== 0) throw new Error(`Neo4j 仍有 demo 节点：${plan.neo4j.deleted.after}`);
          if (JSON.stringify(plan.localBefore) !== JSON.stringify(plan.localAfter)) throw new Error(`local-ontology 基线变化：${JSON.stringify(plan.localBefore)} -> ${JSON.stringify(plan.localAfter)}`);
          plan.result = 'cleaned';
        }
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const path = auditPath(configPath, stamp, execute ? 'reset-execute' : 'reset-plan');
      const audit = {
        auditVersion: '1.0',
        action: 'demo-seed-reset',
        at: new Date().toISOString(),
        mode: plan.mode,
        executed: execute,
        target: guard,
        result: plan.result,
        pg: { tables: plan.pg.tables, demoBefore: plan.pg.demo, demoAfter: plan.pg.after ?? null, deleted: plan.pg.deleted ?? null },
        neo4j: plan.neo4j,
        localBefore: plan.localBefore,
        localAfter: plan.localAfter ?? null,
        protected: plan.protected,
        note: '只删 workspace=demo-ontology + namespace=metaontoos_demo；保留共享 Auth 账号；每条 SQL 带 workspace_id。',
      };
      writeFileSync(path, `${JSON.stringify(audit, null, 2)}\n`, 'utf8');
      plan.auditPath = path;
      if (has('json')) console.log(JSON.stringify(plan, null, 2));
      else {
        console.log(`[reset] ${execute ? (plan.result === 'cleaned' ? 'CLEANED' : 'ALREADY CLEAN') : 'DRY-RUN'} · ${guard.workspaceId} / ${guard.neo4j.namespace}`);
        console.log(`  PG demo rows=${plan.pg.demo.total} across ${plan.pg.demo.tables.length} tables; Neo4j nodes=${plan.neo4j.nodes}`);
        console.log(`  local: shared=${plan.localBefore.sharedRevision} ontology=${plan.localBefore.ontologyRevision} accounts=${plan.localBefore.accounts} assets=${plan.localBefore.assets} neo4j=${plan.localBefore.neo4jNodes}`);
        if (plan.localAfter) console.log(`  local after: ${JSON.stringify(plan.localAfter)}`);
        console.log(`  audit: ${path}`);
      }
      process.exitCode = 0;
    } finally {
      await sql.end({ timeout: 5 });
    }
  } catch (error) {
    const code = error?.code === 'CONFIRM_REQUIRED' || error?.code === 'NOT_DEMO_TARGET' || error?.code === 'CONFIG_UNREADABLE' ? 2 : 1;
    if (has('json')) console.log(JSON.stringify({ ok: false, code: error?.code ?? 'ERROR', message: String(error?.message ?? error) }, null, 2));
    else console.error(`[reset] ${error?.code ?? 'ERROR'}: ${error?.message ?? error}`);
    process.exitCode = code;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
