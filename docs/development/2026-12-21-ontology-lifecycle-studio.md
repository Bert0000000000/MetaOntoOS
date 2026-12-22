# 2026-12-21 本体全生命周期工作室交付记录

## 1. 目标与范围

按用户对本体原型的多轮反馈，将正式平台（非仅原型）的本体中心升级为“本体全生命周期工作室”，并保持既有对象建模工作台与深链兼容：

- 业务领域即本体容器；目录按领域分组，展示容器版本、成员对象类型与共享资产。
- 本体容器使用 `ontology-*` 模型标识，可在同一版本内承载多个对象类型、接口、关系类型和动作类型；普通单类型模型仍保持 ADR 0024 身份锁。
- 本体中心默认进入工作室；带对象、识别、归档或旧页签参数的深链继续落到既有 `OntologyModelWorkspace`。
- 平台首页替换为可交互的本体图谱（`OntologyGraphHome`），直接读取已发布 active 模型总览。
- 修复真实使用中暴露的三类问题：目录摘要 N+1 请求导致 429、跨模型重复对象类型 ID 使首页图谱整体不可用、本体工作室结构图隐藏指向容器外对象类型的关系且窄列标题折行/节点名截断。

本次只改本地工作树与固定本地实例，未提交、未推送、未发布生产。

## 2. 实现内容

### 2.1 后端与契约

- 新增 `backend/src/ontology-kernel/model-identity.ts`：集中定义 `isOntologyContainerModelId` 与 `isCanonicalTypeModel`；`ontology-*` 是本体容器保留命名空间，永远不按 canonical type model 处理。
- `backend/src/ontology-kernel/validation.ts`：仅对非 `ontology-*` 模型继续执行 `TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES`；容器可在保存/发布前从单对象草稿扩展为多对象定义，同时保持关系角色与 `actions.objectId` 的容器成员校验。
- `backend/src/ontology-kernel/public-model-guard.ts`、`publish-baseline.ts`：复用统一身份判断，普通单类型模型的改写/改名/多对象化仍被拒绝，容器不受错误锁定。
- 新增 `backend/tests/ontology-container-models.test.ts`：覆盖单对象容器扩展、同 ID 历史草稿、普通类型模型锁、动作成员校验以及真实命令路径保存/发布等 7 项回归。
- 前端契约与服务新增 `activeModelOverview`：一次只读请求 `/models/active-overview` 获取同一数据修订下全部 active 定义，客户端逐项校验摘要哈希、modelId 唯一性与修订。

### 2.2 前端与官方工作台

- 新增 `frontend/packages/workbench/src/features/ontology/kernel/OntologyLifecycleStudio.tsx` 与 `ontology-lifecycle-studio.css`：领域树、搜索、领域视图、本体容器工作台、结构图、对象类型、共享资产、版本生命周期与发布状态；写入操作仍经既有内核命令、校验、草稿与读回流程。
- `OntologyCenterPage.tsx`：非旧路由默认渲染工作室，旧深链保留原工作台。
- `workspace-state.ts`：新增 `createOntology` 多对象容器草稿与 `discardChanges`，并把 `containerDraft` 身份贯穿新建、编辑、保存与导航。
- `http-ontology-kernel-service.ts`、`model-contract-validation.ts`、`contracts/ontology-kernel.ts`：接入并严格校验 `activeModelOverview`。
- `integrations/dsh-workbench/src/framework/HomePage.tsx` 与 `ontology-graph/`：首页切换为可交互本体图谱，支持新建对话入口、节点/关系探索与详情。
- `integrations/dsh-workbench/src/framework/ontology-orbit-model.ts`：单模型内重复对象类型 ID 继续拒绝；跨 active 模型重复只保留按 modelId 排序的首个定义，后续关系仍解析到保留节点，首页不再整体不可用。
- 工作室真实浏览器修复：目录摘要先一次调用 `activeModelOverview`，仅对带本地草稿或版本不一致的行单读；结构图保留全部 canonical 关系，指向容器外对象类型的关系不伪造节点，改为显示“另有 N 条关系指向本体外的对象类型，未在本图绘制。”；关系编辑器终点选项补充当前已引用的外部类型（标注“本体外”），但不允许把外部类型当作新建关系目标；生命周期卡片改为纵向标题布局，SVG 节点按名称动态定宽，修复标题折行与节点名截断。
- 新增 `frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs`（7 项）及 `integrations/dsh-workbench/test/ontology-graph-home.test.mjs`、`ontology-orbit-model.test.mjs` 回归；宿主与组件测试驱动同步更新。

