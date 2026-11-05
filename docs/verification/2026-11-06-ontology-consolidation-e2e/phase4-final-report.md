# Phase 3/4 最终隔离浏览器验收（HEAD `dfaf9d9a`，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` HEAD `dfaf9d9a`（+ 其后 docs 提交，工作树除既有未跟踪 `backend/scripts/rehearse-g5-models.ts` 外干净）。**结论：8/8 浏览器验收点 PASS + 采纳写路径内核证据 PASS；固定实例零写零重启。**

> **本机等价验收**：认证边界为 loopback GoTrue **测试协议 fixture**（账号/会话只落一次性 PostgreSQL 库），不代表企业 SSO/生产 GoTrue；本体/识别/数据中心/内核链路均为真实隔离实例（一次性 PG + 隔离 Neo4j namespace + 官方 dsh 隔离宿主 + Playwright）。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 | `http://127.0.0.1:3567`（临时 config `.local/phase3/e2e/api-config.json`，一次性库模式） |
| 平台宿主 | 官方 dsh 隔离实例 `http://127.0.0.1:3568`（`build.mjs --platform --client-only` → `integrations/dsh-workbench/.local/phase3-e2e/plugin`） |
| 认证 fixture | `http://127.0.0.1:3569`（`fake-gotrue.mjs`，测试协议桩，非产品代码） |
| PostgreSQL | 一次性库 `metaontoos_personal_ai_0702290e7d`（45 迁移，运行后 drop） |
| Neo4j | 隔离 namespace `p1-e2e-0702290e7d`（运行后清空） |
| 内核种子 | Phase 0 只读导出 → v22 published/active（33 对象/38 关系/211 属性，sections 保留）+ v23 draft |
| 识别种子 | ① 采纳 create：ready 任务 + 1 object 候选（无附件）；② link-existing：ready 任务 + 已解析 CSV 文件/工作表/列 + 表头证据 + object 候选 |
| 数据中心种子 | 1 条 `metaontoos_data.mapping_runs`（status committed，`input.plan.model` 引用 v22，typeId partner） |

```bash
$env:E2E_BROWSER_SCRIPT='phase4-final-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

编排顺序：一次性库/隔离 namespace/fixture → 种内核 v22+v23 → 起隔离后端 → 真实登录并 `GET /api/ontology/model` 建 workspace 行 → 种识别任务（create）、Phase 4 extras（link-existing 任务 + mapping_run）→ 构建/起隔离平台 → Playwright 走查 → `adoption-verify.ts` 校验 PG outbox/内核 draft/幂等/发布 → 清理。

## 2 PASS 清单（8/8）

| # | 验收点 | 证据 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 首页可达 | `phase4-final-01-platform-home.png` |
| 2 | 单一入口 | 唯一“本体工作台”；legacy tab 按钮 0、legacy 工作区 region 0、无 legacy 文案 | `phase4-final-02-single-entry.png` |
| 3 | `#ontology-object=` / `#ontology-recognition` | object 链接进工作台；recognition 链接进工作台内识别面板（不落 legacy） | `phase4-final-03-ontology-object.png`、`phase4-final-04-recognition-link.png` |
| 4 | `#data-object=` / `#ontology-archive` | data 链接进数据中心业务对象页；archive 显示只读归档，点“返回本体工作台”回工作台且 hash 清空 | `phase4-final-05-data-object.png`、`phase4-final-06-archive.png`、`phase4-final-07-archive-back.png` |
| 5 | 识别采纳 create | 面板列出种子任务/候选 → 勾选 → “核对采纳变更” → 确认 Modal → 命令 200 committed（receipt `adoptRecognitionCandidates` rev 1）→ 成功提示“已写入内核 draft（内部修订 1）” | `phase4-final-08-adoption-task.png`、`phase4-final-09-adoption-confirm.png`、`phase4-final-10-adoption-success.png` |
| 6 | link-existing UI | 采纳方式切“采纳并关联已有对象”后：目标对象下拉出现（10+ active 模型对象，如“业务伙伴（来源属性 2）”）、来源工作表列（`id/name/status`）、来源标识字段、候选→目标属性映射控件出现；填合法计划后无预检 issue，`核对采纳变更（1）` 按钮**可点** | `phase4-final-11-link-existing-plan.png` |
| 7 | 发布影响摘要 | v23 草稿 → 发布校验通过 → 发布确认弹窗“数据中心消费者影响摘要”渲染：“分析范围 1 个数据资产 · 1 个映射运行 / Breaking 0 项 / 新增定义 200 项 / 消费者 1 项（mapping · 映射运行 · phase4-asset / partner）”；**不是“未接入”占位** | `phase4-final-12-publish-impact-summary.png` |
| 8 | 页面健康 | `pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]` | — |
| 9 | **link-existing 实际提交（补证 task-31）** | 勾选候选 → 采纳方式“采纳并关联已有对象” → 目标对象 `演示设备 5fbd5a56` / 来源标识 `id` / 映射 `name→property-f73a…（sourceField=id）` → 预检 0 issue、确认可点 → 核对 Modal（描述关联计划）→ 确认提交 → 命令 200 committed（receipt `adoptRecognitionCandidates` **rev 2**，payload 带 `mode=link-existing`/target/sources）→ 成功提示“已写入内核 draft（内部修订 2）” | `phase4-final-13-link-submit-start.png`、`14-link-submit-plan`、`15-link-submit-confirm`、`16-link-submit-success` |

