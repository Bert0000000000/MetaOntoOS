# Sprint Technical Design: SPRINT-2.3

- Sprint ID: SPRINT-2.3
- Goal ID: GOAL-SPRINT-2.3
- DRI: cross-functional-delivery-lead

## Authority references

- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)
- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)

## Authoritative objects and lifecycle

- `MarketplaceEntry`, `PluginConnector`；`tenant_id` 与 dual-subject 信息是执行边界；
- 状态字段包含 `status`（`created`/`active`/`failed`/`retired`）；
- 写路径必须带 `Idempotency-Key`，服务端执行租户过滤和乐观状态检查。

## Schema and migration ownership

- 本 sprint 不新增数据库字段或运行态 DDL，沿用既有控制面治理模型。
- 若该 Sprint 引入持久化对象，迁移归属必须通过 `ownership-matrix.yaml` 与 `migration-chain.yaml` 明确 owner_story、前后依赖与回滚边界。
- 变更路径仅允许在双拓扑下通过审批发布，不允许临时建表或 `create_all`。

## Service/API design

- 新增 `/api/v1/m09` 作为商业市场控制面根；
- `module_name`: `Commercial Marketplace`，`scope`: `cross`；
- 允许 collection：
  - `marketplaceentry`
  - `pluginconnector`
- 根路由返回 `{ module, module_name, scope, operations, module_root }`；
- 子集合提供 `GET/POST/PUT/DELETE`，并复用现有内存状态模型。

## Frontend design

- 在 `app.tsx` 新增工作空间入口 `/m09`；
- 新增 `M09Workspace`，通过 `LifecycleWorkspace` 复用：
  - `primaryCollection = marketplaceentry`
  - `supportedCollections = marketplaceentry, pluginconnector`
  - `entityLabel = 市场条目`
  - 支持 subject 透传与 fail-closed 提示（`VITE_M09_*`）；
- 验证 `/m09` 首次探针行为、创建/列表/更新/退役链路。

## Tenant and dual-subject authorization

- 根路由与集合路由统一校验：
  - 缺失 subject => 401（AUTHORIZED_SUBJECT_MISSING）；
  - 主题/租户不匹配 => 403（POLICY_DENIED 或 TENANT_SCOPE_MISMATCH）；
  - 不存在记录 => 404（NOT_FOUND）；
  - 幂等冲突 => 409。

## Contracts and compatibility

- REST 面向现有内存收口契约（`IF-UI-CROSS-EXPERIENCE` 的 UI 面）；
- 变更仅加法，保持兼容与可回退。

## Failure behavior

- 失败路径使用现有统一码；
- 未知 collection 返回 `UNKNOWN_COLLECTION`；
- 跨租户访问与撤销租户仅返回 404 或 403，不泄漏对象存在性。

## Observability

- 监控日志保留 module/collection/tenant/object_id/action；
- 测试以 status code 与 error_code 为可验证观测信号。

## Recovery

- 服务重启后依赖 `/api/v1/m09` 与集合定义恢复可见状态；
- 当发现授权策略错配或证据链不一致时，先冻结新写入、回退到最近一次已验证状态并触发回归验收；
- 完成恢复后，重跑 `sprint-2.3` 的 delivery 验证与接口回归用例。

## Rollback

- 按发布候选回滚到前一兼容版本；
- 保留租户与幂等审计链条不变，禁用不完整回滚；
- 回滚后执行快速回归（API 状态码、授权矩阵、前端探针）并出具失败恢复证据。

## Security notes

- 不接受任何 secret/token 透传；
- 仅在 request header 中传递租户与受控身份；
- 任何“无副作用结论”不得用于审批或发布判定。
