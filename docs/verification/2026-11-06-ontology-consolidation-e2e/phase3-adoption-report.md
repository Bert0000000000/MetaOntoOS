# Phase 3 采纳写路径浏览器 E2E：识别候选 → PG outbox → 内核 `auto-*` draft（隔离环境，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` HEAD `680795f3` **+ Lead 的两处修复**（识别面板有界分页、采纳 executor 返回前 flush outbox；本轮运行后已提交为 `4a091f0e`、`897224bd`，证据提交 `6a868b82`）。**结论：UI 4/4 PASS + 内核校验 PASS，全链路真实跑通；固定实例零写零重启。**

> **本机等价验收**：认证边界为 loopback GoTrue **测试协议 fixture**（账号/会话只落一次性 PostgreSQL 库），不代表企业 SSO/生产 GoTrue；识别/本体/PG outbox/内核链路与后端均为真实隔离实例（一次性 PG + 隔离 Neo4j namespace + 官方 dsh 隔离宿主 + Playwright）。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 | `http://127.0.0.1:3567`（临时 config `.local/phase3/e2e/api-config.json`，一次性库模式） |
| 平台宿主 | 官方 dsh 隔离实例 `http://127.0.0.1:3568`（`build.mjs --platform --client-only` → `integrations/dsh-workbench/.local/phase3-e2e/plugin`） |
| 认证 fixture | `http://127.0.0.1:3569`（`fake-gotrue.mjs`，测试协议桩，非产品代码） |
| PostgreSQL | 一次性库 `metaontoos_personal_ai_12f3eff5ee`（45 迁移，运行后 drop） |
| Neo4j | 隔离 namespace `p1-e2e-12f3eff5ee`（运行后清空） |
| 内核种子 | Phase 0 只读导出 → v22 published/active（33 对象 / 38 关系 / 211 属性，sections 保留） |
| 识别任务种子 | `metaontoos_ontology.recognition_tasks.payload`（status `ready`，1 个 object 候选，无附件） |

