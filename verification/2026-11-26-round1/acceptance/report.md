STATUS: DONE

# MetaOntoOS 全链路本体管理 · Round-1 独立产品验收报告

- 验收日期：2026-11-26
- 验收角色：product-acceptance（独立产品验收，非实现者/修复者）
- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `7d2ab123fee2f627a7e18f184be2a06819eea6f5`（提交仅 D4 验收证据，无产品代码差异）。
- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=162509dfb2d1e4329f1cab9b72480040b9959fb9`，`currentRevision=7d2ab123fee2f627a7e18f184be2a06819eea6f5`（HEAD 为证据提交，运行态为 D4 验证构建）。
- 验收清单：`verification/2026-11-26-round1/ledger/acceptance-criteria.md`（快照 `criteria-snapshot.md`，A1–A11 / B1–B6 / C1–C10 / D1–D4 / E1–E6 / F1–F8 / G1–G8，共 53 项）
- 结论：**不通过**

## 0. 结论摘要

**一句话结论：本轮审计修复、Round5 F3 补丁、C6 运算证据、C5 质量规则证据与 D4 本地故障验证均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现与版本感知、C5 质量规则字段定位、D4a AI 故障/超时/限流/密钥/目的地策略均已独立复核；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 关闭为非阻断；D4a 本地 PASS，但 D4 生产出网/真实外部 provider 未验证，D4 整体为 PARTIAL；A–G 仍有 25 项 PARTIAL、0 项 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**

| 状态 | 数量 |
| --- | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 |
| 合计 | 53 |

> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07（§17）完成 F3/C7 分页契约独立复签，F3/C7 转 PASS、ACC-001 关闭；Addendum 08（§18）完成 C6 运算可复现/版本感知独立复签，C6/ACC-007 转 PASS；Addendum 09（§19）完成 C5 质量规则/字段定位独立复签，C5/ACC-006 转 PASS；Addendum 10（§20）完成 D4 本地复核：D4a PASS、D4 PARTIAL（生产出网未验证）；总体验收仍为不通过。

判定依据：

- `通过` 要求 A–G 所有 P0/P1 通过；当前 28 PASS / 25 PARTIAL / 0 BLOCKED，D4 与其余 24 项 PARTIAL 均未达到“通过”，不满足。
- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，D4 是 PARTIAL 而非单纯外部 Billing/已登记低风险 P2，且仍有其他核心 PARTIAL，故不满足。
- `不通过` 的核心事实：F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已由 §17/§18/§19 独立复签闭环；D4a 本地故障/密钥/目的地策略由 §20 复核 PASS，但 D4 的生产出网（安全组/防火墙/代理）与真实外部 provider 未验证，D4 整体只能 PARTIAL；按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。
- 本结论**不是**对本轮修复的否定：本轮修复项均通过独立复核，未发现 mock、越权或数据不一致回归；不通过是因为“全链路验收”本身尚未达到交付门槛。

## 1. 环境、方法与边界

### 1.1 运行态

```
$ npm run dev:status --silent
sourceRoot  repo
currentRevision 4903bde6f530203250c55c9c769d93b35941664b
runningRevision 4da5141bae97c5b1bf7d60d43af90befee9d9821
website    http://127.0.0.1:3103/website/
workbench  http://127.0.0.1:3103/
api        http://127.0.0.1:3104
platformRunning true
apiRunning      true
```

### 1.2 证据分层

- **代码态**：`git show 0b6bbb6d` / `git log fe794d58..0b6bbb6d`，审查 `fee3de9e`（DSH 0.2.3）与 `12762261`（审计修复）；运行态启动后的 HEAD `59b8d4cf` 仅含 verification/docs 提交，未改产品代码。
- **测试/构建态**：backend typecheck、targeted tests、全量 tests、dsh tests/typecheck、frontend tests/build、quality-gate 与 self-test。
- **运行态**：3103/3104 只读 HTTP 探针、Playwright 登录与工作台/五中心/本体编辑器、知识库检索、AI 员工路由、登录超时注入、首屏计时。
- **未做**：未重启实例、未迁移数据库、未提交/切分支/合并、未修改产品代码、未执行写业务数据；仅写 `verification/2026-11-26-round1/acceptance/`。

### 1.3 过程事件（透明记录）

- 我按任务要求运行 `npm run build --prefix frontend`，改写了 `frontend/apps/website/dist`；`website-host.mjs:23/:43` 对 dist 做启动时/运行时摘要校验，导致 3103 一度对所有页面返回 `409 Website build changed; restart its owned platform instance.`。
- 我未自行重启，已即时报告 lead；lead 用 `npm run dev:restart` 恢复 3103，并确认运行态回到 `0b6bbb6d` 后，我重新完成全部运行态复核。该事件不影响本报告结论，但说明 3103 的构建产物与运行实例存在绑定。


## 2. A–G 覆盖矩阵

> A6 编号冲突说明：验收清单 A6 = “同一 operationId 幂等回执”；审核报告/issue #48 的 A6 = “编辑器退出缺陷”。本表严格按验收清单编号；编辑器退出作为本轮修复项单列于 §3。

### A. 本体中心（11 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| A1 创建/编辑/保存草稿持久化 | PARTIAL | `frontend/packages/workbench/tests/model-workspace-state.test.mjs:14` 覆盖保存 deep copy + 精确回读；运行态未执行保存写操作，刷新持久化未在运行态复核 |
| A2 草稿与已发布分离 | PASS | `probe-ui-v2.json`：v22 rev23 / v23.1 rev4 为 published，auto-23 rev27 为 draft；数据中心目录不含 auto-23（v1 C1） |
| A3 显式发布 + already:true | PARTIAL | `backend/src/ontology-kernel/platform-service.ts:64-74` 已实现 `already:true`；未重复发布，无显式断言（P3） |
| A4 active/workspaceActive 唯一性 | PASS | `probe-ui-v2.json` 仅 v23.1 `active/activeInModel/workspaceActive=true`；`ontology-authority-invariants.test.ts:61-80,101-153`；targeted 32/32 |
| A5 expectedRevision 冲突 + actualRevision | PASS | v1：`expectedRevision 0 → 200 REVISION_CONFLICT actualRevision 27`；单测 `ontology-kernel-service.test.ts:163` |
| A6 同一 operationId 同一回执 | PASS | `ontology-kernel-service.test.ts:164-171` 回放返回相同 committed receipt；targeted pass |
| A7 回滚仅限已发布 + 拒绝码 | PASS | `ontology-kernel-service.test.ts:160-161` 未发布→`MODEL_NOT_PUBLISHED`、缺失→`MODEL_NOT_FOUND`；`:164-171` 回滚指针 |
| A8 版本历史/比较 + 不可变 | PARTIAL | 运行态 3 个版本（`shots/17-ontology-release-tab.png`）；不可变单测 `:53-98,114-149`；**模型版本 compare API/UI 缺失**（仅有对象快照 diff / 发布校验 diff） |
| A9 身份/来源绑定可追溯 | PARTIAL | `addendum-03-55/object-facts.json` + `probe-round2.json`：135 个对象 source 含 datasetId/assetId/row/inputDigest/mappingRunId/planDigest，可追 source+run；`semantic-data.ts:2-5` source 契约无 batch 字段，batch 未证明 |
| A10 影响分析覆盖下游消费方 | PARTIAL | `probe-ui-v3.json` + 截图 17：1 asset/1 mapping run、Breaking 0、新增 200/270、`ADDITIVE_TRUNCATED`；consumer 无 data-service；存在 `APPLICATION_SCAN_UNAVAILABLE` 风险 |
| A11 字段级掩码/对象级授权 | PARTIAL | v1 B2 evaluateAccess allow/deny；`readObject` 按字段 `auth.check` 过滤；仅一个管理员，RLS/字段掩码正反例 BLOCKED |

### B. 共享配置（6 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| B1 草稿/生效分离 | PASS | v1 B4：已发布 dsh v6、实例应用 v6，草稿 MCP 未发布；UI 明示新会话生效 |
| B2 发布版本 + 审计 who/when/old/new | PARTIAL | v1 B5：history revision 36、actor `local-operator`、100 条；可见 who/when/target，未见 old/new 值 |
| B3 非法配置原子拒绝 | PASS | `shared-api.test.ts:16,18` →422；`shared-domain.test.ts:41,47` 时区/类型、`:52` 不安全 SVG 拒绝；`shared/repository.ts:93-101` 命令在事务内先解析/校验，再 CAS 更新与写历史，异常不落半更新 |
| B4 配置 CAS | PASS | `shared-api.test.ts:19` revision 0→409；`shared-repository.test.ts:47` 并发写入一成功一 409 |
| B5 四类配置 + 秘密不回显 | PASS | v1 B3：`/api/shared/state` 凭据键无 secret/apiKey/token；check 共享 ok:true / data ok:false |
| B6 运行时读新值 + 回滚 | PARTIAL | `/api/internal/dsh/config` v6 与实例应用值一致；新会话代际/运行中会话不被强切/配置回滚未验证 |

### C. 数据中心（10 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| C1 来源登记/测试/停用 + 掩码 | PARTIAL | `probe-data.json`：132 assets / 108 数据集 / 13,586 行；asset detail 有 sourceName/rowCount；登记/测试/停用未重跑 |
| C2 映射版本化 + 未知字段拒绝 | PARTIAL | mapping run plan model v22 digest `d4c5652b…`、10 字段绑定；转换/枚举非法值有单测；未知字段未构造运行态 |
| C3 同步成功/失败/取消、保留上一版、幂等 | PARTIAL | operations：mapping ready/committed、sync succeeded rowCount 2；失败/取消/重跑幂等未构造 |
| C4 运行批次/行数/耗时/错误/来源快照 | PARTIAL | operations 有 kind/status/rowCount/problem；无 duration；部分结果标记/来源快照未验证 |
| C5 质量规则/结果定位到字段 | PASS | §19 独立读回：dataset `d73f0ef9…` active、policy off、2 条规则（`/note` missing、`/amount` range）；sync run succeeded 3 行；latest check failed、issueCount 2，定位到 `row:2/columnIds:["/note"]` 与 `row:3/columnIds:["/amount"]`；结果不含原始值。环境边界：临时 localhost origin 已恢复，生产出网未验证（ACC-031 P3）。 |
| C6 运算可复现 + 版本感知 | PASS | §18 独立复签（`4da5141b`）：定义 `c9d0a542…` rev1→rev2；requestId a/b 两次独立运行输出 sha256 均为 `c7a31c…`（3 行）；同一 requestId 重放同一 run id `63e55b2b…`；run1/run2 钉 rev1/digest `9bfa31c3…`，run3 钉 rev2/digest `a88c0ee9…`；旧运行未被覆盖。 |
| C7 数据服务分页/上限/越界 422 | PASS | §17 独立探针（`4da5141b`）：page1/page2 各 2 行不重不漏；pageSize=20 连续 7 页 135 行/135 唯一；page68 最后 1 行；page69 422 `SERVICE_PAGE_OUT_OF_RANGE`；pageSize=21/1000 422 `SERVICE_PAGE_SIZE_EXCEEDED`；limit+page/limit+pageSize 422；pageOnly/pageSizeOnly/filtered/guards/replay 均符合 |
| C8 服务字段掩码/对象拒绝/路径检查 | PARTIAL | 未批准 consumer → 403 `CONSUMER_NOT_APPROVED`；未知列 → 422；语义服务字段级 `platformAuthorizer` + hiddenFields 单测证明隐藏列省略；运行态单管理员，掩码正反例仍缺；非输出列过滤预言机缺口 ACC-023 |
| C9 无 mock、未验证明确标注 | PASS | 空态/`coverageReason`/未接入文案明确，无伪造数据 |
| C10 原始值/来源/版本/批次保留 | PARTIAL | asset detail/rows 保留 sourceName、revision、rowCount 与原始行；批次/冲突不覆盖未构造 |

### D. 应用/AI（4 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 | PARTIAL | §14：partner v1.1 capability 200 executable，应用中心显示 v1.0/v1.1 正式动作并完成执行；但 action/flow 由内核 `saveModel`+`publishObjectRelease` 构造，未验证应用中心 authoring（form/task/创建编辑发布） |
| D2 业务写经应用中心、回执/补偿 | PARTIAL | §14：proposal `5dc89823…` confirm 200 → execute 200 succeeded，3 changes 持久化、`errorCode=null`、executionId `db52aad0…`，UI 显示“执行成功（持久化回执）/partner v1.1/3 条”；失败/补偿路径未构造 |
| D3 AI 员工/知识库/模型、知识接入经数据中心 | PARTIAL | `/ai-api/employees` 200 两员工；KB 检索 200 命中“设备维护说明”；知识接入来源/跨中心写未验证 |
| D4 AI 失败/超时/限流、密钥不回显、出网策略 | PARTIAL | §20 独立复核：D4a 本地 PASS（ok/429/503/timeout/origin 拒绝，密钥不回显，5 资源 disabled）；生产安全组/防火墙/代理与真实外部 provider 未验证（ACC-032 P2），不能写成 D4 整体 PASS。 |

### E. DSH 宿主（6 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| E1 宿主启动/首屏/dev-login | PASS | 登录→`/workbench`；5 中心可达；首屏 2391/2513ms；lead 9 项 smoke 与独立复核一致 |
| E2 代理白名单覆盖前端路由 | PASS | dsh tests 580（579 pass/1 win32 skip）；`/employees` 白名单+测试；运行态 9 前缀矩阵 |
| E3 宿主令牌唯一边界/401/伪造身份拒绝 | PASS | v3：无 token 401、伪造 cookie 401、注入身份头 400 `CALLER_IDENTITY_FORBIDDEN`、evil Origin 403 |
| E4 DSH 升级无回归、个人沙箱完好 | PARTIAL | 0.2.3-alpha.2 安装于 integrations 与 `.local`；580 测试通过；`personal-runtime` 200 ready；沙箱行为未专项验证 |
| E5 无未捕获异常/5xx、刷新一致 | PASS | 0 5xx、0 page errors、刷新一致；残留 ws/Reminders 403 已降级 P2 |
| E6 主题变量迁移无破坏 | PASS | 旧变量全仓 grep 无匹配；`fee3de9e` 迁移三份 CSS；build 0；5 中心截图正常 |

### F. 跨中心核心链路（8 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| F1 建模对象+关系→草稿→发布→目录 | PARTIAL | 运行态 34 对象、版本 23.1、编辑器/发布记录可见；未新建对象做端到端写 |
| F2 来源→映射→同步→事实 | PASS | asset `eab6c3…t.54mp5paZ` 135 行 14 列 → mapping run `669e7554…` check ready/apply committed（receipt `materializeObjects`，summary 135/135/createCount 135）→ `/semantic-data-api/objects?modelId=local-ontology&version=23.1` 200 total=135；范围仅 `object-poc-material` 单类型、relations 0 |
| F3 数据服务按版本查询事实+权限+分页 | PASS | §15/§17：语义服务 `32ce328b…` source `{kind:semantic, modelVersion:23.1, typeId:object-poc-material}`；invoke 2 行，evidence digest `03f90059…`；分页契约独立复签 PASS（见 C7）；字段级 `platformAuthorizer` + hiddenFields 单测（`ontology-kernel-platform-service.test.ts:75-83`）；运行态第二身份掩码缺口保留在 C8 PARTIAL |
| F4 应用/AI 同本体版本、切换一致 | PARTIAL | §14：应用 partner v1.1 executable；v1.0 在 1.1 发布后返回 `APPLICATION_VERSION_STALE`；AI 员工响应无本体版本绑定，未做受控切换演练 |
| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | 影响摘要覆盖 mapping/app/semantic-query；无 data-service 消费者；旧版本过渡未演练 |
| F6 失败链可见可恢复、无半成功 | PARTIAL | 版本冲突/401/403 可见且结构化；同步失败/权限拒绝/半成功恢复未构造 |
| F7 UI 与 API 一致 | PASS | 数据中心 UI 132/108/13,586 = API；本体 34 = directory |
| F8 无 mock/鉴权跳过/直连 Cypher-SQL 外部入口 | PASS | 空态真实；legacy model→410；宿主白名单无直连入口 |

### G. 工程与治理（8 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| G1 backend typecheck | PASS | `npm run typecheck --prefix backend` → EXIT 0 |
| G2 backend tests + 真库 | PASS | 专用库 `metaontoos_personal_ai_146ddc8ebf`：574 tests/565 pass/**0 fail**/9 skip，EXIT 0，184506ms；9 skip 均为 `METAONTOOS_NEO4J_ORIGIN`/`METAONTOOS_NEO4J_* not set`；独立只读 DB 检查 PG17.6 库存在（§13） |
| G3 frontend tests + dsh typecheck + build | PASS | workbench 726/726（F3 新增用例）；dsh 580（579 pass/1 skip）；dsh typecheck 0；frontend build 0 |
| G4 quality-gate + LINT 自测 | PASS | gate 25/25（含 LINT-06），EXIT 0；self-test 19/19；LINT 自测偏浅记为 P2 |
| G5 迁移清单/回滚/不改已应用 | PASS | `git diff fe794d58..HEAD -- backend/migrations` 无改动；MIG-01..03 通过 |
| G6 无秘密/Conventional Commits/仅本轮文件 | PARTIAL | 三个提交均 Conventional；响应无秘密；仍有 2 个未跟踪脚本（#51） |
| G7 issue 状态与修复证据一致 | PARTIAL | `gh issue list`：#43–#75 全 OPEN；ledger 只有 created 列表，无 fix mapping/关闭 |
| G8 CI Billing 外部阻断记录、不伪造绿色 | PASS | run 45656686180 0 步 billing 注解；round-state 明确记录，无伪绿 |


## 3. 本轮审计修复复核（代码态 / 测试态 / 运行态）

| Issue / 修复 | 结论 | 证据 |
| --- | --- | --- |
| #43 KB U+FFFD 数据损坏 | **PASS** | 运行态 `POST /metaontoos-platform/knowledge-api/search {query:"设备"}` → 200，doc `0f155930-c9a1-4314-a611-9bf9cd00d3cb`“设备维护说明”4 chunks，`containsReplacementCharacter=false`（`probe-ui-v2.json`）；写入路径 `backend/src/knowledge/repository.ts:41` 拒绝 U+FFFD→422 `INVALID_ENCODING`，仅作用于标题/正文/来源标识写入，不影响读/搜 |
| #48 / 审核 A6 编辑器退出 | **PASS（运行态）** | `OntologyWorkbenchEditor.tsx` 顶栏“返回本体列表”→`workspace-state.ts:116-119` `closeEditor()`；dirty→提示“当前本体有未保存修改…”，pending→“原操作尚未核对完成…”；运行态点击后 `workbench:false, listVisible:true, draftInbox:false`（`shots/13`、`shots/14`）；组件测试覆盖 dirty 拦截与保存后关闭。dirty 保护仅代码/组件测试，未做运行态写脏 |
| #49 kernel 缺失版本 200 null | **PASS（运行态）** | `GET /metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/999` → **404** `{"message":"模型版本不存在。","code":"MODEL_NOT_FOUND"}`（`probe-ui-v2.json`）；`controller.ts:76` null→404；`service.ts:156 readModel` 仅 key+revision 无匹配时返回 null，不与 revision conflict 混淆；对象/关系详情仍 200 null（独立不一致，另记） |
| #52 3104 安全响应头 | **PASS（运行态）** | `probe-http.json`：3104 `/health` 200、`/api/ontology/model` 401、未知路径 404、POST knowledge 401 **全部**带 `cache-control:no-store` + `x-content-type-options:nosniff`；OPTIONS 404；无 CORS 头（后端无 CORS，宿主为边界）；CORS/缓存语义未被破坏（原先也无 CORS；no-store 全响应） |
| #58 登录超时吞错 | **PASS（运行态）** | 拦截 `**/metaontoos-platform/auth/config` 延迟 10s：8.36s 后 `role=alert`“暂时无法读取登录配置，请稍后重试。”、1 个“重新加载”、`stillLoading:false`（`shots/10-login-config-timeout.png`）；`LoginPage.tsx:29` 8s AbortController + `AbortSignal.any`，`:86` 渲染重试；无无限“正在准备登录…” |
| #59 AI `/employees` 白名单 | **PASS（运行态）** | `integrations/dsh-workbench/src/ai-api-host.mjs` 新增 `/^\/employees$/` GET；运行态 `/metaontoos-platform/ai-api/employees` 200 两员工；测试覆盖 `?kind=employee` 400、POST 405；worker 白名单测试通过 |
| #44 工作台卡 Loading plugins | **降级为 P2（主症状未复现）** | `probe-workbench-timing.json`：两次首屏 2391/2513ms，Loading plugins 约 0.7–1.7s 后消失，刷新一致；残留 `ws://127.0.0.1:9230/ingest` 403 12 次、`Reminders` RemoteError“该会话流未获准访问”（v1 旧运行态同样存在）；0 5xx、0 page errors。判为 P2 残留，不判 P1 未修 |
| #45 DSH 0.2.3 测试迁移 | **PASS** | `node --test integrations/dsh-workbench/test/*.test.mjs` → 580 tests / 579 pass / 0 fail / 1 win32 skip，EXIT 0；typecheck 0 |
| #46 build-mirror digest 测试 | **PASS（但弱化，P2）** | 测试改读 `Dockerfile:1` 的 sha256 并断言 64-hex；但**不钉扎期望值**，任意合法 digest 可通过；Dockerfile 仍为完整 `sha256:dc26ae92…` |
| #47 runtime/integrations 0.2.1 | **PASS** | `integrations/node_modules/@deepseek-ai/dsh` 与 `.local/node_modules/@deepseek-ai/dsh` 均为 `0.2.3-alpha.2`；根 node_modules 无 dsh |
| #57 未声明传递依赖 | **PASS** | devDeps 显式加入 `@deepseek-ai/dsh-agent-team: 0.2.3-alpha.2`；dual-install 测试锚定显式 `@deepseek-ai/dsh` 安装，不再靠 test-only 根解析 |
| #50 延迟 | **P2 残留** | kernel directory 单次 283ms；首屏约 2.4s；旧审计 status 12.9s 的样本未全量复测，保留 P2 |
| #51 未跟踪产物 | **P2 残留** | `git status` 仍有 `backend/scripts/rehearse-g5-models.ts`、`scripts/verify-phase5-local.ps1` |
| #53–#55、#56 运维项 | **未闭环（P2/P3）** | 修复提交未触及 platform.log 时间戳、HEALTHCHECK、模型目录刷新、Neo4j 文档端口；本轮未复测 |

