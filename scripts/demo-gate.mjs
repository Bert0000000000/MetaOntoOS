#!/usr/bin/env node
/**
 * MetaOntoOS 演示就绪门禁（demo readiness gate）。
 *
 * 校验两件事：
 *   A. 清洁度（CLEAN-*）：五中心首屏、版本列表、数据服务、成员、AI 员工里不得出现
 *      ZZ- / R7BIG / R8 / F4 / C8 / 验收 / 测试 等 QA 痕迹（缺陷 P0-2）。
 *   B. 版本一致性（CONSIST-*）：当前生效版本可读、对象有实例、已发布语义服务绑定同一版本
 *      （缺陷 P0-1 / PROD-01 / LB-02 的演示侧判据）。
 *
 * 只读：仅 GET 与两个列表查询 POST（/apps/list、/proposals/list，语义上只读，不写数据）。
 *
 * 用法：
 *   node scripts/demo-gate.mjs                          # 连本地固定实例 3103，全量检查
 *   node scripts/demo-gate.mjs --only cleanliness       # 只跑清洁度
 *   node scripts/demo-gate.mjs --base https://demo.example.com --prefix /metaontoos-platform
 *   METAONTOOS_SESSION_COOKIE='metaontoos_session=…' node scripts/demo-gate.mjs --base …  # 生产只读复用浏览器会话
 *   node scripts/demo-gate.mjs --from verification/demo-gate/<ts>/report.json   # 离线复评同一份证据
 *   node scripts/demo-gate.mjs --no-evidence            # 只打印，不落证据文件
 *
 * 退出码：0=全部通过；1=存在 FAIL（演示环境不干净/不一致）；2=存在 UNVERIFIED（覆盖不足或实例不可达）。
 * 原则：**未验证不等于通过**——任何一个采集项不可用，总判定至少是 UNVERIFIED。
 *
 * 纯 Node ESM、零依赖、无写业务数据。规则与判定函数导出，供 scripts/tests/demo-gate.test.mjs 单测。
 */
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- 规则表（可单测）

/** 阻断级规则：命中即 FAIL。刻意用边界断言，避免把十六进制哈希里的 f4/c8 当成标记。 */
export const BLOCKING_RULES = [
  {id: 'ZZ', label: 'ZZ- 测试对象前缀', test: /(^|[^A-Za-z0-9])zz-/i},
  {id: 'R7BIG', label: 'R7BIG 压测数据', test: /r7big/i},
  {id: 'R8', label: 'R8 验证服务/策略', test: /(^|[^A-Za-z0-9])r8(?![A-Za-z0-9])/i},
  {id: 'F4', label: 'F4 验收员工', test: /(^|[^A-Za-z0-9])f4(?![A-Za-z0-9])/i},
  {id: 'C8', label: 'C8 测试成员', test: /(^|[^A-Za-z0-9])c8(?![A-Za-z0-9])/i},
  {id: 'ACCEPTANCE', label: '“验收”字样', test: /验收/},
  {id: 'TEST', label: '“测试”字样', test: /测试/},
];

/** 告警级规则：只提示，不单独判 FAIL（避免把正常版本名误判成阻断项）。 */
export const WARN_RULES = [
  {id: 'PROBE_VERSION', label: '探针/复测版本名', test: /(?:^|[-_])probe(?:$|[-_])|r3-\d+-probe/i},
  {id: 'LEGACY_SERIES', label: 'r4c/r5c/r7 系列历史命名', test: /(?:^|[-_])(?:r4c|r5c|r7)(?:[-_]|$)/i},
  {id: 'ACCEPTANCE_PREFIX', label: 'acceptance- 前缀版本', test: /acceptance[-_]/i},
];

/** 对一段文本执行规则匹配；返回 [{ruleId,label,severity,match}]。 */
export function matchText(text) {
  const value = String(text ?? '');
  if (!value) return [];
  const hits = [];
  for (const rule of BLOCKING_RULES) {
    const m = rule.test.exec(value);
    if (m) hits.push({ruleId: rule.id, label: rule.label, severity: 'block', match: m[0]});
  }
  for (const rule of WARN_RULES) {
    const m = rule.test.exec(value);
    if (m) hits.push({ruleId: rule.id, label: rule.label, severity: 'warn', match: m[0]});
  }
  return hits;
}

