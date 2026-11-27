const fs = require('fs');
const path = require('path');
const root = path.join(process.cwd(), 'verification/2026-11-26-round1/acceptance');
const coveragePath = path.join(root, 'coverage.json');
const findingsPath = path.join(root, 'findings.json');
const reportPath = path.join(root, 'report.md');
const sectionPath = path.join(root, 'addendum-19-c-group/section-30.md');

const commit = '56bfd8f1';
const runtime = '56bfd8f1a12f7dac72aa124fe897ba6569766922';
const generatedAt = '2026-11-26T11:10:00+08:00';

const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
let report = fs.readFileSync(reportPath, 'utf8');
const lines = report.split(/\r?\n/);

const pg = 'round6-probes/data-c-retest/result-b.json';

function item(id) {
  const found = coverage.items.find((x) => x.id === id);
  if (!found) throw new Error('coverage item not found: ' + id);
  return found;
}
function setItem(id, status, evidence) {
  const found = item(id);
  found.status = status;
  found.evidence = evidence;
}

setItem('C1', 'PASS', [
  pg + '：来源 register/check/discover 200（orders）；masking authKeys=["kind","credentialRef"]、containsPasswordKey=false、containsCredentialSecret=false；disable 200、停用后 check 409；错误类 403 DATA_CREDENTIAL_UNAVAILABLE / 422 DATA_POSTGRES_TARGET_BLOCKED / 409 DATA_INTEGRATION_DISABLED',
  '独立核对 result-b.json outcomes.c1 与 report-b.md C1 表一致；临时源 disabled、凭据删除；§30'
]);
setItem('C2', 'PASS', [
  pg + '：A 计划 check ready/apply committed；B 计划在 A 提交后 apply 200 {state:conflict,code:REVISION_CONFLICT}、run conflict、无 committed receipt；unknown column 422 UNKNOWN_COLUMN、unknown property/bad conversion 422 INVALID_MAPPING；带 previousRunId 恢复 committed',
  '§30：过期计划不覆盖成立；JSON 未保存 conflict 前后对象快照，报告文字称对象仍为 A，按 conflict + 无 committed receipt 采信'
]);
setItem('C3', 'PASS', [
  pg + '：success run 5fbd5026… 200/3 行；同 requestId 重放 sameRun=true 同 runId；failure run b2b8a4e4… failed/CONTRACT_BREAKING_REQUIRES_APPROVAL/0 行/complete=false、currentRunId 保留上一可用、failed rows 409；cancel run e0171667… cancelled/DATA_RUN_CANCELLED/0 行、currentRunId 不变；恢复 run 2433ffb1… succeeded',
  '§30：失败/取消均不替换上一版；重跑幂等成立'
]);
const c4 = item('C4');
c4.evidence = [
  '§22 独立 probe-c4-run-record.mjs：run 4b5f4774 batchId 8ec6bfa7… rowCount 3 durationMs 918 complete true sourceSnapshot digest b3a9a36e…；failed run b70d5622 complete false error DATA_ORIGIN_NOT_APPROVED',
  pg + '：success run 5fbd5026… 3 行/1 页/1192ms/sourceSnapshot digest 5bb598de…；run view 22 字段含 batchId/rowCount/pageCount/durationMs/sourceSnapshot/complete/error；failure 584ms/complete=false、cancel 0 行/complete=false；evidence 含 checkpoint/dataset',
  'DataRunEvidencePanel.tsx:36-39 展示 batchId/duration/sourceSnapshot；complete=false 显示“不完整（不替换可用版本）”；data-integration-repository.test.ts:150-153 覆盖 page1 后失败 rowCount20/currentRunId 不变',
  '无独立 partial 布尔：complete=false 是文档化标记；运行态无 rowCount>0 部分样本（P3 ACC-036），C4 维持 PASS；§30'
];
setItem('C10', 'PASS', [
  pg + '：原始 rows 保留 "100.00"；rows?runId=5fbd5026… 200/3 行；新 sync 后旧 run rows 仍旧值，新 rows 新值（实际改 name Alpha→Alpha-v2，非 amount）；object source 含 dataset/source/run/row/inputDigest/mappingRunId/planDigest；C2 conflict 未覆盖；F6 failed rows 409、previous readable',
  '边界：旧对象 /objects?revision= 不可读；停用 source 后历史 rows API 409（P3 ACC-041）；对象历史/停用后访问未闭环',
  '报告 report-b.md C10 将 name 变更误写为 amount 999.99（P2 ACC-042）；以 result-b.json 与脚本 :342 为准；§30'
]);
setItem('F6', 'PASS', [
  pg + '：failure run 可见 error；credential denial 403 无 source 创建；mapping conflict 200 conflict + run conflict；failed rows 409 DATA_RUN_UNAVAILABLE；previous readable；rename back sync succeeded；previousRunId recovery committed；cleanup revoke/delete + schema/database drop',
  '§30：无 half-success；cleanup 完整'
]);

coverage.summary = { total: 53, pass: 43, partial: 10, blocked: 0, fail: 0 };
coverage.commit = commit;
coverage.runtimeRevision = runtime;
coverage.generatedAt = generatedAt;
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n');

