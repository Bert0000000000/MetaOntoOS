#!/usr/bin/env node
/**
 * MetaOntoOS 演示就绪门禁（demo readiness gate）。
 *
 * 校验两件事：
 *   A. 清洁度（CLEAN-*）：五中心首屏、版本列表、数据服务、成员、AI 员工里不得出现
 *      ZZ- / R7BIG / R8 / F4 / C8 / 验收 / 测试 等 QA 痕迹（缺陷 P0-2）。
 *   B. 版本一致性（CONSIST-*）：当前生效版本可读、对象有实例、已发布语义服务绑定同一版本
 *      （缺陷 P0-1 / PROD-01 / LB-02 的演示侧判据）。
 *   C. 发布后数据可用性（PUBLISH-*）：发布 1.1 后 release 数据面必须是 24/48/8，0 即 FAIL；
 *      pin 在 1.0 的服务仍能按 1.0 读到同样计数（缺陷 P0-A / P0-C 的只读判据）。
 *
 * 只读：仅 GET 与两个列表查询 POST（/apps/list、/proposals/list，语义上只读，不写数据）。
 *
 * 用法：
 *   node scripts/demo-gate.mjs                          # 连本地固定实例 3103，全量检查
 *   node scripts/demo-gate.mjs --only cleanliness       # 只跑清洁度
 *   node scripts/demo-gate.mjs --only publish --expect "物料=24,库存=48,供应商=8"   # 发布后数据可用性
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

/** 演示对象探针：按每个对象自己的 latest formal release 读取发布数据面。 */
export function demoObjectProbesFor(activeBody) {
  return demoReleaseProbesFor(activeBody);
}

/** 从生效模型解析演示对象类型（key/name/id），供首屏与 pin 版本探针复用。 */
export function demoTypesFor(activeBody) {
  const definition = activeBody?.definition;
  const types = Array.isArray(definition?.objectTypes) ? definition.objectTypes : [];
  return DEMO_OBJECTS.flatMap((wanted) => {
    const type = types.find((item) => wanted.test.test(String(item?.name ?? '')));
    return type?.id ? [{key: wanted.key, name: type.name, id: type.id}] : [];
  });
}

/** 演示基线计数与平台状态样本（Option A：按对象各自 latest formal release 读取）。 */
export const DEMO_BASELINE = {'物料': 24, '库存': 48, '供应商': 8};
export const BASELINE_OBJECT_COUNT = 146;
export const BASELINE_RELATION_COUNT = 216;
export const PLATFORM_FIELD = {
  '物料': 'property-poc-material-safety-stock',
  '库存': 'property-poc-inv-available',
  '供应商': 'property-poc-supplier-grade',
};
export const PLATFORM_STATE_SAMPLES = {
  '物料': [['MAT-1001', '500']],
  '库存': [['INV-0001', '700'], ['INV-0003', '22'], ['INV-0004', '12']],
  '供应商': [['SUP-001', 'A']],
};
export const DEMO_IDENTITY_EXPECT = [
  {id: 'demo-admin', subjectId: 'demo-admin', resourceId: 'shared', action: 'manage', decision: 'allow'},
  {id: 'demo-planner', subjectId: 'demo-planner', resourceId: 'shared', action: 'manage', decision: 'deny'},
  {id: 'demo-warehouse', subjectId: 'demo-warehouse', resourceId: 'shared', action: 'manage', decision: 'deny'},
  {id: 'demo-buyer', subjectId: 'demo-buyer', resourceId: 'application', action: 'write', decision: 'deny'},
];

/** Formal release log of the active definition (own log first, legacy source mirror as fallback). */
export function releaseLogOf(activeBody) {
  const definition = activeBody?.definition;
  const sections = definition?.sections && typeof definition.sections === 'object' ? definition.sections : {};
  const own = Array.isArray(sections.releases) ? sections.releases : [];
  if (own.length) return own;
  const source = sections.source && typeof sections.source === 'object' ? sections.source : {};
  return Array.isArray(source.releases) ? source.releases : [];
}

