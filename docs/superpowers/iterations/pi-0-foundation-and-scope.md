# PI-0：范围、绿地基础与交付治理

> 状态：PLANNED；规划覆盖不表示功能完成或上线。

## Objective

冻结全量 Requirement、Interface、所有权、迁移、Sprint、Gate 和前端设计基础

## Entry conditions

- 上一 PI 的退出 Gate、恢复和回退证据有效。
- 本 PI 的 Requirement、Interface、设计输入和所有权记录通过机器校验。
- 目标环境、配置和策略 Digest、租户及双主体测试身份固定。

## Features

- 冻结全量 Requirement、Interface、所有权、迁移、Sprint、Gate 和前端设计基础
- MCP Apps、可执行插件、商业市场和 Disconnected Cell 的分配工作不可永久退出。

## Requirement coverage

- Requirement 总数：0；精确 ID 由 sprint-board.yaml 固定。
- SPRINT-0.1：0 条；Stories：STORY-0.1-01。
- SPRINT-0.2：0 条；Stories：STORY-0.2-01。
- SPRINT-0.3：0 条；Stories：STORY-0.3-01。

## Sprints

- [SPRINT-0.1：锁定首发全集、Requirement、Interface 和唯一所有权](sprints/sprint-0.1.md)
- [SPRINT-0.2：建立绿地服务、前端、迁移和测试脚手架契约](sprints/sprint-0.2.md)
- [SPRINT-0.3：建立 Gate、证据、流水线和前端设计基线](sprints/sprint-0.3.md)

## Interface deliveries

- PI-0 创建 Interface Registry 与契约验证器，不发布业务 Surface。

## Schema revisions

- 0001_platform_foundation；down_revision=base；owner=STORY-0.2-01。

## Gates

Sprint 0.2 is a repository-workflow Enabler. Its workflow projection remains `PLANNED`, its evidence manifest is empty, and GATE-0 remains `NOT_EXERCISED`. It cannot become `DELIVERABLE` without real target-environment validation, independent evidence, recovery/rollback results, current Gate satisfaction, and required human approvals.

- GATE-0 聚合安全、契约、集成、业务 E2E、恢复和回退证据。
- FAILED 与 NOT_EXERCISED 均不满足退出；输入变化或证据过期会使 Gate 失效。

## Real demonstration

- 在声明的真实目标环境，以真实身份、策略、数据或材料和完整可观测链路演示主结果。
- 固定输入、输出 Artifact/Evidence/Decision/Receipt Digest，并取得业务签字。

## Recovery and rollback

- 对每个有状态组件执行恢复，对每个制品执行回退，对外部效果执行补偿和对账。
- 恢复后重验租户、授权、版本水位、Lease fencing、事件重放和业务不变量。

## Exit conditions

- 冻结全量 Requirement、Interface、所有权、迁移、Sprint、Gate 和前端设计基础 的当前 Gate、真实演示、恢复、回退和批准齐全。
- 无静默 Carryover；未完成 Requirement 必须显式重排并完成变更审查。

## DRI roles

- Program Increment Lead；每个 Story 在 Sprint Board 中只有一个 DRI 角色。

## Approval roles

- 产品、架构、安全、数据、运营和发布按本 PI 风险签字，全部绑定同一候选 Git SHA 与证据 Digest。

## Delivery goal

- Goal ID: GOAL-PI-0
- Child Sprint goals: GOAL-SPRINT-0.1, GOAL-SPRINT-0.2, GOAL-SPRINT-0.3
- PI aggregation: This PI can request DELIVERABLE only when all three child Sprint goals are DELIVERABLE and their current receipts validate.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.
- Docker execution: deferred to GOAL-UNIFIED-DEPLOY.