### 2.3 原型文档

- `docs/prototypes/ontology-modeling-demo.html` 及 `docs/prototypes/verification/ontology-modeling-demo-v4/` 为本次前期原型与截图记录；正式平台实现以上述源码为准，原型数据不进入生产。

## 3. 验证证据（本地，2026-12-21）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run typecheck --prefix backend` | 0 | 通过 |
| `npx tsx --test backend/tests/ontology-container-models.test.ts` | 0 | 7/7 通过 |
| `npm run test:ontology-kernel-platform --prefix backend` | 0 | 181/181 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 通过 |
| `node --test frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs` | 0 | 7/7 通过（含本次新增结构图外部关系、CSS 布局回归） |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 0 | 879/879 通过 |
| `npm run build --prefix integrations/dsh-workbench` | 0 | 宿主客户端与嵌入产物构建通过 |
| `npm run build --prefix frontend` | 0 | website + workbench typecheck 与 Vite 构建通过 |
| `npm run dev:restart` | 0 | 固定本地实例重建并启动；`dev:status` 显示 currentRevision = runningRevision = `27ebf8e622c71c5e937e636d01a1c709f413afa3`，platformRunning/apiRunning 均为 true |
| `node scripts/quality-gate.mjs` | 0 | 29/29 通过 |
| `npm test --prefix integrations/dsh-workbench` | 1 | 687 项：685 通过、1 失败、1 跳过；唯一失败为既有 `test/semantic-api-host.test.mjs:140` 的 `fetch failed / ECONNRESET`，修复前即存在，与本次改动无关 |

真实本地浏览器探针（Playwright，登录真实本地账号，经固定实例）：

- 目录：11 个领域、341 个本体卡片、341 个对象类型、303 条关系、1 个动作；全部摘要就绪，0 个 429；搜索“设备”返回 16 个结果；展开制造领域显示 12 张卡并支持“展开更多”。
- 工作室：制造·设备台账 0001 显示 6 个页签；关系页签可见 1 条 canonical 关系 `制造·领域归属`，终点选项包含 `ot-anchor-mfg（本体外）`；结构图显示节点与“另有 1 条关系指向本体外的对象类型，未在本图绘制。”，无横向溢出，页面错误为空。
- 截图保存在 `integrations/dsh-workbench/.local/studio-probe/`（41–50 号，本地产物，未纳入版本控制）。

## 4. 边界与未验证项

- 以上均为本地固定实例与单元/组件测试结果，状态为“已修复待生产验证”；远端 CI、腾讯生产发布未执行、未验证。
- `npm test --prefix integrations/dsh-workbench` 仍有一条既有宿主测试失败（ECONNRESET），未通过本次改动掩盖或修改断言，需单独排查。
- `npm test --prefix backend` 全量脚本与 `npm run test:db --prefix backend` 真库套件本次未全量执行；已执行后端类型检查、新增容器回归与 `test:ontology-kernel-platform` 套件。
- 未提交、未推送、未改动生产环境或生产数据。

## 5. 2026-12-22 后续修复与最终验证

以下记录为 12-22 的增量结果，**以本节为准**；第 4 节是 12-21 交付时的边界快照。

### 5.1 正式路径与缺陷修复

