# SPRINT-1.3：交付 Artifact、审批、回执和 MVP1

> 状态：BLOCKED（GOAL-SPRINT-1.3 已 INVALIDATED）；机器 Board、Requirement 和 Interface Registry 是精确追踪权威。

## 1.3 迭代交付闭环

- PRD：已完成（`docs/superpowers/workflows/sprint-1.3/prd.md`）
- 技术设计：已完成（`docs/superpowers/workflows/sprint-1.3/technical-design.md`）
- 实现：阻断（已完成 0004 inactive schema、当前 head 迁移回放、订单 Runtime prepare/replay 的 Lease 幂等修复；M03 Artifact/Approval owner、Receipt、provider 和真实业务 E2E 尚未完成）
- 测试：阻断（disposable PostgreSQL schema 13 passed、order 14 passed、runtime 10 passed；这些是 bounded increment，不构成 Sprint/MVP1 验收）
- 本地部署：阻断（完整 Sprint 依赖链尚未可部署）
- 验证：阻断（`GOAL-SPRINT-1.3` 为 INVALIDATED，当前没有 deliverable 证据）

### Provider 前置更新（2026-09-08）

SeaweedFS 4.45 已按 immutable index Digest
`sha256:fc9f76fa993ad69966ffeb2f65d0318fcae39c6f8e20cf68ef7b3a5cb97769e5`
完成真实 loopback probe，8 项全部通过；原 4.34 的两个条件版本失败已由上游修复。该结果只解除 provider compatibility 前置阻断，尚未交付 Artifact owner、seal/lifecycle、Policy/Evidence、Approval/Receipt、双拓扑恢复或 Sprint Gate，因此 Sprint 状态保持 BLOCKED。

### M03 前端 UI 增量（2026-09-08）

`bef73c5` 为 `IF-UI-M03-WORKBENCH` 增加完整的 11 个 M03 生命周期集合选择器；`3ed0600` 增加集合切换计数刷新测试，`1160aea` 修复 POST 后集合刷新失败被成功提示覆盖的错误态竞态，`633fcd9` 修复旧集合迟到响应覆盖当前集合计数的竞态。`93666c8` 将同样的错误态保护和请求序列 fence 推广到 M01/M04/M07/M08/M09/M10/M12/M13 共用的 `LifecycleWorkspace`，并新增旧 root 探针响应回归测试。`b8084fc` 为 M03 专用工作台补齐 root 探针和集合响应体二次 fence，防止旧响应在新选择或新探针之后覆盖当前状态。`56c28c2` 将 root generation 绑定到 M03 collection 请求和 mutation refresh，防止旧集合错误态覆盖新 root 探针状态。`ab4fa49` 为 create/update/retire 的失败与网络异常路径补齐 generation 与当前集合校验，防止旧 mutation 失败覆盖新探针状态。`b1865b4` 再补齐同一集合并发 mutation 代际和共享工作台卸载清理 fence，避免旧 mutation 或卸载后响应污染当前页面。`58fa6a7` 为 M03 专用工作台补齐卸载时 root/collection/mutation 代际失效，并新增三条迟到响应回归测试。前端验证为 79 tests passed、TypeScript typecheck passed、Vite build passed；本地预览 `http://127.0.0.1:9210/m03` 返回 HTTP 200。无 M03 tenant/human/employee 联调上下文时，页面保持错误态且创建、状态变更、退役和刷新按钮禁用，未伪造成功结果。

该项是 UI review surface 的 bounded slice，不代表 REST 生命周期、Artifact owner、双主体授权、业务 E2E、目标环境部署、Sprint Gate 或 GA 已完成。详细证据见 `.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/m03-frontend-slice-report.md`。

### Runtime↔Artifact owner split（2026-09-08）

新增 `mate_tech_orchestrator.runtime.owner_split` 作为纯组合边界：Runtime issuer、transport verifier 和 Artifact owner 均为独立注入端口；请求只携带 Artifact selector、purpose 与幂等键，不接受调用方 authority claims。TDD 定向测试 4/4 通过，Runtime/Artifact 回归 72/72 通过，Ruff 与该切片 Mypy 通过。

该切片只固定调用顺序和失败关闭语义，不提供默认 issuer、签名密钥、持久化或公共路由；真实 Runtime issuer、deployment-owned verifier、Artifact owner、PostgreSQL/transport E2E、replay/revocation/recovery 和 Gate 证据仍未完成，不能解释为 Sprint、Goal 或 Feature Done。

### Decision→Artifact evidence binding（2026-09-08）

