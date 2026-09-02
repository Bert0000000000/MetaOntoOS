# SPRINT-2.1：交付应用、输出、声明式包和 Skill

> 状态：PLANNED；机器 Board、Requirement 和 Interface Registry 是精确追踪权威。

## Outcome

交付应用、输出、声明式包和 Skill

## Non-goals

不导入旧仓库代码、数据库、进程或历史验收证据。
不把文档、mock、健康检查、单元测试或 NOT_EXERCISED 解释为 Feature Done。
不建立第二套 Runtime、身份、权限、本体或 Artifact 权威。
不允许 AI 输出直接成为发布、审批或副作用事实。
不以一个宿主或拓扑的证据替代另一个。
不把计划覆盖或冻结解释为正式上线。

## Stories

- STORY-2.1-01：48 条 Requirement；唯一 DRI 为对应领域 Lead。
- STORY-2.1-02：36 条 Requirement；唯一 DRI 为对应领域 Lead。
- STORY-2.1-03：1 条 Requirement；唯一 DRI 为对应领域 Lead。
- STORY-2.1-04：1 条 Requirement；唯一 DRI 为对应领域 Lead。

## DRI

- Sprint DRI：cross-functional-delivery-lead；每个 Story 保持唯一责任人。

## Requirements and dependencies