- **原型退出正式路径**：`OntologyCenterPage` 默认挂载正式 `OntologyLifecycleStudio`（直接走内核命令与 Neo4j 持久化），不再挂载 `OntologyKernelStudio` iframe；原型打开即自动写入演示数据的路径已被切断。原型源码/样式/测试仍保留在 `src/` 作为设计参考，尚未归档清理（审计 C-03）。
- **草稿重开只读（P0-1）**：目录行改为 `await session.open(key)` 打开该版本最新修订，保存使用读回的实际修订；草稿保存后可继续编辑，已发布版本和历史快照保持只读。
- **容器版本身份（P0-2）**：`createVersion`/`copyVersion` 保留 `ontology-*` 容器草稿身份，多对象容器版本首次保存成功，对象 id 不被改写为 modelId。
- **提交结果待恢复（P0-3）**：网络中断或响应丢失时显示“提交结果待恢复”，按钮禁用条件改为只跟随 `snapshot.busy`（不再被 pending 自身锁死）；真实 E2E 中 5 次触发均通过“恢复读回”确认已提交修订，未重复提交。
- **R1–R7 交互修复**：弹窗 Escape/取消监听移到 `document`；接口继承属性、属性、关系、动作新增统一使用 `uniqueKey`，修复中文/删除中间项后的键碰撞；版本标题不再出现 `vv1.x`，版本号输入接受可选 `v` 前缀；待恢复横幅按钮可点击。
- **版本历史分页（C-01）**：`OntologyLifecycleStudio.tsx` 的 `loadVersionHistory` 按服务端 `totalPages` 顺序拉齐所有页（`VERSION_PAGE_LIMIT=25`，每页 20 条，有界：最多 25 页 / 500 条），隐藏 `auto-*` 内部副本后仍保留真实旧版本；超出上限或页数不一致时显示“不完整”告警，不把截断结果当全量。
- **回归测试**：新增 `frontend/packages/workbench/tests/ontology-lifecycle-regressions.test.mjs`（7 项）及 `integrations/dsh-workbench/scripts/test-ontology-full-lifecycle-browser.mjs`（23 步真实浏览器 E2E）。修复前 R2/R4/R7 等可复现失败，修复后 7/7；相关条目已登记到 `docs/quality/recurrence-register.md`。

### 5.2 最终验证证据（本地固定实例）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node --test frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs` | 0 | 11/11 通过（含 C-01 跨页、后页失败、页数上限 3 项） |
| `node --test frontend/packages/workbench/tests/ontology-lifecycle-regressions.test.mjs` | 0 | 7/7 通过 |
| `npm test --prefix frontend/packages/workbench` | 0 | 914/914 通过 |
| `npm run test:ontology-kernel-platform --prefix backend` | 0 | 186/186 通过 |
| `npm run typecheck --prefix backend` | 0 | 通过 |
| `npm run typecheck --prefix frontend/packages/workbench` | 0 | 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 通过 |
| `npm run build --prefix frontend` | 0 | website + workbench typecheck 与 Vite 构建通过 |
| `npm run build --prefix integrations/dsh-workbench` | 0 | 宿主客户端与嵌入产物构建通过 |
| `node scripts/tests/quality-gate.test.mjs` | 0 | 20/20 通过 |
| `node scripts/quality-gate.mjs` | 0 | 29/29 通过，0 警告 0 失败 |
| `npm test --prefix integrations/dsh-workbench` | 1 | 690 项：688 通过、1 失败、1 跳过；唯一失败仍是既有 `test/semantic-api-host.test.mjs:140` 的 `fetch failed / ECONNRESET`，未改断言掩盖 |
| `node integrations/dsh-workbench/scripts/test-ontology-full-lifecycle-browser.mjs`（输出到 `verification/ontology-lifecycle-e2e-20261222/run-final`） | 0 | 23 PASS / 0 FAIL；pageErrors=0、consoleErrors=0、cleanup.ok=true |

真实浏览器 E2E 证据：

