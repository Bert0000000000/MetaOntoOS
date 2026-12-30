# DSH 对话直接生成并发布应用（无业务提案）

日期：2026-12-30 · 状态：本地实现与全量门禁验证完成（本地全绿；提交到 `main` 并推送 `origin/main`；未部署、未在生产验证；远程 CI 以实际运行结论为准）

## 1. 目标

让 MetaOntoOS 的 DSH 助手在对话里直接完成「选择已发布的正式对象/动作/流程组合 → 生成应用草稿 → 发布应用 → 返回可打开的应用链接」，不再要求用户先走业务提案。应用生成属于**定义编制**，不写业务事实；生成出的应用在运行台执行正式动作时仍走既有的提案、人工确认、显式执行与补偿边界。

范围边界：
- 助手只能通过新增的生成入口按服务端实时目录生成受控 v1 builder 草稿；不能提交任意 builder，也不能直接调用人类专用的 `apps/save`、`apps/:id/publish`。
- 原有 `metaontoos_propose_action` / `metaontoos_get_proposal` 与业务提案流程保持不变。
- 不改迁移、不改语义内核、不改现有权限模型。

## 2. 实现

### 2.1 共享契约（前端与宿主共用）

- `frontend/packages/workbench/src/contracts/application.mjs`：
  - 新增请求类型 `authoring-catalog`（`objectId` 可选过滤）与 `app-generate`（`objectId/objectVersion/actionId/flowId/name/description/theme/publish`，严格字段白名单）；导出 `APPLICATION_AUTHORING_OPTIONS=24`。
  - 校验版本、主题枚举、名称与描述长度，`publish` 必须是布尔值。
- `frontend/packages/workbench/src/contracts/application-response.mjs`：新增两种响应校验——目录条目 key 唯一且截断标记与条数一致；生成结果必须是合法 v1 builder 应用，状态、revision、publishedVersion 与发布语义一致。
- `frontend/packages/workbench/src/contracts/application.d.mts`：同步声明 `ApplicationAuthoringOption`、`ApplicationAuthoringCatalog`、`ApplicationAuthoringCatalogInput`、`ApplicationGenerateInput` 及重载。

### 2.2 后端

- 新增纯函数模块 `backend/src/application/authoring.ts`：
  - `applicationAuthoringOptions(snapshot, objectId?)` / `applicationAuthoringCatalog(snapshot, modelRef, objectId?)` 只枚举**未删除的正式对象发布版本**中，能够被 `resolveProvider` 真实解析的 `action × flow` 组合（flow 步骤必须包含该 action），最多 24 条并返回 `truncated`；无法解析的组合不进入目录。
  - `applicationDraftFromSelection(snapshot, modelRef, input)` 按既有默认工坊规则生成 v1 应用：单表单（字段仅声明平台属性，正式参数必填）、单任务、概览页（说明/记录表/动作表单）、动作入口与 11 条事件；草稿只包含属性与参数名称，不携带业务数据或参数值。
  - 校验失败保持领域错误码（如 `APPLICATION_VERSION_STALE`、`APPLICATION_PRECONDITION_UNSUPPORTED`）并映射 422；生成入口仍经过权威与应用读/编制权限校验。
- `backend/src/application/repository.ts`：
  - 新增 `authoringCatalog(actor,input)`（只读能力事务）与 `appGenerate(actor,input)`（编制写事务）：同事务内写草稿，`publish !== false` 时复用抽出的 `publishLocked` 完成发布与不可变版本写入，返回 `{ app }`。
  - `appSave` / `appPublish` / `appRetire` / 确认 / 执行 / 补偿继续要求 `invocation === 'human'`（`APPLICATION_HUMAN_REQUIRED` 403）；`appGenerate` 允许 agent 通道，但只能走服务端生成的草稿。
  - 事务准入记录补充 `modelRef`，供目录与草稿固定模型版本。
- `backend/src/application/controller.ts`：新增 `POST /api/application/authoring/catalog` 与 `POST /api/application/apps/generate`；错误文案补充 `APPLICATION_APP_BUILDER_INVALID`、`APPLICATION_APP_FORM_INVALID`、`APPLICATION_APP_NO_FORM_FIELDS`。

### 2.3 宿主（DSH 插件）

- `integrations/dsh-workbench/src/metaontoos-application-host.mjs`：新增两个工具
  - `metaontoos_application_catalog`：读取真实可生成选项。
  - `metaontoos_generate_application`：调用生成/发布接口并返回 `appTarget` 直达链接（按宿主 `entryPath` 生成，平台为 `/workbench?panel=metaontoos-center-APP&app=<id>`）。
- `integrations/dsh-workbench/src/application-api-host.mjs` 与 `integrations/dsh-workbench/src/personal-runtime-broker.mjs`：同步新增两条路由的宿主白名单、请求契约校验与 agent 通道转发；外部应用 API 仍只接受 `human` 通道。
- `integrations/dsh-workbench/src/metaontoos-chart-host.mjs` / `host.mjs`：向应用工具注册传入 `entryPath`。
- `frontend/packages/workbench/src/contracts/metaontoos-agent.json`（及构建出的预设）：新增技能说明与两个工具名，指令明确「生成应用后把链接交给用户；应用内正式动作的执行仍须人工确认」。
- `backend/src/application/*` 相关请求校验/响应契约均在宿主测试中逐字段断言。

## 3. 验证记录

