import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname);
const read = (p) => JSON.parse(readFileSync(resolve(root, p), 'utf8'));

const publicFindings = read('public/findings.json');
const localFindings = read('local-baseline/findings.json');
const codeFindings = read('code-audit/findings.json');
const productionFindings = read('production-session/findings.json');

const codeIdMap = {
  'DATA-SEMANTIC-TRUNC': 'P1-01',
  'APP-WHOLEMODEL-PIN': 'P1-02',
  'APP-LIST-GATE': 'P1-03',
  'AUTH-WORKSPACE-FORUPDATE': 'P1-04',
  'APP-SQLSTATE-DURABLE-FAIL': 'P1-05',
  'DSH-WRITE-TRUST-BODY': 'P2-DSH-BODY',
  'HEALTH-FALSE-READY': 'P2-HEALTH',
  'DEVLOGIN-NO-ENV-GUARD': 'P2-DEVLOGIN',
  'SERVICE-DENIED-NO-AUDIT': 'P2-INVOCATION-AUDIT',
  'SERVICE-OWNER-CREATEDBY': 'P2-OWNER',
  'DATA-COMPLETE-TRUE': 'P2-ASSET-COMPLETE',
  'RUN-ROWS-DISABLED': 'P2-RETIRED-RUN',
  'KNOWLEDGE-CROSS-CENTER': 'P2-KNOWLEDGE',
  'SHARED-NOKEYUPDATE-SERIAL': 'P2-SHARED-LOCK',
  'RLS-OWN-NEVER': 'P2-OWN-SCOPE',
  'PUBLISH-ALREADY-NOOP': 'P2-PUBLISH-AGAIN',
  'BOUND-PUBLISHED-422': 'P2-BOUND-422',
  'OBJQUERY-EMPTY-AGG': 'P2-EMPTY-AGG',
  'COOKIE-ATTRS': 'P3-COOKIE',
  'VERIFY-HEALTH-GAP': 'P3-VERIFY',
  'SERVICE-EDIT-UNPUBLISH': 'P3-SERVICE-EDIT',
  'ONTOLOGY-LINEAGE-DELETED': 'P3-LINEAGE',
  'OBJQUERY-TOTALROWS': 'P3-TOTALROWS',
  'LOGIN-ENUM': 'P3-LOGIN-ENUM'
};

const localIdMap = {
  'LB-20261127-01': 'P1-04',
  'LB-20261127-02': 'LB-02',
  'LB-20261127-03': 'LB-03',
  'LB-20261127-04': 'LB-04',
  'LB-20261127-05': 'LB-05',
  'LB-20261127-06': 'LB-06'
};

const status = {
  'P1-04': { production: '生产会话已建立，但未做认证并发矩阵；不能据此降级', local: '已复现：16 并发线性 206→3737ms；受控 FOR SHARE 等待 2953ms；两起 57014→503' },
  'P1-01': { production: '生产已登录；无 >1000 行语义服务，未触发', local: '代码路径存在；现有语义对象最大 135 行，未触发 >1000' },
  'P1-02': { production: '未验证；代码路径确定', local: '未做运行复现' },
  'P1-03': { production: '未验证；代码路径确定', local: '未做运行复现' },
  'P1-05': { production: '未验证；代码路径确定', local: '未做运行复现' },
  'LB-02': { production: '已确认同类（生产 object-material published 1.0/1.1/v1.1/无 version 4/4 422）', local: '已复现：partner published 1.0/1.1/v1.1/无版本 4/4 422；draft 200' },
  'PUB-01': { production: '已确认：匿名 auth/config 回显 admin@metaontoos.com', local: '本地同样回显' },
  'LB-03': { production: '生产未触发（personalRuntime=true，但未在生产创建容器）', local: '已复现：首登 60s 超时，16 个 503' },
  'P2-HEALTH': { production: '未验证', local: '未做故障注入' },
  'P2-KNOWLEDGE': { production: '未验证', local: '未做权限矩阵' },
  'P2-DSH-BODY': { production: '未验证', local: '未做越权测试' },
  'P2-OWN-SCOPE': { production: '未验证', local: '未做授权矩阵' },
  'P2-ASSET-COMPLETE': { production: '未登录', local: '未做运行验证' },
  'P2-INVOCATION-AUDIT': { production: '未登录', local: '未做运行验证' },
  'P2-OWNER': { production: '未登录', local: '未做运行验证' },
  'P2-RETIRED-RUN': { production: '未登录', local: '未做运行验证' },
  'P2-SHARED-LOCK': { production: '未登录', local: '未做运行验证' },
  'P2-PUBLISH-AGAIN': { production: '未登录', local: '未做运行验证' },
  'P2-EMPTY-AGG': { production: '已确认（生产 object-inventory 0 匹配 min/max/avg 均返回 0）', local: '未做运行验证' },
  'P2-BOUND-422': { production: '已确认（生产业务对象 published 查询 422）', local: '与 LB-02 同源，已复现 422' },
  'P2-DEVLOGIN': { production: '未验证（需读取生产私有配置）', local: '本地 devLogin 可用，但本地非生产' },
  'LB-04': { production: '生产未验证', local: '已复现：17 条 console 403/405/ws9230' },
  'LB-05': { production: '生产未验证（同代码）', local: '已复现：coverage=null KERNEL_MODEL_READER_PENDING' },
  'LB-06': { production: '生产未验证', local: '已复现：shared/history 1.3–2.3s；state 1.21MB' }
};

