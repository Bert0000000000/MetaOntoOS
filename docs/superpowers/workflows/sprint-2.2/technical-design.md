# Sprint Technical Design: SPRINT-2.2

- Sprint ID: SPRINT-2.2
- Goal ID: GOAL-SPRINT-2.2
- DRI: cross-functional-delivery-lead

## Authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)

## Authoritative objects and lifecycle

- `MCPServerDefinition`, `MCPServerInstance`, `ToolDefinition`, `ResourceDefinition`, `PromptDefinition`, `SchemaSnapshot`, `AuthProfileCredentialBinding`, `MCPRoute`, `CapabilityCatalogProjection`, `ConsumerBinding`, `MCPCompatibilityTest`；
- 以状态机字段 `status` 与 `tenant_id` 作为本轮运行时主权威。

## Tenant and dual-subject authorization

- 所有 `/api/v1/m08/*` 请求依赖完整 `X-Tenant-Id`、`X-Human-Subject`、`X-Employee-Subject`；
- mismatch 或缺失返回 `POLICY_DENIED` / `AUTHORIZED_SUBJECT_MISSING`；
- 读、写均仅返回匹配 `tenant_id` 的记录；
- 更新/退役失败时不进行状态变更。

## Contracts and compatibility

- REST 面向 `IF-REST-M08-LIFECYCLE`；
- UI 面向 `IF-UI-M08-WORKBENCH`；
- Host 相关要求对齐 `IF-HOST-M14-CONNECTOR`；
- 本轮仅对齐现有 `scope` 与模块边界，不引入新契约字段扩展。

## Schema and migration ownership

- 当前保持内存存储；
- 不执行运行时 DDL；
- 真实持久化、审计存储、事件持久化与回退能力由后续 migration/release 阶段落地，当前不改变数据库真实权威。

## Failure behavior

- 401/403/404/409/410 与既有处理模型一致；
- 未注册 collection 返回 `UNKNOWN_COLLECTION`；
- 幂等键一致重放返回原对象，不一致返回 `IDEMPOTENCY_KEY_MISMATCH`；
- `tenant mismatch` 读不到对象（404）不泄露存在性。

## Observability

- 前后端记录 module、collection、tenant、object_id、action；
- 重要测试使用状态码和错误码作为可重放验证信号。

## Recovery

- 服务重启后状态应通过 `/api/v1/m08` 及关键 collection 列表探针恢复；缺失项需回归测试重建。

## Rollback

- 本轮回滚动作为实现退回与服务重启；
- 回滚后必须重新执行授权与生命周期回归。
