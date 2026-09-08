# MVP 01 Order Insight and Action Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让一名数字员工从真实订单生成可追溯报告和独立 ActionPlan，并在人工确认后以 Lease fencing 和幂等约束执行一次可逆跟进动作。

**Architecture:** 基于 `0003_runtime_employee_artifact_core_v1` 提供的 Runtime、员工和 Artifact 权威，通过受治理订单连接器建立订单领域仓储、证据映射和副作用台账。MVP 首先支持一个稳定 MCP 入口；LiteLLM、NATS、Memory Adapter、Jena、Trino 等只有业务需要时才接入，生产 Gate 独立验收。

**Tech Stack:** Python 3.12、Pydantic 2、FastAPI、SQLAlchemy、Alembic、PostgreSQL、MCP、React/Vite、Playwright。

**Spec:** `docs/superpowers/specs/2026-08-31-federated-digital-employee-platform-design.md`

## Global Constraints

- `Tenant Employee Runtime` 是 Session、WorkItem、Run 和 Lease 的唯一状态权威。
- 所有状态变更提交 `expected_state_version`；所有副作用提交 `run_id + lease_id + lease_epoch + idempotency_key`。
- `ReportArtifact`、`ActionPlan`、`ApprovalRecord` 和 `ExecutionReceipt` 各自不可变并以 SHA-256 Digest 互相引用。
- 业务对象授权在订单服务端完成；请求体中的 tenant、actor 或 employee 不能成为授权事实。
- MVP1 只执行可逆的 `follow_up_payment`，不执行扣款、取消、退款或外部通知。
- 生产路径不得调用 `create_all()`；schema 只由 Alembic 管理。
- Supabase Auth 是人类身份权威，Keycloak 只签发受约束 Runtime Token；MVP 不建立备用身份路径。

## Current bounded workflow increment

- The disposable MVP PostgreSQL runner now replays the current Alembic `head`, provisions the projection-owner role, and seeds only ephemeral paired quiescence attestations needed to exercise the guarded 0018/0017 rollback path. Its schema/order/runtime suites currently record 13/14/10 passed with zero skips; task-local containers, volumes, and networks are removed after each run.
- `OrderRuntimeAdapter.prepare()` now reads the current Runtime Lease before acquiring one, so an identical preparation replay reuses the active Lease/epoch instead of advancing the Run epoch. Focused adapter coverage is 8 passed, including a replay regression.
- This increment closes runner authority and prepare replay behavior only. Provider authorization, approval/evidence/receipt owner integration, real source-system E2E, recovery/rollback target evidence, and PI/Gate acceptance remain open; no Feature Done or deployment claim is made.

---

## File Structure

- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee/contracts.py`: Employee/Session/Run/Lease 的稳定 Pydantic 契约。
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact/contracts.py`: 四类不可变 Artifact 契约和 Digest 计算。
- `mate-platform-backend/alembic/versions/0004_order_insight_action_v1.py`: 订单、订单证据、行动请求和订单副作用事实的唯一生产迁移，down_revision 为 `0003b_control_approval_owner_v1`；Runtime/Artifact 领域权威仍由 0003 提供，0003a 仅提供纯兼容 helper。
- `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/runtime/repository.py`: CAS、Lease 和副作用台账。
- `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/order_review/artifacts.py`: EvidenceBundle 到权威对象链的映射。
- `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/tools/employee_runtime.py`: `employee.bootstrap`、`employee.resume`、订单查询和确认元工具。
- `metaplatform-frontend/packages/shared/src/renderers/ArtifactEnvelopeRenderer.tsx`: JSON/Markdown/HTML 统一查看器。
- `metaplatform-frontend/apps/web/src/pages/superai/OrderReviewPage.tsx`: 订单报告、ActionPlan、确认/拒绝和回执页面。

### Task 1: 固化订单场景对 Runtime 与不可变 Artifact 的契约消费

**Files:**
- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime/contracts.py`
- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact/contracts.py`
- Create: `mate-platform-backend/packages/mate-kernel/pyproject.toml`
- Create: `mate-platform-backend/uv.lock`
- Create: `mate-platform-backend/tests/conformance/employee_runtime/test_digest_vectors.py`
- Create: `mate-platform-backend/tests/conformance/employee_runtime/test_runtime_claims.py`
- Create: `mate-platform-backend/tests/conformance/employee_runtime/test_approval_single_use.py`
- Create: `mate-platform-backend/tests/conformance/employee_runtime/test_lease_fencing.py`
- Create: `mate-platform-backend/tests/conformance/employee_runtime/test_error_contract.py`
- Create: `mate-platform-backend/tests/conformance/employee_runtime/vectors/artifact-digests.json`
- Create: `mate-platform-backend/tests/conformance/employee_runtime/vectors/errors.json`
- Test: `mate-platform-backend/packages/mate-kernel/tests/test_employee_runtime_contracts.py`
- Test: `mate-platform-backend/packages/mate-kernel/tests/test_artifact_contracts.py`

**Interfaces:**
- Consumes: Runtime plan-owned `RunContext`, `LeaseToken`, `ArtifactEnvelope`, `ReportArtifact`, `ActionPlan`, `ApprovalRecord`, `ExecutionReceipt` and `content_digest(...)`.
- Produces: order-specific conformance vectors and schemas that bind report evidence, ActionPlan parameters, Approval and Receipt Digests without redefining shared objects.

- [ ] **Step 1: Write the failing contract tests**

```python
def test_lease_rejects_non_positive_epoch() -> None:
    with pytest.raises(ValidationError):
        LeaseToken(run_id=RUN, lease_id=LEASE, lease_epoch=0)

def test_approval_binds_plan_and_evidence_digests() -> None:
    approval = ApprovalRecord(
        approval_id=APPROVAL,
        action_plan_digest="a" * 64,
        parameters_digest="c" * 64,
        evidence_snapshot_digest="b" * 64,
        policy_version="order-v1",
        approver_subject="user:42",
        expires_at=frozen_clock.now() + timedelta(hours=24),
        allowed_uses=1,
    )
    assert approval.action_plan_digest != approval.evidence_snapshot_digest

def test_object_null_and_omitted_match_but_array_null_differs() -> None:
    assert digest({"note": None, "items": []}) == digest({"items": []})
    assert digest({"items": [None]}) != digest({"items": []})
```

- [ ] **Step 2: Run the tests and verify contract imports fail**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-kernel/tests/test_employee_runtime_contracts.py mate-platform-backend/packages/mate-kernel/tests/test_artifact_contracts.py -q`

Expected: FAIL because order-specific conformance vectors and Artifact payload schemas are absent.

- [ ] **Step 3: Implement order-specific schema bindings and golden vectors**

```python
class OrderInsightPayload(BaseModel):
    model_config = ConfigDict(frozen=True)
    order_ref: str
    evidence_digests: tuple[str, ...]
    constraint_digests: tuple[str, ...]
    recommendations: tuple[str, ...]
```

Reuse the shared Runtime/Artifact contracts without copying their implementation. Add order payload schemas and golden vectors for key ordering, Unicode, numeric, UTC time, object null/omitted and array behavior; Python and TypeScript consume the same vectors. Run the shared conformance suite through the order adapter fixture so Runtime Token claims, Run transitions, one-use Approval, Lease fencing and public errors stay identical.

- [ ] **Step 4: Run kernel tests and type checks**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-kernel/tests/test_employee_runtime_contracts.py mate-platform-backend/packages/mate-kernel/tests/test_artifact_contracts.py mate-platform-backend/tests/conformance/employee_runtime -q`

Expected: PASS.

- [ ] **Step 5: Commit the stable contracts**

```bash
git add mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/pyproject.toml mate-platform-backend/uv.lock mate-platform-backend/packages/mate-kernel/tests/test_employee_runtime_contracts.py mate-platform-backend/packages/mate-kernel/tests/test_artifact_contracts.py mate-platform-backend/tests/conformance/employee_runtime
git commit -m "test(order): bind order payloads to runtime artifact contracts"
```

### Task 2: 用 Alembic 建立订单洞察与行动 Schema

