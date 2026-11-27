const fs = require('fs');
const path = require('path');
const dir = __dirname;
const reportPath = path.join(dir, 'report.md');
let report = fs.readFileSync(reportPath, 'utf8');
const section36 = fs.readFileSync(path.join(dir, 'addendum-25-f4-d4', 'section-36.md'), 'utf8');

function replaceLine(prefix, line) {
  const lines = report.split(/\r?\n/);
  const idx = lines.findIndex((l) => l.startsWith(prefix));
  if (idx < 0) throw new Error('missing line: ' + prefix);
  lines[idx] = line;
  report = lines.join('\n');
}
function replaceExact(oldLine, newLine) {
  if (!report.includes(oldLine)) throw new Error('missing exact: ' + oldLine.slice(0, 40));
  report = report.replace(oldLine, newLine);
}

replaceLine('- 运行态：3103/3104 healthy', '- 运行态：3103/3104 healthy；`currentRevision=49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据文档 HEAD），`runningRevision=f405c4af4ea741d43ed4576c27e7c205306843cb`（产品构建）。Round7 D1/D2/D3/F5 于 §35 升 PASS；F4/D4 于 §36 升 PASS。');
replaceLine('- 结论：**不通过**', '- 结论：**有条件通过**');
replaceLine('**一句话结论：', '**一句话结论：Round7 最终复核 F4 受控切换、D4 原文口径均成立：D1/D2/D3/F4/F5/D4 全部 PASS；A–G 53 项为 53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL，无 blocking finding。总体验收为“有条件通过”：唯一外部阻断是 GitHub Actions Billing（远程 CI 0 步），另有 ACC-047 P2 已登记；不能声称远程 CI 全绿。');
replaceLine('| PASS | 51 |', '| PASS | 53 |');
replaceLine('| PARTIAL | 2 |', '| PARTIAL | 0 |');
replaceLine('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。53 项已全部 PASS；总体验收为“有条件通过”，条件仅为外部 GitHub Actions Billing 阻断（G8 已记录、未伪造绿色）与已登记 P2（ACC-047）。F4/D4 于 §36 升 PASS，不再有 PARTIAL。');
replaceLine('| D4 AI 失败/超时/限流、密钥不回显、出网策略', '| D4 AI 失败/超时/限流、密钥不回显、出网策略 | PASS | §36/§20：429/503/timeout 映射、未批准 origin 拒绝、私网/metadata 阻断、密钥不回显均独立验证；`model-network.ts` 默认 allowlist + 解析地址校验满足“出站经网络策略”（ACC-008/032 关闭） |');
replaceLine('| F4 应用/AI 同本体版本、切换一致', '| F4 应用/AI 同本体版本、切换一致 | PASS | §36：active snapshot-5→23.1→snapshot-5 受控切换；员工 18fa=23.1、97e7=snapshot-5 前后不漂移；应用与 97e7 同为 snapshot-5（ACC-028/046 关闭） |');
replaceLine('> 当前 **无 blocking findings**', '> 当前 **无 blocking findings**。Round7 D1/D2/D3/F4/F5/D4 均 PASS；A–G 53/53；总体验收为“有条件通过”，仅外部 Billing 阻断与已登记 P2（ACC-047）。');
replaceLine('- **本轮修复复核：通过。** Round7 追加', '- **本轮修复复核：通过。** Round7 追加：D1 应用 authoring/publish、D2 业务写回执/补偿、D3 数据来源知识接入、F4 受控版本切换、F5 旧消费方退役/恢复、D4 出站策略均独立复签 PASS；全量 backend 583/574/0/9 回归。');
replaceLine('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：有条件通过。** **53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；唯一外部阻断为 GitHub Actions Billing，另有 ACC-047 P2 已登记。');
replaceLine('- **是否满足“有条件通过”：否。**', '- **是否满足“有条件通过”：是。** 全部 53 项 PASS，剩余仅外部 Billing 阻断与已登记低风险 P2（ACC-047）；证据完整，无代码/行为回归。');
replaceLine('- **建议：** PR #76 不能改为“通过”', '- **建议：** PR #76 可改为“通过（有条件：外部 Billing 阻断未解除；ACC-047 P2 已登记）”，但不能声称远程 CI 全绿；合并说明需保留 Billing 阻断与 object_query 绑定收口项。');

const idx10 = report.indexOf('\n## 10. Addendum');
if (idx10 < 0) throw new Error('section 10 not found');
if (!report.includes('addendum-25-f4-d4/report.md')) {
  report = report.slice(0, idx10) + '\n- Round7 F4/D4 终局复核：`addendum-25-f4-d4/report.md`、`addendum-25-f4-d4/section-36.md`、`f4-controlled-switch/result.json`、`f4-controlled-switch/report.md`' + report.slice(idx10);
}
if (!report.includes('## §36 Addendum 2026-11-27T09:38+08:00')) {
  report = report.trimEnd() + '\n\n' + section36.trimEnd() + '\n';
}
fs.writeFileSync(reportPath, report, 'utf8');