/** Latest non-deleted formal release of one object type. */
export function latestReleaseFor(activeBody, typeId) {
  return releaseLogOf(activeBody)
    .filter((release) => release?.objectId === typeId && release.deleted !== true && (release.publication === undefined || release.publication === 'formal'))
    .at(-1) ?? null;
}

/** One release-data-plane probe: POST /ontology-api/objects/query mode=published. */
export function releaseProbe(type, release, {id = `demo-object-${type.key}`, pageSize = 50, label} = {}) {
  return {
    id,
    center: '数据中心',
    label: label ?? `release 数据面 · ${type.key} v${release.version}`,
    method: 'POST',
    path: '/ontology-api/objects/query',
    body: {request: {objectId: type.id, mode: 'published', version: release.version, page: 1, pageSize}},
    objectId: type.id,
    typeKey: type.key,
    releaseVersion: String(release.version),
  };
}

/** The three demo objects on their own latest formal release. */
export function demoReleaseProbesFor(activeBody) {
  return demoTypesFor(activeBody).flatMap((type) => {
    const release = latestReleaseFor(activeBody, type.id);
    return release ? [releaseProbe(type, release)] : [];
  });
}

/** All published types, latest formal release, pageSize 1 — full 146-object baseline. */
export function baselineReleaseProbesFor(activeBody) {
  const definition = activeBody?.definition;
  const types = Array.isArray(definition?.objectTypes) ? definition.objectTypes : [];
  return types.flatMap((type) => {
    const release = latestReleaseFor(activeBody, type.id);
    if (!release) return [];
    return [releaseProbe({key: type.id, name: type.name ?? type.id, id: type.id}, release, {
      id: `release-baseline-${type.id}`,
      pageSize: 1,
      label: `全量基线 ${type.name ?? type.id}@${release.version}`,
    })].map((probe) => ({...probe, skipClean: true}));
  });
}

/** Release-plane probes pinned to the exact version a semantic service declares. */
export function pinnedReleaseProbesFor(activeBody, servicesBody) {
  const types = demoTypesFor(activeBody);
  const items = Array.isArray(servicesBody?.items) ? servicesBody.items : [];
  const versions = [...new Set(items
    .filter((item) => item?.definition?.source?.kind === 'semantic')
    .filter((item) => !['retired', 'disabled'].includes(String(item?.status ?? '')))
    .map((item) => item.definition.source.modelVersion)
    .filter(Boolean))];
  const probes = [];
  for (const version of versions) {
    for (const type of types) {
      probes.push({...releaseProbe(type, {version}, {
        id: `pinned-object-${type.key}-${version}`,
        pageSize: 1,
        label: `服务 pin ${version} · ${type.key}`,
      }), skipClean: true});
    }
  }
  return probes;
}

/** Relation baseline probe on the semantic instance plane, pinned to 1.0 (never active 1.1). */
export function baselineRelationProbeFor(activeBody, servicesBody) {
  const definition = activeBody?.definition;
  const modelId = definition?.modelId;
  const items = Array.isArray(servicesBody?.items) ? servicesBody.items : [];
  const version = items
    .filter((item) => item?.definition?.source?.kind === 'semantic')
    .map((item) => item.definition.source.modelVersion)
    .find(Boolean);
  if (!modelId || !version) return null;
  return {
    id: 'baseline-relations',
    center: '数据中心',
    label: `全量关系基线 ${version}`,
    method: 'GET',
    path: `/semantic-data-api/relations?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&page=1&pageSize=1`,
    skipClean: true,
  };
}

