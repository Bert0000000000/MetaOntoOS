#!/usr/bin/env node
/**
 * demo seed 的增量增强：5 身份 / 2 组 / 3 知识（不阻塞主 seed）。
 *
 * 复用 demo 栈已有会话与共享配置命令；只写 demo workspace。
 * - 成员先登记，再创建登录账号（后端要求 PRINCIPAL_REQUIRED）。
 * - 身份口令优先复用运行目录私有文件，缺失时由私有 apiToken 确定性派生；不写仓库、不打印。
 * - 知识入库必须引用数据中心资产；使用 seed 导入的 物料/库存情况/供应商 资产。
 *
 * 用法：
 *   node tools/demo-seed/enrich.mjs --json
 *   node tools/demo-seed/enrich.mjs --skip-knowledge
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertDemoTarget, connect, loadDemoConfig } from './lib/http-client.mjs';
import {demoBaseOrigin,demoConfigPath} from './lib/runtime-paths.mjs';

const DEFAULT_CONFIG = demoConfigPath();
const BLOCKED_KNOWLEDGE = [
  {
    title: '物料主数据管理办法',
    assetName: '物料',
    content: [
      '物料主数据管理办法（演示基线）',
      '一、编码规则：原材料使用 MAT-1xxx，半成品使用 MAT-2xxx，成品使用 MAT-3xxx。编码由主数据管理员统一发放，业务部门不得自行编造。',
      '二、物料类型：原材料是采购件，半成品是自制件，成品是销售件。类型的变更必须经过主数据评审，并同步检查 BOM、库存与采购订单的引用。',
      '三、安全库存与提前期：安全库存是触发补货预警的库存下限；采购提前期用于采购计划，制造提前期用于生产排程。两者由计划员维护，仓库主管复核。',
      '四、质量等级：A 类物料用于关键总成，B 类用于一般结构件，C 类用于辅料。质量等级变化必须保留变更记录，并在供应商绩效中可追溯。',
      '五、本文件是演示用制度样例，正式执行以客户确认的主数据管理办法为准。',
    ].join('\n'),
  },
  {
    title: '库存健康与缺料预警口径',
    assetName: '库存情况',
    content: [
      '库存健康与缺料预警口径（演示基线）',
      '一、可用库存口径：可用库存 = 库存总数量 - 冻结量 - 已分配量 + 在途量。冻结量是质量或盘点锁定的数量，已分配量是被销售订单占用的数量，在途量是已下达采购但尚未到货的数量。',
      '二、批次状态：合格批次可以参与可用量计算；待检、冻结、不合格批次不参与。批次状态由仓库主管确认，质量部门复核。',
      '三、缺口判断：当可用库存低于物料安全库存时，形成缺料缺口。缺口按物料和仓库展开，优先处理成品与关键半成品。',
      '四、库存时间点：库存健康看板使用统一的库存时间点，最后同步时间用于判断数据新鲜度。超过同步窗口的数据必须标注为过期。',
      '五、本文件是演示用口径样例，正式执行以客户确认的库存管理制度为准。',
    ].join('\n'),
  },
  {
    title: '供应商准入与采购合规管理办法',
    assetName: '供应商',
    content: [
      '供应商准入与采购合规管理办法（演示基线）',
      '一、供应商等级：A 级为战略/关键供应商，B 级为合格供应商，C 级为受限供应商。等级由采购与质量联合评定，重大变更走审批。',
      '二、交付准时率：按承诺到货日期统计，准时到货行数除以应到货行数。连续两个季度低于 90% 的供应商进入整改。',
      '三、战略供应商：战略供应商必须保留至少一个备选来源；关键物料的供应商变更必须做影响分析。',
      '四、采购合规：采购订单必须有供应商、物料、数量、价格与承诺到货日期；订单行未交数量必须可核对。',
      '五、状态变更：供应商等级或状态变更必须走应用提案、人工确认、执行与读回，保留操作人、时间与回执。',
      '六、本文件是演示用制度样例，正式执行以客户确认的供应商准入制度为准。',
    ].join('\n'),
  },
];

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const inline = argv.find((item) => item.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

const ROLE_DEFS = [
  {
    id: 'demo-role-planner',
    name: '演示·计划员',
    grants: [
      { resourceId: 'ontology', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
      { resourceId: 'data', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
      { resourceId: 'application', actions: ['read', 'write'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
    ],
  },
  {
    id: 'demo-role-warehouse',
    name: '演示·仓库主管',
    grants: [
      { resourceId: 'ontology', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
      { resourceId: 'data', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
      { resourceId: 'application', actions: ['read', 'write'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
    ],
  },
  {
    id: 'demo-role-buyer',
    name: '演示·采购专员',
    grants: [
      { resourceId: 'ontology', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
      { resourceId: 'data', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
      { resourceId: 'application', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
    ],
  },
  {
    id: 'demo-role-viewer',
    name: '演示·只读访客',
    grants: [
      { resourceId: 'ontology', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
      { resourceId: 'data', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: ['property-poc-material-safety-stock', '安全库存量'] },
      { resourceId: 'application', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: [] },
    ],
  },
];

export const IDENTITIES = [
  { id: 'demo-admin', name: '客户平台负责人', email: 'demo.owner@metaontoos.demo', roleId: 'administrator' },
  { id: 'demo-planner', name: '计划员', email: 'demo.planner@metaontoos.demo', roleId: 'demo-role-planner' },
  { id: 'demo-warehouse', name: '仓库主管', email: 'demo.warehouse@metaontoos.demo', roleId: 'demo-role-warehouse' },
  { id: 'demo-buyer', name: '采购专员', email: 'demo.buyer@metaontoos.demo', roleId: 'demo-role-buyer' },
  { id: 'demo-viewer', name: '客户访客', email: 'demo.viewer@metaontoos.demo', roleId: 'demo-role-viewer' },
];
const IDENTITY_CREDENTIALS = 'identity-credentials.json';

/** Deterministic strong password derived from the private apiToken; the repository never holds it. */
export function deriveIdentityPassword(id, apiToken) {
  if (typeof apiToken !== 'string' || apiToken.length < 32) throw new Error('演示身份口令派生需要私有 apiToken。');
  const digest = createHash('sha256').update(`${apiToken}\0demo-identity\0${id}`).digest('hex');
  return `Demo-2026-${digest.slice(0, 16)}!`;
}