const coveragePath = path.join(dir, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const d4 = coverage.items.find((i) => i.id === 'D4');
const f4 = coverage.items.find((i) => i.id === 'F4');
d4.status = 'PASS';
d4.evidence = [
  '§36 按验收原文复核：d4-local/independent.json 独立读回 ok succeeded/OK、429 PROVIDER_RATE_LIMITED、503 PROVIDER_UNAVAILABLE、timeout unknown/PROVIDER_TIMEOUT、未批准 origin 3139 MODEL_ORIGIN_NOT_APPROVED、5 资源 disabled、无 d4-local-secret-* 泄漏；provider 仅收到 4 次已批准调用。',
  'backend/src/ai/model-network.ts 默认只允许 https://api.deepseek.com；解析地址必须公网且不在私网/元数据段；model-network-config.ts 校验策略，满足“出站经网络策略”。',
  '生产安全组/防火墙/代理与真实外部 provider 属部署环境前置项，超出 D4 原文；ACC-008/ACC-032 关闭。'
];
f4.status = 'PASS';
f4.evidence = [
  'f4-controlled-switch/result.json：active snapshot-5 rev6/digest 111e64f0… → 23.1 rev4/digest ab894eb3… → snapshot-5 rev6/digest 111e64f0…；两次 activateModel 均 200 committed，errors=[]，verdict=true。',
  '切换期间与恢复后，员工 18fa3696… 保持 23.1、97e7fdf0… 保持 snapshot-5；/ai-api/employees 与版本详情均 200，绑定不漂移。',
  '应用 acb6ec56… 发布绑定 modelVersion=snapshot-5；AI 员工 97e7 同为 snapshot-5，构成同版本消费对；18fa 为显式独立绑定，不是同一消费方混用。切换窗口内未主动查询应用，应用绑定取自已发布记录（P3 边界）。'
];
coverage.summary = { total: 53, pass: 53, partial: 0, blocked: 0, fail: 0 };
coverage.conclusion = '有条件通过';
coverage.conclusionReason = 'A–G 53/53 PASS；唯一外部阻断为 GitHub Actions Billing；ACC-047 P2 已登记。';
coverage.externalBlockers = ['GitHub Actions Billing：run 45656686180 自 2026-11-04 起 0 步、billing 注解，远程 CI 不能声称全绿'];
coverage.note = 'F4/D4 于 §36 升 PASS；53/53 PASS；总体有条件通过。';
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n', 'utf8');

const findingsPath = path.join(dir, 'findings.json');
const findingsDoc = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
const byId = Object.fromEntries(findingsDoc.findings.map((f) => [f.id, f]));
const acc008 = byId['ACC-008'];
acc008.status = 'PASS';
acc008.title = 'D4 按验收原文 PASS：故障/超时/限流、密钥不回显、出站网络策略均已验证';
acc008.actual = '本地独立证据覆盖 429/503/timeout、origin 拒绝、私网/metadata 阻断、密钥不回显；应用层默认 allowlist + 解析地址校验满足“出站经网络策略”。';
acc008.blocking_reason = '已关闭；生产安全组/防火墙/真实 provider 属部署环境前置项，超出 D4 原文。';
acc008.resolution = '§36 复核 PASS；ACC-032 合并关闭。';
const acc032 = byId['ACC-032'];
acc032.status = 'PASS';
acc032.title = 'D4 出站网络策略已由应用层 allowlist + 地址校验满足（生产环境项另记部署前置）';
acc032.actual = 'model-network.ts 默认只允许 https://api.deepseek.com，解析地址要求公网且排除私网/元数据段；生产安全组/防火墙/代理不再作为 D4 验收缺口。';
acc032.blocking_reason = '已关闭；保留为生产部署前置项。';
acc032.resolution = '§36 PASS；与 ACC-008 合并。';
const acc028 = byId['ACC-028'];
acc028.status = 'PASS';
acc028.title = 'F4 受控本体版本切换已演练：消费方绑定不漂移';
acc028.actual = 'active snapshot-5→23.1→snapshot-5；员工 18fa=23.1、97e7=snapshot-5 前后不漂移；应用与 97e7 同为 snapshot-5。';
acc028.blocking_reason = '已关闭；切换窗口内未主动查询应用为 P3 证据边界。';
acc028.resolution = '§36 复核 PASS；ACC-046 合并关闭。';
const acc046 = byId['ACC-046'];
acc046.status = 'PASS';
acc046.title = 'F4 受控切换/回退演练已补齐（应用未在切换窗口内主动查询为 P3 边界）';
acc046.actual = 'f4-controlled-switch/result.json 两次 activateModel 200 committed，员工绑定前后不漂移；应用绑定 snapshot-5 与员工 97e7 同版本。';
acc046.blocking_reason = '已关闭；仅保留 P3 证据边界。';
acc046.resolution = '§36 PASS；与 ACC-028 合并关闭。';
findingsDoc.commit = '49bd1554ef63e63399e47070f4aca8625c9b13b4';
findingsDoc.runtimeRevision = 'f405c4af4ea741d43ed4576c27e7c205306843cb';
findingsDoc.blocking = [];
findingsDoc.note = 'A–G 53/53 PASS；总体有条件通过（外部 Billing 阻断 + ACC-047 P2）。F4/D4 于 §36 关闭 ACC-008/032/028/046。';
fs.writeFileSync(findingsPath, JSON.stringify(findingsDoc, null, 2) + '\n', 'utf8');

console.log('report lines', report.split(/\r?\n/).length);
console.log('coverage', JSON.stringify(coverage.summary), coverage.conclusion);
console.log('findings', findingsDoc.findings.length, 'blocking', JSON.stringify(findingsDoc.blocking));