/** 把任意 JSON 展平成 [path, string] 列表（只取字符串值；跳过超长文本以免把正文当名称）。 */
export function collectStrings(value, {path = '$', out = [], maxLength = 400, limit = 20000} = {}) {
  if (out.length >= limit) return out;
  if (typeof value === 'string') {
    if (value.length <= maxLength) out.push({path, value});
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectStrings(item, {path: `${path}[${index}]`, out, maxLength, limit}));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      collectStrings(item, {path: `${path}.${key}`, out, maxLength, limit});
    }
  }
  return out;
}

/** 扫描一个 JSON 载荷，返回命中明细（去重，最多 max 条）。 */
export function scanPayload(payload, {max = 200} = {}) {
  const hits = [];
  for (const {path, value} of collectStrings(payload)) {
    for (const hit of matchText(value)) {
      hits.push({...hit, path, value: value.slice(0, 120)});
      if (hits.length >= max) return hits;
    }
  }
  return hits;
}

// ---------------------------------------------------------------- 采集计划

/**
 * 采集项：center 用于汇总；kind=read 表示只读 GET，kind=list 表示语义只读的列表查询 POST。
 * 采集失败（非 200 / 网络错误）一律记为 unverified，不当作通过。
 */
export const PROBES = [
  {id: 'ontology-active', center: '本体中心', label: '当前生效模型', method: 'GET', path: '/ontology-kernel-api/models/active'},
  {id: 'registration-context', center: '本体中心', label: '注册上下文', method: 'GET', path: '/ontology-api/modeling/registration-context'},
  {id: 'version-list', center: '版本列表', label: '内核模型目录（版本列表）', method: 'GET', path: '/ontology-kernel-api/models?page=1&pageSize=50'},
  {id: 'data-services', center: '数据中心', label: '数据服务列表', method: 'GET', path: '/data-api/services'},
  {id: 'data-assets', center: '数据中心', label: '数据目录首屏', method: 'GET', path: '/data-api/assets?page=1&pageSize=20'},
  {id: 'semantic-catalog', center: '数据中心', label: '业务对象目录', method: 'GET', path: '/semantic-data-api/catalog'},
  {id: 'apps', center: '应用中心', label: '应用编排列表', method: 'POST', path: '/application-api/apps/list', body: {limit: 20}},
  {id: 'proposals', center: '应用中心', label: '业务提案列表', method: 'POST', path: '/application-api/proposals/list', body: {limit: 20}},
  {id: 'ai-employees', center: 'AI 中心', label: '数字员工', method: 'GET', path: '/ai-api/employees'},
  {id: 'knowledge-documents', center: 'AI 中心', label: '知识文档', method: 'GET', path: '/knowledge-api/documents'},
  {id: 'shared-state', center: '共享配置', label: '成员/角色/执行策略', method: 'GET', path: '/shared-api/state'},
];

/** 演示主线三个对象：物料 / 库存 / 供应商（Prism 审核 §3 P0-1 验收标准）。 */
export const DEMO_OBJECTS = [
  {key: '物料', test: /物料/},
  {key: '库存', test: /库存/},
  {key: '供应商', test: /供应商/},
];

/** 由生效模型推导演示对象首屏查询（按类型名匹配，取第一个命中）。 */
export function demoObjectProbesFor(activeBody) {
  const definition = activeBody?.definition;
  const types = Array.isArray(definition?.objectTypes) ? definition.objectTypes : [];
  const modelId = definition?.modelId;
  const version = definition?.version;
  if (!modelId || !version) return [];
  const probes = [];
  for (const wanted of DEMO_OBJECTS) {
    const type = types.find((item) => wanted.test.test(String(item?.name ?? '')));
    if (!type?.id) continue;
    probes.push({
      id: `demo-object-${wanted.key}`,
      center: '数据中心',
      label: `演示对象 ${wanted.key}（${type.name}）`,
      method: 'GET',
      path: `/semantic-data-api/objects?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&typeId=${encodeURIComponent(type.id)}&page=1&pageSize=5`,
    });
  }
  return probes;
}