## 4. 关键证据

### 4.1 #52 安全头（3104 直连）

```
$ node verification/2026-11-26-round1/acceptance/probe-http.mjs
GET  /health                          200  cache-control: no-store  x-content-type-options: nosniff
GET  /api/ontology/model              401  cache-control: no-store  x-content-type-options: nosniff
GET  /definitely-not-found            404  cache-control: no-store  x-content-type-options: nosniff
POST /api/knowledge/documents         401  cache-control: no-store  x-content-type-options: nosniff
OPTIONS /api/ontology/model           404  (无 CORS 头)
```

### 4.2 #49 / #43 / #59 / #48 运行态

- kernel missing version：`404 {"message":"模型版本不存在。","code":"MODEL_NOT_FOUND"}`
- KB search：`200`，4 items，doc `0f155930…`，`containsReplacementCharacter=false`
- employees：`200 {employees:[{key:"team-researcher",…},{key:"team-reviewer",…}]}`
- A6：`返回本体列表` count=1、visible、enabled；点击后 `workbench:false / listVisible:true / draftInbox:false`
- 证据文件：`probe-ui-v2.json`、`shots/11-workbench-first-screen.png`、`shots/12-ontology-list.png`、`shots/13-ontology-editor-before-close.png`、`shots/14-ontology-after-close.png`

