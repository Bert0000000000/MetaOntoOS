const fs = require('fs');
const path = require('path');
const dir = __dirname;
const reportPath = path.join(dir, 'report.md');
const coveragePath = path.join(dir, 'coverage.json');
const findingsPath = path.join(dir, 'findings.json');
const sectionPath = path.join(dir, 'addendum-24-round7', 'section-35.md');

const now = '2026-11-27T09:20:00+08:00';
const commit = '49bd1554ef63e63399e47070f4aca8625c9b13b4';
const runtime = 'f405c4af4ea741d43ed4576c27e7c205306843cb';

const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
function item(id) {
  const found = coverage.items.find((x) => x.id === id);
  if (!found) throw new Error('coverage item missing: ' + id);
  return found;
}
item('D1').status = 'PASS';
item('D1').evidence = [
  'acceptance/round7-verify.json：GET app acb6ec56… 200 published rev1，modelVersion=snapshot-5、objectVersion=1.1、form/task 1/1、publishedDefinition 602c01a8…',
  'acceptance/d1-authoring-ui.json / d1-authoring-publish.json / d1-authoring-*.png：应用中心 authoring draft→published，发布按钮与已发布状态可见',
  'backend/src/application/repository.ts appPublish→resolveProvider/openBoundObjectReader 对已发布快照校验对象/版本；全量 backend 583 tests/574 pass/0 fail/9 skip 回归',
];
item('D2').status = 'PASS';
item('D2').evidence = [
  'acceptance/d1d2-app-flow.json：proposal 0b7b1b4b… create/confirm/execute/compensate 均 200；execute succeeded 3 条写入；最终 compensated、3 条回退、executionId 05713527…/补偿 33cca4cc…、errorCode null',
  'acceptance/round7-verify.json：最终 proposal GET 200 status=compensated，compensation.reverted=3',
  '边界：补偿为成功后显式发起，未构造失败触发补偿（P3），不影响应用中心回执/补偿主路径 PASS',
];
item('D3').status = 'PASS';
item('D3').evidence = [
  'acceptance/d3-knowledge-source.json：无来源 422 KNOWLEDGE_SOURCE_REQUIRED；资产来源 9cf9aed8… 200 文档 6f41d4dc… sourceKind asset/sourceId/sourceDigest=0706b647…；不存在来源 422 INVALID_KNOWLEDGE_SOURCE',
  'acceptance/round7-verify.json：知识文档列表含 6f41d4dc…，sourceKind=asset；AI 员工绑定 23.1/snapshot-5',
  '未验证跨中心写/模型发布来源之外的知识接入路径；本轮仅验证手动/资产来源经数据中心准入（P3 边界）',
];
item('D4').evidence = [
  '§20 独立读回 d4-local/independent.json：ok succeeded/OK；429 PROVIDER_RATE_LIMITED；503 PROVIDER_UNAVAILABLE；timeout unknown/PROVIDER_TIMEOUT；未批准 origin 3139 MODEL_ORIGIN_NOT_APPROVED；5 资源 disabled；无 d4-local-secret-* 泄漏。',
  'd4-local/result.json checks 全 true，provider seen 仅 4 次已批准调用；backend/tests/ai-model-transport.test.ts 4/4 pass。',
  'backend/src/ai/model-network.ts 仅应用层 origin allowlist；未采集生产安全组/防火墙/代理与真实外部 provider 证据（ACC-032 P2）。',
  '环境已恢复：backend-config.json 无 modelNetwork/dataNetwork/3138/3139；3103/3104 healthy。',
];
item('F4').status = 'PARTIAL';
item('F4').evidence = [
  'acceptance/f4-ontology-binding.json：员工 18fa3696… ontology.version=23.1；97e7fdf0… ontology.version=snapshot-5；/ai-api/employees 与版本详情均 200，config.ontology 与顶层 ontology 一致',
  'acceptance/round7-verify.json：app modelVersion=snapshot-5；97e7 员工 snapshot-5；18fa 员工 23.1；各消费方读取自身绑定版本，无混用',
  '残余：无受控本体版本切换/回退后同一消费方行为对比；两个固定绑定不能替代 F4“切换/回退后”要求（ACC-028/ACC-046）',
];
item('F5').status = 'PASS';
item('F5').evidence = [
  'acceptance/f5-transition/result.json：旧 clone 6663ce52…（23.1/material）基线 2 行；新 68fdbe31…（snapshot-5/object-poc-finished-product）15 行；影响分析列出 5 个 data-service 且旧服务在列；同 consumer 新旧并存均可调用',
  'acceptance/f5-retired-runtime.json / round7-verify.json：显式退役后旧 6663 fresh invoke 410 SERVICE_RETIRED；新 68fd 200/15；恢复 f20b2cd6… 200/20（23.1/material）',
  '边界：旧服务“恢复”为等价恢复服务，不是原 6663 重新激活；满足可控过渡/恢复路径口径',
];
coverage.summary = { total: 53, pass: 51, partial: 2, blocked: 0, fail: 0 };
coverage.commit = commit;
coverage.headRevision = commit;
coverage.runtimeRevision = runtime;
coverage.productCommit = runtime;
coverage.updatedAt = now;
coverage.generatedAt = now;
coverage.note = 'Round7：D1/D2/D3/F5 PASS；D4/F4 PARTIAL；51 PASS / 2 PARTIAL / 0 BLOCKED / 0 FAIL；无 blocking。';