/** 由业务对象目录推导"首屏对象"查询（需要 modelId+version，故动态生成）。 */
export function objectProbeFor(catalog) {
  const models = Array.isArray(catalog?.models) ? catalog.models : [];
  const chosen = models.find((item) => item?.workspaceActive === true)
    ?? models.find((item) => item?.active === true)
    ?? models[0];
  const modelId = chosen?.model?.modelId;
  const version = chosen?.model?.version;
  if (!modelId || !version) return null;
  return {
    id: 'semantic-objects',
    center: '数据中心',
    label: `业务对象首屏（${modelId}@${version}）`,
    method: 'GET',
    path: `/semantic-data-api/objects?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&page=1&pageSize=20`,
  };
}

// ---------------------------------------------------------------- 判定（可单测）

/** 判定清洁度：返回 {status:'pass'|'fail'|'unverified', checks:[…], hits:[…]}。 */
export function evaluateCleanliness(probes) {
  const checks = [];
  const hits = [];
  for (const probe of probes) {
    if (!probe.ok) {
      checks.push({id: `CLEAN-${probe.id}`, status: 'unverified', detail: `${probe.center}·${probe.label} 不可读（HTTP ${probe.status ?? 'ERR'}），该项未覆盖`});
      continue;
    }
    const found = scanPayload(probe.body);
    const blocking = found.filter((hit) => hit.severity === 'block');
    const warn = found.filter((hit) => hit.severity === 'warn');
    hits.push(...blocking.map((hit) => ({...hit, center: probe.center, probe: probe.id})));
    if (blocking.length) {
      checks.push({id: `CLEAN-${probe.id}`, status: 'fail', detail: `${probe.center}·${probe.label} 命中 ${blocking.length} 处阻断标记：${[...new Set(blocking.map((h) => h.ruleId))].join('/')}`});
    } else if (warn.length) {
      checks.push({id: `CLEAN-${probe.id}`, status: 'pass', detail: `${probe.center}·${probe.label} 无阻断标记（告警 ${warn.length} 处：${[...new Set(warn.map((h) => h.ruleId))].join('/')}）`});
    } else {
      checks.push({id: `CLEAN-${probe.id}`, status: 'pass', detail: `${probe.center}·${probe.label} 清洁`});
    }
  }
  // 覆盖度：五中心至少要各有一个可读采集项。
  const covered = new Set(probes.filter((probe) => probe.ok).map((probe) => probe.center));
  for (const center of ['本体中心', '数据中心', '应用中心', 'AI 中心', '共享配置', '版本列表']) {
    if (!covered.has(center)) checks.push({id: `CLEAN-COVERAGE-${center}`, status: 'unverified', detail: `${center} 没有可读采集项，清洁度未覆盖`});
  }
  const status = checks.some((check) => check.status === 'fail')
    ? 'fail'
    : checks.some((check) => check.status === 'unverified') ? 'unverified' : 'pass';
  return {status, checks, hits};
}

