const fs = require('fs');
const path = require('path');

const root = path.join(__dirname);
const runtime = '770f9105d1a7237179cea71c2ca1409ce120b518';
const now = new Date().toISOString();

// ---------- coverage.json ----------
const coveragePath = path.join(root, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
coverage.commit = runtime;
coverage.runtimeRevision = runtime;
coverage.headRevision = runtime;
coverage.updatedAt = now;
coverage.note = 'Round6 复签：A10/B2/C4/E4 独立复核转 PASS；F5 仍 PARTIAL（旧消费方过渡未演练）；33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL。';
coverage.summary = { total: 53, pass: 33, partial: 20, blocked: 0, fail: 0 };

function item(id) {
  const found = coverage.items.find((entry) => entry.id === id);
  if (!found) throw new Error('coverage item missing: ' + id);
  return found;
}

const a10 = item('A10');
a10.status = 'PASS';
a10.evidence = [
  '§22 独立 a10-size.mjs @770f9105：22/23.1/23.2/auto-23/snapshot-4/snapshot-5 compactBytes 234,882/236,565/236,528/273,218/335,850/411,322，read 与 impact 全部 200',
  '§22 独立 probe-a10-impact.mjs：assetImpact/modelImpact 200；asset service 8eb38e70…、semantic service 260b15d9…；model consumers.dataServices 2；ADDITIVE_TRUNCATED 266/200（诚实截断）',
  '§22 独立 A10 UI 探针：panelVisible=true、errorVisible=false、hasDataService=true；snapshot-5 摘要显示 3 data assets / 3 mapping runs / Breaking 0 / 2 data-service consumers',
  'data-impact-analysis.test.ts + model-impact.test.ts 15/15 pass'
];

const b2 = item('B2');
b2.status = 'PASS';
b2.evidence = [
  '§22 独立 probe-b2-history.mjs：history 200，36/36 条含 changes；policy-publish version/effective 0/null→1/[对象]；identity-publish sessionMinutes 120→1440；无秘密',
  'UI 历史用 sharedDisplay(actorId) 解析操作者名；API payload 仅 actorId（P3 ACC-035）',
  'shared-history-diff.test.ts 2/2 pass'
];

const c4 = item('C4');
c4.status = 'PASS';
c4.evidence = [
  '§22 独立 probe-c4-run-record.mjs：run 4b5f4774 batchId 8ec6bfa7… rowCount 3 durationMs 918 complete true sourceSnapshot digest b3a9a36e…；failed run b70d5622 complete false error DATA_ORIGIN_NOT_APPROVED',
  'DataRunEvidencePanel.tsx:36-39 展示 batchId/duration/sourceSnapshot；complete=false 显示“不完整（不替换可用版本）”',
  'data-integration-repository.test.ts:150-153 覆盖 page1 后失败 rowCount20/currentRunId 不变；运行时仅 failed 0-row 样本（P3 ACC-036）'
];

const e4 = item('E4');
e4.status = 'PASS';
e4.evidence = [
  '§22 docker inspect：container metaontoos-personal-412ae1eb045a-… running healthy FailingStreak 0；image sha256:d7a8b466… created 2026-11-26T00:44:52Z；healthcheck 用 os.networkInterfaces() 选 bridge IPv4',
  'personal-runtime-image.test.mjs 10/9/1 EXIT 0；e4-result 功能/主题/插件/bundle/native/sandbox 全 true',
  '生产容器策略/出网仍非生产等价（边界）'
];

const f5 = item('F5');
f5.status = 'PARTIAL';
f5.evidence = [
  '§22 A10 已列 data-service 消费者，active snapshot-5 影响摘要 UI 正常',
  '旧版本消费方（旧 data-service/应用动作）的继续可读、切换与回滚过渡仍未演练'
];

fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n', 'utf8');

// ---------- findings.json ----------
const findingsPath = path.join(root, 'findings.json');
const findingsDoc = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
findingsDoc.generatedAt = now;
findingsDoc.commit = runtime;
findingsDoc.runtimeRevision = runtime;

function finding(id) {
  const found = findingsDoc.findings.find((entry) => entry.id === id);
  if (!found) throw new Error('finding missing: ' + id);
  return found;
}

const acc011 = finding('ACC-011');
acc011.title = 'A10：影响分析已列 data-service 消费者，1 MiB 上限下 active 模型可用（A10 PASS）';
acc011.status = 'PASS';
acc011.evidence = [
  '§22 独立 a10-size.mjs @770f9105：22/23.1/23.2/auto-23/snapshot-4/snapshot-5 影响摘要全部 200（compactBytes 234,882–411,322）',
  '§22 独立 probe-a10-impact.mjs：assetImpact/modelImpact 200；asset service 8eb38e70…、semantic service 260b15d9…；dataServices 2；ADDITIVE_TRUNCATED 266/200',
  '§22 独立 A10 UI：panelVisible=true、errorVisible=false、hasDataService=true；snapshot-5 摘要正常',
  'data-impact-analysis.test.ts + model-impact.test.ts 15/15 pass'
];
acc011.actual = '影响分析已列出 data-service 消费者，1 MiB 上限下 active snapshot-5 与 auto-23 均可用；截断诚实标注。';
acc011.blocking_reason = 'A10 已 PASS；F5 旧消费方过渡仍未演练，F5 仍 PARTIAL，非阻断。';

const acc033 = finding('ACC-033');
acc033.title = '影响摘要 256 KiB 上限已提升至 1 MiB（ACC-033 关闭）';
acc033.status = 'PASS';
acc033.evidence = [
  '6fb75a34 将 MODEL_IMPACT_TOO_LARGE 上限从 256 KiB 提升到 1 MiB',
  '§22 独立 a10-size.mjs：22/23.1/23.2/auto-23/snapshot-4/snapshot-5 全部 impact 200；snapshot-5 411,322 B 通过',
  '§22 独立 A10 UI：snapshot-5 影响摘要面板正常，无“候选模型定义超过 256 KiB”错误'
];
acc033.actual = '1 MiB 上限下六个版本影响摘要均 200；active snapshot-5 UI 正常。';
acc033.blocking_reason = '已修复并独立复核，关闭为 PASS/非阻断。';

const acc034 = finding('ACC-034');
acc034.title = '个人运行时 HEALTHCHECK 已重建并 healthy（ACC-034 关闭）';
acc034.status = 'PASS';
acc034.evidence = [
  '§22 docker inspect：容器 metaontoos-personal-412ae1eb045a-… running healthy，FailingStreak 0；镜像 sha256:d7a8b466…',
  'Healthcheck.Test 使用 os.networkInterfaces() 选非内部 IPv4 后 net.connect(3080,address)',
  'personal-runtime-image.test.mjs 10 tests / 9 pass / 1 win32 skip / 0 fail，EXIT 0'
];
acc034.actual = '镜像已重建，容器 healthy，新 bridge IPv4 healthcheck 生效。';
acc034.blocking_reason = '已修复并独立复核，关闭为 PASS/非阻断；生产容器策略仍非生产等价。';

if (!findingsDoc.findings.some((entry) => entry.id === 'ACC-035')) {
  findingsDoc.findings.push({
    id: 'ACC-035',
    title: 'B2 history payload 仅 actorId，未冗余操作者姓名（P3）',
    severity: 'P3',
    status: 'PARTIAL',
    blocking: false,
    evidence: [
      '§22 probe-b2-history：36/36 条 changes；actorId=local-operator',
      'UI editor-model.ts:20-25 sharedDisplay 用成员目录把 actorId 解析为显示名',
      'API 无 actorName 字段；成员改名/删除后审计导出需额外 join'
    ],
    expected: '审计记录“谁”可读且稳定。',
    actual: '稳定 ID + UI 解析可读；payload 不自包含姓名。',
    repro: 'GET /shared-api/history，检查 actorId/actorName。',
    suspected_files: ['backend/src/shared/history-diff.ts', 'frontend/packages/workbench/src/features/shared/editor-model.ts'],
    blocking_reason: 'P3 可读性/历史稳定性风险，不阻断 B2 PASS。'
  });
}

if (!findingsDoc.findings.some((entry) => entry.id === 'ACC-036')) {
  findingsDoc.findings.push({
    id: 'ACC-036',
    title: 'C4 固定环境部分结果样本仅 failed 0-row，20 行部分路径靠后端测试（P3）',
    severity: 'P3',
    status: 'PARTIAL',
    blocking: false,
    evidence: [
      '§22 c4-run-record：成功 run complete=true；失败 run complete=false、rowCount=0',
      'data-integration-repository.test.ts:150-153 覆盖 page1 已写 20 行后失败、currentRunId 不变、complete=false',
      '运行时未造出 rowCount>0 且 complete=false 的固定样本'
    ],
    expected: '部分结果运行态样本明确标记不完整。',
    actual: 'UI 标记逻辑与后端测试已覆盖；固定环境仅 0-row 失败样本。',
    repro: '造 rowCount>0 后失败的数据接入运行，检查 complete/UI 标记。',
    suspected_files: ['backend/src/data/integration-runs.ts', 'frontend/packages/workbench/src/features/data/DataRunEvidencePanel.tsx'],
    blocking_reason: 'P3 运行态样本缺口，不阻断 C4 PASS。'
  });
}

fs.writeFileSync(findingsPath, JSON.stringify(findingsDoc, null, 2) + '\n', 'utf8');

// ---------- report.md ----------
const reportPath = path.join(root, 'report.md');
let lines = fs.readFileSync(reportPath, 'utf8').split(/\r?\n/);

function replaceByPrefix(prefix, replacement) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('report line not found: ' + prefix.slice(0, 40));
  lines[idx] = replacement;
}

