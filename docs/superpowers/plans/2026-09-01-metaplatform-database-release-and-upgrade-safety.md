# MetaPlatform 绿地数据库发布与升级安全 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Use the Sprint Board as the execution authority; this document alone cannot mark a Feature Done.

**Goal:** 从空数据库开始交付 `0001_platform_foundation` 至 `0014_deployment_operations_v1` 的唯一单头 Alembic 链，并以签名、最小权限、双拓扑、可回滚、可恢复和可审计的发布机制保障每个 PI 与最终 GA。

**Architecture:** PostgreSQL 是平台治理事实权威，Supabase Auth 从第一天起是唯一 Human 身份权威，Keycloak 只承担身份代理、Token Exchange 和 Service/Runtime Client 身份。应用镜像没有生产 DDL 权限；所有 Schema 变更只能由签名的 Alembic Job 执行。每个 PI 在功能启用前引入自己的向后兼容迁移，并产出 Cloud Preproduction 与 Connected Private Preproduction 两份独立回执。GA 消费冻结 Candidate 的完整迁移、兼容、回滚、PITR、RPO/RTO 与对账证据。

**Tech Stack:** PostgreSQL、Alembic/SQLAlchemy、Supabase Auth、Keycloak、OpenFGA、OPA、Kubernetes Job、Cosign、SLSA Provenance、SBOM、PowerShell、Pytest、OpenTelemetry。

**Spec:** docs/superpowers/specs/2026-08-31-federated-digital-employee-platform-design.md; docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md; docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md; docs/superpowers/plans/2026-09-01-metaplatform-ga-release-and-cutover.md.

## Global Constraints

- Artifact content contract round1 corrects exact M03/M12/Control command Interface annotations and machine-enforced ordered bundle pairing. No new interface, owner/DB guard weakening or implementation; Proposed/BLOCKED pending fresh rereview.

- [Artifact content owner contract](../specs/2026-09-07-artifact-content-owner-contract.md) is Proposed / BLOCKED docs/schema/RED only: PostgreSQL metadata/lifecycle + SeaweedFS null-preserving policy bytes, descriptor-only unchanged Envelope1.0, exact bundle binding/authorized reads and storage maintenance. The same Runtime/Artifact owner and planned0003b own bindings/events/state/jobs and narrowly scoped functions/grants; no source0005 or CP duplicate. Populated downgrade refuses including content jobs/blobs and deployment roles; empty maintenance requires storage inventory and retained CP denial ACLs. No migration source, implementation, Sprint/PI/Goal/Gate promotion or deployment is authorized by this note.


- 迁移链固定为：`0001_platform_foundation → 0002_control_plane_v1 → 0003_runtime_employee_artifact_core_v1 → 0003a_control_seam_canonical_v1 → 0003b_control_approval_owner_v1 → 0004_order_insight_action_v1 → 0005_application_output_v1 → 0006_skill_mcp_catalog_v1 → 0007_contract_review_v1 → 0008_action_workflow_data_knowledge_v1 → 0009_ontology_factory_v1 → 0010_ontology_quality_evolution_v1 → 0011_ontology_operations_v1 → 0012_event_inbox_dlq_v1 → 0013_memory_operations_v1 → 0014_deployment_operations_v1`。
- 不允许第二 Alembic Head、未知 `down_revision`、跨 PI 倒序、重复表/列 owner、运行时 `create_all`、应用账号 DDL 或手工生产 SQL。
- `0001_platform_foundation` 建立 Tenant、Human/Service/Runtime Subject 映射、策略水位、审计/Outbox 基础和迁移回执；它不建立另一套 Human 身份权威。
- Supabase refresh token 只存在于受治理身份边界；Runtime Token 由 Keycloak Token Exchange 签发，只携带短期、受众受限、可撤销的双主体运行声明。
- 每个 PI 必须执行 `当前 Head → 新 Head → 当前 Head → 新 Head` 的有界迁移演练；不可逆数据转换必须改为可恢复的 Expand/Backfill/Validate/Contract 分步 Story，而不是伪造 downgrade。
- Cloud Preproduction 与 Connected Private Preproduction 回执必须分别绑定 Environment、Topology、Git SHA、Migration Image Digest、Schema Digest、Candidate Digest、测试 Digest 和时间窗口；一份回执不能冒充另一份。
- Disconnected Cell 是首发和 GA 必需拓扑；生产 Profile 必须明确启用并绑定独立迁移、回滚、恢复和对账证据，未验证时首发与 GA 失败关闭。
- 迁移、回滚、恢复、对账失败均 fail closed；功能 Feature Flag 保持关闭，应用回到最近兼容镜像，不能以跳过测试或放宽权限继续。