### 4.3 核心链路状态

- 数据服务：Round5 已有语义服务 `32ce328b…`（`semantic@23.1/object-poc-material`），独立 invoke 2 行、evidence 绑定 modelVersion/typeId/digest，negative cases 均被拒；但仍是 limit/maxRows 契约、无 page/pageSize/next cursor，且运行态无第二身份掩码正反例，F3 = PARTIAL（详见 §15）。旧的 raw asset 演示服务 `d25a8606…` 仍在（C7/C8 历史证据，§10）
- 应用中心 → “执行策略未发布或未覆盖当前动作” + `APPLICATION_POLICY_UNAVAILABLE`
- 语义对象/关系实例 → F2 已物化 135 个 `object-poc-material`（`/semantic-data-api/objects` total=135），relations=0；仅单类型，其他 33 类型无实例（详见 §12）
- 治理覆盖度 → `coverage:null, coverageReason:"KERNEL_MODEL_READER_PENDING"`
- 全量 backend 测试 → §13 已在专用验收库 `metaontoos_personal_ai_146ddc8ebf` 跑通：574 tests / 565 pass / 0 fail / 9 Neo4j skip，EXIT 0；此前 17 项环境门已关闭

### 4.4 质量门禁与测试

```
$ node scripts/quality-gate.mjs
共 25 项检查：通过 25，警告 0，失败 0   (EXIT 0)

$ node --test scripts/tests/quality-gate.test.mjs
19 tests / 19 pass / 0 fail

$ node --test frontend/packages/workbench/tests/*.test.mjs
726 tests / 726 pass / 0 fail

$ node --test integrations/dsh-workbench/test/*.test.mjs
580 tests / 579 pass / 1 skip (win32 umask) / 0 fail
```

## 5. 阻断项（blocking findings）与已收窄项

当前 **无 blocking findings**；下表保留本轮已收窄/关闭的三项，便于追溯，均不阻断。

| Finding | A–G | 严重度 | 状态/原因 |
| --- | --- | --- | --- |
| ACC-001 F3 语义数据服务与分页契约 | F3/C7 | P2（PASS，非阻断） | §17 独立复签：语义 source/evidence/负例通过；分页 page/pageSize、pageSize>maxRows、limit+page/pageSize、越界/replay 均符合；原 raw asset 与 limit-only 两个阻断解除 |
| ACC-003 事实仅物化单类型 | F2/F3/A9 | P1（PARTIAL，非阻断） | F2 单类型链路已闭环（asset 135→mapping 135→objects 135）；但 relations 0、其他 33 类型无实例、source 契约无 batch 字段 |
| ACC-006 C5 | C5 | P2（PASS，非阻断） | §19 独立读回：规则可配置，issue 定位到行号+字段；检查结果不回显原始值；原治理覆盖度 pending 不再作为 C5 阻断 |

> 当前 **无 blocking findings**。D4 由 BLOCKED 收窄为 PARTIAL（D4a 本地 PASS；生产出网/真实 provider 未验证），使总体验收仍不能判“通过”；ACC-002 仍 PARTIAL/非阻断（D1/D2/F4 残余 authoring/补偿/AI 版本一致性）；ACC-003 仍 PARTIAL/非阻断（单类型 F2）；C5 已由 §19 转 PASS，ACC-006 关闭；C6 已由 §18 转 PASS。

## 6. 非阻断风险（P2/P3）

| Finding | 摘要 | 处置建议 |
| --- | --- | --- |
| ACC-005 A9 | 对象 source/run 已可追溯；source 契约无 batch 字段，多类型/关系未覆盖 | 补 batch 字段或明确 batch= run 的口径；扩大类型覆盖 |
| ACC-031 C5 环境边界 | C5 HTTP source 临时 127.0.0.1:3137 origin，已恢复；不写成生产出网能力 | 生产网络策略/跨网 source 另行验证；C5 功能 PASS 不受影响 |
| ACC-007 C6 | §18 复核：两次独立运行同输出、同 requestId 重放同运行；定义 rev1→rev2 后旧运行钉 rev1，新运行钉 rev2 | 关闭；保留 ACC-030：运行证据未单列 sourceRevision（P3 可观测性） |
| ACC-008 D4 | §20 独立复核：D4a 本地 PASS（故障码、超时、密钥不回显、未批准 origin 拒绝）；D4 生产出网/真实外部 provider 未验证 | D4 整体 PARTIAL；保留 ACC-032，生产环境补安全组/防火墙/代理与真实 provider 证据 |
| ACC-032 D4 生产出网 | 腾讯云安全组/防火墙/代理与真实外部 provider 未验证 | 生产网络策略与真实供应商联调；不得用本地 fixture 代替 |
| ACC-009 A11 | 单管理员，RLS/字段掩码正反例缺失 | 专用验收库补第二身份 |
| ACC-010 A8 | 模型版本 compare 缺失 | 产品功能补齐或明确不承诺 |
| ACC-011 A10/F5 | 无 data-service 消费者、应用扫描可能不可用 | 影响分析补 consumer kind 与扫描告警 |
| ACC-012 A3 | `already:true` 无显式断言/运行态 | 加单测或受控重复发布 |
| ACC-013 #44 | 残留 ws/Reminders 403，主症状未复现 | 降级 P2，另立 issue 跟踪会话流权限 |
| ACC-014 LINT | 自测只查文件存在，无负例；死代码/字符串常量可假绿 | 增加“删除锚点必须 FAIL”的负例 |
| ACC-015 digest | 测试只校验 64-hex 形状，未钉扎期望 digest | 固定已审计 digest 并显式更新 |
| ACC-016 #50 | 首屏约 2.4s、旧 status 12.9s 未全量复测 | 建性能基线 |
| ACC-017 #51 | 两个未跟踪脚本 | 纳入版本库或清理 |
| ACC-018 G7 | 33 issue 全 open，无 fix mapping | 合并前补映射/关闭规则 |
| ACC-019 #52 | 自动化测试无 404 头断言（运行态已验证） | 补 404 用例 |
| ACC-020 E6 | 仅 5 中心人工目检，无全页视觉基线 | 增加截图基线 |
| ACC-021 PM P0 | 审批门禁/兼容性/发布代际/弃用/治理字段权限未实现 | 生产前按 PM 路线图关闭，不能宣称生产就绪 |
| ACC-022 #53–#55/#56 | 运维项未闭环 | 排期处置 |
| ACC-023 数据服务过滤预言机 | 非输出列 `column-3` 可作为 filter（200/0 行），过滤未限制在契约输出列 | 将 invocation filters 限制在 `definition.columns`，或明确安全边界 |
| ACC-024 403 无 invocation 记录 | 未批准 consumer 403 未写入调用记录（是否另有安全日志未验证） | 确认审计承载点，必要时补安全日志 |
| ACC-025 服务契约仅 limit | 无 page/pageSize，C7 分页口径无法按原样验收 | 产品确认是否接受 limit 语义，或补分页契约 |
| ACC-026 bound-object 旧快照 | lead 观察 published 旧快照 `BOUND_SOURCE_UNAVAILABLE`、draft 有数据；独立抽样复现（inventory draft 633 行、warehouse draft 81 行，published 均 422；material draft 仍 422 `BOUND_VALUE_INVALID`） | 用 lead 的具体 objectId/version 单独定位；与 F2 的物化事实查询分开 |

## 7. 实际运行的命令与结果

```powershell
# 环境
npm run dev:status --silent
git log --oneline fe794d58..HEAD          # fee3de9e / 12762261 / 0b6bbb6d
git show 12762261 --stat
git diff fe794d58..HEAD -- backend/migrations   # 无改动

# 静态与测试
npm run typecheck --prefix backend              # EXIT 0
npm run typecheck --prefix integrations/dsh-workbench  # EXIT 0
npx tsx --test --test-concurrency=1 tests/api.test.ts tests/ontology-kernel-platform-http.test.ts tests/ontology-kernel-service.test.ts tests/ontology-authority-invariants.test.ts tests/ontology-kernel-domain.test.ts
                                                  # 32/32 pass, EXIT 0
npm test --prefix backend (默认环境)             # 546/519 pass/17 fail/10 skip, EXIT 1 (环境门)
NODE_ENV=test METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_146ddc8ebf METAONTOOS_ACCEPTANCE_MUTATIONS=true npm test (backend)
                                                  # 574/565 pass/0 fail/9 skip, EXIT 0 (§13 专用库)
node --test frontend/packages/workbench/tests/*.test.mjs   # 726/726 pass, EXIT 0
node --test integrations/dsh-workbench/test/*.test.mjs     # 580 tests/579 pass/1 skip, EXIT 0
npm run build --prefix frontend                   # EXIT 0
node scripts/quality-gate.mjs                     # 25/25 pass, EXIT 0
node --test scripts/tests/quality-gate.test.mjs   # 19/19 pass, EXIT 0

# 运行态只读探针（Playwright / fetch）
node verification/2026-11-26-round1/acceptance/probe-http.mjs
node verification/2026-11-26-round1/acceptance/probe-ui-v2.mjs
node verification/2026-11-26-round1/acceptance/probe-ui-v3.mjs
node verification/2026-11-26-round1/acceptance/probe-data.mjs
node verification/2026-11-26-round1/acceptance/probe-workbench-timing.mjs
node verification/2026-11-26-round1/acceptance/data-service/probe-service-independent.mjs
                                                   # approved invoke 200/3 行、unapproved 403、limit 9999 422、unknown service 404
node verification/2026-11-26-round1/acceptance/addendum-03-55/probe-round2.mjs
                                                   # mapping run 669e7554… committed 135/135；objects total=135；relations 0；material 对象三模式均 422；inventory/warehouse draft 200/633、81，published 422
node verification/2026-11-26-round1/acceptance/addendum-04-13/verify-db.cjs
                                                   # 只读：dedicatedDbExists=true / PostgreSQL 17.6 / fixedConfigDatabase=postgres
# backend-test.log 为 UTF-16LE：解码后核对 tests 574 / pass 565 / fail 0 / skipped 9
cd backend && npx tsx --test --test-concurrency=1 tests/data-services.test.ts
                                                   # 2 tests/0 pass/2 fail：均因 mutation opt-in/专用库环境门，BLOCKED（未对固定库开 mutation）

# issue 状态
gh issue list --state all
```

