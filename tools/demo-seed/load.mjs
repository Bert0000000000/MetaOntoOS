#!/usr/bin/env node
/**
 * demo seed 加载器（可执行骨架 + 已跑通模型/实例路径）。
 *
 * 边界：
 *   - 只调 3107 网关的宿主 API，不直连 PG/Neo4j，不执行 Cypher/SQL；
 *   - 只允许 demo 目标（demo=true / workspaceId=demo-ontology / namespace=metaontoos_demo / bucket=metaontoos-demo / port=3108）；
 *   - 幂等：模型按 operationId + digest，实例/关系按内容寻址的 operationId；
 *   - dry-run 不写任何业务数据。
 *
 * 用法：
 *   node tools/demo-seed/load.mjs --dry-run --json
 *   node tools/demo-seed/load.mjs --confirm-demo-only
 *   node tools/demo-seed/load.mjs --confirm-demo-only --skip-services --skip-apps
 *
 * 退出码：0 全过；1 校验/写入失败；2 守卫失败。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BUSINESS_KEYS_PATH,
  ID_MAP_PATH,
  MODEL_ID,
  MODEL_VERSION,
  REPO_ROOT,
  SEED_PATH,
  TEMPLATE_PATH,
  WORKSPACE_ID,
  XLSX_PATH,
  XLSX_NAME,
  canonicalDigest,
  canonicalJson,
  kernelIdFor,
  sha256File,
  sha256Text,
  shortHash,
} from './lib/seed-spec.mjs';
import { buildArtifacts } from './build-template.mjs';
import { DemoSeedError, assertDemoTarget, connect, loadDemoConfig, readGitPin, redact, uuidFromText } from './lib/http-client.mjs';
import {demoBaseOrigin,demoConfigPath} from './lib/runtime-paths.mjs';

const DEFAULT_CONFIG = demoConfigPath();
const DEFAULT_BASE = demoBaseOrigin();

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

const log = (message) => { if (!has('json')) console.error(message); };

function option(name, fallback) { return arg(name, fallback); }

export function importRequestId(packSha256) {
  return uuidFromText(`demo-seed:import:${packSha256}:${XLSX_NAME}`);
}

export function objectOperationId(kernelId, values) {
  return `demo-seed:obj:${shortHash(`${kernelId}\u0000${canonicalJson(values)}`, 24)}`;
}
export function relationOperationId(relationId, fromId, toId) {
  return `demo-seed:rel:${shortHash(`${relationId}\u0000${fromId}\u0000${toId}`, 24)}`;
}
export function relationInstanceId(relationId, fromId, toId) {
  return `demo-rel-${shortHash(`${relationId}\u0000${fromId}\u0000${toId}`, 20)}`;
}
export function pickAppPayload(app) {
  return {
    name: app.name,
    description: app.description,
    modelId: app.modelId,
    modelVersion: app.modelVersion,
    objectId: app.objectId,
    objectVersion: app.objectVersion,
    actionId: app.actionId,
    flowId: app.flowId,
    forms: app.forms,
    tasks: app.tasks,
  };
}

async function readActive(client) {
  const response = await client.request('GET', '/ontology-kernel-api/models/active');
  if (response.status === 404) return null;
  if (!response.ok) throw new DemoSeedError(`读取 active 模型失败（HTTP ${response.status}）`, { code: 'ACTIVE_UNREADABLE', status: response.status, body: response.body });
  return response.body;
}

async function readModelVersion(client, version) {
  const response = await client.request('GET', `/ontology-kernel-api/models/${encodeURIComponent(MODEL_ID)}/versions/${encodeURIComponent(version)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new DemoSeedError(`读取模型 ${MODEL_ID}@${version} 失败（HTTP ${response.status}）`, { code: 'MODEL_UNREADABLE', status: response.status, body: response.body });
  return response.body;
}

async function ensureModel(client, definition, { dryRun }) {
  const expectedDigest = canonicalDigest(definition);
  const active = await readActive(client);
  if (active) {
    const activeVersion = active?.definition?.version ?? active?.version;
    const activeDigest = active?.digest;
    if (activeVersion !== MODEL_VERSION || activeDigest !== expectedDigest) {
      throw new DemoSeedError(
        `demo 栈已有不同的 active 模型（${activeVersion ?? '?'} / ${activeDigest?.slice(0, 12) ?? '?'}），期望 ${MODEL_VERSION}/${expectedDigest.slice(0, 12)}；请先 reset 回基线，不覆盖已发布版本。`,
        { code: 'ACTIVE_MODEL_MISMATCH' },
      );
    }
    return { status: 'skipped', detail: `active 已是 ${MODEL_VERSION}，digest ${expectedDigest.slice(0, 12)}` };
  }

  const existing = await readModelVersion(client, MODEL_VERSION);
  if (existing) {
    const digest = canonicalDigest(existing.definition);
    if (digest !== expectedDigest) {
      throw new DemoSeedError(`模型 ${MODEL_VERSION} 已存在但 digest 不同（${digest.slice(0, 12)} != ${expectedDigest.slice(0, 12)}）；请先 reset。`, { code: 'MODEL_VERSION_CONFLICT' });
    }
    if (dryRun) return { status: 'planned', detail: `复用 draft ${MODEL_VERSION} revision ${existing.revision}，校验后发布` };
    const check = await client.json('POST', `/ontology-kernel-api/models/${encodeURIComponent(MODEL_ID)}/versions/${encodeURIComponent(MODEL_VERSION)}/check`, { expectedRevision: existing.revision });
    if (!check?.valid) throw new DemoSeedError(`版本校验未通过：${JSON.stringify(check?.issues ?? [])}`, { code: 'MODEL_CHECK_FAILED' });
    const publish = await client.json('POST', '/ontology-kernel-api/commands', {
      operationId: 'demo-seed:model:publish:1.0',
      expectedRevision: existing.revision,
      kind: 'publishModel',
      payload: { modelId: MODEL_ID, version: MODEL_VERSION },
    });
    if (publish?.state !== 'committed') throw new DemoSeedError(`发布未提交：${JSON.stringify(publish)}`, { code: 'PUBLISH_REJECTED' });
    return { status: 'published', detail: `复用 draft，publish revision ${publish.receipt?.revision}`, digest: expectedDigest };
  }

  if (dryRun) return { status: 'planned', detail: `saveModel → checkModel → publishModel ${MODEL_ID}@${MODEL_VERSION}`, digest: expectedDigest };
  const save = await client.json('POST', '/ontology-kernel-api/commands', {
    operationId: 'demo-seed:model:1.0',
    expectedRevision: 0,
    kind: 'saveModel',
    payload: definition,
  });
  if (save?.state !== 'committed') throw new DemoSeedError(`saveModel 未提交：${JSON.stringify(save)}`, { code: 'SAVE_REJECTED' });
  const revision = save.receipt.revision;
  const check = await client.json('POST', `/ontology-kernel-api/models/${encodeURIComponent(MODEL_ID)}/versions/${encodeURIComponent(MODEL_VERSION)}/check`, { expectedRevision: revision });
  if (!check?.valid) throw new DemoSeedError(`版本校验未通过：${JSON.stringify(check?.issues ?? [])}`, { code: 'MODEL_CHECK_FAILED' });
  const publish = await client.json('POST', '/ontology-kernel-api/commands', {
    operationId: 'demo-seed:model:publish:1.0',
    expectedRevision: revision,
    kind: 'publishModel',
    payload: { modelId: MODEL_ID, version: MODEL_VERSION },
  });
  if (publish?.state !== 'committed') throw new DemoSeedError(`publishModel 未提交：${JSON.stringify(publish)}`, { code: 'PUBLISH_REJECTED' });
  return { status: 'published', detail: `save revision ${revision} → publish revision ${publish.receipt?.revision}`, digest: expectedDigest };
}

async function importWorkbook(client, packSha256, xlsxPath, { dryRun }) {
  if (dryRun) return { status: 'planned', detail: `导入 1 个 xlsx（${XLSX_NAME}）为 7 个资产` };
  const base64 = readFileSync(xlsxPath).toString('base64');
  const result = await client.json('POST', '/data-api/integration/imports', {
    requestId: importRequestId(packSha256),
    files: [{ name: XLSX_NAME, base64 }],
  });
  return { status: 'imported', detail: `requestId ${result.requestId}，assets ${result.assetIds?.length ?? 0}（复用 ${result.reusedAssets ?? 0}）`, assetIds: result.assetIds ?? [] };
}

async function listAssetNames(client) {
  const response = await client.request('GET', '/data-api/assets?page=1&pageSize=50');
  if (!response.ok) return [];
  return Array.isArray(response.body?.items) ? response.body.items : [];
}

async function readObject(client, objectId) {
  const response = await client.request('GET', `/semantic-data-api/objects/${encodeURIComponent(objectId)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new DemoSeedError(`读取对象 ${objectId} 失败（HTTP ${response.status}）`, { code: 'OBJECT_UNREADABLE', status: response.status });
  return response.body;
}

async function readRelation(client, relationId) {
  const response = await client.request('GET', `/semantic-data-api/relations/${encodeURIComponent(relationId)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new DemoSeedError(`读取关系 ${relationId} 失败（HTTP ${response.status}）`, { code: 'RELATION_UNREADABLE', status: response.status });
  return response.body;
}

async function putInstances(client, seed, model, { dryRun, fresh = false }) {
  const counts = { created: 0, reused: 0, updated: 0, failed: 0, objects: 0 };
  const kernelIds = {};
  const failures = [];
  for (const object of seed.objects) {
    const objectTypeId = object.objectTypeId;
    kernelIds[objectTypeId] = {};
    for (const row of seed.instances[objectTypeId]) {
      const kernelId = kernelIdFor(objectTypeId, row);
      kernelIds[objectTypeId][row.businessKey] = kernelId;
      if (dryRun) { counts.objects += 1; continue; }
      const existing = fresh ? null : await readObject(client, kernelId);
      if (existing && canonicalJson(existing.values) === canonicalJson(row.values)) {
        counts.reused += 1;
        continue;
      }
      const expectedRevision = existing?.revision ?? 0;
      const command = {
        operationId: objectOperationId(kernelId, row.values),
        expectedRevision,
        kind: 'putObject',
        payload: { objectId: kernelId, model, typeId: objectTypeId, values: row.values },
      };
      try {
        const result = await client.json('POST', '/ontology-kernel-api/commands', command);
        if (result?.state !== 'committed') throw new DemoSeedError(`putObject 未提交：${JSON.stringify(result)}`, { code: 'OBJECT_REJECTED' });
        if (existing) counts.updated += 1; else counts.created += 1;
      } catch (error) {
        counts.failed += 1;
        failures.push({ objectTypeId, businessKey: row.businessKey, code: error?.code ?? 'UNKNOWN', message: String(error?.message ?? error) });
        if (failures.length >= 5) break;
      }
      counts.objects += 1;
      if (counts.objects % 50 === 0) log(`[seed] 对象 ${counts.objects}/${seed.counts.instances}`);
    }
    if (failures.length >= 5) break;
  }
  return { counts, kernelIds, failures };
}

async function putRelations(client, seed, model, kernelIds, { dryRun, fresh = false }) {
  const counts = { created: 0, reused: 0, failed: 0, relations: 0 };
  const failures = [];
  for (const relation of seed.relationshipInstances) {
    const fromId = kernelIds[relation.from.objectTypeId]?.[relation.from.businessKey];
    const toId = kernelIds[relation.to.objectTypeId]?.[relation.to.businessKey];
    if (!fromId || !toId) {
      failures.push({ relationId: relation.relationId, code: 'KERNEL_ID_MISSING', message: `${relation.from.businessKey} -> ${relation.to.businessKey}` });
      counts.failed += 1;
      continue;
    }
    const instanceId = relationInstanceId(relation.relationId, fromId, toId);
    if (dryRun) { counts.relations += 1; continue; }
    const existing = fresh ? null : await readRelation(client, instanceId);
    const participants = [{ roleId: 'from', objectId: fromId }, { roleId: 'to', objectId: toId }];
    const same = existing && canonicalJson(existing.participants?.map((p) => ({ roleId: p.roleId, objectId: p.objectId }))) === canonicalJson(participants);
    if (same) { counts.reused += 1; counts.relations += 1; continue; }
    const command = {
      operationId: relationOperationId(relation.relationId, fromId, toId),
      expectedRevision: existing?.revision ?? 0,
      kind: 'putRelation',
      payload: { relationId: instanceId, model, typeId: relation.relationId, participants, values: {}, authority: { kind: 'platform' } },
    };
    try {
      const result = await client.json('POST', '/ontology-kernel-api/commands', command);
      if (result?.state !== 'committed') throw new DemoSeedError(`putRelation 未提交：${JSON.stringify(result)}`, { code: 'RELATION_REJECTED' });
      counts.created += 1;
    } catch (error) {
      counts.failed += 1;
      failures.push({ relationId: relation.relationId, from: relation.from.businessKey, to: relation.to.businessKey, code: error?.code ?? 'UNKNOWN', message: String(error?.message ?? error) });
      if (failures.length >= 5) break;
    }
    counts.relations += 1;
    if (counts.relations % 50 === 0) log(`[seed] 关系 ${counts.relations}/${seed.counts.relationshipInstances}`);
  }
  return { counts, failures };
}

async function ensureServices(client, services, { dryRun }) {
  if (dryRun) return { status: 'planned', detail: `${services.length} 个语义数据服务（create → publish）`, items: [] };
  const list = await client.json('GET', '/data-api/services');
  const existing = new Map((list.items ?? []).map((item) => [item.name, item]));
  const items = [];
  for (const service of services) {
    let current = existing.get(service.name);
    if (current?.status === 'published') {
      items.push({ name: service.name, id: current.id, status: 'published', reused: true });
      continue;
    }
    if (!current) {
      const created = await client.json('POST', '/data-api/services', { name: service.name, definition: service.definition });
      current = created;
    }
    if (current.status !== 'published') {
      const published = await client.json('POST', `/data-api/services/${current.id}/publish`, {});
      current = published;
    }
    items.push({ name: service.name, id: current.id, status: current.status, reused: false });
  }
  return { status: 'published', detail: `${items.length} 个服务`, items };
}

async function ensurePolicy(client, policy, { dryRun }) {
  if (dryRun) return { status: 'planned', detail: `组 ${policy.confirmGroupId} + 策略 ${policy.id}（manual/${policy.validMinutes} 分钟）` };
  const snapshot = await client.json('GET', '/shared-api/state');
  let state = snapshot.state;
  let revision = state.revision;
  const principalId = client.session.principalId;
  let group = state.groups.find((item) => item.id === policy.confirmGroupId);
  if (!group) {
    const saved = await client.json('POST', '/shared-api/commands', {
      revision,
      action: 'group-save',
      payload: { id: policy.confirmGroupId, name: '演示运营组', memberIds: [principalId], roleIds: [] },
    });
    state = saved.state;
    revision = state.revision;
    group = state.groups.find((item) => item.id === policy.confirmGroupId);
  } else if (!group.memberIds.includes(principalId)) {
    const saved = await client.json('POST', '/shared-api/commands', {
      revision,
      action: 'group-save',
      payload: { ...group, memberIds: [...group.memberIds, principalId] },
    });
    state = saved.state;
    revision = state.revision;
    group = state.groups.find((item) => item.id === policy.confirmGroupId);
  }
  let record = state.policies.find((item) => item.id === policy.id);
  if (!record) {
    const saved = await client.json('POST', '/shared-api/commands', {
      revision,
      action: 'policy-save',
      payload: {
        id: policy.id,
        name: '演示应用执行策略',
        resourceId: policy.resourceId,
        mode: policy.mode,
        maxAmount: policy.maxAmount,
        confirmGroupId: policy.confirmGroupId,
        validMinutes: policy.validMinutes,
      },
    });
    state = saved.state;
    revision = state.revision;
    record = state.policies.find((item) => item.id === policy.id);
  }
  if (!record?.effective) {
    const saved = await client.json('POST', '/shared-api/commands', { revision, action: 'policy-publish', payload: { id: policy.id } });
    state = saved.state;
    record = state.policies.find((item) => item.id === policy.id);
  }
  if (!record?.effective) throw new DemoSeedError('执行策略未生效。', { code: 'POLICY_NOT_EFFECTIVE' });
  return { status: 'active', detail: `组 ${policy.confirmGroupId}（${group?.memberIds?.length ?? 0} 人）/ 策略 ${policy.id} v${record.version}`, policy: { id: record.id, version: record.version, resourceId: record.effective.resourceId, mode: record.effective.mode } };
}

async function ensureApps(client, apps, { dryRun }) {
  if (dryRun) return { status: 'planned', detail: `${apps.length} 个应用（save → publish）`, items: [] };
  const ingress = { 'x-metaontoos-application-ingress': 'human' };
  const list = await client.directJson('POST', '/api/application/apps/list', { limit: 20 }, ingress);
  const existing = new Map((list.items ?? []).map((item) => [item.name, item]));
  const items = [];
  for (const app of apps) {
    let current = existing.get(app.name);
    if (current?.status === 'published') {
      items.push({ name: app.name, id: current.id, status: 'published', reused: true });
      continue;
    }
    if (!current) {
      const saved = await client.directJson('POST', '/api/application/apps/save', { app: pickAppPayload(app) }, ingress);
      current = saved.app;
    }
    if (current.status !== 'published') {
      const published = await client.directJson('POST', `/api/application/apps/${current.id}/publish`, { revision: current.revision }, ingress);
      current = published.app;
    }
    items.push({ name: app.name, id: current.id, status: current.status, reused: false });
  }
  return { status: 'published', detail: `${items.length} 个应用`, items };
}

async function actualObjectCounts(client) {
  const counts = {};
  for (const objectTypeId of [
    'object-poc-material', 'object-poc-inventory', 'object-poc-warehouse', 'object-poc-supplier',
    'object-poc-purchase-order', 'object-poc-purchase-order-line', 'object-poc-bom',
  ]) {
    const response = await client.request('GET', `/semantic-data-api/objects?modelId=${encodeURIComponent(MODEL_ID)}&version=${encodeURIComponent(MODEL_VERSION)}&typeId=${encodeURIComponent(objectTypeId)}&page=1&pageSize=1`);
    counts[objectTypeId] = response.ok ? Number(response.body?.total ?? response.body?.pagination?.total ?? 0) : null;
  }
  return counts;
}

export async function runLoad({
  configPath = DEFAULT_CONFIG,
  base = DEFAULT_BASE,
  prefix = '/metaontoos-platform',
  dryRun = false,
  confirmDemoOnly = false,
  fresh = false,
  skipImport = false,
  skipInstances = false,
  skipServices = false,
  skipApps = false,
  runtimeDir = null,
  manifestOut = null,
} = {}) {
  const config = loadDemoConfig(configPath);
  const guard = assertDemoTarget(config);
  const artifacts = buildArtifacts();
  const seed = artifacts.seed;
  const template = artifacts.template;
  const definition = artifacts.definition;

  if (!dryRun && !confirmDemoOnly) {
    throw new DemoSeedError('写入模式必须显式带 --confirm-demo-only（防止误连非 demo 环境）。', { code: 'CONFIRM_REQUIRED' });
  }

  log(`[seed] 目标 ${guard.workspaceId} · DB ${guard.database} · Neo4j ${guard.neo4j.origin}/${guard.neo4j.namespace} · bucket ${guard.bucket}`);
  const client = await connect({
    base,
    prefix,
    apiOrigin: `http://127.0.0.1:${Number(config.port)}`,
    apiToken: config.apiToken,
    origin: config.webOrigin ?? base,
  });
  log(`[seed] 已登录 demo 会话（${client.account}）`);

  const steps = [];
  // S0 只读预检
  const activeBefore = await readActive(client);
  steps.push({ step: 'S0', name: 'guard+preflight', status: 'pass', detail: activeBefore ? `active=${activeBefore?.definition?.version ?? activeBefore?.version}` : 'active=empty' });

  // S1 导入
  let importResult;
  if (skipImport) importResult = { status: 'skipped', detail: '--skip-import', assetIds: [] };
  else importResult = await importWorkbook(client, artifacts.digests.seedFile, XLSX_PATH, { dryRun });
  steps.push({ step: 'S1', name: 'import-workbook', ...importResult });
  if (importResult.status === 'imported') {
    const assets = await listAssetNames(client);
    importResult.assetsByName = Object.fromEntries(assets.map((asset) => [asset.name ?? asset.id, asset.id]));
    log(`[seed] 资产 ${assets.length} 个：${assets.map((asset) => asset.name ?? asset.id).join('、')}`);
  }

  // S2 模型
  const modelResult = await ensureModel(client, definition, { dryRun });
  steps.push({ step: 'S2', name: 'model-1.0', ...modelResult });
  const active = await readActive(client);
  if (!active) throw new DemoSeedError('发布后仍读不到 active 模型。', { code: 'ACTIVE_MISSING_AFTER_PUBLISH' });
  const model = { modelId: active.definition.modelId, version: active.definition.version, digest: active.digest };
  if (model.version !== MODEL_VERSION) throw new DemoSeedError(`active 版本 ${model.version} 不是 ${MODEL_VERSION}`, { code: 'ACTIVE_VERSION_MISMATCH' });
  if (model.digest !== canonicalDigest(definition)) throw new DemoSeedError(`active digest ${model.digest} 与模板 digest 不一致`, { code: 'ACTIVE_DIGEST_MISMATCH' });

  // S3 实例 + 关系
  const objectRun = skipInstances
    ? { counts: { created: 0, reused: 0, updated: 0, failed: 0, objects: 0 }, kernelIds: {}, failures: [] }
    : await putInstances(client, seed, model, { dryRun, fresh });
  steps.push({
    step: 'S3',
    name: 'objects',
    status: skipInstances ? 'skipped' : objectRun.counts.failed ? 'failed' : 'pass',
    detail: skipInstances ? '--skip-instances' : `created ${objectRun.counts.created} / reused ${objectRun.counts.reused} / updated ${objectRun.counts.updated} / failed ${objectRun.counts.failed}`,
    counts: objectRun.counts,
    failures: objectRun.failures,
  });
  const relationRun = skipInstances
    ? { counts: { created: 0, reused: 0, failed: 0, relations: 0 }, failures: [] }
    : await putRelations(client, seed, model, objectRun.kernelIds, { dryRun, fresh });
  steps.push({
    step: 'S4',
    name: 'relations',
    status: skipInstances ? 'skipped' : relationRun.counts.failed ? 'failed' : 'pass',
    detail: skipInstances ? '--skip-instances' : `created ${relationRun.counts.created} / reused ${relationRun.counts.reused} / failed ${relationRun.counts.failed}`,
    counts: relationRun.counts,
    failures: relationRun.failures,
  });

  // S5 服务
  let serviceResult;
  if (skipServices) serviceResult = { status: 'skipped', detail: '--skip-services', items: [] };
  else serviceResult = await ensureServices(client, template.services, { dryRun });
  steps.push({ step: 'S5', name: 'data-services', ...serviceResult });

  // S6 执行策略（应用授权/提案前置）
  const policyResult = skipApps
    ? { status: 'skipped', detail: '--skip-apps（策略随应用跳过）' }
    : await ensurePolicy(client, template.policy, { dryRun });
  steps.push({ step: 'S6', name: 'execution-policy', ...policyResult });

  // S7 应用
  let appResult;
  if (skipApps) appResult = { status: 'skipped', detail: '--skip-apps', items: [] };
  else appResult = await ensureApps(client, template.applications, { dryRun });
  steps.push({ step: 'S7', name: 'applications', ...appResult });

  // S8 未实现步骤（身份/知识）：显式标出，不假装完成
  steps.push({
    step: 'S8',
    name: 'identities+knowledge',
    status: 'not-implemented',
    detail: '5 个 demo 身份/2 组/3 篇知识入库尚未接入；模板已给出目标数据，需下一轮按 auth / shared-api / knowledge-api 契约实现。',
  });

  const actual = dryRun ? null : await actualObjectCounts(client);
  const expectedCounts = seed.counts.instancesByObject;
  const countMismatches = actual
    ? Object.entries(expectedCounts).filter(([objectTypeId, expected]) => actual[objectTypeId] !== expected).map(([objectTypeId, expected]) => ({ objectTypeId, expected, actual: actual[objectTypeId] }))
    : [];

  const pin = await readGitPin(REPO_ROOT);
  const manifest = {
    manifestVersion: '1.0',
    manifestScope: 'demo-seed-run',
    seeded: !dryRun,
    releaseMode: 'fixture',
    workspaceId: WORKSPACE_ID,
    modelId: MODEL_ID,
    version: MODEL_VERSION,
    revision: active.revision,
    digest: model.digest,
    releaseCount: definition.sections.releases.length,
    objectCount: definition.objectTypes.length,
    relationCount: definition.relationTypes.length,
    instanceCounts: expectedCounts,
    actualInstanceCounts: actual,
    relationInstanceCount: seed.counts.relationshipInstances,
    pack: {
      seedSha256: artifacts.digests.seedFile,
      xlsxSha256: artifacts.digests.xlsxFile,
      templateSha256: sha256File(TEMPLATE_PATH),
      businessKeysSha256: sha256File(BUSINESS_KEYS_PATH),
      idMapSha256: sha256File(ID_MAP_PATH),
    },
    idMapEntries: artifacts.idMap.count,
    importedAssetIds: importResult.assetIds ?? [],
    importedAssetsByName: importResult.assetsByName ?? {},
    services: serviceResult.items ?? [],
    applications: appResult.items ?? [],
    policy: policyResult.policy ?? null,
    demoPin: pin,
    generatedAt: new Date().toISOString(),
    generatedAtKind: 'run-clock',
    steps: steps.map(({ failures, ...rest }) => (failures?.length ? { ...rest, failures: failures.slice(0, 5) } : rest)),
    notes: [
      'manifest 不包含秘密；生成时间不参与 digest。',
      '实例 ID 由 businessKey 确定性派生，包内 objectId 仅用于溯源。',
      '身份/知识与 3 条提案尚未实现（S8）。',
    ],
  };

  let manifestPath = null;
  manifest.contentDigest = canonicalDigest({
    modelId: manifest.modelId,
    version: manifest.version,
    digest: manifest.digest,
    objectCount: manifest.objectCount,
    relationCount: manifest.relationCount,
    instanceCounts: manifest.instanceCounts,
    relationInstanceCount: manifest.relationInstanceCount,
    services: (manifest.services ?? []).map((item) => ({ name: item.name, status: item.status })),
    applications: (manifest.applications ?? []).map((item) => ({ name: item.name, status: item.status })),
    policy: manifest.policy ? { id: manifest.policy.id, version: manifest.policy.version, resourceId: manifest.policy.resourceId, mode: manifest.policy.mode } : null,
  });
  if (!dryRun) {
    const dir = runtimeDir ?? join(dirname(configPath), 'seed');
    mkdirSync(dir, { recursive: true });
    manifestPath = manifestOut ?? join(dir, 'seed-manifest.json');
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  const failed = steps.some((step) => step.status === 'failed');
  const mismatch = countMismatches.length > 0;
  return {
    ok: !failed && !mismatch,
    dryRun,
    guard,
    session: { account: client.account },
    pack: artifacts.digests,
    plan: {
      objectTypes: seed.counts.objectTypes,
      relationTypes: seed.counts.relationTypes,
      instances: seed.counts.instances,
      instanceCounts: expectedCounts,
      relationshipInstances: seed.counts.relationshipInstances,
    },
    active: { version: model.version, digest: model.digest, revision: active.revision },
    steps,
    countMismatches,
    manifestPath,
    manifest: dryRun ? null : redact(manifest),
  };
}

async function main() {
  const dryRun = has('dry-run');
  try {
    const result = await runLoad({
      configPath: resolve(option('config', DEFAULT_CONFIG)),
      base: option('base', DEFAULT_BASE),
      prefix: option('prefix', '/metaontoos-platform'),
      dryRun,
      confirmDemoOnly: has('confirm-demo-only'),
      fresh: has('fresh'),
      skipImport: has('skip-import'),
      skipInstances: has('skip-instances'),
      skipServices: has('skip-services'),
      skipApps: has('skip-apps'),
      runtimeDir: option('runtime-dir', '') || null,
      manifestOut: option('manifest-out', '') || null,
    });
    if (has('json')) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`[seed] ${result.ok ? 'OK' : 'FAILED'} ${dryRun ? '(dry-run)' : ''}`);
      for (const step of result.steps) console.log(`  [${String(step.status).toUpperCase()}] ${step.step} ${step.name} — ${step.detail}`);
      if (result.countMismatches.length) console.log(`  计数不一致：${JSON.stringify(result.countMismatches)}`);
      if (result.manifestPath) console.log(`  manifest: ${result.manifestPath}`);
    }
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    if (has('json')) console.log(JSON.stringify({ ok: false, code: error?.code ?? 'ERROR', message: String(error?.message ?? error) }, null, 2));
    else console.error(`[seed] ${error?.code ?? 'ERROR'}: ${error?.message ?? error}`);
    process.exitCode = error instanceof DemoSeedError && ['NOT_DEMO_TARGET', 'CONFIRM_REQUIRED', 'CONFIG_UNREADABLE'].includes(error.code) ? 2 : 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
