#!/usr/bin/env node
/**
 * demo 提案重建：pending / succeeded / compensated。
 *
 * 目标（Prism v1.1.3 + Chief P0-3）：
 *   - pending：INV-0003，22 -> 25，发起人 demo-planner；
 *   - succeeded：INV-0004，10 -> 12，发起人 demo-warehouse；
 *   - compensated：INV-0004，12 -> 14 -> 12，发起人 demo-warehouse；
 *   - 提案 before/after 不能为 null；TTL 用策略允许的最大 120 分钟。
 *
 * 为了得到非 null 的 before，先跑 --setup 建立平台状态，再用 reset.mjs --application-only
 * 删除 setup 提案（保留 object_state），最后跑目标模式。
 *
 * 用法：
 *   node tools/demo-seed/proposals.mjs --setup
 *   node tools/demo-seed/reset.mjs --application-only --execute --confirm=demo-ontology
 *   node tools/demo-seed/proposals.mjs --target --json
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { assertDemoTarget, connect, loadDemoConfig } from './lib/http-client.mjs';

const DEFAULT_CONFIG = 'D:/Hermes/Runtime/MetaOntoOS/demo/backend-config.json';
const CREDENTIALS = 'D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json';
const BASE = 'http://127.0.0.1:3107';
const PREFIX = '/metaontoos-platform';
const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const inline = argv.find((item) => item.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

async function loginAs(email, password) {
  const response = await fetch(`${BASE}${PREFIX}/auth/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: BASE, accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(20000),
  });
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0];
  if (!response.ok || !cookie.startsWith('metaontoos_session=')) throw new Error(`登录失败 ${email}（HTTP ${response.status}）`);
  const session = await fetch(`${BASE}${PREFIX}/auth/session`, { headers: { cookie, accept: 'application/json' } });
  const body = await session.json();
  if (!session.ok) throw new Error(`会话不可读 ${email}`);
  return { cookie, principalId: body.user?.principalId, accountId: body.user?.id };
}

function appClient({ apiToken, webOrigin }, cookie) {
  return async (method, path, body) => {
    const headers = {
      authorization: `Bearer ${apiToken}`,
      cookie,
      origin: webOrigin ?? BASE,
      accept: 'application/json',
      'x-metaontoos-application-ingress': 'human',
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`http://127.0.0.1:3108${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text.slice(0, 500); }
    if (!response.ok) throw Object.assign(new Error(`${method} ${path} HTTP ${response.status} ${payload?.code ?? ''} ${payload?.message ?? ''}`), { code: payload?.code, status: response.status, body: payload });
    return payload;
  };
}

async function ensurePolicyTtl(operator, minutes) {
  const state = (await operator.json('GET', '/shared-api/state')).state;
  const policy = state.policies.find((item) => item.id === 'demo-policy-application');
  if (!policy) throw new Error('缺少 demo-policy-application');
  if (policy.effective?.validMinutes === minutes) return { updated: false, version: policy.version };
  const draft = policy.draft ?? policy.effective;
  let saved = await operator.json('POST', '/shared-api/commands', {
    revision: state.revision,
    action: 'policy-save',
    payload: { id: policy.id, name: draft.name, resourceId: draft.resourceId, mode: draft.mode, maxAmount: draft.maxAmount, confirmGroupId: draft.confirmGroupId, validMinutes: minutes },
  });
  saved = await operator.json('POST', '/shared-api/commands', { revision: saved.state.revision, action: 'policy-publish', payload: { id: policy.id } });
  const updated = saved.state.policies.find((item) => item.id === policy.id);
  return { updated: true, version: updated.version, validMinutes: updated.effective?.validMinutes };
}

async function create(client, key, recordId, qty) {
  return client('POST', '/api/application/proposals', {
    objectId: 'object-poc-inventory',
    version: '1.0',
    actionId: 'demo-adjust-inventory',
    flowId: 'demo-inventory-adjust-flow',
    appId: 'APP_PLACEHOLDER',
    filters: [{ propertyId: 'property-poc-inv-id', op: 'eq', value: recordId }],
    parameters: { newAvailableQty: String(qty) },
    idempotencyKey: key,
  });
}
async function createFor(client, appId, key, recordId, qty) {
  return client('POST', '/api/application/proposals', {
    objectId: 'object-poc-inventory',
    version: '1.0',
    actionId: 'demo-adjust-inventory',
    flowId: 'demo-inventory-adjust-flow',
    appId,
    filters: [{ propertyId: 'property-poc-inv-id', op: 'eq', value: recordId }],
    parameters: { newAvailableQty: String(qty) },
    idempotencyKey: key,
  });
}
const decision = (proposal, kind) => ({ digest: proposal.digest, revision: proposal.revision, idempotencyKey: `demo-seed-v2-${kind}-${proposal.id}` });
const confirm = (client, proposal) => client('POST', `/api/application/proposals/${proposal.id}/confirm`, decision(proposal, 'confirm'));
const execute = (client, proposal) => client('POST', `/api/application/proposals/${proposal.id}/execute`, decision(proposal, 'execute'));
const compensate = (client, proposal) => client('POST', `/api/application/proposals/${proposal.id}/compensate`, decision(proposal, 'compensate'));

function beforeOf(view) {
  const target = view.proposal?.targets?.[0];
  const before = target?.before?.['property-poc-inv-available'] ?? null;
  const after = target?.after?.['property-poc-inv-available'] ?? null;
  return { before, after };
}

async function main() {
  try {
    const config = loadDemoConfig(resolve(arg('config', DEFAULT_CONFIG)));
    const guard = assertDemoTarget(config);
    const operator = await connect({ base: BASE, apiToken: config.apiToken, origin: config.webOrigin });
    const ttl = await ensurePolicyTtl(operator, 120);
    const credentials = JSON.parse(readFileSync(arg('credentials', CREDENTIALS), 'utf8'));
    const planner = await loginAs(credentials['demo-planner'].email, credentials['demo-planner'].password);
    const warehouse = await loginAs(credentials['demo-warehouse'].email, credentials['demo-warehouse'].password);
    const plannerApp = appClient(config, planner.cookie);
    const warehouseApp = appClient(config, warehouse.cookie);
    const manifest = JSON.parse(readFileSync(arg('manifest', 'D:/Hermes/Runtime/MetaOntoOS/demo/seed/seed-manifest.json'), 'utf8'));
    const appId = manifest.applications?.find((item) => item.name.includes('库存调整'))?.id;
    if (!appId) throw new Error('manifest 缺少库存调整应用');

    if (has('setup')) {
      const setup = [];
      let p1 = (await createFor(plannerApp, appId, 'demo-seed-setup-inv-0003-22', 'INV-0003', 22)).proposal;
      if (p1.status === 'pending') p1 = (await confirm(plannerApp, p1)).proposal;
      if (p1.status === 'confirmed') p1 = (await execute(plannerApp, p1)).proposal;
      setup.push({ id: p1.id, status: p1.status, record: 'INV-0003', value: 22 });
      let p2 = (await createFor(warehouseApp, appId, 'demo-seed-setup-inv-0004-10', 'INV-0004', 10)).proposal;
      if (p2.status === 'pending') p2 = (await confirm(warehouseApp, p2)).proposal;
      if (p2.status === 'confirmed') p2 = (await execute(warehouseApp, p2)).proposal;
      setup.push({ id: p2.id, status: p2.status, record: 'INV-0004', value: 10 });
      const output = { ok: true, mode: 'setup', workspaceId: guard.workspaceId, ttl, setup };
      if (has('json')) console.log(JSON.stringify(output, null, 2));
      else console.log(`[proposals] SETUP ${setup.map((i) => `${i.record}=${i.value}`).join(', ')}`);
      return;
    }

    // 目标模式：先断言 setup 平台状态已存在
    const listBefore = await operator.json('GET', '/api/application/proposals/list') .catch(() => null);
    const pending = (await createFor(plannerApp, appId, 'demo-seed-v2-pending-inv-0003', 'INV-0003', 25)).proposal;
    const pendingBefore = beforeOf({ proposal: pending });
    if (pendingBefore.before === null) throw new Error('pending 的 before 仍为 null，先执行 --setup + application-only 清理');

    let succeeded = (await createFor(warehouseApp, appId, 'demo-seed-v2-succeeded-inv-0004', 'INV-0004', 12)).proposal;
    const succeededBefore = beforeOf({ proposal: succeeded });
    if (succeededBefore.before === null) throw new Error('succeeded 的 before 仍为 null');
    if (succeeded.status === 'pending') succeeded = (await confirm(warehouseApp, succeeded)).proposal;
    if (succeeded.status === 'confirmed') succeeded = (await execute(warehouseApp, succeeded)).proposal;
    if (succeeded.status !== 'succeeded') throw new Error(`succeeded 状态 ${succeeded.status}`);

    let compensated = (await createFor(warehouseApp, appId, 'demo-seed-v2-compensated-inv-0004', 'INV-0004', 14)).proposal;
    const compensatedBefore = beforeOf({ proposal: compensated });
    if (compensatedBefore.before === null) throw new Error('compensated 的 before 仍为 null');
    if (compensated.status === 'pending') compensated = (await confirm(warehouseApp, compensated)).proposal;
    if (compensated.status === 'confirmed') compensated = (await execute(warehouseApp, compensated)).proposal;
    if (compensated.status === 'succeeded') compensated = (await compensate(warehouseApp, compensated)).proposal;
    if (compensated.status !== 'compensated') throw new Error(`compensated 状态 ${compensated.status}`);

    const list = await operator.json('POST', '/api/application/proposals/list', { limit: 20 }) .catch(async () => null);
    const counts = {};
    for (const item of list?.items ?? []) counts[item.status] = (counts[item.status] ?? 0) + 1;
    const output = {
      ok: true,
      mode: 'target',
      workspaceId: guard.workspaceId,
      ttl,
      proposers: { pending: planner.principalId, succeeded: warehouse.principalId, compensated: warehouse.principalId },
      results: [
        { key: 'pending', id: pending.id, status: pending.status, record: 'INV-0003', ...pendingBefore, proposer: planner.principalId, expiresAt: pending.expiresAt },
        { key: 'succeeded', id: succeeded.id, status: succeeded.status, record: 'INV-0004', ...succeededBefore, proposer: warehouse.principalId, expiresAt: succeeded.expiresAt },
        { key: 'compensated', id: compensated.id, status: compensated.status, record: 'INV-0004', ...compensatedBefore, proposer: warehouse.principalId, expiresAt: compensated.expiresAt, revertedTo: 12 },
      ],
      statusCounts: counts,
      listTotal: list?.items?.length ?? null,
    };
    if (has('json')) console.log(JSON.stringify(output, null, 2));
    else {
      console.log('[proposals] TARGET ok');
      for (const item of output.results) console.log(`  ${item.key}: ${item.id} ${item.status} ${item.record} ${item.before}->${item.after} by ${item.proposer}`);
      console.log(`  statusCounts ${JSON.stringify(counts)}`);
    }
  } catch (error) {
    if (has('json')) console.log(JSON.stringify({ ok: false, code: error?.code ?? 'ERROR', message: String(error?.message ?? error) }, null, 2));
    else console.error(`[proposals] ${error?.code ?? 'ERROR'}: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