const prefixEvidence = (text, prefix) =>
  String(text).replace(/(^|[^\w/-])evidence\//g, `$1${prefix}/evidence/`);

const normalize = (item, source, id) => {
  const prefix = source === 'local-baseline' ? 'local-baseline' : source === 'public-audit' ? 'public' : '';
  const evidence = Array.isArray(item.evidence)
    ? item.evidence.map((entry) => prefix ? prefixEvidence(entry, prefix) : entry)
    : item.evidence
      ? [prefix ? prefixEvidence(item.evidence, prefix) : item.evidence]
      : [];
  return {
    id,
    severity: item.severity,
    title: item.title,
    area: item.area,
    source: [source],
    productionStatus: item.productionStatus ?? status[id]?.production ?? '未验证',
    localStatus: item.localStatus ?? status[id]?.local ?? '未验证',
    evidence,
    impact: item.impact ?? '',
    trigger: item.trigger ?? '',
    recommendation: item.recommendation ?? '',
    relatedAcc: item.related_acc ?? item.relatedAcc ?? [],
    resolution: null
  };
};

const merged = new Map();

for (const item of codeFindings) {
  const id = codeIdMap[item.id] ?? item.id;
  const existing = merged.get(id);
  const next = normalize(item, 'code-audit', id);
  if (existing) {
    existing.evidence.push(...next.evidence);
    existing.source.push('code-audit');
    if (!existing.trigger && next.trigger) existing.trigger = next.trigger;
    if (!existing.impact && next.impact) existing.impact = next.impact;
  } else {
    merged.set(id, next);
  }
}

for (const item of localFindings) {
  const id = localIdMap[item.id] ?? item.id;
  const next = normalize(item, 'local-baseline', id);
  const existing = merged.get(id);
  if (existing) {
    existing.evidence.push(...next.evidence);
    existing.source.push('local-baseline');
    if (!existing.trigger && next.trigger) existing.trigger = next.trigger;
    if (!existing.impact && next.impact) existing.impact = next.impact;
  } else {
    merged.set(id, next);
  }
}

for (const item of publicFindings) {
  const id = item.id;
  const next = normalize(item, 'public-audit', id);
  const existing = merged.get(id);
  if (existing) {
    existing.evidence.push(...next.evidence);
    existing.source.push('public-audit');
  } else {
    merged.set(id, next);
  }
}

for (const item of productionFindings) {
  const id = item.id;
  const next = normalize(item, 'production', id);
  const existing = merged.get(id);
  if (existing) {
    existing.evidence.push(...next.evidence);
    existing.source.push('production');
    if (!existing.trigger && next.trigger) existing.trigger = next.trigger;
    if (!existing.impact && next.impact) existing.impact = next.impact;
  } else {
    merged.set(id, next);
  }
}

const productionEvidence = {
  'LB-02': 'verification/prod-crosscheck-20261127/production-session/object-query.json',
  'P2-EMPTY-AGG': 'verification/prod-crosscheck-20261127/production-session/object-query.json',
  'P2-BOUND-422': 'verification/prod-crosscheck-20261127/production-session/object-query.json'
};
for (const [id, evidence] of Object.entries(productionEvidence)) {
  const item = merged.get(id);
  if (item && !item.evidence.includes(evidence)) item.evidence.push(evidence);
}

const order = [
  'PROD-01', 'PROD-02', 'PROD-03', 'PROD-04', 'PROD-05',
  'P1-01', 'P1-02', 'P1-03', 'P1-04', 'P1-05',
  'LB-02', 'PUB-01', 'LB-03',
  'P2-HEALTH', 'P2-KNOWLEDGE', 'P2-DSH-BODY', 'P2-OWN-SCOPE', 'P2-ASSET-COMPLETE',
  'P2-INVOCATION-AUDIT', 'P2-OWNER', 'P2-RETIRED-RUN', 'P2-SHARED-LOCK', 'P2-PUBLISH-AGAIN',
  'P2-EMPTY-AGG', 'P2-BOUND-422', 'P2-DEVLOGIN',
  'LB-04', 'LB-05', 'LB-06',
  'PUB-02', 'PUB-03', 'PUB-04', 'PUB-05', 'PUB-06', 'PUB-07', 'PUB-08', 'PUB-09', 'PUB-10', 'PUB-11', 'PUB-12',
  'P3-COOKIE', 'P3-VERIFY', 'P3-SERVICE-EDIT', 'P3-LINEAGE', 'P3-TOTALROWS', 'P3-LOGIN-ENUM'
];

const array = order.map((id) => merged.get(id)).filter(Boolean);
const unknown = [...merged.keys()].filter((id) => !order.includes(id));
if (unknown.length) throw new Error(`未排序的 finding: ${unknown.join(', ')}`);

const summary = {
  generatedAt: new Date().toISOString(),
  targetRevision: '0fbdaf69f455e48c19239d37bf51dcc15db4dbef',
  production: 'https://192.144.136.178',
  total: array.length,
  bySeverity: array.reduce((acc, item) => {
    acc[item.severity] = (acc[item.severity] ?? 0) + 1;
    return acc;
  }, {}),
  byId: array.map((item) => item.id)
};

writeFileSync(resolve(root, 'findings.json'), JSON.stringify({ summary, findings: array }, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(summary, null, 2));
console.log(`wrote ${array.length} findings`);
