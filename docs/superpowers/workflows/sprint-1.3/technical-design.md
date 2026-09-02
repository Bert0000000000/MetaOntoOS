# Sprint Technical Design: SPRINT-1.3

- Sprint ID: SPRINT-1.3
- Goal ID: GOAL-SPRINT-1.3
- DRI: cross-functional-delivery-lead
- Story: STORY-1.3-01

## Authority references

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)

## Authoritative objects and lifecycle

本 Sprint 关注 `ArtifactTypeSchema`、`ArtifactEnvelope`、`ArtifactRepresentation`、`EvidenceBundle`、`ApprovalRequest`、`ApprovalRecord`、`DecisionRecord`、`ExecutionReceipt`、`ReportArtifact`、`RetentionLegalhold` 与 `MVP-1-OUTCOME` 生命周期。

权威仍在对象定义与注册表，不由文档产生或变更。

## Tenant and dual-subject authorization

- 所有 Artifact 与审批操作强制 tenant + subject 双校验；
- 对外业务入口（IF-REST-MVP-BUSINESS、IF-UI-MVP-JOURNEY）执行 failure-close；
- AI 产出仅作为候选，不直接提交最终执行结论。

## Contracts and compatibility

- `IF-REST-M03-LIFECYCLE`：Artifact/Approval/Receipt/Memo 对象生命周期；
- `IF-REST-MVP-BUSINESS`：MVP1 的业务入口；
- `IF-UI-M03-WORKBENCH`、`IF-UI-MVP-JOURNEY`：UI 可见工作流；
- 所有接口遵循注册表中的兼容策略与回退规则（rollback schema）。

## Schema and migration ownership

- 迁移链必须把本 Sprint 的对象变更明确归到对应 `ownership-matrix` 所属 story；
- 不得引入运行时 DDL 或非登记的 schema 副作用；
- Artifact 与回执对象的回退方式优先使用兼容旧版读取与可逆迁移。

## Failure behavior

- 审批拒绝时不得落盘执行副作用；
- 决策更新需基于有效签名与幂等键；
- 回执写入失败必须保证不会污染上游状态；
- MVP1 业务链路失败返回可追踪错误与可恢复动作，且写审计。

## Observability

- 指标至少覆盖：审批决策耗时、决策拒绝率、回执落库成功率、MVP1 执行成功率、Evidence 关联完整度；
- 关键异常事件保留 trace 与可追溯审计片段，支持回放验证。

## Recovery

恢复演练包括：
- 审批链路重放与决策重建；
- 证据对象与回执对象一致性校验；
- MVP1 业务失败的恢复/补偿演练；
- 关键租户隔离与可见性核验。

## Rollback

- 回滚到兼容 revision，恢复旧审批与 evidence 读取能力；
- 禁止回滚时进行运行时 schema 操作；
- 回滚成功后必须重新通过授权与安全关键指标门禁。 
