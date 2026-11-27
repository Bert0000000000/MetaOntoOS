# MetaOntoOS 独立交叉审核 B — 数据中心 × 应用中心 × AI 中心（只读）

STATUS: DONE

- 审核日期：2026-11-26 00:51–01:33（Asia/Shanghai）
- 分支：`audit/round1-2026-11-26`（未提交、未改动任何产品文件）
- 实例：官网/工作台 `http://127.0.0.1:3103`，业务 API `http://127.0.0.1:3104`（`/health` ready，scope `local-development-workspace`）
- 数据版本：语义 `dataRevision=20`、`authorizationRevision=36`；生效模型 `local-ontology v23.1`（digest `ab894eb3…886d`，published + active + workspaceActive），另有 v22 published 但 inactive、`auto-23` draft、`本地初始化验收_20261026 v1` published 但 workspaceActive=false
- 本报告只记录实测；代码推断标注“疑似”。证据目录 `verification/2026-11-26-round1/v2-data-app/`（scripts/、raw/、screenshots/）。

## 方法与关键前提（先纠正一个环境陷阱）

1. 官方入口是 3103 的个人运行时网关，业务前缀对浏览器会话要求 cookie，并且**由网关自行解析账号**；手工附加 `x-metaontoos-account-match` 会让网关进入 503 `PERSONAL_RUNTIME_UNAVAILABLE`（`raw/asset-retest.json`、`raw/fresh-session.json`），不能据此判缺陷。
2. 干净会话（dev-login 后同源 fetch，无手加头）实测：`data-api/assets` 200、`ontology-kernel-api/models` 200/4051ms、`semantic-data-api/catalog` 200/2890ms、`semantic-data-api/status` 200/4479ms（`raw/clean-routes.json`）。
3. 直连 3104 需 `Authorization: Bearer <apiToken>`（读自 `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json`，不落盘不回显）+ `Cookie metaontoos_session` + 同源 `Origin`；应用接口另需 `x-metaontoos-application-ingress: human`。73 个直连探针见 `raw/api-battery-direct.json`。
4. Playwright：`METAONTOOS_PLAYWRIGHT_PACKAGE=C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json`；登录脚本参考 `D:/Hermes/Runtime/MetaOntoOS/development/reverify-round3.mjs`。

## 覆盖矩阵

