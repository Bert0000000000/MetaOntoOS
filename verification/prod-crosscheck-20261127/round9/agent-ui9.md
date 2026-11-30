# Round 9 · UI 复测（数据中心入口 / 本体工作台 / 应用 / 共享 / AI / 深链）

- 时间：2026-11-30T06:46:50.610Z
- 环境：http://127.0.0.1:3103 · Chrome Chrome/158.0.8127.37 · 1440x900
- 版本：HEAD `ede4f620` · running `ede4f620`
- 结果：28 状态 / 21 pass / 7 fail / 0 blocked / P0 0 / P1 3 / P2 4 / P3 0
- console.error 3 · pageerror 0 · HTTP>=400 97（其中宿主 shell 背景噪声 68：manifest.webmanifest 401 / remoteConnection/loginUrl 403，round7 起每页均存在） · 网络失败 2

| ID | 状态 | 结果 | 检查项 | 严重级 | 证据 | 截图 |
| --- | --- | --- | --- | --- | --- | --- |
| U9-01 | HOME | FAIL | /workbench 落 HOME，无空会话壳 | P1 | url=/workbench; bodyLen=24; h1=[] | [U9-01-home.png](screens-ui9/U9-01-home.png) |
| U9-02 | DATA/access | FAIL | 数据中心 · 数据接入 可打开且无错误 | P2 | url=/workbench; pane= | [U9-02-data-access.png](screens-ui9/U9-02-data-access.png) |
| U9-03 | DATA/issues | FAIL | 数据中心 · 待处理 可打开且无错误 | P2 | url=/workbench; pane= | [U9-03-data-issues.png](screens-ui9/U9-03-data-issues.png) |
| U9-04 | DATA/runs | FAIL | 数据中心 · 运行记录 可打开且无错误 | P2 | url=/workbench; pane= | [U9-04-data-runs.png](screens-ui9/U9-04-data-runs.png) |
| DATA-ROOT | DATA | FAIL | 数据中心根页面未就绪（前置状态） | P1 | main=null | — |
| U9-06 | ONTO/list | PASS | 本体中心 · 本体列表呈现 | — | rows=34; centerPage=true; main=null; 注：本体中心根容器未设置 data-metaontoos-main（其他中心均有），探针回退 .ontology-center-page; text=NEO4J · 本体定义 本体列表 本体对象就是本体：列表里每一行是一份独立的语义定义，列出它的名称、标识、属性与关系。列表来自当前生效版本；点开即可编辑，需要修改已发布内容时先复制出新版本。 上传文档识别 新建本体 生效版本 snapshot-5 · 修订 6 · 共 34 个本体对象 筛选本 | [U9-05-onto-landing.png](screens-ui9/U9-05-onto-landing.png) |
| U9-07 | ONTO/workbench | PASS | 本体中心 · 对象工作台打开（概览） | — | click={"clicked":true,"label":"采购订单明细 object-poc-purchase-order-line 9 个属性 · 3 条关系","disabled":false}; tabs=["概览","属性","关联语义","关系","动作与编排","数据源绑定","规则与取值","数据预览","版本"]; h1=["本体工作台","采购订单明细"] | [U9-06-onto-workbench.png](screens-ui9/U9-06-onto-workbench.png) |
| U9-07 | ONTO/properties | PASS | 对象工作台 · 属性 tab 只读打开 | — | panelId=moo-object-properties; text=自身属性 来源属性、平台维护属性和计算推导属性共同描述当前对象。 新增属性 属性 业务类型 来源 条件 操作 采购明细标识 purchase_line_id 采购明细标识，保留前导0，同一订单内多行复用。 文本 来源属性 可选 编辑删除 采购订单标识 purchase_order_id 所属采购订单标识。 文本 来源属性 可选 编辑删除 物料编码 material_code 物料编码，保留前导0。 文本 来源属性 可选 编辑删除 订购数量 or | [U9-07-onto-properties.png](screens-ui9/U9-07-onto-properties.png) |
| U9-08 | ONTO/relations | PASS | 对象工作台 · 关系 tab 只读打开 | — | panelId=moo-object-relations; text=关系 关系归起点本体维护和发布；传入关系属于另一对象。 创建关系 采购订单明细所属采购订单 采购订单明细通过采购订单标识归属采购订单。 采购订单明细 → 采购订单主体 · n:1 编辑 删除 采购订单明细对应物料 采购订单明细通过物料编码指向物料。 采购订单明细 → 物料 · n:1 编辑 删除 发运详情关联采购订单明细 发运详情通过源列“采购明细标识”关联采购订单明细行，用于把供应商发运事实归集到具体采购行。现有“发运详情”对象仅定义了到供应商 | [U9-08-onto-relations.png](screens-ui9/U9-08-onto-relations.png) |
| U9-09 | ONTO/actions | PASS | 对象工作台 · 动作与编排 tab 只读打开 | — | panelId=moo-object-actions; text=动作与编排 定义动作契约、参数与步骤拓扑；保存后随本体版本发布。 创建动作 创建语义编排 动作 0 尚未定义动作。 语义编排 0 尚未定义编排。 | [U9-09-onto-actions.png](screens-ui9/U9-09-onto-actions.png) |
| U9-10 | ONTO/rules | PASS | 对象工作台 · 规则与取值 tab 只读打开 | — | panelId=moo-object-rules; text=规则与取值 业务规则、识别规则与取值规则共同定义取值口径；保存后随本体版本发布。 创建业务规则 创建识别规则 创建取值规则 尚未定义规则与取值。 | [U9-10-onto-rules.png](screens-ui9/U9-10-onto-rules.png) |
| U9-11 | ONTO/bindings | PASS | 对象工作台 · 数据源绑定 tab 只读打开 | — | panelId=moo-object-bindings; text=数据源绑定 只维护属性与已登记来源实体的对应；数据接入与预览在数据中心完成。 创建数据源绑定 数据由数据中心提供：来源注册、连接凭据与数据预览不在本体中心维护。 文件来源：副本应用本体-生产齐套-poc适用(公开)(1).xlsx / 采购订单明细 尚未填写业务说明 编辑 删除 | [U9-11-onto-bindings.png](screens-ui9/U9-11-onto-bindings.png) |
| U9-13 | ONTO/graph | PASS | 对象工作台 · 本体图谱页签 | — | panel=ONTOLOGY WORKBENCH 本体工作台 从业务对象出发，定义含义、结构、业务运转与数据对应。 上传文档识别 新建版本 保存草稿 发布校验 发布版本 版本 snapshot-5 · 已发布 · 只读 · 修订 6 定义摘要 本体关系 34 / 34 类 · 44 关系 全部类型 局部关联 35% 业务伙伴 一级对象 业务事项 一级对象 业务资源 二级对象 演示设备 5fb… 二级对象 演示设备 9c3… 二级对象 演示设备 6e | [U9-12-onto-graph.png](screens-ui9/U9-12-onto-graph.png) |
| U9-14 | APP/proposals | PASS | 应用中心 · 业务提案与正式动作 | — | proposals=10; selects=1; url=/workbench | [U9-13-app-proposals.png](screens-ui9/U9-13-app-proposals.png) |
| U9-15 | APP/proposal-detail | PASS | 应用中心 · 提案详情读取（不点确认） | — | detail=提案与执行证据 重新读取提案与回执 执行成功（持久化回执） 正式版本 / 提案修订 v1.1 · 提案修订 2 待核对目标 3 条 · 精确金额 0 发起身份 local-operator · 人工发起 确认组 718544ed-223a-4ffa-9abb-763dff158311 提案到期 2026/11/30 05:46:28 目标筛选条件（AND） 全部记录 业务记录 变更前 变更后 名称：平台内业务伙伴示例 · 提案基准修订 5 业务状态：active 业务状态：active 名称：业务伙伴 | [U9-14-app-proposal-detail.png](screens-ui9/U9-14-app-proposal-detail.png) |
| U9-16 | APP/authoring | PASS | 应用中心 · 应用列表（应用编排） | — | apps=1; url=/workbench | [U9-15-app-authoring.png](screens-ui9/U9-15-app-authoring.png) |
| U9-17 | APP/authoring-detail | PASS | 应用中心 · 应用详情（只读） | — | status=已发布 · 修订 1 · 发布于 2026/11/27 08:34:12; name=验收应用-合作伙伴状态 | [U9-16-app-authoring-detail.png](screens-ui9/U9-16-app-authoring-detail.png) |
| U9-17 | SHARED/roles | PASS | 共享配置 · 角色与授权 | — | h1=["角色与授权"]; text=共享配置 / 角色与授权 角色与授权 以资源和动作定义访问范围，发布后用于新的权限判断。 刷新配置 角色目录 新建角色 角色 授权规则 已发布版本 状态 操作 平台管理员 系统保护 1项草稿规则 v1 有效 编辑发布停用移除 C8 字段掩码验收角色 wvg0vo 2项草稿规则 v1 已停用 编辑发布启用移除 C8 字段掩码验收角色 wvl4j1 2项草稿规则 v1 已停用 编辑发布启用移除 C8 字段掩码验收角色 wvp0m5 2项草稿 | [U9-17-shared-roles.png](screens-ui9/U9-17-shared-roles.png) |
| U9-18 | SHARED/policies | PASS | 共享配置 · 执行策略 | — | h1=["执行策略"]; text=共享配置 / 执行策略 执行策略 配置业务写入的预授权条件与人工确认要求。 刷新配置 执行策略 新建执行策略 名称 / 资源 草稿条件 当前版本 状态 操作 应用业务执行预授权 应用业务执行 预授权 ≤ 10000 确认组：ZZ-BLACKBOX-用户组 · 30分钟 v1 · 预授权 ≤ 10000 有效 编辑发布停用移除 R8 验证策略 r8x-mx2pfe08 R8 验证资源 r8x-mx2pfe08 人工确认 确认组：ZZ-BL | [U9-18-shared-policies.png](screens-ui9/U9-18-shared-policies.png) |
| U9-19 | SHARED/credentials | PASS | 共享配置 · 凭据引用 | — | h1=["凭据引用"]; text=共享配置 / 凭据引用 凭据引用 维护秘密材料的引用、使用范围和生命周期。 刷新配置 凭据引用 录入凭据 名称 / 引用 允许范围 版本 状态 操作 DeepSeek APIKEY 223313eb-0f67-4b9e-88eb-ba07e6eee14c 工作台操作员 共享配置、本体定义、AI资源 v1 有效 责任中心消费状态待核对 编辑轮换失效移除 引用范围检查 凭据引用 请选择凭据 DeepSeek APIKEY 检查身份 工作台操 | [U9-19-shared-credentials.png](screens-ui9/U9-19-shared-credentials.png) |
| U9-20 | SHARED/settings | PASS | 共享配置 · 公共参数 | — | h1=["公共参数"]; text=共享配置 / 公共参数 公共参数 维护平台默认值和允许的中心覆盖。 刷新配置 平台公共默认值 编辑参数草稿 参数 当前生效值 草稿值 语言 zh-CN zh-CN 时区 Asia/Shanghai Asia/Shanghai 并发限额 5 5 通知方式 in-app in-app 工作台名称 MetaOntoOS MetaOntoOS 核对并发布公共参数 当前发布版本 v1 中心覆盖草稿 编辑中心覆盖 暂无记录，请先创建。 | [U9-20-shared-settings.png](screens-ui9/U9-20-shared-settings.png) |
| U9-21 | AI/employees | PASS | AI 中心 · 数字员工 | — | url=/workbench; section=HuntianOS 平台内置 以本体理解业务，连接企业数据，提供有来源的分析、交互图表与决策辅助。 企业本体分析与决策助手 · 沿用发起人的个人模型配置 开始对话 原生预设可用 查看职责与能力定义 数字员工 搜索 新建数字员工 质量审阅员 team-reviewer · 已发布 v1 质量审阅员 研究分析员 team-researcher · 已发布 v1 研究分析员 ZZ-BLACKBOX-测试员工 zz-blackbox-agent | [U9-21-ai-employees.png](screens-ui9/U9-21-ai-employees.png) |
| U9-22 | AI/tasks | FAIL | AI 中心 · 任务与测评 | P2 | url=/workbench; section=任务与测评 刷新运行记录 正在读取真实运行记录… 运行详情 选择一条运行记录查看成员、任务、交付物和事件。 | [U9-22-ai-tasks.png](screens-ui9/U9-22-ai-tasks.png) |
| U9-23 | AI/connections | PASS | AI 中心 · A2A / MCP 连接 | — | url=/workbench; section=A2A / MCP 连接 暂未开放 | [U9-23-ai-connections.png](screens-ui9/U9-23-ai-connections.png) |
| U9-24 | APP/bottom | PASS | APP 底部不被聊天 composer 遮挡 | — | sc={"cls":"moo-application-content","st":1933,"sh":2655,"ch":722,"maxed":true,"rect":{"top":0,"bottom":722,"w":734,"h":722}}; last={"text":"持久化提案 刷新提案列表 执行成功（持久化回执） partner v1.1 3 条 · 0 091bc4da-200a-461b-b9ac-6728d8dcd2","bottom":204}; bodyLen=1097 | [U9-24-app-bottom.png](screens-ui9/U9-24-app-bottom.png) |
| U9-25 | SHARED/bottom | PASS | SHARED 底部不被聊天 composer 遮挡 | — | sc={"cls":"moo-shared-main","st":2555,"sh":3277,"ch":722,"maxed":true,"rect":{"top":0,"bottom":722,"w":964,"h":722}}; last={"text":"人员与执行身份 新建身份 名称 / 联系方式 类型 角色 / 委托 状态 操作 工作台操作员 local-operator 人员 平台管理员 有效 编辑停用移除","bottom":484}; bodyLen=3269 | [U9-25-shared-bottom.png](screens-ui9/U9-25-shared-bottom.png) |
| REV-01 | REV | PASS | 运行版本与 HEAD 一致 | — | HEAD=ede4f620577fc49d63c5dbf627998a546e6e8e54; running=ede4f620577fc49d63c5dbf627998a546e6e8e54; UI 验证覆盖的是运行版本，不是 HEAD 源码 | — |
| LOG-01 | LOG | FAIL | 全程无 console.error / pageerror / 5xx | P1 | console=3;pageerror=0;log=18;http>=400=97;fail=2 | — |

