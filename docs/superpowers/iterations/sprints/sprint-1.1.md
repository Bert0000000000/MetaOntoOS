# SPRINT-1.1：交付租户、组织身份权限、配置和控制面

> 状态：IMPLEMENTATION/TEST/LOCAL_DEPLOYMENT 已完成；等待 VALIDATION 与 EVIDENCE_PACKAGE；机器 Board、Requirement 和 Interface Registry 是精确追踪权威。

## 本次交付快照（2026-09-02）

- 已完成：Sprint-1.1 的服务端 405/授权边界增强与前端状态机联动行为。
- 代码提交：`d21c6ee`
- 验证：`pytest mate-platform-backend/tests/test_sprint_1_1_service.py`（17/17）；`npm test`（10/10）
- 本地部署：`docker-compose -f docker-compose.sprint-1.1.yml up -d`（健康检查通过）

## 质量修复快照（2026-09-07）

- 已修复：迁移 DDL scanner 误报与隔离 wheel probe 修复；并补齐 M01（8）、M12（14）、M13（12）全部注册生命周期集合的服务端路由与前端工作台。
- Fresh tests：migration + wheel 36 passed；service 164 passed；frontend 47 passed；TypeScript typecheck 与 Vite production build 通过。
- 规划与交付校验：release plan、sprint gate、delivery validators 均通过；Docker health 返回 HTTP 200。
- 当前状态仍为等待 `VALIDATION` / `EVIDENCE_PACKAGE`；本快照不宣称 Sprint Done、`DELIVERABLE` 或 GA。

## Outcome

交付租户、组织身份权限、配置和控制面

## Non-goals

不导入旧仓库代码、数据库、进程或历史验收证据。
不把文档、mock、健康检查、单元测试或 NOT_EXERCISED 解释为 Feature Done。
不建立第二套 Runtime、身份、权限、本体或 Artifact 权威。
不允许 AI 输出直接成为发布、审批或副作用事实。
不以一个宿主或拓扑的证据替代另一个。
不把计划覆盖或冻结解释为正式上线。

## Stories

- STORY-1.1-01：32 条 Requirement；唯一 DRI 为对应领域 Lead。
- STORY-1.1-02：56 条 Requirement；唯一 DRI 为对应领域 Lead。
- STORY-1.1-03：48 条 Requirement；唯一 DRI 为对应领域 Lead。

## DRI

- Sprint DRI：cross-functional-delivery-lead；每个 Story 保持唯一责任人。

## Requirements and dependencies