- 报告：`verification/ontology-lifecycle-e2e-20261222/final-report.md`、`run-final/report.json`、`run-final/run.log`、`final-console.log`；15 张截图在 `run-final/01-domain-view.png … 15-final-catalog.png`。
- 覆盖：领域目录/搜索、新建隔离本体、对象/属性/接口/关系/动作、保存草稿保真、dirty 保护、校验/发布、发布后不可变、版本历史与历史只读、刷新持久化、草稿重开可编辑、幂等/冲突/未认证负向、API 回滚指针与最终刷新读回。
- 隔离与清理：随机测试本体 `ontology-e2e-mxy1tjsq4nr`；前后工作区节点 38255 → 38255，移除 87 个测试节点与 9 个测试 operation 标记，基线零改写；UI 搜索与 API `listModels` 清理后均返回 0。
- 请求统计：浏览器观测 464 次内核请求（GET 444 / POST 20；200×426、400×1、429×20）；429 集中在两次突发读取历史版本（各 10 次，Retry-After 42–44s），按退避恢复；`maxRequestsInAny60sWindow=157`（观测窗口口径，后端单会话限流仍为 60s/120 次，未放宽）。本轮未发生脚本传输重试。

### 5.3 仍成立的能力边界

- **C-02（未实现，非缺陷修复）**：正式工作室 UI 仍只覆盖“新建/编辑 → 保存草稿 → 校验 → 发布 → 查看历史 → 创建新版本”；没有 UI 侧回滚按钮、删除版本、删除本体、导入/导出、属性值编辑或对象级发布入口。回滚能力只经内核 `activateModel` API 在 E2E 中验证。不能对外宣称“全生命周期完整”。
- 只读权限通过已发布版本/历史快照/`!canWrite` 分支验证；未使用不同权限账号做 UI 级验证。未做双浏览器上下文并发编辑同一草稿的 UI 级测试；API 层过期修订冲突、同 operationId 不同载荷冲突、发布幂等已验证。
- 全站限流（含 `/plugins/*`、`/assets/*` 刷新时若被 429 JSON 替代可能造成 MIME 错误）属于平台侧，本轮未调整；E2E 最终轮未出现该类错误。后端 60s/120 次会话限流仍在，大量版本快照逐条读取时可能触发 429，用户可稍后重试，脚本遵守 Retry-After。
- DSH 运行时版本已升级：固定本地服务已从 `0.2.3-alpha.2` 升级为 `0.3.0-rc.4`，与桌面安装版本一致；详见 5.4 节。该记录保留为 5.2 轮次时的历史边界，不再代表当前状态。
- 本地结果状态为“已修复待生产验证”；远端 CI、腾讯生产发布未执行。工作树改动未提交、未推送。

### 5.4 2026-12-22 后续：DSH 0.3.0-rc.4 固定运行时与 403 收口