`ArtifactCoreRepository.put_decision()` 现在在当前租户事务内重新读取不可变 Artifact，并要求 Decision 的 `evidence_digests` 是该 Artifact 已绑定证据的子集；Artifact 不可见或证据未绑定时拒绝写入。新增真实 PostgreSQL 集成 RED/GREEN 测试，当前本机因未提供 `METAPLATFORM_TEST_DATABASE_URL` 而为 `1 skipped`，因此尚未形成 live acceptance 证据；现有 Runtime ledger 回归为 6 passed、40 skipped。

该变更只关闭 Decision 写入的证据绑定缺口，不代替 Artifact owner、Evidence 生命周期、Approval/Receipt、双主体 Runtime 授权、目标环境 E2E、恢复/回退或 Gate。

### Approval dual-subject reauthorization（2026-09-08）

TDD RED 暴露 `put_approval()` 的依赖查询只校验 human subject、未校验当前 employee subject 的越权路径；实现已将 `run.employee_subject_id = :employee_id` 纳入同一租户事务的重新授权条件。新增回归场景覆盖同一 human 搭配不同 employee 的拒绝路径。由于本机未提供专用 disposable PostgreSQL 验收连接，live 场景当前为 skipped，尚未宣称 GREEN 或 Gate 证据。

同一边界的幂等重放也已补充当前 Run 的双主体重验：不同 employee 重放既有 Approval 幂等键时会拒绝，不再在依赖校验前直接返回记录。该回归同样等待专用 PostgreSQL acceptance 环境。

### Executor outcome context cleanup regression（2026-09-08）

新增窄边界回归测试，验证 Executor outcome 写入失败时会清理 transaction-local role 与 Runtime identity GUC；该测试锁定现有失败关闭实现，不代表真实 executor 数据库角色、Receipt 持久化或目标环境验收已完成。

### Contract-test clock stability（2026-09-08）

修正 `test_policy_actor_assertion` 的固定测试窗口，使纯契约测试在完整套件延迟后仍保持有效期；该修正只消除测试时间漂移，不改变 Runtime assertion 的生产过期校验。

### M03 malformed request error fence（2026-09-08）

修复 M03 共享 HTTP 解析路径：非法 UTF-8 与 JSON 解码失败统一返回结构化 `400 / INVALID_JSON`，不再把底层 `UnicodeDecodeError` 文本泄漏到客户端。真实 HTTP 回归覆盖 POST 与 PUT，验证状态码、错误码和脱敏详情；M03 定向测试为 17/17，M01/M03 回归为 193/193，Ruff 通过。

该切片只收口请求解析错误边界；当前服务仍是本地 in-memory review/smoke surface，不等同于持久化 Artifact owner、OpenFGA/OPA/RLS、真实业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate 完成。

该切片随后完成类型质量收口：服务端内存记录计数与测试 fixtures 的生成器类型均已显式标注，`mypy` 对服务端与 M03 测试文件通过，M02/M03 回归为 193/193。类型修复不改变运行时路由、状态转换或授权边界。

### M03 empty-body rejection fence（2026-09-08）

修复 M03 共享 JSON 解析路径：缺少或长度为零的请求体现在统一返回 `400 / INVALID_PAYLOAD`，不会被解释为空对象并创建默认记录。真实 HTTP 回归覆盖 POST 与 PUT，并验证失败后集合计数保持不变；M03 定向测试 19/19、M02 回归 56/56，Ruff 与 mypy 通过。

该切片只收口本地 in-memory review/smoke service 的输入边界，不改变持久化 Artifact owner、OpenFGA/OPA/RLS、真实业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate 状态。

### M03 empty request-body fence（2026-09-08）

修复 M03 共享 HTTP 解析路径：`Content-Length: 0` 不再被解释为合法的空 JSON 对象，POST/PUT 空请求体统一返回 `400 / INVALID_PAYLOAD`，并验证不会新增记录或改变既有集合计数。显式的合法 JSON 对象 `{}` 仍走原有解析语义。真实 HTTP 回归为 M03 19/19、M01/M02 服务回归 176/176，Ruff 与目标服务/测试文件 Mypy 通过。

该切片仅收口空请求体输入边界；服务端仍是本地 in-memory review/smoke surface，不等同于持久化 Artifact owner、双主体授权、真实业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate 完成。服务实现与测试路径沿用 ownership matrix 中 STORY-1.3-01 的既有 owner 登记。

### M03 retire idempotent replay fence（2026-09-08）

