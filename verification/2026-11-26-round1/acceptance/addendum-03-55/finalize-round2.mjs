import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const p = path.join(root, 'findings.json');
const j = JSON.parse(fs.readFileSync(p, 'utf8'));
const f = j.findings.find((x) => x.id === 'ACC-026');
if (!f) throw new Error('ACC-026 missing');
f.title = 'bound-object published 旧快照不可用而 draft 可读（已独立抽样确认）';
f.severity = 'P2';
f.blocking = false;
f.status = 'PARTIAL';
f.evidence = [
  'lead 证据 addendum-03-55/bound-draft-query.json：29 个旧对象类型中 draft 20 个 200、9 个 422 BOUND_VALUE_INVALID；published 查询全部 BOUND_SOURCE_UNAVAILABLE',
  '独立 probe-round2.json：object-poc-inventory draft 200/totalRows 633、object-poc-warehouse draft 200/totalRows 81；两者 published v23.1 均 422 BOUND_SOURCE_UNAVAILABLE；object-poc-material draft 仍 422 BOUND_VALUE_INVALID',
  '与 F2 的 /semantic-data-api/objects（total=135）是两条查询路径；该差异不影响 F2 PASS，但 published 旧快照与 draft 数据不一致需解释/修复',
];
f.expected = 'bound-object published 与 draft 在同一数据源上行为可解释；旧发布快照不可用时给出明确版本/来源原因。';
f.actual = 'draft 可读（抽样 633/81 行），published v23.1 对同对象返回 BOUND_SOURCE_UNAVAILABLE；9 个类型 draft 也因数值问题 422。旧 release snapshot 未携带当前 binding 是直接原因。';
f.repro = 'POST /metaontoos-platform/ontology-api/objects/query {request:{objectId:"object-poc-inventory",mode:"draft"}} → 200/633；同对象 mode=published&version=23.1 → 422 BOUND_SOURCE_UNAVAILABLE。';
f.suspected_files = ['backend/src/ontology/bound-data.ts', 'backend/src/ontology-kernel/platform-service.ts'];
j.generatedAt = '2026-11-26T03:36:00+08:00';
fs.writeFileSync(p, `${JSON.stringify(j, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ findings: j.findings.length, acc026: f.status, blocking: j.findings.filter((x) => x.blocking).map((x) => x.id) }, null, 2));
