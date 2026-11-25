import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const acceptance = join(dir, '..');
const runtime = '4da5141bae97c5b1bf7d60d43af90befee9d9821';
const head = 'c55f7cfef95eed01b1a2635370926674d564e271';
const now = '2026-11-26T06:45:00+08:00';

const coveragePath = join(acceptance, 'coverage.json');
const coverage = JSON.parse(readFileSync(coveragePath, 'utf8'));
coverage.summary = { total: 53, pass: 27, partial: 24, blocked: 2, fail: 0 };
coverage.runtimeRevision = runtime;
coverage.commit = head;
coverage.headRevision = head;
coverage.generatedAt = now;
coverage.updatedAt = now;
coverage.note = 'Round5 C6 独立复签（addendum-08）：C6/ACC-007 PASS；当前 BLOCKED 仅 C5、D4。';
for (const item of coverage.items ?? []) {
  if (item.id === 'C6') {
    item.status = 'PASS';
    item.evidence = [
      'acceptance/c6-compute/result.json + independent-runs.json（运行态 4da5141b）：定义 c9d0a542… rev2/digest a88c0ee9…；requestId a/b 两次独立运行均为 rev1/digest 9bfa31c3…、输出 sha256 c7a31c…、3 行；同一 requestId 重放返回 run1 id 63e55b2b…；定义更新后 run1/run2 仍钉 rev1，run3 钉 rev2、输出 d00529…。',
      'backend/src/data/repository.ts:653-701：request_digest 幂等；证据写 definition.revision/digest、definitionSnapshot、output.sha256/storageKey；新 requestId 才新建运行。',
      'backend/src/data/domain.ts:12-15 + file-store.ts:18,23：资产 id 为 64 位内容摘要 + 类型/sheet 的内容寻址标识，sources[].id 隐式钉住输入内容版本；未单列 sourceRevision（ACC-030 P3）。',
    ];
  }
}
writeFileSync(coveragePath, `${JSON.stringify(coverage, null, 2)}\n`, 'utf8');

const findingsPath = join(acceptance, 'findings.json');
const findingsDoc = JSON.parse(readFileSync(findingsPath, 'utf8'));
findingsDoc.generatedAt = now;
findingsDoc.commit = head;
findingsDoc.runtimeRevision = runtime;
const findings = findingsDoc.findings ?? [];
const byId = (id) => findings.find((entry) => entry.id === id);
const acc007 = byId('ACC-007');
if (acc007) {
  acc007.title = 'C6 运算可复现/版本感知已闭环（ACC-007 关闭）';
  acc007.severity = 'P3';
  acc007.blocking = false;
  acc007.status = 'PASS';
  acc007.evidence = [
    'c6-compute/result.json + independent-runs.json：定义 c9d0a542… rev1→rev2；两次独立 requestId 输出 sha256 均为 c7a31c…（3 行）；同一 requestId 重放同一 run id 63e55b2b…；run1/run2 钉 rev1/digest 9bfa31c3…，run3 钉 rev2/digest a88c0ee9…。',
    'backend/src/data/repository.ts:653-701：request_digest 幂等、definition revision/digest + definitionSnapshot 写入证据、output sha256 冻结；新 requestId 才新建运行。',
    '独立读取 /compute/runs 补到 result.json 未内嵌的 run2（5859200c…），避免只采信 verdict=true。',
  ];
  acc007.expected = '同一计算定义的派生结果可复现；定义版本变化后旧运行保留旧版本证据，不冒充最新。';
  acc007.actual = '同一启用定义两次独立运行输出 sha256/行数一致；同一 requestId 重放同一运行；定义 rev1→rev2 后 run1/run2 仍钉 rev1/digest，run3 钉 rev2/digest。';
  acc007.repro = 'GET /data-api/compute/definitions 与 /compute/runs?definitionId=…；比较 run1/run2 output.sha256、replay id、run1/run3 evidence.definition。';
  acc007.resolution = '§18：C6/ACC-007 独立复签 PASS；源资产 id 内容寻址已隐式钉版本，显式 sourceRevision 字段留作 ACC-030 P3。';
  acc007.resolvedAt = now;
  acc007.blocking_reason = '无：C6 已独立复签 PASS。';
}
if (!byId('ACC-030')) {
  findings.push({
    id: 'ACC-030',
    title: '计算运行证据未单列 sourceRevision/sourceDigest（P3 可观测性）',
    severity: 'P3',
    blocking: false,
    status: 'PARTIAL',
    evidence: [
      'c6-compute/independent-runs.json：sources 仅有 kind/id/name/rowCount/columnCount；无 assetRevision/sourceDigest。',
      'backend/src/data/domain.ts:12-15 + file-store.ts:18,23：资产 id 是内容寻址的 64 位摘要 + 类型/sheet；source id 变化即内容变化。',
      '未做源资产内容变更写演练；当前 3 条运行 source id 相同。',
    ],
    expected: '运行证据显式记录 source revision/digest，便于审计直接读取。',
    actual: 'source id 内容寻址可隐式钉版本，但运行证据没有独立的 sourceRevision/sourceDigest 字段。',
    repro: '读取任一 compute run evidence.sources；检查是否含 revision/digest。',
    suspected_files: ['backend/src/data/repository.ts', 'frontend/packages/workbench/src/contracts/data.ts'],
    blocking_reason: '非阻断 P3 可观测性；不影响 C6 PASS。',
  });
}
writeFileSync(findingsPath, `${JSON.stringify(findingsDoc, null, 2)}\n`, 'utf8');

