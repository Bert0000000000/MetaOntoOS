// Render verification/prod-crosscheck-20261127/round10/agent-ui10-rerun.md from the JSON.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SRC = path.join(HERE, 'agent-ui10-rerun.json');
const OUT = path.join(HERE, 'agent-ui10-rerun.md');
const j = JSON.parse(await readFile(SRC, 'utf8'));

const s = j.summary || {};
const statusZh = (c) => (c.status === 'pass' ? '✅ PASS' : c.status === 'fail' ? '❌ FAIL' : '⛔ BLOCKED');
const groupName = { entry: '平台首页', home: '平台首页', deeplink: '五中心深链', data: '数据目录（分页/业务关联）', layout: 'Composer 遮挡', revision: '运行版本', log: '控制台/网络' };
const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const groups = [...new Set(j.checks.map((c) => c.group))];

const lines = [];
lines.push('# Round 10 · 本地浏览器只读回归（重跑/收尾版）');
lines.push('');
lines.push('> 本文件是 round10 的唯一权威报告。更早的 `agent-ui10.json/.md` + `screens-ui10/`（503 污染版）已移入 `_superseded/` 并作废。');
lines.push('');
lines.push(`- 生成时间：${j.generatedAt}`);
lines.push(`- 目标：${j.base}（Chrome headless ${String(j.browser || '').split('\\').pop()}，视口 ${j.viewport.width}×${j.viewport.height}，dev-login 会话）`);
lines.push(`- 磁盘 HEAD：\`${j.head}\``);
lines.push(`- 运行记录（instance.json revision）：\`${j.running}\`，进程启动于 ${j.runtimeStartedAt}`);
lines.push(`- 后端口径文件 mtime：${j.runtimeCodeMtimes || '-'}`);
lines.push(`- 耗时：${Math.round((j.durationMs || 0) / 1000)}s；截图 ${(j.screenshots || []).length} 张（screens-ui10-rerun/）`);
lines.push('');
lines.push(`## 结论：${s.states} 状态 / ${s.pass} 通过 / ${s.fail} 失败 / ${s.blocked} 阻塞 · P0 ${s.p0} · P1 ${s.p1} · P2 ${s.p2} · P3 ${s.p3}`);
lines.push('');
lines.push(`- 采集时原始计数：通过 ${(j.rawSummary || {}).pass} / 失败 ${(j.rawSummary || {}).fail}（其中 2 项经承认书改判，见「环境限制与改判」）`);
lines.push(`- console.error ${(j.consoleErrors || []).length}、pageerror ${(j.pageErrors || []).length}、HTTP≥400 ${(j.httpErrors || []).length}、加载失败 ${(j.networkFailures || []).length}`);
lines.push(`- 平台前缀（/metaontoos-platform/*）4xx/5xx：${(j.environment && j.environment.transient503 ? j.environment.transient503.platform4xx5xx : '-')}`);
lines.push('');
for (const g of groups) {
  lines.push(`### ${groupName[g] || g}`);
  lines.push('');
  lines.push('| ID | 级别 | 结果 | 检查项 | 关键数据 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const c of j.checks.filter((x) => x.group === g)) {
    const suffix = c.rawStatus && c.rawStatus !== c.status ? `（原始 ${c.rawStatus}）` : '';
    lines.push(`| ${c.id} | ${c.severity} | ${statusZh(c)}${suffix} | ${esc(c.name)} | ${esc(String(c.detail).slice(0, 240))} |`);
  }
  lines.push('');
}
const extraFindingNotes = {
  'U10-70': '截图证据：`12-data-catalog-bottom.png` 显示内容区停在「正在读取数据目录…」骨架，composer 浮在底部（y≈666），此时没有任何表格行可供判定遮挡；属测量时点无效，不是遮挡缺陷。',
  'U10-80': '属运行记录元数据（receipt）滞后，非功能缺陷；详见下节「运行版本标签」。',
  'U10-16': '五个中心内容渲染正确，仅最终 URL 被归一化回 /workbench（路由可分享性问题）。',
  'U10-82': 'UI 无 git SHA 标签；共享配置展示的是 DSH 包版本 v0.2.3-alpha.2。',
};
const findings = j.findings || [];
if (findings.length) {
  lines.push('## 失败/阻塞项详情');
  lines.push('');
  for (const f of findings) {
    lines.push(`### ${f.id} · ${f.severity} · ${f.status} · ${f.name}`);
    lines.push('');
    lines.push(`- 数据：\`${esc(f.detail)}\``);
    if (f.screenshot) lines.push(`- 截图：\`${path.basename(f.screenshot)}\``);
    if (f.reason) lines.push(`- 改判依据：${f.reason}`);
    for (const a of f.failedAssertions || []) lines.push(`- ❌ ${a.name}${a.detail != null ? `：${esc(a.detail)}` : ''}`);
    if (extraFindingNotes[f.id]) lines.push(`- 说明：${extraFindingNotes[f.id]}`);
    lines.push('');
  }
}
lines.push('## 运行版本标签：判定（fd575641 vs 运行记录 ede4f620）');
lines.push('');
lines.push('- fd575641 相对 ede4f620 只改 `backend/src/shared/domain.ts`、`integrations/dsh-workbench/src/data-api-host.mjs`、`integrations/dsh-workbench/src/shared-api-host.mjs` 与测试，**不含任何前端/workbench 客户端文件**：UI 与 ede4f620 完全一致，标签问题不可能是 UI 回归。');
lines.push('- 两个运行进程直接从源码目录启动（api：tsx backend/src/main.ts；platform：start-personal-runtime.mjs），无 `--watch`；进程启动时间 14:42:53 +0800 晚于三处改动文件 mtime（data-api-host 14:37:35、shared-api-host 14:41:39、domain.ts 14:41:22）⇒ 运行时已加载 fd575641 的代码。');
lines.push('- 行为验证（U10-81 PASS）：`/metaontoos-platform/shared-api/history?limit=5` 返回 200（真实变更记录 revision 374），`?limit=abc` 返回 400「请求路径无效。」——正是 fd575641 新增的查询参数白名单行为，证明宿主代理跑的是新代码。');
lines.push('- 因此 `instance.json` / `npm run dev:status` 里的 `ede4f620` 是 **dev:restart 写入的运行记录（receipt）标签滞后**，不是运行旧代码的缓存；UI 里也不存在 git SHA 标签（U10-82 P3：页面可见 8 位 hex 为空；共享配置「dsh 功能开关」显示的是 DSH 包版本 v0.2.3-alpha.2）。');
lines.push('- 结论：**若需要标签一致，只能 `npm run dev:restart`（本次禁止）**；不需要改代码，也不存在前端缓存导致的版本滞后。');
lines.push('');
lines.push('## 环境限制与改判（并发 503 窗口）');
lines.push('');
lines.push(`- 窗口：${(j.environment && j.environment.window) || '-'}。`);
lines.push('- 现象：宿主外壳资源瞬时 503 —— `/assets/index-*.js`、`/assets/vendor-*.js`、`/plugins/??…`（3 条）、`/api/credentials/describe`（2 次）、`/api/web/listProviders`；数据目录一度停在「正在读取」。');
lines.push('- 同窗口健康检查：`/` 200、dev-login 303、`/auth/session` 200、`/workbench` 200 ⇒ 平台服务本身正常。');
lines.push('- 平台前缀请求本轮 **0** 个 4xx/5xx；console.error **0**、pageerror **0**、加载失败 **0**。');
lines.push('- 按 lead 判定：该 503 窗口 **不计产品缺陷**。受影响的 2 项已按证据改判：U10-70 → blocked（测点无效）、U10-90 → pass（平台 0 错误、仅宿主外壳 503）。');
lines.push('');
if (Array.isArray(j.limitations) && j.limitations.length) {
  lines.push('### 残余限制（未验证 / 需后续补齐）');
  lines.push('');
  for (const l of j.limitations) lines.push(`- ${l}`);
  lines.push('');
}
lines.push('## 通过项要点（供上一级采信）');
lines.push('');
const passNotes = {
  'U10-01': '平台首页 main=HOME、平台首页组件可见、body 非空、无「HARNESS / Loading plugins…」残留。',
  'U10-12': '数据目录深链落到 DATA 中心（body 含「数据目录」）。',
  'U10-21': '数据目录 3.0s 就绪（round9 P1「30s 未就绪」已修复）；25 行/共 148 份；表头六列含「业务关联」；统计图例可见；业务关联读取无错误。',
  'U10-22': '分页实测：第 1/6 页 → 第 2/6 页，首行由「演示设备台账」变为「采购订单明细」，翻页后「上一页」恢复可点，无 alert。',
  'U10-11': '本体深链落到本体落地页（`.ontology-model-landing`/工作台），body 1976 字符，无聊天壳残留；本体中心根节点没有 `data-metaontoos-main`（沿用 round9 P3 观察）。',
  'U10-13': 'AI 深链落到 AI 中心（body 含「知识库」）。',
  'U10-14': '应用深链落到 APP 中心（body 含「应用中心」）。',
  'U10-15': '共享配置深链落到 SHARED 中心（body 1953 字符）。',
  'U10-71': '应用中心底部 clearance=24px > 0（ede4f620 的 composer 遮挡修复在运行版本中生效）。',
  'U10-81': 'fd575641 宿主代码行为在线（history 查询参数白名单 200/400 如预期）。',
};
for (const c of j.checks.filter((x) => x.status === 'pass' && passNotes[x.id])) {
  lines.push(`- **${c.id}** ${passNotes[c.id]}`);
}
lines.push('');
lines.push('## 边界');
lines.push('');
lines.push('- 只读验收：未重启实例、未改源码、未触碰生产；仅新增 round10 验证产物。');
lines.push('- 未执行 `dev:restart`，因此没有回读重启后的版本标签；结论基于进程启动时间/mtime/行为证据。');
lines.push('- 覆盖范围：本地 3103 dev-login 会话 + 内置 PG/Neo4j；未覆盖生产、多租户权限矩阵、性能压测。');
lines.push('');
await writeFile(OUT, lines.join('\n'), 'utf8');
console.log('wrote', OUT, lines.length, 'lines');
