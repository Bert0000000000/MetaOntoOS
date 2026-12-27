# MetaOntoOS 应用中心：自建应用工坊与运行台

日期：2026-12-25

状态：**已实现并完成本地定向验证（前端工作台回归 971/971、应用相关后端单测 13 通过/1 环境跳过、宿主应用契约 6/6、构建与开发实例重启成功、浏览器交互验收 10/10）。生产发布、腾讯云与远程 CI 尚未运行；全量后端和工作台宿主套件中的环境前置失败如实列在下方，不能报告为全绿或生产就绪。**

## 1. 目标与边界

应用中心从“只能维护提案与固定编排表单”升级为可保存、发布、冻结和运行的自建应用工坊。用户从**当前正式模型**中选择一个已发布的线性对象动作与流程，搭建页面、内容块、表单、动作入口和事件规则；已发布应用在运行台读取正式数据、选择记录、提交并形成**待人工确认提案**，随后可定位到业务提案页核对。

本轮明确不做以下事情：

- 不提供任意 JavaScript、服务端脚本、定时任务、任意外部回调或绕过能力校验的执行通道。
- 不把页面按钮直连数据库，也不允许自建应用自动确认、自动执行或跳过审批。写入仍由既有应用服务按 `capability → create proposal → confirm → execute` 完成并留下持久化回执。
- 不允许绑定草稿、临时对象或未发布动作；绑定项固定为正式对象版本、动作 ID 和流程 ID。同一应用可配置多个入口按钮，但它们承载的是该应用绑定的同一个正式动作。
- 不修改数据库结构、迁移、权限模型或生产配置；新增字段是应用草稿的可选 `builder` 扩展，旧草稿和旧响应仍合法。

## 2. 实现

| 层 | 文件 | 改动与约束 |
| --- | --- | --- |
| 契约 | [application.mjs](../../frontend/packages/workbench/src/contracts/application.mjs)、[application.d.mts](../../frontend/packages/workbench/src/contracts/application.d.mts)、[application-response.mjs](../../frontend/packages/workbench/src/contracts/application-response.mjs) | 新增可选 `builder`：`version: 1`、主题（石墨/湖蓝/松石）、1–6 页、每页 1–12 个说明/数据表/表单内容块（总计最多 36）、1–8 个动作入口、最多 24 条事件。事件触发限 `app-open`、`record-selected`、`proposal-created`、`request-failed`；效果按触发场景限 `refresh-records`、`notice`、`open-proposal`，不保存任意脚本或地址。保存请求上限提升为 128 KiB；响应校验与草稿审批比较完整保留 `builder`。 |
| 后端 | [repository.ts](../../backend/src/application/repository.ts)、[provider.ts](../../backend/src/application/provider.ts)、[application-domain.test.ts](../../backend/tests/application-domain.test.ts) | 发布冻结时校验页面/内容块/事件引用，要求数据表和表单只使用当前正式对象的平台字段；每个动作入口引用的表单必须收集该正式动作声明的全部入参并标为必填。校验失败返回稳定业务错误，不落半成品。正式动作/对象指纹和提案服务保持既有权威与锁顺序。 |
| 工坊 | [application-builder.ts](../../frontend/packages/workbench/src/features/application/application-builder.ts)、[ApplicationAuthoringPanel.tsx](../../frontend/packages/workbench/src/features/application/ApplicationAuthoringPanel.tsx)、[ApplicationCenter.tsx](../../frontend/packages/workbench/src/features/application/ApplicationCenter.tsx)、[ApplicationPreview.tsx](../../frontend/packages/workbench/src/features/application/ApplicationPreview.tsx) | “我的应用”提供应用列表、新建、读取、保存草稿、发布、退役、复制为新草稿和打开运行台。三步编辑器（页面与内容 / 动作与表单 / 事件规则）支持切换页面、添加/删除/排序内容块、编辑标题和说明、配置数据表列与分页、选择动作表单、重命名/增删字段、标记必填、新增动作入口和事件规则；右侧实时预览与运行台同构。发布后并排显示冻结状态，不提供原地改写，复制才创建新的草稿。 |
| 运行台 | [ApplicationRuntime.tsx](../../frontend/packages/workbench/src/features/application/ApplicationRuntime.tsx)、[AppPage.tsx](../../frontend/packages/workbench/src/features/application/AppPage.tsx)、[application.css](../../frontend/packages/workbench/src/features/application/application.css) | 发布应用在应用中心内进入独立运行态。进入先读取该应用的能力；声明式事件驱动首次读取、选行刷新/提示、提案生成后的刷新/提示/跳转与请求失败提示，并显示可核对的执行轨迹。数据表读取正式对象版本，分页、行选择与列展示受应用定义控制；表单只渲染该入口表单，入参从 `action.parameters` 的映射字段收集，固定绑定字段只作说明，不作为客户端可篡改参数提交。选择一条记录时以当前行可见字段值构造最多 10 项等值筛选，最终影响范围仍以正式提案的目标/差异核对为准。提交调用正式服务生成 `pending` 提案，显示提案编号、目标条数与导航入口，不直接写业务数据。 |
| 宿主 | [application-api-host.mjs](../../integrations/dsh-workbench/src/application-api-host.mjs) | `app-save` 单独采用与契约一致的 128 KiB 请求上限；既有路由白名单、身份门禁、宿主令牌和 authority 覆写保持不变。 |
| 测试 | [application-studio.test.mjs](../../frontend/packages/workbench/tests/application-studio.test.mjs)、[http-application-service.test.mjs](../../frontend/packages/workbench/tests/http-application-service.test.mjs)、[application-domain.test.ts](../../backend/tests/application-domain.test.ts)、[application-api.test.mjs](../../integrations/dsh-workbench/test/application-api.test.mjs) | 新增/扩展回归覆盖契约边界（重复 ID、非法引用、事件与效果白名单、大小/数量上限）、默认工坊、表单正式入参映射、固定字段不提交、运行时只读/错误/事件处理、HTTP 响应保留 `builder`、发布拒绝缺少正式入参的入口、后端保存/发布往返与宿主大小限制。 |

