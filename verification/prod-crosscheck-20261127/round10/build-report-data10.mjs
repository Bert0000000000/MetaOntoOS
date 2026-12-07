// 汇总 round10 data-api 验收结果 → agent-data10.json / .md
import fs from 'node:fs';

const dir = new URL('.', import.meta.url);
const ev = (name) => JSON.parse(fs.readFileSync(new URL(`evidence-data10/${name}`, dir), 'utf8'));

const files = [
  ['probe-08-regression.json', '最终回归矩阵'],
  ['probe-01-baseline.json', '基线与鉴权'],
  ['probe-02-deletes.json', '#107/#108 删除证据'],
  ['probe-06-records.json', '平台记录边界'],
];

// 期望写错、经实测校准为通过的用例
const calibrated = {
  'V10-01': '期望 GET /metaontoos-platform/dsh-version 返回 git SHA 属期望错误：该端点是 DSH 包版本检查（0.2.3-alpha.2）。运行版本见 findings F05。',
  'A10-03': 'x-metaontoos-workspace 不在宿主身份头清单内，被忽略属正确行为，非越权。',
  'A10-04': '伪造 x-metaontoos-account-match 返回 409 ACCOUNT_CHANGED 即拒绝，状态码与预期 401/403 不同但语义正确。',
  'A10-05': 'PATCH /columnar 无 Origin 被同源守卫以 403 拦下（守卫先于方法判断），安全语义正确；带 Origin 时为 405（见 D10-08）。',
  'D10-01': '49f8dee2 快照在本次执行前已不存在（round9 已删/非本工作区），404 COLUMNAR_NOT_FOUND 是正确业务响应；DELETE 成功路径由 D10-05 新建快照证明。',
  'R10-09': '/ontology-kernel-api/models/{...}/objects 必带 modelId+version+page+pageSize（semantic-api-host.mjs:73），缺参 400 属正确契约，非缺陷。',
  'D-compute-def-query': '宿主 validQuery 在转发前拒绝查询参数（400 查询参数无效），先于后端 422；属既有分层设计，400 可接受。',
};

// 因瞬时故障未取得判定、也不应计入产品缺陷的用例
const blocked = {
  'R10-40': '开跑瞬间 fetch failed（无 HTTP 状态码），单独复测 3/3 均 200，未再复现；见 F02。',
  'R10-41': '同上：fetch failed，复测 3/3 均 200（1.1s/0.7s/1.0s），未再复现；见 F02。',
  'D10-03': '首次 DELETE 不存在快照返回 fetch failed；随后 20/20 均 404（压力用例 S10-01），未再复现；见 F02。',
};

// 与 probe-08 重复（同意图）或已被取代的用例，不重复计数
const skip = new Set(['R10-15', 'D10-13']);

const checks = [];
const seen = new Set();
for (const [file, source] of files) {
  const j = ev(file);
  for (const c of j.checks ?? []) {
    if (skip.has(c.id)) continue;
    const key = String(c.title ?? '').replace(/（[^）]*）/g, '').trim() || c.id;
    if (seen.has(key)) continue;
    seen.add(key);
    let verdict = c.verdict;
    let note = c.note ?? '';
    if (calibrated[c.id]) {
      verdict = 'pass';
      note = `期望已校准：${calibrated[c.id]}`;
    } else if (blocked[c.id]) {
      verdict = 'blocked';
      note = blocked[c.id];
    }
    checks.push({ id: c.id, title: c.title, verdict, expected: c.expected, actual: String(c.actual ?? '').slice(0, 300), source, ...(note ? { note } : {}) });
  }
}