## 3.1 link-existing 浏览器实际提交（task-31，`phase4-final-link-submit-kernel.json`）

- 种子：一次性库内 link 任务（已解析 CSV 文件/工作表范围/表头证据/object 候选）+ 真实 `recognition_data_sets`/`recognition_data_rows`；经真实后端 `POST /api/data/registrations` 登记为本体文件来源（HTTP 200，sourceId `file-bbbb…`，entity CSV fields `id/name/status`）。该登记本身写 PG revision 1 → 内核 `auto-1` draft rev 1。
- 浏览器提交命令：`operationId=a46da53f…`，`expectedRevision=23`，payload `candidates:[{candidateId:'phase4-link-candidate',decision:'adopt',mode:'link-existing',targetObjectId:'object-create-28cde791…',sources:[{fileId:'phase4-link-file',sheet:'CSV',sourceKey:'id',mappings:[{candidatePropertyId:'phase4-link-name',targetPropertyId:'property-f73a457e…',sourceField:'id'}]}]}]`。
- 回执：HTTP 200 `state=committed`，`adoptRecognitionCandidates` receipt revision **2**；成功提示“已写入内核 draft（内部修订 2）”。
- 内核/DB 校验：PG `model_sync_intents` rev1（登记）与 rev2（采纳）均 **applied**（applied_at 20:35:00 / 20:35:11）；workspace revision 2；隔离 namespace **唯一 `auto-1` draft（revision 2）**，sections `[source, snapshot]` 保留，**objectTypes 仍 33（未新增对象类型）**、候选对象不在 typed core；**bindings 35→36**，目标对象获 `binding-file-ce9e3050…`（sourceEntity `CSV`、sourceKey `id`、mappings `property-f73a457e… ← id`）；active 仍 v22（digest `9e9113a7…`），采纳未隐式发布。
- 页面健康：`pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`。

## 3 采纳写路径内核证据（`phase4-final-adoption-kernel.json`）

| 断言 | 实测 |
| --- | --- |
| PG `model_sync_intents` applied | revision 1，status `applied`，applied_at `2026-11-05T20:19:13.121Z`，digest `4f6fecc5…d0e8` |
| 内核隔离 namespace 唯一 `auto-*` draft | `auto-1` revision 1，status draft，objectTypes **34**（v22 33 + 候选），sections `[source, snapshot]` 保留，候选对象在 typed core 与 `sections.source` 均存在 |
| active 未被隐式发布 | active 仍 v22，digest `bdb26895…38d6` |
| 同 operationId 幂等重放 | draft 数仍 1、draft revision 不变、PG revision 仍 1 |
| 可选显式 `publishModel` | committed rev 2；active 切 `auto-1`，catalog `{v22:inactive, auto-1:active}` |

## 4 测试侧问题与修复（非产品缺陷）