| 编号 | 能力 | 结论 | 证据 |
| --- | --- | --- | --- |
| A1 | 数据资产/目录：列表、详情、来源与版本、分页/筛选 | PASS（列表/详情/版本/行数据/分页边界均 200/422；空态未见） | `api-battery-direct`: assets 200/4792ms、page2 200、pageSize 51/0/1000→422、detail 200、versions 200、rows 200；unknown asset→422 |
| A2 | 数据集成：连接器/来源、连通性、同步任务 | PARTIAL（connectors/sources/datasets/schedules 200；写动作与连通性测试按只读约束未执行） | sources 仅 1 条 disabled 临时来源 `845c2318…60ff`；`GET source/:id` 404；runs 参数校验 422 |
| A3 | 数据治理：技术映射/质量规则/待处理 | PARTIAL/BLOCKED（治理列表接口以 page/pageSize 调用返回 422；UI“待处理”走语义工作区，未验证规则执行证据） | `governance?page=1&pageSize=5` 422 `INVALID_DATA_REQUEST`；metadata-changes 200 |
| A4 | 数据运算：任务创建/运行/产物/版本 | PARTIAL（`compute/definitions`、`compute/runs` 均 200 空列表；无任务可验证产物与“失败不覆盖上一可用版本”） | `raw/api-battery-direct.json` |
| A5 | 运行中心：记录、状态、耗时、错误、limit 边界、5xx 脱敏 | PASS（operations 200，limit=0→422；5xx 返回结构化 `PERSISTENCE_FAILED` 且无堆栈；service-calls 有耗时记录） | `service-calls` 200，含 `semantic/status durationMs=12879`（2026-11-25T17:11Z） |
| A6 | 数据服务：定义/发布/查询/契约边界 | BLOCKED（`services` 200 空数组，无已发布服务可 invoke） | `services: {"items":[]}`；`metrics: {"items":[]}` |
| A7 | 事实与来源：原始值/来源/批次/运行证据 | PARTIAL（资产响应含 `sourceName`、`rowCount`、datasetId；运行证据仅在 service-calls 中；部分结果与完整结果标记未验证） | `raw/api-battery-direct.json` |
| B1 | 应用中心：提案创建/列表/详情/确认、403 引导 | PARTIAL/BLOCKED（capability 200；proposals/list 恒 403 `APPLICATION_POLICY_UNAVAILABLE`，提案主流程不可用；UI 有技术码引导） | `raw/api-battery-direct.json`、`raw/ui-nav.json` 文本 |
| B2 | 业务写动作只经应用中心，不直写存储 | PASS（数据宿主无任何语义写路由；数据 API 写语义→404，语义 API 写→405，内核命令经宿主→400） | `raw/clean-routes.json`：POST `data-api/semantic/objects`→404“数据接口不存在”、POST `semantic-data-api/objects`→405、POST `ontology-kernel-api/…/commands`→400“本体数据接口路径无效” |
| C1 | AI 中心：数字员工列表/详情/能力配置、团队入口 | PARTIAL（后端 employees 200 两名已发布员工；详情含 skills/allowedTools；UI 数字员工与个人实例不可用） | employees `b855f386…`（研究分析员 v1）、`3f4e3b4d…`（质量审阅员 v1）；UI：“当前个人工作台请求无法完成”“不可用·当前个人实例无法确认 HuntianOS 预设的平台归属” |
| C2 | 知识库：来源/检索/条目、历史 U+FFFD | FAIL（3 条文档标题、sourceRef 全为 U+FFFD；检索“设备”0 命中；similar 返回的 chunk 文本同样乱码） | 文档 `0e4bac89…`、`55afa16a…`、`76681fc4…`；`search {query:"设备"}`→`{"items":[],"hiddenFields":[]}` |
| C3 | 失败/空态可见，未配置不假装可用 | PASS（resources 空但返回 `canWrite/canPublish/canManage`；AI UI 明确显示“不可用”而非假数据） | `raw/api-battery-direct.json`、`raw/ui-nav.json` |
| D1 | 已发布本体→业务对象目录→数据服务，版本一致；未发布不可见 | PARTIAL（catalog v23.1 与内核定义 34 类型/39 关系/属性数完全一致、digest 一致；objects/relations 均为 0 条；数据服务无已发布服务，端到端查询未闭环） | `catalog` 21211B，v23.1 `workspaceActive=true`；objects `total=0`；未发布 v999→语义 404 |
| D2 | 结果字段/类型与定义一致；不返回未授权字段 | BLOCKED（对象实例为 0，无行级结果；仅能比对定义：catalog 34 类型与内核 `definition` 逐类型 propertyCount 0 缺失 0 不符） | 比对脚本输出：`missing=0 mismatch=0`，relation 39/39 |
| D3 | API + UI 各验证一次，记录耗时/错误码 | PARTIAL（API 完成；UI 01:10 曾成功渲染三中心并截图，01:14 后持续卡死） | `screenshots/11-data-center.png`、`12-application-center.png`、`13-ai-center.png`；`raw/ui-nav.json` |
| D4 | 数据中心不编辑业务语义（找编辑入口/写接口，确认拒绝或不存在） | PASS（宿主 data-api 无写语义路由；三种写尝试 404/405/400；数据前端仅只读语义面板） | `raw/clean-routes.json`；`integrations/dsh-workbench/src/data-api-host.mjs:249` 仅 mapping-result 查询 |

## 已确认缺陷（findings.json）