## 3. 验证证据（命令 + 退出码）

| 检查 | 退出码 | 结果与边界 |
| --- | --- | --- |
| `npm test --prefix frontend/packages/workbench`（仓库根，最终代码重跑） | 0 | **971 项全部通过**，0 失败、0 跳过。 |
| `CI=true; .\node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests/application-domain.test.ts tests/application-lock-order.test.ts tests/application-merged-state.test.ts`（`backend` 目录） | 0 | 14 项中 **13 通过、1 跳过**；跳过项为需要真实 HTTP/broker 或环境前置的锁顺序场景，不计入通过。应用相关新增契约/发布入参校验用例全绿。 |
| `node --test test/application-api.test.mjs test/application-tools.test.mjs`（`integrations/dsh-workbench` 目录） | 0 | **6/6 通过**，0 跳过。 |
| `npm run build --prefix frontend` | 0 | website 与 workbench 的 `tsc --noEmit` 及 Vite 构建成功（本轮最终构建）。 |
| `npm run build:platform --prefix integrations/dsh-workbench` / `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 正式宿主产物构建与类型检查通过（本轮最终检查）。 |
| `npm run dev:restart` | 0 | 重建开发实例产物并重启固定开发后端 3104 与工作台入口 3103；随后真实浏览器打开 3103 登录并验证。仅本地开发实例，不是生产发布。 |
| `node verification/application-studio-20261225/mock-studio-e2e.mjs` | 0 | **10/10 STEP PASS**，`ok=true`、`pageErrors=0`、相关 `consoleErrors=0`。覆盖：登录进入我的应用 → 选择正式动作生成草稿 → 改标题/说明并加说明块 → 改表单字段/动作入口/事件 → 保存并经响应读回 → 发布冻结 → 运行台读取能力并执行 `app-open` 自动刷新 → 选记录触发提交流程与初始值 → 提交并核对正式提案参数/目标回执/提案生成后的刷新与提示 → 打包证据。**边界**：脚本在 Chromium 侧拦截并模拟内核、对象查询和应用服务响应（详见证据 JSON 的 `note`），验证的是真实打包工作台 UI、契约与事件/提案交互；不向固定开发库或生产写入业务记录，不替代真库/生产端到端。证据：[e2e-result.json](../../verification/application-studio-20261225/e2e-result.json) 与 [运行台提案截图](../../verification/application-studio-20261225/e2e-runtime-proposal.png)。 |
| `npm test --prefix backend`（全量，最终代码） | **1** | 686 项：**656 通过、17 失败、13 跳过**。17 项均为环境/专用数据库前置未配置（`account-api`、`ai-api`、`ai-model-calls`、`ai-model`、`ai-session-admission`、`native-credentials`、`recognition-link-database` 的 UUID scope / acceptance DB / disposable workspace opt-in 断言），不是本次应用实现失败；固定开发实例不可用于会清库的验收，未将其记为通过。 |
| `npm test --prefix integrations/dsh-workbench`（全量，最终代码） | **1** | 748 项：**737 通过、2 失败、9 跳过**。两个失败均为既有的 `test/build-reproducibility.test.mjs` 在 `%TEMP%` 重放 esbuild 时写临时 `client.js` 报 `Access is denied.`（宿主临时目录环境限制，重跑仅该两项仍复现）；源工作区正式构建通过，未修改测试来绕开失败。 |
| `node scripts/quality-gate.mjs`（仓库根） | 0 | **29/29 PASS**，0 警告、0 失败（含 REL-03、QA-01）。 |
| 官方 GitHub Actions / 生产发布 / 生产真库验收 | 未验证 | 本轮没有推送，也没有部署到生产；生产页面不会随本地工作树自动更新。CI 使用 Node 24，而本地为 Node 26.14.0；远程 Linux 自托管 runner 上的浏览器矩阵未触发。 |

## 4. 关键运行语义与取舍

1. **发布冻结**：保存草稿只写草稿记录；发布后 `publishedDefinition` 绑定正式对象/动作/流程的当前指纹并冻结工坊定义。之后不能原地修改已发布应用；需要调整时复制为新草稿、重新保存和发布。正式模型变化使已发布能力不可用时，运行台如实显示能力的阻断原因，不降级成假成功。
2. **表单与正式入参**：平台属性映射到正式动作 `execution.assignments` 中的 `parameter` 时，才算“入参”；发布前必须全部收集且必填。固定赋值字段由正式绑定决定，界面只提示，不写入 `parameters`。数值入参当前以文本收集后按既有服务契约校验/转换，布尔入参保持布尔；失败时显示服务返回原因，不清空已填值。
3. **事件是应用内声明式编排**：轨迹记录触发时间、规则与处理结果（例如“已刷新当前数据表”“已显示提示消息”“已打开刚生成的提案”），帮助用户核对。刷新只读正式对象；提示只是界面消息；打开提案仅导航。提案提交成功后刷新得到的是仍为 `pending` 的提案回执；事件绝不触发确认/执行。
4. **选行筛选的精度边界**：运行台以选中行的可见平台字段值构造等值筛选（引用字段跳过，最多 10 项，取分页结果中可见字段）；若数据中有多行这些可见列完全相同，正式服务返回的目标条数可能大于 1，界面在提交回执与提案页都显示实际目标数，要求人工核对差异后再确认。本功能不伪造唯一标识，也不把“选了一行”当作“已锁定唯一目标”的写入授权。
5. **旧应用兼容**：没有持久化 `builder` 的旧草稿/已发布应用仍可按旧契约读取；工坊在正式模型可读时为旧草稿生成确定性的初始页面/表单/事件，只有显式保存/发布才写入新字段。已发布旧应用运行台需要其定义；缺失或不可读时明确提示，不编造定义。
6. **主题与可访问性**：工坊与运行台继承现有黑金/暖纸主题；最终截图对比修正了运行台深色面板中标题与元信息对比度，并保留语义化按钮、表单标签、`aria-*` 状态与键盘焦点样式。浏览器验收包含页面无异常；CSS 对比度目前是截图与定向设计核对，并非全量 axe 自动化报告。

## 5. 防复发与未完成事项

- 已登记 [APP-STUDIO-BUILDER-RESPONSE-DROPPED](../quality/recurrence-register.md)：新增的 `builder` 最初未进入响应投影/草稿审批键，浏览器在发布回读时无法正确校验持久化定义；现在响应与草稿比较完整保留该字段，并由 [http-application-service.test.mjs](../../frontend/packages/workbench/tests/http-application-service.test.mjs)、[application-studio.test.mjs](../../frontend/packages/workbench/tests/application-studio.test.mjs) 与后端 [application-domain.test.ts](../../backend/tests/application-domain.test.ts) 形成前后端回归闭环。
- 未完成：提交与推送、远程 CI 五门（尤其 Linux 真库/浏览器/质量门禁）、腾讯云生产发布与生产页面验收。当前结论仅为“本地已实现并通过上述定向验证，待生产验证”。
- 本功能没有新增迁移、依赖或后端路由；新增纯前端模块、契约扩展和服务端发布校验，提交时应仅在任务分支暂存本记录所列文件，不纳入工作树中他人的改动或验收产物。
