# 2026-10-27《HuntianOS 功能闭环缺口清单》AI / 前端 / 权限 11 条只读核查

- 核查日期：2026-11-04（Asia/Shanghai）
- 仓库 / 版本：`main`，HEAD `85cebccf`；生产版本 `6bf19bbe`
- 走查基线：2026-10-27 最后一个提交 `b8458d44`（2026-10-27 11:25:13 +0800）
- 结论口径：**已修复 / 部分修复 / 未修复 / 无法确认**，每条注明验证边界
- 只读边界：未修改代码、未提交、未跑 `migrate:*` / `dev:restart` / `dev:stop`、未写数据库、未启动/停止服务、未运行 Playwright 浏览器套件。已运行既有纯单元测试与内存内 handler probe（不监听外部端口、不访问外部网络）。
- 唯一写入：本文件。工作区既有未跟踪文件 `backend/scripts/rehearse-g5-models.ts` 非本任务产出，未触碰。

## 结论总表

| 条目 | 结论 | 最可靠证据 | 验证边界 |
| --- | --- | --- | --- |
| 5 BINDING_CONFLICT 409 重试无效 | **未修复** | `recognition-native.mjs:23` 冲突抛 409；`recognition-navigation.mjs:61-64` 禁止态不自动重试；`recognition-navigation.test.mjs:63-68` 固化终止语义；`test-orbit-home-browser.mjs:23` 浏览器验收把该路由 stub 成 `{"bound":true}` | 只读代码+单测；未在真实浏览器双 context 复现 |
| 8 5 分钟/96 万 token、退化 shell | **未修复**（项目代码未改；取决于模型/配置） | `git diff b8458d44 HEAD --` 工具/提示词/预设/skill 为空；`metaontoos-agent.json:34` 用发起人模型；`backend/src/shared/domain.ts:66` shell 默认开启；无问数 token/步数预算 | 未跑模型会话 |
| 9 BOM 明细表不可见 | **未修复** | `metaontoos-chart-host.mjs:87-127` 仅按 objectId 预览绑定数据；`metaontoos-object-query-host.mjs:9` 仅绑定行集；`metaontoos-agent.json:50-69` 无数据中心资产工具 | 未发问数会话；不查生产 DB |
| 10 对象查询失败仅通用文案 | **未修复** | `metaontoos-object-query-host.mjs:3` 统一文案；`:22-25` 丢弃后端具体 message；后端具体码见 `backend/src/ontology/object-query.ts:59,96-97` | 模型侧渲染 code 情况未验证 |
| 14 `/ai-api/runs?limit=30` 400 | **未修复（已只读复现）** | `ai-api-host.mjs:5` 白名单无 `/runs`；`ontology-api-host.mjs:49` 对非法 query 返回 400；probe 结果 400；`RunWorkspace.tsx:13` + `http-ai-service.ts:29` 正是该调用 | 内存内 handler 复现；未连真实浏览器 |
| 15 仅管理员可进工作台；SSO 未接入 | **未修复（设计内限制）** | `account-webserver.mjs:90-96` + `account-auth-host.mjs:59-67,129-130`；`account-webserver.test.mjs:130-135` admin 200/member 403；`frontend/README.md:79`、`SharedPage.tsx:53`、`README.md:68` 标注未接入 SSO | 只读代码/测试/文档；未改生产身份配置 |
| 19 A2A/MCP 未开放；数字员工 0 个 | **未修复（A2A/MCP）**；数字员工数量**无法确认** | `AiHubPage.tsx:13,16` 仍“暂未开放”；默认 flags `mcp` 关闭（`domain.ts:66`）；`test-ai-employee-browser.mjs:67` 默认员工目录为空，内置员工与 CRUD 早于走查存在 | 生产员工数量需 DB/运行态 |
| 20 思考区英文推理 | **未修复**（项目代码未改；取决于模型/CoT 配置） | `metaontoos-agent.json:15` 提示词为中文；CoT 翻译仅白名单 `personal-runtime-policy.mjs:30,51,105-117`；走查后该文件仅 knowledge 前缀 1 行 | 未跑模型会话 |
| 21 auth/session 轮询过频/反复重连 | **未修复** | `personal-runtime-policy.mjs:165-166` 每 3000ms 轮询（经 `personal-runtime-gateway.mjs:140` 注入）；`AccountAuthGate.tsx:36` 另有 60s 轮询；“重新连接中”为官方 UI | 未跑浏览器计数 |
| 22 底部对话框遮挡；标题偶发“未命名” | **部分修复**（遮挡已修；标题未修/无法确认） | 遮挡：`147bc5c2` + `model-workspace.css:1-4`、`AppPage.tsx:73`；门禁 `test-floating-input-browser.mjs:160-161,201`（CI platform suite `run-browser.mjs:46`，CI 全绿 `delivery-status.md:68`）。标题：走查后无改动，属官方 dsh 插件/模型 | 未本地跑 Playwright |
| 23 inspector/bootstrap 405 | **无法确认** | 非本项目路由：源码无该路径；官方包 `dsh-experimental-inspector/lib/types/shared/web.d.ts:4` 注册；仓库仅在 `personal-runtime-policy.mjs:27` 列为可配置 bundle；`git log b8458d44..HEAD --grep=inspector` 为空 | 未启动服务/未跑浏览器，无法复现与定位根因 |

