# Phase 3：LINK_BINDING_CONFLICT 修正后重试成功闭环（隔离环境，2026-11-06）

代码基线：当前工作树 HEAD `5344ba51`。**结论：真实浏览器三阶段闭环 PASS —— 阶段1 link 成功建立既有绑定（committed）、阶段2 同目标/同来源不同签名被拒（`LINK_BINDING_CONFLICT`）、阶段3 在 UI 中把计划修正回既有签名后提交 **200 committed**（内核写入为幂等 no-op）；唯一 auto-* draft、sections 保留、objectTypes 不新增、binding 数不重复、active 不变、同 operationId 重放幂等。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 协议 fixture（账号/会话只落一次性库）；识别任务/来源登记/内核均为真实隔离实例。复用 task-47 的 conflict harness 与专用种子 `seed-phase4-conflict.ts`。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixture | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / `http://127.0.0.1:3569` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_7fd693f4c4`（drop）/ 隔离 namespace `p1-e2e-7fd693f4c4`（清空） |
| 内核种子 | active published v22（33 对象，sections 保留） |
| 任务种子 | `phase4-link-conflict-task` 2 个对象候选（A/B）+ CSV 来源（真实 registration API 登记，200） |
| 命令 | `$env:E2E_BROWSER_SCRIPT='phase4-link-conflict-retry-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs` |

## 2 PASS 清单（5/5，真实 Playwright）

| # | 阶段 | 结果 |
| --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台 |
| 2 | 阶段1：候选A link 目标 `object-create-28cde791…` + CSV（sourceKey `id`、映射 `设备编号←id`） | **HTTP 200 committed**，receipt rev2；建立既有绑定（bindings 35→36） |
| 3 | 阶段2：候选B 同目标/同来源、sourceKey `name`、映射 `设备编号←name` | **HTTP 200 `state=rejected`、code=`LINK_BINDING_CONFLICT`**；UI 中文“该对象对同一来源已有不同映射，请先在数据源绑定中核对冲突。”；配置保留；无自动重发 |
| 4 | 阶段3：**UI 内修正计划**（保留目标/来源，把 sourceKey/sourceField 改回既有签名 `id`）后重新核对并提交 | **HTTP 200 committed**（receipt rev2，幂等 no-op；`receiptAdvances=false`）；成功提示“已写入内核 draft（内部修订 2）”；候选选择清空 |
| 5 | 页面健康 | `pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`（拒绝/成功均为 HTTP 200 command result） |

截图：`phase4-link-conflict-retry-01-start.png`、`02-phase1-committed.png`、`03-error-retained.png`、`04-fixed-plan.png`、`05-retry-committed.png`。

## 3 内核/DB 校验（`phase4-link-conflict-retry-kernel.json`）

- PG：`model_sync_intents` **rev1（来源登记）与 rev2（阶段1采纳）均 applied**；`recognition_adoptions` **2 行**（阶段1 + 修正后重试均落 adoption 记录）；workspace revision 2。阶段3为幂等 no-op，**未新增第 3 条 outbox intent**（与 task-47 的拒绝路径不同：拒绝不落 adoption、修正重试落 adoption 但模型无变化）。
- 隔离 namespace：**唯一 `auto-1` draft，revision 2**（no-op 未推进）；sections `[source, snapshot]` 保留；**objectTypes 33 不变**；**bindings 36**（未重复：目标对象仍只有 1 条 binding，签名 = sourceKey `id` + `设备编号←id`）；active 仍 v22。
- **幂等**：修正后命令的 operationId `c33ff8ae-a563-40b9-9966-0d5ea87326e3` 经真实 `RecognitionKernelAdoption` 重放 → 同一 receipt（rev2），intents/adoptions/workspace revision/draft 完全不变（`unchanged: true`）。

## 4 真实 planner 行为记录

- 修正方式选择“**改回与既有签名一致**”（任务允许的两条路径之一）：planner 判定 prior 签名相同 → 复用既有 binding，写入模型无变化 → 内核/PG 返回幂等成功（committed receipt rev2，无新 intent/revision）。即“冲突修正后重试成功”落点为**成功 no-op**，不是新增 binding。
- 另一条路径“换另一已登记来源/工作表”预计会产生 +1 binding 与 draft revision 前进，本任务未构造（需要给 conflict 任务再登记第二个来源；时间盒内优先验证 no-op 闭环）。

## 5 迭代修正（测试侧，非产品缺陷）

- 首次阶段3脚本按 receipt revision=3 断言，实际幂等 no-op 返回 rev2（无新 revision）→ 改为接受 committed 并记录 `receiptAdvances=false`，由内核校验确认“未重复 binding/未新增 intent”；用户可见成功提示与选择清空均验证通过。
- 运行结束时编排摘要文件名分支未覆盖 retry 前缀，曾覆盖 task-47 的 `phase4-link-binding-conflict-e2e-summary.json`；已改为 retry 专属 `phase4-link-conflict-retry-e2e-summary.json` 并从 git HEAD 恢复 task-47 摘要，两份证据互不覆盖。

## 6 清理记录

- 自身进程：`browser-check`/`link-conflict-retry-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-conflict`/`fake-gotrue` 全部结束；3567–3569 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_7fd693f4c4`：`databaseDropped:true`；复查 `pg_database` 无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 Neo4j namespace `p1-e2e-7fd693f4c4`：`namespaceDropped:true`。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-link-conflict-retry-*` 新证据文件）；失败截图已清理；证据 JSON 已扫描无 secret。

## 7 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-link-conflict-retry-01…05`
- 机读证据：`phase4-link-conflict-retry-report.json`（三阶段 checks/修正计划/成功提示/幂等标记）、`phase4-link-conflict-retry-kernel.json`（intents/adoptions/唯一 auto-1 draft/绑定 no-op/active/幂等 replay）、`phase4-link-conflict-retry-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-link-conflict-retry-browser.mjs`、`link-conflict-retry-verify.ts`、`seed-phase4-conflict.ts`、`run-e2e.mjs`（retry 种子/登记/校验/摘要分支）

## 8 未验证边界

- 仅验证“改回既有签名”的修正路径（幂等 no-op 成功）；“换另一已登记来源/工作表”的修正路径（binding +1、draft revision 前进）未构造。
- 目标/来源/候选为一次性库种子（真实 registration API 登记数据集，非真实上传解析；真实上传→候选受服务端模型配置阻塞见 task-40）。
- 未验证冲突修正后再次产生**新**映射时的 UI 交互（例如同时改来源与字段）；仅单字段修正。
- 未发布 draft（active 保持 v22）；认证为 loopback fixture（本机等价，不代表企业 SSO）。