```bash
# 复用隔离 E2E 编排，只替换浏览器脚本（脚本仅改 .local，不改 tracked 文件/产品代码）
$env:E2E_BROWSER_SCRIPT='phase3-adoption-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

编排顺序：一次性库/隔离 namespace/fixture → 种内核 v22 → 起隔离后端 → 经真实后端登录并 `GET /api/ontology/model` 创建 workspace 行 → 种识别任务（`$4::text::jsonb`，避免驱动二次 JSON 编码）→ 构建并起隔离平台 → Playwright 采纳 → `adoption-verify.ts` 校验 PG outbox/内核 draft/幂等/发布 → 清理。

## 2 PASS 清单

### 2.1 浏览器（真实 Playwright，4/4）

| # | 验收点 | 证据 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 首页可达 | `phase3-adoption-01-platform-home.png` |
| 2 | 工作台识别面板列出种子任务与候选 | 面板显示任务修订/目标模型修订、候选“识别候选业务对象”与 candidateId；采用真实隔离识别服务读取 | `phase3-adoption-02-recognition-task-detail.png` |
| 3 | 勾选候选 → “核对采纳变更” → 确认 Modal | 勾选后按钮计数变 1；Modal 标题“确认采纳识别候选”、含“确认采纳 1 个识别候选”与 auto-* draft 说明 | `phase3-adoption-03-confirm-modal.png` |
| 4 | 确认采纳 → 命令成功 → 成功提示 | 命令 292 B → HTTP 200 `state=committed` receipt `adoptRecognitionCandidates` rev 1；提示“已写入内核 draft（内部修订 1），需在对象目录保存/发布路径确认。”；`pageErrors/consoleErrors/failedResponses` 全空 | `phase3-adoption-04-written-draft-success.png` |

命令回执（`phase3-adoption-report.json`）：`operationId=e3975c43-39a7-4f59-a5f9-54f4bc99b377`，`expectedRevision=23`，payload candidates `[{candidateId:'phase3-candidate-object',decision:'adopt'}]`。

### 2.2 内核/数据库校验（`phase3-adoption-kernel.json`）

| 断言 | 实测 |
| --- | --- |
| PG `model_sync_intents` applied 且 `applied_at` 非空 | revision 1，status `applied`，applied_at `2026-11-05T19:16:24.975Z`，digest `1c38e6d2…055e` |
| PG workspace revision | 1 |
| PG `recognition_adoptions` 记录 | request_id = 命令 operationId（幂等标记），payload_hash 写入 |
| 内核隔离 namespace 唯一 `auto-*` draft | `auto-1` revision 1，status draft，digest `1c38e6d2…055e`（= intent digest），**objectTypes 34**（v22 33 + 候选对象） |
| sections 保留 + 含候选对象 | sections `[source, snapshot]`；候选对象 key `phase3_recognition_object` 同时存在于 typed core 与 `sections.source.working.objects` |
| active 未被采纳隐式发布 | active 仍 v22，digest `0058bb1a…4757` |
| 同一 operationId 幂等重放 | 返回同一 receipt（`adoptRecognitionCandidates` rev 1）；draft 数仍 1、draft revision 仍 1、PG revision 仍 1 |
| 可选显式 `publishModel` | committed，receipt rev 2；active 切到 `auto-1`，catalog `{v22:inactive, auto-1:active}` |

## 3 期间发现并修复的两个产品缺口（Lead；本轮运行后已提交 `4a091f0e`、`897224bd`）

1. **识别面板加载 active 模型时越界分页**：面板调用 `kernel.models({page:1,pageSize:100})`，而前端契约 `pageSize` 上限=50 → “模型目录参数无效” → `active=null` → 候选勾选框不渲染、确认按钮禁用（首轮失败截图已清理）。修复：改为有界分页 `pageSize:50`、最多 10 页查找 `active===true`（与宿主 active 模型适配器一致），并补回归测试（fake kernel 第 2 页才返回 active；断言 pageSize=50/无参数错误/勾选后按钮可用）；`recognition-tool-panel` + `recognition-adoption` 16/16 pass。
2. **采纳命令 committed 但未 flush 到内核**：executor 只写 PG outbox intent 即返回 receipt，`model_sync_intents` 仍 pending、内核 draft 数为 0，UI 提示“已写入内核 draft”与事实不符。修复：`RecognitionKernelAdoption.adopt()` 在返回 receipt 前等待 `ontology.flushModelSync()`；flush 失败拒绝 `SEMANTIC_UNAVAILABLE`（同 operationId 可重试，intent 不丢）；单测 6/6（含 flush 失败用例）、backend typecheck 0。
3. 本次 E2E 自身发现的种子构造注意点（非产品缺陷，已固化在脚本注释）：用 postgres.js `tx.unsafe` 向 `jsonb` 列传字符串参数时须写 `$n::text::jsonb`，否则参数被推断为 jsonb 导致二次 JSON 编码（jsonb 标量字符串），识别读取 500。

## 4 清理记录

- 自身进程：`browser-check`/`adoption-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`fake-gotrue` 全部结束；3567/3568/3569 已释放。
- 一次性 PostgreSQL 库：`databaseDropped: true`（`metaontoos_personal_ai_12f3eff5ee`）。
- 隔离 Neo4j namespace：`namespaceDropped: true`（`p1-e2e-12f3eff5ee`）。
- 固定实例：`fixedInstanceTouched: false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（仅新增 `.local/phase3/e2e/` 私有脚本 + 独立摘要 `phase3-adoption-e2e-summary.json`，不覆盖已提交摘要）。已扫描证据 JSON：无 DB 密码/Neo4j 密码/apiToken/vaultKey/口令 secret 字符串。

## 5 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 屏幕截图：`phase3-adoption-01-platform-home.png`、`phase3-adoption-02-recognition-task-detail.png`、`phase3-adoption-03-confirm-modal.png`、`phase3-adoption-04-written-draft-success.png`
- 机读证据：`phase3-adoption-report.json`（UI 断言/命令/回执/notices）、`phase3-adoption-kernel.json`（PG intent/adoption/workspace + 内核 draft/active/幂等/发布）、`phase3-adoption-e2e-summary.json`（编排/清理/API 探测）
- 脚本（私有 `.local/phase3/e2e/`）：`phase3-adoption-browser.mjs`、`seed-recognition.ts`、`adoption-verify.ts`、`run-e2e.mjs`（`E2E_BROWSER_SCRIPT` 参数化 + 识别任务种子 + 校验阶段 + 摘要分文件）

## 6 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- 识别任务为一次性库种子（无上传附件/真实解析/识别引擎质量）：验证的是**采纳写路径**，不是识别能力。
- 仅覆盖 create 采纳路径（v1 内核命令不携带 link-existing 所需来源绑定）；单候选；多候选/批量/冲突路径未在浏览器验证。
- 可选 publish 由脚本经内核服务执行（active/catalog 已验证），未在浏览器 UI 点发布。
- 构建快照含 HEAD `680795f3` 之外的 Lead 未提交修复与其他并行工作树改动，不能代表未含这些改动的提交版本。