## 0. 方法与总体判据

1. `git log --oneline b8458d44..HEAD`、`git log -S"<关键词>"`、`--grep` 定位走查后的改动；
2. `git diff --stat b8458d44 HEAD -- <11 条相关路径>` 核对“走查后是否真的改过”，避免只看历史提交标题；
3. 读当前代码、契约、测试与浏览器验收脚本；
4. 运行既有纯单测（`node --test`）与 `node --input-type=module` 内存内 handler probe 复现接口行为；
5. 浏览器验收只读审阅、未执行（Playwright 依赖不满足，任务说明亦不要求强跑）。

### 0.1 走查基线 → HEAD 的实际代码改动（11 条相关路径）

`git diff --stat b8458d44 HEAD -- <条目相关路径>` 共命中 12 个文件（其中 `DataCenterPage.tsx`、`client.tsx` 等属数据中心/知识库接线，与本 11 条无直接关系）；与本 11 条直接相关的如下。**其余相关实现与 10-27 基线逐字节相同（diff 为空）**：

| 文件 | 变化 | 提交 | 与本任务条目关系 |
| --- | --- | --- | --- |
| `integrations/dsh-workbench/src/recognition-native.mjs` / `recognition-navigation.mjs` / `recognition-binding-state.mjs` / `recognition-host.mjs` | **无** | — | 条目 5 未改 |
| `integrations/dsh-workbench/src/ai-api-host.mjs` | **无** | — | 条目 14 未改 |
| `integrations/dsh-workbench/src/metaontoos-object-query-host.mjs` / `metaontoos-chart-host.mjs` / `metaontoos-agent-preset.mjs` | **无** | — | 条目 8/9/10/20 未改 |
| `frontend/packages/workbench/src/contracts/metaontoos-agent.json`；`integrations/dsh-workbench/skills/ontology-recognition/SKILL.md` | **无** | — | 条目 8/9/10/20 提示词与工具未改 |
| `frontend/packages/workbench/src/features/ai/runs/RunWorkspace.tsx`；`frontend/packages/workbench/src/services/http-ai-service.ts`；`backend/src/ai/controller.ts` | **无** | — | 条目 14 调用与后端路由未改 |
| `integrations/dsh-workbench/src/account-auth-host.mjs`；`integrations/dsh-workbench/host/feature-policy/index.mjs` | **无** | — | 条目 15/19 准入与策略未改 |
| `integrations/dsh-workbench/src/personal-runtime-policy.mjs` | +1 行 | `0fc38327` | 仅新增 `/metaontoos-platform/knowledge-api` 前缀；条目 21 轮询、20 CoT 插件、22 session-titles 均未改 |
| `frontend/packages/workbench/src/features/ai/AiHubPage.tsx` | +8/−3 | `0fc38327` | 新增「知识库」区域；条目 19 的 A2A/MCP 占位未改 |
| `frontend/packages/workbench/src/features/application/AppPage.tsx` / `application.css`；`frontend/packages/workbench/src/features/ontology/kernel/model-workspace.css` | +3/−1 等 | `147bc5c2` | **条目 22 遮挡修复** |
| `integrations/dsh-workbench/scripts/test-floating-input-browser.mjs` / `test-orbit-home-browser.mjs` / `recognition-native-browser.mjs` | 浏览器门禁对齐/等待 | `5b95bafb`、`bed10e92` 等 | 条目 22 验收覆盖；条目 5 仍为 stub |