## Canonical Revision Ownership

| Revision | PI | 唯一责任范围 | Down revision |
|---|---:|---|---|
| 0001_platform_foundation | PI-0 | Tenant、Subject 映射、策略/审计/Outbox 基础、迁移回执 | base |
| 0002_control_plane_v1 | PI-1 | User Context、授权分配、Employee/Skill/MCP 控制面元数据 | 0001_platform_foundation |
| 0003_runtime_employee_artifact_core_v1 | PI-1 | Employee/Run/Lease/Session 与 Artifact 核心 | 0002_control_plane_v1 |
| 0003a_control_seam_canonical_v1 | PI-1 | Runtime/Artifact DRI 的七个纯 canonical/transport invoker helper；无表、授权事实或 mutation grants | 0003_runtime_employee_artifact_core_v1 |
| 0003b_control_approval_owner_v1 | PI-1 | 计划中的独立 Evidence/Approval owner、CP 扩展及 effect/use/Receipt 原子边界；未实现，见 ADR blocker | 0003a_control_seam_canonical_v1 |
| 0004_order_insight_action_v1 | PI-1 | 订单洞察、证据、建议、确认与执行台账 | 0003b_control_approval_owner_v1 |
| 0005_application_output_v1 | PI-2 | 应用、页面、输出模板与 Representation | 0004_order_insight_action_v1 |
| 0006_skill_mcp_catalog_v1 | PI-2 | Skill/Capability 与 MCP Catalog | 0005_application_output_v1 |
| 0007_contract_review_v1 | PI-3 | 合同版本、审查运行、发现项与报告引用 | 0006_skill_mcp_catalog_v1 |
| 0008_action_workflow_data_knowledge_v1 | PI-3 | Action/Workflow、Data Product、Knowledge 治理事实 | 0007_contract_review_v1 |
| 0009_ontology_factory_v1 | PI-4 | 语义抽取、Proposal/Approval、Package 与发布台账 | 0008_action_workflow_data_knowledge_v1 |
| 0010_ontology_quality_evolution_v1 | PI-4 | 本体质量评估、演化订阅与演化运行 | 0009_ontology_factory_v1 |
| 0011_ontology_operations_v1 | PI-5 | 漂移、影响、回归、回滚与分析任务 | 0010_ontology_quality_evolution_v1 |
| 0012_event_inbox_dlq_v1 | PI-5 | Outbox/Inbox/DLQ 与安全重放 | 0011_ontology_operations_v1 |
| 0013_memory_operations_v1 | PI-5 | 记忆候选、审核、冲突、撤销、删除与恢复 | 0012_event_inbox_dlq_v1 |
| 0014_deployment_operations_v1 | PI-6 | 环境、发布、Gate、备份恢复与运营审计 | 0013_memory_operations_v1 |