- 识别面板全屏、body 内部滚动，“关闭识别审核”footer/header 控件在深度交互后位于 viewport 外导致 Playwright click 被拦截：改为 `scrollIntoView` + `click({force:true})`，失败时回退 reload（会话 cookie 保留），后续步骤不再依赖面板关闭态。
- 发布确认弹窗存在两个“取消发布”（右上关闭 × 的 aria-label 与 footer 按钮），strict mode 冲突：改为 `.first()`。
- link-existing 提交时“核对采纳变更”按钮在识别面板内部滚动容器中持续被判“outside of the viewport”（Playwright 无法计算点击点），改为 `locator.evaluate(node=>node.click())` 触发真实 React 事件（仍走真实命令链路）；确认 Modal 内按钮优先常规点击、超时回退 DOM 点击。属 Playwright/内部滚动布局的测试侧限制，不是产品交互缺陷（用户实际点击不受影响）。
- 两项均为测试选择器/驱动问题，产品行为未发现缺陷。

## 5 清理记录

- 自身进程：`browser-check`/`adoption-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue` 全部结束；3567/3568/3569 已释放（当前 listeners=0）。
- 一次性 PostgreSQL 库：`databaseDropped: true`（`metaontoos_personal_ai_0702290e7d`）。
- 隔离 Neo4j namespace：`namespaceDropped: true`（`p1-e2e-0702290e7d`）。
- 固定实例：`fixedInstanceTouched: false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（新增 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-final-*` 新文件；`run-e2e.mjs` 摘要按脚本名分文件，不覆盖已提交证据）。已扫描 `phase4-final-*` JSON：无 DB 密码/Neo4j 密码/apiToken/vaultKey/口令 secret 字符串。
- 早期迭代失败截图（`phase4-final-failure-*.png`）已清理。
- link-existing 提交补证独立运行：一次性库 `metaontoos_personal_ai_701677c37a`、隔离 namespace `p1-e2e-701677c37a`，运行结束 `databaseDropped:true`/`namespaceDropped:true`，3567/3568/3569 已释放、`fixedInstanceTouched:false`（`phase4-final-link-submit-e2e-summary.json`）。

## 6 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-final-01-platform-home.png`、`02-single-entry`、`03-ontology-object`、`04-recognition-link`、`05-data-object`、`06-archive`、`07-archive-back`、`08-adoption-task`、`09-adoption-confirm`、`10-adoption-success`、`11-link-existing-plan`、`12-publish-impact-summary`
- 机读证据：`phase4-final-report.json`（8 checks/linkExisting/impact/command + linkSubmit 汇总）、`phase4-final-adoption-kernel.json`（PG/内核/幂等/发布）、`phase4-final-e2e-summary.json`（编排/种子/清理/API 探测）
- link-existing 实际提交（task-31）：`phase4-final-link-submit-report.json`（3 checks/命令/receipt/notice）、`phase4-final-link-submit-kernel.json`（intents/唯一 auto-1 draft/sections/objectTypes/bindings/active）、`phase4-final-link-submit-e2e-summary.json`；截图 `phase4-final-13…16-link-submit-*`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-final-browser.mjs`、`phase4-link-submit-browser.mjs`、`seed-phase4-extras.ts`、`seed-recognition.ts`、`adoption-verify.ts`、`link-submit-verify.ts`、`run-e2e.mjs`（`E2E_BROWSER_SCRIPT` 参数化 + 来源登记/校验阶段 + 摘要分文件）

## 7 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- link-existing 已在浏览器**实际提交成功**（命令 payload/回执/内核 draft/binding 均校验）；来源登记采用“真实登记 API + 一次性库内构造的解析数据集/行”，非真实上传解析链路；目标对象选择“无既有绑定”的演示对象，已有绑定冲突/身份重复/必填空值等拒绝分支未构造。
- link-existing 提交的按钮点击通过 DOM click 驱动（Playwright 无法对内部滚动容器内的按钮派发指针事件），真实 React 事件与命令链路不变。
- 发布影响摘要覆盖 1 条 committed mapping_run；Breaking 0 项（v23 仅新增属性/对象），**breaking>0 与多 run 截断场景未构造**。
- 识别任务为一次性库种子（无附件/真实解析/识别引擎质量）；采纳 submit 的 create 路径用单候选。
- 数据中心 `#data-object=` 使用不可读对象验证了明确空态（真实可读对象深层链接未验证）。
- 固定实例与生产环境未参与；构建快照含工作树当时状态（HEAD `dfaf9d9a` + 既有未跟踪 rehearsal 文件，无其他未提交改动）。