TDD RED 证明 M03 所有 11 个已注册生命周期集合第一次 DELETE 成功后，使用同一 `Idempotency-Key` 重试会错误返回 `404 / NOT_FOUND`；这会把已完成的退役误报为失败。共享 `retire()` 路径现在为 M03 硬删除结果保存租户、集合、对象和 key 绑定的成功 tombstone，同 key 重放返回原退役结果；不同 key 或不同租户仍返回 `404 / NOT_FOUND`。真实 HTTP 回归覆盖 11 个集合与 key/租户隔离，M03 32/32、M02 focused 56/56，联合 M01/M02/M03 208/208，Ruff 与目标服务/测试 Mypy 通过。

该切片只修复已登记 `IF-REST-M03-LIFECYCLE` 的 in-memory retire 重放边界，不改变控制面硬删除 smoke 语义，也不实现 Proposed/BLOCKED Artifact content owner、真实持久化、OpenFGA/OPA/RLS、业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate。

### M03 create idempotent snapshot fence（2026-09-08）

TDD RED 复现 M03 `approvalrecord` 使用同一 create `Idempotency-Key` 时，先 PUT 更新或 DELETE 硬删除，再次 POST 会分别返回已变更记录或生成新 ID。共享 `create()` 现在保存 tenant/key/payload 绑定的深拷贝首次响应快照；同 key 重放始终返回首次结果，同 key 不同 payload 返回 `409 / IDEMPOTENCY_KEY_MISMATCH`，不同 tenant 不命中。真实 HTTP 回归新增 2 个测试；M03/M02 服务回归 212/212，Ruff 与目标服务/测试 Mypy 通过。

该切片仅修复已登记 `IF-REST-M03-LIFECYCLE` 的 in-memory create 重放边界，不改变 M01/M02 路由或既有租约语义，也不实现 Proposed/BLOCKED Artifact content owner、真实持久化、业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate。

### M03 update idempotent snapshot fence（2026-09-08）

TDD RED 复现 M03 `approvalrecord` 使用同一 PUT `Idempotency-Key` 时，后续 PUT 会使重放返回最新记录；硬删除后重放则错误返回 `404 / NOT_FOUND`。共享 `update()` 现在保存首次成功响应的深拷贝快照，并在租户/key/payload 匹配时优先重放该快照；同 key 不同 payload 仍失败关闭，不同租户不命中。真实 HTTP 回归新增 1 个测试；M03/M02 服务回归 213/213，Ruff 与目标服务/测试 Mypy 通过。

该切片仅修复已登记 `IF-REST-M03-LIFECYCLE` 的 in-memory update 重放边界，不改变 M01/M02 路由或既有租约语义，也不实现 Proposed/BLOCKED Artifact content owner、真实持久化、业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate。

### M03 tenant alias binding fence（2026-09-08）

TDD RED 复现 M03 写入同时携带冲突的 `tenant` 与 `tenant_id` 时，服务优先采用 `tenant_id` 并静默忽略另一个租户声明。共享 tenant payload 解析现在拒绝冲突别名并返回 `403 / TENANT_SCOPE_MISMATCH`；一致别名及既有跨租户隔离语义保持不变。真实 HTTP 回归新增 1 个测试；M03 `38 passed`、M02 `177 passed`，Ruff 与目标服务/测试 Mypy 通过。

该切片仅修复已登记 `IF-REST-M03-LIFECYCLE` 的 in-memory tenant binding 边界，不实现 Proposed/BLOCKED Artifact content owner、真实持久化、业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate。

### M03 create initial-status fence（2026-09-08）

TDD RED 复现 M03 CREATE 携带 `status=active/completed/retired` 时服务静默丢弃客户端状态并创建 `created` 记录。M03 CREATE 现在仅接受缺省或显式 `created`，其他初始状态统一返回 `400 / SERVER_CONTROLLED_FIELD`，且不新增记录；M01/M02 既有语义未改变。真实 HTTP 回归新增 3 个参数化案例；M03/M02 服务回归分别为 `41/177 passed`。

该切片仅修复已登记 `IF-REST-M03-LIFECYCLE` 的 in-memory 初始状态输入边界，不实现 Proposed/BLOCKED Artifact content owner、真实持久化、业务 E2E、恢复/回退、Docker Runtime 或 Sprint Gate。

## Outcome

交付 Artifact、审批、回执和 MVP1

## Non-goals

不导入旧仓库代码、数据库、进程或历史验收证据。
不把文档、mock、健康检查、单元测试或 NOT_EXERCISED 解释为 Feature Done。
不建立第二套 Runtime、身份、权限、本体或 Artifact 权威。
不允许 AI 输出直接成为发布、审批或副作用事实。
不以一个宿主或拓扑的证据替代另一个。
不把计划覆盖或冻结解释为正式上线。