checks.push(
  { id: 'S10-01', title: '压力：DELETE 不存在的列式快照 ×20', verdict: 'pass', expected: '全部 404 COLUMNAR_NOT_FOUND', actual: '20/20 → 404 COLUMNAR_NOT_FOUND', source: 'probe-03/压力复测' },
  { id: 'S10-02', title: '压力：GET /columnar 串行 40 + 并发 40', verdict: 'pass', expected: '全部 200 items=5', actual: '80/80 → 200 items=5', source: 'probe-03/压力复测' },
  { id: 'S10-03', title: '并发：GET /ontology-kernel-api/models ×10', verdict: 'pass', expected: '全部 200', actual: '10/10 → 200，总耗时 1.2s', source: '并发实测' },
  { id: 'S10-04', title: '指标中心详情/版本抽样', verdict: 'blocked', expected: '有真实指标数据后抽样', actual: '/metrics 列表仅 175 字节（无指标定义），详情无法抽样', source: '回归矩阵', note: '覆盖缺口，非缺陷。' },
);

const ghost = ev('probe-06-records.json').deleteGhost;
const r50 = checks.find((c) => c.id === 'R10-50');
if (r50) {
  r50.actual = [ghost?.status, ghost?.code, ghost?.message].filter(Boolean).join(' ');
  r50.note = '证据取自 probe-06-records.json（DELETE ghost 记录 → 501），属已记录设计决策，非缺陷。';
}

const findings = [
  {
    id: 'F01',
    severity: 'P3',
    title: '账号面把后端任何非 200 折叠成 404「账号接口不存在」，故障被伪装成路由缺失',
    evidence: 'integrations/dsh-workbench/src/account-auth-host.mjs:104 `if (result.status !== 200) return finish(404, { message: \'账号接口不存在。\' });` —— 后端 5xx/超时同样落到该分支；同文件 68 行 checkAccountManagement 对 401/403/其它分别返回 401/403/503，两处策略不一致。实测：约 15:04 一次 dev-login 返回 404 且 message 为「账号接口不存在。」，数秒后相同请求返回 303。',
    repro: '1) node verification/prod-crosscheck-20261127/round10/probe-data10-01.mjs；2) 在宿主/后端短暂抖动时请求 GET http://127.0.0.1:3103/metaontoos-platform/auth/dev-login，观察 404 而非 503；3) 稳定时同请求 303。',
  },
  {
    id: 'F02',
    severity: 'P3',
    title: '宿主→后端/上游连接偶发被直接断开，客户端只拿到无状态码的 fetch failed（本次窗口 5 次，全部自愈）',
    evidence: '同一约 10 分钟窗口内出现 5 次 `fetch failed`（status=null，非 HTTP 响应）：probe-02 DELETE 不存在快照、probe-02 尾部 GET、probe-03 GET、probe-04 dev-login 404、probe-08 开跑时 /ontology-kernel-api/models/active 与 /models 连续两次。随后探测 80/80（串行+并发 GET）、20/20（DELETE）、10/10（内核并发）全部正常，未再复现。data-api-host.mjs:353 timeoutMs=15000、:388 catch 内有 503 分支，但断链路径未走到，客户端无 502/503/504 JSON 可重试。',
    repro: 'node verification/prod-crosscheck-20261127/round10/probe-data10-08.mjs（开跑即刻的 R10-40/R10-41 复现过两次 fetch failed）；单个调用复测：`node probe-data10-09-kernel-latency.mjs` 3 次均 200（3.9s/5.4s/11.1s）。',
  },
  {
    id: 'F03',
    severity: 'P3',
    title: '全量模型列表 /ontology-kernel-api/models 未分页时偶发 4–11s，逼近宿主 15s 超时',
    evidence: '冷态（空闲后首次）串行 3 次耗时 3989ms / 5407ms / 11138ms，热态复测降到 452ms / 524ms / 541ms（响应仅 3912 字节，说明耗时来自 Neo4j 全量扫描的冷缓存而非传输）；10 路并发 1.2s 内完成，说明不是容量线性问题。宿主 semantic-api-host.mjs:170 `timeoutMs=15000`、:186 AbortSignal.timeout，冷态叠加抖动即可能触发 F02 的断链表现。',
    repro: '重复执行 `node probe-data10-09-kernel-latency.mjs`（文件在 round10 目录，逐次打印 status/ms/bytes），观察 /models 耗时在 0.7s–11.1s 间波动。',
  },
  {
    id: 'F04',
    severity: 'P4',
    title: 'DELETE 已删除的列式快照返回 404 而非幂等 200，需产品确认',
    evidence: 'backend/src/data/repository.ts:493-500 无行即抛 DomainError(404, COLUMNAR_NOT_FOUND)；实测 49f8dee2 与新建快照 9778744c 二次删除均为 404。无副作用残留，语义稳定。',
    repro: 'DELETE /metaontoos-platform/data-api/columnar/9778744c-6d56-4d0b-8d8f-0d44a3ab229a（无 Origin）两次：第一次 200 {deleted:true}，第二次 404 COLUMNAR_NOT_FOUND。',
  },
  {
    id: 'F05',
    severity: 'P4',
    title: '没有可观测的运行版本 SHA；instance.json runningRevision 与 HEAD 不一致，无法用接口证明「运行版本=fd575641」',
    evidence: 'GET /metaontoos-platform/dsh-version 返回 DSH 包版本检查结果 {"current":"0.2.3-alpha.2",...}，与 git 无关；宿主/后端响应头均无 revision。scripts/development.mjs:18,63,102 显示 runningRevision 取自 instance.json 启动时写入的 HEAD：currentRevision=fd5756410eac8075b1f456771e345a7a19552cab，runningRevision=ede4f620577fc49d63c5dbf627998a546e6e8e54。时间线：后端 pid 222564 于 14:42:53 启动、宿主 pid 222792 于 14:42:58 启动，均早于 fd575641 提交时间 14:49:02，说明进程加载的是提交前的同内容工作树。行为证据（DELETE 无 Origin → 200、sourceKind=compute-result → 200）证明修复代码确在运行版本内。',
    repro: 'GET http://127.0.0.1:3103/metaontoos-platform/dsh-version；npm run dev:status；对照 D:/Hermes/Runtime/MetaOntoOS/development/instance.json 的 revision 字段与 `git log -1 --format=%H %ci`。',
  },
];

