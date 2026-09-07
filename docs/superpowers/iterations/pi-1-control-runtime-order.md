# PI-1：控制面、Runtime 与订单闭环

> 状态：PLANNED；规划覆盖不表示功能完成或上线。

## Objective

交付租户身份权限、Employee Runtime、Artifact 核心和 MVP1

## Entry conditions

- 上一 PI 的退出 Gate、恢复和回退证据有效。
- 本 PI 的 Requirement、Interface、设计输入和所有权记录通过机器校验。
- 目标环境、配置和策略 Digest、租户及双主体测试身份固定。

## Features

- 交付租户身份权限、Employee Runtime、Artifact 核心和 MVP1
- MCP Apps、可执行插件、商业市场和 Disconnected Cell 的分配工作不可永久退出。

## Requirement coverage

- Requirement 总数：221；精确 ID 由 sprint-board.yaml 固定。
- SPRINT-1.1：136 条；Stories：STORY-1.1-01, STORY-1.1-02, STORY-1.1-03。
- SPRINT-1.2：40 条；Stories：STORY-1.2-01。
- SPRINT-1.3：45 条；Stories：STORY-1.3-01, STORY-1.3-02。

## Sprints

- [SPRINT-1.1：交付租户、组织身份权限、配置和控制面](sprints/sprint-1.1.md)
- [SPRINT-1.2：交付 Runtime、Lease、Checkpoint、SubRun 和事件可靠性](sprints/sprint-1.2.md)
- [SPRINT-1.3：交付 Artifact、审批、回执和 MVP1](sprints/sprint-1.3.md)

## Interface deliveries

- IF-REST-M01-LIFECYCLE
- IF-REST-M02-LIFECYCLE
- IF-REST-M03-LIFECYCLE
- IF-REST-M12-LIFECYCLE
- IF-REST-M13-LIFECYCLE
- IF-REST-MVP-BUSINESS
- IF-UI-M01-WORKBENCH
- IF-UI-M02-WORKBENCH
- IF-UI-M03-WORKBENCH
- IF-UI-M12-WORKBENCH
- IF-UI-M13-WORKBENCH
- IF-UI-MVP-JOURNEY

## Schema revisions

- 0002_control_plane_v1；down_revision=0001_platform_foundation；owner=STORY-1.2-01。
- 0003_runtime_employee_artifact_core_v1；down_revision=0002_control_plane_v1；owner=STORY-1.2-01。
- 0003a_control_seam_canonical_v1；down_revision=0003_runtime_employee_artifact_core_v1；owner=STORY-1.2-01；七个纯兼容 helper，无领域表或 mutation grants。
- 0003b_control_approval_owner_v1；down_revision=0003a_control_seam_canonical_v1；owner=STORY-1.2-01；源码已存在，独立 producer、完整 Artifact 生命周期及双拓扑验收仍未闭合。源码存在不代表 approval owner 全部交付。
- 0004_order_insight_action_v1；down_revision=0003b_control_approval_owner_v1；owner=STORY-1.3-02；属于 Sprint-1.3 MVP1，订单回退/重放以 0003b 为边界。

## Gates

- GATE-1 聚合安全、契约、集成、业务 E2E、恢复和回退证据。
- FAILED 与 NOT_EXERCISED 均不满足退出；输入变化或证据过期会使 Gate 失效。

## Real demonstration

- 在声明的真实目标环境，以真实身份、策略、数据或材料和完整可观测链路演示主结果。
- 固定输入、输出 Artifact/Evidence/Decision/Receipt Digest，并取得业务签字。

## Recovery and rollback

- 对每个有状态组件执行恢复，对每个制品执行回退，对外部效果执行补偿和对账。
- 恢复后重验租户、授权、版本水位、Lease fencing、事件重放和业务不变量。

## Exit conditions

- 交付租户身份权限、Employee Runtime、Artifact 核心和 MVP1 的当前 Gate、真实演示、恢复、回退和批准齐全。
- 无静默 Carryover；未完成 Requirement 必须显式重排并完成变更审查。
- 交付前置需先闭合 `acceptance/release/v1/evidence/governance/2026-09-07-delivery-goal-migration-source-gap.json` 中登记的源码缺口；否则历史演示与验收不能复用为本 PI 交付状态。

## DRI roles

- Program Increment Lead；每个 Story 在 Sprint Board 中只有一个 DRI 角色。

## Approval roles

- 产品、架构、安全、数据、运营和发布按本 PI 风险签字，全部绑定同一候选 Git SHA 与证据 Digest。

## Delivery goal

- Goal ID: GOAL-PI-1
- Child Sprint goals: GOAL-SPRINT-1.1, GOAL-SPRINT-1.2, GOAL-SPRINT-1.3
- PI aggregation: This PI can request DELIVERABLE only when all three child Sprint goals are DELIVERABLE and their current receipts validate.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.
- Docker execution: deferred to GOAL-UNIFIED-DEPLOY.
