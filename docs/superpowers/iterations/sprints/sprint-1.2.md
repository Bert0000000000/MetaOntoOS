# SPRINT-1.2：交付 Runtime、Lease、Checkpoint、SubRun 和事件可靠性

> 状态：VALIDATING；机器 Board、Requirement 和 Interface Registry 是精确追踪权威。

## Outcome

交付 Runtime、Lease、Checkpoint、SubRun 和事件可靠性

## Non-goals

不导入旧仓库代码、数据库、进程或历史验收证据。
不把文档、mock、健康检查、单元测试或 NOT_EXERCISED 解释为 Feature Done。
不建立第二套 Runtime、身份、权限、本体或 Artifact 权威。
不允许 AI 输出直接成为发布、审批或副作用事实。
不以一个宿主或拓扑的证据替代另一个。
不把计划覆盖或冻结解释为正式上线。

## Stories

- STORY-1.2-01：40 条 Requirement；唯一 DRI 为对应领域 Lead。

## DRI

- Sprint DRI：cross-functional-delivery-lead；每个 Story 保持唯一责任人。

## Requirements and dependencies

- Requirement 总数：40。
- REQ-M02-BUSINESSSESSION-CREATE, REQ-M02-BUSINESSSESSION-READ, REQ-M02-BUSINESSSESSION-UPDATE, REQ-M02-BUSINESSSESSION-RETIRE, REQ-M02-WORKITEM-CREATE, REQ-M02-WORKITEM-READ, REQ-M02-WORKITEM-UPDATE, REQ-M02-WORKITEM-RETIRE, REQ-M02-EMPLOYEERUN-CREATE, REQ-M02-EMPLOYEERUN-READ, REQ-M02-EMPLOYEERUN-UPDATE, REQ-M02-EMPLOYEERUN-RETIRE, REQ-M02-SUBRUN-CREATE, REQ-M02-SUBRUN-READ, REQ-M02-SUBRUN-UPDATE, REQ-M02-SUBRUN-RETIRE
- REQ-M02-HOSTSESSION-CREATE, REQ-M02-HOSTSESSION-READ, REQ-M02-HOSTSESSION-UPDATE, REQ-M02-HOSTSESSION-RETIRE, REQ-M02-EXECUTIONLEASE-CREATE, REQ-M02-EXECUTIONLEASE-READ, REQ-M02-EXECUTIONLEASE-UPDATE, REQ-M02-EXECUTIONLEASE-RETIRE, REQ-M02-RUNCHECKPOINT-CREATE, REQ-M02-RUNCHECKPOINT-READ, REQ-M02-RUNCHECKPOINT-UPDATE, REQ-M02-RUNCHECKPOINT-RETIRE, REQ-M02-RUNTIMECOMMAND-CREATE, REQ-M02-RUNTIMECOMMAND-READ, REQ-M02-RUNTIMECOMMAND-UPDATE, REQ-M02-RUNTIMECOMMAND-RETIRE
- REQ-M02-CAPABILITYAVAILABILITYPROJECTION-CREATE, REQ-M02-CAPABILITYAVAILABILITYPROJECTION-READ, REQ-M02-CAPABILITYAVAILABILITYPROJECTION-UPDATE, REQ-M02-CAPABILITYAVAILABILITYPROJECTION-RETIRE, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-CREATE, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-READ, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-UPDATE, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-RETIRE
- 依赖只指向更早 Sprint 的 Story、Interface、migration 和批准设计，不依赖旧仓库运行态。

## File operations

- Create path:services/m02/；owner=STORY-1.2-01
- Create openapi-path:/api/v1/m02；owner=STORY-1.2-01
- Create frontend-route:/m02；owner=STORY-1.2-01
- Create path:services/runtime/；owner=STORY-1.2-01

## Execution status

- PRD/Technical-Design 已完成；`IMPLEMENTATION`、`TEST`、`LOCAL_DEPLOYMENT`、`VALIDATION` 和 `EVIDENCE_PACKAGE` 当前均为 `BLOCKED`。
- `GOAL-SPRINT-1.2` 已被当前治理证据标记为 `INVALIDATED`：2026-09-04 的治理快照记录当时源目录仅有 `0001_platform_foundation.py`；当前仓库虽已补入 `0002`、`0003`、`0003a` 和 `0003b`，规范迁移注册表仍声明至 `0014`，且 `0004`–`0014` 源迁移及真实目标环境证据仍缺失。因此此前的历史交付声明不能作为本 Sprint 的实现、部署或 Gate 证据。
- 本轮不得把历史 JSON、健康检查或本地演示恢复为交付证据；待迁移链源文件与真实目标环境证据补齐后，重新执行 RED→GREEN 验证并重建证据包。

## Historical validation record（2026-09-02，已失效）

- 启动命令：`docker compose -f docker-compose.sprint-1.1.yml up -d`
- 健康检查：`GET /healthz` 返回 `200`
- 服务接口：`GET /api/v1/m02/businesssession`（携带 `X-Tenant-Id` / `X-Human-Subject` / `X-Employee-Subject`）返回 `200`，模块字段为 `m02`
- 后端回归：`python -m pytest mate-platform-backend/tests/test_sprint_1_1_service.py -q`，结果 `58 passed`
- 前端回归：`npm --prefix metaplatform-frontend test`，结果 `12 passed`

以上记录仅保留为历史输入，不能支持当前交付状态。`acceptance/release/v1/evidence/governance/2026-09-04-delivery-goal-migration-source-gap.json` 已记录源代码与迁移注册表不一致，相关 Sprint 目标已失效；当前没有可接受的实现、部署、恢复、回退或 Gate 证据。

## Interfaces and surfaces

- IF-REST-M02-LIFECYCLE [REST]；provider=module-M02-service；consumers=module-M02-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M02-WORKBENCH [UI]；provider=module-M02-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。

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

- Goal ID: GOAL-SPRINT-1.2
- Source authority: Requirement Traceability Matrix (acceptance/release/v1/requirements.yaml) and Interface Registry (acceptance/release/v1/interface-registry.yaml); sprint assignment is in acceptance/release/v1/sprint-board.yaml.
- Evidence required: current implementation, contract/integration/E2E, security, audit, observability, recovery, rollback, and Gate evidence bound by immutable Digest references.
- Invalidation triggers: source Requirement or Interface changes, evidence expiry or revocation, candidate/Digest drift, failed recovery or rollback, or a Gate failure.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.

## Workflow current state

- DRI/approval handoff: cross-functional-delivery-lead owns the sprint; approver roles remain product, architecture, security, data, operations, and release.
- 当前阻塞证据：`acceptance/release/v1/evidence/governance/2026-09-07-delivery-goal-migration-source-gap.json`
- 迁移链已在源码中具备 `0001`~`0004`（含 `0003a/0003b`），但 `0005~0014` 仍缺失；PI-2+ 目标和 GOAL-SPRINT-1.3 不能使用历史部署/验收记录直接补齐。
- 目标环境演示、外部签字、恢复/回退演练和 GATE 通过目前仍不可用；当前状态仅可用于交付前置准备，不能标记为 `DELIVERABLE`。
- 下一步执行优先级：先补齐 `0005~0014` migration 源文件并完成迁移回放与审计，再恢复 GOAL-SPRINT-1.2 验证链。