/** 判定版本一致性（P0-1/PROD-01/LB-02 的演示侧判据）。 */
export function evaluateConsistency(probes) {
  const byId = new Map(probes.map((probe) => [probe.id, probe]));
  const checks = [];
  const active = byId.get('ontology-active');
  const registration = byId.get('registration-context');
  const catalog = byId.get('semantic-catalog');
  const services = byId.get('data-services');
  const objects = byId.get('semantic-objects');

  const activeVersion = active?.ok ? active.body?.definition?.version ?? active.body?.version ?? null : null;
  const activeObjects = Array.isArray(active?.body?.definition?.objectTypes) ? active.body.definition.objectTypes.length : 0;

  if (!registration?.ok) {
    checks.push({id: 'CONSIST-C1', status: 'unverified', detail: `registration-context 不可读（HTTP ${registration?.status ?? 'ERR'}）`});
  } else {
    checks.push({id: 'CONSIST-C1', status: 'pass', detail: `registration-context 200：${registration.body?.modelId}@${registration.body?.version}（revision ${registration.body?.revision}）`});
  }
  if (!active?.ok) {
    checks.push({id: 'CONSIST-C2', status: 'fail', detail: `没有可读的生效模型（HTTP ${active?.status ?? 'ERR'}）——五中心业务面不可演示`});
  } else if (!activeVersion || activeObjects === 0) {
    checks.push({id: 'CONSIST-C2', status: 'fail', detail: `生效模型 ${activeVersion ?? '(无版本)'} 没有对象类型（objectTypes=${activeObjects}）`});
  } else {
    checks.push({id: 'CONSIST-C2', status: 'pass', detail: `生效模型 ${activeVersion}，${activeObjects} 个对象类型`});
  }

  if (!catalog?.ok) {
    checks.push({id: 'CONSIST-C3', status: 'unverified', detail: '业务对象目录不可读，无法核对实例'});
  } else if (!objects || !objects.ok) {
    checks.push({id: 'CONSIST-C3', status: 'unverified', detail: `业务对象首屏不可读（HTTP ${objects?.status ?? 'ERR'}），无法核对实例数`});
  } else {
    const total = Number(objects.body?.total ?? objects.body?.pagination?.total ?? 0);
    checks.push({
      id: 'CONSIST-C3',
      status: total > 0 ? 'pass' : 'fail',
      detail: total > 0
        ? `生效版本业务对象实例共 ${total} 条`
        : '生效版本业务对象实例为 0 条：数据绑在别的版本上，演示第二幕会点开是空的',
    });
  }

  // 已发布/启用中的语义服务必须绑定当前生效版本，否则就是"数据在 23.1、生效是 snapshot-5"。
  if (!services?.ok) {
    checks.push({id: 'CONSIST-C4', status: 'unverified', detail: '数据服务列表不可读，无法核对版本绑定'});
  } else {
    const items = Array.isArray(services.body?.items) ? services.body.items : [];
    const semantic = items.filter((item) => item?.definition?.source?.kind === 'semantic');
    const enabled = semantic.filter((item) => !['retired', 'disabled'].includes(String(item?.status ?? '')));
    const mismatched = enabled
      .filter((item) => item.definition.source.modelVersion && item.definition.source.modelVersion !== activeVersion)
      .map((item) => `${item.name}→${item.definition.source.modelVersion}`);
    if (!enabled.length) {
      checks.push({id: 'CONSIST-C4', status: 'unverified', detail: `没有启用中的语义数据服务（共 ${semantic.length} 个语义服务），无法核对版本绑定`});
    } else if (mismatched.length) {
      checks.push({id: 'CONSIST-C4', status: 'fail', detail: `语义服务绑定版本 ≠ 生效版本 ${activeVersion ?? '(无)'}：${mismatched.slice(0, 5).join('；')}`});
    } else {
      checks.push({id: 'CONSIST-C4', status: 'pass', detail: `${enabled.length} 个启用语义服务均绑定生效版本 ${activeVersion}`});
    }
  }

  // 演示主线对象：物料 / 库存 / 供应商在生效版本上各要有实例（P0-1 验收标准）。
  const demoProbes = probes.filter((probe) => String(probe.id).startsWith('demo-object-'));
  if (!demoProbes.length) {
    checks.push({id: 'CONSIST-C6', status: 'unverified', detail: '生效模型里没找到物料/库存/供应商对象，无法核对演示主线实例数'});
  } else {
    const counts = demoProbes.map((probe) => {
      const total = Number(probe.body?.total ?? probe.body?.pagination?.total ?? 0);
      return `${probe.label}${probe.ok ? `=${total}` : '=读取失败'}`;
    });
    const missing = demoProbes.filter((probe) => !probe.ok || Number(probe.body?.total ?? probe.body?.pagination?.total ?? 0) <= 0);
    checks.push({
      id: 'CONSIST-C6',
      status: missing.length ? 'fail' : 'pass',
      detail: missing.length
        ? `演示主线对象实例不足：${counts.join('，')}`
        : `演示主线对象均有实例：${counts.join('，')}`,
    });
  }

  // 演示门槛：应用中心至少 3 个已发布业务应用（P0-3 的机械判据）。
  const apps = byId.get('apps');
  if (!apps?.ok) {
    checks.push({id: 'CONSIST-C5', status: 'unverified', detail: `应用列表不可读（HTTP ${apps?.status ?? 'ERR'}）`});
  } else {
    const items = Array.isArray(apps.body?.items) ? apps.body.items : [];
    const published = items.filter((item) => item?.status === 'published');
    checks.push({
      id: 'CONSIST-C5',
      status: published.length >= 3 ? 'pass' : 'fail',
      detail: `已发布应用 ${published.length} 个（演示需要 ≥3 个业务应用），共 ${items.length} 个`,
    });
  }

  const status = checks.some((check) => check.status === 'fail')
    ? 'fail'
    : checks.some((check) => check.status === 'unverified') ? 'unverified' : 'pass';
  return {status, checks};
}