- Requirement 总数：136。
- REQ-M01-USERPROFILE-CREATE, REQ-M01-USERPROFILE-READ, REQ-M01-USERPROFILE-UPDATE, REQ-M01-USERPROFILE-RETIRE, REQ-M01-USERPREFERENCESET-CREATE, REQ-M01-USERPREFERENCESET-READ, REQ-M01-USERPREFERENCESET-UPDATE, REQ-M01-USERPREFERENCESET-RETIRE, REQ-M01-PREFERENCECANDIDATE-CREATE, REQ-M01-PREFERENCECANDIDATE-READ, REQ-M01-PREFERENCECANDIDATE-UPDATE, REQ-M01-PREFERENCECANDIDATE-RETIRE, REQ-M01-USERCONSENTRECORD-CREATE, REQ-M01-USERCONSENTRECORD-READ, REQ-M01-USERCONSENTRECORD-UPDATE, REQ-M01-USERCONSENTRECORD-RETIRE
- REQ-M01-USERCONTEXTPROJECTION-CREATE, REQ-M01-USERCONTEXTPROJECTION-READ, REQ-M01-USERCONTEXTPROJECTION-UPDATE, REQ-M01-USERCONTEXTPROJECTION-RETIRE, REQ-M01-USEREMPLOYEERELATIONSHIP-CREATE, REQ-M01-USEREMPLOYEERELATIONSHIP-READ, REQ-M01-USEREMPLOYEERELATIONSHIP-UPDATE, REQ-M01-USEREMPLOYEERELATIONSHIP-RETIRE, REQ-M01-MYWORKVIEW-CREATE, REQ-M01-MYWORKVIEW-READ, REQ-M01-MYWORKVIEW-UPDATE, REQ-M01-MYWORKVIEW-RETIRE, REQ-M01-SAVEDVIEW-FAVORITE-CREATE, REQ-M01-SAVEDVIEW-FAVORITE-READ, REQ-M01-SAVEDVIEW-FAVORITE-UPDATE, REQ-M01-SAVEDVIEW-FAVORITE-RETIRE
- REQ-M12-HUMANUSER-CREATE, REQ-M12-HUMANUSER-READ, REQ-M12-HUMANUSER-UPDATE, REQ-M12-HUMANUSER-RETIRE, REQ-M12-ORGANIZATIONUNIT-CREATE, REQ-M12-ORGANIZATIONUNIT-READ, REQ-M12-ORGANIZATIONUNIT-UPDATE, REQ-M12-ORGANIZATIONUNIT-RETIRE, REQ-M12-POSITION-GROUP-CREATE, REQ-M12-POSITION-GROUP-READ, REQ-M12-POSITION-GROUP-UPDATE, REQ-M12-POSITION-GROUP-RETIRE, REQ-M12-DYNAMICROLE-CREATE, REQ-M12-DYNAMICROLE-READ, REQ-M12-DYNAMICROLE-UPDATE, REQ-M12-DYNAMICROLE-RETIRE
- REQ-M12-PERMISSIONDEFINITION-CREATE, REQ-M12-PERMISSIONDEFINITION-READ, REQ-M12-PERMISSIONDEFINITION-UPDATE, REQ-M12-PERMISSIONDEFINITION-RETIRE, REQ-M12-PERMISSIONPACKAGE-CREATE, REQ-M12-PERMISSIONPACKAGE-READ, REQ-M12-PERMISSIONPACKAGE-UPDATE, REQ-M12-PERMISSIONPACKAGE-RETIRE, REQ-M12-ROLEASSIGNMENT-CREATE, REQ-M12-ROLEASSIGNMENT-READ, REQ-M12-ROLEASSIGNMENT-UPDATE, REQ-M12-ROLEASSIGNMENT-RETIRE, REQ-M12-RELATIONSHIPTUPLE-CREATE, REQ-M12-RELATIONSHIPTUPLE-READ, REQ-M12-RELATIONSHIPTUPLE-UPDATE, REQ-M12-RELATIONSHIPTUPLE-RETIRE
- REQ-M12-POLICYDEFINITION-VERSION-CREATE, REQ-M12-POLICYDEFINITION-VERSION-READ, REQ-M12-POLICYDEFINITION-VERSION-UPDATE, REQ-M12-POLICYDEFINITION-VERSION-RETIRE, REQ-M12-SODRULE-CREATE, REQ-M12-SODRULE-READ, REQ-M12-SODRULE-UPDATE, REQ-M12-SODRULE-RETIRE, REQ-M12-DELEGATIONGRANT-CREATE, REQ-M12-DELEGATIONGRANT-READ, REQ-M12-DELEGATIONGRANT-UPDATE, REQ-M12-DELEGATIONGRANT-RETIRE, REQ-M12-SERVICEPRINCIPAL-CREATE, REQ-M12-SERVICEPRINCIPAL-READ, REQ-M12-SERVICEPRINCIPAL-UPDATE, REQ-M12-SERVICEPRINCIPAL-RETIRE
- REQ-M12-IDENTITYLINK-SESSION-CREATE, REQ-M12-IDENTITYLINK-SESSION-READ, REQ-M12-IDENTITYLINK-SESSION-UPDATE, REQ-M12-IDENTITYLINK-SESSION-RETIRE, REQ-M12-ACCESSREVIEWCAMPAIGN-CREATE, REQ-M12-ACCESSREVIEWCAMPAIGN-READ, REQ-M12-ACCESSREVIEWCAMPAIGN-UPDATE, REQ-M12-ACCESSREVIEWCAMPAIGN-RETIRE, REQ-M13-TENANT-CREATE, REQ-M13-TENANT-READ, REQ-M13-TENANT-UPDATE, REQ-M13-TENANT-RETIRE, REQ-M13-TENANTDOMAIN-BRAND-CREATE, REQ-M13-TENANTDOMAIN-BRAND-READ, REQ-M13-TENANTDOMAIN-BRAND-UPDATE, REQ-M13-TENANTDOMAIN-BRAND-RETIRE
- REQ-M13-CONFIGSCHEMA-CREATE, REQ-M13-CONFIGSCHEMA-READ, REQ-M13-CONFIGSCHEMA-UPDATE, REQ-M13-CONFIGSCHEMA-RETIRE, REQ-M13-CONFIGVALUE-OVERRIDE-CREATE, REQ-M13-CONFIGVALUE-OVERRIDE-READ, REQ-M13-CONFIGVALUE-OVERRIDE-UPDATE, REQ-M13-CONFIGVALUE-OVERRIDE-RETIRE, REQ-M13-CONFIGRELEASE-CREATE, REQ-M13-CONFIGRELEASE-READ, REQ-M13-CONFIGRELEASE-UPDATE, REQ-M13-CONFIGRELEASE-RETIRE, REQ-M13-FEATUREFLAG-CREATE, REQ-M13-FEATUREFLAG-READ, REQ-M13-FEATUREFLAG-UPDATE, REQ-M13-FEATUREFLAG-RETIRE
- REQ-M13-QUOTA-BUDGET-CREATE, REQ-M13-QUOTA-BUDGET-READ, REQ-M13-QUOTA-BUDGET-UPDATE, REQ-M13-QUOTA-BUDGET-RETIRE, REQ-M13-DICTIONARY-TAXONOMY-CREATE, REQ-M13-DICTIONARY-TAXONOMY-READ, REQ-M13-DICTIONARY-TAXONOMY-UPDATE, REQ-M13-DICTIONARY-TAXONOMY-RETIRE, REQ-M13-NOTIFICATIONTEMPLATE-CREATE, REQ-M13-NOTIFICATIONTEMPLATE-READ, REQ-M13-NOTIFICATIONTEMPLATE-UPDATE, REQ-M13-NOTIFICATIONTEMPLATE-RETIRE, REQ-M13-NOTIFICATIONCHANNEL-WEBHOOK-CREATE, REQ-M13-NOTIFICATIONCHANNEL-WEBHOOK-READ, REQ-M13-NOTIFICATIONCHANNEL-WEBHOOK-UPDATE, REQ-M13-NOTIFICATIONCHANNEL-WEBHOOK-RETIRE
- REQ-M13-THEME-LOCALE-CREATE, REQ-M13-THEME-LOCALE-READ, REQ-M13-THEME-LOCALE-UPDATE, REQ-M13-THEME-LOCALE-RETIRE, REQ-M13-RETENTION-DATARESIDENCYPOLICY-CREATE, REQ-M13-RETENTION-DATARESIDENCYPOLICY-READ, REQ-M13-RETENTION-DATARESIDENCYPOLICY-UPDATE, REQ-M13-RETENTION-DATARESIDENCYPOLICY-RETIRE
- 依赖只指向更早 Sprint 的 Story、Interface、migration 和批准设计，不依赖旧仓库运行态。