**由此可判：11 条中只有条目 22（遮挡）在走查后发生了实现级修复；其余条目相关实现没有项目代码改动。**

### 0.2 已运行的只读验证

```bash
# 1) 宿主单元测试（全部通过，35/35）
node --test integrations/dsh-workbench/test/recognition-binding-client.test.mjs \
  integrations/dsh-workbench/test/recognition-binding-host.test.mjs \
  integrations/dsh-workbench/test/recognition-navigation.test.mjs \
  integrations/dsh-workbench/test/recognition-security.test.mjs \
  integrations/dsh-workbench/test/ai-api-host.test.mjs
# → tests 35 / pass 35 / fail 0
```

```js
// 2) AI 宿主代理内存内 probe（node --input-type=module，本地 loopback server，未监听外部端口）
// createAiApiHandler + authorize=()=>undefined，上游为内存 fixture
/runs?limit=30        -> 400 {"message":"请求路径无效。"}
/runs                 -> 404 {"message":"本体接口不存在。"}
/resources?kind=employee -> 200 {}
/employees            -> 404
```

## 1. 逐条结论

### 条目 5：工作台 BINDING_CONFLICT 409（POST /metaontoos-platform/recognition-session），重试绑定无效

**结论：未修复。**（终止语义按设计保留；走查后无代码改动；无浏览器验收覆盖冲突恢复）

证据：

- 服务端冲突点：`integrations/dsh-workbench/src/recognition-native.mjs:23` — `bind()` 在旧绑定仍存活且 cookie 不一致时抛 `BINDING_CONFLICT` 409；没有“同账号替换旧绑定”或幂等恢复分支。同一 cookie 重复 bind 会替换成功（幂等），冲突场景不会。
- 状态分类把冲突视为终止态：`integrations/dsh-workbench/src/recognition-binding-state.mjs:5,9,13-17` — `BINDING_CONFLICT` → `status:'forbidden'`，文案“当前账号无法绑定此会话，请检查权限或切换会话后重试。”
- 前端只对 not-ready / 5xx-unavailable 自动重试：`integrations/dsh-workbench/src/recognition-navigation.mjs:61-64`；forbidden 不自动重试，仅展示手动“重试绑定”，而重试仍是同一 `sessionId`，服务端仍冲突。
- 旧绑定清理只按当前 cookie：`recognition-revocation.mjs:4`（按 cookie 广播撤销）、`account-webserver.mjs:46-48,110-118`（login/logout 只 `closeSession(cookie)`）；旧 cookie 的旧绑定仍 live，无法随新登录被清除。
- 走查后零改动：`git log --oneline b8458d44..HEAD -- integrations/dsh-workbench/src/recognition-native.mjs integrations/dsh-workbench/src/recognition-navigation.mjs integrations/dsh-workbench/src/recognition-binding-state.mjs integrations/dsh-workbench/src/recognition-host.mjs` 为空。
- 单测（通过）明确固化现状：`integrations/dsh-workbench/test/recognition-navigation.test.mjs:63-68`“binding 409/BINDING_CONFLICT is terminal until explicit retry or identity replacement”（单次请求、`retryable:true`、不自动重试）；`recognition-navigation.test.mjs:35` 只有 409 无 code（映射 BINDING_NOT_READY）才会自动恢复；`recognition-security.test.mjs:13` 断言重复 bind 不同 cookie 抛 `BINDING_CONFLICT`。
- 浏览器验收未覆盖：`integrations/dsh-workbench/scripts/test-orbit-home-browser.mjs:23` 把 `**/metaontoos-platform/recognition-session` 直接 stub 成 `{"bound":true}`；`recognition-native-browser.mjs:24-30` 只断言“新 native session 自动绑定 200”，没有冲突后重试/恢复用例。
- 历史证据（早于走查）：`docs/verification/2026-10-25-neo4j-platform-entry/README.md:66` 记录该 409 需“标准‘新会话’动作”才能消除，未放宽绑定保护。

