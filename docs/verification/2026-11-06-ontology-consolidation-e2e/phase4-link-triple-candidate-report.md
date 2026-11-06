# Phase 3：link-existing 3 候选同时关联浏览器验收（隔离环境，2026-11-06）

代码基线：当前工作树 HEAD `550075d4`。**结论：真实浏览器一次提交 3 个对象候选、各自 link 到不同 active 目标对象/不同已登记来源，HTTP 200 committed；内核唯一 auto-* draft、objectTypes 不新增、3 个目标各 1 条 binding、active 不变、同 operationId 幂等。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 协议 fixture（账号/会话只落一次性库），不代表企业 SSO/生产 GoTrue；识别任务/来源登记/内核均为真实隔离实例。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixture | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / `http://127.0.0.1:3569` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_1ec10df141`（drop）/ 隔离 namespace `p1-e2e-1ec10df141`（清空） |
| 内核种子 | active published v22（33 对象/38 关系/211 属性，sections 保留） |
| 任务种子 | link 任务 3 个对象候选；3 个已登记来源 CSV/Q2/Q3（各 id/name/status 列、2 行，来源标识值 1/2、3/4、5/6 不重复） |
| 来源登记 | 真实 `POST /api/data/registrations`（一次请求 3 文件）→ 200；sourceId `file-bbbb…`/`file-cccc…`/`file-8888…` |
| 命令 | `$env:E2E_BROWSER_SCRIPT='phase4-link-triple-candidate-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs` |

## 2 PASS 清单（3/3，真实 Playwright）

| # | 验收点 | 证据 |
| --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台 |
| 2 | 三候选同时 link 计划 | 勾选 3 候选 → 各自“采纳并关联已有对象”：①目标 `object-create-28cde791…`（CSV，sourceKey=id，mapping `name→property-f73a…`）②目标 `object-create-72ad68fb…`（Q2，mapping→`property-5164f816…`）③目标 `object-create-ab7ec79e…`（Q3，mapping→`property-da64b1d0…`）；采纳汇总 **3/3**、各自预检 **0 issue**、`核对采纳变更（3）` 可点 |
| 3 | 确认提交 | 核对 Modal → 确认采纳 → **HTTP 200 committed**（receipt `adoptRecognitionCandidates` **rev 2**）→ “已写入内核 draft（内部修订 2）”；命令 payload 含 **3 candidates 均 link-existing**，target/source/sourceKey/mapping 与计划一致 |

截图：`phase4-link-triple-candidate-01-start.png`、`02-plans.png`、`03-confirm.png`、`04-success.png`。页面健康：`pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`。

## 3 内核/DB 校验（`phase4-link-triple-candidate-kernel.json`）

- PG `model_sync_intents`：rev1（三来源登记）与 rev2（三候选采纳）均 **applied**；workspace revision 2。
- 隔离 namespace：**唯一 `auto-1` draft（revision 2）**，sections `[source, snapshot]` 保留，**objectTypes 仍 33（未新增）**，bindings **35→38**；**3 个目标各获 1 条 binding**：
  - `object-create-28cde791…` ← CSV（sourceEntity CSV、sourceKey `id`、mapping `property-f73a… ← id`）
  - `object-create-72ad68fb…` ← Q2（mapping `property-5164f816… ← id`）
  - `object-create-ab7ec79e…` ← Q3（mapping `property-da64b1d0… ← id`）
- active 仍 v22（采纳未隐式发布）。
- **幂等**：同 operationId 经真实 `RecognitionKernelAdoption` 重放 → 同一 receipt（rev 2），draft 数/修订/绑定数/PG revision 完全不变（`unchanged: true`）。
- 命令 operationId：`8aabc5bf-553c-46f4-b480-3a5fb650c48d`。

## 4 迭代修正（测试侧，非产品缺陷）

- 3 候选卡片高度使“添加属性映射”按钮落在识别面板内部滚动容器视口外，Playwright 原生 click 报 outside viewport → 改用 `locator.evaluate(node => node.click())`（DOM click 触发真实 React 事件）；与 task-31/35/38 同类 Playwright 限制。
- 校验脚本证据文件名原先硬编码为 `phase4-link-multi-candidate-kernel.json`，三候选运行会覆盖 2 候选证据；已改为 `E2E_VERIFY_FILE` 可配（三候选写 `phase4-link-triple-candidate-kernel.json`），并从 task-38 summary 恢复 2 候选 kernel 证据（workspace `p1-e2e-aba70d3ff8`），两份证据互不覆盖。

## 5 清理记录

- 自身进程：`browser-check`/`link-triple-candidate-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue` 全部结束；3567–3569 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_1ec10df141`：`databaseDropped:true`；复查 `pg_database` 无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 Neo4j namespace `p1-e2e-1ec10df141`：`namespaceDropped:true`。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-link-triple-candidate-*` 新证据文件）；失败截图已清理；证据 JSON 已扫描无 secret。

## 6 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-link-triple-candidate-01…04`
- 机读证据：`phase4-link-triple-candidate-report.json`（checks/plans/command/receipt/notice）、`phase4-link-triple-candidate-kernel.json`（intents/唯一 auto-1 draft/3 目标 binding/active/幂等）、`phase4-link-triple-candidate-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-link-triple-candidate-browser.mjs`、`link-multicandidate-verify.ts`（支持 E2E_VERIFY_FILE 与 N 候选绑定数）、`seed-phase4-extras.ts`（第三候选/第三来源）、`run-e2e.mjs`（triple 前缀参数化）

## 7 未验证边界

- 仅验证 **3 候选**；4+ 候选、候选间同目标/同来源冲突、单候选多来源（由 task-35 覆盖）未在本链路组合验证。
- 每个候选各 1 个来源；3 个目标互不相同且无既有 binding（未覆盖目标已有绑定/冲突的 link 分支）。
- 目标对象/来源均为一次性库构造的种子（真实 registration API 登记数据集，非真实上传解析链路）；候选对象定义来自种子任务（真实上传→分析→候选路径仍受服务端识别 Agent/模型配置阻塞，见 task-40）。
- 未发布该 draft（active 保持 v22）。
- 认证为 loopback GoTrue fixture（本机等价，不代表企业 SSO）。