**Files:**
- Create: `mate-platform-backend/alembic/versions/0004_order_insight_action_v1.py`
- Create: `mate-platform-backend/docker-compose.test-postgres.yml`
- Create: `scripts/test-mvp-postgres.ps1`
- Create: `mate-platform-backend/services/order-insight/src/mate_order_insight/repository.py`
- Create: `mate-platform-backend/services/order-insight/src/mate_order_insight/evidence.py`
- Create: `mate-platform-backend/services/order-insight/tests/test_order_repository_postgres.py`
- Create: `mate-platform-backend/tests/architecture/test_order_review_schema_authority.py`

**Interfaces:**
- Consumes: Task 1 UUID and Digest fields.
- Consumes: revision `0003_runtime_employee_artifact_core_v1` and its employee, Runtime, Artifact, approval-consumption and side-effect authorities.
- Produces: order tables `orders`, `order_source_snapshots`, `order_evidence_links`, `order_action_requests` and `order_action_effects`; `orders` is an external order reference projection only, and the order service never re-owns shared Runtime or Artifact tables.

- [ ] **Step 1: Write the migration authority test**

```python
def test_order_repository_never_creates_production_schema() -> None:
    source = Path(ORDER_REPOSITORY).read_text(encoding="utf-8")
    assert "create_all(" not in source
    assert "0004_order_insight_action_v1" in migration_names()
```

- [ ] **Step 2: Run the test and confirm it finds `create_all()`**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/tests/architecture/test_order_review_schema_authority.py -q`

Expected: FAIL because the greenfield order repository and revision do not exist.

- [ ] **Step 3: Implement upgrade and downgrade with constraints**

The migration references immutable EmployeeVersion, Assignment, Run and Artifact Digests from revision 0003 and creates only the order-owned tables. Its immediate predecessor is planned additive owner revision 0003b (which follows pure-helper revision 0003a); it must not create a sibling head from 0003. Add tenant RLS, source-system provenance, unique `(tenant_id, source_system, source_order_id, source_version)` snapshots and unique `(tenant_id, run_id, idempotency_key)` action effects. Business order data remains in its source system or governed federation; the platform stores only the approved snapshot/evidence/effect facts needed for the Run. Bounded downgrade targets 0003b, removing only revision 0004 objects and leaving shared Runtime/Artifact facts and canonical helpers plus approval owner facts intact.

```python
revision = "0004_order_insight_action_v1"
down_revision = "0003b_control_approval_owner_v1"
op.create_unique_constraint(
    "uq_order_snapshot_source_version",
    "order_source_snapshots",
    ["tenant_id", "source_system", "source_order_id", "source_version"],
)
```

- [ ] **Step 4: Remove runtime DDL and validate on a fresh PostgreSQL database**

The compose file pins PostgreSQL 17 by image digest, defines the `meta` user/database, healthcheck and a named volume used only by this test project. It binds only `127.0.0.1:${MVP_POSTGRES_BIND_PORT:-55432}`; the runner selects an unused loopback port for every invocation and never references a developer database volume. `test-mvp-postgres.ps1` owns the complete live-suite lifecycle: it creates a unique compose project, starts PostgreSQL, sets `DATABASE_URL` and `ORDER_INSIGHT_POSTGRES_URL` in the same process, applies Alembic from the backend directory, runs only the named allowlisted suite, emits and checks JUnit XML, rejects any skipped required-live test, and verifies removal of its exact project containers, network, volume and temporary output directory in `finally`. It accepts `schema`, `runtime`, `authorization`, `order`, `ontology-factory`, `events` and `drift` suites; it never points at a developer database.

Run: `pwsh -File scripts/test-mvp-postgres.ps1 -Suite schema`

Expected: upgrade succeeds twice only when the second run is a no-op; `alembic downgrade 0003b_control_approval_owner_v1` followed by `upgrade 0004_order_insight_action_v1` succeeds for the bounded order migration replay, preserving 0003 facts, 0003a helpers and 0003b owner facts; Runtime/Artifact contracts and order PostgreSQL tests run with zero skip. The order service cannot mutate employee, Run, Lease, Approval or Artifact authority rows.

Expected: one published EmployeeVersion can be instantiated and assigned; a second mutation of that version is rejected; importing the same external employee reference twice produces one idempotent subject-link row; DW write attempts are rejected.

Expected: on success or failure only the runner's uniquely named test project and test volume are removed.

- [ ] **Step 5: Commit the schema authority change**

```bash
git add mate-platform-backend/alembic/versions/0004_order_insight_action_v1.py mate-platform-backend/docker-compose.test-postgres.yml scripts/test-mvp-postgres.ps1 mate-platform-backend/services/order-insight mate-platform-backend/tests/architecture/test_order_review_schema_authority.py
git commit -m "feat(order): add order insight and action schema"
```

### Task 3: 将订单行动适配到 Runtime CAS、Lease fencing 与副作用台账

**Files:**
- Create: `mate-platform-backend/services/order-insight/src/mate_order_insight/runtime_adapter.py`
- Test: `mate-platform-backend/services/order-insight/tests/test_runtime_adapter_postgres.py`
- Test: `mate-platform-backend/services/order-insight/tests/test_runtime_adapter_live.py`

**Interfaces:**
- Consumes: the current RuntimeService `create_business_session`, `create_work_item`, `create_run`, `open_host_session`, `get_lease`, `acquire_lease` and `assert_current_lease` APIs.  `RunContext` maps to the Runtime-issued BusinessSession/WorkItem/EmployeeRun/HostSession/Lease facts; `attach_host_session` maps to `open_host_session`.
- Produces in this bounded slice only: `OrderRuntimeAdapter.prepare(context: OrderWorkContext) -> OrderWorkContext`, carrying the Runtime-issued IDs and current Lease.  It does not produce `execute_confirmed_action`, an Approval consumption, a side-effect ledger fact or an ExecutionReceipt.

- [x] **Step 1: Write prepare-only Runtime adapter tests**

```python
def test_prepare_creates_runtime_facts_and_validates_the_new_lease(runtime):
    prepared = OrderRuntimeAdapter(runtime).prepare(order_context())
    assert prepared.lease is not None
    assert runtime.calls == [
        "create_business_session", "create_work_item", "create_run",
        "open_host_session", "get_lease", "acquire_lease", "assert_current_lease",
    ]

def test_prepare_rejects_blank_order_ref_before_runtime_calls(runtime):
    with pytest.raises(ValueError):
        OrderRuntimeAdapter(runtime).prepare(order_context(order_ref=" "))
    assert runtime.calls == []
```

- [x] **Step 2: Run the focused prepare tests and verify the adapter is absent**

Run (historical RED): `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/order-insight/tests/test_runtime_adapter_postgres.py -q`

Expected at the RED stage: FAIL because the order Runtime adapter does not exist; the current implementation rerun is recorded below.

- [x] **Step 3: Implement the prepare-only order adapter over Runtime fencing**

Call the Runtime service only through the seven mapped APIs; do not issue SQL against Runtime-owned tables from the order service.  The adapter requires the typed `RuntimeService`, derives a bounded idempotency key from tenant, human/employee subject, correlation, authorization Digest, all three authorization watermarks, user-context projection Digest and order reference, validates the complete returned Runtime object graph, then immediately revalidates the Lease.  A blank reference, invalid service, mixed Runtime graph or lease assertion failure is fail-closed.

This is not action execution.  External Provider dispatch, Approval consumption, side-effect reservation/finalization, `INDETERMINATE` reconciliation and Receipt production remain blocked on the shared owner seam.

Current execution dependency audit: reservation and completion are implemented
by `ArtifactCoreRepository`, not `RuntimeRepository` or `RuntimeService`.
The legacy reservation path uses advisory locks and ledger counts for Approval
usage; it does not implement the planned `approval_usage_state` and append-only
`approval_consumption` chain. The 0004 order role has SELECT only on its five
fact tables and no fenced writer. Complete the shared Artifact storage/seal,
independent policy Evidence, Approval producer/consumption and authenticated
executor boundaries before wiring the business write. Calling the legacy
reservation methods alone cannot satisfy `execute_once` or the MVP outcome.

- [x] **Step 4: Run focused unit and isolated Runtime checks separately**

Focused unit run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/order-insight/tests/test_runtime_adapter_postgres.py -q`

Isolated Runtime runner: `pwsh -File scripts/test-mvp-postgres.ps1 -Suite runtime`

