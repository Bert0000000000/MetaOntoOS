# Sprint PRD: SPRINT-1.1

- Sprint ID: SPRINT-1.1
- Goal ID: GOAL-SPRINT-1.1
- DRI: cross-functional-delivery-lead
- Story: STORY-1.1-01

## Users

- Platform architecture owner, security owner, operations owner, and engineering owner for PI-1 identity/control-plane capability.
- Product owner and business representatives for module M01、M12、M13 workspace operations.
- Frontend/UI owner responsible for profile、identity、organization、tenant、config route behavior.

## Business scenario

在 PI-1 的第一个迭代中，平台需要先把控制面、租户与组织身份配置能力落地到统一模型下：
产品用户能查询和维护用户画像、组织关系、角色策略、租户配置并在授权失败时安全降级。
本 Sprint 不产出可对外承诺的 MVP 业务能力，只要求后续 PI-2～PI-6 的产品调用面具备前置授权与数据边界。

## Outcome

交付控制面、身份权限与租户配置基础，并形成对应的 PRD/设计可追溯证据入口。

## In scope

- 建立 M01/M12/M13 模块的服务与路由骨架（服务路径、OpenAPI、前端入口）。
- 覆盖 `REQ-M01-*`, `REQ-M12-*`, `REQ-M13-*` 的生命周期接口和对象授权行为。
- 形成 `Requirement Traceability Matrix` 与 `Interface Registry` 的双向映射文档，不提前释放 PI-2+ 运行能力。
- 完成双租户+双主体授权模型在该迭代的可验收定义（包含失败关闭和审计边界）。

## Non-goals

- 迁移到生产数据库运行时 DDL。
- 发布外部副作用结论：AI 输出不能直接作为业务发布、审批或执行结论。
- 目标环境真实上量、GA、以及跨拓扑统一部署。
- 将文档、mock、健康检查、NOT_EXERCISED 状态视为 Feature Done。

## Requirements and authority references

- 规划与权威注册表仍以以下文件为准（本 PRD 仅做工作流投射）：
  - [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
  - [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
  - [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
  - [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)

## Success metrics

- PRD 与 technical-design 文件对齐 `SPRINT-1.1`、`GOAL-SPRINT-1.1`、`cross-functional-delivery-lead`、`STORY-1.1-01`。
- 所有受控对象（用户/组织/租户/配置）至少有完整生命周期测试条目和最小授权失败路径。
- 控制面关键授权场景（跨租户、撤销身份、SOD 冲突、超时）在后续 TEST 阶段可执行并在失败时阻断副作用。

## Acceptance criteria

1. PRD 与 technical-design 文件存在、可追踪、且引用了权威文件。
2. `sprint-workflows` 中的 `GOAL-SPRINT-1.1` 对应 `sprint-1.1.md` 且 PRD/设计引用正确。
3. 本 Sprint 明确了以下对象至少一类的最小实现路径：`UserProfile`、`HumanUser`、`Tenant`、`FeatureFlag`、`ConfigRelease`。
4. 验收验证前置条件中包含授权失败关闭、恢复演练与回滚方式。

## Risks

- 需求规模大，若未先完成授权与失败关闭测试容易被误判为“完成文档”。
- 误将多套权限模型并存会导致后续 Run/Artifact 权威冲突。
- 迁移与 ownership 记录不一致会导致后续 PI-1.2 依赖不可追溯。

## Dependencies

- 依赖 PI-0 完成的迁移安全与基础网关文档约束，不依赖旧仓库运行态。
- 依赖下一步运行能力（MCP、Agent、Runtime）仅以接口与需求登记为先决条件。
- 依赖 `docs/superpowers/iterations/pi-1-control-runtime-order.md` 的 Acceptance Exit 条件。