- **运行时升级**：固定本地服务由 `0.2.3-alpha.2` 升级并重建为 `metaontoos-personal-dsh:0.3.0-rc.4`；`npm run dev:restart` 退出码 0，`dev:status` 显示 `platformRunning=true`、`apiRunning=true`、`currentRevision=runningRevision=27ebf8e6`。新增 `personal-runtime-model-catalog.mjs`、`profile-migration.mjs` 及对应回归，官方壳 `models/catalog` 等接口已适配。
- **rc.4 `tools.schemas` 移除兼容**：官方 rc.4 会话创建报 `agent.ctx.tools.schemas is not a function`。新增 `host/tool-inventory.mjs` 统一适配旧 `tools.schemas(scope)` 与 rc.4 `tools.visible(scope)`（Map/歧义候选）及 `tools.getAll(scope)`，替换宿主/识别/策略 4 处调用点，并让 `build-personal-runtime.mjs` 打包两份拷贝。`tool-inventory.test.mjs` 4 条通过；真实 rc.4 官方壳 `session/create` 返回 200 `result.ok=true`。
- **403 白名单收口**：在 `personal-runtime-policy.mjs` 中仅增加 `deviceHub/reportBrowserDetails`（只允许自身显示字段）与 `deviceHub/reportRecognition`（只允许 `browser-profile` 字符串证据）两条 self-only 调用；`deviceHub/requestLogout`、`remoteConnection/loginUrl` 等敏感/跨设备操作仍拒绝。`personal-runtime-rc4-compat.test.mjs` 6/6 通过，覆盖精确转发、畸形参数、管理员/非管理员及流隔离。
- **真实官方壳复测**：固定实例 `http://127.0.0.1:3103/workbench`，官方 0.3.0-rc.4 浏览器探针：`session/create`、`models/catalog`、`deviceHub/list`、`deviceHub/reportBrowserDetails`、`deviceHub/reportRecognition`、`remoteConnection/pairingRequests` 等均 HTTP 200；`consoleErrors=0`、`pageErrors=0`。1680×1000 下 `.ols` 1400×822、`.workspace` 1136×758、背景 `rgb(16,16,15)`、前景 `rgb(245,241,232)`、14 个领域、345/345 摘要就绪、352 个对象类型、311 条关系、1 个动作，页面无“正在读取/等待摘要读取”残留。截图 `verification/ontology-lifecycle-e2e-20261222/rc4-live-studio.png`，探针结果：`verification/ontology-lifecycle-e2e-20261222/final-rc4-probe-policy.log`。
- **本轮最终门禁（2026-12-22 12:06 左右）**：`npm run typecheck --prefix integrations/dsh-workbench` 退出码 0；定向宿主回归 33 项中 32 通过、1 跳过、0 失败（含 tool-inventory、rc4 compat/models、profile migration、build-reproducibility、personal-runtime-image）；`npm test --prefix integrations/dsh-workbench` 退出码 1，707 项中 677 通过、2 失败、28 跳过，失败为既有代理测试并发下 `fetch failed / ECONNRESET`（`knowledge-api-host.test.mjs`、`semantic-api-host.test.mjs`），单独复跑 `recognition-proxy.test.mjs` 退出码 0，未修改断言掩盖。`build-reproducibility.test.mjs` 已补断言新工具清单进入 runtime 两份路径，3/3 通过。
- **仍成立边界**：C-02 中未实现的 UI 能力（删除版本/删除本体/导入导出/属性值编辑/对象级发布等）仍属能力缺口，不是本次缺陷；生产发布与远端 CI 未验证。

### 5.5 2026-12-22 本体目录层级视觉对齐 Demo

- **问题**：用户反馈正式本体中心 UI 与 Demo 不一致。对照原型截图确认两者语义层级相同（领域 = 本体容器 → 本体概念 → 对象类型/共享资产），但正式目录把本体概念画成普通圆点行，缺少文件夹容器、概念标识、语义副标题与成员折叠，层级辨识度不足。
- **修复**：`OntologyLifecycleStudio.tsx` 为领域行增加文件夹图标、“领域 = 本体容器”与概念数量；每个本体概念改为独立卡片行，带“本体概念”标识、“语义主体 · 共享资产”、版本号及展开/收起按钮，成员对象类型与共享资产收入同一概念卡内可折叠展示。`ontology-lifecycle-studio.css` 全量改为消费宿主 `--moo-color-*` 主题角色（保留浅色回退值），不再硬编码浅色；保留既有 `data-ols` 测试钩子。
- **回归**：新增 `lifecycle tree marks domain containers and ontology concepts distinctly and collapses concept members` 组件用例，覆盖容器/概念标识、版本与折叠行为；`node --test frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs` 退出码 0（14/14 通过）。该问题登记为 `UI-ONTO-TREE-HIERARCHY`。
- **真实浏览器复核（2026-12-22 13:45）**：固定实例重建并重启后，Playwright 以深色主题 1600×1000 登录并打开“设备运营 → 设备”；7/7 检查通过：领域标签/概念标签正确、成员默认展开、点击收起后成员隐藏且 `aria-expanded=false`、再展开恢复、目录树宽 264px 且工作区铺满剩余宽度、`consoleErrors=[]`、`pageErrors=[]`；页面背景 `rgb(11,11,12)`、前景 `rgb(245,241,232)`、概念卡片为深金棕。截图 `verification/ontology-lifecycle-e2e-20261222/formal-tree-after-dark.png`，探针输出 `formal-tree-after-probe.log`。
- **本轮门禁**：`npm run typecheck --prefix frontend/packages/workbench` exit 0；`npm test --prefix frontend/packages/workbench` exit 0（917/917）；`npm run dev:restart` exit 0；`node scripts/quality-gate.mjs` exit 0（29/29）。本地结果状态仍为“已修复待生产验证”，未提交、未推送。