const acc036 = findings.findings.find((x) => x.id === 'ACC-036');
if (!acc036) throw new Error('ACC-036 missing');
acc036.title = 'C4 运行态无 rowCount>0 部分结果样本；complete 标记/UI/后端测试已覆盖（P3）';
acc036.evidence = [
  '§22 c4-run-record：成功 run complete=true；失败 run complete=false、rowCount=0',
  'round6-probes/data-c-retest/result-b.json：success 5fbd5026… complete=true/3 行；failure b2b8a4e4… 0 行/complete=false；cancel e0171667… 0 行/complete=false',
  'data-integration-repository.test.ts:150-153 覆盖 page1 已写 20 行后失败、currentRunId 不变、complete=false；DataRunEvidencePanel.tsx:36-39 显示“不完整（不替换可用版本）”'
];
acc036.actual = '无独立 partial 布尔；complete=false 是文档化标记，UI 与后端测试覆盖；固定环境仍无 rowCount>0 部分样本。';
acc036.blocking_reason = 'P3 运行态样本缺口；C4 已 PASS，不阻断。';

findings.findings = findings.findings.filter((x) => x.id !== 'ACC-041' && x.id !== 'ACC-042');
findings.findings.push({
  id: 'ACC-041',
  title: 'C10 对象历史 revision 不可读；停用 source 后历史 run rows API 409',
  severity: 'P3',
  status: 'PARTIAL',
  blocking: false,
  evidence: [
    'round6-probes/data-c-retest/result-b.json：旧 run rows 仅在本轮 source active 时读到；/objects?revision= 历史对象值为 null/不可查询',
    'run-b6 report-b.md C10 gap：对象历史 revision 不可读；清理后 rows API 409 DATA_INTEGRATION_DISABLED',
    'C10 仍 PASS：原始值/来源/版本/批次由 run-level rows 与 provenance 保留；对象历史/停用后访问是边界'
  ],
  expected: '历史对象版本可查询；停用 source 后历史 run rows 仍可读。',
  actual: '旧 run rows 在 active 时可读且保留旧值；对象历史 revision 不可读；source 停用后 rows API 409。',
  repro: 'GET /integration/datasets/3e71ebd2…/rows?runId=5fbd5026…（active 时 200）；停用 source 后同样请求 409；GET /objects/:id?revision=<n> 为 null。',
  suspected_files: [
    'backend/src/data/integration-runs.ts',
    'backend/src/ontology-kernel/platform-service.ts',
    'backend/src/data/repository.ts'
  ],
  blocking_reason: 'C10 核心保留项成立；对象历史/停用后访问为 P3 边界，非阻断。'
});
findings.findings.push({
  id: 'ACC-042',
  title: 'C10 证据报告把 name 变更误写为 amount 999.99（报告与 JSON/脚本不一致）',
  severity: 'P2',
  status: 'PARTIAL',
  blocking: false,
  evidence: [
    'report-b.md C10 写“SQL update amount 999.99 … new version rows show 999.99”',
    'tools/round6-data-c-retest-b.mjs:342 实际 update round6_c.orders set name=\'Alpha-v2\'',
    'result-b.json outcomes.c10.newVersion 为 ["1","R6-1001","Alpha-v2","100.00"]',
    '实际值变更（name）成立；旧 run rows 保留旧值；C10 PASS 依据 JSON/脚本，不依据错误文字'
  ],
  expected: '验收证据报告的具体断言与脚本/JSON 一致。',
  actual: '报告将 name 变更写成 amount 999.99；JSON/脚本显示实际是 name Alpha→Alpha-v2、amount 仍 100.00。',
  repro: '对比 report-b.md C10 与 tools/round6-data-c-retest-b.mjs:342、result-b.json outcomes.c10.newVersion。',
  suspected_files: [
    'verification/2026-11-26-round1/acceptance/round6-probes/data-c-retest/report-b.md'
  ],
  blocking_reason: '证据文字错误，不影响实际 C10 数据保留判定；非阻断。'
});
findings.generatedAt = generatedAt;
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n');

