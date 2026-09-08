# SPRINT-1.2：交付 Runtime、Lease、Checkpoint、SubRun 和事件可靠性

> 状态：Runtime/Employee/Artifact 持久化、Employee lifecycle REST vertical slice、Control Plane immutable projection owner、PostgreSQL ProjectionSource、持久 Inbox/Outbox/DLQ/replay worker、Delegation REST vertical slice、M02 authoritative Runtime projection client，以及本轮 HostSession/Lease/RuntimeCommand/DLQ 权威读取面已实现并通过本地测试；独立 disposable profile 已完成 owner snapshot HTTP E2E，独立 NATS JetStream 已完成受控跨进程 E2E。正式目标环境、业务验收、VALIDATION 与 EVIDENCE_PACKAGE 仍阻断。机器 Board、Requirement 和 Interface Registry 是精确追踪权威。

## 质量与运行态快照（2026-09-08）

- 已补齐 Runtime 关键失败关闭路径：Checkpoint 不可变与幂等回放、敏感 Token 拒绝、DLQ replay/ack 的 Lease 与幂等约束、Lease 过期恢复与 epoch 单调性。
- M02 前端工作台已迁移到 authoritative Runtime typed client，读取 `HostRuntimeProjection`（`/api/v1/runtime/projections/{host_session_id}`）并展示能力可用性与恢复状态；缺少租户/双主体上下文或 HostSession 引用时不发起请求，旧 `/api/v1/m02` 集合 shim 不再作为 UI provider。
- 本轮 M02 权威读取增量已落地：`GET /api/v1/runtime/runs/{run_id}/lease`、`GET /api/v1/runtime/runs/{run_id}/leases`、`GET /api/v1/runtime/runs/{run_id}/checkpoints`、`GET /api/v1/runtime/runs/{run_id}/checkpoints/{sequence}`、`GET /api/v1/runtime/runs/{run_id}/subruns`、`GET /api/v1/runtime/runs/{run_id}/subruns/{subrun_id}`、`GET /api/v1/runtime/runs/{run_id}/commands/{idempotency_key}` 与 `GET /api/v1/runtime/dlq`。这些路径均从 PostgreSQL Runtime authority 读取，并在查询内重验 tenant、human/employee 双主体及授权/策略/关系/撤销水位；Checkpoint 只返回不可变引用，不暴露状态字节；SubRun 只返回既有不可变委托事实；DLQ 只返回绑定 Run 的脱敏事实，孤儿或不可见事件 fail-closed。
- Checkpoint 读切片按 TDD 完成：`ba9ede9` 实现，`457b457` 补齐 7 类 authority fence、不可见 Run 和可见空集合回归测试，`fc6d3b8` 同步 OpenAPI 路径白名单与 operation schema 合同；两次独立复审均 `APPROVE`（C/I/M=0/0/0）。定向 API/ledger/route/OpenAPI 测试 `27 passed, 37 skipped`，其中 authority fence 参数化测试 `7 skipped`（未设置 `METAPLATFORM_TEST_DATABASE_URL`）；Ruff、compileall、OpenAPI 与 `git diff --check` 通过，不把未执行的真实 PostgreSQL 接受测试伪造为通过。
- SubRun READ 读切片按 TDD 完成：`d193375` 增加父 Run 绑定、双主体与三水位 fail-closed 读取面，`7dd0821` 修复 live 排序测试的事务级 `now()`/UUID 非确定性；独立复审最终 `APPROVE`（C/I/M=0/0/0）。定向 API/OpenAPI/route/server/repository 测试 `27 passed, 9 skipped`，9 项 live PostgreSQL 围栏在未设置 `METAPLATFORM_TEST_DATABASE_URL` 时显式跳过；Ruff、compileall 与 `git diff --check` 通过。
- WorkItem READ foundation 按 TDD 完成：`7b8b357` 增加当前 Ledger 字段的 PostgreSQL BusinessSession 权威读取、`getWorkItem` REST/OpenAPI 面和关闭/归档 fail-closed，`19b27da` 修复 sealed principal 转发并补齐同租户错误 employee fence；独立复审 `APPROVE`（C/I/M=0/0/0）。定向 API/OpenAPI/tenant route 测试 `25 passed, 41 skipped`；真实 PostgreSQL 围栏因未设置 `METAPLATFORM_TEST_DATABASE_URL` 显式跳过。该切片不宣称 `REQ-M02-WORKITEM-READ` 完成：priority/dependency 尚无权威 Schema、创建契约与生命周期证据，后续必须单独补齐。
- WorkItem priority/dependency 增量已完成源代码契约闭环：`ba059f8`/`f7547c3` 落地 0017 迁移与租户创建者围栏，`ab3d272`/`ebccbdb`/`da1ec15` 落地 Kernel/Repository/Service、CLOSED 满足态与确定性幂等回放，`df83e74`/`d4625d0`/`0603634` 落地 REST/OpenAPI/typed frontend client、`If-Match: *` 创建闸门及依赖不可变错误。最终 scoped review `APPROVE`（C/I/M=0/0/0）；backend API/OpenAPI/route contracts `29 passed`，orchestrator package `138 passed, 133 skipped`，frontend `62 passed`，TypeScript typecheck/build、Ruff、compileall、OpenAPI parse 和 `git diff --check` 通过。`METAPLATFORM_TEST_DATABASE_URL` 未配置，live PostgreSQL 仍为 `NOT_EXERCISED`；因此 `REQ-M02-WORKITEM-READ` 的正式验收、恢复/回退与 Gate 证据仍保持开放。
- 0017 回退授权缺口已按 TDD 收口：`7f35cb1` 首先证明空 WorkItem/依赖表在无签名维护证明时错误放行，随后增加 0017→0016 的闭合 revision-pair、当前数据库/head/过期/ACL 绑定和一次性消费回执；`c7fd7e7` 修复保留回执对 0003b attestation 表的外键生命周期依赖，保留自包含不可变历史并验证深层 DROP 不被阻断。独立复审最终 `APPROVE`（C/I/M=0/0/0）；focused migration/attestation regression `31 passed, 2 skipped`，disposable PostgreSQL lifecycle `10 passed`。生产签名根、云/连接型私有/断开单元、PITR/正式回退观察和 `platform-ga` 仍为 `NOT_EXERCISED`，不宣称 Sprint Done。
- GitHub Actions `34157458045` passed for implementation commit `0603634`; documentation commit `f9dc553` also passed validation in run `34157847355`; rollback-closure documentation commit `a23f647` passed Sprint workflow validation in run `34164754473`.
- Fresh tests：后端相关套件 `1016 passed, 398 skipped`（排除需要外部 order-insight PostgreSQL 的 live suite）；Runtime API、M02 route contract 与 Runtime server 定向测试 `16 passed`；前端全量 `58 passed`；TypeScript typecheck、Vite production build、服务端 Ruff/compile 与 `git diff --check` 通过。
- GitHub Actions 主分支最近连续 Run `34112176231`、`34113584798`、`34114302850`、`34144377251`、`34144867734`、`34147155388`、`34149310050`、`34151420742` 已在干净环境通过对应提交的 Python/Node、迁移、Runtime API、治理门禁和前端验证；其中 `34151420742` 对应本轮 WorkItem READ foundation 与文档提交 `a0dfdcd`。
- 迁移链源码校验已返回 `MIGRATION_CHAIN_VALID`；0012 已落地事件可靠性表与数据库守卫，0015 已落地 Control Plane projection owner snapshot，0016 已补齐 Control Plane outbox retry-safe trigger 与幂等重试路径；其余未实现的后续 PI revision 仍不作为功能完成或生产迁移证据。
- 独立 disposable PostgreSQL（`metaplatform_runtime_task2_*`）已执行 Runtime/Employee/Artifact package live suite：`208 passed`；覆盖 0003/0003a/0003b 迁移、RLS/CAS/Lease、不可变 Artifact、动态 Assembly、维护清理和签名回滚拒绝/恢复路径。该数据库仅为测试证据，不是当前 Docker 服务的生产运行态。
- 本地 Docker 增量部署已重建 `sprint11-api`，容器为 `healthy`，`GET http://127.0.0.1:8080/healthz` 返回 `200`。
- 独立 `metaplatform-sprint12-verify3` disposable profile 已用当前 HEAD 镜像在 `127.0.0.1:18086`/`127.0.0.1:55437` 完成增量部署：迁移链到 `0016_control_plane_outbox_retry_v1`，seed 返回 Run/HostSession，`GET /healthz`、未签名 401、签名不存在 Run 404、Control Plane owner snapshot projection 200 全部通过；这是本地 disposable HTTP E2E 证据，不替代正式目标环境业务验收。该 profile 的密码和 assertion key 只允许运行时注入。
- 独立 `metaplatform-sprint12-verify4` disposable profile 已用本轮镜像在 `127.0.0.1:18087`/`127.0.0.1:55438` 完成真实 Runtime API E2E：`POST /api/v1/runtime/sessions`、`/work-items`、`/runs` 的授权/幂等/业务依赖校验，`GET /runs/{id}`、`POST /host-sessions`、`/runs/{id}/lease`、`/runs/{id}/checkpoints` 均经过 PostgreSQL；业务依赖不满足时返回稳定 `409 RUNTIME_DEPENDENCY_MISMATCH`，租约上下文正确时 checkpoint 返回 `201`。该 profile 仅为本地增量证据，不替代正式目标环境业务验收。
- 独立 NATS JetStream（`nats:2.10-alpine@sha256:b83efabe3e7def1e0a4a31ec6e078999bb17c80363f881df35edc70fcb6bb927`，仅绑定 `127.0.0.1:4223`）已执行 `scripts/run-sprint12-nats-worker-e2e.py`：发布 sequence `1`、重复发布返回同一 sequence 且 `duplicate=true`，独立 worker 进程处理一次并提交 cursor `[1]`。这是本地受控跨进程证据；正式目标环境的 NATS 身份、ACL、跨服务 PostgreSQL Inbox/DLQ 和恢复 Gate 仍未通过。
- MCP connector 已形成稳定的 `platform.bootstrap`、`platform.resume_task`、`platform.get_task_status` 与 `platform.get_artifact_link` facade；工具 schema 不暴露 tenant/主体/lease/token，缺失或不匹配上下文 fail-closed。四宿主声明与独立 Gate runner 已建立，但四个 host 当前均为 `NOT_EXERCISED`。
- Runtime 已接入显式 Control Plane owner-adapter seam：没有 owner factory 时返回 `PROJECTION_AUTHORITY_UNAVAILABLE`，不会从 Runtime ledger 伪造 UserContext/CapabilityCatalog；NATS/JetStream adapter、0012 持久 Inbox/Outbox/DLQ/replay schema、租户游标与 worker 已通过单元/集成测试，并已取得独立 NATS 受控跨进程证据。
- 当前仍等待 Keycloak/Runtime assertion 在正式目标环境的接入、正式目标环境 NATS 身份/ACL 与跨服务 Inbox/DLQ、完整业务 E2E、OpenFGA/OPA/RLS 全链路、四宿主 live Gate、真实目标环境演示、外部签字、恢复/回退演练与 Gate 证据；本快照不宣称 Sprint Done、`DELIVERABLE` 或 GA。
- 机器化 Workflow 已同步为 `IMPLEMENTATION=COMPLETED`、`TEST=COMPLETED`、`LOCAL_DEPLOYMENT=COMPLETED`；现有 `sprint-evidence-manifests.yaml` 仍绑定旧候选和旧证据，因此 `VALIDATION`、`EVIDENCE_PACKAGE` 明确保持 `BLOCKED`，旧 manifest 不作为当前候选证据复用。