const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
function finding(id) {
  const f = findings.findings.find((x) => x.id === id);
  if (!f) throw new Error('finding missing: ' + id);
  return f;
}
const acc002 = finding('ACC-002');
acc002.title = 'D1/D2 已 PASS；F4 受控本体版本切换仍是残余（原应用纵切阻断解除）';
acc002.severity = 'P2';
acc002.status = 'PASS';
acc002.actual = 'Round7：应用中心 authoring draft→published rev1（snapshot-5/object 1.1，form/task 1/1）；proposal execute succeeded→compensated，3 条回退、回执/补偿 executionId 完整；D1/D2 升 PASS。F4 仍只有固定版本绑定，无受控切换/回退。';
acc002.evidence = [
  'acceptance/d1-authoring-ui.json / d1-authoring-publish.json：应用中心 draft→published rev1',
  'acceptance/d1d2-app-flow.json：proposal 0b7b1b4b… create/confirm/execute/compensate 200，最终 compensated、3 回退',
  'acceptance/f4-ontology-binding.json：app snapshot-5；员工 23.1/snapshot-5 各自一致；无切换演练',
];
acc002.blocking_reason = '';
acc002.resolution = 'D1/D2 于 §35 升 PASS；F4 残余转 ACC-028/ACC-046。';

const acc028 = finding('ACC-028');
acc028.title = 'F4 版本绑定已证；受控本体版本切换/回退仍未演练';
acc028.status = 'PARTIAL';
acc028.evidence = [
  'acceptance/f4-ontology-binding.json：app snapshot-5；员工 18fa=23.1、97e7=snapshot-5；版本详情一致',
  'acceptance/round7-verify.json：各消费方读取自身绑定版本，无混用',
  '残余：无同一消费方在受控本体版本切换/回退后的行为对比',
];
acc028.actual = '应用与 AI 同版本绑定及两个固定版本并存已证；没有执行受控本体版本切换/回退，因而无法验证“切换后消费方读到一致版本”。';
acc028.blocking_reason = '非阻断；F4 保持 PARTIAL，不因固定绑定放宽口径。';
acc028.resolution = '需补受控切换/回退演练后评估；当前不计 PASS。';

findings.findings.push({
  id: 'ACC-046',
  title: 'F4 缺受控本体版本切换/回退演练',
  severity: 'P2',
  blocking: false,
  status: 'PARTIAL',
  evidence: [
    'f4-ontology-binding 仅证明 app/employee 固定绑定；没有 switch/rollback 动作',
    'F4 原文要求“版本切换/回退后消费方读到一致版本”，固定并存不满足该时序',
  ],
  expected: '受控切换/回退本体版本后，同一应用/AI 消费方读取一致版本，不混用旧新。',
  actual: '无切换/回退后行为证据；F4 只能 PARTIAL。',
  repro: '在验收环境切换 active 本体版本或员工绑定，记录切换前后 app/AI 请求的 modelVersion/objectVersion 与读取结果；不得用两个固定员工替代。',
  suspected_files: ['backend/src/application', 'backend/src/ai', 'frontend/packages/workbench/src/features/application'],
  blocking_reason: '非阻断覆盖缺口；F4 不通过。',
  resolution: '',
});