验证边界：只读代码 + 单测；未在真实浏览器双 context 复现 409（需要登录态、Playwright 与运行实例）。

### 条目 8：AI 智能问数单题 5 分钟 / 约 96 万 token 未得结论；Agent 退化到 shell 解析原始本体 JSON

**结论：未修复（项目代码未改；行为仍取决于模型 / 发起人模型配置 / 已发布功能开关）。**

证据：

- 走查后相关实现全未变：`git diff b8458d44 HEAD -- frontend/packages/workbench/src/contracts/metaontoos-agent.json integrations/dsh-workbench/src/metaontoos-agent-preset.mjs integrations/dsh-workbench/src/metaontoos-chart-host.mjs integrations/dsh-workbench/src/metaontoos-object-query-host.mjs integrations/dsh-workbench/skills/ontology-recognition/SKILL.md` 为空。
- 模型不固定：`frontend/packages/workbench/src/contracts/metaontoos-agent.json:34` `"provider": {"mode": "initiator-default"}`（使用发起人个人模型配置），token 用量与耗时取决于该配置与模型输出。
- 项目内没有问数 Agent 的 token/步数预算：`frontend/packages/workbench/src/contracts/recognition-policy.json` 的 `analysisTimeoutMs:600000` / `outputTokens:65536` 仅约束识别分析，不约束问数对话。
- shell 默认开启：`backend/src/shared/domain.ts:66` 初始 flags 仅默认关闭 `agentTeams/mcp/sessionLog`，shell 开启；`integrations/dsh-workbench/src/dsh-runtime-config.mjs:2,73` 提供发布开关（可在共享配置关闭 shell/命令工具），但走查后默认值与提示词均未改。
- 边界：未实际跑模型会话；无法证明 5 分钟 / 96 万 token 或 shell 退化的具体归因，只能确认项目侧没有修复改动。

### 条目 9：Agent 断言“源文件不含 BOM 明细表”，实际数据中心有 BOM 资产 170 行；只看得到绑定到对象的工作表

**结论：未修复。**

证据：

- Agent 数据可见范围仍是「绑定到对象的预览 + 当前会话附件」：
  - `integrations/dsh-workbench/src/metaontoos-chart-host.mjs:87-127` 的 `metaontoos_object_instances` 读 `/api/ontology/model` 并按 objectId 调 `/api/ontology/modeling/preview`（:106）；描述（:88-89）也是“来源绑定、数据状态、文件/工作表和总行数”。
  - `integrations/dsh-workbench/src/metaontoos-object-query-host.mjs:9` 明确为“读取当前账号获授权对象的完整绑定行集”。
  - 没有“数据中心资产目录（含未绑定对象的工作表/文件资产）”工具：`frontend/packages/workbench/src/contracts/metaontoos-agent.json:50-69` 的 `allowedTools` 无 data asset 类工具；`integrations/dsh-workbench/skills/ontology-recognition/SKILL.md` 只覆盖当前会话附件。
- 走查后工具、提示词、数据范围均未改（见 §0.1）。
- 因此“未绑定到对象的 BOM 明细表对 Agent 不可见”的能力缺口仍在；Agent 断言“源文件不含明细表”属基于受限数据范围的模型推断，项目未扩大数据范围或加入资产发现工具。

验证边界：未实际发起问数会话；BOM 资产在数据中心数据库，只读核查不访问 DB，无法核对 170 行数据现状。

### 条目 10：AI 工具对象查询失败只返回通用文案，分不清权限 / 属性标识 / 来源状态

**结论：未修复。**（内部 code 有区分，但进入工具错误的用户可见文案仍统一）

证据：

