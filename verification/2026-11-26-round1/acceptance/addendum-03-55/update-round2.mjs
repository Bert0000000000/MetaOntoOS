import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const coveragePath = path.join(root, 'coverage.json');
const findingsPath = path.join(root, 'findings.json');

const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const byId = Object.fromEntries(coverage.items.map((item) => [item.id, item]));

byId.A9.status = 'PARTIAL';
byId.A9.evidence = [
  'acceptance/addendum-03-55/object-facts.json + probe-round2.json：local-ontology@23.1 对象 total=135，均 object-poc-material；首条 source 含 datasetId/assetId/row/inputDigest/mappingRunId/planDigest',
  'mapping run 669e7554… committed：summary totalRows=135 validRows=135 createCount=135 issueCount=0；对象 source.mappingRunId 指向该 run',
  'frontend/packages/workbench/src/contracts/semantic-data.ts:2-5：source 契约无 batch 字段；只有 row、inputDigest、mappingRunId、planDigest → source/run 可追溯，batch 未证明',
];

byId.F2.status = 'PASS';
byId.F2.evidence = [
  'data-api/assets 列表：asset eab6c3…t.54mp5paZ（sheet 物料，sourceName 副本应用本体-生产齐套-poc适用(公开)(1).xlsx）rowCount=135 columnCount=14 status=active',
  'mapping run 669e7554…：check ready/0 issues；apply committed，receipt kind=materializeObjects；summary totalRows/validRows/createCount=135 issueCount=0；plan model local-ontology@23.1 digest ab894eb3… fields=14',
  'GET /semantic-data-api/objects?modelId=local-ontology&version=23.1 → 200 total=135，全部 object-poc-material；relations total=0；object detail/page2 均 200（范围仅此单类型，未覆盖关系/其他 33 类型）',
];

byId.F3.status = 'BLOCKED';
byId.F3.evidence = [
  'GET /data-api/services → itemCount=1（d25a8606… published rev1），source kind=asset 9cf9aed8…，不是 F1 版本事实/F2 物化对象',
  '即便 F2 已物化 135 个 object-poc-material，该数据服务仍只对 raw asset 行做 limit/filter（invoke 3 行），不能按 v23.1 查询事实',
  '字段级权限正反例仍因单一管理员不可构造；契约只有 limit（无 page/pageSize）',
];

coverage.summary = { total: 53, pass: 23, partial: 22, blocked: 8, fail: 0 };
coverage.generatedAt = '2026-11-26T03:31:00+08:00';
coverage.note = `${coverage.note || ''} Round2：F2 单类型物化闭环转 PASS；A9 source/run 可追溯转 PARTIAL（batch 缺失）；F3 仍 BLOCKED（服务 source 为 raw asset）。`;
fs.writeFileSync(coveragePath, `${JSON.stringify(coverage, null, 2)}\n`, 'utf8');

const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
const finding = (id) => findings.findings.find((item) => item.id === id);

const acc001 = finding('ACC-001');
acc001.title = '数据服务 source 仍是 raw asset，F3 按本体版本查询事实不可验收';
acc001.severity = 'P1';
acc001.blocking = true;
acc001.status = 'BLOCKED';
acc001.evidence = [
  'GET /metaontoos-platform/data-api/services → itemCount=1；service d25a8606-717d-4b94-8cbc-09cd178eaf8f published rev1，source kind=asset 9cf9aed8…',
  'invoke limit=10 → 200/3 行；未批准 consumer → 403 CONSUMER_NOT_APPROVED；未知列 → 422 SERVICE_UNKNOWN_COLUMN；limit 9999 → 422；未知服务 → 404',
  'acceptance/addendum-03-55/probe-round2.json：F2 已物化 135 个 object-poc-material，但数据服务仍只读取 raw asset 行',
  'F3 字段权限正反例因单一管理员不可构造；服务契约仅 limit（无 page/pageSize）',
];
acc001.expected = '已发布数据服务能按 F1 本体版本查询 F2 物化事实，并验证字段权限、分页边界。';
acc001.actual = '演示服务可发布/授权/调用（C7/C8 PARTIAL），但 source 为 raw asset 9cf9aed8…，不查询 v23.1 物化对象；F3 仍不成立。';
acc001.repro = 'GET /metaontoos-platform/data-api/services；invoke service d25a8606…；对照 /semantic-data-api/objects?modelId=local-ontology&version=23.1 total=135。';
acc001.blocking_reason = 'F3 是跨中心核心链路，当前没有以 F1 版本事实/F2 物化对象为 source 的数据服务；需切换服务 source 后重新验收。';