## Stories

- STORY-1.3-01：44 条 Requirement；唯一 DRI 为对应领域 Lead。
- STORY-1.3-02：1 条 Requirement；唯一 DRI 为对应领域 Lead。

## DRI

- Sprint DRI：cross-functional-delivery-lead；每个 Story 保持唯一责任人。

## Requirements and dependencies

- Requirement 总数：45。
- REQ-M03-ARTIFACTTYPE-SCHEMA-CREATE, REQ-M03-ARTIFACTTYPE-SCHEMA-READ, REQ-M03-ARTIFACTTYPE-SCHEMA-UPDATE, REQ-M03-ARTIFACTTYPE-SCHEMA-RETIRE, REQ-M03-ARTIFACTENVELOPE-CREATE, REQ-M03-ARTIFACTENVELOPE-READ, REQ-M03-ARTIFACTENVELOPE-UPDATE, REQ-M03-ARTIFACTENVELOPE-RETIRE, REQ-M03-EVIDENCEBUNDLE-CREATE, REQ-M03-EVIDENCEBUNDLE-READ, REQ-M03-EVIDENCEBUNDLE-UPDATE, REQ-M03-EVIDENCEBUNDLE-RETIRE, REQ-M03-REPORTARTIFACT-CREATE, REQ-M03-REPORTARTIFACT-READ, REQ-M03-REPORTARTIFACT-UPDATE, REQ-M03-REPORTARTIFACT-RETIRE
- REQ-M03-ACTIONPLAN-CREATE, REQ-M03-ACTIONPLAN-READ, REQ-M03-ACTIONPLAN-UPDATE, REQ-M03-ACTIONPLAN-RETIRE, REQ-M03-APPROVALREQUEST-CREATE, REQ-M03-APPROVALREQUEST-READ, REQ-M03-APPROVALREQUEST-UPDATE, REQ-M03-APPROVALREQUEST-RETIRE, REQ-M03-APPROVALRECORD-USAGE-CREATE, REQ-M03-APPROVALRECORD-USAGE-READ, REQ-M03-APPROVALRECORD-USAGE-UPDATE, REQ-M03-APPROVALRECORD-USAGE-RETIRE, REQ-M03-DECISIONRECORD-CREATE, REQ-M03-DECISIONRECORD-READ, REQ-M03-DECISIONRECORD-UPDATE, REQ-M03-DECISIONRECORD-RETIRE
- REQ-M03-EXECUTIONRECEIPT-CREATE, REQ-M03-EXECUTIONRECEIPT-READ, REQ-M03-EXECUTIONRECEIPT-UPDATE, REQ-M03-EXECUTIONRECEIPT-RETIRE, REQ-M03-ARTIFACTREPRESENTATION-CREATE, REQ-M03-ARTIFACTREPRESENTATION-READ, REQ-M03-ARTIFACTREPRESENTATION-UPDATE, REQ-M03-ARTIFACTREPRESENTATION-RETIRE, REQ-M03-RETENTION-LEGALHOLD-CREATE, REQ-M03-RETENTION-LEGALHOLD-READ, REQ-M03-RETENTION-LEGALHOLD-UPDATE, REQ-M03-RETENTION-LEGALHOLD-RETIRE, REQ-MVP-1-OUTCOME
- 依赖只指向更早 Sprint 的 Story、Interface、migration 和批准设计，不依赖旧仓库运行态。

## File operations

- Create path:services/m03/；owner=STORY-1.3-01
- Create openapi-path:/api/v1/m03；owner=STORY-1.3-01
- Create frontend-route:/m03；owner=STORY-1.3-01

## Interfaces and surfaces

- IF-REST-M03-LIFECYCLE [REST]；provider=module-M03-service；consumers=module-M03-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M03-WORKBENCH [UI]；provider=module-M03-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。
- IF-REST-MVP-BUSINESS [REST]；provider=business-services；consumers=MVP frontend；authorization=tenant and dual-subject policy with failure close。
- IF-UI-MVP-JOURNEY [UI]；provider=MVP frontend；consumers=business users；authorization=tenant and dual-subject policy with failure close。

## Authorization and separation of duties

- 所有数据绑定 tenant；受保护动作校验 human、employee、OpenFGA、OPA 和服务端数据范围。
- 发布、审批、执行、审计按风险分离；Secret 只保存引用且不进入模型、日志或 Artifact。

## Failing tests

- 先证明未实现路径失败；覆盖跨租户、撤销身份、过期策略、重复消息、回放和并发 Lease 的失败关闭。
- 测试执行真实边界行为，不以文档文本或 mock 存在性代替。