Expected: PASS with no skipped focused unit test; the isolated runner adds the real RuntimeService/RuntimeRepository principal-boundary rejection on disposable PostgreSQL and performs exact cleanup.  The current run records **10 passed / 0 failed / 0 skips** and proves identical prepare replay reuses the active Lease/epoch.  It does not claim action concurrency, side-effect idempotency or business E2E evidence.  Do not run the live order repository test directly without its `ORDER_INSIGHT_POSTGRES_URL` environment.  A later action-execution slice requires real PostgreSQL concurrency and shared owner evidence before it can activate.

- Current readiness evidence supersedes the earlier 8-pass/1-fail observation:
  `-Suite runtime` records **10 passed / 0 failed / 0 skips** against the current
  migration head, while `-Suite schema` and `-Suite order` record 13 and 14
  passed.  The runner provisions the projection-owner role, seeds only ephemeral
  paired 0018/0017 quiescence attestations for the guarded rollback path, and
  verifies exact cleanup.  The positive prepare/replay path is now exercised, but
  provider authorization, Approval/Evidence/Receipt owner integration, action
  concurrency, side-effect idempotency and business E2E remain unverified.

- [x] **Step 5: Commit the bounded Runtime consumer adapter**

```bash
git add mate-platform-backend/services/order-insight/src/mate_order_insight/runtime_adapter.py mate-platform-backend/services/order-insight/tests/test_runtime_adapter_postgres.py mate-platform-backend/services/order-insight/tests/test_runtime_adapter_live.py scripts/test-mvp-postgres.ps1 docs/superpowers/plans/2026-09-01-mvp-01-order-insight-action.md
git commit -m "feat(order): prepare runtime-fenced order work"
```

### Task 4: 落实订单双主体授权和策略水位

**Current bounded slice (4A):** Only the pure source contract in
`mate_platform.authz.employee` and its focused tests are implemented here.  It
accepts already-verified inputs and authorizes only a fully matched R1
human/employee/tenant/Run/Lease (ID, epoch and expiry)/assignment (ID and
Digest)/server-owned action-scope/watermark intersection.  R2, R3, R4, missing
or stale watermarks, unknown actions, unsupported resource types, malformed
Lease epochs/assignment Digests and every fact mismatch deny closed.  The
decision ID is deterministic and input-bound, but is not an Approval, Receipt,
Runtime token, or provider attestation.  OpenFGA/OPA clients, Keycloak/runtime
token route, database/RLS, policy bundles, Helm, order routes and all
provider/live matrix evidence remain **NOT_EXERCISED** for later slices.

Focused source-only evidence:

```powershell
mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-platform/tests/test_employee_authorization.py -q
```

**Files (4A only):**
- Create: `mate-platform-backend/packages/mate-platform/src/mate_platform/authz/employee.py`
- Create: `mate-platform-backend/packages/mate-platform/src/mate_platform/authz/__init__.py`
- Modify: `mate-platform-backend/pyproject.toml` (package registration)
- Test: `mate-platform-backend/packages/mate-platform/tests/test_employee_authorization.py`

**Deferred provider/live follow-on (not part of 4A):**
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/openfga.py`
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/opa.py`
- Create: `mate-platform-backend/services/auth-service/src/mate_auth_service/runtime_token.py`
- Create: `mate-platform-backend/services/auth-service/src/mate_auth_service/main.py`
- Create: `infra/helm/charts/openfga/Chart.yaml`
- Create: `infra/helm/charts/openfga/Chart.lock`
- Create: `infra/helm/charts/openfga/values.yaml`
- Create: `infra/helm/charts/openfga/templates/runtime-values.yaml`
- Create: `infra/helm/charts/opa/Chart.yaml`
- Create: `infra/helm/charts/opa/Chart.lock`
- Create: `infra/helm/charts/opa/values.yaml`
- Create: `infra/helm/charts/opa/templates/runtime-values.yaml`
- Create: `infra/policy/openfga/order-model.fga`
- Create: `infra/policy/openfga/order-tuples.yaml`
- Create: `infra/policy/opa/order/action.rego`
- Create: `infra/policy/opa/order/action_test.rego`
- Create: `infra/policy/opa/bundle-manifest.json`
- Create: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/api/order_review.py`
- Test: `mate-platform-backend/tests/security/test_order_policy_matrix.py`
- Test: `mate-platform-backend/tests/security/test_runtime_token_claims.py`
- Test: `mate-platform-backend/tests/security/test_order_rls_pooling.py`

**Interfaces (4A):**
- Consumes: typed, already-verified human/employee/Runtime/resource facts only; it has no Keycloak, OpenFGA, OPA, PostgreSQL, Runtime-token or network provider.
- Produces: `authorize_employee_action(auth: EmployeeAuthContext, resource: ResourceRef, action: str, risk: RiskContext) -> AuthorizationDecision` with deterministic decision ID, presented assignment Digest, policy/relationship/revocation watermarks and deny reasons.

- [x] **Step 1: Write and run 4A intersection/currentness tests**

```python
def test_employee_cannot_borrow_human_scope():
    decision = authorize_employee_action(
        auth=auth(human={"order:write"}, employee={"order:read"}),
        resource=order("o-1"), action="follow_up_payment", risk=risk("R1"),
    )
    assert decision.allowed is False
    assert decision.reason == "EMPLOYEE_SCOPE_MISSING"

def test_stale_revocation_watermark_fails_closed():
    decision = authorize_employee_action(auth=auth(revocation_watermark="7"), resource=order("o-1"), action="follow_up_payment", risk=risk("R1", revocation_watermark="8"))
    assert decision.allowed is False
    assert decision.reason == "REVOCATION_WATERMARK_STALE"

```

- [x] **Step 2: Implement and verify the 4A source-only contract**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-platform/tests/test_employee_authorization.py -q`

Expected: PASS for current R1 intersections and fail-closed scope, tenant,
subject, Run, Lease ID/epoch/expiry, assignment ID/Digest, watermark, action,
and R2-R4 cases.  Provider/live tests are deferred and **NOT_EXERCISED**.

- [ ] **Deferred Step 3: Implement provider-backed order authorization**

The current Keycloak compatibility path first verifies the human login token, then issues a short audience-limited Runtime Token containing every Architecture §7.1 claim; Supabase is not required for this contract. Derive human, employee, authorizer, tenant, WorkItem, Run, Lease, policy and assignment only from that verified token context. OpenFGA decides stable relations from the versioned order model and tenant-owned tuples; the signed OPA bundle calculates server-owned risk and context policy; RLS protects the final row. Each transaction executes `SET LOCAL app.tenant_id` and subject settings before queries; pooled-connection tests prove the next borrower cannot inherit them. Every order inspect/propose/confirm/reject route calls `authorize_employee_action` before repository access, and confirm/reject recheck immediately before side effects. The service returns one decision record and never retries an explicit deny. Cache only signed policies within their watermarks and TTL; R1-R4 fail closed after expiry.

```python
runtime_claims = build_runtime_claims(
    verified_human=human_claims,
    run=run_context,
    audience="order-mcp",
    ttl=timedelta(minutes=5),
)
```

- [ ] **Step 4: Wire the runtime-token route, deploy pinned OpenFGA/OPA charts and run the full policy matrix**

Register the Runtime Token route in auth-service `main.py`. Pin upstream chart versions and image Digests in `Chart.yaml`/`values.yaml`, generate and commit `Chart.lock`, and render the platform-owned policy/config templates. Run Helm and OPA from the repository CI tool image recorded in `acceptance/toolchain.lock.yaml`; the local workstation is not assumed to have either binary.

Run: `pwsh -File scripts/run-plan-tool.ps1 -- helm lint infra/helm/charts/openfga`

Run: `pwsh -File scripts/run-plan-tool.ps1 -- helm lint infra/helm/charts/opa`

Run: `pwsh -File scripts/run-plan-tool.ps1 -- opa test infra/policy/opa/order -v`

Run: `pwsh -File scripts/test-mvp-postgres.ps1 -Suite authorization`

Expected: PASS for employee/human intersection, tenant isolation, assignment revocation, policy rollback, expired approval, stale Lease and R4 deny; RLS pool-reuse cases execute against live PostgreSQL with zero skipped required-live tests and cleanup in `finally`.

- [ ] **Step 5: Commit the authorization gate**