1. **P1 知识库文档与检索被 U+FFFD 污染**：3 条文档标题/sourceRef/切片全部为替换字符；`search "设备"` 返回 0 条，`similar "设备"` 返回 3 条乱码切片。知识库当前唯一 3 篇文档均不可读、不可检索。根因疑似导入解码（GBK→UTF-8）错误或历史数据未修复，代码侧待定位。证据：`raw/api-battery-direct.json`（knowledge.*）、`raw/gateway-routes.json`（documents 200 同乱码）。
2. **P1 工作台 UI 反复卡死在 “Loading plugins…”**：01:14–01:26 连续 4 次（含全新浏览器上下文 + 新 dev-login），root 仅 273B、25s 无渲染；控制台 `ws://127.0.0.1:9230/ingest` 403、插件资源 403、“该会话流未获准访问”，同时 `/metaontoos-platform/personal-runtime` 200 ready。01:10 同一自动化方式曾成功渲染并截图。用户侧表现为所有中心不可进入；疑似个人运行时会话/插件流授权在重复登录后未刷新，无自愈路径。证据：`raw/blank-diag.json`、`screenshots/50-blank-diag.png`、`raw/fresh-session.json`。

## 疑似（未计入 findings）

- 语义内核 `GET /api/ontology/kernel/models/local-ontology/versions/999` 返回 **200 + body `null`**，而数据语义接口对未发布/不存在版本返回 404。契约不一致（疑似 controller 未把 null 转 404）。计入 P2 缺陷（可复现，置信度高）。
- 应用中心提案列表 403 `APPLICATION_POLICY_UNAVAILABLE`：`backend/src/application/authority.ts:20` 要求“恰好一条执行策略 + 有效人工组”，本地库不满足（0 或多条）。属验收环境配置缺失而非代码缺陷；但提案创建/列表/详情/确认全部不可用，B1 只能部分判定。
- 语义 `status` 首次 12879ms、catalog 2890–3850ms、kernel/models 4051–6627ms、assets 5 行 4792ms；UI 多次显示“无法读取本体内核版本目录/请重试”。P2 性能/可用性观感（已计入 findings：读取延迟）。
- AI 宿主白名单不含 `/employees`（`ai-api-host.mjs:7` 仅 resources/runs/model-credentials），`/ai-api/employees` 经 3103 → 404“本体接口不存在”，后端 3104 同路径 200。若团队编排依赖该入口则受影响；UI 当前走 personal-ai-api，故列 P3。
- 未做：知识库真实接入来源、数据源连通性测试、同步任务真实运行、质量规则执行证据、数据服务发布/调用、对象行级字段授权（实例为 0）、应用提案确认/执行（策略不可用）。

## 边界与未覆盖

- 只读约束下未执行任何写操作（新建数据源/任务/服务/提案），因此“失败可见、不静默成功”“失败不覆盖上一可用版本”只能从接口结构与空态判断，未做故障注入。
- 数据服务的 `services` 与对象实例均为空，D1/D2 的消费链无法端到端验证（BLOCKED，不判 PASS/FAIL）。
- 工作台 UI 在 01:14 后不可用，UI 侧的 A2–A6、B1、C1 细项与 D3 的 UI 重验未完成；已用 01:10 的页面文本/截图作为一次性 UI 证据。
- 未读取或改动生产配置、数据库；未重启实例。

## 复现入口

- 直连电池：`node verification/2026-11-26-round1/v2-data-app/scripts/api-battery-direct.mjs`（需实例与私有 token，输出 `raw/api-battery-direct.json`）
- 网关干净路由：`node …/scripts/clean-routes.mjs`（Playwright dev-login 后同源 fetch）
- UI 停摆诊断：`node …/scripts/blank-diag.mjs`、`fresh-session.mjs`
- 网关对照：`node …/scripts/gateway-routes.mjs`（故意手加 account-match 头，用于说明网关行为，勿作为缺陷证据）