## Implementation

- 按 Adopt → Configure → Extend → Build 实现最小通过变更，并固定接口、制品、策略和数据水位。
- `0004_order_insight_action_v1` 是 STORY-1.3-02 的 MVP1 订单事实 Schema；其 predecessor 为 `0003b_control_approval_owner_v1`，但不改变 Runtime、Artifact、Approval、Receipt 或 side-effect ledger 的权威。
- 副作用前重新授权，携带 Run、Lease epoch、幂等键和 Approval；AI 仅产出候选或受约束计划。

## Contract, integration, and E2E

- 每个 Surface 执行 provider/consumer contract、真实依赖集成、业务 E2E、租户安全、审计和可观测验证。
- 用户可见 Story 消费批准设计，覆盖空、加载、错误、降级、响应式、中英文和 WCAG 2.2 AA。

## Fault injection

- 注入依赖超时、NATS 重复乱序、Temporal 重试、策略撤销、Lease 过期、存储失败、网络隔离和恢复中断。

## Recovery

execute documented recovery drill and reconcile evidence
- 恢复后重验授权水位、Digest、事件迁移对账、业务不变量和 RPO/RTO。

## Rollback

restore last compatible immutable package and state
- 数据库只使用 expand/migrate/contract 与已登记 downgrade 或补偿，不执行运行时 DDL。

## Gate inputs

- GATE-1；固定 target、profile/config/policy/schema/artifact Digest、有效期、失效输入和父 Gate。
- NOT_EXERCISED 不计通过；生产类证据只能来自计划指定的真实目标环境。

## Demo and business sign-off

real integrated target-environment demonstration
- 批准角色：product-and-architecture-owner；Decision 绑定同一候选和证据 Digest。

## Done evidence

- 实现、测试、真实业务 E2E、租户安全、审计、可观测、恢复、回退和当前 Gate 全部齐全。
- 文档、代码生成、健康检查、本地演示或单元测试单独存在均不构成 Done。

## Carryover

- 未完成 Requirement 回到 Backlog，记录原因、风险、依赖、目标 Sprint 和批准的 Registry/Board 变更。
- 强制首发范围只能在 PI-1～PI-6 内显式重排，不能变成首发后、可选或永久未执行。

## Delivery goal

- Goal ID: GOAL-SPRINT-1.3
- Source authority: Requirement Traceability Matrix (acceptance/release/v1/requirements.yaml) and Interface Registry (acceptance/release/v1/interface-registry.yaml); sprint assignment is in acceptance/release/v1/sprint-board.yaml.
- Evidence required: current implementation, contract/integration/E2E, security, audit, observability, recovery, rollback, and Gate evidence bound by immutable Digest references.
- Invalidation triggers: source Requirement or Interface changes, evidence expiry or revocation, candidate/Digest drift, failed recovery or rollback, or a Gate failure.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.

## Workflow current state

- DRI/approval handoff: cross-functional-delivery-lead owns the sprint; approver roles remain product, architecture, security, data, operations, and release.
- 当前治理校正证据：`acceptance/release/v1/evidence/governance/2026-09-07-delivery-goal-migration-source-corrected.json`；原 source-gap 记录已被 supersede。
- 迁移链源码当前已登记到 `0018_runtime_work_item_lifecycle_v1` 并保持单 head；但 `0005~0014` 的占位源码只证明链源存在，不证明 PI-2+ 功能、回退、目标环境或生产就绪，因此 GOAL-SPRINT-1.3 仍为 INVALIDATED，历史交付结论不能直接复用。
- 目标环境演示、外部签字、恢复/回退演练、Gate 通过与 GA/生产部署目前仍不可用；当前状态仅可用于交付前置准备。
- 当前受控前端增量：M03 工作台对集合计数响应执行非负安全整数校验；缺失、负数、非有限值或小数进入错误态且不显示伪造的 0 计数，刷新失败会清除旧计数；root probe 也拒绝缺失、空值或非字符串 module/scope；创建响应缺少非空对象 ID 时拒绝报告成功。全前端回归为 7 files/90 passed；该增量不改变 GOAL-SPRINT-1.3 的 INVALIDATED 状态，也不替代 Artifact/Approval owner/provider、真实 E2E 或双拓扑证据。
- 下一步执行优先级：继续完成 M03 Artifact/Approval/Evidence/Receipt owner 与 provider 约束，补齐真实业务 E2E、双拓扑 recovery/rollback evidence，再按治理流程重建 GOAL-SPRINT-1.3 的可验收证据链。