`0003a` 是 [Control seam ADR](../../adr/2026-09-06-control-approval-owner-seam.md#canonical-compatibility-decision-bounded-source-adapter-pending-review)
定义的 additive compatibility dependency，owner=STORY-1.2-01；保留 0003
原始源码、领域权威和历史 Digest。计划中的 0003b 负责 owner 增量；降级 0004 到 0003b 只移除订单对象；
降级 0003a 到 0003 则先停用其消费者，再按反向依赖删除七个 helper。
0003b 的 producer/Artifact 读取与降级契约由 [Proposed prerequisite contract](../specs/2026-09-07-control-policy-producer-contract.md) 定义：有事实/活动消费者时原子拒绝降级，运行回退保留 0003b Schema/拒绝边界；仅空库维护态可降到 0003a，保留签名 release manifest 登记的 app-denial ACL，禁止中间态发布。独立审查、真实 PG 回退/重放与实现仍 BLOCKED，不创建空迁移。
I1 契约纠正将 policy_test_attestation_links、受限 link/query 函数和 CP version
复合引用约束纳入同一计划中的 0003b。关联在 Evidence 后创建，不回填 PolicyVersion；
任何关联事实存在时保留 populated downgrade refusal。0003b 源码已存在，完整 owner 验收仍未完成。
规划链共 16 项，目前源码存在到 0004；0005–0014 的源码缺口仍由
完整 source validator 明确拒绝，文档/局部兼容通过不等于完整迁移链或部署完成。
该默认校验覆盖最终发布清单，不提供 PI 范围参数。Task 4 的 PI-1 Head 是 0004，
未来 PI 的源码缺口不能单独证明 PI-1 迁移执行失败；当前 PI 仍需自己的升级、兼容、
回退、重放和双拓扑证据。历史 INVALIDATED 证据保留，不能仅凭源码存在恢复可交付状态。

### Task 1: 固化迁移链契约与 `0001` 平台基础

**Files:**
- Create: `acceptance/release/v1/migration-chain.schema.json`
- Create: `acceptance/release/v1/migration-chain.yaml`
- Create: `mate-platform-backend/alembic/versions/0001_platform_foundation.py`
- Create: `mate-platform-backend/tests/migrations/test_0001_platform_foundation.py`
- Create: `mate-platform-backend/tests/migrations/test_canonical_migration_chain.py`
- Create: `scripts/validate-migration-chain.ps1`
- Modify: `acceptance/release/v1/ownership-matrix.yaml`

**Interfaces:**
- Produces: `MigrationRevision { revision, down_revision, introduced_pi, owner, owned_objects, reversible, rollback_strategy }`。
- Produces: `MigrationReceipt { topology, environment, from_revision, to_revision, migration_image_digest, schema_digest, candidate_digest, test_digest, started_at, completed_at, status, signatures }`。

- [ ] 写失败测试：拒绝多 Head、缺失 Revision、错误 Down Revision、PI 倒序、重复对象 owner、`base` 之外的起点与应用运行时 DDL。
- [ ] 实现 `migration-chain.schema.json` 和精确 `0001–0014` 清单；validator 必须同时检查 Alembic 源码常量与 Ownership Matrix。
- [ ] 实现 `0001_platform_foundation`，只创建平台公共 Tenant/Subject/Policy/Audit/Outbox/Receipt 基础，启用 Tenant RLS，并提供有界 downgrade。
- [ ] 运行：`mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/tests/migrations/test_0001_platform_foundation.py mate-platform-backend/tests/migrations/test_canonical_migration_chain.py -q`。
- [ ] 运行：`pwsh -File scripts/validate-migration-chain.ps1 -Chain acceptance/release/v1/migration-chain.yaml`；预期唯一 Head 为 `0014_deployment_operations_v1`。
- [ ] 提交：`git commit -m "feat(database): establish greenfield migration authority"`。

### Task 2: 交付签名、最小权限、一次性迁移 Job

**Files:**
- Create: `infra/helm/charts/database-migration/`
- Create: `infra/policies/database-migration.rego`
- Create: `scripts/build-migration-image.ps1`
- Create: `scripts/run-signed-migration.ps1`
- Create: `mate-platform-backend/tests/security/test_migration_role_permissions.py`
- Create: `acceptance/gates/database-migration-job.schema.json`

**Interfaces:**
- Consumes: frozen Candidate Digest、Migration Image Digest、目标 Revision、Topology 和 Environment。
- Produces: 签名的 MigrationReceipt；运行账号只获得目标 Schema 所需 DDL，应用账号保持 DML/RLS 权限。

- [ ] 写失败测试：应用账号执行 DDL、未签名镜像、浮动 Tag、Candidate/Migration Digest 不匹配、重复 Job、越界数据库目标均被拒绝。
- [ ] 构建只读根文件系统、非 Root、网络 allowlist、短期凭据、超时和并发锁的 Kubernetes Job；凭据只从 External Secret 注入。
- [ ] OPA 校验签名、SBOM、Provenance、目标环境、允许 Revision 区间和审批；Job 成功后立即撤销临时 DDL 角色。
- [ ] 运行：`pwsh -File scripts/build-migration-image.ps1 -VerifySignature -VerifySbom`。
- [ ] 运行：`mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/tests/security/test_migration_role_permissions.py -q`。
- [ ] 提交：`git commit -m "feat(database): add signed least privilege migration job"`。

### Task 3: 从首日建立 Supabase Auth → Keycloak 单一身份链

**Files:**
- Create: `infra/helm/charts/supabase-auth/values.yaml`
- Create: `infra/helm/charts/keycloak/values.yaml`
- Create: `infra/keycloak/realm/identity-broker.json`
- Create: `mate-platform-backend/services/auth-service/src/mate_auth_service/supabase_broker.py`
- Create: `mate-platform-backend/services/auth-service/tests/test_supabase_keycloak_chain.py`
- Create: `mate-platform-backend/tests/security/test_runtime_token_claims.py`
- Create: `acceptance/gates/identity-supabase-keycloak.yaml`

**Interfaces:**
- Human identity key: `(issuer, sub)`，Issuer 固定为受信 Supabase Project。
- Runtime Token: `{ iss, sub, tenant_id, actor_id, employee_id, run_id, lease_id, aud, exp, jti, policy_watermark, assignment_watermark }`。

- [ ] 写失败测试：非 Supabase Human Issuer、刷新令牌进入 Runtime、无 Tenant/Actor/Employee/Run/Lease、过期/撤销 Token、错误 Audience、跨租户 Subject 映射全部被拒绝。
- [ ] 配置 Supabase MFA、会话撤销与签名密钥轮换；Keycloak 只代理登录并签发 Service/Runtime Token，不保存第二套 Human 密码或权限事实。
- [ ] Token Exchange 在签发前读取当前 Tenant Membership、Employee Assignment、Run/Lease、Policy/Assignment Watermark；任一过期即 fail closed。
- [ ] 运行：`mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/auth-service/tests/test_supabase_keycloak_chain.py mate-platform-backend/tests/security/test_runtime_token_claims.py -q`。
- [ ] 运行真实撤销/MFA/密钥轮换/跨租户 E2E 并写入当前 Candidate Digest 的 Gate 回执。
- [ ] 提交：`git commit -m "feat(identity): establish supabase keycloak authority chain"`。

### Task 4: 按 PI 执行双拓扑升级、兼容与回滚

**Files:**
- Create: `scripts/test-database-release.ps1`
- Create: `mate-platform-backend/tests/compatibility/test_database_n_minus_one.py`
- Create: `mate-platform-backend/tests/recovery/test_database_release_rollback.py`
- Create: `acceptance/release/v1/migration-receipts.schema.json`
- Create: `acceptance/release/v1/migration-receipts/`
- Modify: `acceptance/release/v1/sprint-board.yaml`

**Interfaces:**
- PI Heads: PI-0=`0001`、PI-1=`0004`、PI-2=`0006`、PI-3=`0008`、PI-4=`0010`、PI-5=`0013`、PI-6=`0014`。
- 每个 PI 产生 `{cloud-preproduction, connected-private-preproduction}` 两份独立回执；回执不能跨环境、跨 Candidate 或跨 Migration Image 复用。

- [ ] 写失败测试：缺失拓扑回执、回执过期、错误 Candidate、N/N-1 Schema 不兼容、Feature 早于 Revision 激活、降级后无法读取、回滚重复副作用均阻断 PI Gate。
- [ ] Runner 对每个 PI 创建预迁移快照，应用 `当前 Head → PI Head`，启动 N 与 N-1 兼容客户端，执行读写/事件/API 契约，对账，再执行 `PI Head → 当前 Head → PI Head`。
- [ ] 每个新列先 Nullable/双写/回填/校验，再由后续独立 Story 收紧；每个事件 Schema 保留 N/N-1 消费者契约。
- [ ] 运行示例：`pwsh -File scripts/test-database-release.ps1 -FromRevision 0006_skill_mcp_catalog_v1 -ToRevision 0008_action_workflow_data_knowledge_v1 -Topology cloud-preproduction -ExerciseRollback -RequireNMinusOne`。
- [ ] 对 Connected Private Preproduction 重复同一 Candidate 与 Migration Image；比较 Schema Digest、约束、RLS、行数/校验和和回执签名，但保持环境身份独立。
- [ ] 提交：`git commit -m "test(database): prove per pi topology upgrade safety"`。

### Task 5: 交付备份、PITR、RPO/RTO 与迁移后对账

**Files:**
- Create: `scripts/test-database-recovery.ps1`
- Create: `mate-platform-backend/tests/recovery/test_postgres_pitr.py`
- Create: `mate-platform-backend/tests/recovery/test_post_migration_reconciliation.py`
- Create: `acceptance/gates/database-recovery.schema.json`
- Create: `acceptance/gates/database-recovery.yaml`
- Modify: `acceptance/release/v1/production-profile.yaml`

**Interfaces:**
- Produces: `RecoveryReceipt { topology, backup_digest, wal_boundary, restore_environment, restored_revision, rpo_seconds, rto_seconds, reconciliation_digest, status, signatures }`。

- [ ] 写失败测试：无预迁移快照、WAL 缺口、未加密备份、同环境覆盖恢复、跨 Tenant 数据、恢复后 Schema/行数/台账不一致均失败。
- [ ] 在隔离恢复环境执行全量备份 + WAL/PITR；恢复凭据、对象存储与密钥分离，生产数据库不被原地覆盖。
- [ ] 对账 Tenant、Subject 映射、Run/Lease、Approval/Consumption、Artifact、Ontology Release、Inbox/Outbox/DLQ、Memory Tombstone 与 Deployment Gate 的行数和业务 Digest。
- [ ] 注入迁移中断、节点故障、WAL 延迟和恢复重试；证明 RPO/RTO 达到 Production Profile 声明且没有重复业务副作用。
- [ ] 运行：`pwsh -File scripts/test-database-recovery.ps1 -Topology cloud-preproduction -RequirePitr -RequireReconciliation`，并在 Connected Private Preproduction 独立执行。
- [ ] 提交：`git commit -m "test(database): prove pitr reconciliation and recovery objectives"`。

### Task 6: 将数据库证据接入 PI Gate 与 Platform GA

**Files:**
- Create: `scripts/verify-database-release-evidence.ps1`
- Create: `mate-platform-backend/tests/acceptance/test_database_release_receipts.py`
- Modify: `acceptance/release/v1/requirements.yaml`
- Modify: `acceptance/release/v1/interface-registry.yaml`
- Modify: `acceptance/release/v1/final-candidate.yaml`
- Modify: `acceptance/release/v1/promotion-evidence.yaml`
- Create: `acceptance/platform-ga.yaml`

**Interfaces:**
- Consumes: 当前 Candidate 的迁移链、双拓扑 MigrationReceipt、N/N-1、PITR、RPO/RTO、对账和身份 Gate。
- Produces: `database-release-safety=PASSED|FAILED`；Platform GA 只能消费 `PASSED` 且所有 Digest 与 Frozen Candidate 一致的回执。

- [ ] 写失败测试：任何 Revision/PI 缺失、任一 Topology 缺失、证据过期、Digest 不一致、签名无效、RPO/RTO 超标、身份 Gate 失败都使 `platform-ga` 失效。
- [ ] 将七个 PI Phase 绑定到各自 Head：`pi0-foundation`、`pi1-control-runtime-order`、`pi2-application-skill-mcp`、`pi3-contract-action-data-knowledge`、`pi4-ontology-factory-evolution`、`pi5-ontology-operations-events-memory`、`pi6-deployment-operations`。
- [ ] 冻结 Final Candidate 后重新运行 `base → 0014_deployment_operations_v1 → bounded rollback → 0014_deployment_operations_v1`、N/N-1、PITR 和对账；预冻结回执不可复用。
- [ ] 运行：`pwsh -File scripts/verify-database-release-evidence.ps1 -Candidate acceptance/release/v1/final-candidate.yaml -RequireAllPi -RequireBothTopologies`。
- [ ] 运行：`mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/tests/acceptance/test_database_release_receipts.py -q`。
- [ ] 提交：`git commit -m "feat(release): gate ga on database safety evidence"`。

## Exit Criteria

- 一个空 PostgreSQL 实例可通过签名最小权限 Job 从 `base` 升级到 `0014_deployment_operations_v1`，并且 Alembic 只有一个 Head。
- `0001–0014` 的 Revision、Down Revision、PI、对象 owner 与各工程计划完全一致；不存在手工生产 DDL 或应用运行时建表。
- Supabase Auth 是唯一 Human 身份权威；Keycloak 代理与 Runtime Token Exchange 的 MFA、撤销、租户隔离、Audience、过期和 Watermark 经过真实测试。
- 七个 PI 都具有 Cloud Preproduction 与 Connected Private Preproduction 的当前、签名、不可互换的升级/回滚回执。
- 最终 Candidate 已完成全链升级/回滚/重放、N/N-1、PITR、RPO/RTO 与业务对账；任何证据缺失都会使 `database-release-safety` 和 `platform-ga` 变为 FAILED。
