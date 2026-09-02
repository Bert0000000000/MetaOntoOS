# Sprint Technical Design: SPRINT-1.1

- Sprint ID: SPRINT-1.1
- Goal ID: GOAL-SPRINT-1.1
- DRI: cross-functional-delivery-lead
- Story: STORY-1.1-01

## Authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)

## Authoritative objects and lifecycle

本 Sprint 的生命周期权威为 `IF-REST-M01-LIFECYCLE`、`IF-REST-M12-LIFECYCLE`、`IF-REST-M13-LIFECYCLE`，对应的实现对象归属至 `services/m01`、`services/m12`、`services/m13`，由 `ownership-matrix.yaml` 控制 `Create/Modify` 接口。

`SprintWorkflow` 仅是执行证据投影，不创建新的权威对象。

## Tenant and dual-subject authorization

执行边界必须同时满足：
- tenant 绑定（行级与记录级）；
- human subject 与 employee subject 双主体鉴权；
- OpenFGA 与 OPA 规则一致执行；
- 服务端二次授权（服务读写与状态变更均需服务端重验）。

失败关闭策略：任何授权缺失、策略失效或身份撤销必须返回可观测拒绝，不允许状态变更。

## Contracts and compatibility

- `IF-REST-M01-LIFECYCLE`：覆盖 M01 生命周期操作（profile、myworkview、saved view、preference、consent）。
- `IF-REST-M12-LIFECYCLE`：覆盖组织/身份/策略/role/授权关系生命周期。
- `IF-REST-M13-LIFECYCLE`：覆盖租户与配置生命周期（含 FeatureFlag、quota、theme、policy）。
- UI 侧面向 `/m01` `/m12` `/m13` 的工作台入口；UI 接口不对外承诺运行语义，仅作为最小验证入口。

兼容原则：接口变更遵循接口注册表声明的兼容策略与版本边界，不允许未登记的 breaking change。

## Schema and migration ownership

- 结构变更须由 `ownership-matrix.yaml` 记录 owner/story。
- 本 Sprint 依赖的 PI-0 与 PI-1 migration revision 在 `migration-chain.yaml` 管理，实施时禁止运行时 DDL。
- 所有新表/列操作必须以最小权限迁移 Job、审计签名和可回退链为前置条件。

## Failure behavior

当任一关键路径失败时：
- 直接返回受控失败码，不产生副作用；
- 保持 `Run` 与 `Lease` 不变；
- 记录 tenant、subject、审批与原因；
- 提供下一步恢复/重试入口，不把临时异常作为可落盘的审批/执行结论。

## Observability

- 记录控制面关键链路日志与审计（tenant、subject、interface、decision、result）；
- 指标至少覆盖：授权拒绝率、接口 4xx/5xx、写操作回滚率、会话绑定异常；
- 演示验证前需有可复现的 trace 或告警样本。

## Recovery

恢复演练默认包含：
- 重新加载可回退 migration head；
- 回归 `tenant` 级别访问隔离；
- 失效审批与授权恢复；
- 失败回放与证据重放比对。

## Rollback

- 回滚到上一个兼容 release state；
- 恢复旧接口行为与证据链，禁止恢复时执行运行时 DDL；
- 任何回滚失败必须进入 `SprintWorkflow` 的失败关闭状态并补录证据。 
