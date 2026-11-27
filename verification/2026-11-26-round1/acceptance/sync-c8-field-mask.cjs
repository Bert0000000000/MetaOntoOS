const fs = require('fs');
const path = require('path');

const root = __dirname;
const rev = '2f7f9a3b31c33a77626ad047e35c3436c0792902';
const now = new Date().toISOString();

// coverage
const coveragePath = path.join(root, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
coverage.commit = rev;
coverage.runtimeRevision = rev;
coverage.headRevision = rev;
coverage.updatedAt = now;
coverage.note = 'C8 字段掩码子项运行态独立复签 PASS：第二身份 hiddenFields=[property-poc-material-name]，未批准 403，批准后返回列省略 name、code 可见、行值长度一致；C8 整体仍 PARTIAL（对象级拒绝/路径逐点校验/存在性不泄露未验证）；统计 34/19/0/0。';
coverage.summary = { total: 53, pass: 34, partial: 19, blocked: 0, fail: 0 };
const c8 = coverage.items.find((entry) => entry.id === 'C8');
if (!c8) throw new Error('C8 missing');
c8.evidence = [
  '§24 独立复跑 probe-c8-field-mask.mjs @2f7f9a3b：服务 32ce328b… 定义 8 列含 property-poc-material-name；第二身份 data read + hiddenFields=[name]；未批准 consumer → 403 CONSUMER_NOT_APPROVED；批准后 invoke 200，返回 7 列省略 name、code 可见、2 行 values 长度=7；cleanup revoke 200/member/role disabled；verdict=true',
  'backend/src/data/service.ts selectVisibleServiceColumns 先剔掩码列再投影；backend/src/data/repository.ts semantic runtime 标记 maskedColumns，契约校验豁免被掩码列，evidence.columns 仅实际输出列；service-catalog.test.ts 8/8（含掩码投影用例）',
  '首轮独立运行第一次未批准调用遇 503 DATA_BUSY（select state ... for share 57014 超时）；重跑得到 403，字段掩码调用两次一致，判断为并发锁竞争，非掩码缺陷',
  'C8 整体仍 PARTIAL：对象级拒绝、路径查询逐点校验、拒绝不泄露存在性未系统验证；ACC-023 非输出列过滤预言机、ACC-024 403 未写 invocation 保留。'
];
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n', 'utf8');

// findings
const findingsPath = path.join(root, 'findings.json');
const doc = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
doc.generatedAt = now;
doc.commit = rev;
doc.runtimeRevision = rev;
if (!doc.findings.some((entry) => entry.id === 'ACC-037')) {
  doc.findings.push({
    id: 'ACC-037',
    title: 'C8 字段掩码子项运行态 PASS；对象级拒绝/路径校验/存在性不泄露仍未验证（C8 整体 PARTIAL）',
    severity: 'P2',
    status: 'PARTIAL',
    blocking: false,
    evidence: [
      '§24 独立复跑 probe-c8-field-mask.mjs @2f7f9a3b：服务定义 8 列含 property-poc-material-name；第二身份 data read + hiddenFields=[name]；未批准 consumer 403 CONSUMER_NOT_APPROVED；批准后 invoke 200，返回 7 列省略 name、code 可见、2 行 values 长度=7；cleanup revoke 200/member/role disabled',
      '代码：selectVisibleServiceColumns 在投影前剔除掩码列；repository semantic runtime 标记 maskedColumns，契约校验豁免被掩码列，evidence.columns 只列实际输出列；service-catalog.test.ts 8/8',
      '未验证：对象级拒绝、路径查询逐点校验、拒绝不泄露存在性；ACC-023/ACC-024 仍保留；首轮独立运行第一次未批准调用曾遇 503 DATA_BUSY（57014），重跑 403'
    ],
    expected: 'C8 字段掩码正反例运行态通过，且对象级拒绝、路径逐点校验、403/404 不泄露存在性均有运行态证据。',
    actual: '字段掩码子项已 PASS（第二身份 hiddenFields 生效，隐藏列完全省略且不误报）；对象级拒绝/路径校验/存在性不泄露未构造，因此 C8 整体仍 PARTIAL。',
    repro: '验收探针 tools/probe-c8-field-mask.mjs；第二身份角色 data read hiddenFields=[property-poc-material-name]；先用未批准 consumer invoke，再由创建者注册/批准后 invoke。',
    suspected_files: [
      'backend/src/data/service.ts',
      'backend/src/data/repository.ts',
      'backend/src/shared',
      'backend/src/ontology-kernel'
    ],
    blocking_reason: '字段掩码子项已通过；C8 其余授权子项未验证，不阻断本轮，故 C8 保持 PARTIAL。'
  });
}
fs.writeFileSync(findingsPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');

// report
const reportPath = path.join(root, 'report.md');
const lines = fs.readFileSync(reportPath, 'utf8').split(/\r?\n/);
function replacePrefix(prefix, replacement) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('not found: ' + prefix.slice(0, 36));
  lines[idx] = replacement;
}
function insertAfter(prefix, extras) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('anchor missing: ' + prefix.slice(0, 36));
  lines.splice(idx + 1, 0, ...extras);
}