- `integrations/dsh-workbench/src/metaontoos-object-query-host.mjs:3` 统一 `failure()` 文案：“对象查询未完成，请核对当前账号、属性标识及来源状态。”；:4 `safeCodes` 虽区分权限/属性/来源 code，但 :22-25 读取后端 payload 后丢弃具体 `message`，只保留 code；:24 对 401/403 兜底为 `OBJECT_QUERY_BUSINESS_READ_REJECTED`。
- 后端本身已有更具体错误：`backend/src/ontology/object-query.ts:59,96-97`（`QUERY_PROPERTY_INVALID`）、`backend/src/ontology/bound-data.ts:161-162`（`BOUND_OBJECT_UNBOUND` / `DATA_INCOMPLETE`），但未透传到工具文案。
- 走查后 `metaontoos-object-query-host.mjs` 无改动；`integrations/dsh-workbench/test/object-query.test.mjs:30-42` 只断言 code 保留、不泄漏后端敏感 message，不校验用户可见分类文案。
- 边界：模型是否能看到 error.code 取决于 dsh 工具错误渲染层，本次未跑模型会话；可确认的是“用户侧文案仍是同一句通用文案”。

### 条目 14：AI 中心任务与测评页 GET /metaontoos-platform/ai-api/runs?limit=30 返回 400

**结论：未修复（已在只读 probe 中按当前 HEAD 复现 400）。**

证据：

- 后端有该路由：`backend/src/ai/controller.ts:24-25`（`@Get('runs')` / `@Get('runs/:id')`）。
- 前端确实这样调用：`frontend/packages/workbench/src/features/ai/runs/RunWorkspace.tsx:13` `service.listRuns(abort.signal,{limit:30})`；`frontend/packages/workbench/src/services/http-ai-service.ts:29` → `/runs?limit=30`（base `/metaontoos-platform/ai-api`）。
- 宿主白名单未包含 `/runs`：`integrations/dsh-workbench/src/ai-api-host.mjs:5` 的 `methods` 只有 model-credentials / resources / versions / calls / model-calls 等；其 `queryParameters` 对 `/runs` 的允许 keys 为空，`limit` 被判非法 → 通用 handler 在 `integrations/dsh-workbench/src/ontology-api-host.mjs:49` 返回 400「请求路径无效。」。
- 只读 probe（当前 HEAD）：
  - `/runs?limit=30` → **400** `{"message":"请求路径无效。"}`
  - `/runs` → 404 `{"message":"本体接口不存在。"}`
  - `/resources?kind=employee` → 200
- 测试缺口：`integrations/dsh-workbench/test/ai-api-host.test.mjs` 无 `/runs` 用例（本次运行 35/35 通过，覆盖不到该路由）；`frontend/packages/workbench/tests/ai-runs.test.mjs` 只测视图，不测宿主 HTTP。
- 走查后 `ai-api-host.mjs`、`RunWorkspace.tsx`、`http-ai-service.ts`、`backend/src/ai/controller.ts` 均无 diff（§0.1）。

验证边界：probe 是内存内 handler 级复现（真实上游/浏览器未接入），但请求路径、方法、query 与任务描述完全一致；可确认宿主代理层仍返回 400。

### 条目 15：权限——业务用户无法进入工作台（仅共享配置管理员可进）；企业 SSO 未接入

**结论：未修复。**（现状为设计内限制，且文档明确标注未接入 SSO）

证据：

- 原生工作台准入 = 共享配置管理员：`integrations/dsh-workbench/src/account-webserver.mjs:90-96,135` 对原生页面先 `nativeRejection` → `checkAccountManagement`（GET `/api/auth/accounts`）；`account-auth-host.mjs:59-67` 该检查失败返回 401/403；`account-auth-host.mjs:129-130` `/enter` 对非管理员返回 403。
- dshAdmin 能力定义：`backend/src/identity/service.ts:130-132` —— `shared/manage` allow、`scope==='all'`、无字段掩码才算管理员。
- 测试固化现状：`integrations/dsh-workbench/test/account-webserver.test.mjs:130-135` 断言 admin 200 / member 403 / 跨源 403（测试名 “HTML workbench navigation preserves administrator admission, member denial and the official trust fence”）。
- 文档明确：`frontend/README.md:79`“当前原生 dsh 工作台限共享配置管理员进入；SMTP 找回、SSO/MFA 及原生多账号会话隔离另行实施”；`frontend/packages/workbench/src/features/shared/SharedPage.tsx:53`“企业 SSO 尚未接入”；`README.md:68` 企业 SSO/MFA 标为规划中。
- 走查后 `account-auth-host.mjs`、准入门槛逻辑无改动（`account-webserver.mjs` 仅新增 knowledge-api 委派 1 行，§0.1）。