```bash
git add mate-platform-backend/packages/mate-platform/src/mate_platform/authz/employee.py mate-platform-backend/packages/mate-clients/src/mate_clients/openfga.py mate-platform-backend/packages/mate-clients/src/mate_clients/opa.py mate-platform-backend/services/auth-service/src/mate_auth_service/runtime_token.py mate-platform-backend/services/auth-service/src/mate_auth_service/main.py mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/api/order_review.py infra/helm/charts/openfga infra/helm/charts/opa infra/policy/openfga/order-model.fga infra/policy/openfga/order-tuples.yaml infra/policy/opa mate-platform-backend/packages/mate-platform/tests/test_employee_authorization.py mate-platform-backend/tests/security/test_order_policy_matrix.py mate-platform-backend/tests/security/test_runtime_token_claims.py mate-platform-backend/tests/security/test_order_rls_pooling.py
git commit -m "feat(authz): enforce dual-principal order policy"
```

### Task 5: 把订单证据、计划、审批和回执拆成不可变对象链

#### Current bounded slice (5A)

The current increment implements only the pure, fail-closed composition boundary
for `OrderSnapshot`/`OrderEvidence` → `ReportArtifact` → `ActionPlan` →
`ApprovalRecord`, plus verification that a Runtime-owned `ExecutionReceipt`
references the exact approved plan and approval.  The values are immutable and
digest-bound; a caller cannot replace the report-bound snapshot digest or
approval evidence links.  No PostgreSQL source adapter, business API adapter,
Artifact/Approval persistence, provider execution, `execute_once`, RLS, or live
order E2E is implemented by this slice.  Those surfaces remain
`NOT_EXERCISED`; Task 5, MVP1, and Sprint completion are not claimed.

**Files (5A only):**
- Create: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/order_review/artifacts.py`
- Create: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/order_review/source.py`
- Test: `mate-platform-backend/packages/mate-tech-orchestrator/tests/test_order_review_artifact_chain.py`

Deferred provider/persistence files (not implemented by 5A):
`order_review/source_config.py`, `api/schemas.py`,
`repositories/order_review.py`, `api/order_review.py`, and
`tests/test_order_source_adapter.py`.

**Interfaces (5A):**
- Consumes: typed `OrderSnapshot`/`OrderEvidence`, Task 1 immutable Artifact
  contracts and Task 3 Runtime-owned receipt references.
- Produces: pure `build_report(...) -> ReportArtifact`,
  `propose_follow_up(...) -> ActionPlan`, `approve_action(...) -> ApprovalRecord`,
  `assert_approval_matches(...)` and `assert_receipt_matches(...)` boundaries.

Deferred provider interfaces: `OrderSource.load_order(...)`,
`execute_approved_action(...) -> ExecutionReceipt`, API schemas and repository
persistence.  These remain `NOT_EXERCISED`.

#### Current bounded slice (5B): read-only PostgreSQL source boundary

The current increment adds only a source-owner adapter at
`services/order-insight/src/mate_order_insight/source.py`.  `PostgresOrderSource`
reads the immutable `orders` plus `order_source_snapshots` projection through a
fixed, parameterized `SELECT`, scopes the query by tenant and order UUID, and
returns the existing pure `OrderSnapshot` value.  The requested source version
and watermark must match the newest returned source row exactly; missing rows,
cross-tenant rows, blank bindings, malformed versions, and changed (stale)
source bindings fail closed.  The adapter has no DML path and does not own
Runtime, Artifact, approval, persistence, or business-source writes.

This is a source-only contract slice.  Injected connection fakes prove the SQL
and failure boundary; they do not prove PostgreSQL RLS, an acceptance
datasource, or live source freshness.

Local database validation now runs the actual adapter against disposable
PostgreSQL through a restricted LOGIN and the order application role. Ten
integration cases cover latest snapshot selection, stale version/watermark,
missing or mismatched tenant/subject context, and transaction-local context
cleanup on reuse of the same pooled connection. The trusted transaction
context and source reference records are test fixtures; production identity
verification and a real business acceptance datasource remain NOT_EXERCISED.

Requirement: `REQ-MVP-1-OUTCOME`; owner: `STORY-1.3-02`. This consumes the
existing `PostgresOrderSource.load_order` boundary without adding a public
interface or any source/Runtime write authority.

Run: `pwsh -NoProfile -File scripts/test-mvp-postgres.ps1 -Suite order`

Result: `14 passed`, zero skips (10 source integration + 4 repository tests).
The runner also passed empty 0004 downgrade/replay and refused populated
downgrade, then verified cleanup of its isolated container, network and volume.
This is local database evidence only; dual-topology and business E2E remain open.

The latest observation must be unambiguous: when different versions share both
latest timestamps, `AmbiguousOrderSource` rejects either selector. A window
count detects this in the same tenant/order-scoped SELECT. PostgreSQL RED
reproduced two failures (old selector accepted, new selector reported stale);
both now fail closed. No arbitrary UUID or caller-selected version establishes
source freshness.

**Files (5B):**
- Create: `mate-platform-backend/services/order-insight/src/mate_order_insight/source.py`
- Create: `mate-platform-backend/services/order-insight/src/mate_order_insight/__init__.py`
- Modify: `mate-platform-backend/pyproject.toml`
- Test: `mate-platform-backend/services/order-insight/tests/test_order_source_adapter.py`
- Test: `mate-platform-backend/services/order-insight/tests/test_order_source_postgres.py`
- Test: `mate-platform-backend/tests/architecture/test_order_distribution.py`

Distribution regression: a wheel built from an isolated source copy must import
the four order service modules without adding source directories. This test
first failed with `ModuleNotFoundError: mate_order_insight`; registering the
package and adding its initializer makes the built-wheel import pass. Building
the wheel does not activate the service or prove its provider integration.

- [x] **Step 3A: Write and run the 5B source adapter tests**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/order-insight/tests/test_order_source_adapter.py -q`

Result: `15 passed`.  The tests use an injected connection fake and do not
claim a real acceptance source.

- [x] **Step 3B: Implement the 5B read-only source boundary**

The implementation is intentionally bounded to source snapshot loading.  The
remaining provider-backed evidence persistence, API, approval consumption,
Runtime execution, and real-source E2E stay deferred below.

- [x] **Step 1: Write 5A immutable-chain and TOCTOU regression tests**

```python
def test_approval_cannot_execute_modified_plan(order_service):
    approval = order_service.approve(original_plan())
    changed = original_plan().model_copy(update={"parameters": {"days": 14}})
    with pytest.raises(DigestMismatch):
        order_service.execute(changed, approval, current_lease())

async def test_single_use_approval_has_one_concurrent_winner(order_service):
    results = await asyncio.gather(
        order_service.execute(plan(), approval(), lease(), idempotency_key="a"),
        order_service.execute(plan(), approval(), lease(), idempotency_key="b"),
        return_exceptions=True,
    )
    assert sum(isinstance(x, ExecutionReceipt) for x in results) == 1
    assert sum(isinstance(x, ApprovalAlreadyConsumed) for x in results) == 1
```

- [x] **Step 2: Run the focused 5A tests**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-tech-orchestrator/tests/test_order_review_artifact_chain.py -q`

Result: `12 passed`.  This result covers only the pure 5A boundary; provider,
persistence and live execution remain `NOT_EXERCISED`.

- [ ] **Step 3: Implement the deferred provider-backed canonical evidence and Artifact chain**

Deferred until the order source owner, persistence owner and Runtime execution
boundary are available.  Do not infer completion from 5A.

Implement a configured `PostgresOrderSource`/business API adapter that reads the real acceptance datasource and returns source watermark plus row version; the test-only order creation endpoint is not an acceptance source. Map `OrderEvidenceSnapshot` source anchors into `ReportArtifact.evidence_refs`; generate the initial `follow_up_payment` from an explicit versioned rule `overdue-payment-v1`, not from the UI. Bind approval to plan/evidence/policy Digests. ApprovalRecord is never updated. Execute only through Task 3 `execute_once`; in that transaction lock `approval_usage_state`, validate its count against the immutable ApprovalRecord `allowed_uses`, append one unique `approval_consumption`, increment usage and persist a receipt containing order before/after versions and follow-up case ID.

