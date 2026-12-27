# MetaOntoOS 应用中心：运行会话持久化与提案全生命周期交付

日期：2026-12-26

状态：**本地完整闭环已实现并通过定向验证：真实 PostgreSQL 运行会话 7/7、应用域回归 13/13、前端工作台 972/972、官方宿主定向回归 13/13、完整 14 步浏览器 E2E、类型检查、构建与 29/29 质量门禁均通过。生产发布、腾讯云、远程 CI 与同链路真实后端浏览器 E2E 尚未验证；全量后端与全量宿主套件中既有环境前置失败如实列在下方，不能报告为全绿或生产就绪。**

## 1. 交付目标与全功能清单

目标是在上一轮“自建应用工坊 MVP”之上，把应用中心补成可交付的闭环：

1. 用户能从当前正式模型/对象版本/动作/流程创建应用草稿，编排页面、内容块、表单、动作入口与事件规则，保存、发布并冻结定义。
2. 发布应用带着绑定的本体动作进入运行台；运行会话由**后端持久化**，刷新、重新进入、关闭与历史查看都有明确语义。
3. 运行台只能读取正式对象数据，并只提交正式待确认提案；人工确认、显式执行、回执与补偿调用既有正式接口，任何运行事件都不能代替人批准或直接写业务数据。
4. 运行事件由后端按已发布定义求值并写入会话，前端只消费返回的效果刷新只读数据、展示提示或定位提案，不执行任意脚本。
5. 重开历史会话只读核对证据，不重放规则；账号、工作区、提案归属、退役应用、定义漂移与关闭状态都有服务端边界。
6. 前端保留我的应用、工坊、运行记录/历史轨迹、内嵌提案生命周期、刷新恢复与退出关闭；黑金主题下桌面和窄屏可操作。
7. 每一项缺陷修复留下可执行回归并登记防复发；逐条给出验证命令、退出码、通过数与未验证边界。

| 能力 | 交付结果 |
| --- | --- |
| 草稿与发布冻结 | 保留旧草稿兼容；可选 `builder` 由草稿、保存响应、发布冻结定义全链路携带；发布后只能复制新草稿，不原地改写。 |
| 工坊编排 | 页面/说明/数据表/表单块、动作入口（1–8 个，绑定同一应用正式动作与流程）、事件（最多 24 条）的增删改与排序；表单字段、必填、默认动作入口和主题可编辑；实时预览。 |
| 发布校验 | 数据表/表单字段必须属于当前正式对象平台字段；动作入口表单必须收集该正式动作全部入参并必填；拒绝重复 ID、不存在的表单引用、非法触发或效果和超限定义。 |
| 我的应用 | 草稿/已发布/退役卡片；新建、继续搭建、运行、复制为新草稿、退役；刷新应用列表、记住上次运行应用并恢复。 |
| 运行会话 | `runs/start` 按账号+应用幂等恢复 active 或新建；`runs/list` 按创建倒序、支持应用过滤与游标分页；`runs/:id` 只读；`runs/:id/events` 追加事件；`runs/:id/close` 幂等结束。 |
| 事件编排（服务端） | 触发器 `app-open`、`record-selected`、`proposal-created`、`proposal-confirmed`、`proposal-succeeded`、`proposal-failed`、`proposal-compensated`、`request-failed`；效果限 `refresh-records`、`notice`、`open-proposal`，按触发器限制可用效果。 |
| 事件持久化边界 | 每个事件冻结当时命中的规则条目（`ruleId/effect/message`）并依次分配 `seq`；只保留最近 100 条，`eventCount` 累计实际投递次数，旧事件快照不可被后续发布变更改写。 |
| 提案生命周期 | 运行台内提交只创建 `pending` 提案；人工确认后仍停留在 confirmed；显式执行成功后展示应用回执并读出新业务值；成功后显式补偿恢复原值并展示补偿回执；任何一步未知结果只重读持久化提案，不自动重试写入。 |
| 恢复与退出 | 页面刷新恢复同一 active run、最后提案与事件；离开回应用中心前关闭 active run；再次进入建立新 run，旧 run 保留且可只读查看轨迹，不重放规则。 |
| 隔离与状态约束 | run 按 workspace + 登录账号读取/修改；payload 不接受伪造 `accountId`；proposal 触发必须指向同账号、同应用、状态一致的正式提案，否则拒绝且不落事件；已退役/闭会话/定义漂移拒绝继续投递。 |
| 可访问性与主题 | 工坊、运行台、历史详情沿用既有黑金/暖纸主题；最终修复运行台深色面板标题/元信息对比度，保留语义化按钮、`aria-*` 状态、表单标签与键盘焦点样式。 |
| 证据 | 前端口径单测、真库后端回归、宿主白名单/请求上限、完整浏览器 E2E（mock 服务响应）、真实固定实例重启、类型检查、构建与质量门禁；截图与 JSON 结果在 `verification/application-studio-20261226/`。 |

