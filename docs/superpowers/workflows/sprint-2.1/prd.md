# Sprint PRD: SPRINT-2.1

- Sprint ID: SPRINT-2.1
- Goal ID: GOAL-SPRINT-2.1
- DRI: cross-functional-delivery-lead

## Users

- 产品与平台 Owner
- 应用与能力治理团队
- 前后端研发与验证团队
- 合规与审计团队

## Business scenario

平台需要在同一服务中为应用生命周期、输出模板、安装清单/实例以及 Skill/Catalog 能力建立统一入口与运行态控制面。  
这一 Sprint 先覆盖 `M04` 与 `M07` 的最小实现：模块路由就绪、租户隔离、CRUD 落库（内存实现）以及失败关闭的权限边界。

## Outcome

交付 `m04` 与 `m07` 的最小可运行模块化控制面能力，形成 PI-2 第一阶段可交付基础。

## In scope

- `/api/v1/m04` 与 `/api/v1/m07` 后端入口开启，支持模块 root + collections CRUD；
- `/m04` 与 `/m07` 前端工作台可达；
- 支持双主体身份（tenant + human + employee）校验及租户隔离；
- 覆盖 `REQ-M04-*` 与 `REQ-M07-*` 所属对象的最小生命周期（create/read/update/retire）；
- 提供最小回归测试，覆盖授权失败关闭、租户隔离、幂等键、状态变更、对象生命周期。

## Non-goals

- 不执行真实数据库迁移；
- 不实现正式生产审批、真实签名校验、外部宿主下发；
- 不把本地演示状态与 GA/上线状态等价。

## Requirements and authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)

## Success metrics

- Sprint root 探针可正常返回模块与作用域；
- 每个新 collection 至少支持一轮创建-读取-更新-退役；
- 授权错误、租户不匹配、幂等冲突都返回可解释失败码；
- 前端可在 `/m04` `/m07` 完成一次基本提交→变更→退役闭环。

## Acceptance criteria

1. `docs/superpowers/workflows/sprint-2.1/prd.md` 与 `technical-design.md` 与 `acceptance/release/v1/sprint-workflows.yaml` 引用一致，且 `SPRINT-2.1` 各阶段状态可追踪。
2. `/api/v1/m04` 与 `/api/v1/m07` 可访问模块 root 与测试 collection。
3. M04/M07 每个关键 collection 覆盖生命周期测试，且测试验证租户隔离与授权失败关闭路径。
4. 前端 `/m04`、`/m07` 可渲染 workspace，API 探针与基础操作（创建/状态更新/退役）可复用前端回归。

## Risks

- collection 设计与最终生产数据模型不一致导致后续迁移成本上升；
- 以内存实现替代持久化容易掩盖并发与索引风险；
- 授权错误码若不稳定会影响前端错误分支验证。

## Dependencies

- PI-2 前置的应用/技能设计及 contract 定义；
- `acceptance/release/v1/sprint-workflows.yaml`、`delivery-goals.yaml`、相关 Interface 与 Requirement；
- 后续数据库模型与事件/审计链路在下一 Sprint/Release 阶段落地。

