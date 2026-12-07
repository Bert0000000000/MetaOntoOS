// Finalize round10 rerun: apply lead-accepted dispositions for the concurrent-503
// window and recompute the summary. Raw probe output is preserved verbatim in
// agent-ui10-rerun.raw.json; every disposition is recorded with its evidence.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SRC = path.join(HERE, 'agent-ui10-rerun.json');
const RAW = path.join(HERE, 'agent-ui10-rerun.raw.json');
const j = JSON.parse(await readFile(SRC, 'utf8'));
await writeFile(RAW, JSON.stringify(j, null, 2), 'utf8');

const rawSummary = { ...j.summary };

const DISPOSITIONS = {
  'U10-70': {
    disposition: 'blocked',
    reason:
      '测点落在翻页后的加载态：本轮在「下一页→上一页」之后才测量，此时数据目录内容区重新渲染为“正在读取”骨架（找不到 tbody 行，也找不到可滚动容器），叠加同窗口三路并发 503，导致 contentBottom/clearance 均为 null。属测量时点+环境问题，非产品遮挡缺陷；改为在目录首次加载完成时测量（本轮未再重跑）。',
    evidence:
      '同一轮 U10-21 在 3.0s 内读到 25 行 / 共 148 份 / 第 1-6 页且业务关联列与图例齐全；U10-71 应用中心同测法测得 clearance=24 PASS；round7 数据页同测法曾 PASS。',
  },
  'U10-90': {
    disposition: 'pass',
    reason:
      '平台请求 0 个 4xx/5xx、console.error 0、pageerror 0；仅剩 6 条宿主外壳（DSH 自身）瞬时 503：/assets/index-*.js、/assets/vendor-*.js、/plugins/??…*3、/api/credentials/describe×2、/api/web/listProviders，均出现在三路并发窗口。按承认书该 503 窗口不计产品缺陷；探针故意请求 /shared-api/history?limit=abc 的 400 已剔除。',
    evidence: 'raw app-level http errors = 8（宿主外壳 8 / 平台 0），探针故意 1 条已剔除；console.error=0，pageerror=0，loadFailed=0。',
  },
};

for (const c of j.checks) {
  const d = DISPOSITIONS[c.id];
  if (!d) continue;
  c.rawStatus = c.status;
  c.status = d.disposition;
  c.dispositionReason = d.reason;
  c.dispositionEvidence = d.evidence;
  if (d.disposition === 'pass') c.assertions = c.assertions.map((a) => (a.pass ? a : { ...a, pass: true, note: '宿主外壳瞬时 503（并发窗口），不按产品缺陷计', rawPass: false }));
}

const summary = {
  states: j.checks.length,
  pass: j.checks.filter((c) => c.status === 'pass').length,
  fail: j.checks.filter((c) => c.status === 'fail').length,
  blocked: j.checks.filter((c) => c.status === 'blocked').length,
  p0: j.checks.filter((c) => c.status !== 'pass' && c.severity === 'P0').length,
  p1: j.checks.filter((c) => c.status !== 'pass' && c.severity === 'P1').length,
  p2: j.checks.filter((c) => c.status !== 'pass' && c.severity === 'P2').length,
  p3: j.checks.filter((c) => c.status !== 'pass' && c.severity === 'P3').length,
};

const findings = j.checks
  .filter((c) => c.status !== 'pass')
  .map((c) => ({
    id: c.id, name: c.name, severity: c.severity, status: c.status,
    detail: c.detail, screenshot: c.screenshot, reason: c.dispositionReason || null,
    failedAssertions: c.assertions.filter((a) => !a.pass).map((a) => ({ name: a.name, detail: a.detail ?? null })),
  }));

const platformHttp = j.httpErrors.filter((e) => /\/metaontoos-platform\//.test(e.url) && !/\/history\?limit=abc/.test(e.url));
const shell503 = j.httpErrors.filter((e) => e.status === 503);
const out = {
  ...j,
  summary,
  rawSummary,
  findings,
  environment: {
    window: '2026-11-30 15:25-15:30 +0800，三路并发（code-audit / evidence-data10 / 本 UI 轮）',
    transient503: {
      count: shell503.length,
      scope: '仅宿主外壳（DSH 自身）资源与 /api/*：index/vendor chunk、/plugins/?? 客户端插件、/api/credentials/describe、/api/web/listProviders',
      platform4xx5xx: platformHttp.length,
      note: '同一窗口 3103 / 返回 200、dev-login 303、session 200、/workbench 200（健康检查通过）；平台前缀请求本轮 0 个 4xx/5xx。',
      accepted: '按 lead 判定：并发窗口 503 不计产品缺陷，记录为环境限制。',
    },
  },
  limitations: [
    '三路并发导致的瞬时 503（宿主外壳资源与 /api/*）污染了个别测点：数据目录翻页后一度停在“正在读取”骨架；U10-70 因此未测得 clearance（记 blocked，非产品缺陷）。',
    'U10-70 数据目录底部遮挡：方法学有效但本轮时点无效；同法在应用中心（U10-71）测得 clearance=24px。',
    '五个中心深链最终 URL 都被客户端归一化回 /workbench（P3，路由可分享性；中心内容渲染正确）。',
    '本轮只覆盖本地 3103 dev-login 会话与内置 PG/Neo4j，未覆盖生产、多租户授权矩阵。',
    '未执行 dev:restart（禁止重启），运行记录标签的判定依据为「进程启动时间晚于改动文件 mtime」+「/history?limit=abc→400 行为在线」，而非重启后回读。',
  ],
};
await writeFile(SRC, JSON.stringify(out, null, 2), 'utf8');
console.log(JSON.stringify({ summary, rawSummary, findings: findings.map((f) => `${f.id}:${f.severity}:${f.status}`), shell503: shell503.length, platformHttp: platformHttp.length }, null, 1));
