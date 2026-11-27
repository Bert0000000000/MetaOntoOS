const fs = require('fs');
const path = require('path');
const base = path.join(__dirname);
const reportPath = path.join(base, 'report.md');
let text = fs.readFileSync(reportPath, 'utf8');

function replaceOnce(oldText, newText, label) {
  const first = text.indexOf(oldText);
  if (first === -1) throw new Error('missing: ' + label);
  text = text.slice(0, first) + newText + text.slice(first + oldText.length);
}

replaceOnce(
  '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `7d2ab123fee2f627a7e18f184be2a06819eea6f5`（提交仅 D4 验收证据，无产品代码差异）。',
  '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `77f95cf271ca8efa94ef17cb2c439c20966853c8`（A10 影响分析、A8 版本对比、E4 healthcheck 源码修复、500 映射与禁则登记；工作树另有 1 处 app.ts 日志改动，非本验收产出）。',
  'header head'
);
replaceOnce(
  '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=162509dfb2d1e4329f1cab9b72480040b9959fb9`，`currentRevision=7d2ab123fee2f627a7e18f184be2a06819eea6f5`（HEAD 为证据提交，运行态为 D4 验证构建）。',
  '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=db484cdfea25b914a8b1df346ab45a6f1695e8b6`，`currentRevision=77f95cf271ca8efa94ef17cb2c439c20966853c8`。运行构建已包含 A10/A8（`db484cdf` 在两者之后）；E4 healthcheck 源码修复尚未重建镜像，personal-runtime 容器仍 unhealthy。',
  'header runtime'
);
replaceOnce(
  '**一句话结论：本轮审计修复、Round5 F3 补丁、C6 运算证据、C5 质量规则证据与 D4 本地故障验证均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现与版本感知、C5 质量规则字段定位、D4a AI 故障/超时/限流/密钥/目的地策略均已独立复核；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 关闭为非阻断；D4a 本地 PASS，但 D4 生产出网/真实外部 provider 未验证，D4 整体为 PARTIAL；A–G 仍有 25 项 PARTIAL、0 项 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**',
  '**一句话结论：本轮审计修复、Round5 F3 补丁、C6 运算证据、C5 质量规则证据、D4 本地故障验证与 Round6 A8 版本对比均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现与版本感知、C5 质量规则字段定位、D4a AI 故障/超时/限流/密钥/目的地策略、A8 版本对比均已独立复核，A8 由 §21 升级为 PASS；A10/F5 已接入 data-service 消费者，但 active `snapshot-5`（411,322 B）影响摘要报 413，A10/F5 仍 PARTIAL；E4 功能与沙箱通过，但个人运行时容器仍 unhealthy（healthcheck 镜像未重建），E4 仍 PARTIAL；A–G 为 29 PASS / 24 PARTIAL / 0 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**',
  'one-liner'
);
replaceOnce('| PASS | 28 |\n| PARTIAL | 25 |\n| BLOCKED | 0 |\n| FAIL | 0 |\n| 合计 | 53 |', '| PASS | 29 |\n| PARTIAL | 24 |\n| BLOCKED | 0 |\n| FAIL | 0 |\n| 合计 | 53 |', 'summary count table');
replaceOnce(
  '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07（§17）完成 F3/C7 分页契约独立复签，F3/C7 转 PASS、ACC-001 关闭；Addendum 08（§18）完成 C6 运算可复现/版本感知独立复签，C6/ACC-007 转 PASS；Addendum 09（§19）完成 C5 质量规则/字段定位独立复签，C5/ACC-006 转 PASS；Addendum 10（§20）完成 D4 本地复核：D4a PASS、D4 PARTIAL（生产出网未验证）；总体验收仍为不通过。',
  '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07（§17）完成 F3/C7 分页契约独立复签，F3/C7 转 PASS、ACC-001 关闭；Addendum 08（§18）完成 C6 运算可复现/版本感知独立复签，C6/ACC-007 转 PASS；Addendum 09（§19）完成 C5 质量规则/字段定位独立复签，C5/ACC-006 转 PASS；Addendum 10（§20）完成 D4 本地复核：D4a PASS、D4 PARTIAL（生产出网未验证）；Addendum 11（§21）完成 Round6 复核：A8 转 PASS，A10/F5/E4 仍 PARTIAL（active 模型影响摘要 413；personal-runtime healthcheck 镜像未重建）；总体验收仍为不通过。',
  'note addendum 11'
);
replaceOnce(
  '- `通过` 要求 A–G 所有 P0/P1 通过；当前 28 PASS / 25 PARTIAL / 0 BLOCKED，D4 与其余 24 项 PARTIAL 均未达到“通过”，不满足。',
  '- `通过` 要求 A–G 所有 P0/P1 通过；当前 29 PASS / 24 PARTIAL / 0 BLOCKED，A10/F5/A11/C8/D4 等 24 项 PARTIAL 均未达到“通过”，不满足。',
  'judgement pass'
);
replaceOnce(
  '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，D4 是 PARTIAL 而非单纯外部 Billing/已登记低风险 P2，且仍有其他核心 PARTIAL，故不满足。',
  '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 A10/F5、A11、C8、D4 等核心项仍为 PARTIAL，不能按“低风险 P2”处理，故不满足。',
  'judgement conditional'
);
replaceOnce(
  '- `不通过` 的核心事实：F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已由 §17/§18/§19 独立复签闭环；D4a 本地故障/密钥/目的地策略由 §20 复核 PASS，但 D4 的生产出网（安全组/防火墙/代理）与真实外部 provider 未验证，D4 整体只能 PARTIAL；按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。',
  '- `不通过` 的核心事实：A8 由 §21 升级 PASS；但 A10/F5 的 active 大模型影响摘要实际 413，E4 运行容器仍 unhealthy，A11/C8/D4 仍缺第二身份掩码、生产出网/真实 provider 等证据；按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。',
  'judgement fail'
);
replaceOnce(
  '| A8 版本历史/比较 + 不可变 | PARTIAL | 运行态 3 个版本（`shots/17-ontology-release-tab.png`）；不可变单测 `:53-98,114-149`；**模型版本 compare API/UI 缺失**（仅有对象快照 diff / 发布校验 diff） |',
  '| A8 版本历史/比较 + 不可变 | PASS | §21 独立探针：7 个版本，base `22` rev23 → target `auto-23` rev27，18 项差异，`mutatingButtons=0`、readonly；14/14 前端测试；只读、只比较 typed core（sections 不在范围） |',
  'A8 row'
);
replaceOnce(
  '| A10 影响分析覆盖下游消费方 | PARTIAL | `probe-ui-v3.json` + 截图 17：1 asset/1 mapping run、Breaking 0、新增 200/270、`ADDITIVE_TRUNCATED`；consumer 无 data-service；存在 `APPLICATION_SCAN_UNAVAILABLE` 风险 |',
  '| A10 影响分析覆盖下游消费方 | PARTIAL | §21：23.2 草稿 API 200，data-service consumer 3（asset `8eb38e70…`、semantic `260b15d9…`），`ADDITIVE_TRUNCATED` 266/200；但 active `snapshot-5` 411,322 B、`auto-23` 273,218 B 影响摘要 **413 `MODEL_IMPACT_TOO_LARGE`**，发布页显示“候选模型定义超过 256 KiB”，不能判 PASS |',
  'A10 row'
);
replaceOnce(
  '| E4 DSH 升级无回归、个人沙箱完好 | PARTIAL | 0.2.3-alpha.2 安装于 integrations 与 `.local`；580 测试通过；`personal-runtime` 200 ready；沙箱行为未专项验证 |',
  '| E4 DSH 升级无回归、个人沙箱完好 | PARTIAL | §21：功能/原生/主题/插件/bundle 检查全 true；沙箱 uid/gid 1000、只读 rootfs、无 docker socket、CapEff 0、NoNewPrivs 1；镜像测试 10/9/1；但运行容器 `unhealthy`（FailingStreak 58，旧 127.0.0.1 HEALTHCHECK），`db484cdf` 镜像未重建 |',
  'E4 row'
);
replaceOnce(
  '| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | 影响摘要覆盖 mapping/app/semantic-query；无 data-service 消费者；旧版本过渡未演练 |',
  '| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | §21：23.2 草稿影响分析已列 data-service 消费者（3 个）；active 模型影响摘要 413；旧版本消费方过渡未演练 |',
  'F5 row'
);
replaceOnce(
  '当前 **无 blocking findings**；下表保留本轮已收窄/关闭的三项，便于追溯，均不阻断。',
  '当前 **无 blocking findings**；下表保留本轮已收窄/关闭的关键项，便于追溯，均不阻断。A8 已由 §21 关闭为 PASS；A10/F5 仍 PARTIAL（active 大模型 413）；E4 仍 PARTIAL（healthcheck 镜像未重建）。',
  'section5 intro'
);
replaceOnce(
  '> 当前 **无 blocking findings**。D4 由 BLOCKED 收窄为 PARTIAL（D4a 本地 PASS；生产出网/真实 provider 未验证），使总体验收仍不能判“通过”；ACC-002 仍 PARTIAL/非阻断（D1/D2/F4 残余 authoring/补偿/AI 版本一致性）；ACC-003 仍 PARTIAL/非阻断（单类型 F2）；C5 已由 §19 转 PASS，ACC-006 关闭；C6 已由 §18 转 PASS。',
  '> 当前 **无 blocking findings**。D4 由 BLOCKED 收窄为 PARTIAL（D4a 本地 PASS；生产出网/真实 provider 未验证）；A8 已由 §21 转 PASS（ACC-010 关闭），但 A10/F5 仍 PARTIAL（active `snapshot-5` 影响摘要 413），E4 仍 PARTIAL（旧 HEALTHCHECK 镜像未重建）；ACC-002 仍 PARTIAL/非阻断；ACC-003 仍 PARTIAL/非阻断（单类型 F2）。',
  'section5 note'
);
replaceOnce(
  '| ACC-010 A8 | 模型版本 compare 缺失 | 产品功能补齐或明确不承诺 |',
  '| ACC-010 A8 | §21：版本 compare 已补齐，只读、14/14 测试通过 | 关闭为 PASS；保留 typed core 范围 caveat |',
  'ACC-010 row'
);
replaceOnce(
  '| ACC-011 A10/F5 | 无 data-service 消费者、应用扫描可能不可用 | 影响分析补 consumer kind 与扫描告警 |',
  '| ACC-011 A10/F5 | §21：data-service 消费者已接入（23.2 API 200）；active `snapshot-5`/`auto-23` 超过 256 KiB，影响摘要 413；旧消费方过渡未演练 | 优化大模型摘要或提升上限；补旧消费方过渡演练；见 ACC-033 |',
  'ACC-011 row'
);
replaceOnce(
  '- **A–G 全链路验收：不通过。** **28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 已分别于 §17/§18/§19 独立复签 PASS；D4a 由 §20 复核 PASS，但 D4 整体 PARTIAL（生产出网/真实外部 provider 未验证）。D1/D2/F4 仍 PARTIAL（应用 authoring、补偿、AI 版本一致性未覆盖）；F5 缺 data-service 消费者与旧版本过渡演练；C8 的第二身份运行态掩码仍缺。',
  '- **A–G 全链路验收：不通过。** **29 PASS / 24 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A8 由 §21 独立复签 PASS；F3/C7、C6/ACC-007、C5/ACC-006 已分别于 §17/§18/§19 独立复签 PASS；D4a 由 §20 复核 PASS，但 D4 整体 PARTIAL。A10/F5 仍 PARTIAL：23.2 草稿影响分析已含 data-service 消费者，但 active `snapshot-5`（411,322 B）与 `auto-23`（273,218 B）影响摘要 413，旧版本过渡未演练；E4 仍 PARTIAL：运行容器 unhealthy、旧 HEALTHCHECK 镜像未重建；D1/D2/F4 仍 PARTIAL；C8 第二身份掩码仍缺。',
  'section8 counts'
);
replaceOnce(
  '- **是否满足“有条件通过”：否。** 当前没有 external Billing 之外的“已登记低风险 P2”作为唯一残留；D4 是 PARTIAL（本地 PASS、生产出网未验证），不能按低风险 P2 处理。',
  '- **是否满足“有条件通过”：否。** 当前无 blocking finding，但 A10/F5、A11、C8、D4 等核心项仍为 PARTIAL，不是“仅外部 Billing/已登记低风险 P2”的唯一残留，不能按低风险 P2 处理。',
  'section8 conditional'
);
replaceOnce(
  '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；合并前补 D4 生产安全组/防火墙/代理与真实外部 provider 证据，并把 C8 第二身份掩码、F5 旧版本消费者过渡、G7 issue→fix 映射列为后续门槛。F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已关闭，可作为 PR #76 的更新依据。',
  '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；合并前优先处理 A10/F5 的 active 大模型影响摘要 413（提升 256 KiB 上限或改为增量摘要），重建 personal-runtime 镜像并复核 healthcheck；补 C8 第二身份掩码、F5 旧版本消费者过渡、G7 issue→fix 映射。A8/ACC-010 已关闭，可作为 PR #76 的更新依据。',
  'section8 suggestion'
);
replaceOnce(
  '- C5 质量独立复签：`addendum-09-c5-quality/report.md`、`addendum-09-c5-quality/section-19.md`、`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`',
  '- C5 质量独立复签：`addendum-09-c5-quality/report.md`、`addendum-09-c5-quality/section-19.md`、`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`\n- Round6 独立复核：`addendum-11-round6/report.md`、`addendum-11-round6/section-21.md`、`a8-compare/result.json`、`a8-compare/ui.png`、`round6-probes/a10-size.json`、`round6-probes/a10-size.mjs`、`round6-probes/ai-dsh/{e4-result.json,docker-health.json,docker-inspect.json,healthcheck-source.txt,healthcheck-repro.txt,e4-probe.log}`',
  'section9 index'
);