- Requirement 总数：86。
- REQ-M04-APPLICATIONDEFINITION-CREATE, REQ-M04-APPLICATIONDEFINITION-READ, REQ-M04-APPLICATIONDEFINITION-UPDATE, REQ-M04-APPLICATIONDEFINITION-RETIRE, REQ-M04-APPLICATIONVERSION-MANIFEST-CREATE, REQ-M04-APPLICATIONVERSION-MANIFEST-READ, REQ-M04-APPLICATIONVERSION-MANIFEST-UPDATE, REQ-M04-APPLICATIONVERSION-MANIFEST-RETIRE, REQ-M04-APPLICATIONPACKAGE-RELEASE-CREATE, REQ-M04-APPLICATIONPACKAGE-RELEASE-READ, REQ-M04-APPLICATIONPACKAGE-RELEASE-UPDATE, REQ-M04-APPLICATIONPACKAGE-RELEASE-RETIRE, REQ-M04-TEMPLATEDEFINITION-VERSION-CREATE, REQ-M04-TEMPLATEDEFINITION-VERSION-READ, REQ-M04-TEMPLATEDEFINITION-VERSION-UPDATE, REQ-M04-TEMPLATEDEFINITION-VERSION-RETIRE
- REQ-M04-OUTPUTPROFILE-CREATE, REQ-M04-OUTPUTPROFILE-READ, REQ-M04-OUTPUTPROFILE-UPDATE, REQ-M04-OUTPUTPROFILE-RETIRE, REQ-M04-PAGE-FORM-DASHBOARD-CREATE, REQ-M04-PAGE-FORM-DASHBOARD-READ, REQ-M04-PAGE-FORM-DASHBOARD-UPDATE, REQ-M04-PAGE-FORM-DASHBOARD-RETIRE, REQ-M04-MCPAPP-UIEXTENSION-CREATE, REQ-M04-MCPAPP-UIEXTENSION-READ, REQ-M04-MCPAPP-UIEXTENSION-UPDATE, REQ-M04-MCPAPP-UIEXTENSION-RETIRE, REQ-M04-PLUGIN-CONNECTOR-CREATE, REQ-M04-PLUGIN-CONNECTOR-READ, REQ-M04-PLUGIN-CONNECTOR-UPDATE, REQ-M04-PLUGIN-CONNECTOR-RETIRE
- REQ-M04-MARKETPLACEENTRY-CREATE, REQ-M04-MARKETPLACEENTRY-READ, REQ-M04-MARKETPLACEENTRY-UPDATE, REQ-M04-MARKETPLACEENTRY-RETIRE, REQ-M04-APPLICATIONINSTALLPLAN-CREATE, REQ-M04-APPLICATIONINSTALLPLAN-READ, REQ-M04-APPLICATIONINSTALLPLAN-UPDATE, REQ-M04-APPLICATIONINSTALLPLAN-RETIRE, REQ-M04-APPLICATIONINSTANCE-CREATE, REQ-M04-APPLICATIONINSTANCE-READ, REQ-M04-APPLICATIONINSTANCE-UPDATE, REQ-M04-APPLICATIONINSTANCE-RETIRE, REQ-M04-SUBSCRIPTION-REVIEW-CREATE, REQ-M04-SUBSCRIPTION-REVIEW-READ, REQ-M04-SUBSCRIPTION-REVIEW-UPDATE, REQ-M04-SUBSCRIPTION-REVIEW-RETIRE
- REQ-M07-CAPABILITYDEFINITION-CREATE, REQ-M07-CAPABILITYDEFINITION-READ, REQ-M07-CAPABILITYDEFINITION-UPDATE, REQ-M07-CAPABILITYDEFINITION-RETIRE, REQ-M07-SKILLDEFINITION-CREATE, REQ-M07-SKILLDEFINITION-READ, REQ-M07-SKILLDEFINITION-UPDATE, REQ-M07-SKILLDEFINITION-RETIRE, REQ-M07-SKILLVERSION-CREATE, REQ-M07-SKILLVERSION-READ, REQ-M07-SKILLVERSION-UPDATE, REQ-M07-SKILLVERSION-RETIRE, REQ-M07-SKILLINPUT-OUTPUTSCHEMA-CREATE, REQ-M07-SKILLINPUT-OUTPUTSCHEMA-READ, REQ-M07-SKILLINPUT-OUTPUTSCHEMA-UPDATE, REQ-M07-SKILLINPUT-OUTPUTSCHEMA-RETIRE
- REQ-M07-SKILLDEPENDENCYBINDING-CREATE, REQ-M07-SKILLDEPENDENCYBINDING-READ, REQ-M07-SKILLDEPENDENCYBINDING-UPDATE, REQ-M07-SKILLDEPENDENCYBINDING-RETIRE, REQ-M07-SKILLTESTSUITE-CREATE, REQ-M07-SKILLTESTSUITE-READ, REQ-M07-SKILLTESTSUITE-UPDATE, REQ-M07-SKILLTESTSUITE-RETIRE, REQ-M07-SKILLEVALUATIONRUN-CREATE, REQ-M07-SKILLEVALUATIONRUN-READ, REQ-M07-SKILLEVALUATIONRUN-UPDATE, REQ-M07-SKILLEVALUATIONRUN-RETIRE, REQ-M07-SKILLPACKAGE-RELEASE-CREATE, REQ-M07-SKILLPACKAGE-RELEASE-READ, REQ-M07-SKILLPACKAGE-RELEASE-UPDATE, REQ-M07-SKILLPACKAGE-RELEASE-RETIRE
- REQ-M07-SKILLCONSUMERBINDING-CREATE, REQ-M07-SKILLCONSUMERBINDING-READ, REQ-M07-SKILLCONSUMERBINDING-UPDATE, REQ-M07-SKILLCONSUMERBINDING-RETIRE, REQ-X-ARTIFACT_REPRESENTATIONS, REQ-X-DECLARATIVE_PACKAGES
- 依赖只指向更早 Sprint 的 Story、Interface、migration 和批准设计，不依赖旧仓库运行态。

## File operations

- Create path:services/m04/；owner=STORY-2.1-01
- Create openapi-path:/api/v1/m04；owner=STORY-2.1-01
- Create frontend-route:/m04；owner=STORY-2.1-01
- Create path:services/m07/；owner=STORY-2.1-02
- Create openapi-path:/api/v1/m07；owner=STORY-2.1-02
- Create frontend-route:/m07；owner=STORY-2.1-02

## Interfaces and surfaces

