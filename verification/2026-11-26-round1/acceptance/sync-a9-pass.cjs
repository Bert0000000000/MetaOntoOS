const fs = require('fs');
const path = require('path');
const root = __dirname;
const reportPath = path.join(root, 'report.md');
let lines = fs.readFileSync(reportPath, 'utf8').split(/\r?\n/);
const head = '2e72fad093cf765c2546a0afbc98b437e5f9dcaa';

function replaceLine(prefix, next) {
  const i = lines.findIndex(line => line.startsWith(prefix));
  if (i < 0) throw new Error('missing line: ' + prefix);
  lines[i] = next;
}
function replaceContains(needle, next) {
  const i = lines.findIndex(line => line.includes(needle));
  if (i < 0) throw new Error('missing needle: ' + needle);
  lines[i] = next;
}

replaceLine('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `' + head + '`（A9 批次身份 `2e72fad0`）。运行态与 HEAD 一致；验收期间只写 acceptance/，未改产品代码。');
replaceLine('- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；', '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=currentRevision=' + head + '`。A9 批次探针 5/5 通过；B6 证据的 v25→v30 结果保留为历史。');

replaceContains('**一句话结论：', '**一句话结论：本轮审计修复与 Round5/6/7 补丁均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时、A11 对象级授权、C8 字段掩码/对象拒绝/路径逐节点授权、A9 来源/批次/运行追溯、A1 草稿持久化、F1 建模发布链路、G7 issue 状态映射、G6 仓库卫生、C 组 PG 成功链、B6 dsh 回滚均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22、C8 于 §33、A9 于 §34、A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31、A11 于 §32 转 PASS。当前 A–G 为 47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');

replaceLine('| PASS |', '| PASS | 47 |');
replaceLine('| PARTIAL |', '| PARTIAL | 6 |');

replaceContains('A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31、A11 于 §32、C8 于 §33 升 PASS', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31、A11 于 §32、C8 于 §33、A9 于 §34 升 PASS；F5 仍 PARTIAL；当前 47 PASS / 6 PARTIAL / 0 BLOCKED。');
replaceContains('当前 46 PASS / 7 PARTIAL / 0 BLOCKED，A9/D1/D2/D3/D4/F4/F5', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 47 PASS / 6 PARTIAL / 0 BLOCKED，D1/D2/D3/D4/F4/F5 等 6 项 PARTIAL 均未达到“通过”，不满足。');

replaceLine('| A9 身份/来源绑定可追溯 |', '| A9 身份/来源绑定可追溯 | PASS | §34：运行态 5/5 对象 `source.batchId=55fab8ca…`，`mappingRunId=669e7554…`、`planDigest/inputDigest` 一致；旧对象由三字段确定性派生，新批次写入 `source.batchId` 并在 `source-import.ts` 校验；独立 harness 读回 `b×32`、错批 `INVALID_SOURCE`；`data-mapping-kernel.test.ts` 3/3。 |');

replaceContains('**46 PASS / 7 PARTIAL / 0 BLOCKED / 0 FAIL**', '- **A–G 全链路验收：不通过。** **47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4、C8（§33）、A9（§34）、A1/F1、G7、G6、C1/C2/C3/C4/C10/F6、B6、A11 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；剩余 PARTIAL 为 D1/D2/D3/D4/F4/F5；总体验收仍不通过。');

const idx = lines.findIndex(line => line.startsWith('- C8 路径逐节点复核：'));
if (idx < 0) throw new Error('missing evidence index');
lines.splice(idx + 1, 0, '- A9 批次追溯复核：`addendum-23-a9-batch/report.md`、`addendum-23-a9-batch/section-34.md`、`a9-batch/result.json`、`a9-batch/verify-batch-persist.log`；§34。');

lines.push('');
lines.push(fs.readFileSync(path.join(root, 'addendum-23-a9-batch', 'section-34.md'), 'utf8').trim());
fs.writeFileSync(reportPath, lines.join('\n') + '\n');

const coveragePath = path.join(root, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const a9 = coverage.items.find(item => item.id === 'A9');
if (!a9) throw new Error('missing A9');
a9.status = 'PASS';
a9.evidence = [
  '§34 独立重跑 tools/probe-a9-batch.mjs（2026-11-26T04:47:29Z）：5/5 对象 source.batchId=55fab8ca9001f0e249ef253602c0aba4，mappingRunId=669e7554…、planDigest=771616c8…、inputDigest=e8563519… 一致。',
  '产品实现：validation.ts sourceBatchId 由 mappingRunId+planDigest+inputDigest 派生 32 位；data-mapping/service.ts 新批次写入 source.batchId；source-import.ts 校验显式批次内每个对象 batchId 一致，否则 INVALID_SOURCE；service.ts 对旧对象按同公式派生，不改写历史。',
  '新批次持久化独立 harness a9-batch/verify-batch-persist.ts：EXIT 0，显式 b×32 → committed，落库对象读回 source.batchId=b×32、mappingRunId=batch-run；错批 c×32 → INVALID_SOURCE 且未落库。日志 verify-batch-persist.log。',
  'data-mapping-kernel.test.ts 独立重跑 3/3 pass（旧对象派生 32 位 batchId、显式 batch 提交、错批拒绝）。',
];
coverage.summary = { total: 53, pass: 47, partial: 6, blocked: 0, fail: 0 };
coverage.commit = head;
coverage.headRevision = head;
coverage.runtimeRevision = head;
coverage.generatedAt = new Date().toISOString();
coverage.updatedAt = coverage.generatedAt;
if (coverage.runtime) coverage.runtime.revision = head;
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n');

const findingsPath = path.join(root, 'findings.json');
const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
const acc005 = findings.findings.find(item => item.id === 'ACC-005');
if (!acc005) throw new Error('missing ACC-005');
acc005.title = 'A9 已闭环：旧对象稳定派生 batchId，新批次持久化并校验';
acc005.status = 'PASS';
acc005.blocking = false;
acc005.blocking_reason = '';
acc005.resolution = '2e72fad0 增加 source.batchId；旧对象由 mappingRunId/planDigest/inputDigest 稳定派生，新批次写入并校验；运行态 5/5、独立 harness、3/3 单测通过。';
acc005.evidence = [
  '§34 运行态 probe-a9-batch.mjs：5/5 对象 batchId=55fab8ca…，mappingRunId=669e7554…，planDigest/inputDigest 一致。',
  '独立 harness verify-batch-persist.ts：显式 batch 持久化读回 b×32；错批 INVALID_SOURCE 且未落库。',
  'data-mapping-kernel.test.ts 3/3 pass；data-mapping/service.ts 写入 batchId，source-import.ts 校验一致。'
];
const acc003 = findings.findings.find(item => item.id === 'ACC-003');
if (acc003) {
  acc003.title = '事实已物化单类型（F2 PASS）；多类型/关系覆盖未闭环（批次追溯已由 A9 关闭）';
  acc003.evidence = [
    'F2：asset 135 行 → mapping run 669e7554 committed 135/135 → objects total=135（均 object-poc-material）。',
    'A9 §34：5/5 对象 batchId 派生一致，新批次持久化；批次缺口关闭。',
    '剩余：其他 33 类型 0 对象、relations=0，多类型/关系映射未验证。'
  ];
}
findings.commit = head;
findings.runtimeRevision = head;
findings.generatedAt = new Date().toISOString();
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n');

console.log('synced', { reportLines: lines.length, summary: coverage.summary, findings: findings.findings.length, acc005: acc005.status });