未执行：`dev:restart`、`dev:stop`、`migrate:*`、任何产品代码修改、git 提交/切分支/合并、生产调用。

## 8. 结论与门槛判断

- **本轮修复复核：通过。** `#43/#48/#49/#52/#58/#59` 与 DSH 0.2.3 迁移均有代码、测试、运行态/构建态证据，未发现回归、mock、越权或数据不一致。
- **A–G 全链路验收：不通过。** **28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 已分别于 §17/§18/§19 独立复签 PASS；D4a 由 §20 复核 PASS，但 D4 整体 PARTIAL（生产出网/真实外部 provider 未验证）。D1/D2/F4 仍 PARTIAL（应用 authoring、补偿、AI 版本一致性未覆盖）；F5 缺 data-service 消费者与旧版本过渡演练；C8 的第二身份运行态掩码仍缺。
- **是否满足“有条件通过”：否。** 当前没有 external Billing 之外的“已登记低风险 P2”作为唯一残留；D4 是 PARTIAL（本地 PASS、生产出网未验证），不能按低风险 P2 处理。
- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；合并前补 D4 生产安全组/防火墙/代理与真实外部 provider 证据，并把 C8 第二身份掩码、F5 旧版本消费者过渡、G7 issue→fix 映射列为后续门槛。F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已关闭，可作为 PR #76 的更新依据。

## 9. 证据文件索引

- 覆盖矩阵：`coverage.json`
- 问题清单：`findings.json`
- 验收清单快照：`criteria-snapshot.md`
- HTTP 探针：`probe-http.mjs` / `probe-http.json`
- UI v2：`probe-ui-v2.mjs` / `probe-ui-v2.json` / `shots/10..15`
- UI v3 + 影响分析：`probe-ui-v3.mjs` / `probe-ui-v3.json` / `shots/16..17`
- 数据中心：`probe-data.mjs` / `probe-data.json`
- 首屏计时：`probe-workbench-timing.mjs` / `probe-workbench-timing.json`
- 数据服务独立复核：`data-service/probe-service-independent.mjs` / `probe-independent.json`
- 数据服务 lead 侧配置证据：`data-service/result.json` / `data-service/contract.json`
- Round2 物化对象独立复核：`addendum-03-55/probe-round2.mjs` / `probe-round2.json`
- Round2 对象事实证据：`addendum-03-55/object-facts.json`
- ACC-004 / G2 专用库证据：`addendum-04-13/report.md`、`backend-dedicated.json`、`backend-test.log`（解码副本 `backend-test.decoded.log`）、`db-check.json`
- Round4 应用纵切独立复核：`app-slice/independent-round4.mjs` / `independent-round4.json`
- Round4 环境纵切证据（lead）：`app-slice/v11-result.json`、`confirm-result.json`、`ui.json`、`ui.png`、`ui-executed.png`、`draft-23.2.json`、`release-snapshot.json`（**过期，见 ACC-027**）
- Round4 解析报告：`addendum-05-app-slice/report.md`
- Round5 F3 语义数据服务：`addendum-06-f3/report.md`、`addendum-06-f3/probe-f3-independent.mjs`、`addendum-06-f3/result.json`、`addendum-06-f3/01-data-service-catalog.png`、`02-semantic-form.png`、`03-service-detail.png`；lead 侧 `f3-semantic/result.json` / `ui.png`
- Round5 测试日志：`logs/backend-f3-targeted.log`、`logs/workbench-data-service-catalog.log`、`logs/workbench-all.log`、`logs/quality-gate-f3.log`、`logs/quality-gate-selftest-f3.log`、`logs/backend-typecheck-f3.log`、`logs/workbench-typecheck-f3.log`
- 03:28 映射物化证据：`addendum-03-28.md`、`fixes/mapping/v231-materialize.json`
- 测试日志：`logs/backend-targeted.log`、`logs/backend-test.log`、`logs/backend-data-services.log`
- Round5 F3 分页独立复签：`addendum-07-f3-pagination/report.md`、`probe-pagination-independent.mjs`、`result.json`、`ui-pagination-*.png`、`logs/pagination-probe-4da5141b*.log`、`logs/backend-service-catalog-4da5141b.log`、`logs/workbench-all-4da5141b.log`、`logs/backend-typecheck-4da5141b.log`、`logs/quality-gate-4da5141b.log`
- Round5 C6 独立复签：`addendum-08-c6-compute/report.md`、`addendum-08-c6-compute/section-18.md`、`c6-compute/result.json`、`c6-compute/independent-runs.json`、`c6-compute/verify-c6-independent.mjs`、`tools/probe-c6-compute.mjs`
- 源报告副本：`source/`
- lead 运行态 smoke：`runtime-smoke/result.json` 与截图（与独立复核一致）

- C5 质量独立复签：`addendum-09-c5-quality/report.md`、`addendum-09-c5-quality/section-19.md`、`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`

- D4 本地复核：`addendum-10-d4-local/report.md`、`addendum-10-d4-local/section-20.md`、`d4-local/result.json`、`d4-local/config-boundary.json`、`d4-local/verify-d4-independent.mjs`、`d4-local/independent.json`、`d4-ai-failure/evidence.md`、`tools/probe-d4-local.mjs`

## 10. Addendum 2026-11-26T03:10+08:00 — 已发布演示数据服务独立复核

触发：lead 在验收环境中补充了一个已发布演示数据服务（非产品代码修改），要求独立复核 C7/C8/F3、判断 ACC-001 是否可降级，并补测“未批准 consumer 必须 403”。本节为追加证据，**不改变 §8 的总体验收结论**。

### 10.1 复核对象与独立探针

- 服务：`d25a8606-717d-4b94-8cbc-09cd178eaf8f`，名称“演示设备台账只读服务”，status=`published`，revision=1，source 为 asset `9cf9aed8…`，输出列 `column-1,column-2,column-6`，maxRows=10。
- lead 侧证据：`data-service/result.json`、`data-service/contract.json`（创建→发布→注册→批准→invoke 链，filter eq 运行=2 行、limit=2、未知列 422、limit 9999 422、未知服务 404）。
- 独立探针：`data-service/probe-service-independent.mjs`（Playwright 登录 → 宿主 `/metaontoos-platform/data-api`），输出 `data-service/probe-independent.json`；仅执行服务 invoke（调用记录按设计落库），未改产品代码/配置。
- 独立结果：GET /services itemCount=1；GET detail 200 published rev1；已批准 invoke `limit=10` → 200/3 行、invocation `38eb28e5…`、evidence.source=asset digest `e46d526f…`、maskedColumns=[]；同 requestId 重放 → 200 `replayed:true` 且同一回执；未批准 consumer `acceptance-unapproved-probe` → **403 `CONSUMER_NOT_APPROVED`**（“消费方尚未获准调用此数据服务。”），随后查询该 consumer 的 invocation 记录为 **0 条**；未知列 → 422 `SERVICE_UNKNOWN_COLUMN`；limit=9999 → 422 `INVALID_DATA_SERVICE`；未知服务 → 404 `DATA_SERVICE_NOT_FOUND`；所有响应带 `cache-control:no-store` + `x-content-type-options:nosniff`，无 CORS 头。

### 10.2 C7 / C8 / F3 逐项判定

| 项 | 判定 | 依据 | 仍缺什么 |
| --- | --- | --- | --- |
| C7 数据服务分页/上限/越界 422 | **PARTIAL** | limit=10 → 200/3 行；limit=9999 → 422 `INVALID_DATA_SERVICE`；maxRows 生效 | 契约只有 `limit`，无 `page/pageSize`/next 指针；“分页不重不漏、pageSize 上限、越界 422”只能部分对应（ACC-025） |
| C8 服务字段掩码/对象拒绝/路径检查/不泄露存在性 | **PARTIAL** | 未批准 consumer → 403 `CONSUMER_NOT_APPROVED`；未知列 → 422；输出列从契约投影，`maskedColumns` 记录字段存在 | 单管理员无法构造字段掩码正反例；非输出列 `column-3` 可作为 filter（200/0 行），过滤未限制在输出契约内（ACC-023，P2 预言机/最小权限缺口）；403 未写入 invocation 记录（ACC-024，P3，是否另有安全日志未验证） |
| F3 数据服务按 F1 版本查询 F2 事实+权限+分页 | **BLOCKED** | 服务 source 是 raw asset `9cf9aed8…`，不是 F1 本体版本事实/F2 物化对象；§12 更新：F2 已物化 total=135，但服务仍只查 asset 行 | 需要 F1 版本 + F2 物化事实作为服务 source；字段权限变体；分页契约（同 C7） |

**字段掩码/权限是否被绕过：** 未发现可用绕过路径。未批准 consumer 在 `backend/src/data/repository.ts:1056-1057` 被 403 拒绝；未知列在 `service.ts:233` 被 422 拒绝；输出列由 `selectServiceColumns` 只投影契约列。剩余问题是“可读来源列可作为过滤条件”的预言机缺口（ACC-023），不是直接字段值泄露；以及单管理员环境无法验证字段掩码正反例。

### 10.3 ACC-001 处置

- **从 BLOCKED 降为 PARTIAL，非阻断；不升 PASS（§10 当时判定，§12 已再修订）。**
- 理由：ACC-001 原先的具体事实“无已发布数据服务”已被修复——现有 1 个已发布服务，审批门/limit/422/404/replay 均可复现；但 F3 要求的“按 F1 版本查询 F2 事实”仍不成立，服务只查 raw asset。§10 当时把该缺口归于 ACC-003；**§12 中 F2 已物化 135 个对象、ACC-003 降为 PARTIAL/非阻断，但 F3 服务语义来源仍未解决，故 ACC-001 重新为 BLOCKED/blocking**。
- **§12 更新后当时阻断：ACC-001/002/004；§13 已关闭 ACC-004，当前 ACC-001/002。**

### 10.4 统计与结论更新

| 状态 | 原统计 | Addendum 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