- IF-REST-M04-LIFECYCLE [REST]；provider=module-M04-service；consumers=module-M04-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M04-WORKBENCH [UI]；provider=module-M04-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。
- IF-REST-M07-LIFECYCLE [REST]；provider=module-M07-service；consumers=module-M07-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M07-WORKBENCH [UI]；provider=module-M07-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。
- IF-UI-CROSS-EXPERIENCE [UI]；provider=frontend-experience；consumers=authorized users；authorization=tenant and dual-subject policy with failure close。
- IF-REST-CROSS-PACKAGE [REST]；provider=package-control；consumers=release services；authorization=tenant and dual-subject policy with failure close。

## Authorization and separation of duties

- 所有数据绑定 tenant；受保护动作校验 human、employee、OpenFGA、OPA 和服务端数据范围。
- 发布、审批、执行、审计按风险分离；Secret 只保存引用且不进入模型、日志或 Artifact。

## Failing tests

- 先证明未实现路径失败；覆盖跨租户、撤销身份、过期策略、重复消息、回放和并发 Lease 的失败关闭。
- 测试执行真实边界行为，不以文档文本或 mock 存在性代替。

## Implementation

- 按 Adopt → Configure → Extend → Build 实现最小通过变更，并固定接口、制品、策略和数据水位。
- 副作用前重新授权，携带 Run、Lease epoch、幂等键和 Approval；AI 仅产出候选或受约束计划。

## Contract, integration, and E2E

- 每个 Surface 执行 provider/consumer contract、真实依赖集成、业务 E2E、租户安全、审计和可观测验证。
- 用户可见 Story 消费批准设计，覆盖空、加载、错误、降级、响应式、中英文和 WCAG 2.2 AA。

## Fault injection

- 注入依赖超时、NATS 重复乱序、Temporal 重试、策略撤销、Lease 过期、存储失败、网络隔离和恢复中断。

## Recovery

execute documented recovery drill and reconcile evidence
- 恢复后重验授权水位、Digest、事件迁移对账、业务不变量和 RPO/RTO。

## Rollback

restore last compatible immutable package and state
- 数据库只使用 expand/migrate/contract 与已登记 downgrade 或补偿，不执行运行时 DDL。

## Gate inputs

- GATE-2；固定 target、profile/config/policy/schema/artifact Digest、有效期、失效输入和父 Gate。
- NOT_EXERCISED 不计通过；生产类证据只能来自计划指定的真实目标环境。

## Demo and business sign-off

real integrated target-environment demonstration
- 批准角色：product-and-architecture-owner；Decision 绑定同一候选和证据 Digest。

## Done evidence

- 实现、测试、真实业务 E2E、租户安全、审计、可观测、恢复、回退和当前 Gate 全部齐全。
- 文档、代码生成、健康检查、本地演示或单元测试单独存在均不构成 Done。

## Carryover

- 未完成 Requirement 回到 Backlog，记录原因、风险、依赖、目标 Sprint 和批准的 Registry/Board 变更。
- 强制首发范围只能在 PI-1～PI-6 内显式重排，不能变成首发后、可选或永久未执行。

## Delivery goal

- Goal ID: GOAL-SPRINT-2.1
- Source authority: Requirement Traceability Matrix (acceptance/release/v1/requirements.yaml) and Interface Registry (acceptance/release/v1/interface-registry.yaml); sprint assignment is in acceptance/release/v1/sprint-board.yaml.
- Evidence required: current implementation, contract/integration/E2E, security, audit, observability, recovery, rollback, and Gate evidence bound by immutable Digest references.
- Invalidation triggers: source Requirement or Interface changes, evidence expiry or revocation, candidate/Digest drift, failed recovery or rollback, or a Gate failure.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.

## Workflow current state

- DRI/approval handoff: cross-functional-delivery-lead owns the sprint; approver roles remain product, architecture, security, data, operations, and release.
- Blocked external evidence: 目标环境演示、外部签字、恢复/回退演练、Gate 通过与 GA/生产部署目前仍不可用；当前状态仅可用于交付前置准备。