const section = fs.readFileSync(path.join(base, 'addendum-11-round6', 'section-21.md'), 'utf8');
text = text.replace(/\s*$/, '\n') + section;
fs.writeFileSync(reportPath, text, 'utf8');

// coverage
const coveragePath = path.join(base, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const now = new Date().toISOString();
coverage.generatedAt = now;
coverage.updatedAt = now;
coverage.commit = '77f95cf271ca8efa94ef17cb2c439c20966853c8';
coverage.headRevision = '77f95cf271ca8efa94ef17cb2c439c20966853c8';
coverage.runtimeRevision = 'db484cdfea25b914a8b1df346ab45a6f1695e8b6';
coverage.summary = { total: 53, pass: 29, partial: 24, blocked: 0, fail: 0 };
coverage.note = 'Round6：A8 转 PASS；A10/F5 仍 PARTIAL（active 大模型影响摘要 413）；E4 仍 PARTIAL（healthcheck 镜像未重建）。';
const byId = new Map(coverage.items.map((item) => [item.id, item]));
function setItem(id, status, evidence) {
  const item = byId.get(id);
  if (!item) throw new Error('coverage missing ' + id);
  item.status = status;
  item.evidence = evidence;
}
setItem('A8', 'PASS', [
  '§21 独立探针 a8-compare/result.json：versionTab/comparePanel true；baseOptions=7、targetOptions=7；base 22 rev23 → target auto-23 rev27；18 项差异（对象 +5、属性 +13、关系 0）；mutatingButtons=0、readonly=true',
  'version-compare.test.mjs + version-compare-panel.test.mjs：14/14 pass',
  '只读、比较 typed core；sections 不在范围（范围 caveat，不是失败）'
]);
setItem('A10', 'PARTIAL', [
  '§21：23.2 草稿 API 200，data-service consumer 3（asset 8eb38e70…、semantic 260b15d9…）；ADDITIVE_TRUNCATED 266/200，诚实截断',
  'active snapshot-5 411,322 B、auto-23 273,218 B 影响摘要 413 MODEL_IMPACT_TOO_LARGE；发布页显示“候选模型定义超过 256 KiB”',
  'backend/src/data/impact-analysis.ts:482 的 256 KiB guard；前端 http-data-service.ts:1035 仅 512 KiB，256–512 KiB 候选先过前端再被服务端拒绝',
  'data-impact-analysis.test.ts + model-impact.test.ts 15/15 pass'
]);
setItem('F5', 'PARTIAL', [
  '§21：23.2 草稿影响分析已列 data-service 消费者（3 个）',
  'active 模型影响摘要 413（snapshot-5 411,322 B）',
  '旧版本消费方过渡未演练'
]);
setItem('E4', 'PARTIAL', [
  '§21：e4-result.json 功能/原生/主题/插件/bundle/sandbox 检查全 true；uid/gid 1000、只读 rootfs、无 docker socket、CapEff 0、NoNewPrivs 1、seccomp 2',
  'personal-runtime-image.test.mjs 10 tests / 9 pass / 1 win32 skip',
  '运行容器 unhealthy（FailingStreak 58），旧 127.0.0.1 HEALTHCHECK；容器内 127.0.0.1 ECONNREFUSED、172.27.0.2 connected；db484cdf 源码修复未重建镜像'
]);
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n', 'utf8');

// findings
const findingsPath = path.join(base, 'findings.json');
const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
findings.generatedAt = now;
const fById = new Map(findings.findings.map((item) => [item.id, item]));
const acc010 = fById.get('ACC-010');
acc010.title = '模型版本 compare 已补齐（A8 PASS）';
acc010.status = 'PASS';
acc010.blocking = false;
acc010.evidence = [
  '§21 独立探针 a8-compare/result.json：7 个版本、base 22 rev23 → auto-23 rev27、18 项差异、mutatingButtons=0、readonly',
  'version-compare.test.mjs + version-compare-panel.test.mjs 14/14 pass',
  '只读、无保存/发布/回滚；sections 不在 typed core 对比范围'
];
acc010.expected = '版本历史可查询并支持只读版本间比较。';
acc010.actual = '版本对比 UI/逻辑已存在：对象类型/关系/属性按 id 比对，18 项差异，只读。';
acc010.repro = '本体中心 → 版本与发布 → 版本对比；base 22 → target auto-23。';
acc010.blocking_reason = 'A8 已 PASS，关闭为非阻断。';
const acc011 = fById.get('ACC-011');
acc011.title = 'A10/F5：data-service 消费者已接入，但 active 大模型影响摘要 413（A10/F5 PARTIAL）';
acc011.status = 'PARTIAL';
acc011.blocking = false;
acc011.evidence = [
  '§21 独立 probe-a10-impact.mjs：asset impact 200（asset service 8eb38e70…）；model impact 200（semantic service 260b15d9…，consumer 3）；ADDITIVE_TRUNCATED 266/200',
  'a10-size.json：snapshot-5 411,322 B / auto-23 273,218 B → 413 MODEL_IMPACT_TOO_LARGE；22/23.1/23.2 234–236 KB → 200',
  '发布页显示“影响摘要读取失败：候选模型定义超过 256 KiB”；impact-analysis.ts:482 256 KiB guard',
  'data-impact-analysis.test.ts + model-impact.test.ts 15/15 pass'
];
acc011.expected = '影响分析列出下游对象/关系/数据服务/应用消费方；不把部分结果标成完整；发布页对当前 active 模型可用。';
acc011.actual = '23.2 草稿 API 已列 data-service 消费者；active snapshot-5/auto-23 因 256 KiB 上限返回 413，发布页影响摘要不可用。';
acc011.repro = '本体中心 → 版本与发布（active snapshot-5）→ 数据中心消费者影响摘要；或 POST /data-api/impact/model，candidateDefinition 超过 256 KiB。';
acc011.blocking_reason = 'P2 功能覆盖缺口；错误诚实、无伪数据，非阻断；见 ACC-033。';
const newFindings = [
  {
    id: 'ACC-033',
    title: '影响摘要 256 KiB 上限使 active 大模型 UI 失败（A10/F5 PARTIAL）',
    severity: 'P2',
    blocking: false,
    status: 'PARTIAL',
    evidence: [
      'round6-probes/a10-size.json：snapshot-5 411,322 B、snapshot-4 335,850 B、auto-23 273,218 B → 413 MODEL_IMPACT_TOO_LARGE；22/23.1/23.2 234,882/236,565/236,528 B → 200',
      '运行态发布页显示“影响摘要读取失败：候选模型定义超过 256 KiB。发布前请到数据中心核对映射运行与应用动作。”',
      'backend/src/data/impact-analysis.ts:482 为 256*1024 guard；frontend http-data-service.ts:1035 仅拒绝 >512 KiB，256–512 KiB 候选会先过前端再被服务端拒绝'
    ],
    expected: '当前 active 模型在发布页可读取影响摘要；超限时前端能提前提示并给出可操作路径。',
    actual: '超限模型服务端诚实返回 413 且 UI 显示错误；但 active snapshot-5 与 auto-23 均超限，影响分析无法用于当前模型。',
    repro: '打开 版本与发布（active snapshot-5），查看“数据中心消费者影响摘要”；或 POST /data-api/impact/model 传 snapshot-5 candidateDefinition。',
    suspected_files: [
      'backend/src/data/impact-analysis.ts',
      'frontend/packages/workbench/src/features/data/ModelImpactSummary.tsx',
      'frontend/packages/workbench/src/features/data/services/http-data-service.ts'
    ],
    blocking_reason: 'P2 覆盖缺口；错误文案诚实、无伪造完整结果，非阻断。'
  },
  {
    id: 'ACC-034',
    title: '个人运行时容器 HEALTHCHECK 仍是 loopback，镜像未重建（E4 PARTIAL）',
    severity: 'P2',
    blocking: false,
    status: 'PARTIAL',
    evidence: [
      'round6-probes/ai-dsh/docker-health.json：Status=unhealthy、FailingStreak=58、最近 5 次 ExitCode=1 无输出',
      'docker-inspect.json：容器 /metaontoos-personal-412ae1eb045a-f77c564128f78337e53b，Config.Healthcheck.Test 仍是 connect(3080,\'127.0.0.1\')；容器内 127.0.0.1 ECONNREFUSED、172.27.0.2 connected',
      'db484cdf 已把 Dockerfile HEALTHCHECK 改为 os.networkInterfaces() 非 internal IPv4；personal-runtime-image.test.mjs 10/9/1 通过；镜像未重建'
    ],
    expected: '个人运行时容器 HEALTHCHECK 通过、health=healthy；源码修复部署到运行镜像。',
    actual: '运行镜像仍是旧 loopback healthcheck，容器 unhealthy；功能/沙箱检查虽通过，部署态不健康。',
    repro: 'docker inspect metaontoos-personal-* 查看 Healthcheck.Test；docker ps 显示 unhealthy。',
    suspected_files: [
      'integrations/dsh-workbench/personal-runtime/Dockerfile',
      'integrations/dsh-workbench/test/personal-runtime-image.test.mjs'
    ],
    blocking_reason: 'P2 部署缺口；E4 功能/沙箱主路径通过，非阻断。'
  }
];
for (const item of newFindings) {
  if (fById.has(item.id)) throw new Error('duplicate finding ' + item.id);
  findings.findings.push(item);
}
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n', 'utf8');

console.log('report lines', text.split('\n').length);
console.log('coverage summary', JSON.stringify(coverage.summary));
console.log('findings', findings.findings.length, 'blocking', findings.findings.filter((f) => f.blocking).map((f) => f.id));