## File operations

- Create path:services/m01/；owner=STORY-1.1-01
- Create openapi-path:/api/v1/m01；owner=STORY-1.1-01
- Create frontend-route:/m01；owner=STORY-1.1-01
- Create path:services/m12/；owner=STORY-1.1-02
- Create openapi-path:/api/v1/m12；owner=STORY-1.1-02
- Create frontend-route:/m12；owner=STORY-1.1-02
- Create path:services/m13/；owner=STORY-1.1-03
- Create openapi-path:/api/v1/m13；owner=STORY-1.1-03
- Create frontend-route:/m13；owner=STORY-1.1-03

## Interfaces and surfaces

- IF-REST-M01-LIFECYCLE [REST]；provider=module-M01-service；consumers=module-M01-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M01-WORKBENCH [UI]；provider=module-M01-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。
- IF-REST-M12-LIFECYCLE [REST]；provider=module-M12-service；consumers=module-M12-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M12-WORKBENCH [UI]；provider=module-M12-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。
- IF-REST-M13-LIFECYCLE [REST]；provider=module-M13-service；consumers=module-M13-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M13-WORKBENCH [UI]；provider=module-M13-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。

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

- GATE-1；固定 target、profile/config/policy/schema/artifact Digest、有效期、失效输入和父 Gate。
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

- Goal ID: GOAL-SPRINT-1.1
- Source authority: Requirement Traceability Matrix (acceptance/release/v1/requirements.yaml) and Interface Registry (acceptance/release/v1/interface-registry.yaml); sprint assignment is in acceptance/release/v1/sprint-board.yaml.
- Evidence required: current implementation, contract/integration/E2E, security, audit, observability, recovery, rollback, and Gate evidence bound by immutable Digest references.
- Invalidation triggers: source Requirement or Interface changes, evidence expiry or revocation, candidate/Digest drift, failed recovery or rollback, or a Gate failure.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.

## Workflow current state

- DRI/approval handoff: cross-functional-delivery-lead owns the sprint; approver roles remain product, architecture, security, data, operations, and release.
- Blocked external evidence: 目标环境演示、外部签字、恢复/回退演练、Gate 通过与 GA/生产部署目前仍不可用；当前状态仅可用于交付前置准备。