### 5.6 2026-12-22 本体九页签完整复原与最终验证

- **范围**：正式 `OntologyLifecycleStudio` 在工作区内提供与原型一致的九个页签：本体概览、对象类型、接口、关系类型、动作类型、规则与函数、语义口径、数据源绑定、版本与发布。概览显示真实内核读回的对象/属性/接口/关系/动作/规则/函数/语义/绑定数量。
- **实现**：新增 `ontology-studio-collections.ts`（纯表单/草稿映射层）与 `OntologyStudioCollections.tsx`（九页签交互），把规则（业务规则、身份规则、值规则）、函数、语义口径与数据源字段绑定写入模型原生定义，经真实内核草稿保存、校验、发布与刷新读回；没有把原型 iframe 重新接回正式路径。数据源绑定当前只是可发布的声明性映射（来源系统、数据集/表、主键与字段映射、口径说明），**不执行**实际同步、不访问外部数据源。
- **限流自保护**：修复目录隐藏在 workspace 时仍随每次保存/发布/切换版本全量重读摘要的问题；目录摘要读取触发 429 时不再继续逐行补读剩余行，而是保留“不可用”并提示稍后重试，由用户显式重试恢复。内核 60 秒/120 次每会话限流未放宽。
- **回归测试**：新增 `frontend/packages/workbench/tests/ontology-lifecycle-collections-ui.test.mjs`，3/3 通过：表单校验、九页签写入原生草稿→校验→发布→刷新读回、规则/函数/语义/绑定面板渲染。`ontology-lifecycle-studio.test.mjs` 增至 16/16 通过，含目录 429 遇错即停与重试、历史版本切换不重读隐藏目录两条回归。
- **真实浏览器 E2E**：`integrations/dsh-workbench/scripts/test-ontology-full-lifecycle-browser.mjs` 扩展为 26 项检查，使用随机隔离本体在本地固定实例（登录真实本地账号）操作，结束后在 `finally` 中恢复内核快照。最终第三轮 26 PASS / 0 FAIL，`pageErrors=0`、`consoleErrors=0`；检查范围覆盖九页签表单创建、保存草稿、校验、发布、发布后不可变、历史版本只读、刷新/深链重开、幂等与冲突、API 与 UI 版本切换回滚、负向路径和最终目录读回。报告与 20 张截图在 `verification/ontology-nine-tab-e2e-20261222/full-lifecycle-3/`（本地证据，未提交）。本轮清理前后节点均为 38255，移除 87 个测试节点与 11 条测试 operation；报告记录 335 次浏览器内核请求，200×309、400×1，记录的 429 为 0，任意 60 秒窗口最多 108 次；4 次保存响应待恢复点击“恢复读回”后确认，未重复提交。
- **最终门禁（2026-12-22 16:22，本地重建并重启后的版本）**：

