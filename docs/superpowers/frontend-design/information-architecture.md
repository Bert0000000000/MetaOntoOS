# MetaPlatform 信息架构

## 1. 导航原则

- 全局导航由当前用户、租户、EmployeeProjection、CapabilityCatalog 和 AvailabilityProjection 生成。
- 隐藏菜单不构成授权；每次读取、写入和副作用仍由服务端重新授权。
- 不新增“通用聊天”一级模块。会话、任务、员工、本体和产物在各自权威模块呈现。
- 对象页统一提供摘要、关系、版本/Diff、证据、审计、影响、恢复和允许动作。

## 2. 一级模块地图

| 导航域 | 模块 | 核心入口 |
|---|---|---|
| 我的工作 | 个人中心 | 身份摘要、偏好、我的员工、我的工作、收藏 |
| 我的工作 | 任务与运行中心 | WorkItem、Run/SubRun、Lease、Checkpoint、事件/DLQ |
| 我的工作 | 产物与审批中心 | Artifact、Evidence、ActionPlan、Approval、Decision、Receipt |
| 生产与交付 | 应用中心 | 应用、模板、页面、MCP Apps、插件、市场、安装实例 |
| 生产与交付 | 数字员工中心 | 员工、版本、团队、组装、临时实例、A2A 投影 |
| 语义与能力 | 本体中心 | 域、概念、关系、约束、候选、质量、版本、发布、图投影 |
| 语义与能力 | 技能与能力中心 | Capability、Skill、Schema、依赖、评测、包、消费者 |
| 语义与能力 | MCP 服务中心 | Server、Tool、Resource、Prompt、Auth、Route、兼容测试 |
| 自动化 | Action 与工作流中心 | Action、风险、前后置、补偿、Workflow、Trigger、Execution、编排计划 |
| 数据智能 | 数据与知识中心 | Source、Connection、Asset、Product、Pipeline、Quality、Knowledge、Query、Lineage |
| 数据智能 | 记忆中心 | Policy、Candidate、Review、Item、Scope、Conflict、Revocation、Deletion、Restore |
| 治理 | 组织、身份与权限中心 | 用户、组织、岗位、角色、权限、关系、策略、职责分离、委托、复核 |
| 治理 | 租户与配置中心 | Tenant、配置、Flag、Quota、字典、通知、主题、保留和驻留 |
| 交付运维 | 宿主、环境与部署中心 | Host Contract、Connector、Environment、Cell、Registry、Bundle、Deployment、Drift |
| 交付运维 | 运营、审计与质量中心 | Dashboard、Telemetry、Audit、Case、Incident、Evaluation、Cost、Security、Gate、Backup、Restore、Replay |

## 3. 跨对象导航

所有引用保持对象权威不变：WorkItem 关联 Run；Run 固定 EmployeeVersion、Ontology Digest、Policy、Data watermark、Artifact 和 Evidence；ActionPlan 关联 Approval；实际副作用只关联 ExecutionReceipt；Deployment 关联 Bundle 和 Gate。跨模块页面只显示投影和深链接，不复制状态。

## 4. URL 与面包屑

- 一级路由：`/m01`～`/m15`，具体叶路由在 Interface/Ownership Registry 登记后实现。
- 面包屑显示租户、模块、对象类型、对象名和版本；不可见父对象使用不泄密的占位语义。
- 跨宿主继续入口显示 BusinessSession/WorkItem/Run 身份，不暴露宿主私有思维链或未登记聊天数据。

## 5. 搜索和命令

全局搜索只返回用户已获权的对象摘要，并标注来源模块、租户、版本和可用状态。命令面板只能触发登记 Action；高风险动作进入预检、证据、审批和二次确认流程。