function insertAfterPrefix(prefix, extraLines) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('report anchor not found: ' + prefix.slice(0, 40));
  lines.splice(idx + 1, 0, ...extraLines);
}

replaceByPrefix('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `770f9105d1a7237179cea71c2ca1409ce120b518`（A10 影响摘要 1 MiB、B2 history diff、C4 run record、E4 healthcheck 源码、500 日志序列化）。验收期间工作树仅有 acceptance 证据与两个预存脚本，无产品代码改动；运行态为 `770f9105` 构建。');
replaceByPrefix('- 运行态：', '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=770f9105d1a7237179cea71c2ca1409ce120b518`，`currentRevision=770f9105d1a7237179cea71c2ca1409ce120b518`。A10/B2/C4/E4 修复均已部署；personal-runtime 容器 healthy/FailingStreak 0。');
replaceByPrefix('**一句话结论：', '**一句话结论：本轮审计修复、Round5/6 补丁与证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时均已独立复核；A10/B2/C4/E4 于 §22 转 PASS，F5 仍 PARTIAL（旧消费方过渡未演练）；A–G 为 33 PASS / 20 PARTIAL / 0 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
lines[18] = '| PASS | 33 |';
lines[19] = '| PARTIAL | 20 |';
replaceByPrefix('- `通过` 要求', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 33 PASS / 20 PARTIAL / 0 BLOCKED，F5/A11/C8/D4 等 20 项 PARTIAL 均未达到“通过”，不满足。');
replaceByPrefix('- `有条件通过` 仅允许', '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 F5、A11、C8、D4 等核心项仍为 PARTIAL，不能按“低风险 P2”处理，故不满足。');
replaceByPrefix('- `不通过` 的核心事实：', '- `不通过` 的核心事实：A8/A10/B2/C4/E4 已由 §21/§22 升级 PASS；但 F5 旧消费方版本过渡未演练，A11/C8/D4 仍缺第二身份掩码、生产出网/真实 provider 等证据；按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。');
replaceByPrefix('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07–12 依次完成 F3/C7、C6、C5、D4、Round6 A8 与 Round6 复签（A10/B2/C4/E4）；当前 33 PASS / 20 PARTIAL / 0 BLOCKED，F5 仍 PARTIAL。');

replaceByPrefix('| A10 影响分析覆盖下游消费方 |', '| A10 影响分析覆盖下游消费方 | PASS | §22：1 MiB 上限后 22/23.1/23.2/auto-23/snapshot-4/snapshot-5 影响摘要全部 200；asset+model 两级 data-service consumers 命中（asset `8eb38e70…`、semantic `260b15d9…`）；UI `snapshot-5` 摘要正常，`ADDITIVE_TRUNCATED` 诚实截断 |');
replaceByPrefix('| B2 发布版本 + 审计 who/when/old/new |', '| B2 发布版本 + 审计 who/when/old/new | PASS | §22：36/36 history 含 changes（字段/旧值/新值），`identity-publish sessionMinutes 120→1440`；UI 用 actorId 解析操作者；API 仅 actorId 为 P3 ACC-035 |');
replaceByPrefix('| C4 运行批次/行数/耗时/错误/来源快照 |', '| C4 运行批次/行数/耗时/错误/来源快照 | PASS | §22：run `4b5f4774…` batchId `8ec6bfa7…`、3 行、918ms、complete=true、sourceSnapshot digest `b3a9a36e…`；失败 run complete=false/error `DATA_ORIGIN_NOT_APPROVED`；UI 标“不完整（不替换可用版本）” |');
replaceByPrefix('| E4 DSH 升级无回归、个人沙箱完好 |', '| E4 DSH 升级无回归、个人沙箱完好 | PASS | §22：容器 healthy/FailingStreak 0，新 bridge IPv4 healthcheck；镜像测试 10/9/1；功能/主题/插件/bundle/native/sandbox 全 true |');
replaceByPrefix('| F5 影响分析→发布新版本→旧消费方过渡 |', '| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | §22：A10 已列 data-service 消费者且 active 模型摘要可用；旧版本消费方（旧 data-service/应用动作）过渡仍未演练 |');

replaceByPrefix('> 当前 **无 blocking findings**', '> 当前 **无 blocking findings**。A10/B2/C4/E4 已由 §22 独立复签 PASS；F5 仍 PARTIAL（旧消费方过渡未演练）；A11/C8/D4 等仍 PARTIAL；总体仍不通过。');

replaceByPrefix('| ACC-011 A10/F5 |', '| ACC-011 A10 | §22：1 MiB 上限后全版本影响摘要 200，asset+model data-service consumers 命中；UI `snapshot-5` 正常 | 关闭为 PASS；F5 过渡另列 |');
replaceByPrefix('| ACC-033 A10/F5 |', '| ACC-033 A10 256 KiB | 6fb75a34 已升至 1 MiB；§22 a10-size 全 200、A10 UI PASS | 关闭为 PASS |');
replaceByPrefix('| ACC-034 E4 |', '| ACC-034 E4 healthcheck | 镜像重建，容器 healthy/FailingStreak 0；image test 10/9/1 | 关闭为 PASS |');
insertAfterPrefix('| ACC-034 E4 healthcheck |', [
  '| ACC-035 B2 actorName | history API 仅 actorId，无冗余姓名；UI 可解析 | P3；审计导出/成员改名场景需补 |',
  '| ACC-036 C4 部分结果样本 | 运行时部分结果 fixture 仅 failed 0-row；20 行部分路径由后端测试覆盖 | P3；补 runtime partial 样本 |'
]);

replaceByPrefix('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A8/A10/B2/C4/E4 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；F5 仍 PARTIAL（旧消费方过渡未演练）；A11/C8/D4 等仍 PARTIAL；总体验收仍不通过。');
replaceByPrefix('- **建议：** 不要把 D4a', '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 F5 旧消费方版本过渡、C8 第二身份掩码、D4 生产出网/真实 provider、G7 issue→fix 映射；A10/B2/C4/E4 已关闭，可作为 PR #76 更新依据。');

insertAfterPrefix('- Round6 独立复核：', [
  '- Round6 复签：`addendum-12-round6-resign/report.md`、`addendum-12-round6-resign/section-22.md`、`round6-probes/a10-size.json`、`round6-recheck/a10-ui.json` / `a10-ui.png`、`b2-history/result.json`、`c4-run-record/result.json`、`e4-healthcheck/result.json`'
]);

insertAfterPrefix('## 21. Addendum 2026-11-26T08:35+08:00', [
  '> 注：本节为 Round6 初次复核；A10/E4/B2/C4 已在 §22 独立复签升级为 PASS，F5 仍 PARTIAL。'
]);

const sectionPath = path.join(root, 'addendum-12-round6-resign', 'section-22.md');
const section = fs.readFileSync(sectionPath, 'utf8').trim();
if (!lines.some((line) => line.startsWith('## 22. Addendum 2026-11-26T08:55+08:00'))) {
  lines.push('');
  lines.push(section);
  lines.push('');
}

fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
console.log('synced coverage/findings/report');
console.log(JSON.stringify({ summary: coverage.summary, findings: findingsDoc.findings.length, reportLines: lines.length }, null, 2));
