# Sprint PRD: SPRINT-2.3

- Sprint ID: SPRINT-2.3
- Goal ID: GOAL-SPRINT-2.3
- DRI: cross-functional-delivery-lead

## Users

- 平台应用治理团队
- MCP 宿主与工具对接团队
- 前后端研发与验证团队
- 安全与数据治理团队

## Business scenario

在 PI-2 已有的应用/能力能力基础上，交付“商业市场与信任目录”跨模块体验入口，覆盖插件目录、市场条目和绑定展示。通过前端可用工作台联通 `/api/v1/m09`（商业市场交付面）并对关键集合执行基本生命周期操作。

## Outcome

建立插件与商业市场控制面的最小可运行交付：新增市场交付入口，覆盖 `marketplaceentry` 与 `pluginconnector` 的列表/创建/更新/退役链路，验证双主体与租户隔离边界，并生成 Sprint 2.3 的验收证据包。

## In scope

- 新增或绑定到现有服务根 `/api/v1/m09`，并定义 `marketplaceentry` 及 `pluginconnector` 授权后写读写边界；
- 前端新增市场交付模块入口（工作台）与运行态探针，支持最小 CRUD 操作；
- 保持 tenant + human + employee 的双主体校验；
- 加入 Sprint 2.3 的契约/集成/恢复/回退/故障关闭测试；
- 统一更新 `docs/superpowers/workflows/sprint-2.3` 与 `docs/superpowers/iterations/sprints/sprint-2.3.md` 交付状态。

## Non-goals

- 不引入历史仓库运行态实现到现有主线；
- 不新增运行时 DDL 或生产写路径；
- 不把文档、mock、健康检查或单测当作 Feature Done。

## Requirements and authority references

- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Interface Contracts](../../../../acceptance/release/v1/sprint-workflows.yaml)

## Success metrics

- `/api/v1/m09` root 可返回 module/scope 且 scope 与预期为 `cross`；
- `marketplaceentry` 支持关键生命周期（create/list/read/update/retire）；
- 关键失败路径（401/403/404/409/410）在测试中有可验证断言；
- 前端 `/m09` 页面可读写关键市场条目并展示运行态回退信息。

## Acceptance criteria

1. 迭代工作流中的 PRD/TECHNICAL_DESIGN/IMPLEMENTATION/Test/Deploy/Validation 按序推进并有证据闭环；
2. 接口 `/api/v1/m09` 与 `marketplaceentry` 的最小生命周期可本地验证；
3. 所有读写动作受 tenant 与 dual-subject 双重控制；
4. 前端模块新增入口 `/m09` 并支持最小 CRUD 与联通 probe；
5. 结合失败注入用例，验证回退与授权失败行为；
6. 产出 Sprint 2.3 的 `acceptance/release/v1/evidence/sprint-2.3-*.json` 与 manifest。

## Risks

- 单个集合实现过轻化导致跨模块体验不足；
- 租户边界和幂等行为未回归；
- 前端与 backend 路由/上下文不一致导致联调偏差。

## Dependencies

- PI-2 需求与接口定义；
- `acceptance/release/v1/sprint-workflows.yaml` 的阶段状态；
- 已有 `/api/v1/m04` 与 `/api/v1/m08` 基础能力用于联动回归。