验证边界：只读代码/测试/文档；未改变也未实测生产身份配置与 SSO（无生产 SSO 配置可读，且属私有配置）。

### 条目 19：AI 中心 A2A / MCP 未开放；数字员工 0 个

**结论：未修复（A2A/MCP 仍未开放）；数字员工数量为数据/实例态，只读无法确认。**

证据：

- A2A/MCP：`frontend/packages/workbench/src/features/ai/AiHubPage.tsx:13` 仍有「A2A / MCP 连接」区域；:16 渲染“A2A / MCP 连接 — 暂未开放”。走查后 AiHubPage 仅新增「知识库」区域（`0fc38327`，2026-11-02），connections 占位未改。
- MCP 默认关闭且无服务器配置：`backend/src/shared/domain.ts:66`（默认 flags 中 `mcp` 关闭）；`integrations/dsh-workbench/src/dsh-runtime-config.mjs:69` 文案“允许不代表已连接；当前实例未配置 MCP 服务器”。
- 数字员工：平台内置员工与自建/发布能力早于走查存在（`AiHubPage.tsx:16` 的 `BuiltinEmployee` + `EmployeeWorkspace`；`integrations/dsh-workbench/src/employee-runtime-directory.ts`、`frontend/packages/workbench/src/features/ai/employees/BuiltinEmployee.tsx`）。默认目录为空由浏览器验收断言：`integrations/dsh-workbench/scripts/test-ai-employee-browser.mjs:67`（`/resources?kind=employee` 返回空数组）；`AiHubPage.tsx:16` 仍显示“创建第一个数字员工”。走查后无数字员工相关实现变化。
- 边界：生产实际已发布数字员工数量取决于实例数据库（只读不查 DB），无法确认“0 个”是否仍成立；代码侧未新增默认员工或连接能力。

### 条目 20：AI 智能问数中文提问、思考区英文推理

**结论：未修复（项目代码未改；仍取决于模型与 CoT 翻译插件配置）。**

证据：

- 员工提示词/指令本身已是中文：`frontend/packages/workbench/src/contracts/metaontoos-agent.json:15`（instructions 中文）、`integrations/dsh-workbench/src/metaontoos-agent-preset.mjs`（persona 前缀中文）；但思考区语言由模型决定。
- 项目只提供官方 CoT 翻译插件的允许与转译 RPC 白名单：`integrations/dsh-workbench/src/personal-runtime-policy.mjs:30,51,105-117`；插件是否启用、翻译目标语言属发布配置 + 模型行为，不是固定实现。该文件走查后仅新增 knowledge-api 前缀（§0.1）。
- 边界：未跑模型会话，无法确认思考区语言是否改善；该项只能落到“模型/配置”层，不能凭项目代码宣称修复。

### 条目 21：前端单页 GET auth/session 数十次；左下角反复“重新连接中”

**结论：未修复。**

证据：

- 个人运行时浏览器边界每 3 秒轮询 `/metaontoos-platform/auth/session`：`integrations/dsh-workbench/src/personal-runtime-policy.mjs:165-166`（`window.setInterval(check,3000)`），该脚本由 `integrations/dsh-workbench/src/personal-runtime-gateway.mjs:140` 注入页面；页面持续打开数分钟即累计“数十次”。
- 另有登录门的 60 秒轮询：`integrations/dsh-workbench/src/framework/AccountAuthGate.tsx:36`（`window.setInterval(focus,60_000)`）。
- “重新连接中…”是官方 dsh 客户端连接恢复状态文案（官方 UI）；仓库侧相关只有 `personal-runtime-policy.mjs:61-64` 的 `nativeStreams` 免重连声明（提交 `b0aba9b5`，2026-10-18，早于走查）。
- 走查后无相关改动：`git log b8458d44..HEAD -- integrations/dsh-workbench/src/personal-runtime-policy.mjs` 只有 knowledge 前缀；`dsh` 版本保持 `0.2.1-alpha.5`（`integrations/dsh-workbench/package.json:55`，与走查基线相同）。