### Disposable Runtime preview refresh（2026-09-08）

- 独立预览项目 `metaplatform-ontology-sprint12-preview` 使用已存在的本地 Runtime 镜像，在 `127.0.0.1:55433` 启动 PostgreSQL，并在 `127.0.0.1:18082` 启动 Runtime API；迁移和 seed 容器均以退出码 0 完成，API 与数据库 health 均为 healthy。
- `services/runtime/e2e_http.py` 对该预览执行结果为：`health=PASS`、未签名读取 `401`、签名未知 Run `404`、Control Plane owner snapshot projection `200`。
- 该预览用于本地查看和增量联调；镜像是缓存的既有 Runtime 构建，不是本次 M03 提交的完整重建。它不改变 `GOAL-SPRINT-1.2` 的 `VALIDATION`/`EVIDENCE_PACKAGE` 阻断状态，也不构成正式目标环境、Sprint Gate 或 GA 证据。

### M02 Lease update idempotency fence（2026-09-08）

- TDD RED 复现同一 Lease `PUT` 幂等键在后续 epoch 推进或租约过期后仍返回旧快照，可能绕过当前 Lease 围栏。
- 共享 `update()` 现在在重放快照前重新校验当前对象存在、tenant、Lease epoch 与过期状态；不满足时分别 fail-closed 为 `404`、`LEASE_EPOCH_MISMATCH` 或 `LEASE_EXPIRED`。M02 Lease 定向回归 2 passed，M03 回归 37 passed，Ruff 与目标 Mypy 通过。
- 该修复只收口当前 in-memory review/smoke surface 的幂等重放边界，不替代 Runtime PostgreSQL owner、双主体授权、目标环境 E2E、恢复/回退或 Gate 验收。

