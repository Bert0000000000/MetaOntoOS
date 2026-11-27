const fs = require('fs');
const path = require('path');

const root = __dirname;
const rev = '01e4d38d9eefc848eae588633642dcb9a503fd19';
const now = new Date().toISOString();

// coverage
const coveragePath = path.join(root, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
coverage.commit = rev;
coverage.runtimeRevision = rev;
coverage.headRevision = rev;
coverage.updatedAt = now;
coverage.note = 'A3 重复发布幂等性独立复签 PASS：已发布版本再次 publish 返回 committed/already，revision/digest/版本数/status 不变；34 PASS / 19 PARTIAL / 0 BLOCKED / 0 FAIL。';
coverage.summary = { total: 53, pass: 34, partial: 19, blocked: 0, fail: 0 };
const a3 = coverage.items.find((entry) => entry.id === 'A3');
if (!a3) throw new Error('A3 missing');
a3.status = 'PASS';
a3.evidence = [
  '§23 独立 probe-a3-republish.mjs @01e4d38d：对已发布 acceptance-r6-f1-20261126000349@1（rev3/digest 7934e389…）再次 publish → 200 committed/already/receipt rev3；同 operationId 重放同结果；revision/digest/版本数/published 均不变',
  'backend/src/ontology-kernel/service.ts publishModel 对 published 返回 already=true，不新增 revision、不移动 active 指针；operation record 持久化 already',
  'backend ontology-kernel-service.test.ts 13/13、semantic-api-host.test.mjs 27/27、workbench ontology-kernel-http.test.mjs 14/14；backend/workbench typecheck EXIT 0'
];
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n', 'utf8');

// findings
const findingsPath = path.join(root, 'findings.json');
const doc = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
doc.generatedAt = now;
doc.commit = rev;
doc.runtimeRevision = rev;
const acc012 = doc.findings.find((entry) => entry.id === 'ACC-012');
if (!acc012) throw new Error('ACC-012 missing');
acc012.title = 'A3 重复发布 already:true 已运行态验证（ACC-012 关闭）';
acc012.status = 'PASS';
acc012.evidence = [
  '§23 独立 probe-a3-republish.mjs：目标 acceptance-r6-f1-20261126000349@1 rev3/digest 7934e389… 已发布；再次 publish 200 state=committed/already=true/receipt publishModel rev3；同 operationId 重放同结果',
  'revision 3→3、digest 不变、版本数 1→1、status published 不变',
  'ontology-kernel-service.test.ts 13/13；semantic-api-host.test.mjs 27/27；ontology-kernel-http.test.mjs 14/14；typecheck 0'
];
acc012.actual = '重复发布已发布版本返回 already:true 的 committed receipt；不产生新 revision，重放同一 operationId 返回同一结果。';
acc012.blocking_reason = '已修复并独立复核，关闭为 PASS/非阻断。';
fs.writeFileSync(findingsPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');

// report
const reportPath = path.join(root, 'report.md');
const lines = fs.readFileSync(reportPath, 'utf8').split(/\r?\n/);
function replacePrefix(prefix, replacement) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('not found: ' + prefix.slice(0, 30));
  lines[idx] = replacement;
}
function insertAfter(prefix, extras) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('anchor missing: ' + prefix.slice(0, 30));
  lines.splice(idx + 1, 0, ...extras);
}

replacePrefix('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `01e4d38d9eefc848eae588633642dcb9a503fd19`（A3 重复发布幂等、A10 影响摘要 1 MiB、B2 history diff、C4 run record、E4 healthcheck、500 日志序列化）。验收期间工作树仅有 acceptance 证据、lead 侧 probe 工具与两个预存脚本，无产品代码改动；运行态为 `01e4d38d` 构建。');
replacePrefix('- 运行态：', '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=01e4d38d9eefc848eae588633642dcb9a503fd19`，`currentRevision=01e4d38d9eefc848eae588633642dcb9a503fd19`。A3/A10/B2/C4/E4 修复均已部署；personal-runtime 容器 healthy/FailingStreak 0。');