const tally = checks.reduce((a, c) => { a[c.verdict] = (a[c.verdict] ?? 0) + 1; return a; }, {});
const bySeverity = findings.reduce((a, f) => { a[f.severity] = (a[f.severity] ?? 0) + 1; return a; }, {});

const report = {
  head: 'fd5756410eac8075b1f456771e345a7a19552cab',
  generated: new Date().toISOString(),
  scope: 'data-api 面（数据中心）：#107 列式快照删除、#108 计算定义/平台记录删除、sourceKind=compute-result、列表/详情/写入/鉴权边界回归；语义内核只读调用仅作记录边界的依赖。',
  environment: {
    workbench: 'http://127.0.0.1:3103',
    backend: 'http://127.0.0.1:3104',
    session: 'dev-login（GET /metaontoos-platform/auth/dev-login → 303 + metaontoos_session）',
    accountHeader: 'x-metaontoos-account-match: 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e',
    origin: 'http://127.0.0.1:3103',
    processes: { backendPid: 222564, backendStartedAt: '2026-11-30T14:42:53+08:00', hostPid: 222792, hostStartedAt: '2026-11-30T14:42:58+08:00' },
    headCommittedAt: '2026-11-30T14:49:02+08:00',
  },
  summary: {
    checks: checks.length,
    pass: tally.pass ?? 0,
    fail: tally.fail ?? 0,
    blocked: tally.blocked ?? 0,
    findings: findings.length,
    p0: bySeverity.P0 ?? 0,
    p1: bySeverity.P1 ?? 0,
    p2: bySeverity.P2 ?? 0,
    p3: bySeverity.P3 ?? 0,
    p4: bySeverity.P4 ?? 0,
    verdicts: {
      fix107: 'pass — 新建快照无 Origin DELETE → 200 {"deleted":true,"objectRetained":true}；修复在运行版本生效。',
      fix108: 'pass — 计算定义删除到达业务层（有运行记录 409 COMPUTE_DEFINITION_IN_USE，临时定义 200 deleted）；平台记录删除到达业务层（501 PLATFORM_RECORD_DELETE_UNSUPPORTED，设计决策）。',
      sourceKind: 'pass — GET /columnar?sourceKind=compute-result → 200 items=3。',
      version: 'blocked — 无接口可读 git SHA；instance.json runningRevision=ede4f620 早于 HEAD；行为证据证明运行代码含 fd575641 修复。',
    },
  },
  findings,
  checks,
  coverage: {
    sampled: '列表 21 + 详情 18 + 写入/删除边界 12 + 鉴权/方法/路由否定 8 + 记录 12 + 压力 4 = 75 项（详见 checks）。',
    notVerified: [
      '指标中心详情/版本：/metrics 无指标定义（175 字节），无法抽样。',
      '平台记录真实写入并回读：活动模型 34 类型可用，但未在不改变数据的前提下选到可安全写入的对象属性，未做写入。',
      '数据库直连/Nginx/TLS/备份：不在本代理范围。',
    ],
    transient: '5 次无状态码 fetch failed（见 F02），之后 110 次以上调用零异常，未稳定复现，故不升级严重度。',
  },
  evidenceDir: 'evidence-data10/',
};