验证边界：未跑浏览器统计真实请求次数；频率结论基于代码常量 3000ms 与注入路径。生产工作台是否走个人运行时取决于账号形态，未运行核实。

### 条目 22：底部对话框遮挡建模表单；侧栏会话标题偶发“未命名”

**结论：部分修复。**（遮挡：已修复并有 CI 浏览器门禁；标题：未修 / 无法确认）

证据（遮挡，已修）：

- 提交 `147bc5c2`（2026-11-03）“fix(workbench): give center pages a scroll container above the composer”：
  - `frontend/packages/workbench/src/features/ontology/kernel/model-workspace.css:1-4` —— `.ontology-center-page` 改为 flex 列布局 + `overflow:hidden`，非隐藏 `section` 成为 `overflow:auto` 的滚动容器（建模页内容可在 composer 上方滚动）。
  - `frontend/packages/workbench/src/features/application/AppPage.tsx:73` 新增 `.moo-application-content`（`data-metaontoos-scroll`/`data-metaontoos-input-bounds`）滚动容器；`application.css:1` 使用 `scroll-padding-bottom:var(--metaontoos-composer-clearance,0px)`。
- 既有 composer 高度跟踪机制：`integrations/dsh-workbench/src/composer-canvas.mjs:1-9,131-136`（`setClearance` 写入 `--metaontoos-composer-clearance`），各中心页面用该变量留出底部空间。
- 浏览器验收已覆盖并被纳入 CI platform 套件：`integrations/dsh-workbench/scripts/test-floating-input-browser.mjs:94`（ONTO 进入“既有建模”）、`:160-161`（`clearance >= input.height+24` 且“页面末尾能滚到输入框上方”）、`:201`（AI 长表单末项/保存按钮在 composer 上方且可接收指针输入）；`.github/ci/run-browser.mjs:46` 把该脚本列入 `platform` suite；`docs/operations/2026-11-02-delivery-status.md:68` 记录 main CI run `41782628330` 全绿。
- 边界：本次未运行 Playwright（任务允许不必强跑），以代码 + 验收脚本 + CI 记录为证据，未做本地截图复验。

证据（侧栏标题“未命名”，未修 / 无法确认）：

- 走查后本项目无相关改动：dsh 依赖版本不变（`package-lock.json` 仍 `@deepseek-ai/dsh-experimental-session-titles-bundle` 0.2.1-alpha.5），`git log b8458d44..HEAD --grep="title|标题|session-title"` 为空；“未命名”是官方 dsh 历史会话无存储标题时的本地化兜底（官方包 `@deepseek-ai/dsh-client-ui-workspace/README.zh.md:32`“未保存标题的历史会话显示本地化名称「未命名 / Untitled」”），标题生成属官方 session-titles 插件 + 模型，不是本项目代码。
- 边界：无法在只读条件下复现“偶发”概率，也无法确认生产是否启用 session-titles 插件；该项只能判“本项目未修”。

### 条目 23：GET /api/experimental-inspector/bootstrap 返回 405

**结论：无法确认。**（该路径不是 MetaOntoOS 路由；仓库无对应修复；只读条件下无法复现 405）

证据：

