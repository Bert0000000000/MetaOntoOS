# Sprint Technical Design: SPRINT-2.1

- Sprint ID: SPRINT-2.1
- Goal ID: GOAL-SPRINT-2.1
- DRI: cross-functional-delivery-lead

## Authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)

## Authoritative objects and lifecycle

Sprint 关注对象为 M04 与 M07 对应对象的生命周期权威引用：

- `ApplicationDefinition`, `ApplicationPackageRelease`, `ApplicationVersionManifest`, `TemplateDefinitionVersion`, `OutputProfile`, `PageFormDashboard`, `MarketplaceEntry`, `ApplicationInstallPlan`, `ApplicationInstance`, `SubscriptionReview`, `PluginConnector`；
- `CapabilityDefinition`, `SkillDefinition`, `SkillVersion`, `SkillInputOutputSchema`, `SkillDependencyBinding`, `SkillTestSuite`, `SkillEvaluationRun`, `SkillPackageRelease`, `SkillConsumerBinding`。

对象状态采用最小状态机（created/active/completed/failed/retired）和租户绑定策略，不替代下游不可变对象规则。

## Tenant and dual-subject authorization

- 所有入参与输出必须绑定 `tenant_id`；
- `/api/v1/m04`、`/api/v1/m07` 的访问仅在以下三要素完整并匹配 allowlist 时放行：`X-Tenant-Id`、`X-Human-Subject`、`X-Employee-Subject`；
- 否则返回 `AUTHORIZED_SUBJECT_MISSING`（401）或 `POLICY_DENIED`（403）；
- 更新时保留幂等语义，跨租户读取返回 404。

## Contracts and compatibility

- `IF-REST-M04-LIFECYCLE`、`IF-REST-M07-LIFECYCLE`、`IF-UI-M04-WORKBENCH`、`IF-UI-M07-WORKBENCH` 与 `IF-UI-CROSS-EXPERIENCE`；
- 接口兼容性与失效策略以 registry 为准，不在代码里重复声明版本策略。

## Schema and migration ownership

- 本轮仅使用 `mate-platform-backend/services/sprint_1_1/server.py` 内存存储；
- 不执行运行时 DDL；
- 后续由 PI-2 的数据库迁移链路承担持久化与回退能力。

## Failure behavior

- 非授权：403/401，写操作不变更；
- 无效集合：404；
- 重复幂等键：
  - 同参数返回同一对象；
  - 不同参数返回 `IDEMPOTENCY_KEY_MISMATCH`；
- 跨租户访问对象返回 404（不泄露存在性）；
- 非法状态变更返回 `INVALID_STATUS_TRANSITION`，并不改变状态。

## Observability

- 前后端日志需记录模块、collection、tenant、action 与 object_id；
- 服务层输出状态码、请求租户、错误码可用于回放验证；
- 前端状态文本覆盖授权失败、服务异常、网络异常。

## Recovery

- 典型演练：清空内存状态后重建服务并验证模块 root 与 collection 可恢复到可用状态；
- 回归验证租户隔离、幂等回放、退役后对象不可读。

## Rollback

- 服务回滚为代码级退回上一 commit；
- 如果迁移或持久化对象变更尚未到位，本轮仅支持内存状态重建；
- 回滚后需重新执行最小授权与 CRUD 验证测试。

