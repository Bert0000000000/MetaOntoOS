const fs = require('fs');
const root = 'verification/2026-11-26-round1/acceptance';
const reportPath = root + '/report.md';
const coveragePath = root + '/coverage.json';
const findingsPath = root + '/findings.json';

let lines = fs.readFileSync(reportPath, 'utf8').split('\n');
function replaceOne(prefix, text) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('missing prefix: ' + prefix);
  lines[idx] = text;
}

replaceOne(
  '- 分支 / 产品代码 HEAD：',
  '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `27fbe189`（B6 证据提交，仅加 result/probe；产品代码仍 `98324c5d`）。§22–§28 的 d879b6d8、§29 的 56bfd8f1 证据保留为历史；验收期间我只写 acceptance/，未改产品代码。'
);
replaceOne(
  '- 运行态：',
  '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=98324c5dbfef159ae7a5909b3925c3baf7067faf`，`currentRevision=27fbe18980da693e0346d5ac9652cb689e707986`（证据提交）。B6 干净重跑 result 为 v25→v26/v27→v28→v29→cleanup v30；并行验收活动会继续推进共享配置，probe 之后的共享状态不作为 B6 证据。personal-runtime 容器 healthy/FailingStreak 0。'
);
replaceOne(
  '**一句话结论：',
  '**一句话结论：本轮审计修复与 Round5/6/7 补丁均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时、C8 字段掩码/对象拒绝子项、A1 草稿持久化、F1 建模发布链路、G7 issue 状态映射、G6 仓库卫生、C 组 PG 成功链、B6 dsh 回滚均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22、C8 于 §24、A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31 转 PASS/子项 PASS。当前 A–G 为 44 PASS / 9 PARTIAL / 0 BLOCKED / 0 FAIL，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**'
);
replaceOne('| PASS | 43 |', '| PASS | 44 |');
replaceOne('| PARTIAL | 10 |', '| PARTIAL | 9 |');
replaceOne(
  '> `FAIL` 只用于',
  '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31 升 PASS；C8 整体与 F5 仍 PARTIAL；当前 44 PASS / 9 PARTIAL / 0 BLOCKED。'
);
replaceOne(
  '- `通过` 要求',
  '- `通过` 要求 A–G 所有 P0/P1 通过；当前 44 PASS / 9 PARTIAL / 0 BLOCKED，A9/A11/C8/D1/D2/D3/D4/F4/F5 等 9 项 PARTIAL 均未达到“通过”，不满足。'
);
replaceOne(
  '- `有条件通过` 仅允许',
  '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 C8/D4/D1/D2/F4/F5 等核心项仍为 PARTIAL，不能按“低风险 P2”处理，故不满足。'
);
replaceOne(
  '- `不通过` 的核心事实：',
  '- `不通过` 的核心事实：A3/A8/A10/B2/C4/E4、C 组 C1/C2/C3/C10/F6、G6/G7、A1/F1 已升 PASS；B6 也于 §31 升 PASS；但 F5 旧消费方版本过渡、A11 对象级 allow/deny、C8 逐节点部分授权、D4 生产出网/真实 provider 等仍未通过，按“所有 P0/P1 通过”门槛不能判定通过。'
);
replaceOne(
  '| B6 运行时读新值 + 回滚 |',
  '| B6 运行时读新值 + 回滚 | PASS | §31：干净 v25→v26/v27→`dsh-rollback` v28（恢复 v26 内容，`previous=v27`，runtime applied v28，新会话读回 v28）→二次回滚 v29 恢复 v27→cleanup v30 `matchesInitial=true`；8 项 checks 全 true；显式回滚 + `previous` 指针 + 版本单调新发，满足“恢复上一生效版本内容”。ACC-040 关闭。 |'
);
replaceOne(
  '- **A–G 全链路验收：不通过。**',
  '- **A–G 全链路验收：不通过。** **44 PASS / 9 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4、C8 字段掩码/对象拒绝子项、A1/F1、G7、G6、C1/C2/C3/C4/C10/F6、B6 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；剩余 PARTIAL 为 A9/A11/C8/D1/D2/D3/D4/F4/F5；总体验收仍不通过。'
);
replaceOne(
  '- **是否满足“有条件通过”：否。**',
  '- **是否满足“有条件通过”：否。** 当前无 blocking finding，但 F5、A11、C8、D4 等核心项仍为 PARTIAL，不是“仅外部 Billing/已登记低风险 P2”的唯一残留，不能按低风险 P2 处理。'
);
replaceOne(
  '- **建议：**',
  '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 F5 旧消费方版本过渡、A11 对象级 allow/deny、C8 部分授权逐节点校验、D4 生产出网/真实 provider；C 组、B6、A1/A3/A8/A10/B2/C4/E4/G6/G7 已关闭，可作为 PR #76 更新依据。'
);
replaceOne(
  '- B6 发布/回滚复核：',
  '- B6 回滚复核：`addendum-20-b6-rollback/report.md`、`addendum-20-b6-rollback/section-31.md`、`b6-rollback/result.json`、`verification/2026-11-26-round1/tools/probe-b6-rollback.mjs`；§31。§29 的旧 `b6-runtime-rollout` 与 `b6-recheck` 保留为历史证据，结论已由 §31 取代。'
);

