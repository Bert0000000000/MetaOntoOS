# Phase 3：link-existing 绑定冲突失败分支浏览器验收（隔离环境，2026-11-06）

代码基线：当前工作树 HEAD `262fc2da`。**结论：两阶段真实浏览器提交；阶段1 link 成功建立既有绑定（committed），阶段2 同目标/同来源不同签名被 planner 以 `LINK_BINDING_CONFLICT` 拒绝：UI 显示对应中文错误、保留目标/来源/映射选择、可重试、无自动重发；内核/PG 状态未被阶段2改变（唯一 auto-* draft、objectTypes 不变、active v22）。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 协议 fixture（账号/会话只落一次性库）；识别任务/来源登记/内核均为真实隔离实例。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixture | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / `http://127.0.0.1:3569` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_e5fd2e5fce`（drop）/ 隔离 namespace `p1-e2e-e5fd2e5fce`（清空） |
| 内核种子 | active published v22（33 对象/38 关系/211 属性，sections 保留） |
| 任务种子 | 专用 `seed-phase4-conflict.ts`：任务 `phase4-link-conflict-task` 含 2 个对象候选（A/B），同一 CSV 来源（真实 registration API 登记，200） |
| 命令 | `$env:E2E_BROWSER_SCRIPT='phase4-link-binding-conflict-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs` |

**构造依据（先读 planner 语义）**：`backend/src/recognition/link-existing.ts` 中 `LINK_BINDING_CONFLICT` 仅当“同一目标对象 + 同一来源工作表”的 **既有 binding 签名**与本次计划签名不同才触发；签名 = `[sourceKey, 映射 propertyId/sourceField]`。且识别面板预检禁止同一提交内两个候选重复 `[目标, 文件, 工作表]`（会提示“同一目标对象/文件/工作表在多个候选计划中重复”并禁用提交）。因此采用**两阶段**：先提交一个候选建立绑定，再提交另一候选用同目标/同来源但不同 sourceKey/映射签名触发冲突。

## 2 PASS 清单（5/5，真实 Playwright）

| # | 验收点 | 证据 |
| --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台 |
| 2 | 阶段1：候选A link 成功建立既有绑定 | 目标 `object-create-28cde791…` + CSV、sourceKey `id`、映射 `设备编号←id`；**HTTP 200 `state=committed`**，receipt `adoptRecognitionCandidates` **revision 2**（内核 auto-1 draft rev2、bindings 35→36） |
| 3 | 阶段2：候选B 同目标/同来源不同签名 | 目标不变 + CSV、sourceKey `name`、映射 `设备编号←name`；预检 0 issue、按钮可点；提交 **HTTP 200 `state=rejected`、code=`LINK_BINDING_CONFLICT`** |
| 4 | UI 中文错误 + 保留配置 + 不自动重发 | UI 显示“**该对象对同一来源已有不同映射，请先在数据源绑定中核对冲突。**”（非通用 KERNEL_UNAVAILABLE）；拒绝后保留 `mode=link-existing`、目标对象、sourceKey `name`、sourceField `name`，确认按钮仍可用；1.5s 静默窗口内命令请求数仍为 2（阶段1+阶段2，各 1 次，无自动重发） |
| 5 | 显式重试 + 页面健康 | 点击重试再次提交 → 命令请求数 3（新增 1 次，同样 `rejected/LINK_BINDING_CONFLICT`）；`pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`（业务拒绝为 HTTP 200 command result） |

截图：`phase4-link-binding-conflict-01-start.png`、`02-phase1-committed.png`、`03-error-retained.png`、`04-retry-rejected.png`。

## 3 内核/DB 状态（`phase4-link-binding-conflict-kernel.json`）

- PG `model_sync_intents`：rev1（来源登记）与 rev2（阶段1采纳）均 **applied**；workspace revision 2；`recognition_adoptions` 计数 **1**（阶段2被拒绝未落 adoption）。
- 隔离 namespace：**唯一 `auto-1` draft，revision 2**（阶段2拒绝未推进）；sections `[source, snapshot]` 保留；**objectTypes 33 不变**；bindings **36**（35 基线 + 阶段1 一条）；active 仍 v22。
- 即：冲突拒绝是 planner 级校验，阶段2未写内核/PG。

## 4 迭代记录（测试侧，非产品缺陷）

- 首版按“同一提交内两候选链接同目标/同来源”构造，被**面板预检**拦截（重复 `[目标,文件,工作表]`，按钮禁用）——这本身是产品保护行为，不能作为提交级冲突证据；改为两阶段提交后得到真实 `LINK_BINDING_CONFLICT`。
- 过程中一次 PowerShell 文本改写把未跟踪的私有种子 `seed-phase4-extras.ts` 的中文串损坏（编码问题）；本任务改用专用 ASCII 种子 `seed-phase4-conflict.ts` 完成证据。**注意：`seed-phase4-extras.ts` 现不可用**，若需重跑 multi-source/multi-candidate/triple 等旧 harness 需重建该私有种子（不影响已产出的历史证据与产品代码）。

## 5 清理记录

- 自身进程：`browser-check`/`link-binding-conflict-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-conflict`/`fake-gotrue` 全部结束；3567–3569 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_e5fd2e5fce`：`databaseDropped:true`；复查 `pg_database` 无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 Neo4j namespace `p1-e2e-e5fd2e5fce`：`namespaceDropped:true`。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-link-binding-conflict-*` 新证据文件）；失败截图已清理；证据 JSON 已扫描无 secret。

## 6 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-link-binding-conflict-01…04`
- 机读证据：`phase4-link-binding-conflict-report.json`（checks/phase1/phase2/uiError/retained/retry/请求计数）、`phase4-link-binding-conflict-kernel.json`（intents/adoptions/唯一 auto-1 draft/绑定数/active）、`phase4-link-binding-conflict-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-link-binding-conflict-browser.mjs`、`link-conflict-verify.ts`、`seed-phase4-conflict.ts`、`run-e2e.mjs`（conflict 专用种子/登记/校验分支）

## 7 未验证边界

- 仅验证 **LINK_BINDING_CONFLICT**（同目标 + 同来源工作表 + 不同签名）；LINK_BINDING_CONFLICT 的其它形态（不同来源同一目标属性、已有绑定跨任务来源等）未逐一构造。
- 未验证冲突“修正后重试成功”闭环（重试仅验证仍被拒绝）；阶段2被拒绝后未尝试改选字段/来源后成功（成功路径由 task-31/35/38/46 覆盖）。
- 目标/来源/候选均由一次性库种子（真实 registration API 登记数据集，非真实上传解析；真实上传→候选受服务端模型配置阻塞见 task-40）。
- 面板预检“同提交重复目标/文件/工作表”拦截行为为产品预期，本任务通过两阶段绕过；未在 UI 上做该预检的独立断言（本任务断言的是其导致的按钮禁用，记录为事实）。
- 未发布 draft（active 保持 v22）；认证为 loopback fixture（本机等价，不代表企业 SSO）。