> 上表是 §10（03:10）当时统计；§12（03:55）后为 **23 PASS / 22 PARTIAL / 8 BLOCKED / 0 FAIL**（§12.5）；§13 关闭 G2/ACC-004 后为 **24 PASS / 22 PARTIAL / 7 BLOCKED / 0 FAIL**。

**总体验收结论仍为“不通过”。** 这次补配置解决了“无服务可测”的证据空白，但不能把 F3 的 raw asset 服务写成“按本体版本查询事实”，也不能替代应用中心执行策略与事实物化（G2 专用库已由 §13 关闭）；因此不满足“通过”或“有条件通过”的条件。

### 10.5 Addendum 证据文件

- `data-service/result.json`、`data-service/contract.json`：lead 侧配置/契约证据（只读引用）。
- `data-service/probe-service-independent.mjs`、`data-service/probe-independent.json`：独立复核（含 403、limit、unknown column、filter 预言机、replay）。
- `logs/backend-data-services.log`：`tests/data-services.test.ts` 2 项均因 mutation opt-in/专用库环境门失败，记为 BLOCKED，未对固定开发库开 mutation。
- `coverage.json`、`findings.json`：C7/C8→PARTIAL、F3 保持 BLOCKED；ACC-001→PARTIAL/非阻断；新增 ACC-023/024/025。


## 11. Addendum 2026-11-26T03:28+08:00 — 映射物化复核（ACC-003/F2/F3/A9）

触发：lead 在验收环境用既有 BOM 映射计划重建了一个指向 active v23.1 的 run 并 apply，需复核“事实未物化”是否仍准确。本节只追加证据，**不改变 §8/§10 的总体验收结论**。

> **03:55 复核修订：** 本节“对象查询不可用”仅指 bound-object 查询（`/api/ontology/objects/query`）；物化事实经 `/semantic-data-api/objects?modelId=local-ontology&version=23.1` 已可查（total=135）。F2/A9/ACC-003 结论以 **§12** 为准；本节 11.2 保留原始记录并标注修订。

### 11.1 实测

- 计划来源：既有 run `3172c93f-396f-4d75-bb05-49c933f14713` 的 BOM plan；把 model 换成 active `local-ontology@23.1` + active digest。
- 新 run `669e7554-b7be-4644-b129-4701c18c5714`：`POST /semantic-data-api/mapping/checks` → 200，status `ready`，issues 0。
- apply：200，`state:"committed"`，receipt `{kind:"materializeObjects",entityId:"669e7554-...",revision:1}`。
- coverage：`GET /semantic-data-api/mapping/coverage?assetIds=eab6c3e4...t.54mp5paZ` → 200，status `committed`，issueCount 0。
- 但 **bound-object** 查询仍不可用（注意：这是 `/api/ontology/objects/query` 的旧对象绑定路径，不是物化事实查询；后者见 §12）：
  - `mode=published` 无 version → 422 `BOUND_OBJECT_UNBOUND`（对象尚未绑定可查询来源）。
  - `mode=published, version=23.1` → 422 `BOUND_SOURCE_UNAVAILABLE`（指定正式版本不可读取）。
  - `mode=draft` → 422 `BOUND_VALUE_INVALID`（来源包含无效数值；BOM 数值列存在空值/非数值）。
- 因而本节当时无法从 bound-object 取得 `totalRows`/行证据；**但 03:55 物化事实读取（§12）已可查，F2/A9 不再按本节结论判定**。ACC-003 的原因收窄为“仅单类型物化、关系为空”。
- 证据：`verification/2026-11-26-round1/fixes/mapping/v231-materialize.json`，脚本 `verification/2026-11-26-round1/tools/materialize-v231.mjs`。

### 11.2 结论（保留原始记录，03:55 修订）

- **原始（03:28）**：ACC-003 仍 BLOCKED（F2/F3/A9 不可验收），统计与总体验收结论不变。
- **修订（03:55，§12）**：bound-object 不可用 ≠ 物化事实不可查。`/semantic-data-api/objects` 已返回 135 条 `object-poc-material`，F2=PASS、A9=PARTIAL、ACC-003=PARTIAL/非阻断；F3 仍 BLOCKED（服务 source 仍是 raw asset）。bound-object published/draft 差异作为独立 P2（ACC-026）。

## 12. Addendum 2026-11-26T03:55+08:00 — 物化对象独立复核（F2/A9/F3）

触发：lead 在 03:28 对 active `local-ontology@23.1` 执行 mapping apply（run `669e7554-b7be-4644-b129-4701c18c5714`，receipt `materializeObjects`）后，03:55 物化对象读取返回 200、total=135。§11 当时只验证了 bound-object 查询，误把“旧绑定查询不可用”写成“物化事实不可查”；本节以独立探针复核并修订。

### 12.1 独立证据

- lead 侧证据（只读引用）：`addendum-03-55/report.md`、`addendum-03-55/object-facts.json`、`addendum-03-55/bound-draft-query.json`；映射证据 `fixes/mapping/v231-materialize.json`。
- 独立探针：`addendum-03-55/probe-round2.mjs`（Playwright 登录 → 宿主），输出 `addendum-03-55/probe-round2.json`；最近一次运行 2026-11-25T19:34:24Z（首次 19:29 后追加 bound 抽样）。
- active 模型：`local-ontology@23.1`，digest `ab894eb300a28f6af50426af06eaa2b0399a058908594e1c620dae59d714886d`。
- mapping run `669e7554-b7be-4644-b129-4701c18c5714`：status `committed`，revision 1，createdAt `2026-11-25T19:14:18.702Z`，graphRevision `"20"`，outcome `{state:"committed",receipt:{kind:"materializeObjects",entityId:"669e7554…",revision:1}}`；summary `{totalRows:135,validRows:135,issueCount:0,createCount:135,updateCount:0}`；source `{assetId:"eab6c3…t.54mp5paZ",rowCount:135,inputDigest:"e85635196a7fd0d3980875dcb27da07fc8c6e7eb235cd654d90add13170adda0",assetRevision:0}`；plan `{model:local-ontology@23.1,typeId:"object-poc-material",fields:14,sourceRunId:"e13f3115-3e40-42b5-86ad-76c5f72908a5"}`。
- 来源资产：`GET /data-api/assets` 列表中精确命中 `eab6c3…t.54mp5paZ`，sheet/name `物料`，sourceName `副本应用本体-生产齐套-poc适用(公开)(1).xlsx`，rowCount 135、columnCount 14、status active、revision 0；`asset detail` 与 `rows` 均 200（独立探针的 `assetDetailFull`/`assetRowsFull`）。
- 物化事实：`GET /semantic-data-api/objects?modelId=local-ontology&version=23.1` → 200，`pagination.total=135`，全部 `typeId=object-poc-material`；object detail 与第 2 页均 200；`relations` → 200，total 0。
- 首条对象：`objectId=src_0307ca837e3e77c46d0d4c2a211e62829300bddd11f58f608a41a5f2326928b4`，revision 1，source `{kind:"file-asset",datasetId:"eb1f2df3…",assetId:"eab6c3…t.54mp5paZ",row:58,inputDigest:"e856…",mappingRunId:"669e7554…",planDigest:"771616c8…"}`。
- 契约：`frontend/packages/workbench/src/contracts/semantic-data.ts:2-5` 的 `SemanticAssetSourceRef` 只有 datasetId/assetId/row/inputDigest/mappingRunId/planDigest，**没有 batch 字段**。

### 12.2 F2 / A9 / F3 判定

| 项 | 判定 | 依据 | 仍缺什么 |
| --- | --- | --- | --- |
| F2 登记来源→映射→同步→事实 | **PASS** | asset 135 行 14 列 → mapping plan v23.1 14 字段 → check ready/apply committed（135 valid/create，issue 0）→ objects 200 total=135 | 仅 `object-poc-material` 单类型；relations 0；其他 33 类型无实例（范围 caveat，不影响本次单链闭环） |
| A9 对象级来源/批次/运行追溯 | **PARTIAL** | 每个对象 source 含 asset/dataset/row/inputDigest/mappingRunId/planDigest；可追来源与 run | source 契约无 batch 字段；只用一种类型验证；其他类型/关系未覆盖 |
| F3 数据服务按 F1 版本查询 F2 事实+权限+分页 | **BLOCKED** | F2 已物化 135 个对象，但已发布服务 `d25a8606…` 的 source 仍是 raw asset `9cf9aed8…`；无 `semantic` source kind，服务只对 asset 行 limit/filter | 服务 source 未切到 F2 物化对象/语义事实；字段权限正反例、分页契约仍缺 |

> **口径说明：** F2 的验收定义为“登记来源→映射→同步→事实”的链路闭环，本次已用一条真实资产链完整证明，故判 PASS；但只覆盖一个对象类型，不能表述为“全部本体事实已物化”。lead 提议 ACC-003/F2 为 PARTIAL；我方把 F2 判 PASS、把“范围仅单类型”保留为 caveat，并把 ACC-003 定为 PARTIAL/非阻断。

### 12.3 ACC-001 / ACC-003 与阻断项

- **ACC-001 重新阻断（BLOCKED）**：数据服务虽已发布、可 invoke，但 source 是 raw asset；F3 要求按 F1 版本查询 F2 事实，当前无此路径。不能因 F2 物化而把 F3 判通过。
- **ACC-003 降为 PARTIAL / 非阻断**：原“objects total=0”事实已被推翻；现为“单类型物化闭环、多类型/关系/批次未闭环”。不再阻断 F2，但仍是 F3/多类型验收的缺口。
- **§12 当时阻断 3 项：ACC-001（F3 服务语义来源）、ACC-002（应用中心执行策略）、ACC-004（G2 全量 backend 环境门）。** §13 已关闭 ACC-004；当前为 **2 项：ACC-001/002**。

### 12.4 bound-object P2（不用于 F2 判定）

- lead 证据 `bound-draft-query.json`：29 个旧对象类型中，draft 查询 20 个 200、9 个 422 `BOUND_VALUE_INVALID`；published 查询全部 `BOUND_SOURCE_UNAVAILABLE`。
- 独立抽样复核（`probe-round2.json`）：`object-poc-inventory` draft 200 / totalRows 633，`object-poc-warehouse` draft 200 / totalRows 81；两者 published v23.1 均 422 `BOUND_SOURCE_UNAVAILABLE`；`object-poc-material` draft 仍 422 `BOUND_VALUE_INVALID`。
- 判断：这是旧 `bound-object` 发布快照未携带当前 binding 的独立 P2（ACC-026），与“物化事实查询 `/semantic-data-api/objects`”是两条路径；不影响 F2 PASS，但 published 旧快照与 draft 数据不一致需产品解释/修复。

### 12.5 统计与结论

| 状态 | §11 前 | §12 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

**总体验收结论仍为“不通过”。** F2 单类型闭环是真实进展，但 F3 的数据服务仍未查询本体版本事实，应用中心执行策略仍不可用；不满足“通过”或“有条件通过”的条件。§13 关闭 G2/ACC-004 后为 24 PASS / 22 PARTIAL / 7 BLOCKED / 0 FAIL。

### 12.6 Addendum 证据文件