/**
 * Resolve the five demo identity passwords without putting them in the repository:
 * reuse the private runtime file when present (accounts already created keep working),
 * otherwise derive deterministically from the private apiToken and persist once.
 */
export function resolveIdentityPasswords(configPath, apiToken) {
  const runtimeDir = join(dirname(configPath), 'seed');
  const credentialsPath = join(runtimeDir, IDENTITY_CREDENTIALS);
  let saved = null;
  try {
    saved = JSON.parse(readFileSync(credentialsPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`私有身份口令文件不可读：${credentialsPath}`);
  }
  const passwords = {};
  for (const identity of IDENTITIES) {
    const entry = saved?.[identity.id];
    if (entry !== undefined && entry !== null) {
      if (entry.email !== identity.email) throw new Error(`私有身份口令文件与 ${identity.id} 的邮箱不一致：${credentialsPath}`);
      if (typeof entry.password !== 'string' || entry.password.length < 12) throw new Error(`私有身份口令文件缺少 ${identity.id} 的有效口令。`);
      passwords[identity.id] = entry.password;
    } else {
      passwords[identity.id] = deriveIdentityPassword(identity.id, apiToken);
    }
  }
  mkdirSync(runtimeDir, { recursive: true });
  const content = `${JSON.stringify(Object.fromEntries(IDENTITIES.map((item) => [item.id, { email: item.email, password: passwords[item.id] }])), null, 2)}\n`;
  writeFileSync(credentialsPath, content, { encoding: 'utf8', mode: 0o600 });
  return { passwords, credentialsPath };
}

async function sharedState(client) {
  const snapshot = await client.json('GET', '/shared-api/state');
  return snapshot.state;
}
async function command(client, action, payload) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const state = await sharedState(client);
    try {
      const saved = await client.json('POST', '/shared-api/commands', { revision: state.revision, action, payload });
      return saved.state;
    } catch (error) {
      if (error?.code === 'REVISION_CONFLICT' && attempt < 3) continue;
      throw error;
    }
  }
  throw new Error(`共享配置 ${action} 重试后仍冲突`);
}
async function ensureRole(client, role) {
  let state = await sharedState(client);
  let record = state.roles.find((item) => item.id === role.id);
  const expected = JSON.stringify(role.grants);
  const current = JSON.stringify((record?.effective ?? record?.draft)?.grants ?? []);
  if (!record || current !== expected) {
    state = await command(client, 'role-save', { id: role.id, name: role.name, grants: role.grants });
    record = state.roles.find((item) => item.id === role.id);
  }
  if (!record?.effective || JSON.stringify(record.effective.grants) !== expected) {
    state = await command(client, 'role-publish', { id: role.id });
    record = state.roles.find((item) => item.id === role.id);
  }
  return record;
}
async function ensureMember(client, identity) {
  let state = await sharedState(client);
  let member = state.members.find((item) => item.id === identity.id);
  if (!member) {
    state = await command(client, 'member-save', {
      id: identity.id,
      name: identity.name,
      kind: 'human',
      email: identity.email,
      roleIds: [identity.roleId],
      delegateId: '',
    });
    member = state.members.find((item) => item.id === identity.id);
  }
  return member;
}
async function ensureGroup(client, id, name, memberIds) {
  let state = await sharedState(client);
  let group = state.groups.find((item) => item.id === id);
  const target = [...new Set(memberIds)].sort();
  const current = [...(group?.memberIds ?? [])].sort();
  const sameMembers = target.length === current.length && target.every((value, index) => value === current[index]);
  // 目标态替换，不做并集：组只用于圈定确认人，不承载平台授权。
  if (!group || !sameMembers || (group.roleIds ?? []).length) {
    state = await command(client, 'group-save', { id, name: group?.name ?? name, memberIds: target, roleIds: [] });
    group = state.groups.find((item) => item.id === id);
  }
  return group;
}
async function ensureAccount(client, identity, password) {
  const accounts = await client.json('GET', '/auth/accounts');
  const existing = (accounts.accounts ?? []).find((item) => item.principalId === identity.id);
  if (existing) return { ...existing, created: false };
  const account = await client.json('POST', '/auth/accounts', {
    principalId: identity.id,
    email: identity.email,
    password,
  });
  return { ...account, created: true };
}
async function ensureKnowledge(client, manifest, doc) {
  const assetId = manifest.importedAssetsByName?.[doc.assetName];
  if (!assetId) throw new Error(`缺少资产 ${doc.assetName}`);
  const result = await client.json('POST', '/knowledge-api/documents', {
    title: doc.title,
    content: doc.content,
    source: { kind: 'asset', id: assetId },
  });
  return { title: doc.title, documentId: result.document?.id ?? null, reused: result.reused === true, chunks: result.document?.chunkCount ?? null };
}