const before30 = lines.findIndex((line) => line.startsWith('## 30.'));
if (before30 < 0) throw new Error('missing section 30');
lines.splice(
  before30,
  0,
  '> 历史说明：§29 的 B6 PARTIAL 结论已被 §31 取代。§31 使用显式 `dsh-rollback` 证据（v25→v30）判 PASS；§29 保留为当时“无回滚动作”的历史判定，不再作为当前结论。',
  ''
);

const section31 = fs.readFileSync(root + '/addendum-20-b6-rollback/section-31.md', 'utf8');
lines = lines.concat(['', section31]);
fs.writeFileSync(reportPath, lines.join('\n'));

const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
coverage.summary = { total: 53, pass: 44, partial: 9, blocked: 0, fail: 0 };
coverage.commit = '27fbe189';
coverage.headRevision = '27fbe18980da693e0346d5ac9652cb689e707986';
coverage.runtimeRevision = '98324c5dbfef159ae7a5909b3925c3baf7067faf';
coverage.runtime = '98324c5d';
coverage.updatedAt = '2026-11-26T11:30:00+08:00';
coverage.note = 'B6 于 §31 独立复核 PASS：显式 dsh-rollback v28 恢复 v26 内容，previous=v27，runtime applied v28，新会话读回 v28，二次回滚 v29，cleanup v30 matchesInitial=true；统计 44/9/0/0，无 blocking。';
coverage.notes = 'A1/F1 于 §25、G7 于 §27、G6 于 §28、C 组于 §30、B6 于 §31 升 PASS；C8 整体与 F5 仍 PARTIAL；剩余 PARTIAL 为 A9/A11/C8/D1/D2/D3/D4/F4/F5。';
const b6 = coverage.items.find((item) => item.id === 'B6');
if (!b6) throw new Error('B6 coverage missing');
b6.status = 'PASS';
b6.evidence = [
  'b6-rollback/result.json（probedAt 2026-11-26T03:25:20Z–03:26:05Z，verdict=true，8 checks 全 true）：initial v25（effective.mcp=false/draft.mcp=true/sessionLog=true）→v26 sessionLog=false→v27 sessionLog=true→dsh-rollback v28 恢复 v26 内容（sessionLog=false，previous.version=27，previous.flags=v27 内容）→runtime appliedVersion=28、新会话读回 v28/flag=false→二次 rollback v29 恢复 v27（sessionLog=true）→cleanup v30，effective/draft 与 initial 完全一致，matchesInitial=true',
  '代码：backend/src/shared/domain.ts 动作表新增 dsh-rollback；dsh-publish 保存 previous={version,flags}；dsh-rollback 以新的单调版本恢复 previous.flags 并把被替换版本写入 previous；frontend/.../SharedPage.tsx:77 提供“回滚到上一生效版本”按钮，确认文案明确“以新的发布版本恢复上一生效内容，并同步到新会话”',
  '测试：backend/tests/shared-domain.test.ts 8/8 pass；frontend/packages/workbench/tests/*.test.mjs 741/741 pass（含 shared rollback UI/HTTP 测试）；结果/探针与证据提交 27fbe189 内容 sha256 一致',
  '版本号差异：lead 口述 v14–v18；result 实际 v25–v30（并行验收活动推进共享状态），相对语义一致，以 result/探针为准。边界：未做进程重启、未连接真实 MCP、未逐项验证运行中会话；cleanup v30 未再次读取 runtime；pre-probe 只读检查捕获 initial v25 与 result 一致，未用作回滚证据'
];
b6.resolution = '显式 dsh-rollback 以新版本恢复 previous 生效内容，previous 指针、runtime applied、新会话读回、二次回滚、cleanup matchesInitial 均成立；§31 判 PASS，ACC-040 关闭。';

fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n');

const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
findings.commit = '27fbe189';
findings.runtimeRevision = '98324c5dbfef159ae7a5909b3925c3baf7067faf';
findings.runtime = '98324c5d';
findings.generatedAt = '2026-11-26T11:30:00+08:00';
const acc040 = findings.findings.find((item) => item.id === 'ACC-040');
if (!acc040) throw new Error('ACC-040 missing');
acc040.title = 'B6 已实现显式 dsh 回滚：以新版本恢复 previous 生效内容（已关闭）';
acc040.status = 'PASS';
acc040.severity = 'P2';
acc040.blocking = false;
acc040.evidence = [
  'b6-rollback/result.json：initial v25 effective.mcp=false/draft.mcp=true/sessionLog=true；publish v26 sessionLog=false、v27 sessionLog=true；dsh-rollback v28 恢复 v26 内容（sessionLog=false，previous.version=27）；runtime appliedVersion=28、新会话读回 v28；二次 rollback v29 恢复 v27；cleanup v30 matchesInitial=true；8 checks 全 true，verdict=true',
  '代码：backend/src/shared/domain.ts dsh-rollback 动作 + previous={version,flags}；SharedPage.tsx:77 回滚按钮；backend/tests/shared-domain.test.ts 8/8；workbench 741/741',
  '证据提交 27fbe189 仅加 result/probe，工作树文件与提交 sha256 一致；产品实现 bed84b76'
];
acc040.expected = 'B6：配置生效后宿主/后端实际读取新值；回滚可恢复上一生效版本。';
acc040.actual = '显式 dsh-rollback 以新的单调版本恢复 previous 生效内容，previous 指向被替换版本，runtime applied，新会话读回，二次回滚可切回，cleanup 恢复 initial；满足“恢复上一生效版本内容”，版本号前进是配置审计语义。';
acc040.repro = 'node verification/2026-11-26-round1/tools/probe-b6-rollback.mjs（提交 27fbe189 的干净初始态）；或读 result.json 的 initial/versions/checks/cleanup。';
acc040.suspected_files = ['backend/src/shared/domain.ts', 'backend/src/shared/repository.ts', 'frontend/packages/workbench/src/features/shared/SharedPage.tsx', 'verification/2026-11-26-round1/acceptance/b6-rollback'];
acc040.resolution = 'bed84b76 新增显式 dsh-rollback + previous 指针；27fbe189 干净 v25→v30 证据 8 checks 全 true；§31 判 PASS，关闭。';
acc040.blocking_reason = '';
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n');

console.log(JSON.stringify({ reportLines: lines.length, coverage: coverage.summary, b6: b6.status, findings: findings.findings.length, blocking: findings.findings.filter((item) => item.blocking).map((item) => item.id), acc040: acc040.status }, null, 2));