- `addendum-03-55/probe-round2.mjs`、`addendum-03-55/probe-round2.json`：独立复核（mapping/objects/relations/bound 抽样）。
- `addendum-03-55/object-facts.json`、`addendum-03-55/bound-draft-query.json`、`addendum-03-55/report.md`：lead 侧证据（只读引用）。
- `fixes/mapping/v231-materialize.json`：check/apply 回执。
- `coverage.json`、`findings.json`：F2 PASS、A9 PARTIAL、F3 BLOCKED；ACC-001 blocking/BLOCKED、ACC-003 PARTIAL/非阻断；新增 ACC-026。

## 13. Addendum 2026-11-26T04:13+08:00 — ACC-004 / G2 专用验收库复核

触发：lead 在本地专用验收库跑通 backend 全量测试，要求独立复核并把 G2/ACC-004 从 BLOCKED 更新为 PASS，同时明确总体验收结论。本节只更新 acceptance 证据，不改产品代码、不关闭 issue、不改 `.local`。

### 13.1 输入证据

| 文件 | SHA-256 |
| --- | --- |
| `addendum-04-13/backend-dedicated.json` | `251acdda93038d20b2e9c02911bc1455da00fc93ad3922796f2e94393959b0a5` |
| `addendum-04-13/backend-test.log`（UTF-16LE 原始日志） | `f385694260c8d581f67a068c338cea25b4a481080fea30cd57baf9d660680f68` |

命令（lead 在 `backend/` 执行）：

```text
NODE_ENV=test \
METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_146ddc8ebf \
METAONTOOS_ACCEPTANCE_MUTATIONS=true \
npm test
```

### 13.2 独立核验

1. **日志与 JSON 一致**：UTF-16LE 日志解码后末尾 `ℹ tests 574 / pass 565 / fail 0 / skipped 9 / todo 0 / duration_ms 184506.4198`，与 `backend-dedicated.json.result` 一致；日志无 `✖`、`not ok` 或 failing-tests 段落。
2. **9 项 skip 均为环境用例**：9 行 `﹣` 全部注明 `METAONTOOS_NEO4J_ORIGIN not set` 或 `METAONTOOS_NEO4J_* not set`（解码日志 665–688 行）；没有“失败后被跳过/quarantine”的用例。
3. **专用库真实存在**：独立只读检查 `addendum-04-13/verify-db.cjs` → `db-check.json`：`dedicatedDbExists=true`、`dedicatedDbName=metaontoos_personal_ai_146ddc8ebf`、`serverVersion=PostgreSQL 17.6`、`fixedConfigDatabase=postgres`。固定实例配置仍指向原 `postgres` 库，未被切到专用库。
4. **环境门确实被拆掉**：套件从基线 546 增至 574；原先 17 项失败全部转绿，另有 28 项新增测试与 1 项原 skip 转为执行；本次 `fail 0`。
5. **边界**：`exitCode=0` 来自 `backend-dedicated.json` 记录；日志本身只证明 `fail 0 / skipped 9`，不携带进程退出码。这是本地专用库（schema 克隆，非全新迁移-only 库），不是远程 CI；9 项 Neo4j 集成用例未执行。

### 13.3 判定

| 项 | 之前 | 现在 | 说明 |
| --- | --- | --- | --- |
| G2 backend tests + 真库 | BLOCKED | **PASS** | 574 tests / 565 pass / 0 fail / 9 skip，EXIT 0；专用库 `metaontoos_personal_ai_146ddc8ebf`；9 skip 均为 Neo4j 环境未设置 |
| ACC-004 17 项环境门 | BLOCKED / blocking | **PASS / 非阻断** | 专用库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 下 0 fail；没有失败用例被跳过 |

| 状态 | §12 后 | §13 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

### 13.4 总体结论

**总体验收仍为“不通过”。** G2/ACC-004 的关闭是真实进展，但剩余阻断不是环境门：

- **ACC-001 / F3（P1，BLOCKED）**：已发布数据服务 `d25a8606…` 的 source 仍是 raw asset `9cf9aed8…`，不能按 `local-ontology@23.1` 查询 F2 物化事实。
- ~~**ACC-002（P1，BLOCKED）**：应用中心 `APPLICATION_POLICY_UNAVAILABLE`，无 action/flow/identity rule，D1/D2/F4 无法闭环。~~ **§14 已复核：** partner v1.1 环境纵切使 capability 可执行、proposal confirm/execute 200、UI 显示持久化回执；D1/D2/F4 转 PARTIAL，ACC-002 降为 PARTIAL/非阻断。残余为应用中心 authoring、D2 失败/补偿、F4 AI 版本绑定。

因此仍不满足“通过”或“有条件通过”（后者仅允许外部 Billing 或已登记低风险 P2）；当前唯一阻断为 F3（§14 后）。远程 CI 仍因 GitHub Billing 在 job 启动前失败，本结论不把它计为产品失败，也不伪造绿色。证据文件：`addendum-04-13/report.md`、`backend-dedicated.json`、`backend-test.log`、`db-check.json`；`coverage.json` / `findings.json` 已同步为 §14 的 24/25/4/0、blocking ACC-001。

## 14. Addendum 2026-11-26T04:45+08:00 — partner v1.1 应用纵切独立复核（ACC-002）

### 14.1 结论

**ACC-002 降为 PARTIAL、非阻断；D1/D2/F4 由 BLOCKED 转 PARTIAL；总体验收仍为“不通过”。** 原 `APPLICATION_POLICY_UNAVAILABLE` 阻断已被此次环境纵切解除：partner v1.1 capability 可执行，proposal `5dc89823-dbfa-4883-bea4-aadf7bb1bcf0` confirm/execute 均 200，3 条业务写持久化并返回回执，UI 显示“执行成功（持久化回执）/partner v1.1/3 条”。但这是 **环境数据纵切**（用既有内核 `saveModel`+`publishObjectRelease` 构造），不是产品新增 authoring 能力；D1 的应用中心创建/编辑/发布动作、表单/任务、本体引用校验，D2 的失败/补偿路径，F4 的 AI 员工版本绑定与受控切换仍未验证，故只能 PARTIAL。

| 项 | §13 | §14 | 依据 |
| --- | --- | --- | --- |
| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 | BLOCKED | **PARTIAL** | capability v1.1 200 executable；应用中心出现 v1.0/v1.1 正式动作；但纵切由内核构造，未验证应用中心 authoring |
| D2 业务写经应用中心、回执/补偿 | BLOCKED | **PARTIAL** | proposal confirm 200 → execute 200 succeeded，3 changes、`errorCode=null`、executionId `db52aad0-39ed-4b70-ac65-d398f2ec38fc`；UI 回执可见；失败/补偿未构造 |
| F4 应用/AI 同本体版本、切换一致 | BLOCKED | **PARTIAL** | 应用 v1.1 executable、v1.0 `APPLICATION_VERSION_STALE`；AI 员工响应无本体版本绑定，未做切换演练 |
| ACC-002 应用中心执行策略不可用 | BLOCKED / blocking | **PARTIAL / 非阻断** | 原策略阻断解除；残余覆盖缺口非阻断 |

### 14.2 独立证据