```python
approval = await tx.approvals.get_immutable(approval_digest)
usage = await tx.approval_usage.lock(approval.digest)
usage.assert_available(approval=approval, plan_digest=content_digest("ActionPlan", "1.0", plan), clock=clock)
await tx.approval_consumptions.append_once(approval.digest, key.idempotency_key)
receipt = await tx.side_effects.execute_once(operation="order.follow_up", key=key, call=call)
await tx.approval_usage.increment(approval.digest)
await tx.receipts.insert(receipt)
```

- [ ] **Step 4 (Deferred): Run API, repository and artifact provider tests**

Run: `pwsh -File scripts/test-mvp-postgres.ps1 -Suite order`

Deferred: requires the configured source/persistence/API owner and a live
acceptance datasource.  `NOT_EXERCISED` in 5A.

- [ ] **Step 5 (Deferred): Commit the provider-backed immutable order chain**

```bash
git add mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/order_review/artifacts.py mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/order_review/source.py mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/order_review/source_config.py mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/api/schemas.py mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/repositories/order_review.py mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/api/order_review.py mate-platform-backend/packages/mate-tech-orchestrator/tests/test_order_review_artifact_chain.py mate-platform-backend/packages/mate-tech-orchestrator/tests/test_order_source_adapter.py
git commit -m "feat(order): bind approval to immutable action plan"
```

### Task 6: 暴露稳定的数字员工 MCP 元工具和订单工具

#### Current bounded slice: 6A source-only request-context contract

Task 6A only establishes the typed boundary consumed by a future verified
authentication adapter. It provides `VerifiedClaims`, `RequestContext`,
`BootstrapCallContext`, `RuntimeToolCallContext`, tool-stage dispatch, and
fail-closed request-argument binding. Runtime authority is represented by
`authorization_digest`, `assignment_digest`, the three watermarks, Run/WorkItem
and Lease IDs/epoch, and `lease_expires_at`; ordinary policy/assignment version
strings are not used as authority. Direct factory construction is a typed
verifier boundary and does not claim that JWTs have been parsed or verified.

The 6A evidence is limited to focused source tests, Ruff, and strict Mypy.
JWT/provider verification, Runtime Token exchange/grants, ContextVar or ASGI
middleware, streamable HTTP/stdio transport, MCP server/tools/resources,
OpenAPI routes, RLS, live provider checks, and real MCP/E2E remain
`NOT_EXERCISED`; Task 6 and MVP1 remain incomplete and blocked.

6A files: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/` and
`mate-platform-backend/packages/mate-tech-mcp/tests/test_auth_context_contract.py`,
with the root backend package registration in `mate-platform-backend/pyproject.toml`.

**Files (6A only):**
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/__init__.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/auth_context.py`
- Test: `mate-platform-backend/packages/mate-tech-mcp/tests/test_auth_context_contract.py`
- Modify: `mate-platform-backend/pyproject.toml`

**Deferred files (full Task 6; NOT_EXERCISED):**
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/tools/employee_runtime.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/tools/order_insight.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/resources/artifact.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/api/artifact_routes.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/main.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/server.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/api/origin_routes.py`
- Create: `mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/protocol/streamable.py`
- Create: `mate-platform-backend/packages/mate-platform/src/mate_platform/auth/verifier.py`
- Create: `mate-platform-backend/packages/mate-platform/src/mate_platform/auth/middleware.py`
- Create: `mate-platform-backend/packages/mate-platform/src/mate_platform/tenancy/context.py`
- Create: `mate-platform-backend/contracts/openapi/services/orchestrator.yaml`
- Test: `mate-platform-backend/packages/mate-platform/tests/test_runtime_request_context.py`
- Test: `mate-platform-backend/packages/mate-tech-mcp/tests/test_employee_runtime_tools.py`
- Test: `mate-platform-backend/packages/mate-tech-mcp/tests/test_streamable_auth_context.py`
- Test: `mate-platform-backend/packages/mate-tech-mcp/tests/test_resource_auth_context.py`
- Test: `mate-platform-backend/contracts/tests/test_order_runtime_contract.py`

**Interfaces (6A only):**
- Produces typed `BootstrapCallContext`, `RuntimeToolCallContext`, tool-stage
  dispatch, and fail-closed argument binding for future adapters.

**Deferred interfaces (full Task 6; NOT_EXERCISED):**
- Consumes: runtime, authorization and order APIs from Tasks 3-5 plus verified JWT claims.
- Produces: `BootstrapCallContext`, `RuntimeToolCallContext`, `MCPServer.call_tool(name, arguments, context: BootstrapCallContext | RuntimeToolCallContext)` and MCP tools `employee.bootstrap`, `employee.resume`, `order.inspect`, `order.propose_follow_up`, `order.confirm_action`; each returns `structuredContent` and an Artifact resource link.

- [x] **Step 1 (6A): Write and run source-only confused-deputy/context tests**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-tech-mcp/tests/test_auth_context_contract.py -q`

Result: `24 passed`; tests cover stage separation, identity binding, host/audience,
Run/WorkItem/Lease fencing, digest/expiry validation, malformed claim types
including non-integer lease epochs, and forbidden caller input.

The live MCP examples below are deferred until verified JWT/provider and transport
adapters exist.

- [ ] **Deferred Step 1 (full Task 6): Write a live MCP confused-deputy test**

```python
async def test_request_body_cannot_replace_employee_claim(mcp_client):
    response = await mcp_client.call_tool(
        "order.confirm_action",
        {
            "employee_principal": "employee:admin",
            "action_plan_digest": PLAN,
            "run_id": str(RUN), "lease_id": str(LEASE), "lease_epoch": 4,
            "idempotency_key": "confirm-001",
        },
        token=token_for("employee:collector"),
    )
    assert response.error.code == "AUTH_CONTEXT_MISMATCH"

async def test_bootstrap_uses_human_context_before_runtime_token(mcp_client):
    result = await mcp_client.call_tool(
        "employee.bootstrap",
        {"requested_employee_id": "collector", "objective": "review overdue order"},
        token=human_login_token(tenant="tenant-a"),
    )
    assert result.structuredContent["run_id"]
    assert result.structuredContent["bootstrap_id"]
    assert "runtime_token" not in result.structuredContent
    assert "runtime_token_exchange_ref" not in result.structuredContent

async def test_bootstrap_context_cannot_call_runtime_tool(mcp_client):
    response = await mcp_client.call_tool("employee.resume", {}, token=human_login_token(tenant="tenant-a"))
    assert response.error.code == "RUNTIME_CONTEXT_REQUIRED"

async def test_bootstrap_exchange_is_one_use_host_and_audience_bound(connector):
    bootstrap = await connector.bootstrap(human_session(), host_proof("codex-1"))
    token = await connector.exchange(bootstrap.id, pkce(), dpop("codex-1"), audience="order-mcp")
    assert token.run_id == bootstrap.run_id
    assert (await connector.exchange(bootstrap.id, pkce(), dpop("codex-1"), audience="order-mcp")).error_code == "BOOTSTRAP_GRANT_REPLAY"
    assert (await connector.exchange(bootstrap.id, pkce(), dpop("deepseek-harness-2"), audience="order-mcp")).error_code == "BOOTSTRAP_HOST_MISMATCH"

async def test_two_tenants_never_share_streamable_context(streamable_client):
    left = await streamable_client(token=token_for("tenant-a", "employee:collector")).call_tool("employee.resume", {})
    right = await streamable_client(token=token_for("tenant-b", "employee:collector")).call_tool("employee.resume", {})
    assert left.structuredContent["tenant_id"] == "tenant-a"
    assert right.structuredContent["tenant_id"] == "tenant-b"
```

