#!/usr/bin/env node
/**
 * 只读权限矩阵探针（P0-1 / P0-2 防复发）。
 *
 * 与 demo-gate 的 CONSIST-C8 同口径，但可独立运行（也给云上 A2 复用）：
 * - GET  /shared-api/state：演示组无组角色、非 administrator 角色无通配资源授权、5 身份 active；
 * - POST /shared-api/evaluate：admin allow；planner/warehouse shared:manage deny；
 *   buyer application:write deny；viewer data:read allow 且掩码含安全库存。
 *
 * 只读：evaluate 只做判定不落库；使用 dev-login 的引导会话，不读取/打印任何口令。
 * 用法：
 *   node scripts/demo-auth-check.mjs
 *   node scripts/demo-auth-check.mjs --base http://127.0.0.1:3107 --json
 *   node scripts/demo-auth-check.mjs --out verification/demo-auth/<ts>/report.json
 *
 * 云上 dev-login 关闭时，用宿主会话（不打印、不落盘）：
 *   METAONTOOS_SESSION_COOKIE=... METAONTOOS_ACCOUNT_MATCH=... node scripts/demo-auth-check.mjs
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_IDENTITY_EXPECT } from './demo-gate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PREFIX = '/metaontoos-platform';
const HIDDEN_TOKENS = ['property-poc-material-safety-stock', '安全库存量'];
const DEMO_GROUPS = ['demo-operations', 'demo-procurement'];
const DEMO_PRINCIPALS = ['demo-admin', 'demo-planner', 'demo-warehouse', 'demo-buyer', 'demo-viewer'];
const TIMEOUT = 15000;

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
function option(name, fallback = '') {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
}

/** 从 demo/demo.json 解析当前运行根与端口；不写死本地路径。 */
function demoBase() {
  const config = JSON.parse(readFileSync(resolve(ROOT, 'demo/demo.json'), 'utf8'));
  return `http://${config.host ?? '127.0.0.1'}:${config.platformPort ?? 3107}`;
}

async function request(url, init = {}) {
  const response = await fetch(url, {...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT)});
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text.slice(0, 300);
  }
  return {status: response.status, ok: response.ok, body};
}

/** 优先复用调用方提供的宿主会话；没有才走 dev-login（demo 栈专用）。 */
async function resolveSession(base) {
  const cookie = option('cookie') || process.env.METAONTOOS_SESSION_COOKIE || '';
  if (!cookie) return login(base);
  let account = option('account') || process.env.METAONTOOS_ACCOUNT_MATCH || '';
  if (!account) {
    const session = await request(`${base}${PREFIX}/auth/session`, {headers: {cookie, accept: 'application/json'}});
    if (session.ok) account = session.body?.user?.id ?? '';
  }
  return {cookie, account};
}