const acc003 = finding('ACC-003');
acc003.title = '事实已物化单类型（F2 PASS），多类型/关系/批次追溯未闭环';
acc003.severity = 'P1';
acc003.blocking = false;
acc003.status = 'PARTIAL';
acc003.evidence = [
  'acceptance/addendum-03-55/object-facts.json + probe-round2.json：mapping run 669e7554… committed receipt materializeObjects；summary totalRows/validRows/createCount=135 issueCount=0；objects?modelId=local-ontology&version=23.1 → 200 total=135',
  '来源 asset eab6c3…t.54mp5paZ（物料，135 行 14 列，sourceName 副本应用本体-生产齐套-poc适用(公开)(1).xlsx）与 mapping plan model v23.1 digest ab894eb3… fields=14 一致',
  '范围仅 object-poc-material 单类型；relations total=0；其他 33 类型无实例；source 契约无 batch 字段（A9 PARTIAL）',
];
acc003.expected = '来源登记→映射→同步后，F1 发布版本下可见可查询的对象/关系实例及来源证据。';
acc003.actual = 'F2 单类型链路闭环：登记 asset 135 行→mapping 计划 v23.1 14 字段→committed 物化 135→对象查询可读；多类型、关系、批次追溯仍缺。';
acc003.repro = 'GET /metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1（total=135）；GET /relations（total=0）；对照 mapping run 669e7554…';
acc003.blocking_reason = '非阻断：F2 已单类型闭环；A9 batch 与多类型/关系覆盖仍待补。';

const p2 = {
  id: 'ACC-026',
  title: 'bound-object 旧发布快照查询与 draft 数据不一致（lead 观察，独立未复现）',
  severity: 'P2',
  blocking: false,
  status: 'UNVERIFIED',
  evidence: [
    'lead 观察：bound-object published 查询对旧发布快照返回 BOUND_SOURCE_UNAVAILABLE，draft 查询有数据',
    '独立 probe-round2.json：对物化 src_* 对象的 publishedV231/publishedNoVersion/draft 均 422 BOUND_SOURCE_UNAVAILABLE；不能复现“draft 有数据”',
    'backend/src/ontology/bound-data.ts:63-68 要求 published release 且对象存在于 working model；:161 仅在扫描时给 BOUND_OBJECT_UNBOUND',
  ],
  expected: 'bound-object published 与 draft 在同一数据源上行为可解释，旧发布快照不可用时给出明确版本/来源原因。',
  actual: 'lead 观察到 published 不可用而 draft 有数据；本轮物化对象探针无法复现，需用 lead 的具体 objectId/version 单独定位。',
  repro: '用 lead 的 bound-object objectId 分别查询 mode=published&version=<old> 与 mode=draft，比较响应与来源。',
  suspected_files: ['backend/src/ontology/bound-data.ts', 'backend/src/ontology-kernel/platform-service.ts'],
};
if (!finding('ACC-026')) findings.findings.push(p2);
findings.generatedAt = '2026-11-26T03:31:00+08:00';
fs.writeFileSync(findingsPath, `${JSON.stringify(findings, null, 2)}\n`, 'utf8');

console.log(JSON.stringify({
  coverage: coverage.summary,
  findings: findings.findings.length,
  blocking: findings.findings.filter((item) => item.blocking).map((item) => item.id),
}, null, 2));
