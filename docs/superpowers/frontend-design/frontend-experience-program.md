# MetaPlatform 前端体验设计计划

> 状态：PLANNED
>
> 权威边界：本计划消费产品 Requirement、对象状态机、Interface Registry 和授权策略；不创建新的产品对象、权限、业务状态或运行状态权威。

## 1. 目标

前端设计作为 21 个 Sprint 的并行轨道，默认领先对应界面实现一个 Sprint。它把 15 个产品模块、四个业务 MVP、四宿主、三拓扑和首发扩展能力转成可实现、可测试、可降级和可恢复的交互契约。

设计批准只允许界面 Story 进入实现承诺，不代表后端能力、Feature Done、PI Exit 或 GA。

## 2. 输入与输出

固定输入：

- `acceptance/release/v1/requirements.yaml` 中 `frontend_required=true` 的 Requirement；
- `acceptance/release/v1/interface-registry.yaml` 中 UI、REST、MCP、A2A、Event 和 Host Surface；
- Employee Runtime、本体、Artifact、Approval、Decision、Receipt、身份和授权状态机；
- `acceptance/release/v1/sprint-board.yaml` 的 PI/Sprint/Story 顺序。

固定输出：

- IA、角色工作台、页面/Surface、用户旅程和对象状态视图；
- Ant Design 组件契约与 Cytoscape.js 图谱例外；
- 空、加载、错误、降级、恢复、无权、过期和冲突状态；
- 响应式、多语言、键盘、屏幕阅读器、对比度和 reduced-motion 验收；
- `design-traceability.yaml` 中逐 Requirement 的设计文件 Digest 与实现测试引用。

## 3. 轨道节奏

| 设计波次 | 设计目标 | 约束的实现 Sprint |
|---|---|---|
| PI-0 | IA、Design System、角色工作台、质量基线 | Sprint 0.1～1.1 |
| PI-1 | 身份控制、Runtime、Artifact、MVP1 | Sprint 1.1～1.3 |
| PI-2 | 应用、Skill、MCP Apps、四宿主、市场 | Sprint 2.1～2.3 |
| PI-3 | 合同、数据知识、Action、智能编排、插件 | Sprint 3.1～3.3 |
| PI-4 | 本体工厂、动态员工、跨宿主继续 | Sprint 4.1～4.3 |
| PI-5 | 本体运营、记忆、审计、降级与离线预演 | Sprint 5.1～5.3 |
| PI-6 | 离线准入、12 组证据、推广/回退/GA | Sprint 6.1～6.3 |

## 4. 强制用户旅程

- MVP1：订单证据 → 洞察 → ActionPlan → 人工确认 → 可逆执行 → ExecutionReceipt。
- MVP2：PDF/DOCX → 精确证据跨度 → 风险报告 → 法务 DecisionRecord。
- MVP3：材料/对话 → OntologyProposal → SHACL/影响 → 评审 → 发布 → Jena 投影。
- MVP4：变化/漂移 → 维护提案 → 回归 → 审批 → 发布或回滚 → 记忆和恢复。
- Run/SubRun：任务、委托树、Lease、Checkpoint、等待、恢复和跨宿主继续。
- Marketplace：发布者入驻、商品审核、安装授权、计量、升级、撤回和安全事件。
- MCP Apps：沙箱交互、工具审批、宿主能力检测及 JSON/Markdown/HTML/Artifact fallback。
- Disconnected Cell：离线登录、信任/策略过期关闭、治理包导入、冲突、恢复和重连对账。

## 5. 能力五态

| 状态 | 用户语义 | 允许行为 |
|---|---|---|
| AVAILABLE | 能力和依赖可用 | 正常读取和受权动作 |
| READ_ONLY | 写路径不可安全执行 | 查询、导出和准备草稿；不提交副作用 |
| WAITING_RECOVERY | 系统正在恢复或等待依赖 | 查看进度、证据和预计恢复点；不重复提交 |
| ACTIONS_PAUSED | 风险、策略或审批阻断动作 | 查看原因、补充审批或等待策略恢复 |
| UNAVAILABLE | 能力不可用或证据不足 | 失败关闭，提供替代 Surface、支持引用和通知订阅 |

## 6. 批准与变更

每条设计记录必须由 Frontend Design Lead 批准并绑定文件 SHA-256。视觉方案提出新对象、状态、权限或接口时，先走 Requirement/Interface/ADR 变更，再更新设计；不得通过原型静默扩展产品范围。

实现发现设计不可行时，记录设计 Decision、影响 Requirement、消费者和测试；已批准 Digest 变化使对应设计回到待审状态。