findings.findings.push({
  id: 'ACC-047',
  title: '发布态设备明细经 object_instances；object_query published 绑定仍 422',
  severity: 'P2',
  blocking: false,
  status: 'PARTIAL',
  evidence: [
    'ai-published-device-list.json：snapshot-5/object-excel-demo-device-1015 返回 3 条 DEMO-E001/E002/E003，source asset/dataset/row/mappingRunId/batchId/inputDigest 完整',
    'round7-verify.json：DSH 工具返回 3 条实例与来源；agent 使用 object_instances samples/source',
    'object_query published 绑定仍 422 BOUND_SOURCE_UNAVAILABLE；ratedPower 单位由文本推断 kW',
  ],
  expected: '发布态设备明细可从正式 AI 工具稳定读取，来源/版本可追溯，不依赖未文档化降级。',
  actual: '设备明细内容与来源正确；但读取路径为 object_instances samples/source，object_query published 绑定不可用，属工具契约/绑定缺口。',
  repro: '询问“演练设备台账有哪些设备”；读取 ai-published-device-list.json；直接调用 published object_query 观察 422 BOUND_SOURCE_UNAVAILABLE。',
  suspected_files: ['integrations/dsh-workbench', 'backend/src/ontology', 'backend/src/ai'],
  blocking_reason: '非阻断 P2；不影响设备明细真实性，但需统一工具契约。',
  resolution: '',
});

findings.commit = commit;
findings.runtimeRevision = runtime;
findings.generatedAt = now;
findings.blocking = [];
findings.note = 'Round7：D1/D2/D3/F5 PASS；D4/F4 PARTIAL；47 findings。';

fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n');
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n');

let text = fs.readFileSync(reportPath, 'utf8');
const lines = text.split(/\r?\n/);
function replaceOnce(prefix, next) {
  const i = lines.findIndex((l) => l.startsWith(prefix));
  if (i < 0) throw new Error('report line not found: ' + prefix);
  lines[i] = next;
}
function insertBefore(prefix, rows) {
  const i = lines.findIndex((l) => l.startsWith(prefix));
  if (i < 0) throw new Error('insert anchor not found: ' + prefix);
  lines.splice(i, 0, ...rows);
}