async function login(base) {
  const response = await fetch(`${base}${PREFIX}/auth/dev-login`, {
    redirect: 'manual',
    headers: {origin: base, accept: 'application/json'},
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const cookies = (response.headers.getSetCookie?.() ?? []).map((item) => item.split(';')[0]);
  const cookie = cookies.find((item) => item.startsWith('metaontoos_session=')) ?? '';
  if (!cookie) throw new Error(`dev-login 未返回会话（HTTP ${response.status}）`);
  const session = await request(`${base}${PREFIX}/auth/session`, {headers: {cookie, accept: 'application/json'}});
  if (!session.ok) throw new Error(`/auth/session 不可读（HTTP ${session.status}）`);
  return {cookie, account: session.body?.user?.id ?? ''};
}

function add(checks, id, ok, detail) {
  checks.push({id, ok: Boolean(ok), detail});
}

async function evaluate(base, headers, payload) {
  const response = await request(`${base}${PREFIX}/shared-api/evaluate`, {
    method: 'POST',
    headers: {...headers, accept: 'application/json', 'content-type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return {status: response.status, ok: response.ok, body: response.body};
}

async function main() {
  const base = option('base') || demoBase();
  const started = Date.now();
  const checks = [];

  const session = await resolveSession(base);
  const headers = {cookie: session.cookie, origin: base};
  if (session.account) headers['x-metaontoos-account-match'] = session.account;

  const stateResponse = await request(`${base}${PREFIX}/shared-api/state`, {headers});
  add(checks, 'state', stateResponse.ok, stateResponse.ok
    ? `共享配置 revision ${stateResponse.body?.state?.revision ?? '?'}`
    : `HTTP ${stateResponse.status}`);
  const state = stateResponse.body?.state ?? {};
  const groups = Array.isArray(state.groups) ? state.groups : [];
  const members = Array.isArray(state.members) ? state.members : [];
  const roles = Array.isArray(state.roles) ? state.roles : [];

  for (const id of DEMO_GROUPS) {
    const group = groups.find((item) => item?.id === id);
    if (!group) {
      add(checks, `group:${id}`, false, '演示组不存在');
      continue;
    }
    const roleIds = Array.isArray(group.roleIds) ? group.roleIds : [];
    add(checks, `group:${id}`, roleIds.length === 0,
      roleIds.length ? `仍挂角色 ${roleIds.join(',')}` : '无组角色');
  }

  for (const id of DEMO_PRINCIPALS) {
    const member = members.find((item) => item?.id === id && item.status === 'active');
    add(checks, `member:${id}`, member, member ? 'active' : '缺少或已停用');
  }

  // 关键盲点：C8 原先只查 actions 是否含 '*'，但通配授权实际落在 resourceId 上。
  // administrator 允许保留 resourceId='*'；任何其他角色出现即失败。
  let wildcardProblems = 0;
  for (const role of roles) {
    const grants = Array.isArray(role?.effective?.grants) ? role.effective.grants : [];
    for (const grant of grants) {
      if (grant?.resourceId === '*' && role.id !== 'administrator') {
        wildcardProblems += 1;
        add(checks, `wildcard:${role.id}`, false, '非 administrator 角色含 resourceId=* 授权');
      }
      if (Array.isArray(grant?.actions) && grant.actions.includes('*')) {
        wildcardProblems += 1;
        add(checks, `star:${role.id}`, false, '存在 actions 含 * 的授权');
      }
    }
  }
  if (stateResponse.ok && wildcardProblems === 0) {
    add(checks, 'wildcard', true, '除 administrator 外无 * 资源授权，无 actions=*');
  }

  for (const expect of DEMO_IDENTITY_EXPECT) {
    const payload = {subjectId: expect.subjectId, resourceId: expect.resourceId, action: expect.action};
    if (expect.resourceId === 'application' && expect.action === 'write') payload.amount = 0;
    const result = await evaluate(base, headers, payload);
    const decision = result.body?.decision ?? '无决策';
    add(checks, `evaluate:${expect.id}/${expect.resourceId}:${expect.action}`,
      result.ok && decision === expect.decision,
      result.ok ? `${decision}（期望 ${expect.decision}）` : `HTTP ${result.status}`);
  }

  const viewer = await evaluate(base, headers, {subjectId: 'demo-viewer', resourceId: 'data', action: 'read'});
  const hidden = Array.isArray(viewer.body?.hiddenFields) ? viewer.body.hiddenFields : [];
  add(checks, 'viewer:data-hidden',
    viewer.ok && viewer.body?.decision === 'allow' && HIDDEN_TOKENS.some((token) => hidden.includes(token)),
    viewer.ok ? `decision=${viewer.body?.decision} hidden=[${hidden.join(',')}]` : `HTTP ${viewer.status}`);

  const failures = checks.filter((item) => !item.ok);
  const report = {
    generatedAt: new Date().toISOString(),
    base,
    durationMs: Date.now() - started,
    ok: failures.length === 0,
    total: checks.length,
    passed: checks.length - failures.length,
    failed: failures.length,
    checks,
  };

  if (has('json')) console.log(JSON.stringify(report, null, 2));
  else {
    for (const item of checks) console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.id}  ${item.detail}`);
    console.log(`\n${report.ok ? 'PASS' : 'FAIL'}  ${report.passed}/${report.total}（${report.durationMs}ms）`);
  }

  const out = option('out');
  if (out) {
    const target = resolve(ROOT, out);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  process.exitCode = report.ok ? 0 : 1;
}

main().catch((error) => {
  console.error(`demo-auth-check 失败：${error?.message ?? error}`);
  process.exitCode = 1;
});