const reportPath = join(acceptance, 'report.md');
let report = readFileSync(reportPath, 'utf8');
const lines = report.split('\n');
const missing = [];
const replacePrefix = (prefix, next) => {
  const index = lines.findIndex((line) => line.startsWith(prefix));
  if (index < 0) { missing.push(prefix); return; }
  lines[index] = next;
};

replacePrefix('**一句话结论：', '**一句话结论：本轮审计修复、Round5 F3 补丁与 C6 运算证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现与版本感知均已独立复核；F3/C7、ACC-001、C6/ACC-007 关闭为非阻断；A–G 仍有 24 项 PARTIAL、2 项 BLOCKED（C5/D4），无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
replacePrefix('| PASS |', '| PASS | 27 |');
replacePrefix('| PARTIAL |', '| PARTIAL | 24 |');
replacePrefix('| BLOCKED |', '| BLOCKED | 2 |');
replacePrefix('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07（§17）完成 F3/C7 分页契约独立复签，F3/C7 转 PASS、ACC-001 关闭；Addendum 08（§18）完成 C6 运算可复现/版本感知独立复签，C6/ACC-007 转 PASS；总体验收仍为不通过（C5/D4 BLOCKED）。');
replacePrefix('- `通过` 要求', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 27 PASS / 24 PARTIAL / 2 BLOCKED，C5/D4 仍无法判定通过，不满足。');
replacePrefix('- `有条件通过` 仅允许', '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 C5/D4 是未验证的 BLOCKED，不是外部 Billing 或已登记低风险 P2，故不满足。');
replacePrefix('- `不通过` 的核心事实', '- `不通过` 的核心事实：F3/C7/ACC-001、C6/ACC-007 已分别由 §17/§18 独立复签闭环；但 C5（质量规则字段定位）、D4（AI 异常/密钥/出网）仍为 BLOCKED，按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。');
replacePrefix('| C6 运算可复现 + 版本感知 |', '| C6 运算可复现 + 版本感知 | PASS | §18 独立复签（`4da5141b`）：定义 `c9d0a542…` rev1→rev2；requestId a/b 两次独立运行输出 sha256 均为 `c7a31c…`（3 行）；同一 requestId 重放同一 run id `63e55b2b…`；run1/run2 钉 rev1/digest `9bfa31c3…`，run3 钉 rev2/digest `a88c0ee9…`；旧运行未被覆盖。 |');
replacePrefix('> 当前 **无 blocking findings**。', '> 当前 **无 blocking findings**。C5/D4 两项仍为 BLOCKED（未验证，不等于代码失败），它们使总体验收不能判“通过”；ACC-002 仍 PARTIAL/非阻断（D1/D2/F4 残余 authoring/补偿/AI 版本一致性）；ACC-003 仍 PARTIAL/非阻断（单类型 F2）；C6 已由 §18 转 PASS，不再是阻断。');
replacePrefix('| ACC-007 C6 |', '| ACC-007 C6 | §18 复核：两次独立运行同输出、同 requestId 重放同运行；定义 rev1→rev2 后旧运行钉 rev1，新运行钉 rev2 | 关闭；保留 ACC-030：运行证据未单列 sourceRevision（P3 可观测性） |');
replacePrefix('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **27 PASS / 24 PARTIAL / 2 BLOCKED（C5/D4）/ 0 FAIL**；无 blocking finding；F3/C7、ACC-001、C6/ACC-007 已分别于 §17/§18 独立复签 PASS。C5/D4 仍为 BLOCKED，故不满足“所有 P0/P1 通过”。D1/D2/F4 仍 PARTIAL（应用 authoring、补偿、AI 版本一致性未覆盖）；F5 缺 data-service 消费者与旧版本过渡演练；C8 的第二身份运行态掩码仍缺。');
replacePrefix('- **是否满足“有条件通过”：否。**', '- **是否满足“有条件通过”：否。** 当前没有 external Billing 之外的“已登记低风险 P2”作为唯一残留；C5/D4 是未验证的 BLOCKED，不能按低风险 P2 处理。');
replacePrefix('- **建议：** 不要把本轮修复的 PASS 写成', '- **建议：** 不要把本轮修复的 PASS 写成“全链路验收通过”；合并前至少补 C5/D4 的环境/数据，并把 C8 第二身份掩码、F5 旧版本消费者过渡、G7 issue→fix 映射列为后续门槛。F3/C7/ACC-001 与 C6/ACC-007 已关闭，可作为 PR #76 的更新依据。');
replacePrefix('- C5/C6/D4 仍 BLOCKED；总体验收因此仍为“不通过”', '- C5/C6/D4 仍 BLOCKED（§17 当时）；§18 后 C6 已独立复签 PASS，当前仍阻断 C5/D4；总体验收因此仍为“不通过”，但本轮 F3/C7 修复本身独立复核通过，可作为 PR #76 的更新依据。');
const sourceIndex = lines.findIndex((line) => line.startsWith('- 源报告副本：'));
if (sourceIndex >= 0 && !lines.some((line) => line.includes('addendum-08-c6-compute/report.md'))) {
  lines.splice(sourceIndex, 0, '- Round5 C6 独立复签：`addendum-08-c6-compute/report.md`、`addendum-08-c6-compute/section-18.md`、`c6-compute/result.json`、`c6-compute/independent-runs.json`、`c6-compute/verify-c6-independent.mjs`、`tools/probe-c6-compute.mjs`');
}
report = lines.join('\n');
if (!report.includes('## 18. Addendum')) {
  report += readFileSync(join(dir, 'section-18.md'), 'utf8');
}
writeFileSync(reportPath, report, 'utf8');

console.log(JSON.stringify({ missing, coverage: coverage.summary, findings: findings.length, blocking: findings.filter((entry) => entry.blocking).map((entry) => entry.id), reportLines: report.split('\n').length }, null, 2));