## Outcome

交付 Runtime、Lease、Checkpoint、SubRun 和事件可靠性

## Non-goals

不导入旧仓库代码、数据库、进程或历史验收证据。
不把文档、mock、健康检查、单元测试或 NOT_EXERCISED 解释为 Feature Done。
不建立第二套 Runtime、身份、权限、本体或 Artifact 权威。
不允许 AI 输出直接成为发布、审批或副作用事实。
不以一个宿主或拓扑的证据替代另一个。
不把计划覆盖或冻结解释为正式上线。

## Stories

- STORY-1.2-01：40 条 Requirement；唯一 DRI 为对应领域 Lead。

## DRI

- Sprint DRI：cross-functional-delivery-lead；每个 Story 保持唯一责任人。

## Requirements and dependencies

- Requirement 总数：40。
- REQ-M02-BUSINESSSESSION-CREATE, REQ-M02-BUSINESSSESSION-READ, REQ-M02-BUSINESSSESSION-UPDATE, REQ-M02-BUSINESSSESSION-RETIRE, REQ-M02-WORKITEM-CREATE, REQ-M02-WORKITEM-READ, REQ-M02-WORKITEM-UPDATE, REQ-M02-WORKITEM-RETIRE, REQ-M02-EMPLOYEERUN-CREATE, REQ-M02-EMPLOYEERUN-READ, REQ-M02-EMPLOYEERUN-UPDATE, REQ-M02-EMPLOYEERUN-RETIRE, REQ-M02-SUBRUN-CREATE, REQ-M02-SUBRUN-READ, REQ-M02-SUBRUN-UPDATE, REQ-M02-SUBRUN-RETIRE
- REQ-M02-HOSTSESSION-CREATE, REQ-M02-HOSTSESSION-READ, REQ-M02-HOSTSESSION-UPDATE, REQ-M02-HOSTSESSION-RETIRE, REQ-M02-EXECUTIONLEASE-CREATE, REQ-M02-EXECUTIONLEASE-READ, REQ-M02-EXECUTIONLEASE-UPDATE, REQ-M02-EXECUTIONLEASE-RETIRE, REQ-M02-RUNCHECKPOINT-CREATE, REQ-M02-RUNCHECKPOINT-READ, REQ-M02-RUNCHECKPOINT-UPDATE, REQ-M02-RUNCHECKPOINT-RETIRE, REQ-M02-RUNTIMECOMMAND-CREATE, REQ-M02-RUNTIMECOMMAND-READ, REQ-M02-RUNTIMECOMMAND-UPDATE, REQ-M02-RUNTIMECOMMAND-RETIRE
- REQ-M02-CAPABILITYAVAILABILITYPROJECTION-CREATE, REQ-M02-CAPABILITYAVAILABILITYPROJECTION-READ, REQ-M02-CAPABILITYAVAILABILITYPROJECTION-UPDATE, REQ-M02-CAPABILITYAVAILABILITYPROJECTION-RETIRE, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-CREATE, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-READ, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-UPDATE, REQ-M02-INBOX-OUTBOX-DLQ-VIEW-RETIRE
- 依赖只指向更早 Sprint 的 Story、Interface、migration 和批准设计，不依赖旧仓库运行态。