replacePrefix('**一句话结论：', '**一句话结论：本轮审计修复、Round5/6 补丁与证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22 转 PASS，F5 仍 PARTIAL（旧消费方过渡未演练）；A–G 为 34 PASS / 19 PARTIAL / 0 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
replacePrefix('| PASS |', '| PASS | 34 |');
replacePrefix('| PARTIAL |', '| PARTIAL | 19 |');
replacePrefix('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07–13 依次完成 F3/C7、C6、C5、D4、Round6 A8、Round6 复签（A10/B2/C4/E4）与 A3 重复发布幂等；当前 34 PASS / 19 PARTIAL / 0 BLOCKED，F5 仍 PARTIAL。');
replacePrefix('- `通过` 要求', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 34 PASS / 19 PARTIAL / 0 BLOCKED，F5/A11/C8/D4 等 19 项 PARTIAL 均未达到“通过”，不满足。');
replacePrefix('- `不通过` 的核心事实：', '- `不通过` 的核心事实：A3/A8/A10/B2/C4/E4 已由 §21/§22/§23 升级 PASS；但 F5 旧消费方版本过渡未演练，A11/C8/D4 仍缺第二身份掩码、生产出网/真实 provider 等证据；按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。');
replacePrefix('| A3 显式发布 + already:true |', '| A3 显式发布 + already:true | PASS | §23：对已发布 `acceptance-r6-f1-20261126000349@1`（rev3/digest `7934e389…`）再次 publish → 200 committed/already/receipt rev3；同 operationId 重放同结果；revision/digest/版本数/status 不变；后端 13/13、宿主 27/27、workbench 14/14 |');

replacePrefix('> 当前 **无 blocking findings**', '> 当前 **无 blocking findings**。A3 于 §23、A10/B2/C4/E4 于 §22 独立复签 PASS；F5 仍 PARTIAL（旧消费方过渡未演练）；A11/C8/D4 等仍 PARTIAL；总体仍不通过。');
replacePrefix('| ACC-012 A3 |', '| ACC-012 A3 | §23：已发布版本再次 publish 200 committed/already，revision/digest/版本数/status 不变；13/13 + 27/27 + 14/14 测试 | 关闭为 PASS |');
replacePrefix('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **34 PASS / 19 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；F5 仍 PARTIAL（旧消费方过渡未演练）；A11/C8/D4 等仍 PARTIAL；总体验收仍不通过。');
replacePrefix('- **建议：** 不要把 D4a', '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 F5 旧消费方版本过渡、C8 第二身份掩码、D4 生产出网/真实 provider、G7 issue→fix 映射；A3/A8/A10/B2/C4/E4 已关闭，可作为 PR #76 更新依据。');

insertAfter('- Round6 复签：', [
  '- A3 重复发布复签：`addendum-13-a3-republish/report.md`、`addendum-13-a3-republish/section-23.md`、`a3-republish/result.json`、`tools/probe-a3-republish.mjs`'
]);
insertAfter('### 1.3 过程事件（透明记录）', [
  '- 2026-11-26 09:18–09:20：A3 重复发布幂等修复 `01e4d38d` 已部署到 3103/3104；独立探针 verdict=true，三组测试 13/13、27/27、14/14，双侧 typecheck 0；A3 转 PASS（§23）。'
]);
insertAfter('## 21. Addendum 2026-11-26T08:35+08:00', [
  '> 注：本节为 Round6 初次复核；A10/E4/B2/C4 已在 §22 独立复签升级为 PASS，A3 已在 §23 转 PASS，F5 仍 PARTIAL。'
]);
insertAfter('## 22. Addendum 2026-11-26T08:55+08:00', [
  '> 注：§22 统计为当时值（33/20）；A3 已于 §23 转 PASS，当前 34/19。'
]);

const sectionPath = path.join(root, 'addendum-13-a3-republish', 'section-23.md');
const section = fs.readFileSync(sectionPath, 'utf8').trim();
if (!lines.some((line) => line.startsWith('## 23. Addendum 2026-11-26T09:20+08:00'))) {
  lines.push('');
  lines.push(section);
  lines.push('');
}
fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
console.log('A3 sync done');
console.log(JSON.stringify({ summary: coverage.summary, findings: doc.findings.length, reportLines: lines.length, blocking: doc.findings.filter((x) => x.blocking).map((x) => x.id) }, null, 2));
