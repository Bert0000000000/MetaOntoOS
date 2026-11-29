# Round4 全功能浏览器 UI 验收（verify4-ui）

- 时间：2026-11-30 03:55–04:22（Asia/Shanghai）
- 实例：`http://127.0.0.1:3103`，运行版本 `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（restartedAt 2026-11-29T19:54:15Z）
- 账号：工作台操作员 `local-operator`（平台管理员），dev-login 自动种会话
- 方式：Playwright 1.64.1（headless Chromium，1440×950/1000），真实浏览器导航、点击、选择、截图、网络与 console/pageerror 采集
- 证据：`screens-ui4/`（按步骤命名）、`agent-ui.json`（50 条 states 明细）

> 说明：UI-06 的 `source.batchId` 修复在工作树但实例未重启，本报告只反映当前运行构建。写路径未执行的部分统一记为 blocked，不当作产品缺陷。

## 结论摘要

| 指标 | 数量 |
| --- | --- |
| 状态 | 50 |
| 通过 | 35 |
| 失败 | 7 |
| 受阻 | 8 |
| P0 | 0 |
| P1 | 4 |
| P2 | 3 |
| P3 | 2 |

**round3 的 P0（/login 空白）已修复**：登录页完整渲染，错误密码、退出、会话过期均有明确文案。
**仍失败的 P1**：UI-06 业务对象语义错误、UI-04 知识检索契约（含 pageSize）、UI-03 dsh 版本/运行态、F04 深链。

## P1 缺陷

### V4-01 UI-06 未修复：业务对象查询持续 INVALID_SEMANTIC_RESPONSE（P1）

- 复现：登录 → 数据中心 → 业务对象（默认 `local-ontology · snapshot-5 · 当前生效`）→ 对象类型 `partner · 业务伙伴`；或直接等待默认加载。
- 现象：`本体数据响应无效或与请求不一致，请重新读取。 · INVALID_SEMANTIC_RESPONSE。请重新读取以核对当前权限与数据修订。`；数据修订 69、授权修订 316；点击“重新读取”无效；对象记录表为空，无成功数据。
- 期望：按发布版本返回分页对象记录，或给出可操作的权限/修订修复路径。
- 证据：`screens-ui4/BO-partner.png`、`BO-initial.png`、`T-data-业务对象.png`。
- 备注：版本/类型/每页控件本身渲染正常，失败点在数据读取契约。

### V4-02 UI-04 未闭环：知识库子串检索返回“检索结果无效”，请求无 pageSize（P1）

- 复现：AI 中心 → 知识库 → `检索知识库` 输入“设备” → 子串检索。
- 现象：`POST /metaontoos-platform/knowledge-api/search` 返回 200，请求体仅 `{"query":"设备"}`（无 pageSize/limit/offset）；页面提示“知识库返回的检索结果无效。”，结果区为空；当前 4 篇已入库文档、第 1/1 页。
- 期望：返回匹配切片；分页大小由前端显式声明并与后端契约一致。
- 证据：`screens-ui4/KB-substring.png`、`T-ai-知识库.png`。
- 关联：数据中心来源下拉已恢复（“数据中心来源读取失败”未复现），说明 UI-04 的“来源”部分已修，检索部分仍失败。

### V4-03 UI-03 未修复：dsh 功能开关读不到版本/运行态（P1）

- 复现：共享配置 → dsh 功能开关；点击“重新检查”并整页刷新。
- 现象：`版本与更新 待读取`、`平台接口路径不存在`、`实例应用状态 读取失败`；表格全部“待核验/待读回”；已发布版本 v30、实例版本待核验、草稿保留。
- 网络：
  - `GET /metaontoos-platform/dsh-version` → `404 {"code":"NOT_FOUND","message":"平台接口路径不存在。"}`
  - `GET /metaontoos-platform/dsh-runtime` → `409 {"code":"ACCOUNT_CHANGED","message":"账号已切换，请重新加载个人工作台。"}`
- 根因线索：`integrations/dsh-workbench/src/personal-runtime-gateway.mjs:230` 仅转发 `/dsh-runtime`，未提供 `/dsh-version` 路由；同文件 `:95` 对 `x-metaontoos-account-match` 缺失/不匹配返回 409。
- 证据：`screens-ui4/D-dsh-after-reload.png`、`T-shared-dsh 功能开关.png`、`P-shared-dsh.png`。

### V4-04 F04 未修复：深链被重写回 /workbench（P1）

- 复现：登录后直接打开 `/workbench/ontology/model`、`/workbench/data/catalog`，等待 5–10s，再点击侧栏。
- 现象：HTTP 200、无白屏，但只渲染聊天壳 `选择工作区 | HuntianOS | 选择一个工作区开始`，URL 保持深链；点击 workspace 无反应；刷新仍为壳。
- 期望：直达目标中心/模型页，URL 保持，刷新可恢复。
- 根因线索：`personal-runtime-gateway.mjs:247` 把任意 workbench 客户端路由重写为 `/workbench`，丢弃原路径。
- 证据：`screens-ui4/D-_workbench_ontology_model.png`、`D-_workbench_data_catalog.png`、`E-deep-after-ws.png`。

## P2 / P3

| ID | 级别 | 问题 | 证据 |
| --- | --- | --- | --- |
| V4-05 | P2 | 新会话首页“选择工作区/选择一个工作区开始”可见但点击无菜单、无导航，空态与可操作入口不一致 | `P-picker.png`、`E-deep-after-ws.png` |
| V4-06 | P2 | AI 中心内置 HuntianOS 员工“开始对话”禁用，仅显示“当前个人实例无法确认 HuntianOS 预设的平台归属”，无恢复入口 | `P-center-AI 中心.png` |
| V4-07 | P2 | 应用中心 v1.0 直接暴露 `APPLICATION_VERSION_STALE`，v1.1 仅到 `HUMAN_CONFIRMATION_REQUIRED`；round3 的执行策略 403 未复现，技术码未转成业务文案 | `D-app-opt-1.png`、`D-app-opt-2.png`、`APP-state.png` |
| V4-08 | P3 | dsh 页直接显示“平台接口路径不存在”+404，缺少接口名/恢复动作 | `T-shared-dsh 功能开关.png` |
| V4-09 | P3 | 数据目录“查看内容/关联业务对象”未打开详情/关联弹窗（夹具/交互待确认，暂不定性）；UI-05 列渲染本身通过 | `CAT-detail.png`、`CAT-assoc.png` |

## 覆盖矩阵

### 登录与会话（全通过）

- `/login` 表单、错误密码 401 文案、dev-login → `/workbench`、退出 → `/login?reason=signed-out`（“你已退出登录…”）、清 Cookie → `/login?reason=session-expired`（“登录状态已过期…”）、过期时深链同样重定向。
- 设置弹窗（通用设置/模型/插件管理/Agent 预设/远程连接/语言/外观/快捷键/性能与用量）可开。
- 无 pageerror；console 仅 `remoteConnection/loginUrl` 403 与预期 401 资源噪音。

### 首页 / 本体中心

- 首页：会话列表、中心导航、输入区渲染；工作区选择器如 V4-05。
- 本体中心：34 个对象、生效版本 snapshot-5、筛选/上传识别/新建可用。
- 本体工作台六 tab 全部渲染：对象目录、本体图谱（0 类/0 关系空态）、语义与口径（概念/术语/单位/枚举/口径）、动作与编排（动作 0/编排 0）、数据源绑定（空态+“先在数据中心登记来源”）、版本与发布（12 个版本、当前生效 snapshot-5、对比区）。
- 上传文档识别弹窗：格式/大小限制、任务列表（成功、待审核、解析失败样例）渲染。
- 创建对象四步弹窗：可打开，自动保存/草稿箱读回未完成（blocked，见下）。

### 数据中心

| tab | 结果 |
| --- | --- |
| 数据目录 | pass：143 份数据/119 来源/13,614 记录；筛选、搜索、版本切换可见；UI-05 列通过（2 项问题 / 未登记） |
| 数据接入 | pass：上传、HTTP/DB 目标未批准提示、来源列表、检查连接 |
| 业务对象 | **fail**：INVALID_SEMANTIC_RESPONSE，无记录；版本/类型/每页控件正常 |
| 待处理 | pass：需要处理 2 / 已解决 14 / 9 次来源更新失败及原因 |
| 数据运算 | pass：列式快照 5、来源类型/列表、创建快照 |
| 运行记录 | pass：通知收件箱、运行状态筛选、业务关联运行条目 |
| 数据服务 | pass：9 个服务、F5 旧/恢复、调用次数、详情/编辑/停用 |
| 添加数据 | 可见入口，未走完整向导（blocked） |

### 应用中心

- 编排 tab：验收应用-合作伙伴状态（已发布·修订1）、持久化提案 5 条（待人工确认/执行成功/已补偿/已确认待执行）、提案证据区渲染。
- v1.0 / v1.1 选择均可切换并给出不同前置条件（stale / human-confirm）。
- 查询完整匹配结果、生成待确认提案、确认执行：未找到可点击入口/未提交（blocked，避免业务写入）。

### 共享配置

- 成员与身份：人员/角色/状态/操作/新建身份/刷新。
- 角色与授权：角色目录、草稿规则、发布/停用/移除、权限试算。
- 执行策略：策略表 + 试算区（身份/资源/动作/金额/会话分钟/记录归属）；新建策略弹窗字段齐全（名称/资源/执行方式/预授权金额/确认组/有效期/取消/保存草稿与修改）。
- 凭据引用：APIKEY 引用、允许范围、录入/编辑/轮换/失效/移除/检查引用。
- 公共参数：zh-CN、Asia/Shanghai、并发 5、通知方式、工作台名称；编辑草稿/核对发布 v1。
- 品牌与外观：HuntianOS、起始页标题、徽标文案；编辑草稿/核对发布 v2。
- dsh 功能开关：**fail**（V4-03）。
- 变更记录：最近 100 条、策略/角色/配置条目、刷新。

### AI 中心

- 数字员工：列表 + HuntianOS 内置卡片（不可用，V4-06）。
- 知识库：来源下拉已加载资产/数据集；入库表单、已入库文档 4 篇、分页存在；子串检索 **fail**（V4-02）。
- A2A / MCP 连接：暂未开放空态，无报错。
- 任务与测评：空态 + 运行详情提示，无报错。

## 写路径与阻塞（8 条）

1. 本体创建对象：四步弹窗自动化点击未推进（截图同帧），自动保存/草稿箱未验证；发布/保存草稿未执行（共享 canonical 模型）。
2. 本体发布校验/发布：未执行，避免改动全局模型。
3. 数据目录“查看内容/关联业务对象”：未打开详情/弹窗，未写关联。
4. 应用提案生成/确认/执行：未提交，未产生业务写入。
5. 共享配置草稿保存/发布（参数/品牌/策略）：未提交，避免改变发布版本。
6. 知识库入库并切片：未提交，避免无来源测试文档。
7. 业务对象平台记录写入/路径查询：被 V4-01 阻断。
8. 4MiB 发布/保存提示：未构造超限草稿，未触发。

> 这些 blocked 不判定产品缺陷；但“写路径端到端”在本轮**未被证明**，需在有可回滚数据集的轮次补测。

## 与 round3 对比

| 项 | round3 | round4 实测 |
| --- | --- | --- |
| /login 空白 P0 | 失败 | **通过**：完整表单 + 错误密码/退出/过期文案 |
| UI-03 dsh | 失败 | **仍失败**：/dsh-version 404、/dsh-runtime 409 |
| UI-04 知识库 pageSize | 失败 | 来源已修；**检索仍失败且请求无 pageSize** |
| UI-05 数据目录业务关联 | 失败 | **列渲染通过**；详情/关联写路径未验证 |
| UI-06 业务对象 INVALID_SEMANTIC_RESPONSE | 失败 | **仍失败**（运行构建未含修复/未重启） |
| F04 深链 | 失败 | **仍失败**：路由被重写回 /workbench |
| F07 语义对象 0 | 失败 | 业务对象整体错误态覆盖，未单独复现 F07 |
| 应用中心 403 | 失败 | 未复现 403；改为 APPLICATION_VERSION_STALE / HUMAN_CONFIRMATION_REQUIRED |
| 4MiB 提示 | 未验证 | 未触发（blocked） |

## 证据索引

- 登录/会话：`A-login.png`、`A-wrong-password.png`、`A-settings.png`、`A-logout.png`、`A-expired.png`
- 深链/壳：`D-_workbench_ontology_model.png`、`D-_workbench_data_catalog.png`、`E-deep-after-ws.png`、`P-picker.png`
- 中心首屏：`X-*.png`、`P-center-*.png`、`E-home.png`、`E-ontology.png`
- 数据中心：`T-data-*.png`、`P-catalog-loaded.png`、`CAT-detail.png`、`CAT-assoc.png`、`BO-*.png`
- 应用：`T-app-tab-orchestration.png`、`D-app-opt-1.png`、`D-app-opt-2.png`、`APP-state.png`
- 共享：`T-shared-*.png`、`S-policy-tab.png`、`S-policy.png`、`P-shared-dsh.png`、`D-dsh-after-reload.png`
- AI：`T-ai-知识库.png`、`KB-substring.png`、`T-ai-任务与测评.png`、`P-ai-knowledge.png`
- 本体工作台：`O-tab-*.png`、`O-dialog-upload.png`、`O-create-object.png`

## 方法学备注

- 每个状态均由真实浏览器操作触发；pass 至少有截图或网络/DOM 证据。
- 网络失败只记录 xhr/fetch 实际状态；静态资源 200 与页面渲染分别核对。
- “blocked”区别于 fail：入口可达但为避免共享数据写入/不可回滚而未提交。
- 未把旧缓存、测试脚本自身异常当产品缺陷；O-step 截图同帧即按 blocked 处理，未判定产品缺陷。
