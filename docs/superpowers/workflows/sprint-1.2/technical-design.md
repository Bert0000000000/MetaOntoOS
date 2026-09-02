# Sprint Technical Design: SPRINT-1.2

- Sprint ID: SPRINT-1.2
- Goal ID: GOAL-SPRINT-1.2
- DRI: cross-functional-delivery-lead
- Story: STORY-1.2-01

## Authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)

## Authoritative objects and lifecycle

本 Sprint 的 Runtime 权威继续由 PI-1 的生命周期对象定义：
`BusinessSession`、`WorkItem`、`EmployeeRun`、`SubRun`、`ExecutionLease`、`RunCheckpoint`、`RuntimeCommand`、`InboxOutboxDlqView`、`CapabilityAvailabilityProjection`。

`SprintWorkflow` 仅作为执行证据投射，不替代对象与接口权威。

## Tenant and dual-subject authorization

- 所有 runtime 写操作须先通过 human + employee subject 的双主体认证；
- 同时校验 tenant、RLS、OpenFGA 策略和 OPA 场景判断；
- 任何未经授权或 Lease epoch 不一致的请求直接失败关闭，不触发副作用。

## Contracts and compatibility

- `IF-REST-M02-LIFECYCLE` 作为唯一运行态权限/状态接口入口；
- UI 工作台使用 `IF-UI-M02-WORKBENCH` 消费状态快照；
- `IF-REST-M02-LIFECYCLE` 与 `IF-UI-M02-WORKBENCH` 的兼容策略遵循注册表定义，不提前变更版本。

## Schema and migration ownership

- Runtime 与 Lease 相关结构变更仅通过 migration chain 的 PI-1 revision 进行；
- 禁止应用端在线建表、修改约束、写入/更新触发器；
- 变更必须落在 `ownership-matrix.yaml` 指定 owner/story 之下。

## Failure behavior

失败关闭行为包括：
- 并发 Lease 冲突时拒绝执行并返回可重试提示；
- 状态机重放、回放异常时返回一致性失败码；
- 事件乱序、重复、过期或超时时不执行副作用；
- 记录重试上下文（idempotency key、lease epoch）便于事后追踪。

## Observability

- Runtime 路径需有状态指标：lease 获取/更新失败、checkpoint 写入成功率、retry 次数、subrun 终止原因；
- 每次状态转换须有 trace 与审计记录，支持按 tenant 与主键回放。

## Recovery

恢复演练包含：
- 失效 lease 的回收与租约转移；
- checkpoint 回退与重播；
- DLQ 消息确认后转正；
- 与前序状态签名和授权水位一致性回核。

## Rollback

- 回滚到兼容状态前提下的上一个 revision；
- 不做运行时 DDL，恢复时仅使用迁移链支持的 downgrade/replay；
- 回滚后重新执行 runtime 状态一致性校验。
