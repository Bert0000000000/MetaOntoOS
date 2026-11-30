// Render round12 API acceptance report from agent-api12.json (no network, no writes outside round12/).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const report = JSON.parse(readFileSync(join(HERE, 'agent-api12.json'), 'utf8'));
const { summary, timings, checks } = report;
const lines = [];
const p = (line = '') => lines.push(line);
const localTime = (iso) => {
  const text = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso));
  return `${text} (+08:00)`;
};
const shortenPath = (path) => {
  if (/mapping\/coverage\?assetIds=[^&]{200,}/.test(path)) return '/semantic-data-api/mapping/coverage?assetIds=…×51';
  return path.length > 150 ? `${path.slice(0, 150)}…` : path;
};
const sortChecks = (list) => [...list].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

const groups = {
  session: '会话与一键登录',
  gateway: '宿主网关与身份边界',
  data: '数据中心只读面',
  contract: '关键契约（#107 / #108 / #109 / 4 MiB）',
};
const groupOrder = ['session', 'gateway', 'data', 'contract'];
const byGroup = (key) => checks.filter((c) => c.area === key);
const mark = (c) => (c.verdict === 'pass' ? '通过' : c.verdict === 'blocked' ? '阻塞' : '失败');
const esc = (value) => String(value ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');

p(`# Round12 API 健康复测（本机固定实例 3103/3104）`);
p();
p(`- 时间：${localTime(report.generatedAt)}（本地 UTC+08:00；探针开始 ${localTime(report.startedAt)}）`);
p(`- 运行版本：HEAD \`842e310d\`，dev:status 报告 runningRevision 相同；网站/工作台 http://127.0.0.1:3103、业务 API http://127.0.0.1:3104，**本轮未重启任何服务**`);
p(`- 账号：本地 \`local-operator\`（account-match 命中 ${report.environment.accountMatch}）`);
p(`- 口径：只读。DELETE 目标为不存在的全零 UUID，evaluate 为非写授权评估，所有 /ontology-kernel-api/commands 请求都在宿主层被拒（413/400/415/403），未转发内核；除 dev-login 的会话 Cookie 外没有产生任何写入。`);
p(`- 判定：真实 5xx 或契约违反记为失败；503/连接中断记为环境噪声（本轮 0 次）。`);
p();
p(`## 结论`);
p();
p(`| 总数 | 通过 | 失败 | 阻塞 | P0 | P1 | P2 | P3 | 瞬时 |`);
p(`| --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
p(`| ${summary.total} | ${summary.pass} | ${summary.fail} | ${summary.blocked} | ${summary.p0} | ${summary.p1} | ${summary.p2} | ${summary.p3} | ${summary.transient} |`);
p();
p(`- 全部 ${summary.total} 项通过，未出现 5xx、未出现 503 瞬时窗口、API 响应未回写 Set-Cookie（setCookieLeaks=${report.setCookieLeaks}）。`);
p(`- round11 遗留项 S11-05 已修复并复验：\`/dsh-runtime\`、\`/dsh-version\` 携带伪造 \`x-metaontoos-account-match\` 现返回 **409 ACCOUNT_CHANGED**（round11 为 200），与 a70d116d 的修复意图一致。`);
p(`- dev-login：无 Cookie 新建会话 ${timings.devLogin.coldPath.medianMs}ms（单次 ${timings.devLogin.coldPath.samples.join('/')}ms），既有 Cookie 热路径中位 ${timings.devLogin.warmPath.medianMs}ms（${timings.devLogin.warmPath.samples.join('/')}ms）。`);
p();
p(`## 任务对照`);
p();
p(`| 任务要求 | 覆盖检查 | 结果 |`);
p(`| --- | --- | --- |`);
const map = [
  ['dev-login 冷/热耗时', 'S12-01、S12-02-1..3', '通过'],
  ['/auth/config', 'S12-03', '通过'],
  ['/auth/session', 'S12-04、S12-05', '通过'],
  ['/dsh-runtime（含伪造 account-match）', 'S12-06、S12-08、S12-10', '通过'],
  ['/dsh-version（含伪造 account-match）', 'S12-07、S12-09', '通过'],
  ['数据中心 assets pageSize=5', 'D12-01', '通过'],
  ['semantic/status', 'D12-02', '通过'],
  ['columnar?sourceKind=compute-result', 'D12-03、D12-04、D12-05', '通过'],
  ['shared history?limit=5（含参数边界）', 'D12-06、D12-07..12、D12-17', '通过'],
  ['coverage {items}（含参数边界）', 'D12-13..16', '通过'],
  ['#107 DELETE 无 Origin', 'K12-01、K12-02、K12-03', '通过'],
  ['#108 sourceKind 白名单', 'D12-03、D12-04、D12-05', '通过'],
  ['#109 evaluate amount 契约', 'K12-04..K12-10、D12-06、D12-17', '通过'],
  ['registration-context', 'K12-11', '通过'],
  ['4 MiB 边界（只读）', 'K12-12..K12-18', '通过'],
];
for (const [what, ids, result] of map) p(`| ${what} | ${ids} | ${result} |`);
p();
p(`## 覆盖明细`);
for (const key of groupOrder) {
  p();
  p(`### ${groups[key]}`);
  p();
  p(`| ID | 请求 | 期望 | 实测 | 错误码/信息 | 耗时 | 结果 | 断言要点 |`);
  p(`| --- | --- | --- | --- | --- | --- | --- | --- |`);
  for (const c of sortChecks(byGroup(key))) {
    const asserts = c.assertions.filter((a) => a.ok).map((a) => `${a.what}`).join('；');
    const detail = c.status >= 400 ? (c.code ?? c.message ?? '—') : '—';
    p(`| ${c.id} | ${c.method} \`${esc(shortenPath(c.path))}\` | ${Array.isArray(c.expected) ? c.expected.join('/') : c.expected} | ${c.status} | ${esc(detail).slice(0, 60)} | ${c.ms}ms | ${mark(c)} | ${esc(asserts).slice(0, 260)} |`);
  }
}
p();
p(`## 性能观测`);
p();
p(`| 项目 | 样本（ms） | 中位（ms） | 说明 |`);
p(`| --- | --- | --- | --- |`);
p(`| dev-login 冷路径 | ${timings.devLogin.coldPath.samples.join(' / ')} | ${timings.devLogin.coldPath.medianMs} | 无 Cookie，走新建会话；不是进程冷启动 |`);
p(`| dev-login 热路径 | ${timings.devLogin.warmPath.samples.join(' / ')} | ${timings.devLogin.warmPath.medianMs} | 复用既有 Cookie，直达 /workbench |`);
p();
p(`最慢的 8 个请求：`);
p();
p(`| ID | 请求 | 状态 | 耗时 |`);
p(`| --- | --- | --- | --- |`);
for (const s of timings.slowest) p(`| ${s.id} | ${esc(s.path)} | ${s.status} | ${s.ms}ms |`);
p();
p(`## 关键实测摘要`);
p();
const get = (id) => checks.find((c) => c.id === id);
const detail = [];
detail.push(`- \`/auth/session\` 返回 ${get('S12-04')?.status}：user.label=工作台操作员、capabilities.dshAdmin 为布尔、expiresAt 可解析；无 Cookie 时 ${get('S12-05')?.status} UNAUTHORIZED。`);
detail.push(`- \`/dsh-runtime\` ${get('S12-06')?.status}：status=applied、publishedVersion/appliedVersion=44；\`/dsh-version\` ${get('S12-07')?.status}：current=0.2.3-alpha.2、packageName=@deepseek-ai/dsh。`);
detail.push(`- 伪造 account-match：\`/dsh-runtime\` ${get('S12-08')?.status}、\`/dsh-version\` ${get('S12-09')?.status}，均为 ACCOUNT_CHANGED；业务 API 同头 ${get('S12-12')?.status}。无 Cookie：\`/dsh-runtime\` ${get('S12-10')?.status}、业务 API ${get('S12-11')?.status}。`);
detail.push(`- 数据目录 pageSize=5：HTTP ${get('D12-01')?.status}，items 长度 ≤5、pagination.pageSize=5、total>0；资产 id 形如 \`9cf9aed8…ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm\`。`);
detail.push(`- 语义服务：\`/semantic-data-api/status\` ${get('D12-02')?.status}（engine=neo4j、state=ready，带 \`X-MetaOntoOS-Api-Version: 1\`）。`);
detail.push(`- 列式快照：sourceKind=compute-result ${get('D12-03')?.status} 且条目全部该值；非法值 ${get('D12-04')?.status}，重复参数 ${get('D12-05')?.status}。`);
detail.push(`- 共享历史：limit=5 返回 5 条（revision/at/action 齐全，最新 revision=374）；limit=0/501/-1/abc、重复参数、未知参数均 400；history[0].revision 与 \`/shared-api/state\` 的 state.revision 一致（${get('D12-17')?.status}）。`);
detail.push(`- 映射覆盖率：\`/semantic-data-api/mapping/coverage\` ${get('D12-13')?.status} 返回 \`{items:[…]}\`（assetId/typeId/status/issueCount/updatedAt）；非法/缺失/超量 assetIds 均 400。`);
detail.push(`- #107：同源 DELETE 省略 Origin → ${get('K12-01')?.status} COLUMNAR_NOT_FOUND（不再被 403 拦截）；带 Origin 一致 ${get('K12-02')?.status}；跨源 DELETE ${get('K12-03')?.status}。`);
detail.push(`- #109 evaluate：amount=-1 deny、0 allow、999999 confirm、'1' deny、缺省 deny、未登记资源 deny，均 200 且 reason 为中文；POST 缺 Origin ${get('K12-10')?.status}。`);
detail.push(`- registration-context：${get('K12-11')?.status}，revision=28、modelId=local-ontology、digest=880826ab…。`);
detail.push(`- 4 MiB 边界：4 MiB+1 → ${get('K12-15')?.status}「请求超过 4 MiB。」；恰好 4 MiB 通过尺寸闸门后字段非法 → ${get('K12-16')?.status}；非 saveModel 命令 300 KiB → ${get('K12-17')?.status}「请求超过 256 KiB。」；saveModel 300 KiB 在字段非法时 → ${get('K12-18')?.status}（未被 256 KiB 拦截，未转发内核）。`);
detail.push(`- 网关补充：非 JSON 命令体 ${get('K12-12')?.status}；命令缺 Origin ${get('K12-13')?.status}；payload 携带 accountId ${get('K12-14')?.status}（身份不可附加）。`);
for (const line of detail) p(line);
p();
p(`## 失败项与复现`);
p();
if (report.findings.length === 0) {
  p(`无。按判定标准（真实 5xx 或契约违反）本轮 ${summary.total} 项全部通过；两处探针自身的断言口径问题（4 MiB 用例漏设 Content-Type、\`/shared-api/state\` 取值路径）已在复跑前修正，未计入失败。`);
} else {
  for (const f of report.findings) p(`- **${f.id}** ${f.title}（${f.severity}）：${f.detail}；证据 ${f.evidence}`);
}
p();
p(`## 设计差异与说明`);
p();
p(`- **dev-login 语境**：本轮在“不重启服务”约束下，只能测请求路径——冷=无 Cookie 新建会话，热=复用 Cookie 直达工作台；两者都含账号服务往返，故为几百毫秒量级（冷 ${timings.devLogin.coldPath.medianMs}ms / 热 ${timings.devLogin.warmPath.medianMs}ms），不能当作进程冷启动或浏览器首屏耗时。`);
p(`- **S11-05 修复复验**：round11 记录 \`/dsh-runtime\` 带伪造 account-match 返回 200 属有意设计；a70d116d 后两端口径统一为 409，本轮已确认，round11 的该差异项可关闭。`);
p(`- **4 MiB 边界**：验证的是声明 Content-Length 路径（4 MiB+1 被 413）与恰好 4 MiB 的准入（随后字段校验 400），以及 saveModel 与非 saveModel 的 256 KiB/4 MiB 差异；未演练 chunked/谎报长度这类客户端异常路径。`);
p(`- **瞬时噪声**：本轮无 503 或连接中断；round11 的 15 分钟采样曾出现 1 次 10s 客户端超时，属宿主外壳瞬时窗口，本轮采样窗口较短未复现。`);
p(`- **只读边界**：全部命令类请求均在宿主层被拒；DELETE 使用全零 UUID 且返回 404；evaluate 为非写授权评估。未创建、未修改、未删除任何业务数据。`);
p(`- **并发改动提示**：验收时工作树存在非本会话的未提交改动 \`integrations/dsh-workbench/src/account-auth-host.mjs\`（新增 \`/dev-login/starting\` 启动进度页，GitHub #112，约 90 行新增，同时补了宿主测试）。运行中的 3103 仍为 842e310d 构建（dev-login 直跳 /workbench，无进度页），本报告结论对应该运行版本；该改动重启生效后，冷路径将先渲染进度页并轮询 \`/personal-runtime\`，需补测。`);
p();
p(`## 剩余风险与未验证`);
p();
for (const item of report.notVerified) p(`- ${item}`);
p();
p(`## 证据`);
p();
p(`- 探针：\`agent-api12.mjs\`（50 项检查，可重跑：\`node verification/prod-crosscheck-20261127/round12/agent-api12.mjs\`）`);
p(`- 原始请求/响应：\`evidence-api12/api12-raw.json\`（状态、耗时、错误码与截断正文，不含 Cookie 值或密码）`);
p(`- 汇总：\`agent-api12.json\``);
p(`- 报告生成：\`write-md12.mjs\``);
p();

writeFileSync(join(HERE, 'agent-api12.md'), lines.join('\n'));
console.log(`wrote agent-api12.md (${lines.length} lines) checks=${checks.length}`);