replaceOnce('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据 HEAD；产品代码与运行态 `f405c4af4ea741d43ed4576c27e7c205306843cb` 一致）。Round7 只读复核；验收期间只写 acceptance/，未改产品代码。');
replaceOnce('- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=currentRevision=2e72', '- 运行态：3103/3104 healthy；`currentRevision=49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据文档 HEAD），`runningRevision=f405c4af4ea741d43ed4576c27e7c205306843cb`（产品构建）。Round7 D1/D2/D3/F5 独立复签 PASS；D4/F4 保持 PARTIAL。');
replaceOnce('**一句话结论：', '**一句话结论：Round7 独立复核 D1/D2/D3/F5 升 PASS：应用中心 authoring+publish、proposal execute→compensated、知识接入来源校验、F5 旧服务退役 410/新 snapshot-5 15 行/恢复 20 行均有运行态证据；D4 生产出网/真实 provider 与 F4 受控本体版本切换仍无证据，保持 PARTIAL。当前 A–G 为 51 PASS / 2 PARTIAL / 0 BLOCKED / 0 FAIL，无 blocking finding，但未满足“所有 P0/P1 通过”，总体验收仍为“不通过”。');
replaceOnce('| PASS | 47 |', '| PASS | 51 |');
replaceOnce('| PARTIAL | 6 |', '| PARTIAL | 2 |');
replaceOnce('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Round7 D1/D2/D3/F5 于 §35 升 PASS；剩余 PARTIAL 为 D4、F4。');
replaceOnce('- `通过` 要求 A–G 所有 P0/P1 通过；', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 51 PASS / 2 PARTIAL / 0 BLOCKED，D4/F4 仍未通过，不满足。');
replaceOnce('- `有条件通过` 仅允许', '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；D4 生产出网/真实 provider 与 F4 受控版本切换属核心覆盖缺口，不能按“低风险 P2”处理，故不满足。');
replaceOnce('- `不通过` 的核心事实：', '- `不通过` 的核心事实：Round7 D1/D2/D3/F5 已升 PASS；但 D4 生产出网/真实 provider 与 F4 受控本体版本切换仍未通过，按“所有 P0/P1 通过”门槛不能判定通过。');
replaceOnce('| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 |', '| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 | PASS | §35：应用 acb6ec56… published rev1，modelVersion snapshot-5/object 1.1，form/task 1/1；`d1-authoring-ui/publish`；appPublish 经 resolveProvider/openBoundObjectReader 校验已发布快照 |');
replaceOnce('| D2 业务写经应用中心、回执/补偿 |', '| D2 业务写经应用中心、回执/补偿 | PASS | §35：proposal 0b7b1b4b… create/confirm/execute/compensate 均 200，最终 compensated、3 条回退、两个 executionId、errorCode null；补偿为成功后显式发起（P3） |');
replaceOnce('| D3 AI 员工/知识库/模型、知识接入经数据中心 |', '| D3 AI 员工/知识库/模型、知识接入经数据中心 | PASS | §35：无来源 422 KNOWLEDGE_SOURCE_REQUIRED；资产来源 200 文档 6f41d4dc… sourceId/sourceDigest；不存在来源 422 INVALID_KNOWLEDGE_SOURCE；独立读回文档列表含资产来源 |');
replaceOnce('| D4 AI 失败/超时/限流、密钥不回显、出网策略 |', '| D4 AI 失败/超时/限流、密钥不回显、出网策略 | PARTIAL | §35/§20：本地 429/503/timeout/origin/secret PASS；`model-network.ts` 仅应用层 allowlist；生产安全组/防火墙/代理与真实 provider 未验证（ACC-008/032） |');
replaceOnce('| F4 应用/AI 同本体版本、切换一致 |', '| F4 应用/AI 同本体版本、切换一致 | PARTIAL | §35：app snapshot-5；员工 18fa=23.1、97e7=snapshot-5，版本详情一致；无受控本体版本切换/回退后同消费方对比（ACC-028/046） |');
replaceOnce('| F5 影响分析→发布新版本→旧消费方过渡 |', '| F5 影响分析→发布新版本→旧消费方过渡 | PASS | §35：旧 6663 23.1 基线 2 行；新 68fd snapshot-5 15 行；影响列 5 个 data-service；退役 410 SERVICE_RETIRED；恢复 f20b 20 行；同 consumer 并存/迁移 |');

replaceOnce('当前 **无 blocking findings**；下表保留本轮已收窄/关闭的关键项', '当前 **无 blocking findings**；Round7 后 D1/D2/D3/F5 已 PASS，D4/F4 保持 PARTIAL；下表保留关键项与残余，均不阻断。');
replaceOnce('> 当前 **无 blocking findings**。A3 于 §23', '> 当前 **无 blocking findings**。Round7 D1/D2/D3/F5 于 §35 升 PASS；F4/D4 仍 PARTIAL；总体仍不通过。');
replaceOnce('- **本轮修复复核：通过。**', '- **本轮修复复核：通过。** Round7 追加：D1 应用 authoring/publish、D2 业务写回执/补偿、D3 数据来源知识接入、F5 旧消费方退役/恢复均独立复签 PASS；全量 backend 583/574/0/9 回归。');
replaceOnce('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **51 PASS / 2 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；剩余 PARTIAL 为 D4（生产出网/真实 provider）与 F4（受控版本切换/回退）；总体验收仍不通过。');
replaceOnce('- **是否满足“有条件通过”：否。**', '- **是否满足“有条件通过”：否。** D4/F4 为核心覆盖缺口，不是“仅外部 Billing/已登记低风险 P2”的唯一残留，不能按低风险 P2 处理。');
replaceOnce('- **建议：**', '- **建议：** PR #76 不能改为“通过”；可把统计更新为 51 PASS / 2 PARTIAL，并在合并说明保留 D4 生产出网/真实 provider 与 F4 受控版本切换两项残余；生产就绪前必须补齐。');

insertBefore('## 7. 实际运行的命令与结果', [
  '| ACC-046 F4 受控版本切换/回退 | 两个固定绑定不等于切换后行为；无同消费方切换/回退对比 | P2；补受控切换/回退演练 |',
  '| ACC-047 object_query published 422 | 发布态设备明细经 object_instances samples/source；object_query published 绑定仍 422 BOUND_SOURCE_UNAVAILABLE | P2；统一工具契约或明确降级口径 |',
]);
insertBefore('## 10. Addendum 2026-11-26T03:10+08:00', [
  '- Round7 独立复核：`round7-verify.mjs` / `round7-verify.json`、`round7-inspect.cjs`、`d1-authoring-ui.json`、`d1-authoring-publish.json`、`d1d2-app-flow.json`、`d3-knowledge-source.json`、`f4-ontology-binding.json`、`f5-transition/result.json`、`f5-retired-runtime.json`、`ai-published-device-list.json`、`ai-device-list-published.png`、`backend-full-round7.log`；`addendum-24-round7/report.md`、`section-35.md`。',
]);

const section = fs.readFileSync(sectionPath, 'utf8').trimEnd();
text = lines.join('\n').trimEnd() + '\n\n' + section + '\n';
fs.writeFileSync(reportPath, text);

const updatedCoverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const updatedFindings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
console.log('coverage', JSON.stringify(updatedCoverage.summary));
console.log('statuses', ['D1','D2','D3','D4','F4','F5'].map((id) => id + '=' + updatedCoverage.items.find((x) => x.id === id).status).join(','));
console.log('findings', updatedFindings.findings.length, 'blocking', JSON.stringify(updatedFindings.blocking));
console.log('report_lines', fs.readFileSync(reportPath, 'utf8').split(/\r?\n/).length);
