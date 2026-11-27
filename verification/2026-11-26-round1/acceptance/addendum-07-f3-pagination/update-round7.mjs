import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const acceptance = join(dir, '..');
const runtime = '4da5141bae97c5b1bf7d60d43af90befee9d9821';
const head = 'c55f7cfef95eed01b1a2635370926674d564e271';
const now = '2026-11-26T06:20:00+08:00';

const coveragePath = join(acceptance, 'coverage.json');
const coverage = JSON.parse(readFileSync(coveragePath, 'utf8'));
coverage.summary = { total: 53, pass: 26, partial: 24, blocked: 3, fail: 0 };
coverage.runtimeRevision = runtime;
coverage.commit = head;
coverage.updatedAt = now;
coverage.note = 'Round5 F3 分页独立复签（addendum-07）：F3/C7 PASS，ACC-001 关闭；C5/C6/D4 仍 BLOCKED。';
const items = coverage.items ?? [];
for (const item of items) {
  if (item.id === 'C7') {
    item.status = 'PASS';
    item.evidence = [
      'addendum-07-f3-pagination/result.json（运行态 4da5141b，consumer acceptance-round7）：page1/page2 各 2 行不重叠，total=135,totalPages=68；pageSize=20 连续 7 页 135 行/135 唯一；page68 最后 1 行；page69 → 422 SERVICE_PAGE_OUT_OF_RANGE；pageSize=21/1000 → 422 SERVICE_PAGE_SIZE_EXCEEDED；limit+page 与 limit+pageSize → 422 INVALID_DATA_SERVICE；pageOnly 20 行、pageSizeOnly 2 行、filtered page1/page2 total=4、guards 均 422、replay 冻结分页。',
      'backend/src/data/service.ts + repository.ts：limit 与 page/pageSize 任一混用 422；显式 pageSize>service.maxRows 422；page 越界 422；offset+pageSize 超过 1000 行扫描窗 422。',
      'backend/tests/service-catalog.test.ts 7/7；workbench 726/726；quality gate 25/25。',
    ];
  }
  if (item.id === 'F3') {
    item.status = 'PASS';
    item.evidence = [
      'addendum-07-f3-pagination/result.json：语义服务 32ce328b… source {kind:semantic,modelVersion:23.1,typeId:object-poc-material}，invoke 2 行，evidence digest 03f90059…；分页 page1/page2 不重不漏、135 行全量扫描、越界/超限/limit 混用均 422；缺模型 404、numeric version 422。',
      'platform-service.ts:140-190 逐属性 object:read 授权 + platform-authority.ts:26 hiddenFields；ontology-kernel-platform-service.test.ts:75-83 使用真实 platformAuthorizer + hiddenFields=[secret] 断言隐藏列省略。',
      'contracts/data.ts + DataServiceCatalogPanel：语义来源固定 modelVersion/typeId，分页 page/pageSize 与 limit 互斥；UI 首轮 post-fix 复跑显示“第 1/14 页 · 共 135 行”。运行态第二身份掩码正反例仍无法构造，保留为 C8 PARTIAL。',
    ];
  }
  if (item.id === 'C8') {
    item.evidence = [
      'data-service/probe-service-independent.json：未批准 consumer → 403 CONSUMER_NOT_APPROVED；未知列 → 422 SERVICE_UNKNOWN_COLUMN。',
      'platform-authority.ts:16-31 + ontology-kernel-platform-service.test.ts:75-83：真实 platformAuthorizer + hiddenFields=[secret]，隐藏列从语义表省略。',
      '运行态单管理员，字段掩码正反例/对象拒绝仍未构造；非输出列过滤预言机缺口保留 ACC-023；本轮分页复签不改变该缺口。',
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
const acc001 = byId('ACC-001');
if (acc001) {
  acc001.title = 'F3 语义数据服务与分页契约已闭环';
  acc001.severity = 'P2';
  acc001.blocking = false;
  acc001.status = 'PASS';
  acc001.evidence = [
    'addendum-07-f3-pagination/result.json（运行态 4da5141b，consumer acceptance-round7）：语义 source 调用 200/2 行，evidence digest 03f90059…；page1/page2 不重不漏，pageSize=20 扫描 135 行/135 唯一，page68 最后 1 行，page69 422，pageSize=21/1000 422，limit+page/limit+pageSize 422，replay 冻结分页。',
    'backend/src/data/service.ts + repository.ts：limit 与 page/pageSize 任一混用 422；显式 pageSize>service.maxRows → SERVICE_PAGE_SIZE_EXCEEDED；page 越界 → SERVICE_PAGE_OUT_OF_RANGE。',
    'platform-service.ts:140-190 + platform-authority.ts:26 + ontology-kernel-platform-service.test.ts:75-83：字段级授权与隐藏列单测；service-catalog 7/7、workbench 726/726、gate 25/25、backend typecheck 0。',
  ];
  acc001.actual = '语义 source 已发布并可调用；分页 page/pageSize 返回不重不漏、全量 135 行可扫描、越界/超限/limit 混用均 422；字段权限有代码与真实 authorizer 单测证据。运行态第二身份掩码正反例仍缺，保留在 C8 PARTIAL，不阻断 F3。';
  acc001.resolution = '§17：0ff7ce34 + 4da5141b 独立复签通过；F3/C7 转 PASS，ACC-001 关闭为非阻断。';
  acc001.resolvedAt = now;
  acc001.blocking_reason = '无：F3/C7 已于 §17 独立复签 PASS。';
}
const acc002 = byId('ACC-002');
if (acc002) {
  acc002.blocking_reason = '非阻断：原执行策略阻断已解除；F3 已于 §17 独立复签 PASS；残余 D1 authoring、D2 补偿、F4 AI 版本一致性为覆盖缺口，按 PARTIAL 处理。';
}
const acc004 = byId('ACC-004');
if (acc004) {
  acc004.blocking_reason = '无：专用库验收已通过；F3 于 §17 独立复签 PASS；ACC-002 仍 PARTIAL/非阻断。';
}
if (!byId('ACC-029')) {
  findings.push({
    id: 'ACC-029',
    title: '语义数据服务在 >1000 对象且带过滤时 total 可能低估（P2 边界）',
    severity: 'P2',
    blocking: false,
    status: 'PARTIAL',
    evidence: [
      'backend/src/ontology-kernel/platform-service.ts:140-190 semanticTable 固定 listEntityIds(offset:0,limit) 扫描最多 1000 行；repository.ts semantic run 在过滤时使用 filtered.length 作为 total。',
      '当前验收服务只有 135 个 object-poc-material，未触发 >1000 场景；无法在现有数据上运行态复现。',
    ],
    expected: '超过 1000 行时返回 422（或游标分页），不能静默低估 total。',
    actual: '≤1000 行数据分页正确；>1000 行且带 filter 时 total 可能为过滤后长度而非真实总数，未运行态验证。',
    repro: '需要 >1000 个匹配对象的语义服务；调用带 filter 的 page1 并比较 total 与全量扫描数。',
    suspected_files: ['backend/src/ontology-kernel/platform-service.ts', 'backend/src/data/repository.ts'],
    blocking_reason: '非阻断 P2 边界，当前 135 对象数据集不可复现。',
  });
}
writeFileSync(findingsPath, `${JSON.stringify(findingsDoc, null, 2)}\n`, 'utf8');

const reportPath = join(acceptance, 'report.md');
let report = readFileSync(reportPath, 'utf8');
const lines = report.split('\n');
const missing = [];
const replacePrefix = (prefix, next) => {
  const index = lines.findIndex((line) => line.startsWith(prefix));
  if (index < 0) {
    missing.push(prefix);
    return;
  }
  lines[index] = next;
};

replacePrefix('**一句话结论：', '**一句话结论：本轮审计修复与 Round5 F3 补丁均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务与分页契约均已独立复核；F3/C7 在 `4da5141b` 运行态复签为 PASS，ACC-001 关闭为非阻断；A–G 仍有 24 项 PARTIAL、3 项 BLOCKED（C5/C6/D4），无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
replacePrefix('| PASS |', '| PASS | 26 |');
replacePrefix('| PARTIAL |', '| PARTIAL | 24 |');
replacePrefix('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。数据服务 Addendum（§10）把 C7/C8 从 BLOCKED 降为 PARTIAL；Round2 Addendum（§12）把 F2 升为 PASS、A9 升为 PARTIAL、ACC-003 收窄为非阻断；Addendum 04-13（§13）把 G2/ACC-004 转为 PASS；Addendum 05（§14）把 D1/D2/F4 转 PARTIAL、ACC-002 降为非阻断；Addendum 06（§15）把 F3 从 BLOCKED 收窄为 PARTIAL；Addendum 07（§17）完成分页契约独立复签，F3/C7 转 PASS、ACC-001 关闭为非阻断；总体验收仍为不通过（C5/C6/D4 BLOCKED）。');
replacePrefix('- `通过` 要求', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 26 PASS / 24 PARTIAL / 3 BLOCKED，C5/C6/D4 仍无法判定通过，不满足。');
replacePrefix('- `有条件通过` 仅允许', '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 C5/C6/D4 是未验证的 BLOCKED，不是外部 Billing 或已登记低风险 P2，故不满足。');
replacePrefix('- `不通过` 的核心事实', '- `不通过` 的核心事实：F3/C7/ACC-001 已由 §17 独立复签闭环；但 C5（质量规则字段定位）、C6（运算可复现）、D4（AI 异常/密钥/出网）仍为 BLOCKED，按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。');
replacePrefix('| C7 数据服务分页/上限/越界 422 |', '| C7 数据服务分页/上限/越界 422 | PASS | §17 独立探针（`4da5141b`）：page1/page2 各 2 行不重不漏；pageSize=20 连续 7 页 135 行/135 唯一；page68 最后 1 行；page69 422 `SERVICE_PAGE_OUT_OF_RANGE`；pageSize=21/1000 422 `SERVICE_PAGE_SIZE_EXCEEDED`；limit+page/limit+pageSize 422；pageOnly/pageSizeOnly/filtered/guards/replay 均符合 |');
replacePrefix('| F3 数据服务按版本查询事实+权限+分页 |', '| F3 数据服务按版本查询事实+权限+分页 | PASS | §15/§17：语义服务 `32ce328b…` source `{kind:semantic, modelVersion:23.1, typeId:object-poc-material}`；invoke 2 行，evidence digest `03f90059…`；分页契约独立复签 PASS（见 C7）；字段级 `platformAuthorizer` + hiddenFields 单测（`ontology-kernel-platform-service.test.ts:75-83`）；运行态第二身份掩码缺口保留在 C8 PARTIAL |');
replacePrefix('| ACC-001 ', '| ACC-001 F3 语义数据服务与分页契约 | F3/C7 | P2（PASS，非阻断） | §17 独立复签：语义 source/evidence/负例通过；分页 page/pageSize、pageSize>maxRows、limit+page/pageSize、越界/replay 均符合；原 raw asset 与 limit-only 两个阻断解除 |');
replacePrefix('> 当前实际阻断为', '> 当前 **无 blocking findings**。C5/C6/D4 三项仍为 BLOCKED（未验证，不等于代码失败），它们使总体验收不能判“通过”；ACC-002 仍 PARTIAL/非阻断（D1/D2/F4 残余 authoring/补偿/AI 版本一致性）；ACC-003 仍 PARTIAL/非阻断（单类型 F2）。');
replacePrefix('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **26 PASS / 24 PARTIAL / 3 BLOCKED（C5/C6/D4）/ 0 FAIL**；无 blocking finding；F3/C7 与 ACC-001 已于 §17 独立复签 PASS。C5/C6/D4 仍为 BLOCKED，故不满足“所有 P0/P1 通过”。D1/D2/F4 仍 PARTIAL（应用 authoring、补偿、AI 版本一致性未覆盖）；F5 缺 data-service 消费者与旧版本过渡演练；C8 的第二身份运行态掩码仍缺。');
replacePrefix('- **是否满足“有条件通过”：否。**', '- **是否满足“有条件通过”：否。** 当前没有 external Billing 之外的“已登记低风险 P2”作为唯一残留；C5/C6/D4 是未验证的 BLOCKED，不能按低风险 P2 处理。');
replacePrefix('- **建议：** 不要把本轮修复的 PASS 写成', '- **建议：** 不要把本轮修复的 PASS 写成“全链路验收通过”；合并前至少补 C5/C6/D4 的环境/数据，并把 C8 第二身份掩码、F5 旧版本消费者过渡、G7 issue→fix 映射列为后续门槛。F3/C7/ACC-001 已关闭，可作为 PR #76 的更新依据。');
const sourceIndex = lines.findIndex((line) => line.startsWith('- 源报告副本：'));
if (sourceIndex >= 0 && !lines.some((line) => line.includes('addendum-07-f3-pagination/report.md'))) {
  lines.splice(sourceIndex, 0, '- Round5 F3 分页独立复签：`addendum-07-f3-pagination/report.md`、`probe-pagination-independent.mjs`、`result.json`、`ui-pagination-*.png`、`logs/pagination-probe-4da5141b*.log`、`logs/backend-service-catalog-4da5141b.log`、`logs/workbench-all-4da5141b.log`、`logs/backend-typecheck-4da5141b.log`、`logs/quality-gate-4da5141b.log`');
}
report = lines.join('\n');
if (!report.includes('## 17. Addendum')) {
  report += readFileSync(join(dir, 'section-17.md'), 'utf8');
}
writeFileSync(reportPath, report, 'utf8');

console.log(JSON.stringify({ missing, coverage: coverage.summary, findings: findings.length, blocking: findings.filter((entry) => entry.blocking).map((entry) => entry.id), reportLines: report.split('\n').length }, null, 2));