- 环境纵切（lead 侧）：`app-slice/v11-result.json`（saveModel 200 committed rev2；publish 200 committed rev6；capability v1.1 executable/HUMAN_CONFIRMATION_REQUIRED）、`app-slice/confirm-result.json`（pending→confirmed→succeeded，3 changes，executionId `db52aad0…`）、`app-slice/ui.json` / `ui.png` / `ui-executed.png`（应用中心不再出现 `APPLICATION_POLICY_UNAVAILABLE`，显示“执行成功（持久化回执）/partner v1.1/3 条”）。
- 独立复核：`app-slice/independent-round4.mjs` → `independent-round4.json`（Playwright 登录→宿主，只读）：active `snapshot-5, revision 6`；partner releases 1.0/1.1 均 `formal`/`acceptance`；capability 1.0 `APPLICATION_VERSION_STALE`、1.1 `executable/HUMAN_CONFIRMATION_REQUIRED`；live proposal 200 succeeded、3 changes 名称唯一（业务伙伴示例 A/B/平台内业务伙伴示例）；`/ai-api/employees` 200 两员工，无 ontology/version 字段。
- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=162509dfb2d1e4329f1cab9b72480040b9959fb9`，`currentRevision=7d2ab123fee2f627a7e18f184be2a06819eea6f5`（HEAD 为证据提交，运行态为 D4 验证构建）。
- 解析报告：`addendum-05-app-slice/report.md`。

### 14.3 证据质量问题

- `app-slice/release-snapshot.json` **不能作为 1.1 唯一身份的证明**：该文件由首次 seed 尝试（`tools/seed-partner-release.mjs`）写出，其 source-a/source-b/platform partner 记录名称均为“业务伙伴示例 A”，与 live v1.1 的 targets 不一致。`seed-partner-release-v11.mjs` 的 `buildSnapshot` 才重命名为 A/B/平台内业务伙伴示例。结论以运行态 proposal targets 与 `independent-round4.json` 为准，已登记 **ACC-027（P2，PARTIAL）**；该文件应替换或标注为过期。
- `release-snapshot.json` / `draft-23.2.json` 的陈旧不影响 live 纵切结论，但影响证据可复现性。

### 14.4 统计与判定

| 状态 | §13 后 | §14 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

> §14 后实际 BLOCKED 为 **4 项**：C5 质量规则/结果定位到字段、C6 运算可复现且版本感知、D4 AI 异常/密钥/出网、F3 数据服务按本体版本查询事实。D1/D2/F4 已转 PARTIAL；准确数字以 `coverage.json` 的 summary 为准：24/25/4/0。

- 剩余阻断：**ACC-001 / F3（数据服务 source 仍是 raw asset，不能按 `local-ontology@23.1` 查询 F2 物化事实）**。ACC-002 已非阻断；ACC-003 仍为 PARTIAL/非阻断（单类型 F2）；ACC-004 已 PASS。
- 总体验收仍为 **不通过**：不满足“所有 P0/P1 通过”，也不满足“有条件通过”（唯一剩余阻断 F3 是核心能力项，不是外部 Billing/低风险 P2）。
- 对 PR #76 的建议：可把统计更新为 **24 PASS / 25 PARTIAL / 4 BLOCKED / 0 FAIL**，阻断仅 **ACC-001**；**不要**把 D1/D2/F4 写成 PASS，也不要写成“应用中心已全链路通过”——此次是环境纵切，authoring/补偿/AI 版本一致性仍未验收。

### 14.5 未覆盖/剩余风险

- 应用中心 authoring（action/flow/form/task 的创建、编辑、发布、本体引用校验）未验证；本次 capability 是内核构造的环境数据。
- D2 失败/补偿/幂等重放未构造；只有成功路径与回执。
- F4 仅应用侧版本证据：AI 员工无版本绑定，未做版本切换前后一致性演练。
- `release-snapshot.json` 过期（ACC-027），建议替换为 v11 脚本实际 payload。
- 运行态 revision `b8eadde1` 与 source HEAD `08031bac` 不一致；#79 的 controller 修复已提交在 `08031bac`，本次应用路径不依赖该修复，未重启不影响本 addendum。

## 15. Addendum 2026-11-26T05:40+08:00 — F3 语义数据服务独立复核（ACC-001 收窄）

### 15.1 触发与边界

lead 在 Round5 提交并部署 `a7ce914e feat(data): serve published semantic objects as data services`，要求独立复验 F3/ACC-001，不采信实现方结论。产品代码/运行态为 `a7ce914e37f57af785ac68e81adb423b8ad5a10a`；当前 HEAD `6bd85c1d` 仅新增 `docs/development/2026-11-05-r4e-data-services.md` 10 行（`git diff a7ce914e..HEAD --stat` 仅此文件），不构成功能漂移。本次只读复核，未修改产品代码、未提交、未重启、未迁移。

复核对象：`32ce328b-a5ab-4c07-8b77-a0fc8ce153b7`（“F3 语义物料只读服务”，published rev1），source `{kind:"semantic", id:"local-ontology", modelVersion:"23.1", typeId:"object-poc-material"}`，8 列，maxRows 20。

### 15.2 独立证据

- 独立探针：`addendum-06-f3/probe-f3-independent.mjs` → `addendum-06-f3/result.json`（probedAt `2026-11-25T21:34Z`）。
- 关键结果：
  - invoke `limit=2` → 200，2 行（`src_0307…` 锥段隔热层外层、`src_03bbe…` 双稳态碟形簧片）；evidence `{kind:semantic, modelVersion:23.1, typeId:object-poc-material, digest:03f90059…, version:null}`，`maskedColumns: []`。
  - `limit=1` → 1 行；filter `property-poc-material-name contains 锥` → 4 行。
  - `page/pageSize` → 422 `INVALID_DATA_SERVICE` “数据服务调用请求包含不支持的参数。”；limit 0/1001 → 422；未知过滤列 → 422 `SERVICE_UNKNOWN_COLUMN`。
  - 创建负例：数字版本 → 422 “语义来源不接受数字版本号；请固定模型版本。”；缺 typeId → 422；缺模型 → 404 `MODEL_NOT_FOUND`；kind=`cypher` → 422；asset+modelVersion → 422；服务数保持 2，无脏写。
- UI：数据中心 → 数据服务列表显示 2 个已发布服务；来源类型“语义对象”可选 `local-ontology · 22/23.1/snapshot-4/snapshot-5`，选 23.1 后对象类型加载 34 个并可选 `object-poc-material`；输出列 11 个可读列；服务详情显示语义 source、8 列、上限 20、摘要 `f6e18359…`。截图 `addendum-06-f3/01-data-service-catalog.png`、`02-semantic-form.png`、`03-service-detail.png`。
- 字段权限：`backend/src/ontology-kernel/platform-service.ts:140-190` 对每个属性调用 `lease.authorizer({action:'object:read',field:property.id})`；`platform-authority.ts:26` 对 `hiddenFields.includes(field)` 拒绝；`backend/tests/ontology-kernel-platform-service.test.ts:75-83` 用真实 `platformAuthorizer` + `hiddenFields=['secret']` 断言隐藏列被省略。**未覆盖**：运行态只有一个管理员，无法构造第二身份字段掩码正反例。
- 分页：`dataServiceInvokeInput` 只接受 `requestId/consumerId/filters/limit`；`semanticTable` 固定 `listEntityIds(offset:0,limit)` 并返回 `total`，无 next cursor/page 字段。服务是 limit/maxRows 契约，不是分页契约（ACC-025）。

### 15.3 独立测试

| 命令 | 结果 |
| --- | --- |
| `npx tsx --test --test-concurrency=1 tests/service-catalog.test.ts tests/ontology-kernel-platform-service.test.ts`（backend） | 15/15 pass，0 fail |
| `node --test frontend/packages/workbench/tests/data-service-catalog.test.mjs` | 5/5 pass |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 726/726 pass |
| `npm run typecheck --prefix backend` | EXIT 0 |
| `npm run typecheck --prefix frontend/packages/workbench` | EXIT 0 |
| `node scripts/quality-gate.mjs` | 25/25 通过，EXIT 0（含 LINT-06） |
| `node --test scripts/tests/quality-gate.test.mjs` | 19/19 pass |

日志：`logs/backend-f3-targeted.log`、`logs/workbench-data-service-catalog.log`、`logs/workbench-all.log`、`logs/quality-gate-f3.log`、`logs/quality-gate-selftest-f3.log`、`logs/backend-typecheck-f3.log`、`logs/workbench-typecheck-f3.log`。

### 15.4 判定与统计

| 项 | §14 后 | §15 后 | 依据 |
| --- | --- | --- | --- |
| F3 | BLOCKED | **PARTIAL** | 语义 source/evidence/负例/字段授权代码+单测通过；仍无 page/pageSize/next cursor，运行态无第二身份掩码正反例 |
| C7 | PARTIAL | PARTIAL | limit/maxRows/越界 422 成立；分页语义不存在（ACC-025） |
| C8 | PARTIAL | PARTIAL | 未批准 403、未知列 422、字段级 authorizer 单测；运行态掩码正反例仍缺 |
| ACC-001 | BLOCKED / blocking | **PARTIAL / 仍 blocking** | 原 raw asset 阻断已解除；剩余阻断收窄为 F3 分页契约/运行态掩码证据 |

| 状态 | §14 后 | §15 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

- **总体验收仍为“不通过”。** F3 虽已接通语义 source，但未达到 PASS；三个 BLOCKED（C5/C6/D4）仍未闭环；唯一 blocking finding 为 ACC-001（F3 残余），不是原 raw asset 问题。
- **不满足“有条件通过”：** 条件仅允许外部 Billing 或已登记低风险 P2；F3 是核心能力项。
- **对 lead 的答复：** F3 = PARTIAL，ACC-001 可从 BLOCKED 降为 PARTIAL 但**仍应保留 blocking**，直到补 page/pageSize（或产品正式接受 limit-only 并修订 C7/F3 口径）与第二身份字段掩码正反例；本轮不能改判通过。

### 15.5 未覆盖/边界

- 仅验证单服务/单类型（`object-poc-material`），未验证多类型/关系、超过 1000 行的截断/分页行为。
- 未点击“保存数据服务”，避免新增；创建校验用 API 负例。
- 探针调用已发布服务会按设计写 invocation 记录，未创建新服务。
- HEAD `6bd85c1d` 仅为文档提交，运行态产品代码为 `a7ce914e`，两者差异不构成功能漂移。



## 16. Addendum 2026-11-26T06:00+08:00 — F3 分页契约运行态复核（待独立复签）

lead 在 `0ff7ce34 feat(data): paginate data service invocations` 补齐 C7/F3 的分页契约，并在 `4da5141b fix(data): reject mixed limit pagination and pageSize above service cap` 收紧两个边界（limit 不能与 page/pageSize 任一混用；显式 pageSize 超过服务 maxRows 返回 422）；固定实例已重启到 `4da5141b`。本节只陈述实现方运行态证据，最终 PASS/不通过仍由独立验收复签。

### 16.1 变更与验证

- `page/pageSize`（pageSize 1–1000 且不超过服务 `maxRows`，page 1–1,000,000）与 `limit` 任一互斥；响应与冻结证据均带 `{page,pageSize,total,totalPages}`，行窗口不重不漏；越界返回 `422 SERVICE_PAGE_OUT_OF_RANGE`，显式 pageSize 超过服务上限返回 `422 SERVICE_PAGE_SIZE_EXCEEDED`；metric 禁止显式分页；semantic 只加载 1000 行，超出该窗口的深页返回 422 而非静默截断。
- backend typecheck 0；`service-catalog.test.ts` 7/7；一次性库 `metaontoos_personal_ai_146ddc8ebf` 上 `data-services.test.ts` 2/2；workbench typecheck 0、全量 726/726；frontend build 成功；quality gate 25/25。
- 运行态探针 `tools/probe-f3-semantic-service.mjs`：`local-ontology@23.1/object-poc-material`，page1 `{page:1,pageSize:2,total:135,totalPages:68}`，page2 2 行且与 page1 集合不相交；过滤“锥”1 行；`pageSize=1001`、`pageSize=21`（服务上限 20）、`limit+page`、`page=99999` 均 422；缺失模型 404；数字 version 422。结果 `f3-semantic/result.json`。
- 运行态并发备注：实现方探针与独立验收探针同时运行时，曾出现一次 `select state ... for share` 瞬时 500 `PERSISTENCE_FAILED`；停止并发调用后单独重跑 PASS，两个新增拒绝用例均 422。该现象记录为本地运行态抖动，不据此修改分页结论，但独立复核应避免与实现方并发压测。

### 16.2 统计与边界

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| blocking findings | ACC-001 | **0** |

- 仍未在运行态构造第二身份 masked principal 的正反例；字段权限仍由 `platform-service.ts` 逐属性授权、`platform-authority.ts` hiddenFields 与单测证明。此边界不改变 F3 分页契约的 PASS 证据，但独立复签应明确是否接受。
- C5（质量规则字段定位）、C6（运算可复现）、D4（AI 异常/密钥/出网）仍是 BLOCKED；是否允许在无 P0/P1 阻断时给出“有条件通过”，由独立验收按原口径判定。
- 本机未合并 main、未改 PR 结论；`coverage.json`/`findings.json` 已同步为 26/24/3/0、ACC-001 PASS、blocking=[]。

### 16.3 待独立复签

请独立复核：`0ff7ce34` + `4da5141b` 代码/提交、上述探针结果、C7/F3 口径与 ACC-001 关闭条件；重点覆盖本次新增的 limit+page、pageSize>服务 maxRows 两个拒绝用例；确认后方可更新 PR #76 总体验收结论。

## 17. Addendum 2026-11-26T06:20+08:00 — F3 分页契约独立复签（ACC-001 关闭）

### 17.1 判定

| 项 | 复签前 | 本次 |
| --- | --- | --- |
| F3 数据服务按版本查询事实+权限+分页 | PARTIAL | **PASS** |
| C7 数据服务分页/上限/越界 422 | PARTIAL | **PASS** |
| ACC-001 | PARTIAL / blocking | **PASS / 非阻断，关闭** |
| PASS / PARTIAL / BLOCKED / FAIL | 24 / 26 / 3 / 0 | **26 / 24 / 3 / 0** |
| blocking findings | ACC-001 | **0** |
| 总体验收 | 不通过 | **不通过**（C5/C6/D4 仍 BLOCKED） |

### 17.2 独立证据

- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=162509dfb2d1e4329f1cab9b72480040b9959fb9`，`currentRevision=7d2ab123fee2f627a7e18f184be2a06819eea6f5`（HEAD 为证据提交，运行态为 D4 验证构建）。
- 代码：`git show 4da5141b` 确认 `backend/src/data/service.ts` 拒绝 `limit` 与 `page`/`pageSize` 任一混用；`backend/src/data/repository.ts` 对显式 `pageSize>service.maxRows` 返回 `SERVICE_PAGE_SIZE_EXCEEDED`，不再 clamp；越界/1000 行扫描窗返回 `SERVICE_PAGE_OUT_OF_RANGE`。
- 独立探针（consumer `acceptance-round7`，quota 1000）：page1/page2 各 2 行且不重叠；pageSize=20 连续 7 页共 135 行/135 唯一；page68 最后 1 行；page69 422；pageSize=21/1000 422；limit+page/limit+pageSize 422；pageOnly 20 行；pageSizeOnly 2 行；filtered page1/page2 total 4；guards 422；replay 冻结分页；缺模型 404、numeric version 422；service count 2→2。
- UI：首轮 post-fix 复跑显示“调用页码/调用每页行数”，执行结果“第 1/14 页 · 共 135 行 · 耗时 804 ms”（`ui-pagination-form.png`、`ui-pagination-result.png`）。
- 测试：`service-catalog.test.ts` 7/7；workbench 726/726；backend typecheck EXIT 0；quality gate 25/25（含 LINT-06）。
- 配额说明：首轮使用 `local-operator`，累计 114 次成功调用后 429 `QUOTA_EXCEEDED`；改用独立验收 consumer 后全绿。429 是测试量导致的配额耗尽，不是分页回归；第二次 UI 尝试的瞬时 500/契约 0 已记录为本地抖动，不用于判断分页。
- 证据目录：`addendum-07-f3-pagination/`（`report.md`、`result.json`、`probe-pagination-independent.mjs`、截图、日志）。

