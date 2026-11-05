# Phase 3：link-existing 多来源浏览器提交（隔离环境，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` 当前工作树 HEAD `c3971e33`（任务书标注 `a9dfcc11`；其余成员改 app.ts 期间本任务基于当前工作树构建成功）。**结论：浏览器 3/3 PASS + 内核校验 PASS；2 个已登记来源一次提交、2 条 binding、不新增对象类型、sections 保留、active 不变、同 operationId 幂等。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 测试协议 fixture（账号/会话只落一次性库），不代表企业 SSO/生产 GoTrue；识别/来源登记/内核均为真实隔离实例。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixture | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / `http://127.0.0.1:3569` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_54d68194b4`（drop）/ 隔离 namespace `p1-e2e-54d68194b4`（清空） |
| 内核种子 | active published v22（33 对象/38 关系/211 属性，sections 保留） |
| 任务种子 | link 任务含 **2 个已解析文件/工作表**：`phase4-orders.csv`（sheet CSV）与 `phase4-orders-q2.csv`（sheet Q2），各含 `id/name/status` 列、2 行数据与表头证据；object 候选 1 个 |
| 来源登记 | 一次性库内构造两套 `recognition_data_sets`/`recognition_data_rows`，经真实后端 `POST /api/data/registrations`（一次请求 2 个文件）登记为本体文件来源（200；sourceId `file-bbbb…`/`file-cccc…`，entities CSV/Q2） |

```bash
$env:E2E_BROWSER_SCRIPT='phase4-link-multisource-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

## 2 PASS 清单（3/3，真实 Playwright）

| # | 验收点 | 证据 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台 | `phase4-link-multi-source-01-start.png` |
| 2 | 多来源计划 | 勾选候选 → 采纳方式“采纳并关联已有对象” → 目标对象 `演示设备 5fbd5a56`；**两个来源 fieldset**（CSV / Q2）各自来源标识 `id` + 属性映射 `name→property-f73a…（sourceField=id）`；预检 **0 issue**、`核对采纳变更（1）` 可点 | `phase4-link-multi-source-02-plan.png` |
| 3 | 确认提交 | 确认 Modal（描述关联计划）→ 确认采纳 → **HTTP 200 `state=committed`**（receipt `adoptRecognitionCandidates` **rev 2**）→ 成功提示“已写入内核 draft（内部修订 2）”；命令 payload 含 2 sources（CSV/Q2，sourceKey=id、mappings=id） | `phase4-link-multi-source-03-confirm.png`、`04-success.png` |

页面健康：`pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`。

## 3 内核/DB 校验（`phase4-link-multi-source-kernel.json`）

- PG `model_sync_intents`：rev1（两来源登记）与 rev2（多来源采纳）均 **applied**（applied_at 21:02:39 / 21:02:50）；workspace revision 2；`recognition_adoptions` 记录命令 operationId。
- 隔离 namespace：**唯一 `auto-1` draft（revision 2）**，sections `[source, snapshot]` 保留，**objectTypes 仍 33（未新增对象类型）**，bindings **35→37**；目标对象获得 **2 条 binding**：
  - `binding-file-ce9e3050…` sourceEntity **CSV**、sourceKey `id`、mappings `property-f73a… ← id`
  - `binding-file-aa96bf03…` sourceEntity **Q2**、sourceKey `id`、mappings `property-f73a… ← id`
- active 仍 v22（digest `8ffaf290…`，采纳未隐式发布）。
- **幂等**：同 operationId 经真实 `RecognitionKernelAdoption` 执行器重放 → 同一 receipt（rev 2）；draft 数/修订/绑定数、PG revision、adoption 记录数均不变。

## 4 迭代中发现并修正的种子问题（非产品缺陷）

- 首次运行后端明确拒绝（HTTP 200 客户端显示明确错误态，无成功提示）：两个来源的 `id` 值重复（都是 1/2），目标 reader 合并两绑定后出现重复记录标识 → 产品按 `LINK_IDENTITY_INVALID` 拒绝（**这是正确的身份唯一性保护**）。修正为第二个来源使用不同标识（3/4）后提交成功；该拒绝路径可作正向证据记录。
- 识别面板内部滚动导致“核对采纳变更”等按钮在 Playwright 中判 outside viewport，沿用 DOM click（真实 React 事件）驱动；非产品交互缺陷。

## 5 清理记录

- 自身进程：`browser-check`/`link-multisource-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue` 全部结束；3567/3568/3569 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_54d68194b4`：`databaseDropped:true`；隔离 namespace `p1-e2e-54d68194b4`：`namespaceDropped:true`。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-link-multi-source-*` 新证据文件）；失败截图已清理；证据 JSON 已扫描无 secret。

## 6 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-link-multi-source-01-start.png`、`02-plan`、`03-confirm`、`04-success`
- 机读证据：`phase4-link-multi-source-report.json`（checks/plan/command/receipt/notice/200 响应体）、`phase4-link-multi-source-kernel.json`（intents/唯一 auto-1 draft/2 bindings/active/幂等）、`phase4-link-multi-source-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-link-multisource-browser.mjs`、`link-multisource-verify.ts`、`seed-phase4-extras.ts`（扩展为双文件/双数据集）、`run-e2e.mjs`（多来源登记/脚本参数化/摘要分文件）

## 7 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- 两个来源同属一个 link 任务、一个目标对象；未覆盖 3+ 来源、多候选同时 link、link-existing 失败分支（绑定冲突/必填补值/来源变更）与跨任务来源。
- 来源登记使用真实 registration API + 一次性库构造的解析数据集/行（非真实上传解析链路）；目标对象选择“无既有绑定”的演示对象。
- 提交按钮通过 DOM click 驱动（Playwright 内部滚动限制）。
- 未发布该 draft（active 保持 v22；发布路径由 task-17/29 的脚本证据覆盖）。