## File operations

- Create path:services/m02/；owner=STORY-1.2-01
- Create openapi-path:/api/v1/m02；owner=STORY-1.2-01
- Create frontend-route:/m02；owner=STORY-1.2-01
- Create path:services/runtime/；owner=STORY-1.2-01

## Execution status

- PRD/Technical-Design、Implementation、Test 和 Local Deployment 已完成受控增量验证；Runtime/Employee/Artifact 持久化、真实 PostgreSQL Runtime lifecycle REST、PostgreSQL ProjectionSource、immutable owner snapshot producer、持久事件可靠性 schema/worker、disposable Runtime API、authoritative M02 Runtime projection UI，以及 HostSession/Lease/RuntimeCommand/DLQ 权威读取面均已落地。历史 8080 M02 受控内存 shim 不再作为 Runtime provider 证据；BusinessSession/WorkItem/EmployeeRun/SubRun/HostSession/Lease/Checkpoint/RuntimeCommand 的完整 CRUD/生命周期、完整业务范围、正式目标环境和恢复/回退证据尚未完成，因此 `VALIDATION` 与 `EVIDENCE_PACKAGE` 保持阻断。
- 2026-09-07 之前的 migration-source-gap 治理记录已被当前源码状态 supersede：注册链 `0001`~`0014` 的 revision source 均已落盘，validator 返回 `MIGRATION_CHAIN_VALID`；旧记录仍保留用于审计，不能作为当前缺失事实。
- 当前修正记录：`acceptance/release/v1/evidence/governance/2026-09-07-delivery-goal-migration-source-corrected.json`；它只校正源码盘点，不把 no-op revision 或本地 shim 解释为 PI-2+ 功能或生产交付。
- 0005–0011、0013–0014 的 no-op revision 仍是后续 PI 的实现债务；0012 的事件可靠性迁移和 0015 的 projection owner 迁移已具备源码、回滚/重放约束与测试证据，但不替代后续 PI 的业务功能交付。
- 本轮缺陷闭环：首次重跑 seed 暴露 PostgreSQL BEFORE INSERT outbox trigger 与 `ON CONFLICT DO NOTHING` 的冲突，已通过 0016 retry-safe trigger、函数级既有 outbox 引用复用和 seed Run/HostSession 幂等 guard 修复；验证套件 `284 passed, 104 skipped`，未留下已知的本轮技术债务。