### 17.3 边界

- 运行态仍只有单管理员，第二身份字段掩码正反例无法构造；字段授权由 `platform-service.ts:140-190`、`platform-authority.ts:26` 与 `ontology-kernel-platform-service.test.ts:75-83` 证明，保留为 C8 PARTIAL，不阻断 F3。
- `semanticTable` 固定 1000 行扫描；>1000 对象且带 filter 时 `total` 可能低估，登记为 ACC-029 P2（当前 135 对象不可复现）。
- C5/C6/D4 仍 BLOCKED（§17 当时）；§18 后 C6 已独立复签 PASS，当前仍阻断 C5/D4；总体验收因此仍为“不通过”，但本轮 F3/C7 修复本身独立复核通过，可作为 PR #76 的更新依据。

## 18. Addendum 2026-11-26T06:45+08:00 — C6 运算可复现/版本感知独立复核（ACC-007 关闭）

### 18.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| C6 运算可复现 + 版本感知 | BLOCKED | **PASS** |
| ACC-007 | P2（未验证） | **PASS，非阻断，关闭** |
| PASS / PARTIAL / BLOCKED / FAIL | 26 / 24 / 3 / 0 | **27 / 24 / 2 / 0** |
| 仍 BLOCKED | C5/C6/D4 | **C5、D4** |
| 总体验收 | 不通过 | **不通过**（C5/D4 仍 BLOCKED） |

### 18.2 独立证据

- 定义 `c9d0a542-0e27-48f4-b950-77befbabfd85` 当前 200：revision 2，digest `a88c0ee9c80e9890eb674853024cc117ecb403a6bdb363ba85ad9b6bb760a968`，字段 `column-1,column-3`，来源资产 `9cf9aed8…t.5ryU56S66K6-5aSH5Y-w6LSm`。
- 独立读取 `/compute/runs?definitionId=c9d0a542…&limit=10` → 200，3 条运行：
  - run1 `63e55b2b-903a-4df9-993e-5638c534a919`：requestId `c6-repro-a-1795645852677`，definition rev1/digest `9bfa31c3…`，输出 sha256 `c7a31c639e130ab217bf96b465197b327cdb11be5aa4d6d3c6dc054841748a58`，3 行，列 `column-1/column-2`。
  - run2 `5859200c-c5cf-4953-90db-e3606f1b6361`：requestId `c6-repro-b-1795645854335`，definition rev1/digest `9bfa31c3…`，输出 sha256 **同为 `c7a31c…`**，3 行，列 `column-1/column-2`。
  - run3 `6d243943-9c41-433b-b0eb-7e9b16e5ac42`：requestId `c6-repro-c-1795645855634`，definition rev2/digest `a88c0ee9…`，输出 sha256 `d00529bc1ffd4daa308c72db860b212a6aac5e95df7dacbf4f5638c0d9a4179b`，3 行，列 `column-1/column-3`。
- 同一 requestId 重放：`replay.id` 与 run1 id 相同（`63e55b2b…`），definition rev1/digest 与输出 sha256 未变；返回同一运行，不重新计算成最新。
- 定义更新后：run1/run2 仍钉住 rev1/digest `9bfa31c3…`；run3 钉住 rev2/digest `a88c0ee9…`；旧运行未被新定义覆盖，也没有冒充最新。
- 证据补足：`result.json` 未内嵌 run2（原探针只落 run1/run3/replay，`sameOutput` 是运行中布尔值）；独立 `GET /compute/runs` 补到 run2，直接比对 run1/run2 输出 sha256 相同，避免只采信 `verdict=true`。证据：`c6-compute/independent-runs.json`、`c6-compute/verify-c6-independent.mjs`。

### 18.3 代码与边界

- `backend/src/data/repository.ts:653-701`：运行以 `request_digest` 幂等，证据写入 `definition:{id,revision,digest}` 与 `definitionSnapshot`；输出 `sha256`/`storageKey` 冻结；新 requestId 才创建新运行。
- `backend/src/data/domain.ts:12-15` + `backend/src/data/file-store.ts:18,23`：资产 id 由 64 位内容摘要 + 类型/sheet 生成，内容寻址；运行证据的 `sources[].id` 隐式钉住输入内容版本，但未单列 `assetRevision`/`sourceDigest`（P3 ACC-030）。
- C6 PASS 范围：同一启用定义可复现（两个独立 requestId 同输出、同 requestId 重放同运行）；定义版本变化后旧运行保留旧 revision/digest，新运行使用新 revision/digest。未做源资产内容变更写演练，不写成已验证。
- 仍阻断：C5（质量规则字段定位）、D4（AI 异常/密钥/出网）仍 BLOCKED；总体验收仍“不通过”，不是生产就绪。
- 证据目录：`acceptance/addendum-08-c6-compute/report.md`、`acceptance/c6-compute/result.json`、`independent-runs.json`、`verify-c6-independent.mjs`。

## 19. Addendum 2026-11-26T06:50+08:00 — C5 质量规则/字段定位独立复签（ACC-006 关闭）

### 19.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| C5 质量规则/结果定位到字段 | BLOCKED | **PASS** |
| ACC-006（C5） | P2（未验证） | **PASS，非阻断，关闭** |
| ACC-031（C5 环境边界） | — | 新增 P3，非阻断 |

C5 要求“规则可配置并产出结果；异常可定位到具体对象/字段”。本次通过公开 data-api 只读读回：

- dataset `d73f0ef9…` status `active`，qualityPolicy `off`，3 fields（`/id`、`/amount`、`/note`），2 条规则持久化；
- `rule_missing1`（missing，`/note`）与 `rule_range1`（range，`/amount`）均在规则列表中；
- sync run `4b5f4774…` `succeeded` rowCount 3；
- latest quality-check `failed`，rowCount 3，issueCount 2，scope `all-committed-rows`，ruleVersion `a1eae6a6…`；
- issue 分别定位 `row:2 / columnIds:["/note"] / 必填列为空。` 与 `row:3 / columnIds:["/amount"] / 值超出允许的数字范围。`；
- 检查结果不含原始值 `2026-01-01` / `"bad"`。

因此 C5 转 PASS；定位粒度为“数据集内行号 + 字段路径”，该 copy dataset 无业务对象 ID 列，未提供对象 ID，不影响字段级定位结论。

### 19.2 环境边界

lead 为访问本机 HTTP source 临时在私有运行配置加入 `dataNetwork.allowedOrigins: http://127.0.0.1:3137`，跑完已恢复并重启。独立复查 `backend-config.json`：无 `dataNetwork` 键、不含 `3137`，3103/3104 healthy（`c5-quality/config-boundary.json`）。本证据只证明 C5 质量规则/字段定位功能，**不证明生产出网策略或跨网络 source 能力**；该边界登记为 ACC-031 P3，不改变 C5 PASS。

### 19.3 统计与结论

- 53 项：**28 PASS / 24 PARTIAL / 1 BLOCKED（D4）/ 0 FAIL**；无 blocking finding。
- 总体验收仍为**不通过**：D4（AI 异常/超时/限流/密钥不回显/出网）仍 BLOCKED，不满足“所有 P0/P1 通过”；也不满足“有条件通过”的限定。
- 证据：`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`。

## 20. Addendum 2026-11-26T07:15+08:00 — D4 本地故障/密钥/目的地策略独立复核（D4a PASS，D4 PARTIAL）

### 20.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| D4a 本地：故障码/超时/限流/密钥/目的地策略 | 未验证 | **PASS** |
| D4 整体 | BLOCKED | **PARTIAL** |
| ACC-008（D4） | P2，未验证 | **PARTIAL，非阻断（本地 PASS，生产出网未验证）** |
| ACC-032（D4 生产出网/真实 provider） | — | 新增 P2，非阻断 |

D4a 独立读回（`d4-local/independent.json`）：

- ok `succeeded` / `OK`；429 `failed/PROVIDER_RATE_LIMITED`；503 `failed/PROVIDER_UNAVAILABLE`；超时 `unknown/PROVIDER_TIMEOUT`；未批准 origin 3139 `failed/MODEL_ORIGIN_NOT_APPROVED`；
- 5 条 call 记录均无 `d4-local-secret-*`；5 个临时 model 资源均 `disabled`；
- lead `result.json` checks 全部 true，独立读回一致；`backend/tests/ai-model-transport.test.ts` 4/4 pass。

### 20.2 D4 为何不是 PASS

D4 还要求“出网策略受控”。本次只验证了应用层目的地策略（未批准 loopback origin 在连接前被拒绝）；腾讯云生产安全组/防火墙/代理、真实外部 provider 的网络超时/429 行为未验证。因此 D4 为 **PARTIAL**：本地故障码、密钥不回显、目的地策略三条主路径已 PASS，生产出网与真实供应商仍单列。

### 20.3 环境恢复

- 临时 `modelNetwork.allowedOrigins: http://127.0.0.1:3138` 已恢复；独立检查 `backend-config.json` 无 `modelNetwork`/`dataNetwork`/`3138`/`3139`；3103/3104 healthy（`d4-local/config-boundary.json`）。
- 该临时批准不代表生产出网能力；ACC-032 P2 记录生产安全组/防火墙/代理与真实 provider 未验证，非阻断。

### 20.4 统计与结论

- 53 项：**28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding。
- 总体验收仍为**不通过**：D4 由 BLOCKED 收窄为 PARTIAL，但仍不满足“所有 P0/P1 通过”；也不满足“有条件通过”的限定。
- 证据：`d4-local/result.json`、`d4-local/config-boundary.json`、`d4-local/verify-d4-independent.mjs`、`d4-local/independent.json`、`d4-ai-failure/evidence.md`、`tools/probe-d4-local.mjs`。