// ---------------------------------------------------------------- 采集（live）

async function call(base, prefix, probe, headers) {
  const url = base + prefix + probe.path;
  const init = {method: probe.method, headers: {...headers, accept: 'application/json'}, redirect: 'manual', signal: AbortSignal.timeout(20000)};
  if (probe.body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.headers.origin = base;
    init.body = JSON.stringify(probe.body);
  }
  const started = Date.now();
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text.slice(0, 400); }
    return {id: probe.id, center: probe.center, label: probe.label, method: probe.method, path: probe.path, status: res.status, ok: res.status === 200, durationMs: Date.now() - started, body};
  } catch (error) {
    return {id: probe.id, center: probe.center, label: probe.label, method: probe.method, path: probe.path, status: 0, ok: false, durationMs: Date.now() - started, body: null, error: String(error?.message ?? error)};
  }
}

async function login(base, prefix) {
  const res = await fetch(base + prefix + '/auth/dev-login', {redirect: 'manual', headers: {origin: base, accept: 'application/json'}, signal: AbortSignal.timeout(15000)});
  const cookies = (res.headers.getSetCookie?.() ?? []).map((item) => item.split(';')[0]);
  const cookie = cookies.find((item) => item.startsWith('metaontoos_session=')) ?? '';
  if (!cookie) throw new Error(`dev-login 未返回会话（HTTP ${res.status}）`);
  const session = await fetch(base + prefix + '/auth/session', {headers: {cookie, accept: 'application/json'}, signal: AbortSignal.timeout(15000)});
  if (session.status !== 200) throw new Error(`/auth/session 不可读（HTTP ${session.status}）`);
  const body = await session.json();
  return {cookie, account: body?.user?.id, label: body?.user?.label ?? body?.user?.principalId ?? null};
}

async function collect(options) {
  const {base, prefix, cookie: givenCookie, account: givenAccount} = options;
  let cookie = givenCookie || process.env.METAONTOOS_SESSION_COOKIE || '';
  let account = givenAccount || process.env.METAONTOOS_ACCOUNT_MATCH || '';
  let loginInfo = null;
  if (!cookie) {
    loginInfo = await login(base, prefix);
    cookie = loginInfo.cookie;
    account = account || loginInfo.account;
  } else if (!account) {
    const session = await fetch(base + prefix + '/auth/session', {headers: {cookie, accept: 'application/json'}, signal: AbortSignal.timeout(15000)});
    if (session.status === 200) account = (await session.json())?.user?.id ?? '';
  }
  const headers = {cookie};
  if (account) headers['x-metaontoos-account-match'] = account;

  const probes = [];
  for (const probe of PROBES) probes.push(await call(base, prefix, probe, headers));
  const catalogProbe = probes.find((probe) => probe.id === 'semantic-catalog');
  const objectProbe = catalogProbe?.ok ? objectProbeFor(catalogProbe.body) : null;
  if (objectProbe) probes.push(await call(base, prefix, objectProbe, headers));

  const activeProbe = probes.find((probe) => probe.id === 'ontology-active');
  if (activeProbe?.ok) {
    for (const probe of demoObjectProbesFor(activeProbe.body)) probes.push(await call(base, prefix, probe, headers));
  }

  return {
    generatedAt: new Date().toISOString(),
    base,
    prefix,
    session: {reused: Boolean(givenCookie || process.env.METAONTOOS_SESSION_COOKIE), account: account || null, label: loginInfo?.label ?? null},
    probes,
  };
}

// ---------------------------------------------------------------- 输出

export function summarize(clean, consist, {only = 'all'} = {}) {
  const parts = [];
  if (only === 'all' || only === 'cleanliness') parts.push({id: 'cleanliness', ...clean});
  if (only === 'all' || only === 'consistency' || only === 'applications') parts.push({id: 'consistency', ...consist});
  const status = parts.some((part) => part.status === 'fail')
    ? 'fail'
    : parts.some((part) => part.status === 'unverified') ? 'unverified' : 'pass';
  return {status, parts};
}

