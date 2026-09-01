# PI-5：本体运营、记忆与恢复

> 状态：PLANNED；规划覆盖不表示功能完成或上线。

## Objective

交付 MVP4、记忆、运营、降级恢复和离线预演

## Entry conditions

- 上一 PI 的退出 Gate、恢复和回退证据有效。
- 本 PI 的 Requirement、Interface、设计输入和所有权记录通过机器校验。
- 目标环境、配置和策略 Digest、租户及双主体测试身份固定。

## Features

- 交付 MVP4、记忆、运营、降级恢复和离线预演
- MCP Apps、可执行插件、商业市场和 Disconnected Cell 的分配工作不可永久退出。

## Requirement coverage

- Requirement 总数：102；精确 ID 由 sprint-board.yaml 固定。
- SPRINT-5.1：1 条；Stories：STORY-5.1-01。
- SPRINT-5.2：100 条；Stories：STORY-5.2-01, STORY-5.2-02。
- SPRINT-5.3：1 条；Stories：STORY-5.3-01。

## Sprints

- [SPRINT-5.1：交付本体漂移、维护提案、回滚和 MVP4](sprints/sprint-5.1.md)
- [SPRINT-5.2：交付记忆、运营审计、质量、备份和恢复](sprints/sprint-5.2.md)
- [SPRINT-5.3：交付五态降级、市场插件事件运营和离线预演](sprints/sprint-5.3.md)

## Interface deliveries

- IF-REST-M11-LIFECYCLE
- IF-REST-M15-LIFECYCLE
- IF-REST-MVP-BUSINESS
- IF-UI-CROSS-EXPERIENCE
- IF-UI-M11-WORKBENCH
- IF-UI-M15-WORKBENCH
- IF-UI-MVP-JOURNEY

## Schema revisions

- 0011_ontology_operations_v1；down_revision=0010_ontology_quality_evolution_v1；owner=STORY-5.1-01。
- 0012_event_inbox_dlq_v1；down_revision=0011_ontology_operations_v1；owner=STORY-5.1-01。
- 0013_memory_operations_v1；down_revision=0012_event_inbox_dlq_v1；owner=STORY-5.1-01。

## Gates

- GATE-5 聚合安全、契约、集成、业务 E2E、恢复和回退证据。
- FAILED 与 NOT_EXERCISED 均不满足退出；输入变化或证据过期会使 Gate 失效。

## Real demonstration

- 在声明的真实目标环境，以真实身份、策略、数据或材料和完整可观测链路演示主结果。
- 固定输入、输出 Artifact/Evidence/Decision/Receipt Digest，并取得业务签字。

## Recovery and rollback

- 对每个有状态组件执行恢复，对每个制品执行回退，对外部效果执行补偿和对账。
- 恢复后重验租户、授权、版本水位、Lease fencing、事件重放和业务不变量。

## Exit conditions

- 交付 MVP4、记忆、运营、降级恢复和离线预演 的当前 Gate、真实演示、恢复、回退和批准齐全。
- 无静默 Carryover；未完成 Requirement 必须显式重排并完成变更审查。

## DRI roles

- Program Increment Lead；每个 Story 在 Sprint Board 中只有一个 DRI 角色。

## Approval roles

- 产品、架构、安全、数据、运营和发布按本 PI 风险签字，全部绑定同一候选 Git SHA 与证据 Digest。

## Delivery goal

- Goal ID: GOAL-PI-5
- Child Sprint goals: GOAL-SPRINT-5.1, GOAL-SPRINT-5.2, GOAL-SPRINT-5.3
- PI aggregation: This PI can request DELIVERABLE only when all three child Sprint goals are DELIVERABLE and their current receipts validate.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.
- Docker execution: deferred to GOAL-UNIFIED-DEPLOY.
