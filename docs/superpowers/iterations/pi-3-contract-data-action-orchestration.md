# PI-3：合同、数据、Action 与智能编排

> 状态：PLANNED；规划覆盖不表示功能完成或上线。

## Objective

交付 MVP2、数据知识、Action/Workflow、智能编排、插件沙箱和市场计量

## Entry conditions

- 上一 PI 的退出 Gate、恢复和回退证据有效。
- 本 PI 的 Requirement、Interface、设计输入和所有权记录通过机器校验。
- 目标环境、配置和策略 Digest、租户及双主体测试身份固定。

## Features

- 交付 MVP2、数据知识、Action/Workflow、智能编排、插件沙箱和市场计量
- MCP Apps、可执行插件、商业市场和 Disconnected Cell 的分配工作不可永久退出。

## Requirement coverage

- Requirement 总数：119；精确 ID 由 sprint-board.yaml 固定。
- SPRINT-3.1：60 条；Stories：STORY-3.1-01。
- SPRINT-3.2：57 条；Stories：STORY-3.2-01, STORY-3.2-02。
- SPRINT-3.3：2 条；Stories：STORY-3.3-01, STORY-3.3-02。

## Sprints

- [SPRINT-3.1：交付数据知识、真实合同材料和证据](sprints/sprint-3.1.md)
- [SPRINT-3.2：交付 Action、Workflow 和智能编排](sprints/sprint-3.2.md)
- [SPRINT-3.3：交付插件沙箱、市场授权计量、复杂 MCP Apps 和 MVP2](sprints/sprint-3.3.md)

## Interface deliveries

- IF-REST-M09-LIFECYCLE
- IF-REST-M10-LIFECYCLE
- IF-REST-MVP-BUSINESS
- IF-UI-CROSS-EXPERIENCE
- IF-UI-M09-WORKBENCH
- IF-UI-M10-WORKBENCH
- IF-UI-MVP-JOURNEY

## Schema revisions

- 0007_contract_review_v1；down_revision=0006_skill_mcp_catalog_v1；owner=STORY-3.1-01。
- 0008_action_workflow_data_knowledge_v1；down_revision=0007_contract_review_v1；owner=STORY-3.1-01。

## Gates

- GATE-3 聚合安全、契约、集成、业务 E2E、恢复和回退证据。
- FAILED 与 NOT_EXERCISED 均不满足退出；输入变化或证据过期会使 Gate 失效。

## Real demonstration

- 在声明的真实目标环境，以真实身份、策略、数据或材料和完整可观测链路演示主结果。
- 固定输入、输出 Artifact/Evidence/Decision/Receipt Digest，并取得业务签字。

## Recovery and rollback

- 对每个有状态组件执行恢复，对每个制品执行回退，对外部效果执行补偿和对账。
- 恢复后重验租户、授权、版本水位、Lease fencing、事件重放和业务不变量。

## Exit conditions

- 交付 MVP2、数据知识、Action/Workflow、智能编排、插件沙箱和市场计量 的当前 Gate、真实演示、恢复、回退和批准齐全。
- 无静默 Carryover；未完成 Requirement 必须显式重排并完成变更审查。

## DRI roles

- Program Increment Lead；每个 Story 在 Sprint Board 中只有一个 DRI 角色。

## Approval roles

- 产品、架构、安全、数据、运营和发布按本 PI 风险签字，全部绑定同一候选 Git SHA 与证据 Digest。

## Delivery goal

- Goal ID: GOAL-PI-3
- Child Sprint goals: GOAL-SPRINT-3.1, GOAL-SPRINT-3.2, GOAL-SPRINT-3.3
- PI aggregation: This PI can request DELIVERABLE only when all three child Sprint goals are DELIVERABLE and their current receipts validate.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.
- Docker execution: deferred to GOAL-UNIFIED-DEPLOY.
