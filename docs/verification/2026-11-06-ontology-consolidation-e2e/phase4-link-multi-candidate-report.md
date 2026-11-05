# Phase 3：link-existing 多候选同时关联浏览器提交（隔离环境，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` 当前工作树 HEAD `a28cfd52`。**结论：浏览器 3/3 PASS + 内核校验 PASS；2 个对象候选一次提交、各自通过不同已登记来源关联到不同 active 目标对象，各获 1 条 binding；唯一 auto-* draft、sections 保留、objectTypes 不新增、active 不变、同 operationId 幂等。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 测试协议 fixture（账号/会话只落一次性库），不代表企业 SSO/生产 GoTrue；识别/来源登记/内核均为真实隔离实例。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixture | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / `http://127.0.0.1:3569` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_aba70d3ff8`（手动兜底 drop 成功）/ 隔离 namespace `p1-e2e-aba70d3ff8`（清空） |
| 内核种子 | active published v22（33 对象/38 关系/211 属性，sections 保留） |
| 任务种子 | link 任务含 **2 个对象候选**：① `phase4-link-candidate`（证据=CSV 来源）② `phase4-link-candidate-2`（证据=Q2 来源）；2 个文件/工作表（CSV/Q2，列 id/name/status、各 2 行、标识值不重复：1/2 与 3/4） |
| 来源登记 | 一次性库内构造两套解析数据集，经真实后端 `POST /api/data/registrations`（一次请求 2 文件）登记为本体来源（200） |

```bash
$env:E2E_BROWSER_SCRIPT='phase4-link-multicandidate-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

## 2 PASS 清单（3/3，真实 Playwright）

| # | 验收点 | 证据 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台；登录/入场重定向竞态用等待 URL+重试收口 | `phase4-link-multi-candidate-01-start.png` |
| 2 | 双候选同时 link 计划 | 勾选 2 个候选 → 各自“采纳并关联已有对象”：候选①目标 `object-create-28cde791…` + CSV、候选②目标 `object-create-72ad68fb…` + Q2；各自来源标识 `id`、映射 `name→目标 source 属性（sourceField=id）`；采纳汇总 **2 / 2**、预检 **0 issue**、`核对采纳变更（2）` 可点 | `phase4-link-multi-candidate-02-plans.png` |
| 3 | 确认提交 | 核对 Modal → 确认采纳 → **HTTP 200 committed**（receipt `adoptRecognitionCandidates` **rev 2**）→ 成功提示“已写入内核 draft（内部修订 2）”；命令 payload 含 2 candidates、均 `mode=link-existing` 且 target/source 各自正确 | `phase4-link-multi-candidate-03-confirm.png`、`04-success.png` |

页面健康：`pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`。

## 3 内核/DB 校验（`phase4-link-multi-candidate-kernel.json`）

- PG `model_sync_intents`：rev1（两来源登记）与 rev2（双候选采纳）均 **applied**；workspace revision 2。
- 隔离 namespace：**唯一 `auto-1` draft（revision 2）**，sections `[source, snapshot]` 保留，**objectTypes 仍 33（未新增对象类型）**，bindings **35→37**；**两个目标对象各获自己来源的 1 条 binding**：
  - `object-create-28cde791…` ← `binding-file-ce9e3050…`（sourceEntity **CSV**、sourceKey `id`、mapping `property-f73a… ← id`）
  - `object-create-72ad68fb…` ← `binding-file-2ba26c98…`（sourceEntity **Q2**、sourceKey `id`、mapping `property-5164f816… ← id`）
- active 仍 v22（digest `78a1cba7…`，采纳未隐式发布）。
- **幂等**：同 operationId 经真实 `RecognitionKernelAdoption` 重放 → 同一 receipt（rev 2），且 draft 数/修订/绑定数/PG revision 完全不变（`unchanged: true`）。

## 4 迭代中发现并修正的问题（非产品缺陷）

- 候选①原本带两条证据（CSV+Q2，为多来源任务复用），多候选任务中 UI 为它生成 2 个来源，只填 CSV 时 Q2 未填 → 预检明确报“请选择来源标识字段/需要属性映射”。按任务语义把候选①收敛为单来源证据（候选②用 Q2）后通过；说明 UI 预检正确拦截不完整计划。
- 登录后 `/workbench` 入场重定向与原生欢迎层存在竞态：改为等待 workbench URL + 首页选择重试（测试侧稳定性修复）。
- 提交按钮在识别面板内部滚动容器中仍用 DOM click 驱动（真实 React 事件）；非产品交互缺陷。

## 5 清理记录

- 自身进程：`browser-check`/`link-multicandidate-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue` 全部结束；3567/3568/3569 已释放。
- 一次性 PostgreSQL 库：编排 finally 的 drop 因残留连接报 `permission denied to terminate process`（`databaseDropped:false`），已用 `.local/phase3/e2e/cleanup-orphan.mjs` 兜底 **drop 成功**（`databaseDropped:true`）。
- 隔离 Neo4j namespace `p1-e2e-aba70d3ff8`：`namespaceDropped:true`。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-link-multi-candidate-*` 新证据文件）；证据 JSON 已扫描无 secret。

## 6 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-link-multi-candidate-01-start.png`、`02-plans`、`03-confirm`、`04-success`
- 机读证据：`phase4-link-multi-candidate-report.json`（checks/plans/command/200 响应体/notice）、`phase4-link-multi-candidate-kernel.json`（intents/唯一 auto-1 draft/双目标 binding/active/幂等）、`phase4-link-multi-candidate-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-link-multicandidate-browser.mjs`、`link-multicandidate-verify.ts`、`seed-phase4-extras.ts`（双候选+双文件）、`run-e2e.mjs`

## 7 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- 仅验证 2 个候选 / 2 个目标 / 2 个已登记来源；未覆盖 3+ 候选、同一目标多来源（多来源由 task-35 覆盖）、候选间依赖/冲突。
- **可选失败分支（重复 id/绑定冲突）未构造**：本轮未提交失败版本；产品对重复记录标识的拒绝行为已在 task-35 迭代中观察到（LINK_IDENTITY_INVALID）。
- 来源登记用真实 API + 一次性库构造数据集/行（非真实上传解析链路）；目标对象为无既有绑定的演示对象。
- 未发布该 draft（active 保持 v22）。
- 编排进程清理的数据库 drop 有兜底脚本（残留连接导致首次失败），生产验收不应依赖该兜底。