function replaceLine(prefix, next) {
  const idx = lines.findIndex((l) => l.startsWith(prefix));
  if (idx < 0) throw new Error('report line not found: ' + prefix);
  lines[idx] = next;
}
replaceLine('**一句话结论：', '**一句话结论：本轮审计修复、Round5/6/7 补丁与证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时、C8 字段掩码/对象拒绝子项、A1 草稿持久化、F1 建模发布链路、G7 issue 状态映射、G6 仓库卫生、C 组 PG 成功链均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22、C8 于 §24、A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30 转 PASS/子项 PASS。B6 于 §29 单独复核：读取新值/新会话读回/既有页面不强切 PASS，但“回滚”是 save+publish 生成 v8，未恢复上一生效版本 v6，B6 仍 PARTIAL。当前 A–G 为 43 PASS / 10 PARTIAL / 0 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
replaceLine('| PASS | 38 |', '| PASS | 43 |');
replaceLine('| PARTIAL | 15 |', '| PARTIAL | 10 |');
replaceLine('> `FAIL` 只用于', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30 升 PASS；C4 于 §22 已是 PASS，§30 再次确认；B6 于 §29 维持 PARTIAL；C8 整体与 F5 仍 PARTIAL；当前 43 PASS / 10 PARTIAL / 0 BLOCKED。');
replaceLine('- `通过` 要求', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 43 PASS / 10 PARTIAL / 0 BLOCKED，A9/A11/B6/C8/D1/D2/D3/D4/F4/F5 等 10 项 PARTIAL 均未达到“通过”，不满足。');
replaceLine('- `有条件通过` 仅允许', '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 B6/C8/D4/D1/D2/F4/F5 等核心项仍为 PARTIAL，不能按“低风险 P2”处理，故不满足。');
replaceLine('- `不通过` 的核心事实', '- `不通过` 的核心事实：A3/A8/A10/B2/C4/E4 已由 §21/§22/§23 升级 PASS，C 组 C1/C2/C3/C10/F6 于 §30 升 PASS；但 B6 回滚语义、F5 旧消费方版本过渡、A11/C8/D4 第二身份/生产出网/真实 provider 等仍未通过，按“所有 P0/P1 通过”门槛不能判定通过。');

replaceLine('| C1 来源登记', '| C1 来源登记/测试/停用 + 掩码 | PASS | §30：PG source register/check/discover 200（orders）；masking 仅 `kind/credentialRef`、无 secret；disable 200、停用后 409；错误类 403/422/409 可读 |');
replaceLine('| C2 映射版本化', '| C2 映射版本化 + 未知字段拒绝 | PASS | §30：A 计划 committed；B 计划在 A 提交后 apply → `REVISION_CONFLICT`（run conflict、无 committed receipt）；unknown column 422 `UNKNOWN_COLUMN`、unknown property/bad conversion 422 `INVALID_MAPPING`；previousRunId 恢复 committed |');
replaceLine('| C3 同步成功/失败/取消', '| C3 同步成功/失败/取消、保留上一版、幂等 | PASS | §30：success 3 行；同 requestId 同 runId；失败 0 行/complete false、currentRunId 保留上一版、failed rows 409；取消 cancelled/0 行、currentRunId 不变；恢复成功 |');
replaceLine('| C4 运行批次', '| C4 运行批次/行数/耗时/错误/来源快照 | PASS | §22/§30：run view 含 batchId/rowCount/pageCount/durationMs/sourceSnapshot/complete/error；PG success 5fbd5026… 3 行/1 页/1192ms/sourceSnapshot `5bb598de…`；失败/取消 complete=false；无独立 partial 布尔，`complete` 为标记（P3 ACC-036） |');
replaceLine('| C10 原始值', '| C10 原始值/来源/版本/批次保留、冲突不覆盖 | PASS | §30：原始行 `"100.00"` 保留；旧 run rows 新 sync 后仍旧值、新 run 新值（实际改 name Alpha→Alpha-v2）；provenance 含 dataset/source/run/row/inputDigest/mappingRunId/planDigest；冲突未覆盖；对象历史/停用后访问边界 P3 ACC-041、报告 amount 误写 P2 ACC-042 |');
replaceLine('| F6 失败链', '| F6 失败链可见可恢复、无半成功 | PASS | §30：失败/凭据拒绝/映射冲突可见；失败 rows 409；上一版可读；rename 回退 sync 成功；recovery committed；cleanup DB/schema/credential 完整 |');

replaceLine('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4、C8 字段掩码/对象拒绝子项、A1/F1、G7、G6、C1/C2/C3/C4/C10/F6 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；B6 于 §29 复核后仍 PARTIAL（读取新值 PASS，回滚到上一生效版本未证明）；F5 仍 PARTIAL（旧消费方过渡未演练）；A11/C8/D4 等仍 PARTIAL；总体验收仍不通过。');
replaceLine('- **建议：**', '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 B6 真正的版本回滚（或明确“补偿发布”语义并修正验收口径）、F5 旧消费方版本过渡、C8 部分授权逐节点校验、D4 生产出网/真实 provider；C 组（C1/C2/C3/C10/F6）已闭环；A1/A3/A8/A10/B2/C4/E4/G6/G7 已关闭，可作为 PR #76 更新依据。');
replaceLine('- B6 发布/回滚复核：', '- B6 发布/回滚复核：`b6-runtime-rollout/{report.md,result.json,final-check.json,run-b6.log}`、`b6-recheck/{verify-current.mjs,current-check.json,current-feature-row.png,verify-current.log}`；§29\n- C 组 PG 成功链：`addendum-19-c-group/report.md`、`addendum-19-c-group/section-30.md`、`round6-probes/data-c-retest/result-b.json`、`report-b.md`、`tools/round6-data-c-retest-b.mjs`；§30');

const section = fs.readFileSync(sectionPath, 'utf8').trim();
report = lines.join('\n').replace(/\s+$/, '') + '\n\n' + section + '\n';
fs.writeFileSync(reportPath, report);

console.log('coverage', JSON.stringify(coverage.summary));
console.log('findings', findings.findings.length, 'blocking', JSON.stringify(findings.blocking));
console.log('report lines', report.split(/\r?\n/).length);
