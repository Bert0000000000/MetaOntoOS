# Sprint PRD: SPRINT-1.3

- Sprint ID: SPRINT-1.3
- Goal ID: GOAL-SPRINT-1.3
- DRI: cross-functional-delivery-lead
- Story: STORY-1.3-01

## Users

- Product owner、架构负责人、合规与审计负责人；
- 前端体验负责人与业务验证团队；
- 运行与运营团队。

## Business scenario

PI-1 第三段完成 Artifact/Approval/Receipt 及 MVP1 业务闭环的第一版模型定义与可验收边界。
平台需要让受控审批、决策记录、工单/执行回执具备可追溯对象模型与回退约束，以支持后续 AI 行为的受控执行入口。

## Outcome

交付 Artifact、审批、回执与 MVP1 约束，并形成可执行验收链路。

## In scope

- 建立 `services/m03` 以及 MVP 相关前端入口；
- 覆盖 `REQ-M03-*` 与 `REQ-MVP-1-OUTCOME` 的生命周期路径；
- 明确 `ArtifactEnvelope`、`ApprovalRequest`、`ApprovalRecord`、`DecisionRecord`、`ExecutionReceipt` 的不可变和回滚约束；
- 建立 business 接口 `IF-REST-MVP-BUSINESS` 与 `IF-UI-MVP-JOURNEY` 的验收约束（最小版本，不做最终上线承诺）。

## Non-goals

- 不发布自动化执行真值的 AI 生产行为；
- 不将本地演示状态等同于生产上线；
- 不把未通过 Gate 的演示或未恢复的回退演练视为 Done。

## Requirements and authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)

## Success metrics

- 每个 MVP1 关键对象定义有最小 CRUD 与失败场景；
- 审批与回执对象具备不变性与失效路径；
- 业务验收闭环可追溯到统一证据链（至少 Evidence/Decision/Receipt 互相关联）。

## Acceptance criteria

1. PRD 与 technical-design 与 `sprint-workflows` 条目一致，引用权威文件完整。
2. 所有 `IF-REST-M03-LIFECYCLE` 与 MVP 相关接口完成设计和测试策略定义。
3. 形成 MVP1 演示路径的最小用户旅程测试用例（含拒绝、降级、错误恢复）。
4. 在目标环境级别前置完成恢复与回滚方式定义，不允许空缺。

## Risks

- Artifact/Receipt 语义与决策记录未锁死后容易出现重复执行或审计空洞；
- 受控审批链路若缺少幂等与租约约束会出现不可恢复重复副作用；
- MVP 业务场景容易被误标记为已验收而实际缺乏目标环境证据。

## Dependencies

- `IF-REST-M03-LIFECYCLE`、`IF-REST-MVP-BUSINESS` 已在接口与需求登记中明确；
- `docs/superpowers/iterations/pi-1-control-runtime-order.md` 的 MVP1 退出条件；
- 依赖 PI-1 前两段运行与授权基础状态稳定。