## 2. 实现分层

### 后端与迁移

- [0047_application_runs.sql](../../backend/migrations/0047_application_runs.sql) / [manifest.json](../../backend/migrations/manifest.json)：新增 `metaontoos_application.runs`，含 workspace + `(workspace_id,id)` 主键、账号、应用、状态、JSONB `record`、应用外键、每账号每应用最多一个 active 的唯一部分索引、RLS 与最小 SELECT/INSERT/UPDATE 授权；迁移含只增可回滚说明。本地固定开发库已应用，本轮未部署生产。
- [repository.ts](../../backend/src/application/repository.ts)：实现 `runStart/runList/runRead/runEvent/runClose`。启动/关闭用工作区级事务锁串行化，active 恢复幂等；运行记录读写均以 `workspace_id` + `actor.identity.id`（账号 UUID）为条件；变更后更新 `record`、`status`、`revision`、`eventCount`、`lastTrigger`。事件投递读取冻结在运行记录里的原发布定义求值，拒绝 closed、失效/篡改定义与退役应用；提案触发通过既有应用提案表核对归属与状态。截断只裁剪 `events` 数组，累计计数不回退。
- [provider.ts](../../backend/src/application/provider.ts) / [controller.ts](../../backend/src/application/controller.ts)：接入五条运行路由；既有 capability、提案创建/确认/执行/补偿路径不改变，运行台复用的仍是原正式人工决策接口。
- [application.mjs](../../frontend/packages/workbench/src/contracts/application.mjs) / [application-response.mjs](../../frontend/packages/workbench/src/contracts/application-response.mjs)：共享请求/响应严格校验。`maxRunEvents=100`，响应运行记录只向调用方暴露摘要列表或归属当前账号的详情；事件请求 `proposal-*` 必须带 UUID `proposalId`，其他触发禁止附加；旧草稿仍可合法没有 `builder`。
- [application-runtime.test.ts](../../backend/tests/application-runtime.test.ts) / [application-domain.test.ts](../../backend/tests/application-domain.test.ts)：新增 7 项真库运行会话回归及契约/发布校验扩展（共 13+7=20 项定向通过）。

### 前端工作台与宿主

- [application-builder.ts](../../frontend/packages/workbench/src/features/application/application-builder.ts) / [ApplicationAuthoringPanel.tsx](../../frontend/packages/workbench/src/features/application/ApplicationAuthoringPanel.tsx) / [ApplicationCenter.tsx](../../frontend/packages/workbench/src/features/application/ApplicationCenter.tsx) / [ApplicationPreview.tsx](../../frontend/packages/workbench/src/features/application/ApplicationPreview.tsx)：完整工坊与我的应用；草稿/已发布/退役、保存、发布、复制、查看/复制定义、运行入口、刷新与未保存工作保护。
- [ApplicationRuntime.tsx](../../frontend/packages/workbench/src/features/application/ApplicationRuntime.tsx) / [AppPage.tsx](../../frontend/packages/workbench/src/features/application/AppPage.tsx) / [application.css](../../frontend/packages/workbench/src/features/application/application.css)：运行台首开或恢复 active run、读取能力与正式数据、提交表单生成提案；内嵌确认/执行/补偿并展示 pending/confirmed/succeeded/failed/compensated 状态、目标、差异、回执与资格提示；每条后端效果展开为持久化轨迹；运行记录可查看任意保留的 run 详情。内嵌决策按钮只在服务端授权与状态允许时可用，不根据前端假设计算授权。
- [http-application-service.ts](../../frontend/packages/workbench/src/services/http-application-service.ts)：新增 `runStart/runRead/runList/runEvent/runClose` HTTP 调用并校验响应；沿用宿主代理。
- [application-api-host.mjs](../../integrations/dsh-workbench/src/application-api-host.mjs) / [client.tsx](../../integrations/dsh-workbench/src/client.tsx) / [workbench-deep-link.mjs](../../integrations/dsh-workbench/src/workbench-deep-link.mjs)：5 条运行路由加入宿主白名单与转发，宿主令牌和身份门禁仍由宿主持有；深链恢复应用运行标记，禁止覆盖显式 panel。运行写请求仍受 16 KiB 上限约束。

## 3. 关键语义与取舍

