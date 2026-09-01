# PI-2：应用、Skill、MCP 与四宿主

> 状态：PLANNED；规划覆盖不表示功能完成或上线。

## Objective

交付应用、输出、Skill/MCP、MCP Apps、四宿主及市场插件控制面

## Entry conditions

- 上一 PI 的退出 Gate、恢复和回退证据有效。
- 本 PI 的 Requirement、Interface、设计输入和所有权记录通过机器校验。
- 目标环境、配置和策略 Digest、租户及双主体测试身份固定。

## Features

- 交付应用、输出、Skill/MCP、MCP Apps、四宿主及市场插件控制面
- MCP Apps、可执行插件、商业市场和 Disconnected Cell 的分配工作不可永久退出。

## Requirement coverage

- Requirement 总数：136；精确 ID 由 sprint-board.yaml 固定。
- SPRINT-2.1：86 条；Stories：STORY-2.1-01, STORY-2.1-02, STORY-2.1-03, STORY-2.1-04。
- SPRINT-2.2：49 条；Stories：STORY-2.2-01, STORY-2.2-02, STORY-2.2-03。
- SPRINT-2.3：1 条；Stories：STORY-2.3-01。

## Sprints

- [SPRINT-2.1：交付应用、输出、声明式包和 Skill](sprints/sprint-2.1.md)
- [SPRINT-2.2：交付 MCP、MCP Apps fallback 和四宿主契约](sprints/sprint-2.2.md)
- [SPRINT-2.3：交付插件与商业市场控制面和信任目录](sprints/sprint-2.3.md)

## Interface deliveries

- IF-HOST-M14-CONNECTOR
- IF-REST-CROSS-PACKAGE
- IF-REST-M04-LIFECYCLE
- IF-REST-M07-LIFECYCLE
- IF-REST-M08-LIFECYCLE
- IF-UI-CROSS-EXPERIENCE
- IF-UI-M04-WORKBENCH
- IF-UI-M07-WORKBENCH
- IF-UI-M08-WORKBENCH

## Schema revisions

- 0005_application_output_v1；down_revision=0004_order_insight_action_v1；owner=STORY-2.1-01。
- 0006_skill_mcp_catalog_v1；down_revision=0005_application_output_v1；owner=STORY-2.1-01。

## Gates

- GATE-2 聚合安全、契约、集成、业务 E2E、恢复和回退证据。
- FAILED 与 NOT_EXERCISED 均不满足退出；输入变化或证据过期会使 Gate 失效。

## Real demonstration

- 在声明的真实目标环境，以真实身份、策略、数据或材料和完整可观测链路演示主结果。
- 固定输入、输出 Artifact/Evidence/Decision/Receipt Digest，并取得业务签字。

## Recovery and rollback

- 对每个有状态组件执行恢复，对每个制品执行回退，对外部效果执行补偿和对账。
- 恢复后重验租户、授权、版本水位、Lease fencing、事件重放和业务不变量。

## Exit conditions

- 交付应用、输出、Skill/MCP、MCP Apps、四宿主及市场插件控制面 的当前 Gate、真实演示、恢复、回退和批准齐全。
- 无静默 Carryover；未完成 Requirement 必须显式重排并完成变更审查。

## DRI roles

- Program Increment Lead；每个 Story 在 Sprint Board 中只有一个 DRI 角色。

## Approval roles

- 产品、架构、安全、数据、运营和发布按本 PI 风险签字，全部绑定同一候选 Git SHA 与证据 Digest。

## Delivery goal

- Goal ID: GOAL-PI-2
- Child Sprint goals: GOAL-SPRINT-2.1, GOAL-SPRINT-2.2, GOAL-SPRINT-2.3
- PI aggregation: This PI can request DELIVERABLE only when all three child Sprint goals are DELIVERABLE and their current receipts validate.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.
- Docker execution: deferred to GOAL-UNIFIED-DEPLOY.
