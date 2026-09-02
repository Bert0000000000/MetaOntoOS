# Sprint Technical Design: SPRINT-2.3

- Sprint ID: SPRINT-2.3
- Goal ID: GOAL-SPRINT-2.3
- DRI: cross-functional-delivery-lead

## Authority references

- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)

## Authoritative objects and lifecycle

- `MarketplaceEntry`, `PluginConnector`；`tenant_id` 与 dual-subject 信息是执行边界；
- 状态字段包含 `status`（`created`/`active`/`failed`/`retired`）；
- 写路径必须带 `Idempotency-Key`，服务端执行租户过滤和乐观状态检查。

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

## Recovery / rollback

- 服务重启后依赖 `/api/v1/m09` 及集合列表恢复状态；
- 以“最近一次可回退对象”为基准回退；
- 回滚策略：恢复上一个兼容版本，保留 `tenant + idempotency` 审计不变性。

## Security notes

- 不接受任何 secret/token 透传；
- 仅在 request header 中传递租户与受控身份；
- 任何“无副作用结论”不得用于审批或发布判定。