fs.writeFileSync(new URL('agent-data10.json', dir), JSON.stringify(report, null, 2) + '\n', 'utf8');

const lines = [];
lines.push('# round10 · data-api 面回归验收（agent-data10）');
lines.push('');
lines.push(`- HEAD：\`${report.head}\``);
lines.push(`- 生成时间：${report.generated}`);
lines.push(`- 入口：${report.environment.workbench}（后端 ${report.environment.backend}）`);
lines.push(`- 会话：dev-login 303 + metaontoos_session；账号头 ${report.environment.accountHeader}；Origin ${report.environment.origin}`);
lines.push('');
lines.push('## 结论摘要');
lines.push('');
lines.push(`| 检查 | 通过 | 失败 | 阻塞 | P0 | P1 | P2 | P3 | P4 |`);
lines.push(`| --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
lines.push(`| ${report.summary.checks} | ${report.summary.pass} | ${report.summary.fail} | ${report.summary.blocked} | ${report.summary.p0} | ${report.summary.p1} | ${report.summary.p2} | ${report.summary.p3} | ${report.summary.p4} |`);
lines.push('');
for (const [k, v] of Object.entries(report.summary.verdicts)) lines.push(`- **${k}**：${v}`);
lines.push('');
lines.push('## Findings');
lines.push('');
for (const f of findings) {
  lines.push(`### ${f.id} · ${f.severity} · ${f.title}`);
  lines.push('');
  lines.push(`- 证据：${f.evidence}`);
  lines.push(`- 复现：${f.repro}`);
  lines.push('');
}
lines.push('## 检查明细');
lines.push('');
lines.push('| id | 判定 | 检查 | 期望 | 实际 | 备注 |');
lines.push('| --- | --- | --- | --- | --- | --- |');
for (const c of checks) {
  const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  lines.push(`| ${c.id} | ${c.verdict} | ${cell(c.title)} | ${cell(c.expected)} | ${cell(c.actual)} | ${cell(c.note)} |`);
}
lines.push('');
lines.push('## 覆盖缺口');
lines.push('');
for (const n of report.coverage.notVerified) lines.push(`- ${n}`);
lines.push(`- 瞬时故障：${report.coverage.transient}`);
lines.push('');
lines.push('## 运行版本说明（F05 摘要）');
lines.push('');
lines.push('`/metaontoos-platform/dsh-version` 只报 DSH 包版本（0.2.3-alpha.2），不暴露 git SHA；`instance.json` 的 runningRevision=ede4f620 是 14:42:53/14:42:58 启动时写入的 HEAD 快照，而 fd575641 提交于 14:49:02 —— 进程先启动、后提交，加载的是同内容工作树。DELETE 无 Origin → 200 与 sourceKind=compute-result → 200 的行为证据表明修复代码在运行版本内。');
lines.push('');
fs.writeFileSync(new URL('agent-data10.md', dir), lines.join('\n'), 'utf8');

console.log(JSON.stringify({ checks: report.summary.checks, ...tally, findings: bySeverity, files: ['agent-data10.json', 'agent-data10.md'] }));
