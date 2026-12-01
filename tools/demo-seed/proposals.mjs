#!/usr/bin/env node
/**
 * demo 提案：pending / succeeded / compensated，全部走真实 application API。
 *
 * 依赖：seed 已发布 1.0、3 应用 published、执行策略 active、demo 会话。
 * 参数按 v1.1.2：库存调整使用 newAvailableQty；inventoryRecordId 由 filters 选择目标记录。
 * 合同层 parameters 只接受 string/boolean，因此数量以字符串提交，由平台值校验转换。
 *
 * 用法：node tools/demo-seed/proposals.mjs --json
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { connect, loadDemoConfig, assertDemoTarget } from './lib/http-client.mjs';

const DEFAULT_CONFIG = 'D:/Hermes/Runtime/MetaOntoOS/demo/backend-config.json';
const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const inline = argv.find((item) => item.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

async function main() {
  try {
    const configPath = resolve(arg('config', DEFAULT_CONFIG));
    const config = loadDemoConfig(configPath);
    const guard = assertDemoTarget(config);
    const manifestPath = resolve(arg('manifest', 'D:/Hermes/Runtime/MetaOntoOS/demo/seed/seed-manifest.json'));
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const app = manifest.applications?.find((item) => item.name.includes('库存调整'));
    if (!app?.id) throw new Error('manifest 缺少库存调整应用');
    const client = await connect({ base: 'http://127.0.0.1:3107', apiToken: config.apiToken, origin: config.webOrigin });
    const ingress = { 'x-metaontoos-application-ingress': 'human' };
    const create = (key, recordId, qty) => client.directJson('POST', '/api/application/proposals', {
      objectId: 'object-poc-inventory',
      version: '1.0',
      actionId: 'demo-adjust-inventory',
      flowId: 'demo-inventory-adjust-flow',
      appId: app.id,
      filters: [{ propertyId: 'property-poc-inv-id', op: 'eq', value: recordId }],
      parameters: { newAvailableQty: String(qty) },
      idempotencyKey: key,
    }, ingress);
    const decision = (proposal, kind) => ({ digest: proposal.digest, revision: proposal.revision, idempotencyKey: `demo-seed-proposal-${kind}-${proposal.id}` });
    const confirm = (proposal) => client.directJson('POST', `/api/application/proposals/${proposal.id}/confirm`, decision(proposal, 'confirm'), ingress);
    const execute = (proposal) => client.directJson('POST', `/api/application/proposals/${proposal.id}/execute`, decision(proposal, 'execute'), ingress);
    const compensate = (proposal) => client.directJson('POST', `/api/application/proposals/${proposal.id}/compensate`, decision(proposal, 'compensate'), ingress);

    const results = [];
    // 1) pending：INV-0003 20 -> 25，不确认
    const pending = await create('demo-seed-proposal-pending-inv-0003', 'INV-0003', 25);
    results.push({ key: 'pending', id: pending.proposal.id, status: pending.proposal.status, record: 'INV-0003', target: 25 });

    // 2) succeeded：INV-0003 -> 22，确认 + 执行
    let succeeded = (await create('demo-seed-proposal-succeeded-inv-0004', 'INV-0004', 12)).proposal;
    if (succeeded.status === 'pending') succeeded = (await confirm(succeeded)).proposal;
    if (succeeded.status === 'confirmed') succeeded = (await execute(succeeded)).proposal;
    if (succeeded.status !== 'succeeded') throw new Error(`succeeded 提案状态 ${succeeded.status}`);
    results.push({ key: 'succeeded', id: succeeded.id, status: succeeded.status, record: 'INV-0004', target: 12 });

    // 3) compensated：INV-0004 10 -> 12 -> 10
    let compensated = (await create('demo-seed-proposal-compensated2-inv-0004', 'INV-0004', 14)).proposal;
    if (compensated.status === 'pending') compensated = (await confirm(compensated)).proposal;
    if (compensated.status === 'confirmed') compensated = (await execute(compensated)).proposal;
    if (compensated.status === 'succeeded') compensated = (await compensate(compensated)).proposal;
    if (compensated.status !== 'compensated') throw new Error(`compensated 提案状态 ${compensated.status}`);
    results.push({ key: 'compensated', id: compensated.id, status: compensated.status, record: 'INV-0004', target: 14, revertedTo: 12 });

    const list = await client.directJson('POST', '/api/application/proposals/list', { limit: 20 }, ingress);
    const counts = {};
    for (const item of list.items ?? []) counts[item.status] = (counts[item.status] ?? 0) + 1;
    const output = { ok: true, workspaceId: guard.workspaceId, appId: app.id, results, statusCounts: counts, total: list.items?.length ?? 0 };
    if (has('json')) console.log(JSON.stringify(output, null, 2));
    else {
      console.log(`[proposals] OK ${guard.workspaceId}`);
      for (const item of results) console.log(`  ${item.key}: ${item.id} ${item.status}`);
      console.log(`  list: ${JSON.stringify(counts)}`);
    }
  } catch (error) {
    if (has('json')) console.log(JSON.stringify({ ok: false, code: error?.code ?? 'ERROR', message: String(error?.message ?? error) }, null, 2));
    else console.error(`[proposals] ${error?.code ?? 'ERROR'}: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