| 命令 | 退出码 | 结果与边界 |
| --- | --- | --- |
| `npm run typecheck --prefix backend` | 0 | 通过 |
| `npm run typecheck --prefix frontend/packages/workbench` | 0 | 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 通过 |
| `npm test --prefix frontend/packages/workbench` | 0 | 922/922 通过（4.26s） |
| `npm run test:ontology-kernel-platform --prefix backend` | 0 | 186/186 通过（15.9s） |
| `npm run build --prefix frontend` | 0 | website + workbench typecheck 与 Vite 构建通过 |
| `npm run build --prefix integrations/dsh-workbench` | 0 | client-only 产物构建成功，599 files，snapshot `de7ae1fe2ba922061ff41cf1ea59eb888b1e5d7c41cfc1123e0a3f675c201ec2` |
| `npm run build:platform --prefix integrations/dsh-workbench` | 0 | 正式平台产物构建通过（client-only 599 files） |
| `npm run dev:restart` | 0 | 固定实例以 `0.3.0-rc.4` 重建运行；`currentRevision=runningRevision=27ebf8e622c71c5e937e636d01a1c709f413afa3`，`platformRunning/apiRunning=true` |
| `node scripts/tests/quality-gate.test.mjs` | 0 | 20/20 通过 |
| `node scripts/quality-gate.mjs` | 0 | 29/29 通过，0 警告 0 失败 |
| `npm test --prefix integrations/dsh-workbench` | 1 | 707 项：678 通过、1 失败、28 跳过；唯一失败仍为既有 `test/semantic-api-host.test.mjs:140` 的 `TypeError [Error]: fetch failed`（`ECONNRESET`），单跑同文件可复现，未修改断言掩盖，**本地未通过、待生产/远端验证** |
| `npm run setup --prefix integrations/dsh-workbench` | 超时中止 | 本地 `npm ci` 长时间无输出被终止，不能算通过；CI 的锁定依赖安装与后续远端门禁未验证 |
| `npm test --prefix backend`、`npm run test:db --prefix backend` | 未执行 | 本轮只运行后端类型检查、受影响内核套件与容器回归；全量后端单测/真库套件及 CI 的 engine、browser、workflow 门禁未在本地完整执行，不能宣称权威 CI 全绿 |

- **最终真实浏览器复测**：重建重启后重跑 `METAONTOOS_E2E_OUTPUT=verification/ontology-nine-tab-e2e-20261222/full-lifecycle-final node integrations/dsh-workbench/scripts/test-ontology-full-lifecycle-browser.mjs`，退出码 0，26 PASS / 0 FAIL，`pageErrors=[]`、`consoleErrors=[]`。报告记录 333 次浏览器内核请求（GET 311 / POST 22），HTTP 200×307、400×1、429×0，任意 60 秒窗口最多 114 次（上限 120），4 次待恢复提交均经点击“恢复读回”确认；清理前移除 87 个测试节点与 11 条 operation，工作区节点数 38255 → 38255，清理后 API 与 UI 均查不到测试本体。证据在 `verification/ontology-nine-tab-e2e-20261222/full-lifecycle-final/report.json`、`run.log` 与 20 张截图（本地证据，未提交）。此前第三轮报告保留为 `full-lifecycle-3/`。
- **术语与回归补强**：全套前端测试发现新增函数页脚使用“整模型版本”，触发既有 `ontology-version-terminology.test.mjs` 的 ADR 0020 术语守卫；按实现修复原则改为“随整个本体版本发布”，未改断言，重跑前端 922/922 通过。九页签专项回归 `ontology-lifecycle-collections-ui.test.mjs` 3/3 通过；`UI-ONTO-NINE-TABS-MISSING`、`UI-ONTO-CATALOG-HIDDEN-REFRESH`、`UI-ONTO-SUMMARY-429-BURST` 已登记 `docs/quality/recurrence-register.md`。本地已有依赖因安装中止损坏的 `.local/node_modules` 链接已恢复，之后不再在本地执行 `setup` 的 `npm ci`。
- **仍成立边界**：第 5.3 节 C-02 中未实现的删除本体/版本、导入导出、属性值编辑、对象级发布、双浏览器并发编辑 UI 验证仍属能力边界；远端 CI 与生产未验证。新增的规则/函数/语义/绑定是本体建模元数据，不等同于业务规则运行时或数据同步任务。