## Historical validation record（2026-09-02，已失效）

- 启动命令：`docker compose -f docker-compose.sprint-1.1.yml up -d`
- 健康检查：`GET /healthz` 返回 `200`
- 服务接口：`GET /api/v1/m02/businesssession`（携带 `X-Tenant-Id` / `X-Human-Subject` / `X-Employee-Subject`）返回 `200`，模块字段为 `m02`
- 后端回归：`python -m pytest mate-platform-backend/tests/test_sprint_1_1_service.py -q`，结果 `58 passed`
- 前端回归：`npm --prefix metaplatform-frontend test`，结果 `12 passed`

以上记录仅保留为历史输入，不能支持当前交付状态；当前证据以本节质量快照、最新测试输出和新的治理校正记录为准。历史 migration-source-gap 记录不提供实现、部署、恢复、回退或 Gate 证据。

## Interfaces and surfaces

- IF-REST-M02-LIFECYCLE [REST]；provider=module-M02-service；consumers=module-M02-ui, authorized-hosts；authorization=tenant, human subject, employee subject, OpenFGA, OPA, RLS。
- IF-UI-M02-WORKBENCH [UI]；provider=module-M02-frontend；consumers=authorized browser users；authorization=authorized projection plus service-side reauthorization。

## Authorization and separation of duties

- 所有数据绑定 tenant；受保护动作校验 human、employee、OpenFGA、OPA 和服务端数据范围。
- 发布、审批、执行、审计按风险分离；Secret 只保存引用且不进入模型、日志或 Artifact。

## Failing tests

- 先证明未实现路径失败；覆盖跨租户、撤销身份、过期策略、重复消息、回放和并发 Lease 的失败关闭。
- 测试执行真实边界行为，不以文档文本或 mock 存在性代替。

## Implementation

- 按 Adopt → Configure → Extend → Build 实现最小通过变更，并固定接口、制品、策略和数据水位。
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