async function main() {
  try {
    const configPath = resolve(arg('config', DEFAULT_CONFIG));
    const config = loadDemoConfig(configPath);
    const guard = assertDemoTarget(config);
    const { passwords, credentialsPath } = resolveIdentityPasswords(configPath, config.apiToken);
    const client = await connect({ base: arg('base', demoBaseOrigin()), apiToken: config.apiToken, origin: config.webOrigin });
    const roles = [];
    for (const role of ROLE_DEFS) roles.push(await ensureRole(client, role));
    const members = [];
    for (const identity of IDENTITIES) members.push(await ensureMember(client, identity));
    const operations = await ensureGroup(client, 'demo-operations', '演示运营组', ['demo-admin', 'demo-planner', 'demo-warehouse']);
    const procurement = await ensureGroup(client, 'demo-procurement', '演示采购组', ['demo-buyer']);
    const accounts = [];
    for (const identity of IDENTITIES) accounts.push({ id: identity.id, ...(await ensureAccount(client, identity, passwords[identity.id])) });

    const runtimeDir = join(dirname(configPath), 'seed');
    mkdirSync(runtimeDir, { recursive: true });

    let knowledge = [];
    if (!has('skip-knowledge')) {
      const manifest = JSON.parse(readFileSync(join(runtimeDir, 'seed-manifest.json'), 'utf8'));
      for (const doc of BLOCKED_KNOWLEDGE) knowledge.push(await ensureKnowledge(client, manifest, doc));
    }

    const result = {
      ok: true,
      workspaceId: guard.workspaceId,
      roles: roles.map((role) => ({ id: role.id, version: role.version, effective: Boolean(role.effective) })),
      members: members.map((member) => ({ id: member.id, roleIds: member.roleIds })),
      groups: [operations, procurement].map((group) => ({ id: group.id, members: group.memberIds.length })),
      accounts: accounts.map((account) => ({ principalId: account.principalId ?? account.id, created: account.created ?? false })),
      credentialsPath,
      knowledge,
    };
    if (has('json')) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`[enrich] OK ${guard.workspaceId}`);
      console.log(`  roles ${result.roles.length} / members ${result.members.length} / groups ${result.groups.length} / accounts ${result.accounts.length}`);
      console.log(`  knowledge ${knowledge.length} 篇`);
      console.log(`  credentials: ${credentialsPath}（私有，勿提交）`);
    }
  } catch (error) {
    if (has('json')) console.log(JSON.stringify({ ok: false, code: error?.code ?? 'ERROR', message: String(error?.message ?? error) }, null, 2));
    else console.error(`[enrich] ${error?.code ?? 'ERROR'}: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