- [x] **Step 2 (6A): Run source-only contract tests and verify static boundaries**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-tech-mcp/tests/test_auth_context_contract.py -q`

Expected/actual: focused 6A tests pass; live MCP/tool/transport contracts remain
`NOT_EXERCISED` and are not represented as passing.

- [ ] **Deferred Step 3 (full Task 6): Implement thin tools without duplicating business rules**

Extend `VerifiedClaims` and `RequestContext` so verified human-login claims and the runtime claims `human_subject`, `employee_principal`, `authorizing_principal`, `business_session_id`, `work_item_id`, `run_id`, `lease_id`, `lease_epoch`, `authorization_digest`, `assignment_digest`, `revocation_watermark` and `lease_expires_at` are retained without inventing missing values. `AuthMiddleware` validates the presented token and stores the typed result only in `request.state.ctx`; handlers do not depend on a second, nonexistent raw-claims state object. `BootstrapCallContext.from_request_context(...)` accepts only the verified human-login stage and cannot carry Run/Lease authority; `RuntimeToolCallContext.from_request_context(...)` requires every runtime claim for protected tools. Neither can be constructed from request arguments. `employee.bootstrap` validates requested employee/objective and Connector host proof server-side, creates BusinessSession/WorkItem/Run/Lease, and returns only a non-sensitive `bootstrap_id` plus projection Digests in model-visible output. The one-use exchange grant stays server-side, has `jti`/short TTL, and is bound to tenant/human/employee/Run/Lease/host/audience. The Connector exchanges it over a model-invisible control channel while presenting the original human session, PKCE and DPoP or mTLS; only the resulting Runtime Token can call `employee.resume` and order tools. Tests scan tool output/logs for grant/token leakage and cover replay, expiry, wrong host and wrong audience.

Register both tool builders and the Artifact resource in `main.py`. Change REST origin routes and streamable HTTP transport to pass the verified request context into `MCPServer.call_tool` and `read_resource`; dispatch validates that `employee.bootstrap` received `BootstrapCallContext` and every other employee/order tool or Artifact Resource received `RuntimeToolCallContext`. Remove fixed/default tenant and client-declared `__caller__` as authorization facts. Wrap the mounted Streamable HTTP ASGI application with an authentication-context middleware that derives the appropriate context from `scope["state"]["ctx"]`, sets a request-scoped `ContextVar`, and always resets its token in `finally`; the FastMCP tool/resource adapters must resolve that mandatory context for every call without changing the SDK's `(name, arguments)` override signature. Dynamic registry, federation and Artifact resource reads use the same tenant-bound runtime context. Tests run concurrent requests for two tenants, force one handler exception, then call without credentials and prove there is no ContextVar leakage; missing scope state returns `AUTH_CONTEXT_REQUIRED`. Stdio has no human request identity, so protected employee tools are disabled there unless the transport is configured with an explicit service-principal credential; it must never fall back to a default tenant. Parse tenant, human/employee/authorizer, Run and policy only from the correct verified context, then forward commands to the orchestrator API. Return JSON `structuredContent`, a short Markdown summary and `artifact://{tenant}/{object_type}/{digest}` resource link; the HTTPS route reauthorizes the caller and emits a short-lived audience-limited signed object URL. Use one stable MCP server configuration for the first supported host rather than installing one plugin per employee.

```python
context = context_for_tool(name, request.state.ctx)
result = await request.app.state.mcp_server.call_tool(name, body.arguments, context=context)
```