- Goal ID: GOAL-SPRINT-1.2
- Source authority: Requirement Traceability Matrix (acceptance/release/v1/requirements.yaml) and Interface Registry (acceptance/release/v1/interface-registry.yaml); sprint assignment is in acceptance/release/v1/sprint-board.yaml.
- Evidence required: current implementation, contract/integration/E2E, security, audit, observability, recovery, rollback, and Gate evidence bound by immutable Digest references.
- Invalidation triggers: source Requirement or Interface changes, evidence expiry or revocation, candidate/Digest drift, failed recovery or rollback, or a Gate failure.
- Delivery status meaning: DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA.

## Workflow current state

- DRI/approval handoff: cross-functional-delivery-lead owns the sprint; approver roles remain product, architecture, security, data, operations, and release.
- 历史阻断记录：`acceptance/release/v1/evidence/governance/2026-09-07-delivery-goal-migration-source-gap.json`；该记录的“源文件缺失”事实已由当前源码校验 supersede，但其审计结论（不把历史证据当作当前交付证据）仍然有效。
- 当前未闭环项：正式目标环境的 Keycloak/Runtime assertion、正式目标环境 NATS 身份/ACL 与跨服务 Inbox/DLQ、OpenFGA/OPA/RLS 全链路、四宿主 live Gate、恢复/回退演练和目标环境 Gate 证据；当前状态仅可用于交付前置准备，不能标记为 `DELIVERABLE`。
- 下一步执行优先级：在真实目标环境重放 PI-1 Runtime migration 与状态恢复，生成绑定当前候选 Digest 的证据包，再进行 Sprint 验收。

## Incremental delivery: REQ-M02-WORKITEM-UPDATE

- Contract frozen in ADR `2026-09-08-runtime-work-item-priority-dependency.md`: PATCH edits only `scopes`, `budget`, `assigned_employee_instance_id`, `deadline`, and `priority`; identity and dependency edges remain immutable.
- Runtime now enforces tri-state PATCH semantics, dual-subject/tenant fences, OPEN-without-Run lifecycle, CAS/idempotency, commit-time deadline/no-Run predicates, Digest recomputation and typed invalid-update responses. REST/OpenAPI/frontend contracts are synchronized.
- Evidence: backend focused `34 passed, 3 skipped`; frontend M02 `11 passed`; OpenAPI/runtime route contracts `12 passed`; release-plan and repository-baseline validators passed. Live PostgreSQL, recovery/rollback observation, audit/outbox assertions and formal target Gates remain `NOT_EXERCISED`.
- This is an incremental implementation slice only. `REQ-M02-WORKITEM-UPDATE` and Sprint 1.2 remain formally open until the required real business E2E, security, audit, observability, recovery, rollback and current Gate evidence is available.

## Incremental delivery: REQ-M02-WORKITEM-RETIRE

- Contract frozen in ADR `2026-09-08-runtime-work-item-priority-dependency.md`: every cancel/close/archive command carries the current immutable ImpactReport Digest, `If-Match`, and `Idempotency-Key`; lifecycle state is server-derived and dependency edges remain immutable.
- Task 1 added migration `0018_runtime_work_item_lifecycle_v1`; Task 2 added locked ImpactReport computation, active Run/Lease and prerequisite fencing, CAS transitions, append-only lifecycle command replay and typed conflict codes; Task 3 synchronized REST/OpenAPI/frontend surfaces.
- TDD evidence: RED `14 failed, 28 passed`; current backend API/route contracts `42 passed`, Runtime regression `69 passed, 42 skipped`, frontend `63 passed`; TypeScript, Ruff, OpenAPI parse and diff checks passed.
- This is an incremental implementation slice only. Disposable PostgreSQL migration/lifecycle/recovery/rollback, audit/outbox exactly-once, formal target security and current Gate evidence remain `NOT_EXERCISED`; `REQ-M02-WORKITEM-RETIRE` and Sprint 1.2 remain formally open.
- Isolated PostgreSQL follow-up: migration upgrade, populated-ledger refusal, signed-attestation downgrade/re-upgrade, live cancel/archive/replay/stale-Digest, active-Run and residual-Lease rejection, unmet-dependency rejection, forged ledger INSERT rejection and two-connection concurrent cancel tests passed (`64 passed` across Runtime ledger, priority/dependency and WorkItem retire live/recovery suites). The evidence snapshot records exactly three WorkItem audit/outbox pairs and closes the JSONB typing, unauthorized lease lock, residual Lease and weak ledger-trigger authority defects. Formal target security, backup/PITR, cloud/connected-private/disconnected-cell and current Gate evidence remain open.