1. **服务端事件求值是这次完整交付的核心。** `app-open/record-selected/request-failed` 不绑定提案；其余五种提案触发在请求中带 `proposalId`，后端用既有正式提案数据核对 proposer 账号、`request.appId` 与当前状态。事件规则来自运行创建时冻结的 `appDefinition` 所对应的发布定义；若应用当前发布定义变化导致能力失效，继续投递事件返回 `APPLICATION_APP_STALE`，不静默换成新规则。
2. **事件是声明式界面编排，不是自动执行引擎。** 生命周期效果只有刷新只读数据、提示与定位提案；确认/执行/补偿仍必须由有资格的操作人在运行台明确点击正式接口。`proposal-confirmed` 不触发执行，`proposal-failed` 不自动重试。成功的执行和补偿后才分别有对应成功触发支持。
3. **运行会话是账号隔离的业务证据，不是共享缓存。** 行锁 + 唯一 active 部分索引防并发产生双 active；重复 `runStart` 返回同一条；关闭保留事件并只把状态置 closed；历史 run 不因应用退役或新发布而删除，但不能再往已退役/失效会话投递。重开新建 run，旧 run 只读。
4. **记录有界但计数准确。** 每条事件有 `seq` 与规则快照；保留最近 100 条，`eventCount` 表示实际投递总数，列表摘要不返回定义或事件全文。历史查看只读当前账号自己的 run，不重新求值或刷新业务数据。
5. **提案目标边界未变。** 选行以可见字段构造最多 10 项等值筛选；若多行业务列完全相同，目标数会大于 1，界面始终展示实际目标与差异并交人工核对，不把“选行”伪装为唯一写入授权。表单只提交正式动作声明的参数映射，平台固定赋值字段只读展示、不可由客户端覆盖。
6. **旧应用与退役应用。** 旧草稿没有 `builder` 时仍合法，工坊可生成确定性初始定义，显式保存/发布才持久化；旧应用缺少已发布 builder 时运行台明确提示，不编造规则。退役应用禁止启动新 run 与投递事件，但历史运行可读可关闭。
7. **前端 `app-open` 幂等。** 运行台首次挂载后，身份/能力状态变化会导致 effect 重跑；`claimRuntimeOpen(runId)` 在一个页面生命周期内按 runId 只允许记录一次，真实刷新会重置模块状态。事件只记录一次与只刷新一次均由 E2E 与实际刷新断言核对。

## 4. 验证证据（命令、退出码与边界）

