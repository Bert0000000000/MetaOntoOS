const fs = require('fs');
const path = require('path');

const root = process.cwd();
const acceptance = path.join(root, 'verification/2026-11-26-round1/acceptance');
const now = new Date().toISOString();
const rev = '56bfd8f1a12f7dac72aa124fe897ba6569766922';
const shortRev = '56bfd8f1';

// coverage
const coveragePath = path.join(acceptance, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
coverage.generatedAt = '2026-11-26T10:49:00+08:00';
coverage.updatedAt = '2026-11-26T10:49:00+08:00';
coverage.commit = shortRev;
coverage.headRevision = rev;
coverage.runtimeRevision = rev;
coverage.runtime = shortRev;
coverage.note = 'B6 独立复核（§29）：读取新值/新会话读回/既有页面不强切 PASS；但“回滚”是 save+publish 生成 v8，未恢复到上一生效版本 v6，B6 维持 PARTIAL。统计 38/15/0/0，无 blocking。';
const b6 = coverage.items.find((item) => item.id === 'B6');
if (!b6) throw new Error('B6 coverage item missing');
b6.status = 'PARTIAL';
b6.evidence = [
  'b6-runtime-rollout/result.json：mcp 开关 111→112→113(v7 applied 02:34:43Z)→114→115(v8 applied 02:34:58Z)→116；page B/C 新会话读回 v7 允许/v8 禁用，page A marker/timeOrigin/nav 未变；发布 v7 effective 仅 mcp 一个差异，最终 effective/draft 与初始一致；errors=0，断言全 true',
  'final-check.json @02:35:55Z：rev116、dshVersion8、effectiveMcp=false、draftMcp=true、runtime applied v8/published8/mcp=false、UI 禁用/禁用；独立 b6-recheck/current-check.json @02:45:28Z：currentRevision=runningRevision=56bfd8f1、shared rev125（B6 后并发活动）、dsh8、effective false、draft true、runtime applied v8、UI 禁用/禁用/开关 true，dsh 值与 final-check 一致',
  '缺口：步骤 5/6 是 dsh-save(false)+dsh-publish 生成 v8，不是回滚到初始 v6；final dsh.version=8、recovery.actions=[]；backend/src/shared/domain.ts:139 仅 dsh-save/dsh-publish，无 rollback/revert；repository.ts:106-120 publishDshFlag 只发布当前 draft。B6 原文“回滚可恢复上一生效版本”未满足，保持 PARTIAL（ACC-040 P2）',
  '边界：未做进程重启、未连接真实 MCP、未逐项验证运行中会话；/dsh-runtime 为管理端投影。读取新值子项 PASS 不因这些边界改变，但也不能补足版本回滚缺口',
];
coverage.summary = { total: 53, pass: 38, partial: 15, blocked: 0, fail: 0 };
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n', 'utf8');

// findings
const findingsPath = path.join(acceptance, 'findings.json');
const findingsDoc = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
findingsDoc.generatedAt = '2026-11-26T10:49:00+08:00';
findingsDoc.commit = shortRev;
findingsDoc.runtimeRevision = rev;
findingsDoc.runtime = shortRev;
const acc039 = findingsDoc.findings.find((item) => item.id === 'ACC-039');
if (!acc039) throw new Error('ACC-039 missing');
acc039.title = 'G6 机器证据矛盾已由 §28 独立复核解决（G6 PASS）';
acc039.status = 'PASS';
acc039.actual = '§28 独立复核时工作树仅 G6 探针产物，HEAD=运行态，提交/凭据合规；G6 已升 PASS。早期 g6-git-hygiene.json 的 pass=false 是并行会话快照，作为历史保留，不再作为当前结论。';
acc039.blocking_reason = 'G6 已闭环，非阻断。';
acc039.resolution = '§28 独立复核（probe-g6-hygiene.mjs）确认工作树、HEAD、提交与凭据均合规，G6 升 PASS。';
let acc040 = findingsDoc.findings.find((item) => item.id === 'ACC-040');
if (!acc040) {
  acc040 = { id: 'ACC-040' };
  findingsDoc.findings.push(acc040);
}
Object.assign(acc040, {
  title: 'B6 的“回滚”是再次发布旧值(v8)，未恢复上一生效版本(v6)',
  severity: 'P2',
  status: 'PARTIAL',
  blocking: false,
  evidence: [
    'b6-runtime-rollout/result.json：publish v7 applied 后新页面 B 读到 v7/允许；随后 dsh-save false + dsh-publish 生成 v8，新页面 C 读到 v8/禁用；最终 shared rev116、dsh.version=8，effective/draft 与初始一致，但版本号从未回到 v6',
    'b6-runtime-rollout/report.md：把 v8 称为“回滚后新页面 C”；final-check.json 确认最终 dshVersion=8；recovery.actions=[]，没有版本回滚动作',
    'backend/src/shared/domain.ts:139 允许动作仅 dsh-save/dsh-publish；repository.ts:106-120 publishDshFlag 发布当前 draft；domain.ts:187 dsh-publish 只 publish(s.dsh)，无 rollback/revert',
    '独立 b6-recheck/current-check.json @56bfd8f1：shared rev125、dsh v8、effective false、draft true、runtime applied v8、UI 禁用/禁用/开关 true；读取新值 PASS，但回滚版本缺口仍在',
  ],
  expected: 'B6：配置生效后宿主/后端实际读取新值；回滚可恢复上一生效版本。',
  actual: '读取新值、新会话读回、既有页面不强切均 PASS；所谓“回滚”是再次发布旧值生成 v8，未恢复到上一生效版本 v6，也没有 rollback 命令/历史版本恢复路径。',
  repro: '运行 b6-runtime-rollout/run-b6.mjs 后读 result.json steps 5-6：dsh-save(false)+dsh-publish→rev115/v8；final rev116/dsh.version=8。或读 backend/src/shared/domain.ts:139 与 repository.ts:106-120。',
  suspected_files: [
    'backend/src/shared/domain.ts',
    'backend/src/shared/repository.ts',
    'verification/2026-11-26-round1/acceptance/b6-runtime-rollout',
  ],
  blocking_reason: 'B6 读取新值已过；回滚到上一生效版本的证据不足，属于精确缺口而非已证明功能错误，非阻断。',
});
findingsDoc.blocking = findingsDoc.findings.filter((item) => item.blocking).map((item) => item.id);
fs.writeFileSync(findingsPath, JSON.stringify(findingsDoc, null, 2) + '\n', 'utf8');

// report replacements
const reportPath = path.join(acceptance, 'report.md');
let text = fs.readFileSync(reportPath, 'utf8');
if (!text.startsWith('STATUS: DONE')) throw new Error('report STATUS header changed');
const lines = text.split(/\r?\n/);
function replacePrefix(prefix, value) {
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) throw new Error('prefix not found: ' + prefix);
  lines[idx] = value;
}
replacePrefix('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `56bfd8f1`（B6 证据复核时 currentRevision=runningRevision，§29；§22–§28 的 d879b6d8 证据保留为历史）。工作树另有 lead 探针与两个预存脚本；验收期间我只写 acceptance/，未改产品代码。');
replacePrefix('- 运行态：3103', '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=currentRevision=56bfd8f1a12f7dac72aa124fe897ba6569766922`；B6 复核后 shared revision=125（B6 自身为 111→116，当前值一致）、dsh v8、effective.mcp=false、draft.mcp=true；personal-runtime 容器 healthy/FailingStreak 0。');
replacePrefix('**一句话结论：', '**一句话结论：本轮审计修复、Round5/6/7 补丁与证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时、C8 字段掩码/对象拒绝子项、A1 草稿持久化、F1 建模发布链路、G7 issue 状态映射、G6 仓库卫生均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22、C8 于 §24、A1/F1 于 §25、G7 于 §27、G6 于 §28 转 PASS/子项 PASS。B6 于 §29 单独复核：读取新值/新会话读回/既有页面不强切 PASS，但“回滚”是 save+publish 生成 v8，未恢复上一生效版本 v6，B6 仍 PARTIAL。当前 A–G 为 38 PASS / 15 PARTIAL / 0 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
replacePrefix('> `FAIL`', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。A1/F1 于 §25、G7 于 §27、G6 于 §28 升 PASS；B6 于 §29 维持 PARTIAL；C8 整体与 F5 仍 PARTIAL；当前 38 PASS / 15 PARTIAL / 0 BLOCKED。');
replacePrefix('- `通过` 要求', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 38 PASS / 15 PARTIAL / 0 BLOCKED，F5/A11/C8/D4/B6 等 15 项 PARTIAL 均未达到“通过”，不满足。');
replacePrefix('| B6 运行时读新值 + 回滚 |', '| B6 运行时读新值 + 回滚 | PARTIAL | §29：publish v7→applied v7→新页面 B 允许；publish v8→applied v8→新页面 C 禁用；page A 未刷新；final effective/draft 与初始一致。但“回滚”是 save(false)+publish 生成 v8，final dsh.version=8，未恢复到 v6；shared 无 rollback/revert 动作，ACC-040。读取新值 PASS，回滚版本缺口未满足。 |');
replacePrefix('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **38 PASS / 15 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4、C8 字段掩码/对象拒绝子项、A1/F1、G7、G6 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；B6 于 §29 复核后仍 PARTIAL（读取新值 PASS，回滚到上一生效版本未证明）；F5 仍 PARTIAL（旧消费方过渡未演练）；C8 整体、A11/D4 等仍 PARTIAL；总体验收仍不通过。');
replacePrefix('- **建议：**', '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 B6 真正的版本回滚（或明确“补偿发布”语义并修正验收口径）、F5 旧消费方版本过渡、C8 部分授权逐节点校验、D4 生产出网/真实 provider；G6/G7 已闭环；A1/A3/A8/A10/B2/C4/E4/G6/G7 已关闭，可作为 PR #76 更新依据。');
const indexLine = '- G6 仓库卫生复核：`acceptance/g6-hygiene/result.json`、`tools/probe-g6-hygiene.mjs`、`git status -uall`/`git diff`/`git log fe794d58..HEAD`/凭据扫描；§28';
const idx = lines.findIndex((line) => line.startsWith('- G6 仓库卫生复核：'));
if (idx < 0) throw new Error('G6 index line missing');
lines.splice(idx + 1, 0, '- B6 发布/回滚复核：`b6-runtime-rollout/{report.md,result.json,final-check.json,run-b6.log}`、`b6-recheck/{verify-current.mjs,current-check.json,current-feature-row.png,verify-current.log}`；§29');
const appendix = fs.readFileSync(path.join(acceptance, 'addendum-18-b6-runtime/section-29.md'), 'utf8').trimEnd();
text = lines.join('\n').replace(/\s*$/, '\n\n') + appendix + '\n';
fs.writeFileSync(reportPath, text, 'utf8');

console.log(JSON.stringify({ coverage: { summary: coverage.summary, b6: b6.status }, findings: { total: findingsDoc.findings.length, blocking: findingsDoc.blocking, acc040: acc040.status }, reportLines: text.split(/\r?\n/).length }, null, 2));