## Incremental delivery: M02 ImpactReport response fence

- TDD RED reproduced the M02 frontend Runtime client accepting invalid `active_run_count` values (`-1`, `NaN`, `Infinity`, and fractional numbers) from the ImpactReport response.
- `decodeWorkItemImpactReport` now requires a non-negative safe integer and maps invalid provider responses to `502 / INVALID_RUNTIME_RESPONSE`; no mutation or fallback count is produced.
- Verification: M02 focused client tests `16 passed`, full frontend suite `94 passed`, TypeScript typecheck and Vite production build passed. Independent review found C/I/M `0/0/0`.
- This is a bounded consumer decode fence only; Runtime WorkItem owner, persistence, dual-subject authorization, live PostgreSQL, recovery/rollback and current Gate evidence remain `NOT_EXERCISED`. `REQ-M02-WORKITEM-READ` and Sprint 1.2 remain formally open.

## Incremental delivery: M02 WorkItem state-version response fence

- TDD RED reproduced the M02 frontend Runtime client accepting invalid WorkItem `state_version` values (`-1`, `NaN`, `Infinity`, and fractional numbers), despite the registered OpenAPI contract requiring a non-negative integer.
- The typed decoder now shares the non-negative safe-integer guard with ImpactReport and maps invalid provider responses to `502 / INVALID_RUNTIME_RESPONSE`; no UI state or mutation is advanced from an invalid response.
- Verification: M02 focused client tests `20 passed`, full frontend suite `98 passed`, TypeScript typecheck and Vite production build passed. Independent review found C/I/M `0/0/0`.
- This is a bounded consumer decode fence only; WorkItem owner, persistence, dual-subject authorization, live PostgreSQL, recovery/rollback and current Gate evidence remain `NOT_EXERCISED`. Sprint 1.2 remains formally open.

## Incremental delivery: disposable Runtime runner port isolation

- The Sprint-1.2 disposable Runtime runner now accepts optional `-RuntimeApiPort` and `-RuntimeDbPort` parameters (defaults remain `18082` and `55433`). Compose port overrides and the HTTP E2E base URL are bound to the selected API port.
- TDD/static evidence: `scripts/tests/run-sprint12-runtime-e2e.tests.ps1` passed 9 assertions; PowerShell parsing and the bounded-process suite passed. The generated Compose project name and volume cleanup scope remain unchanged.
- This is runner ergonomics and isolation only; it does not prove a new Runtime deployment, PostgreSQL owner acceptance, business E2E, recovery/rollback or Gate completion. Existing preview services were not restarted or modified.
- The runner contract test is now executed by `.github/workflows/sprint-workflow-validation.yml`; a self-registration assertion keeps local and CI coverage aligned without launching Docker during contract validation.

## Incremental delivery: disposable Runtime database-name isolation

- The disposable Compose profile accepts `SPRINT12_RUNTIME_DB_NAME` through the runner's `-RuntimeDatabaseName` parameter; the default remains `metaplatform_runtime`.
- The selected database name is shared by PostgreSQL initialization, health checks, migration, Runtime API, and seed URLs. Runner input is restricted to a lowercase PostgreSQL identifier (maximum 63 characters), rejecting URL, whitespace, and shell-like characters before Docker starts.
- This is runner isolation support for future live WorkItem/Runtime PostgreSQL evidence only. No database was started in this change; generated project and volume cleanup scope remains unchanged, and existing preview services are not modified.

## Incremental delivery: disposable WorkItem READ probe

- The disposable seed now emits the existing `run_id` and `host_session_id` plus the created `work_item_id`, including on idempotent seed replay; the runner injects that identity into the HTTP probe.
- The probe now exercises the registered `GET /api/v1/runtime/work-items/{work_item_id}` path with signed Runtime headers, checking tenant binding, `OPEN` state, non-negative `state_version`, `NORMAL` priority, and dependency shape. It also checks unknown WorkItem `404` and cross-tenant fail-closed `401/403/404`.
- Focused probe/seed/HostSession tests pass `6`; Runtime runner authority remains `5` passed. This is disposable HTTP evidence only and does not replace formal PostgreSQL, owner, recovery/rollback or Gate acceptance.