所有命令均在仓库根或注明目录执行；本机 Windows + 本地固定 PostgreSQL。

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 后端类型检查 | `npm run typecheck --prefix backend` | 退出 0 |
| 应用领域单测（含新增 authoring 目录/草稿/失败路径回归） | `cd backend && npx tsx --test --test-concurrency=1 tests/application-domain.test.ts` | 15/15 通过，退出 0 |
| 真实 PostgreSQL 应用多动作/新增生成链路 | `cd backend && $env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'; npx tsx --test --test-concurrency=1 tests/application-multi-action.test.ts` | 6/6 通过，退出 0 |
| 宿主工具定向回归 | `node --test integrations/dsh-workbench/test/application-tools.test.mjs` | 4/4 通过，退出 0 |
| 宿主集成类型检查 | `npm run typecheck --prefix integrations/dsh-workbench` | 退出 0 |
| 宿主定向套件（工具/代理/API 宿主/预设） | `node --test integrations/dsh-workbench/test/application-tools.test.mjs integrations/dsh-workbench/test/application-broker.test.mjs integrations/dsh-workbench/test/application-host.test.mjs integrations/dsh-workbench/test/application-api-host.test.mjs integrations/dsh-workbench/test/metaontoos-agent-preset.test.mjs` | 14/14 通过，退出 0 |
| 前端工作台全量测试 | `node --test frontend/packages/workbench/tests/*.test.mjs` | 992/992 通过，退出 0 |
| 前端构建 | `npm run build --prefix frontend` | 退出 0 |
| 合并质量门禁 | `node scripts/quality-gate.mjs` | 29/29 通过，退出 0（首轮 NET-05 要求宿主测试显式覆盖 `/apps/generate`，已在工具测试补断言后通过） |
| 宿主全量测试 | 将 `TEMP`/`TMP` 指向工作区可写的短临时目录后执行 `node --test integrations/dsh-workbench/test/*.test.mjs` | 退出 0：757 项中 748 通过、9 跳过、0 失败（`build-reproducibility` 的 2 项失败来自 Windows 临时 checkout 写入 `.local/platform/plugin/client.js` 报 `Access is denied`，换可写临时目录后通过） |
| 后端全量单测（`NODE_ENV=test`、`METAONTOOS_ACCEPTANCE_MUTATIONS=true`，指向一次性专用验收库） | `npm test --prefix backend` | 退出 0：718 项中 706 通过、0 失败、12 跳过（运行后已恢复本机固定实例配置并删除临时库） |
| 后端真实数据库全量（设置 `METAONTOOS_ACCEPTANCE_MUTATIONS=true`） | `npm run test:db --prefix backend` | 退出 0：257 项中 253 通过、0 失败、4 跳过（专用验收库环境边界） |
| 宿主构建 | `npm run build --prefix integrations/dsh-workbench` | 退出 0 |

本地全绿的环境说明（不修改测试、断言或 CI 配置）：
- 后端全量单测中 2 项 `native-credentials` 用例会拒绝默认固定库，要求一次性验收库：从 `migration-manifest` 逐条迁移创建一个临时库（`metaontoos_personal_ai_<hex>`），仅将 `runtime-config.json` 与 `migration-admin.json` 的 `databaseUrl` 临时指向该库后运行 `npm test --prefix backend`，结束后恢复两份配置并删除临时库；日志见 `verification/fullgreen-backend-unit.log`。临时脚本与会话备份位于本机 `backend/.local/`（不进入仓库）。
- `test:db` 套件在恢复原配置后单独运行：`verification/fullgreen-backend-db-original.log`。
- 宿主全量套件日志见 `verification/fullgreen-host.log`；`QUALITY_GATE_DATABASE_TEST_HARNESS=1` 的数据库测试夹具自检通过（1 项、0 失败）。

真实 PostgreSQL 新增用例（`application-multi-action.test.ts`）覆盖：
- agent 通道调用目录返回真实可解析选项、按 `objectId` 过滤、非法请求 422；
- agent 通道一次性生成并发布「订单复核快速应用」：published / revision 1 / publishedVersion 1 / 模型版本匹配 / v1 builder / 定义摘要 64 位十六进制、provider 为 `platform-property-update@1`；全程 `proposals` 表数量不变（无业务提案）；
- 生成后的应用可读回、版本历史 `[1,1]`、人工可启动运行且 `appSnapshot` 固定生成的应用；
- `publish:false` 只保留草稿（revision 0、无版本记录、无 publishedVersion）；非法四元组与非法契约不留下应用行；
- agent 仍不能调用人类专用的 `apps/save` 与 `apps/:id/publish`（`APPLICATION_HUMAN_REQUIRED` 403）；确认/执行/补偿的既有边界未改。

尚未验证/未触发：
- 远程 GitHub Actions、生产部署、生产数据库与真实生产 DSH 会话对话链路未验证；宿主工具测试使用 mock fetch 响应验证请求路径、通道头、返回链接与输出，不等同于生产端到端。

## 4. 交付边界

- 本轮改动已提交到 `main` 并推送 `origin/main`；工作区同时包含前序应用中心审计修复，未回退。
- 生成应用只创建应用定义与（可选）发布版本，不生成业务提案、不写业务事实；应用内动作仍由运行台按提案→人工确认→执行→回执链路完成。
- 前端应用中心页面未新增「AI 生成」按钮（本次入口为 DSH 对话工具）；页面已具备的保存/发布仍保持人工操作。
