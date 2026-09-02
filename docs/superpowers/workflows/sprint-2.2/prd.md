# Sprint PRD: SPRINT-2.2

- Sprint ID: SPRINT-2.2
- Goal ID: GOAL-SPRINT-2.2
- DRI: cross-functional-delivery-lead

## Users

- 平台应用治理团队
- MCP 宿主与工具对接团队
- 前后端研发与验证团队
- 安全与数据治理团队

## Business scenario

平台需要在已有 `M04/M07` 骨干实现基础上，补齐 MCP 控制面和 MCP App/Fallback 的最小统一入口，形成下一阶段宿主集成能力的前置边界，并保持双主体授权与租户隔离。

## Outcome

交付 `m08` 模块最小可运行生命周期能力：MCP Server、Tool、Resource、Prompt、Schema 快照、Host 绑定与兼容性测试对象可 CRUD；前后端具备可复现的授权边界与回归验证闭环。

## In scope

- 开启 `/api/v1/m08` 模块入口与 11 个目标 collection（含 MCP Server/Instance/Route/Tool/Resource/Prompt/Schema snapshot/auth profile/consumer binding/能力目录投影/兼容性测试）；
- 前端新增 `/m08` 工作台入口与基础操作；
- 遵循租户+human+employee 校验与双主体失败关闭；
- 保证 collection 级别的创建/读取/更新/退役覆盖与幂等；
- 建立对应 Sprint 回归测试与文档/工作流阶段推进记录。

## Non-goals

- 不执行正式持久化与运行时 DDL；
- 不在本 Sprint 内上线真实外部宿主签名与生产签批；
- 不把前端展示与本地健康检查等同于 Feature Done。

## Requirements and authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)

## Success metrics

- `/api/v1/m08` root 可返回 module/scope 且 scope 与预期为 `mcp`；
- 至少 2 个关键 collection 完成创建-读取-更新-退役闭环；
- 关键失败路径（401/403/404/409/410）在测试中有可验证断言；
- `/m08` 前端可发起最小写操作且未提供身份时 fail-closed。

## Acceptance criteria

1. `acceptance/release/v1/sprint-workflows.yaml` 中 `SPRINT-2.2` PRD/TECHNICAL_DESIGN/IMPLEMENTATION 与实际工作项启动一致；
2. `/api/v1/m08` root 与关键 collection 支持 CRUD；
3. 租户隔离、双主体校验、幂等键与状态变更失败关闭路径可被测试覆盖；
4. 前端 `/m08` 可联通、可发起一次标准 CRUD 关键链路；
5. 测试集包含基础故障和回归用例，并通过本地执行。

## Risks

- Collection 与后续生产模型偏差导致迁移成本上升；
- 幂等键和租户边界测试薄弱导致跨租户回归风险；
- Host 合约与协议差异导致后续主线接入时出现兼容性回退。

## Dependencies

- PI-2 需求与 Interface 权威；
- `acceptance/release/v1/sprint-workflows.yaml` 的阶段状态与 GOAL-PI-2 约束；
- Host contract 与 MCP fallback 的后续 migration/release 资源链路。