- [ ] **Deferred Step 4 (full Task 6): Run MCP, OpenAPI and gateway compatibility tests**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-platform/tests/test_runtime_request_context.py mate-platform-backend/packages/mate-tech-mcp/tests/test_employee_runtime_tools.py mate-platform-backend/packages/mate-tech-mcp/tests/test_streamable_auth_context.py mate-platform-backend/packages/mate-tech-mcp/tests/test_resource_auth_context.py mate-platform-backend/contracts/tests/test_order_runtime_contract.py mate-platform-backend/contracts/tests/test_openapi_ci.py -q`

Expected: PASS; an unauthorized employee and stale Lease both fail before the order mutation.

- [ ] **Deferred Step 5 (full Task 6): Commit the first host-facing surface**

```bash
git add mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/tools/employee_runtime.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/tools/order_insight.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/resources/artifact.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/api/artifact_routes.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/auth_context.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/main.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/server.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/api/origin_routes.py mate-platform-backend/packages/mate-tech-mcp/src/mate_tech_mcp/protocol/streamable.py mate-platform-backend/packages/mate-platform/src/mate_platform/auth/verifier.py mate-platform-backend/packages/mate-platform/src/mate_platform/auth/middleware.py mate-platform-backend/packages/mate-platform/src/mate_platform/tenancy/context.py mate-platform-backend/contracts/openapi/services/orchestrator.yaml mate-platform-backend/packages/mate-platform/tests/test_runtime_request_context.py mate-platform-backend/packages/mate-tech-mcp/tests/test_employee_runtime_tools.py mate-platform-backend/packages/mate-tech-mcp/tests/test_streamable_auth_context.py mate-platform-backend/packages/mate-tech-mcp/tests/test_resource_auth_context.py mate-platform-backend/contracts/tests/test_order_runtime_contract.py
git commit -m "feat(mcp): expose order employee runtime tools"
```

### Task 7: 交付 Artifact 查看、人工确认和真实订单 E2E

#### Current bounded slice (7A)

The current increment implements only a source-only React renderer for an
`ArtifactEnvelopeProjection`.  It renders server-provided report evidence and
ActionPlan parameters, checks typed digest shape and immutable report → plan →
approval links, and keeps confirmation disabled unless the supplied
authorization context is authorized, R1, and backed by a current Lease.  The
component never creates `follow_up_payment`, ActionPlans, approvals, receipts,
or API requests; confirmation only delegates to a caller callback after the
checks pass.  RFC8785 + SHA-256 recomputation, receipt-chain rendering,
provider/API/MCP integration, and real-source E2E remain `NOT_EXERCISED`.

**Files (7A only):**
- Create: `metaplatform-frontend/apps/web/src/artifacts/ArtifactEnvelopeRenderer.tsx`
- Test: `metaplatform-frontend/apps/web/src/artifacts/ArtifactEnvelopeRenderer.test.tsx`

**Interfaces (7A):**
- Consumes: typed `ArtifactEnvelopeProjection` and a caller-supplied,
  runtime-bound confirmation context.
- Produces: read-only report/plan/approval projection and a gated confirmation
  callback; no side effects or authoritative Artifact mutation.

**Evidence (7A):**
- Focused component tests cover link mismatch, absent/expired approval,
  malformed/expired Lease, unauthorized/non-R1 context, and callback gating.
- Frontend typecheck and the existing frontend test suite must pass.
- Full Task 7 files below are deferred; MVP1/Sprint/production completion is
  not claimed by 7A.

**Deferred full Task 7 files:**
- Create: `metaplatform-frontend/packages/shared/src/renderers/ArtifactEnvelopeRenderer.tsx`
- Create: `metaplatform-frontend/packages/shared/src/renderers/ArtifactEnvelopeRenderer.test.tsx`
- Create: `metaplatform-frontend/packages/shared/src/index.ts`
- Create: `metaplatform-frontend/packages/shared/package.json`
- Create: `metaplatform-frontend/packages/shared/vitest.config.ts`
- Create: `metaplatform-frontend/packages/shared/test/setup.ts`
- Create: `metaplatform-frontend/pnpm-lock.yaml`
- Create: `metaplatform-frontend/apps/web/package.json`
- Create: `metaplatform-frontend/apps/web/src/pages/superai/OrderReviewPage.tsx`
- Create: `metaplatform-frontend/apps/web/src/pages/superai/components/OrderReviewEvidence.tsx`
- Create: `metaplatform-frontend/apps/web/src/api/superai/orderReview.ts`
- Create: `metaplatform-frontend/tests/e2e/order-review.spec.ts`
- Create: `infra/compose/e2e-mvp1-order.yml`
- Create: `scripts/test-mvp1-e2e.ps1`
- Create: `acceptance/e2e/mvp1-environment.lock.yaml`
- Create: `acceptance/mvp-01-order-insight-action.md`

**Deferred full Task 7 interfaces:**
- Consumes: Task 5 object chain and Task 6 API/MCP contract.
- Produces: report/evidence/plan/approval/receipt UI and a real-source acceptance record.

The following steps describe the deferred full Task 7 implementation and are
not satisfied by 7A.

- [ ] **Step 1: Establish a non-vacuous shared-package test runner**

Add the `test` script, Vitest/jsdom/Testing Library configuration and lockfile dependencies before the feature test. Configure `passWithNoTests: false`; prove the runner is active by running a deliberately missing filter and checking for a non-zero result, then add the real test file.

Run: `pnpm --dir metaplatform-frontend --filter @mate/shared run test -- __runner_must_not_match__.test.tsx`

Expected: FAIL because no test matches; an exit code 0 is a gate failure.

- [ ] **Step 2: Add component tests for immutable links and disabled confirmation**

```tsx
it("disables confirmation when plan and approval digests differ", () => {
  render(<ArtifactEnvelopeRenderer report={report} plan={changedPlan} approval={approval} />);
  expect(screen.getByRole("button", { name: "确认执行" })).toBeDisabled();
  expect(screen.getByText("计划已变化，需要重新审批")).toBeVisible();
});
```

- [ ] **Step 3: Run the frontend test and verify the renderer is missing**

Run: `pnpm --dir metaplatform-frontend --filter @mate/shared run test -- ArtifactEnvelopeRenderer.test.tsx`

Expected: FAIL because the renderer does not exist.

- [ ] **Step 4: Implement the renderer and remove the UI-fixed recommendation**

Add explicit `test` script and Vitest/jsdom/Testing Library setup to `@mate/shared`; add `antd`, `json-canonicalize` and required test dependencies through pnpm so the lockfile records them. Export the renderer from `src/index.ts`. Render JSON authority with Markdown/HTML representations, evidence sources, rule/model receipt, ActionPlan parameters, approval expiry and execution receipt. Verify the TypeScript RFC 8785 implementation against Task 1 vectors. The page obtains the recommendation from the API; it must not construct `follow_up_payment` locally. Migrate only touched controls to Ant Design and reuse existing graph/evidence components until their planned replacement.

```tsx
const bytes = concatBytes(
  new TextEncoder().encode(`metaplatform:${objectType}:${schemaVersion}\0`),
  new TextEncoder().encode(canonicalize(omitNullObjectFields(payload))),
);
const digest = hex(await crypto.subtle.digest("SHA-256", bytes));
if (digest !== envelope.integrity.digest) return <Alert type="error" message="Artifact Digest 校验失败" />;
```

- [ ] **Step 5: Run typecheck, component tests and real-source E2E**

Run: `pnpm --dir metaplatform-frontend --filter @mate/shared run test -- ArtifactEnvelopeRenderer.test.tsx`

Run: `pnpm --dir metaplatform-frontend --filter @mate/web typecheck`

Run: `pwsh -File scripts/test-mvp1-e2e.ps1 run-all`

Expected: `mvp1-environment.lock.yaml` fixes every image by `image@sha256`, including the current Keycloak-compatible IAM path, PostgreSQL, API Gateway, auth, orchestrator/MCP, OpenFGA/OPA and web; the runner rejects a tag-only/mismatched image or unrecorded binary version. It starts those processes under one uniquely named E2E environment, applies migrations, waits for component health, issues a real Runtime Token, exports `E2E_GATEWAY_URL`, and runs Playwright before teardown in `finally`. It requires a configured acceptance order source ID and expected source watermark from a read-only seeded/acceptance adapter, rejects the test-create endpoint or mock/in-memory source, confirms once, retries the same idempotency key and observes one follow-up case. A skipped scenario or unexpected source watermark fails.

- [ ] **Step 6: Record business and architecture evidence separately**

In `acceptance/mvp-01-order-insight-action.md`, record Git SHA, datasource identifier and watermark, executed commands, test counts, skipped tests, policy/ontology/rule versions, business approver, failure injections and production gates still closed. Do not mark a skipped PostgreSQL concurrency test as passed.

- [ ] **Step 7: Commit the MVP1 vertical slice**

```bash
git add metaplatform-frontend/packages/shared/src/renderers/ArtifactEnvelopeRenderer.tsx metaplatform-frontend/packages/shared/src/renderers/ArtifactEnvelopeRenderer.test.tsx metaplatform-frontend/packages/shared/src/index.ts metaplatform-frontend/packages/shared/package.json metaplatform-frontend/packages/shared/vitest.config.ts metaplatform-frontend/packages/shared/test/setup.ts metaplatform-frontend/apps/web/package.json metaplatform-frontend/pnpm-lock.yaml metaplatform-frontend/apps/web/src/pages/superai/OrderReviewPage.tsx metaplatform-frontend/apps/web/src/pages/superai/components/OrderReviewEvidence.tsx metaplatform-frontend/apps/web/src/api/superai/orderReview.ts metaplatform-frontend/tests/e2e/order-review.spec.ts infra/compose/e2e-mvp1-order.yml scripts/test-mvp1-e2e.ps1 acceptance/e2e/mvp1-environment.lock.yaml acceptance/mvp-01-order-insight-action.md
git commit -m "feat(order): deliver auditable insight and action MVP"
```

### Task 8: 建立 MVP1 生产准入与第二宿主架构门

#### Current bounded slice (8A): declarative package policy and capability evidence

8A is a source-only contract boundary. It validates a declarative
EmployeePackage v1 and digest-bound host capability evidence before any future
OCI/Cosign or host adapter can consume them. It does not install packages,
probe a host, call OCI/ORAS, verify Cosign, exchange tokens, or perform a
cross-host handoff. Provider, live host, Runtime, MCP, RLS, and production-gate
evidence remain `NOT_EXERCISED`; the full Task 8, MVP1, and Sprint remain
incomplete.

The validator rejects install hooks, executable/script/binary entries, path
traversal, floating or tag-based dependencies, and entry capabilities absent
from the package declaration. Capability evidence accepts only the canonical
host IDs and the statuses `verified`, `unsupported`, and `not_exercised`; each
record is bound to a canonical SHA-256 content Digest. `not_exercised` evidence
must carry a limitation. This is policy validation only and is not evidence
that any host capability is live. The JSON Schemas constrain shape and Digest
format only; they do not prove canonical Digest recomputation, signatures,
trust roots, revocation, host build identity, or capability negotiation.

**Files (8A only):**
- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee/__init__.py`
- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee/package.py`
- Create: `mate-platform-backend/packages/mate-kernel/tests/test_employee_package.py`
- Modify: `mate-platform-backend/pyproject.toml`
- Create: `mate-platform-backend/contracts/jsonschema/employee-package-v1.schema.json`
- Create: `mate-platform-backend/contracts/jsonschema/host-capability-evidence-v1.schema.json`

**Interfaces (8A only):**
- `validate_employee_package(mapping) -> EmployeePackageV1`
- `load_capability_evidence(mapping) -> HostCapabilityEvidenceV1`

**Evidence (8A):** 36 focused tests, strict Ruff, and strict Mypy for the
source boundary. OCI/ORAS, Cosign, signature/revocation trust, package
publisher, host adapters, live host handoff, and real acceptance source are
deferred and must not be represented as passing.

#### Current bounded slice (8B): source-only package trust admission

8B records the immutable trust facts that a future OCI/Cosign adapter must
provide: a Digest-bound repository-path policy, signer identity/issuer, trusted
root Digest, signature status, and optional Rekor bundle Digest. The pure
admission function rejects unsigned, revoked, not-exercised, mismatched,
untrusted, and tag-only inputs. It does not contact a registry, invoke
Cosign, validate Rekor, resolve a trust root, or publish/install a package;
those provider and live acceptance paths remain `NOT_EXERCISED`.

**Files (8B only):**
- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee/trust.py`
- Create: `mate-platform-backend/packages/mate-kernel/tests/test_employee_package_trust.py`
- Modify: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee/__init__.py`

**Interfaces (8B only):**
- `load_package_trust_policy(mapping) -> PackageTrustPolicyV1`
- `load_package_signature_evidence(mapping) -> PackageSignatureEvidenceV1`
- `admit_employee_package(package, policy, evidence) -> PackageAdmissionDecision`

**Evidence (8B):** 8 focused tests, strict Ruff, and strict Mypy for the
source boundary. OCI/ORAS, Cosign, Rekor, signature revocation, publisher,
host adapters, and production gate remain `NOT_EXERCISED`.

#### Current bounded slice (8C): source-only host connector request boundary

8C adds only the immutable bootstrap/resume request envelope and its
fail-closed validation against already-issued Runtime facts. The validator
binds HostId, EmployeePackage Digest, HostCapabilityEvidence Digest,
BusinessSession, WorkItem, EmployeeRun, HostSession, Lease ID/epoch and the
audience-bound EmployeeProjection. It rejects unsupported or
`NOT_EXERCISED` host evidence, stale or expired leases, mismatched package or
evidence Digests, tenant/runtime identity drift, inactive Runtime facts, and
requests that switch hosts without a matching HostSession. It returns the
validated immutable request only; it does not call a host, exchange a token,
open a session, write a database row, or emit a success receipt.

**Files (8C only):**
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/host_connector.py`
- Create: `mate-platform-backend/packages/mate-clients/tests/test_host_connector.py`