replacePrefix('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `2f7f9a3b31c33a77626ad047e35c3436c0792902`（C8 字段掩码、A3 重复发布幂等、A10 影响摘要 1 MiB、B2 history diff、C4 run record、E4 healthcheck、500 日志序列化）。验收期间工作树仅有 acceptance 证据、lead 侧 probe 工具与两个预存脚本，无产品代码改动；运行态为 `2f7f9a3b` 构建。');
replacePrefix('- 运行态：', '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=2f7f9a3b31c33a77626ad047e35c3436c0792902`，`currentRevision=2f7f9a3b31c33a77626ad047e35c3436c0792902`。C8 字段掩码、A3/A10/B2/C4/E4 修复均已部署；personal-runtime 容器 healthy/FailingStreak 0。');

replacePrefix('**一句话结论：', '**一句话结论：本轮审计修复、Round5/6/7 补丁与证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时、C8 字段掩码子项均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22、C8 字段掩码于 §24 转 PASS/子项 PASS，但 C8 整体仍 PARTIAL，F5 仍 PARTIAL（旧消费方过渡未演练）；A–G 为 34 PASS / 19 PARTIAL / 0 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
replacePrefix('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07–14 依次完成 F3/C7、C6、C5、D4、Round6 A8、Round6 复签（A10/B2/C4/E4）、A3 重复发布幂等与 C8 字段掩码子项；当前 34 PASS / 19 PARTIAL / 0 BLOCKED，F5 与 C8 整体仍 PARTIAL。');

replacePrefix('| C8 服务字段掩码/对象拒绝/路径检查 |', '| C8 服务字段掩码/对象拒绝/路径检查 | PARTIAL | §24：第二身份 hiddenFields=[`property-poc-material-name`]；未批准 consumer → 403 `CONSUMER_NOT_APPROVED`；批准后 200 返回 7 列省略 name、code 可见、2 行 values 长度=7；字段掩码子项 PASS。C8 整体仍缺对象级拒绝、路径逐点校验、存在性不泄露；ACC-023/024 保留 |');

insertAfter('| ACC-036 C4 部分结果样本 |', [
  '| ACC-037 C8 对象级/路径/存在性 | 字段掩码子项已 PASS；对象级拒绝、路径查询逐点校验、403/404 存在性语义未验证；ACC-023/024 保留 | P2；C8 保持 PARTIAL，补对象级拒绝与路径用例 |'
]);

replacePrefix('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **34 PASS / 19 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4 均已独立复签 PASS，C8 字段掩码子项 PASS；F3/C7、C6、C5、D4a 已分别独立复签；F5 仍 PARTIAL（旧消费方过渡未演练）；C8 整体、A11/D4 等仍 PARTIAL；总体验收仍不通过。');
replacePrefix('- **建议：** 不要把 D4a', '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 F5 旧消费方版本过渡、C8 对象级拒绝/路径校验/存在性不泄露、D4 生产出网/真实 provider、G7 issue→fix 映射；A3/A8/A10/B2/C4/E4 已关闭，可作为 PR #76 更新依据。');

replacePrefix('| C8 服务字段掩码/对象拒绝/路径检查/不泄露存在性 | **PARTIAL**', '| C8 服务字段掩码/对象拒绝/路径检查/不泄露存在性 | **PARTIAL** | §24 独立复跑：服务定义 8 列含 `property-poc-material-name`；第二身份 data read + hiddenFields=[name]；未批准 403 `CONSUMER_NOT_APPROVED`；批准后 200，返回 7 列省略 name、code 可见、2 行 values 长度=7；字段掩码子项 PASS | 对象级拒绝、路径查询逐点校验、拒绝不泄露存在性未验证；ACC-023 非输出列过滤预言机、ACC-024 403 未写 invocation 保留 |');

insertAfter('- Round5 测试日志：', [
  '- C8 字段掩码复签：`addendum-14-c8-field-mask/report.md`、`addendum-14-c8-field-mask/section-24.md`、`c8-field-mask/result.json`、`logs/c8-field-mask-independent-r2.log`、`logs/c8-field-mask-independent.log`、`logs/backend-service-catalog-2f7f9a3b.log`、`tools/probe-c8-field-mask.mjs`'
]);
insertAfter('### 1.3 过程事件（透明记录）', [
  '- 2026-11-26 09:34–09:40：C8 字段掩码修复 `2f7f9a3b` 已部署到 3103/3104；独立探针创建第二身份（hiddenFields=name）并通过未批准 403、批准后 7 列省略 name 的正反例；service-catalog 8/8；C8 字段掩码子项 PASS，C8 整体仍 PARTIAL（§24）。首轮独立运行第一次遇 503 DATA_BUSY，重跑 403，已保留日志。'
]);

const sectionPath = path.join(root, 'addendum-14-c8-field-mask', 'section-24.md');
const section = fs.readFileSync(sectionPath, 'utf8').trim();
if (!lines.some((line) => line.startsWith('## 24. Addendum 2026-11-26T09:40+08:00'))) {
  lines.push('');
  lines.push(section);
  lines.push('');
}
fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
console.log('C8 sync done');
console.log(JSON.stringify({ summary: coverage.summary, findings: doc.findings.length, reportLines: lines.length, blocking: doc.findings.filter((x) => x.blocking).map((x) => x.id) }, null, 2));