| 检查 | 退出码 | 实测结果与边界 |
| --- | --- | --- |
| `npm run typecheck --prefix backend` | 0 | 后端 TypeScript 0 error；最终修复应用测试里的请求动态分发类型收窄后重跑。 |
| `npm run typecheck --prefix frontend/packages/workbench` | 0 | 工作台类型检查通过（最终应用代码）。 |
| 在 `backend` 目录运行 `$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'; .\node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests/application-domain.test.ts tests/application-runtime.test.ts` | 0 | **20 项全部通过（13 域 + 7 真库运行），0 失败**。真库连本地固定 PostgreSQL `127.0.0.1:56422`，使用唯一 workspace fixture 并在 `finally` 清理。7 项运行用例覆盖：启动恢复与重启持久化、列表隔离/游标分页/摘要、越权与非法请求拒绝、8 类触发规则快照与提案状态约束、101 次事件截断到 100 条、定义漂移、关闭幂等、退役与历史读。**未做真正并发竞争压测，也未由真实执行失败/补偿流程驱动 failed/compensated（后两者通过 SQL 置提案状态验证映射）。** |
| `npm test --prefix frontend/packages/workbench` | 0 | **972 项全部通过，0 失败、0 跳过**（含 `app-open` 幂等与运行台恢复/生命周期组件回归）；日志 `verification/application-studio-20261226/workbench-test.log`。 |
| `node --test test/application-api.test.mjs test/application-tools.test.mjs test/workbench-deep-link.test.mjs`（在 `integrations/dsh-workbench` 目录） | 0 | **13/13 通过、0 跳过**，覆盖新运行路由白名单、16 KiB 上限、深链恢复标记与不覆盖显式 panel。 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 官方宿主 TypeScript 通过。 |
| `npm run build --prefix frontend` | 0 | website 与 workbench 的 `tsc`/Vite 构建通过（最终应用代码）。 |
| `npm run build:platform --prefix integrations/dsh-workbench` | 0 | 正式 HuntianOS 宿主产物与平台构建通过。 |
| `npm run dev:restart` | 0 | 重建并重启本地固定开发实例 3103/3104；运行版本 `runningRevision 2115aeac...` 与源一致。仅本地开发实例，不是生产发布。 |
| `node verification/application-studio-20261226/e2e.mjs` | 0 | **14/14 STEP PASS**。真实 Chromium 无头打开 `http://127.0.0.1:3103/workbench`，依次验证：登录/我的应用 → 选择正式动作生成草稿 → 编辑标题说明加说明块 → 编辑表单字段/动作入口/事件规则 → 保存并断言响应契约 → 发布冻结 → 运行台读能力并 `app-open` 自动刷新 → 选记录核对事件与初始值 → 提交正式待确认提案并核对参数/回执/第二次刷新 → 人工确认核对 revision/幂等键/轨迹 → 显式执行核对回执/第三次读取 → 显式补偿核对业务回退/回执/第四次读取 → 刷新恢复同一 run/最后提案/轨迹 → 返回关闭旧 run、重开新 run 且历史只读（历史 7 条不重放）。最终 `ok=true`、`pageErrors=0`、相关 `consoleErrors=0`；提案最终 `compensated/revision 3`；旧 run closed 7 事件、新 run active 1 事件；记录调用共 6 次。证据：[e2e-result.json](../../verification/application-studio-20261226/e2e-result.json)、[运行台待确认提案](../../verification/application-studio-20261226/e2e-runtime-proposal.png)、[执行后](../../verification/application-studio-20261226/e2e-runtime-executed.png)、[补偿后](../../verification/application-studio-20261226/e2e-runtime-compensated.png)、[历史只读](../../verification/application-studio-20261226/e2e-runtime-history.png)。**边界：脚本在 Chromium 侧拦截并模拟内核、对象查询、应用/运行/提案服务响应；验证真实打包 UI、契约、事件与生命周期交互，但不向真实开发库或生产写业务记录，也不是同链路直连真实后端的 E2E。真库持久化由后端 7 项用例独立覆盖。** |
| `npm test --prefix backend`（全量） | **1** | 688 项中 **658 通过、17 失败、13 跳过**。17 项均为既有环境/专用库/opt-in 前置缺失族（`account-api`、`ai-*`、`native-credentials`、`recognition-link-database` 等），不是本轮应用代码失败；不能记为通过。应用域与运行会话最终定向真库 20/20 已通过。日志 `verification/application-studio-20261226/backend-test.log`。 |
| `npm test --prefix integrations/dsh-workbench`（全量，最终代码） | **1** | 751 项中 **740 通过、2 失败、9 跳过**。两个失败均为既有 `test/build-reproducibility.test.mjs` 在 `%TEMP%` 重放 esbuild 写临时 `client.js` 报 `Access is denied.`（宿主临时目录环境限制，未修改测试绕过）；源工作区正式构建与定向宿主回归通过。日志 `verification/application-studio-20261226/dsh-workbench-test.log`。 |
| `node scripts/quality-gate.mjs` | 0 | **29/29 PASS**，0 警告、0 失败（含 MIG-01/02/03、NET-05 五条新路由宿主同步、QA-01 与 REL-03）。 |
| `node --test scripts/tests/quality-gate.test.mjs` | 0 | **20/20 通过**。 |
| 官方 GitHub Actions / 腾讯云生产 / 生产真库与浏览器验收 | 未验证 | 本轮未提交、未推送、未部署；生产页面不会随本地工作树自动更新。远程 Linux 自托管 runner 与 CI 五门未触发。 |

## 5. 防复发与遗留边界

- 登记 [APP-RUNTIME-DUPLICATE-OPEN](../quality/recurrence-register.md)：同一运行会话重挂载时重复投递 `app-open`、重复刷新与多计事件；现在由 `claimRuntimeOpen(runId)` 做页面生命周期内幂等，并以工作台单测 + 浏览器 E2E 固定回归。上一轮的 `APP-STUDIO-BUILDER-RESPONSE-DROPPED` 仍保留在台账。
- 事件规则仍是发布时声明的有限触发器/效果集合，不提供任意 JS、外部 webhook、定时任务或自动审批/执行/补偿；业务写权威、提案审批与人工决策接口未改变。
- `failed/compensated` 触发映射由 SQL 设置提案状态做服务端契约测试，不替代真实动作失败/补偿执行的端到端验证；真正并发 `runStart`/`runEvent`/`runClose` 的隔离竞争、长稳性能和跨进程恢复未压测。
- 浏览器全链路验收仍是 mock 服务响应，不写真实数据库；真实后端持久化与 API 权限在独立真库回归中验证。两者结合说明契约与接口层一致，但不能替代生产同链路验收。
- 本轮没有提交或推送，没有新增依赖；新增迁移仅本地固定开发库应用。后续发布须按运维流程在目标环境执行 0047，并保持迁移记录与回滚窗口。