**Interfaces (8C only):**
- `HostBootstrapRequestV1` and `HostResumeRequestV1`
- `validate_host_connector_request(request, *, business_session, work_item, run, host_session, lease, employee_projection, evidence, at) -> HostConnectorRequestV1`

**Evidence (8C):** 10 focused tests, strict Ruff, and strict Mypy for the
source boundary. Codex/DSH/Claude/Hermes provider adapters, live capability
negotiation, Runtime/MCP/API integration, token exchange, persistence, RLS,
cross-host handoff, Docker, and production acceptance remain
`NOT_EXERCISED`.

#### Current bounded slice (8D): source-only OCI/Cosign fact adapters

8D adds only digest-pinned OCI reference parsing and pure validation of
already-returned Cosign verification facts against the package trust policy.
It rejects tag-only references, resolved Digest drift, unverified/revoked
status, untrusted identity/issuer/root, and missing required Rekor evidence.
No registry, network, Cosign executable, Rekor service, signature provider,
publisher, or package installation is called; provider/live acceptance remains
`NOT_EXERCISED`.

**Files (8D only):**
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/marketplace/oci.py`
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/marketplace/cosign.py`
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/marketplace/__init__.py`
- Create: `mate-platform-backend/packages/mate-clients/tests/test_marketplace_adapters.py`
- Modify: `mate-platform-backend/pyproject.toml`

**Interfaces (8D only):**
- `load_oci_reference(mapping) -> OCIReferenceV1`
- `require_resolved_digest(reference, resolved_digest) -> Digest`
- `load_cosign_verification_facts(mapping) -> PackageSignatureEvidenceV1`
- `validate_cosign_verification_facts(reference, policy, facts) -> PackageSignatureEvidenceV1`

**Evidence (8D):** 13 focused tests, strict Ruff, and strict Mypy. Real OCI,
Cosign, Rekor, revocation, publisher, host adapters, and production Gate
remain `NOT_EXERCISED`.

**Files:**
- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee/package.py`
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/host_connector.py`
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/marketplace/oci.py`
- Create: `mate-platform-backend/packages/mate-clients/src/mate_clients/marketplace/cosign.py`
- Create: `mate-platform-backend/contracts/jsonschema/employee-package-v1.schema.json`
- Create: `infra/packages/order-collector/employee.yaml`
- Create: `infra/packages/order-collector/capabilities.yaml`
- Create: `scripts/package-employee.ps1`
- Create: `scripts/publish-employee-package.ps1`
- Create: `mate-platform-backend/tests/security/test_employee_package_policy.py`
- Create: `mate-platform-backend/tests/supply_chain/test_employee_package_signature.py`
- Create: `mate-platform-backend/tests/compatibility/host_capabilities.yaml`
- Create: `mate-platform-backend/tests/compatibility/adapters/codex_mcp.py`
- Create: `mate-platform-backend/tests/compatibility/adapters/deepseek_harness_mcp.py`
- Create: `mate-platform-backend/tests/compatibility/run-host-handoff.ps1`
- Create: `mate-platform-backend/tests/compatibility/test_host_handoff.py`
- Create: `mate-platform-backend/tests/security/test_order_authorization_matrix.py`
- Create: `acceptance/gates/mvp-01-production-gates.md`

**Interfaces:**
- Consumes: stable MCP tools and Run/Lease/authorization contracts from Tasks 3-6.
- Produces: declarative package load, host capability evidence and production gate record; it consumes the Task 2 EmployeeDefinition/Version/Instance/Assignment authority and creates no second business runtime or control authority.

- [ ] **Step 1: Encode the first and second host capability contract**

The two acceptance hosts are the installed Codex desktop build and the vendored DeepSeek Harness commit in this workspace. Their adapters only drive documented MCP configuration/session surfaces; they do not patch either host. `run-host-handoff.ps1` captures the exact Codex build identifier, DSH Git commit, configuration Digest and server capability negotiation before the scenario. If either host cannot be driven by a documented noninteractive test surface, mark that host `NOT_EXERCISED` and keep the cross-host production gate closed rather than simulating it.

For each tested host version, record `skills`, `mcp`, `tool_refresh`, `oauth_or_headers`, `structured_content`, `artifact_link`, `mcp_apps`, `resume`, and `known_limitations`. A capability is `verified`, `unsupported`, or `not_exercised`; absence is not treated as support.

Read immutable EmployeeVersion and tenant Instance/Assignment from the Task 2 control API. Define EmployeePackage v1 as declarative metadata, prompts, JSON Schemas, templates and static assets only. The validator rejects install hooks, executable entries, floating dependencies and undeclared file/network/process capabilities. Package the order collector with ORAS through the existing OCI client, verify Cosign trust policy and fixed Digest before the reference Host Connector loads it. Executable SkillPackage status is `NOT_SUPPORTED` until an open-source sandbox passes file/network/process, credential and egress tests; a permission manifest alone cannot enable execution.

Extend `OCIPuller` with a separate ORAS push path that returns the registry Digest; `CosignVerifier` verifies signature, certificate identity/issuer or offline public-key trust root, Rekor bundle when online, and the tenant revocation list before load. The acceptance registry uses an explicit immutable repository path and rejects tag-only references.

- [ ] **Step 2: Write package-policy and handoff/fencing tests**

```python
def test_second_host_fences_first_host(host_a, host_b):
    run = host_a.bootstrap_employee("order-collector")
    newer = host_b.resume(run.business_session_id, run.work_item_id)
    assert newer.lease_epoch == run.lease_epoch + 1
    assert host_a.confirm(run.action_plan_digest).error_code == "STALE_LEASE"

def test_employee_package_rejects_install_hook():
    with pytest.raises(PackagePolicyViolation, match="INSTALL_HOOK_FORBIDDEN"):
        validate_employee_package(package_with("post_install", "curl example"))

async def test_connector_rejects_unsigned_or_revoked_digest(connector):
    with pytest.raises(PackageTrustError):
        await connector.bootstrap(employee_package=revoked_unsigned_package())
```

- [ ] **Step 3: Run against the two explicitly recorded host versions**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/tests/security/test_employee_package_policy.py mate-platform-backend/tests/supply_chain/test_employee_package_signature.py mate-platform-backend/tests/security/test_order_authorization_matrix.py -q`

Run: `pwsh -File mate-platform-backend/tests/compatibility/run-host-handoff.ps1`

Expected: PASS only when both live host adapters are configured; otherwise the acceptance record remains `NOT_EXERCISED` and production cross-host status stays closed.

- [ ] **Step 4: Record target-component gates without forcing them into MVP1**

Document whether Supabase→Keycloak, OpenFGA/OPA, LiteLLM, MemoryCore, NATS, Jena, Trino and SeaweedFS were required by the deployed order slice. For each required component, attach version, image Digest, SBOM, backup/restore and failure-injection evidence. Components not used are marked `NOT_EXERCISED` with reason `NOT_IN_RUNTIME`, not “passed”.

- [ ] **Step 5: Commit the production gate evidence**

```bash
git add mate-platform-backend/packages/mate-kernel/src/mate_kernel/employee/package.py mate-platform-backend/packages/mate-clients/src/mate_clients/host_connector.py mate-platform-backend/packages/mate-clients/src/mate_clients/marketplace/oci.py mate-platform-backend/packages/mate-clients/src/mate_clients/marketplace/cosign.py mate-platform-backend/contracts/jsonschema/employee-package-v1.schema.json infra/packages/order-collector scripts/package-employee.ps1 scripts/publish-employee-package.ps1 mate-platform-backend/tests/security/test_employee_package_policy.py mate-platform-backend/tests/supply_chain/test_employee_package_signature.py mate-platform-backend/tests/compatibility/host_capabilities.yaml mate-platform-backend/tests/compatibility/adapters mate-platform-backend/tests/compatibility/run-host-handoff.ps1 mate-platform-backend/tests/compatibility/test_host_handoff.py mate-platform-backend/tests/security/test_order_authorization_matrix.py acceptance/gates/mvp-01-production-gates.md
git commit -m "test(order): add host handoff and production gates"
```
