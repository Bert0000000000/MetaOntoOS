# Sprint PRD: SPRINT-1.2

- Sprint ID: SPRINT-1.2
- Goal ID: GOAL-SPRINT-1.2
- DRI: cross-functional-delivery-lead
- Story: STORY-1.2-01

## Users

- Runtime owner（服务端、可观测、平台工程）；
- Product owner（任务执行、任务生命周期可视化）；
- Security/operations（重试、幂等、失败恢复）。

## Business scenario

在 PI-1 第二个迭代，平台要接通 Runtime 的关键状态机：Session、WorkItem、Run、Lease、SubRun、Checkpoint、RuntimeCommand 与 DLQ 概念，形成最小运行状态权威路径。
本 Sprint 只建立受控运行状态模型与可靠事件处理基础，不承诺 AI 模型调用本身即完成任务。

## Outcome

交付 PI-1 Runtime、Lease、Checkpoint、SubRun 与事件可靠性骨架，形成受控执行前置能力。

## In scope

- 建立 `services/m02` 与 `services/runtime` 的能力路径；
- 覆盖 `REQ-M02-*` 生命周期，形成运行状态接口与状态迁移断言；
- 引入 SubRun 和 DLQ 查看、Lease 幂等、Checkpoint 持久化的最小实现设计；
- 与 `IF-REST-M02-LIFECYCLE` 形成一一映射，输出可执行测试计划（含失败注入）。

## Non-goals

- 不承诺长流程任务全部自动化成功率；
- 不实现生产级排队/调度算法的最终版本；
- 不在本 Sprint 释放面向外部客户的生产流量承诺。

## Requirements and authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)

## Success metrics

- 每个受理接口有一套“拒绝即关闭”和“并发 Lease 冲突”测试覆盖；
- 关键状态转换有可重放日志且可回退；
- 运行状态数据均绑定 tenant、受权主体，未授权状态转换不可落盘。

## Acceptance criteria

1. PRD 与 technical-design 完成并通过工作流校验。
2. 所有 `IF-REST-M02-LIFECYCLE` 使用统一权威定义，文件与注册表映射完整。
3. Runtime 关键对象具备最小的状态机测试（CREATE/READ/UPDATE/RETIRE、冲突与超时路径）。
4. DLQ / checkpoint / lease 相关回放、超时和失败演练条目列入下一步测试计划。

## Risks

- 在未完成 Lease epoch 与幂等键前，重试与补偿可能导致重复执行。
- 事件乱序或重复会导致 Session 与 WorkItem 状态漂移。
- 若状态机与租户边界脱耦，将影响后续 A2A/Host 调度。

## Dependencies

- `IF-REST-M02-LIFECYCLE`、PI-1 运行相关 interfaces 与 ownership 在注册表中完成登记；
- `docs/superpowers/iterations/pi-1-control-runtime-order.md` 的 Runtime/Lease 审计要求；
- PI-0 运行环境与基础验证设施（无运行时 DDL）先行到位。