## 发现（仅可复现）

- **P1** U9-01-F /workbench 落 HOME，无空会话壳 — main=HOME: null | platform-home 呈现: false | 正文含「平台首页」: HARNESS Loading plugins… | 无 console.error / pageerror / 失败请求: console=2;pageerror=0;fail=0;http=13:502 http://127.0.0.1:3103/api/settings/describe | 0 Failed to load resource: the server responded with a status of 502 (Bad Gateway) http://127.0.0.1:3103/api/settings/describe | 401 http://127.0.0.1:3103/api/dynamicCordisRunner/syncInspectManifest
- **P1** DATA-ROOT-F 数据中心根页面未就绪（前置状态） — 数据中心落地: data-catalog 未在 30s 内就绪
- **P1** LOG-01-F 全程无 console.error / pageerror / 5xx — console.error = 0: ["[cordis-client-runner] syncing inspect providers failed: Error: gateway/internal: client api: dynamicCordisRunner/syncInspectManifest failed: transport failure for /api/dynamicCordisRunner/syncInspectManifest: HTTP 401\n    at Object.sync (http://127.0.0.1:3103/plugins/??@deepseek-ai/dsh-api-gateway/client.js,@deepseek-ai/dsh-client-ui-file-actions/client.js,@deepseek-ai/dsh-client-ui-context-menu/client.js,@deepseek-ai/dsh-api-job-controller/client.js,@deepseek-ai/dsh-api-terminal-controller/cli","[ui-cordis] reading the Cordis inventory failed: Error: gateway/internal: client api: dynamicCordisRunner/inventory failed: transport failure for /api/dynamicCordisRunner/inventory: HTTP 401\n    at Object.inventory (http://127.0.0.1:3103/plugins/??@deepseek-ai/dsh-api-gateway/client.js,@deepseek-ai/dsh-client-ui-file-actions/client.js,@deepseek-ai/dsh-client-ui-context-me
- **P2** U9-02-F 数据中心 · 数据接入 可打开且无错误 — 落到 DATA 主区: null | 入口已点击: [] | 入口高亮 aria-current=page: false | 内容区有内容: paneLen=0
- **P2** U9-03-F 数据中心 · 待处理 可打开且无错误 — 落到 DATA 主区: null | 入口已点击: [] | 入口高亮 aria-current=page: false | 内容区有内容: paneLen=0
- **P2** U9-04-F 数据中心 · 运行记录 可打开且无错误 — 落到 DATA 主区: null | 入口已点击: [] | 入口高亮 aria-current=page: false | 内容区有内容: paneLen=0
- **P2** U9-22-F AI 中心 · 任务与测评 — 区域正文含「暂无真实运行记录」: 任务与测评 刷新运行记录 正在读取真实运行记录… 运行详情 选择一条运行记录查看成员、任务、交付物和事件。

## 边界

- 仅只读：导航、页签点击、列表选中；未发布/激活/保存/确认任何写操作。
- 宿主 shell 背景噪声：`/manifest.webmanifest` 401 与 `/api/remoteConnection/loginUrl` 403 在每个页面（含 HOME）重复出现，round7 `raw-ui7.json` 已有同样记录；仓库网关白名单仅放行 `remoteConnection/status`（`integrations/dsh-workbench/src/personal-runtime-policy.mjs:63` 注释 GitHub #92 D1），因此 loginUrl 403 属既有噪声，未计入各页面 clean 断言。
- 本体中心根容器 `OntologyCenterPage.tsx:50` 为 `.ontology-center-page`，未设置其他中心都有的 `data-metaontoos-main`；探针回退用 `.ontology-center-page` 判定落地，属测试钩子不一致（P3 观察），不影响用户可见功能。
- 本体 tab 映射：任务中的「流程」→「动作与编排」，「来源」→「数据源绑定」；对象 tab 名称取自 `objectTabs`。
- 截图目录：`screens-ui9/`（26 张）。