- 全仓源码（`backend/`、`frontend/`、`integrations/dsh-workbench/src/`）没有 `/api/experimental-inspector/bootstrap` 的路由、代理或补丁；仅把官方 inspector bundle 列入可配置白名单：`integrations/dsh-workbench/src/personal-runtime-policy.mjs:27`（`@deepseek-ai/dsh-experimental-inspector-profile`，:36 另见 plugin-market 等 bundle）。
- 该 bootstrap 路由由官方插件注册：安装包 `integrations/dsh-workbench/node_modules/@deepseek-ai/dsh-experimental-inspector/lib/types/shared/web.d.ts:4`（`INSPECTOR_BOOTSTRAP_PATH = "/api/experimental-inspector/bootstrap"`，GET）；平台启动补丁仅禁用官方 webserver 并插入 workbench（`integrations/dsh-workbench/src/dsh-runtime-patch.mjs:8-13`），未启用/未改动该插件。
- 走查后无相关改动：`git log b8458d44..HEAD --grep="inspector"` 为空；dsh 版本保持 `0.2.1-alpha.5`（`integrations/dsh-workbench/package.json:55`）。
- 边界：未启动服务、未跑浏览器，无法复现 405 或确认根因（属官方 inspector 插件与当前部署 profile 的启用组合；若生产未启用该插件，则该请求不应出现；若出现，405 来自上游/部署层，不在本项目代码内）。**故不能给“已修复/未修复”的代码结论，列为无法确认。**

## 2. 无法确认项汇总

| 条目 | 无法确认内容 | 需要的验证条件 |
| --- | --- | --- |
| 23 | 405 是否仍在、根因在官方插件还是部署 profile | 启动运行实例 + 登录管理员 + 浏览器网络面板复现（受只读约束未做） |
| 19（部分） | 生产实际数字员工数量是否仍为 0 | 需读生产数据库或运行实例的 `/api/ai/resources?kind=employee`（只读库外不可查） |
| 20 | 思考区英文推理是否已由 CoT 翻译插件/模型配置改善 | 需真实模型会话 + 个人 cfg 配置 |
| 22（部分） | 会话标题“偶发未命名”的概率与生产插件启用状态 | 需浏览器长会话重复验证 |
| 8 | 5 分钟 / 96 万 token 与 shell 退化的当前表现 | 需真实模型会话与 token 计量；项目代码只能证明未改 |

## 3. 复现命令与输出摘要

```bash
# 走查后是否改过（核心判据）
git diff --stat b8458d44 HEAD -- \
  integrations/dsh-workbench/src/recognition-native.mjs \
  integrations/dsh-workbench/src/ai-api-host.mjs \
  frontend/packages/workbench/src/features/ai/runs/RunWorkspace.tsx \
  frontend/packages/workbench/src/contracts/metaontoos-agent.json \
  integrations/dsh-workbench/src/account-auth-host.mjs \
  frontend/packages/workbench/src/features/ai/AiHubPage.tsx \
  frontend/packages/workbench/src/features/ontology/kernel/model-workspace.css
# → 仅 AiHubPage.tsx / model-workspace.css 等 12 个文件变化（见 §0.1）

# 单元测试
node --test integrations/dsh-workbench/test/recognition-binding-client.test.mjs \
  integrations/dsh-workbench/test/recognition-binding-host.test.mjs \
  integrations/dsh-workbench/test/recognition-navigation.test.mjs \
  integrations/dsh-workbench/test/recognition-security.test.mjs \
  integrations/dsh-workbench/test/ai-api-host.test.mjs
# → tests 35 / pass 35 / fail 0
```

AI 宿主代理 probe（内存内 `createAiApiHandler`，未监听外部端口）输出：

```text
/runs?limit=30 -> 400 {"message":"请求路径无效。"}
/runs -> 404 {"message":"本体接口不存在。"}
/resources?kind=employee -> 200 {}
/employees -> 404
```

## 4. 证据局限

1. 未启动/连接固定实例（3103/3104）与生产环境，所有结论基于当前 main 源码、契约、测试与内存内行为；不覆盖生产私有配置（身份、模型、插件启用）差异。
2. 浏览器验收（Playwright）只读审阅未执行；条目 22 的“已修”依据是代码 + 验收脚本断言 + CI 全绿记录，不是本次本地截图。
3. 条目 8/9/10/20 的行为归因受模型与 Agent 配置影响，本报告只判断“项目代码是否改过”，不宣称模型行为已改善。
4. 未读取生产数据库，条目 9/19 的数据态（BOM 行数、数字员工数量）不做结论。