function printReport(snapshot, clean, consist, summary) {
  console.log(`演示就绪门禁 · ${snapshot.base}${snapshot.prefix}`);
  console.log(`采集时间：${snapshot.generatedAt}；会话：${snapshot.session.reused ? '复用外部 Cookie' : 'dev-login 自动登录'}${snapshot.session.account ? `（${snapshot.session.account}）` : ''}\n`);
  for (const part of summary.parts) {
    console.log(part.id === 'cleanliness' ? '— 清洁度（CLEAN）—' : '— 版本一致性/演示闭环（CONSIST）—');
    for (const check of part.checks) {
      const tag = check.status === 'fail' ? 'FAIL' : check.status === 'unverified' ? 'UNVERIFIED' : 'PASS';
      console.log(`[${tag}] ${check.id} ${check.detail}`);
    }
    if (part.id === 'cleanliness' && part.hits.length) {
      console.log('命中明细（前 20 条）：');
      for (const hit of part.hits.slice(0, 20)) console.log(`  · ${hit.center}/${hit.probe} ${hit.path} = “${hit.value}” → ${hit.ruleId}(${hit.label})`);
    }
    console.log('');
  }
  const counts = summary.parts.flatMap((part) => part.checks).reduce((acc, check) => {
    acc[check.status] = (acc[check.status] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`总判定：${summary.status.toUpperCase()}（通过 ${counts.pass ?? 0}，失败 ${counts.fail ?? 0}，未验证 ${counts.unverified ?? 0}）`);
}

function markdown(snapshot, summary) {
  const lines = [
    '# 演示就绪门禁报告',
    '',
    `| 项目 | 内容 |`,
    `| --- | --- |`,
    `| 目标 | \`${snapshot.base}${snapshot.prefix}\` |`,
    `| 时间 | ${snapshot.generatedAt} |`,
    `| 会话 | ${snapshot.session.reused ? '复用外部 Cookie' : 'dev-login 自动登录'} |`,
    `| 判定 | **${summary.status.toUpperCase()}** |`,
    '',
  ];
  for (const part of summary.parts) {
    lines.push(`## ${part.id === 'cleanliness' ? '清洁度（CLEAN）' : '版本一致性/演示闭环（CONSIST）'}`, '', '| 检查 | 结果 | 说明 |', '| --- | --- | --- |');
    for (const check of part.checks) lines.push(`| ${check.id} | ${check.status.toUpperCase()} | ${String(check.detail).replace(/\|/g, '/')} |`);
    if (part.id === 'cleanliness' && part.hits.length) {
      lines.push('', '命中明细（前 50 条）：', '', '| 中心/采集项 | 字段路径 | 值 | 规则 |', '| --- | --- | --- | --- |');
      for (const hit of part.hits.slice(0, 50)) lines.push(`| ${hit.center}/${hit.probe} | \`${hit.path}\` | ${hit.value.replace(/\|/g, '/')} | ${hit.ruleId} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- CLI

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}
const has = (name) => process.argv.includes(`--${name}`);

if (isMain) {
  const base = arg('base', 'http://127.0.0.1:3103').replace(/\/$/, '');
  const prefix = arg('prefix', '/metaontoos-platform').replace(/\/$/, '');
  const only = arg('only', 'all');
  if (!['all', 'cleanliness', 'consistency', 'applications'].includes(only)) {
    console.error(`--only 只接受 all|cleanliness|consistency|applications（收到 ${only}）`);
    process.exit(2);
  }
  try {
    const from = arg('from');
    const snapshot = from ? JSON.parse(readFileSync(from, 'utf8')) : await collect({base, prefix, cookie: arg('cookie'), account: arg('account')});
    if (from) snapshot.base ??= base, snapshot.prefix ??= prefix;
    const clean = evaluateCleanliness(snapshot.probes);
    const consist = evaluateConsistency(snapshot.probes);
    const summary = summarize(clean, consist, {only});
    printReport(snapshot, clean, consist, summary);

    if (!has('no-evidence')) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const dir = arg('out', join(ROOT, 'verification', 'demo-gate', stamp));
      mkdirSync(dir, {recursive: true});
      writeFileSync(join(dir, 'report.json'), JSON.stringify({...snapshot, summary}, null, 2));
      writeFileSync(join(dir, 'report.md'), markdown(snapshot, summary));
      console.log(`证据已写入：${dir}`);
    }
    process.exit(summary.status === 'fail' ? 1 : summary.status === 'unverified' ? 2 : 0);
  } catch (error) {
    console.error(`[ERROR] 演示就绪门禁无法执行：${error?.message ?? error}`);
    process.exit(2);
  }
}