/** Count of a semantic page or a release object page. */
export function probeCount(probe) {
  const body = probe?.body;
  return Number(body?.matchingCount ?? body?.total ?? body?.pagination?.total ?? 0);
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
    if (probe.skipClean) continue;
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

/** 兼容旧名：Release 数据面的 pin 探针。 */
export function pinnedObjectProbesFor(activeBody, servicesBody) {
  return pinnedReleaseProbesFor(activeBody, servicesBody);
}

/** 解析 --expect "物料=24,库存=48,供应商=8"。 */
export function parseExpected(text) {
  const value = new Map();
  for (const part of String(text ?? '').split(/[,，;；]/)) {
    const item = part.trim();
    if (!item) continue;
    const [key, raw] = item.split(/[=＝:：]/).map((piece) => piece?.trim());
    if (!key || raw === undefined || !/^\d+$/.test(raw)) return {error: `期望值格式应为「物料=24,库存=48」（收到 ${item}）`};
    value.set(key, Number(raw));
  }
  return {value};
}

/** 判定版本一致性（Option A：业务对象页按对象各自 latest formal release 的发布数据面）。 */
export function evaluateConsistency(probes) {
  const byId = new Map(probes.map((probe) => [probe.id, probe]));
  const checks = [];
  const active = byId.get('ontology-active');
  const registration = byId.get('registration-context');
  const services = byId.get('data-services');
  const releaseProbes = probes.filter((probe) => String(probe.id).startsWith('demo-object-'));
  const baselineProbes = probes.filter((probe) => String(probe.id).startsWith('release-baseline-'));
  const pinnedProbes = probes.filter((probe) => String(probe.id).startsWith('pinned-object-'));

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

  // C3：release 数据面（对象各自 latest formal release）+ 全量 146 对象基线。
  if (!releaseProbes.length) {
    checks.push({id: 'CONSIST-C3', status: 'unverified', detail: '生效模型里没有可读的正式对象 release，业务对象页无法核对'});
  } else {
    const rows = releaseProbes.map((probe) => ({
      key: probe.typeKey,
      version: probe.releaseVersion,
      actual: probe.ok ? probeCount(probe) : null,
      want: DEMO_BASELINE[probe.typeKey],
      ok: probe.ok,
    }));
    const failed = rows.filter((row) => !row.ok);
    const mismatched = rows.filter((row) => row.ok && row.want !== undefined && row.actual !== row.want);
    const baselineFailed = baselineProbes.filter((probe) => !probe.ok);
    const baselineTotal = baselineProbes.length && !baselineFailed.length
      ? baselineProbes.reduce((sum, probe) => sum + probeCount(probe), 0)
      : null;
    const relations = byId.get('baseline-relations');
    const relationTotal = relations?.ok ? probeCount(relations) : null;
    const text = rows.map((row) => `${row.key}@${row.version}=${row.ok ? row.actual : '读取失败'}`).join('，');
    if (failed.length) {
      checks.push({id: 'CONSIST-C3', status: 'fail', detail: `发布数据面读取失败（页面会显示 0/报错）：${text}`});
    } else if (mismatched.length) {
      checks.push({id: 'CONSIST-C3', status: 'fail', detail: `发布数据面计数与基线不一致：${text}`});
    } else if (baselineTotal === null) {
      checks.push({id: 'CONSIST-C3', status: 'unverified', detail: `${text}；全量对象基线不可读（${baselineProbes.length} 个类型探针）`});
    } else if (baselineTotal !== BASELINE_OBJECT_COUNT) {
      checks.push({id: 'CONSIST-C3', status: 'fail', detail: `全量对象基线应为 ${BASELINE_OBJECT_COUNT} 条，实际 ${baselineTotal} 条（${baselineProbes.length} 个类型）`});
    } else if (relationTotal === null) {
      checks.push({id: 'CONSIST-C3', status: 'unverified', detail: `${text}；全量 ${baselineTotal} 条，但全量关系基线不可读`});
    } else if (relationTotal !== BASELINE_RELATION_COUNT) {
      checks.push({id: 'CONSIST-C3', status: 'fail', detail: `全量关系基线应为 ${BASELINE_RELATION_COUNT} 条，实际 ${relationTotal} 条`});
    } else {
      const fallback = baselineProbes.filter((probe) => probe.fallback === 'semantic').length;
      checks.push({id: 'CONSIST-C3', status: 'pass', detail: `${text}；全量 ${baselineTotal} 对象 / ${relationTotal} 关系（${baselineProbes.length} 个类型${fallback ? `，${fallback} 个语义回退计数` : ''}）`});
    }
  }

  // C4：语义服务显式 pin 1.0、不随 active 自动升级；pin 版本数据面仍读得到 24/48/8。
  if (!services?.ok) {
    checks.push({id: 'CONSIST-C4', status: 'unverified', detail: '数据服务列表不可读，无法核对显式 pin'});
  } else {
    const items = Array.isArray(services.body?.items) ? services.body.items : [];
    const semantic = items.filter((item) => item?.definition?.source?.kind === 'semantic');
    const enabled = semantic.filter((item) => !['retired', 'disabled'].includes(String(item?.status ?? '')));
    const versions = [...new Set(enabled.map((item) => String(item.definition.source.modelVersion ?? '')))].filter(Boolean);
    const notPinned = versions.filter((version) => version !== '1.0');
    const pinnedRows = pinnedProbes.map((probe) => {
      const rest = String(probe.id).slice('pinned-object-'.length);
      const key = DEMO_OBJECTS.map((item) => item.key).find((candidate) => rest.startsWith(`${candidate}-`)) ?? rest;
      const version = key === rest ? '?' : rest.slice(key.length + 1);
      return {key, version, actual: probe.ok ? probeCount(probe) : null, want: DEMO_BASELINE[key], ok: probe.ok};
    });
    const pinnedFailed = pinnedRows.filter((row) => !row.ok);
    const pinnedMismatch = pinnedRows.filter((row) => row.ok && row.want !== undefined && row.actual !== row.want);
    const text = pinnedRows.map((row) => `${row.key}@${row.version}=${row.ok ? row.actual : '读取失败'}`).join('，');
    if (!enabled.length) {
      checks.push({id: 'CONSIST-C4', status: 'unverified', detail: `没有启用中的语义数据服务（共 ${semantic.length} 个），无法核对显式 pin`});
    } else if (notPinned.length) {
      checks.push({id: 'CONSIST-C4', status: 'fail', detail: `语义服务未显式 pin 1.0：${notPinned.join('、')}（发布对象版本不应自动升级服务）`});
    } else if (!pinnedRows.length) {
      checks.push({id: 'CONSIST-C4', status: 'unverified', detail: '缺少 pin 版本数据面探针，无法核对服务调用'});
    } else if (pinnedFailed.length) {
      checks.push({id: 'CONSIST-C4', status: 'fail', detail: `pin 1.0 发布数据面读取失败：${text}`});
    } else if (pinnedMismatch.length) {
      checks.push({id: 'CONSIST-C4', status: 'fail', detail: `pin 1.0 服务调用的 release 数据与基线不一致：${text}`});
    } else {
      checks.push({id: 'CONSIST-C4', status: 'pass', detail: `${enabled.length} 个服务显式 pin 1.0，pin 版本数据仍为 ${text}`});
    }
  }

  // C6：演示主线三个对象在各自 release 上都有数据。
  if (!releaseProbes.length) {
    checks.push({id: 'CONSIST-C6', status: 'unverified', detail: '生效模型里没找到物料/库存/供应商的正式 release'});
  } else {
    const rows = releaseProbes.map((probe) => ({key: probe.typeKey, version: probe.releaseVersion, actual: probe.ok ? probeCount(probe) : null, ok: probe.ok}));
    const missing = rows.filter((row) => !row.ok || row.actual <= 0);
    const text = rows.map((row) => `${row.key}@${row.version}=${row.ok ? row.actual : '读取失败'}`).join('，');
    checks.push({
      id: 'CONSIST-C6',
      status: missing.length ? 'fail' : 'pass',
      detail: missing.length ? `演示主线 release 数据不足：${text}` : `演示主线 release 数据：${text}`,
    });
  }

  // C7：平台状态基线（80 行）不得回退成 null；1.0 基线还要核对样本值。
  const stateProblems = [];
  const stateCounts = [];
  for (const probe of releaseProbes) {
    const key = probe.typeKey;
    const field = PLATFORM_FIELD[key];
    if (!field) continue;
    if (!probe.ok) {
      stateProblems.push(`${key}=读取失败`);
      continue;
    }
    const rows = Array.isArray(probe.body?.rows) ? probe.body.rows.filter((row) => row?.values && row.values[field] !== undefined && row.values[field] !== null && row.values[field] !== '') : [];
    stateCounts.push(`${key}=${rows.length}/${DEMO_BASELINE[key]}`);
    if (rows.length !== DEMO_BASELINE[key]) stateProblems.push(`${key} 非空 ${rows.length} 条（期望 ${DEMO_BASELINE[key]}）`);
    if (probe.releaseVersion === '1.0') {
      for (const [recordId, want] of PLATFORM_STATE_SAMPLES[key] ?? []) {
        const row = (probe.body?.rows ?? []).find((item) => item?.recordId === recordId);
        const actual = row?.values?.[field];
        if (actual === undefined || actual === null || String(actual) !== want) stateProblems.push(`${key} ${recordId}=${actual ?? 'null'}（期望 ${want}）`);
      }
    }
  }
  if (!stateCounts.length) {
    checks.push({id: 'CONSIST-C7', status: 'unverified', detail: '缺少平台状态样本，无法核对 80 行 object_state 基线'});
  } else if (stateProblems.length) {
    checks.push({id: 'CONSIST-C7', status: 'fail', detail: `平台状态基线异常：${stateProblems.slice(0, 6).join('；')}`});
  } else {
    checks.push({id: 'CONSIST-C7', status: 'pass', detail: `平台状态非空：${stateCounts.join('，')}${releaseProbes.every((probe) => probe.releaseVersion === '1.0') ? '（含样本值）' : '（发布后仍非空）'}`});
  }

  // C8：身份/权限断言（P0-1 防复发）：subjectId 授权 + demo 组无角色 + 无通配授权。
  const identityProbes = probes.filter((probe) => String(probe.id).startsWith('identity-'));
  if (!identityProbes.length) {
    checks.push({id: 'CONSIST-C8', status: 'unverified', detail: '缺少身份授权探针，权限矩阵未覆盖'});
  } else {
    const problems = [];
    for (const expect of DEMO_IDENTITY_EXPECT) {
      const probe = byId.get(`identity-${expect.id}`);
      if (!probe?.ok) { problems.push(`${expect.id}:未验证`); continue; }
      if (probe.body?.decision !== expect.decision) problems.push(`${expect.id}/${expect.resourceId}:${expect.action}=${probe.body?.decision ?? '无决策'}（期望 ${expect.decision}）`);
    }
    const viewer = byId.get('identity-demo-viewer-data-read');
    if (!viewer?.ok) problems.push('viewer:未验证');
    else {
      const hidden = Array.isArray(viewer.body?.hiddenFields) ? viewer.body.hiddenFields : [];
      if (viewer.body?.decision !== 'allow') problems.push(`viewer/data:read=${viewer.body?.decision ?? '无决策'}（期望 allow）`);
      if (!hidden.includes('property-poc-material-safety-stock') && !hidden.includes('安全库存量')) problems.push('viewer 掩码未包含安全库存字段');
    }
    const shared = byId.get('shared-state');
    if (!shared?.ok) problems.push('共享配置未验证');
    else {
      const state = shared.body?.state && typeof shared.body.state === 'object' ? shared.body.state : {};
      const groups = Array.isArray(state.groups) ? state.groups : [];
      for (const id of ['demo-operations', 'demo-procurement']) {
        const group = groups.find((item) => item?.id === id);
        if (!group) problems.push(`缺少演示组 ${id}`);
        else if (Array.isArray(group.roleIds) && group.roleIds.length) problems.push(`${id} 仍挂角色 ${group.roleIds.join(',')}`);
      }
      const roles = Array.isArray(state.roles) ? state.roles : [];
      for (const role of roles) {
        for (const grant of Array.isArray(role?.effective?.grants) ? role.effective.grants : []) {
          if ((grant.actions ?? []).includes('*')) problems.push(`角色 ${role.id} 含 * 授权`);
          if (grant.resourceId === '*' && role.id !== 'administrator') problems.push(`角色 ${role.id} 含 * 资源授权`);
        }
      }
    }
    if (problems.length) checks.push({id: 'CONSIST-C8', status: 'fail', detail: `权限矩阵异常：${problems.slice(0, 6).join('；')}`});
    else checks.push({id: 'CONSIST-C8', status: 'pass', detail: '权限矩阵：admin allow；planner/warehouse shared:manage deny；buyer application:write deny；viewer data:read 掩码含安全库存；两个演示组无角色、无 * 授权'});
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

/**
 * 发布后数据可用性门禁（P0-A / P0-C 的只读判据）。
 *
 * PUBLISH-01：发布后的 active release 数据面，物料/库存/供应商计数必须等于期望值（默认 24/48/8），
 *             任何一项为 0 即 FAIL——这正是 dress 里「发布 1.1 后读 0」的现场。
 * PUBLISH-02：显式 pin 在历史版本（如 1.0）的语义服务，仍能按该版本读到同样的计数；
 *             证明「显式版本契约、不自动升级」，同时守住 pin 版本的数据面。
 * 期望值通过 --expect 传入；不传时只做 >0 判定，并标注「未提供期望计数」。
 */
export function evaluatePublishAvailability(probes, expected = new Map()) {
  const checks = [];
  const count = (probe) => probeCount(probe);
  const activeProbes = probes.filter((probe) => String(probe.id).startsWith('demo-object-'));
  const pinnedProbes = probes.filter((probe) => String(probe.id).startsWith('pinned-object-'));
  const hasExpectation = expected instanceof Map && expected.size > 0;

  if (!activeProbes.length) {
    checks.push({id: 'PUBLISH-01', status: 'unverified', detail: '没有生效版本的演示对象探针，发布后数据可用性未覆盖'});
  } else {
    const rows = activeProbes.map((probe) => {
      const key = String(probe.id).slice('demo-object-'.length);
      const actual = probe.ok ? count(probe) : null;
      const want = expected.get(key);
      return {key, label: probe.label, actual, want, ok: probe.ok};
    });
    const zero = rows.filter((row) => row.ok && row.actual === 0);
    const failed = rows.filter((row) => !row.ok);
    const mismatch = hasExpectation
      ? rows.filter((row) => row.ok && row.want !== undefined && row.actual !== row.want)
      : [];
    const missingExpectation = hasExpectation
      ? rows.filter((row) => row.ok && row.want === undefined).map((row) => row.key)
      : [];
    const text = rows.map((row) => `${row.key}=${row.ok ? row.actual : '读取失败'}${hasExpectation && row.want !== undefined ? `/期望${row.want}` : ''}`).join('，');
    if (failed.length) {
      checks.push({id: 'PUBLISH-01', status: 'fail', detail: `发布后数据面读取失败：${failed.map((row) => row.label).join('、')}`});
    } else if (zero.length) {
      checks.push({id: 'PUBLISH-01', status: 'fail', detail: `发布后 active 数据读 0（P0-A 复发）：${text}`});
    } else if (mismatch.length) {
      checks.push({id: 'PUBLISH-01', status: 'fail', detail: `发布后计数与期望不一致：${text}`});
    } else if (missingExpectation.length) {
      checks.push({id: 'PUBLISH-01', status: 'unverified', detail: `缺少期望计数的对象：${missingExpectation.join('、')}（用 --expect 指定）`});
    } else {
      checks.push({id: 'PUBLISH-01', status: 'pass', detail: `发布后 active 数据面正常：${text}${hasExpectation ? '' : '（未提供期望计数，仅校验非空）'}`});
    }
  }

  if (!pinnedProbes.length) {
    checks.push({id: 'PUBLISH-02', status: 'pass', detail: '没有 pin 到历史版本的服务，无需校验 pin 数据面'});
  } else {
    const rows = pinnedProbes.map((probe) => {
      const rest = String(probe.id).slice('pinned-object-'.length);
      const key = DEMO_OBJECTS.map((item) => item.key).find((candidate) => rest.startsWith(`${candidate}-`)) ?? rest;
      const version = key === rest ? '?' : rest.slice(key.length + 1);
      const actual = probe.ok ? count(probe) : null;
      const want = expected.get(key);
      return {key, version, actual, want, ok: probe.ok};
    });
    const failed = rows.filter((row) => !row.ok);
    const zero = rows.filter((row) => row.ok && row.actual === 0);
    const mismatch = hasExpectation ? rows.filter((row) => row.ok && row.want !== undefined && row.actual !== row.want) : [];
    const text = rows.map((row) => `${row.key}@${row.version}=${row.ok ? row.actual : '读取失败'}`).join('，');
    if (failed.length) {
      checks.push({id: 'PUBLISH-02', status: 'unverified', detail: `pin 版本数据面不可读：${text}`});
    } else if (zero.length) {
      checks.push({id: 'PUBLISH-02', status: 'fail', detail: `pin 版本读不到数据（typeId 可能随版本变化，需按该版本定义解析）：${text}`});
    } else if (mismatch.length) {
      checks.push({id: 'PUBLISH-02', status: 'fail', detail: `pin 版本计数与期望不一致：${text}`});
    } else {
      checks.push({id: 'PUBLISH-02', status: 'pass', detail: `pin 版本数据面仍可读，显式版本契约成立：${text}`});
    }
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
    return {...probe, id: probe.id, center: probe.center, label: probe.label, method: probe.method, path: probe.path, status: res.status, ok: res.status === 200, durationMs: Date.now() - started, body};
  } catch (error) {
    return {...probe, id: probe.id, center: probe.center, label: probe.label, method: probe.method, path: probe.path, status: 0, ok: false, durationMs: Date.now() - started, body: null, error: String(error?.message ?? error)};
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

/** Evaluate one identity's authorization through the shared configuration (admin session). */
async function evaluateIdentity(base, prefix, headers, expect, probeId = `identity-${expect.id}`) {
  const started = Date.now();
  try {
    const res = await fetch(base + prefix + '/shared-api/evaluate', {
      method: 'POST',
      headers: {...headers, accept: 'application/json', 'content-type': 'application/json', origin: base},
      body: JSON.stringify({subjectId: expect.subjectId, resourceId: expect.resourceId, action: expect.action}),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text.slice(0, 300); }
    return {id: probeId, center: '共享配置', label: `权限矩阵 · ${expect.id} ${expect.resourceId}:${expect.action}`, method: 'POST', path: '/shared-api/evaluate', status: res.status, ok: res.status === 200, durationMs: Date.now() - started, body, skipClean: true};
  } catch (error) {
    return {id: probeId, center: '共享配置', label: `权限矩阵 · ${expect.id}`, method: 'POST', path: '/shared-api/evaluate', status: 0, ok: false, durationMs: Date.now() - started, body: null, error: String(error?.message ?? error), skipClean: true};
  }
}

async function collect(options) {
  const {base, prefix, cookie: givenCookie, account: givenAccount, settleMs = 0, expected = new Map()} = options;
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
  const servicesProbe = probes.find((probe) => probe.id === 'data-services');
  let releaseProbes = [];
  if (activeProbe?.ok) {
    // Option A: business-object pages read the object release data plane, one release per type.
    releaseProbes = demoReleaseProbesFor(activeProbe.body);
    for (const probe of releaseProbes) probes.push(await call(base, prefix, probe, headers));
    const modelId = activeProbe.body?.definition?.modelId;
    for (const probe of baselineReleaseProbesFor(activeProbe.body)) {
      const result = await call(base, prefix, probe, headers);
      if (result.ok || !modelId) { probes.push(result); continue; }
      // Known binding defect (BOM-01): the release data plane refuses the frozen source, but the
      // semantic instance plane still holds the published 1.0 rows. Count only, never values.
      const fallback = await call(base, prefix, {
        id: probe.id, center: '数据中心', label: `${probe.label}（语义回退计数，BOM-01）`, method: 'GET',
        path: `/semantic-data-api/objects?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(probe.releaseVersion)}&typeId=${encodeURIComponent(probe.objectId)}&page=1&pageSize=1`,
      }, headers);
      probes.push({...result, ...fallback, id: probe.id, objectId: probe.objectId, releaseVersion: probe.releaseVersion, skipClean: true, fallback: 'semantic'});
    }
    const relations = baselineRelationProbeFor(activeProbe.body, servicesProbe?.body);
    if (relations) probes.push(await call(base, prefix, relations, headers));
    if (servicesProbe?.ok) {
      for (const probe of pinnedReleaseProbesFor(activeProbe.body, servicesProbe.body)) probes.push(await call(base, prefix, probe, headers));
    }
  }

  // P0-1 防复发：逐身份授权断言（admin 代为 evaluate，不读取任何口令）。
  for (const expect of DEMO_IDENTITY_EXPECT) probes.push(await evaluateIdentity(base, prefix, headers, expect));
  probes.push(await evaluateIdentity(base, prefix, headers, {id: 'demo-viewer', subjectId: 'demo-viewer', resourceId: 'data', action: 'read'}, 'identity-demo-viewer-data-read'));

  // 发布后 30 秒读回：只轮询 release 数据面，避免把首次写入延迟判成 0。
  if (settleMs > 0 && releaseProbes.length) {
    const deadline = Date.now() + Math.min(settleMs, 30000);
    for (;;) {
      const stale = releaseProbes.filter((probe) => {
        const want = expected instanceof Map ? expected.get(probe.typeKey) : undefined;
        return !probe.ok || (want !== undefined ? probeCount(probe) !== want : probeCount(probe) <= 0);
      });
      if (!stale.length || Date.now() >= deadline) break;
      await new Promise((accept) => setTimeout(accept, 2000));
      for (const previous of stale) {
        const fresh = await call(base, prefix, previous, headers);
        const at = probes.findIndex((probe) => probe.id === previous.id);
        const merged = {...fresh, objectId: previous.objectId, typeKey: previous.typeKey, releaseVersion: previous.releaseVersion};
        if (at >= 0) probes[at] = merged;
        Object.assign(previous, merged);
      }
    }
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

export function summarize(clean, consist, {only = 'all', publish = null} = {}) {
  const parts = [];
  if (only === 'all' || only === 'cleanliness') parts.push({id: 'cleanliness', ...clean});
  if (only === 'all' || only === 'consistency' || only === 'applications') parts.push({id: 'consistency', ...consist});
  if (publish && (only === 'all' || only === 'publish')) parts.push({id: 'publish', ...publish});
  const status = parts.some((part) => part.status === 'fail')
    ? 'fail'
    : parts.some((part) => part.status === 'unverified') ? 'unverified' : 'pass';
  return {status, parts};
}

function printReport(snapshot, clean, consist, summary) {
  console.log(`演示就绪门禁 · ${snapshot.base}${snapshot.prefix}`);
  console.log(`采集时间：${snapshot.generatedAt}；会话：${snapshot.session.reused ? '复用外部 Cookie' : 'dev-login 自动登录'}${snapshot.session.account ? `（${snapshot.session.account}）` : ''}\n`);
  for (const part of summary.parts) {
    console.log(part.id === 'cleanliness'
      ? '— 清洁度（CLEAN）—'
      : part.id === 'publish' ? '— 发布后数据可用性（PUBLISH）—' : '— 版本一致性/演示闭环（CONSIST）—');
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
    const title = part.id === 'cleanliness' ? '清洁度（CLEAN）' : part.id === 'publish' ? '发布后数据可用性（PUBLISH）' : '版本一致性/演示闭环（CONSIST）';
    lines.push(`## ${title}`, '', '| 检查 | 结果 | 说明 |', '| --- | --- | --- |');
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
  if (!['all', 'cleanliness', 'consistency', 'applications', 'publish'].includes(only)) {
    console.error(`--only 只接受 all|cleanliness|consistency|applications|publish（收到 ${only}）`);
    process.exit(2);
  }
  const expected = parseExpected(arg('expect'));
  if (expected.error) {
    console.error(expected.error);
    process.exit(2);
  }
  const settleMs = only === 'publish' ? Number(arg('settle-ms', '30000')) : 0;
  if (!Number.isSafeInteger(settleMs) || settleMs < 0 || settleMs > 30000) {
    console.error('--settle-ms 只接受 0–30000 的整数（发布后最多等 30 秒读回）');
    process.exit(2);
  }
  try {
    const from = arg('from');
    const snapshot = from ? JSON.parse(readFileSync(from, 'utf8')) : await collect({base, prefix, cookie: arg('cookie'), account: arg('account'), settleMs, expected: expected.value});
    if (from) snapshot.base ??= base, snapshot.prefix ??= prefix;
    const clean = evaluateCleanliness(snapshot.probes);
    const consist = evaluateConsistency(snapshot.probes);
    const publish = evaluatePublishAvailability(snapshot.probes, expected.value);
    const summary = summarize(clean, consist, {only, publish});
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
