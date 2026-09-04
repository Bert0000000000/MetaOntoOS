# Task 1 — Runtime, employee, Artifact, delegation and host contract report

## Outcome

Commit `e28dd6b feat(runtime): define employee host and lease contracts` establishes the Task 1 typed boundary without adding Runtime persistence, runtime DDL, an in-memory authority, host adapters, connector implementation, or secrets.

- `RuntimeAuthority` defines the repository-backed `transition_run`, `acquire_lease`, `assert_current_lease`, `create_subrun`, and `assemble_employee` operational ports. Pure contract helpers validate candidate transitions, delegation and assembly; they do not store authoritative state.
- Runtime facts cover BusinessSession, WorkItem, EmployeeRun, SubRun, HostSession, LeaseToken/ExecutionLease, RunCheckpoint, RuntimeCommand and CapabilityAvailabilityProjection. Runs fix employee, assignment, ontology, model/knowledge/memory policy, capability catalog, authorization, configuration and policy/relationship/revocation watermarks.
- Artifact core defines immutable, type-domain-separated, SHA-256 content-Digest facts for ArtifactEnvelope, ReportArtifact, ActionPlan, ApprovalRecord, DecisionRecord and ExecutionReceipt. It deliberately excludes Artifact representations, templates and application output extensions owned by the later Artifact plan.
- Host surfaces accept only `codex`, `claude-code`, `deepseek-harness`, and `hermes`; `dsh` is rejected as a persisted ID. Host-visible employee/capability/availability facts are immutable, audience-bound projections and contain no endpoint or bearer grant.
- Three JSON Schema Draft 2020-12 catalogues define exactly five CloudEvent types. The OpenAPI 3.1 catalogue enumerates all 28 first-release Runtime, employee and host matrix paths with authenticated operations, stable operation IDs, write preconditions/idempotency headers, typed errors, canonical host IDs, and projection-only host request schemas.

This is shared-contract and source-schema evidence only. Task 2 owns PostgreSQL authority and RLS; later tasks own APIs, MCP/A2A implementation, connectors, host adapters, UI and end-to-end evidence.

## TDD evidence

### Initial Runtime module

RED, before production source existed:

```powershell
.\mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\packages\mate-kernel\tests\test_runtime_contracts.py -q
```

Result: collection failed with `ModuleNotFoundError: No module named 'mate_kernel.runtime'`.

### OpenAPI catalogue

RED, after the focused Runtime contracts passed but before the greenfield orchestrator catalogue existed:

```powershell
.\mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\packages\mate-kernel\tests\test_runtime_contracts.py mate-platform-backend\contracts\tests\test_openapi_ci.py -q
```

Result: `4 failed, 22 passed`; all failures identified the absent `contracts/openapi/services/orchestrator.yaml`.

### Package and schema plumbing

RED: the focused package/schema test initially failed because `mate_kernel.runtime` and `mate_kernel.artifact` were absent from the setuptools package declaration and `FrozenJsonDict` did not publish a JSON-schema input shape. After those were fixed, a package-export test failed because the Runtime package did not expose its public Session/checkpoint/helper boundary.

Result after implementation: the targeted package/schema/export test passed.

### Assembly expiry self-review

RED:

```powershell
.\mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\packages\mate-kernel\tests\test_runtime_contracts.py::test_ephemeral_employee_receipt_has_fixed_dependencies_and_bounded_expiry mate-platform-backend\packages\mate-kernel\tests\test_runtime_contracts.py::test_employee_assembly_rejects_unapproved_or_escalating_plan -q
```

The first targeted test showed an EphemeralEmployeeInstance accepted `expires_at == created_at`; the second showed assembly could create an already-expired instance from a Run whose deadline had passed. The implementation now rejects both conditions.

GREEN: `2 passed in 0.14s`.

## Final GREEN verification

Exact Task 1 contract/OpenAPI suite:

```powershell
.\mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\packages\mate-kernel\tests\test_runtime_contracts.py mate-platform-backend\contracts\tests\test_openapi_ci.py -q
```

Result: `28 passed in 4.83s`.

Existing shared Control Plane contract regression:

```powershell
.\mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\packages\mate-kernel\tests\test_control_plane_contracts.py -q
```

Result: `20 passed in 1.45s`. The completed Control Plane contracts remain independent and unchanged.

Lint, formatting, strict source typing and compilation:

```powershell
ruff check mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py mate-platform-backend/contracts/tests/test_openapi_ci.py --output-format concise
ruff format --check mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py mate-platform-backend/contracts/tests/test_openapi_ci.py
pyright mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime
.\mate-platform-backend\.venv\Scripts\python.exe -m compileall -q mate-platform-backend\packages\mate-kernel\src\mate_kernel\artifact mate-platform-backend\packages\mate-kernel\src\mate_kernel\runtime
git diff --cached --check
```

Results: Ruff reported `All checks passed` and six files already formatted; Pyright reported `0 errors, 0 warnings, 0 informations`; compileall and the staged diff check exited `0`.

## Interface and negative coverage

- Exact `RuntimeAuthority` method names and argument order are guarded, and strict typing checks the declared parameter and return types without providing a mock/in-memory operational authority.
- CAS state-version conflicts, stale lease epochs, wrong Run IDs, expired leases, illegal/terminal transitions and dual-subject/watermark mismatches fail closed.
- Delegation rejects scope, budget or deadline expansion, cycles, depth overflow and cross-authority principals.
- Dynamic assembly rejects unapproved, expired, over-scoped, over-budget, authorization-mismatched or expired-Run plans; issued instance/receipt expiry and approved dependency Digests are fixed.
- Artifact facts reject mutation, digest tampering, invalid parameter Digests, extra representation/application fields and non-JSON payloads; canonicalization tests cover null policy, array null preservation, UTC normalization, Unicode/key ordering, ECMAScript number thresholds and type-domain separation.
- Host contracts reject `dsh`, unsupported support states and authority/secret additions. RuntimeCommand and host request schemas reject supplied tenant/human/employee/authorization/policy/state authority; claimed lease epochs remain fencing inputs that Runtime must validate rather than trusted authority.
- The OpenAPI suite guards the exact 28-path matrix, unique operation IDs, OpenAPI 3.1 parsing, authentication, required write preconditions and idempotency headers, stable error responses including `CAPABILITY_UNAVAILABLE`, forbidden host authority fields and resolvable event-schema references.
- Event tests exercise all five emitted types and reject unknown types, tenant-subject mismatches and payload-Digest tampering.

## Files changed

- `mate-platform-backend/pyproject.toml`
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact/__init__.py`
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact/contracts.py`
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime/__init__.py`
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime/contracts.py`
- `mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py`
- `mate-platform-backend/contracts/events/runtime.v1.schema.json`
- `mate-platform-backend/contracts/events/employee.v1.schema.json`
- `mate-platform-backend/contracts/events/host.v1.schema.json`
- `mate-platform-backend/contracts/openapi/services/orchestrator.yaml`
- `mate-platform-backend/contracts/tests/test_openapi_ci.py`

The package `__init__` files, setuptools package declaration and previously absent OpenAPI CI test are directly necessary greenfield package/schema plumbing. No Task 2+ persistence, service, connector, host adapter or UI file was added.

## Scope, preservation and concerns

`acceptance/repository-baseline.json`, both untracked `egg-info` directories and `mate-platform-backend/uv.lock` were preserved and unstaged. Existing containers/services were inspected and left untouched; no database target was required or used.

```powershell
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
```

Result: exit `1` with the two pre-existing repository-wide findings `SOURCE_RUNTIME_DIRECTORY_PRESENT: mate-platform-backend` and `SOURCE_RUNTIME_DIRECTORY_PRESENT: metaplatform-frontend`. The verifier still describes the former documentation-only phase; its user-owned baseline file was not modified in this task.

No Runtime database, RLS, transactional CAS/idempotency, live API/MCP/A2A, connector, host, recovery, rollback, dual-topology, Feature Done, PI Exit or GA claim is made. Those remain explicit later-plan gates.

## Commit

- `e28dd6b feat(runtime): define employee host and lease contracts`

---

## Review round 1 fixes — 2026-09-04

### Outcome

Commit `410fb65 fix(runtime): close task 1 contract gaps` resolves all five findings in `task-1-review.md` without starting persistence, API implementation, MCP, connector, host-adapter, UI, or other Task 2+ work.

1. The product Run lifecycle is now one explicit `LEGAL_RUN_STATE_EDGES` relation: `PENDING -> RUNNING`; `RUNNING -> WAITING | SUCCEEDED | FAILED`; `WAITING -> RUNNING`; `FAILED -> PENDING`; and cancellation only from `PENDING | RUNNING | WAITING`. Host commands map onto that same relation, so retry creates a new `PENDING` attempt rather than reopening directly as `RUNNING`.
2. The 28-path OpenAPI catalogue now binds every operation to a named resource request and success-response schema. The unrestricted `GenericMutationRequest` and `AcceptedFact` contracts were removed. All mutation request objects and object responses are closed with `additionalProperties: false`, list responses have typed items, every local component reference is resolved in CI, and host resource schemas consume the canonical four-value `HostId` only.
3. `HostSessionRequest` now represents untrusted host metadata separately from the immutable authoritative `HostSession`. The authoritative fact retains server-derived `tenant_id` plus the owning `business_session_id`; the request cannot set tenant, human, employee, authorization, policy, or Run-state authority.
4. `create_subrun` now rejects `FAILED`, `SUCCEEDED`, or `CANCELLED` parents and any parent whose deadline has elapsed before it evaluates authority narrowing.
5. `HostCapabilityContract.capabilities` is annotated exactly as `dict[str, SupportState]`; the stored mapping remains immutable, and generated Pydantic JSON Schema restricts every value to `SUPPORTED`, `NOT_SUPPORTED`, or `NOT_IN_RUNTIME`.

The Runtime CloudEvent schema was narrowed to the same six product Run states. The self-review also restored the fixed responsibility, output-profile, and approval-policy Digests to the typed `EmployeeVersion` response after noticing they were present in its create request but missing from the resource response.

### TDD RED evidence

Focused review tests were added before production changes.

```powershell
cd mate-platform-backend
.\.venv\Scripts\python.exe -m pytest packages/mate-kernel/tests/test_runtime_contracts.py -q
```

Initial result: collection failed with `ImportError: cannot import name 'HostSessionRequest'`. This established the missing request/authority split before implementation; the same test update also defined the exhaustive 36-pair lifecycle expectation, command mappings, ended/expired parent rejection, and generated capability-value schema.

```powershell
.\.venv\Scripts\python.exe -m pytest contracts/tests/test_openapi_ci.py -q
```

Initial result: `2 failed, 4 passed`. The new binding test found `GenericMutationRequest` still present, and the host boundary test found the missing `RegisterHostConnectorInstanceRequest` resource contract.

```powershell
.\.venv\Scripts\python.exe -m pytest packages/mate-kernel/tests/test_runtime_contracts.py::test_published_event_schemas_match_the_exact_catalog_and_reject_unknown_types -q
```

After the Python lifecycle was narrowed, this test failed because `runtime.v1.schema.json` still advertised `QUEUED` and `PAUSED`. The event schema was then changed to the exact six-state product set.

### Final GREEN verification

Exact Task 1 Runtime/OpenAPI suite:

```powershell
cd mate-platform-backend
.\.venv\Scripts\python.exe -m pytest packages/mate-kernel/tests/test_runtime_contracts.py contracts/tests/test_openapi_ci.py -q
```

Result: `40 passed in 4.93s`.

Existing shared Control Plane regression:

```powershell
.\.venv\Scripts\python.exe -m pytest packages/mate-kernel/tests/test_control_plane_contracts.py -q
```

Result: `20 passed in 1.64s`. No Control Plane contract or authority boundary was changed.

Lint, formatting, strict typing, compilation, and patch hygiene:

```powershell
ruff check mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py mate-platform-backend/contracts/tests/test_openapi_ci.py --output-format concise
ruff format --check mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py mate-platform-backend/contracts/tests/test_openapi_ci.py
pyright mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime
.\mate-platform-backend\.venv\Scripts\python.exe -m compileall -q mate-platform-backend\packages\mate-kernel\src\mate_kernel\artifact mate-platform-backend\packages\mate-kernel\src\mate_kernel\runtime
git diff --check
```

Results: Ruff reported `All checks passed` and all six files formatted; Pyright reported `0 errors, 0 warnings, 0 informations`; compileall and diff checks exited `0`.

Schema validation is part of the green suites: Runtime tests exercise every published CloudEvent through PowerShell `Test-Json`, including invalid event types and the exact Run-state enum; OpenAPI CI parses every service catalogue, requires the exact operation-to-schema map, rejects generic payload contracts, requires closed object schemas, and resolves every local component reference. A supplemental direct `jsonschema.Draft202012Validator` invocation was not available because the optional `jsonschema` package is not installed in either Python environment; no dependency was added merely for that duplicate check.

Repository baseline verifier:

```powershell
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
```

Result: exit `1` with the same two pre-existing findings, `SOURCE_RUNTIME_DIRECTORY_PRESENT: mate-platform-backend` and `SOURCE_RUNTIME_DIRECTORY_PRESENT: metaplatform-frontend`. The verifier still describes the former documentation-only repository phase; the user-owned modified baseline evidence file was preserved and excluded from the commit.

### Interface and negative-test coverage

- The lifecycle test enumerates every pair in the six-state Cartesian product and proves the exact nine legal edges succeed while all other edges fail with `InvalidRunTransition`.
- Host-command tests prove pause yields `WAITING`, resume yields `RUNNING`, retry yields `PENDING`, and cancellation is accepted only from the three product-declared states. Existing CAS, lease-epoch, dual-subject, illegal-command, and terminal-reopen checks remain green.
- HostSession tests prove untrusted request construction rejects authority injection while the immutable authoritative fact requires and retains both tenant ownership and BusinessSession linkage.
- Delegation tests now reject failed, succeeded, cancelled, and expired parents in addition to existing scope, budget, deadline, depth, cycle, and principal escalation cases.
- Host capability tests retain `FrozenJsonDict` mutation failure, reject persisted `dsh`, and inspect the generated schema's `minProperties` and exact `SupportState` value enum.
- OpenAPI CI has an exact 28-operation request/success-response mapping, verifies every request/object response is closed, verifies every component reference resolves, and proves the host capability response chain is `HostCapabilityContractList -> HostCapabilityContract -> HostId` with only `codex`, `claude-code`, `deepseek-harness`, and `hermes`.

### Files changed in review round 1

- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime/contracts.py`
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime/__init__.py`
- `mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py`
- `mate-platform-backend/contracts/events/runtime.v1.schema.json`
- `mate-platform-backend/contracts/openapi/services/orchestrator.yaml`
- `mate-platform-backend/contracts/tests/test_openapi_ci.py`

### Preservation and remaining concerns

`acceptance/repository-baseline.json`, both untracked `egg-info` directories, and `mate-platform-backend/uv.lock` remain untouched and unstaged. Existing containers/services were not restarted or modified; no database target was used.

The shared typed/source-schema boundary is green, but it remains Task 1 evidence only. PostgreSQL/RLS authority, transactional CAS and lease persistence, deployed APIs, MCP/A2A, connectors, live host validation, recovery/rollback, dual-topology E2E, PI Exit, and GA evidence belong to later plan tasks and are not claimed here.

### Review fix commit

- `410fb65 fix(runtime): close task 1 contract gaps`

---

## Re-review round 2 fix — 2026-09-04

### Outcome

Commit `fbc5812 fix(runtime): consume control plane user projection` resolves `NEW-I1` from `task-1-rereview-round-1.md` without changing the Control Plane authority contract or undoing the five clean round-1 corrections.

- The incompatible Runtime-owned `UserContextProjection` OpenAPI component was removed.
- `HostRuntimeProjection.user_context` now references `./control-plane.yaml#/components/schemas/UserContextProjection`, so the provider's closed schema—including required `display_name` and `preferences`—is consumed directly. Runtime-specific policy, relationship, and revocation watermarks were not added to that Control Plane projection.
- The Python `HostRuntimeProjection` composes the exact `mate_kernel.control_plane.contracts.UserContextProjection` class with Runtime-owned `EmployeeProjection`, `CapabilityCatalog`, and `CapabilityAvailabilityProjection` values. It does not define a second user-context type or create Runtime identity/authorization authority.
- OpenAPI CI now resolves local references, cross-service document-plus-fragment references, and relative event-schema references. It verifies the Runtime reference resolves structurally to the provider schema rather than merely checking that a local name exists.

No separate Runtime watermark projection was added because this fixed host bundle does not need one. Runtime's internal Run/dual-subject watermark facts remain on their existing correctly owned contracts.

### TDD RED evidence

The focused compatibility and cross-service ownership tests were added before implementation:

```powershell
cd mate-platform-backend
.\.venv\Scripts\python.exe -m pytest packages/mate-kernel/tests/test_runtime_contracts.py::test_host_runtime_projection_accepts_control_plane_user_context_unchanged contracts/tests/test_openapi_ci.py::test_orchestrator_consumes_the_control_plane_user_context_projection -q
```

Result: `2 failed`. The Python test failed because Runtime exported no `HostRuntimeProjection`; the OpenAPI test failed because `orchestrator.yaml` still contained its local incompatible `UserContextProjection`.

### Focused GREEN evidence

After adding the typed composition/export and replacing the duplicate schema with the provider reference, the same command returned `2 passed in 0.17s`. The Python test issues a real Control Plane projection, including display name and preferences, and proves Runtime retains and serializes it unchanged. It also proves the field annotation is the exact provider class. The OpenAPI test proves the external reference resolves to the complete provider schema and that the provider, not Runtime, owns the required fields.

### Final GREEN verification

Exact affected Task 1/OpenAPI suite:

```powershell
cd mate-platform-backend
.\.venv\Scripts\python.exe -m pytest packages/mate-kernel/tests/test_runtime_contracts.py contracts/tests/test_openapi_ci.py -q
```

Result: `42 passed in 5.31s`.

Control Plane contract regression:

```powershell
.\.venv\Scripts\python.exe -m pytest packages/mate-kernel/tests/test_control_plane_contracts.py -q
```

Result: `20 passed in 1.73s`. The provider's Python contract and OpenAPI catalogue were not modified.

Strict checks:

```powershell
ruff check mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py mate-platform-backend/contracts/tests/test_openapi_ci.py --output-format concise
ruff format --check mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py mate-platform-backend/contracts/tests/test_openapi_ci.py
pyright mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime
.\mate-platform-backend\.venv\Scripts\python.exe -m compileall -q mate-platform-backend\packages\mate-kernel\src\mate_kernel\artifact mate-platform-backend\packages\mate-kernel\src\mate_kernel\runtime
git diff --check
```

Results: Ruff reported `All checks passed` and six files formatted; Pyright reported `0 errors, 0 warnings, 0 informations`; compileall and diff checks exited `0`.

The repository baseline command still exits `1` with the same two pre-existing documentation-era findings:

```text
SOURCE_RUNTIME_DIRECTORY_PRESENT: mate-platform-backend
SOURCE_RUNTIME_DIRECTORY_PRESENT: metaplatform-frontend
```

### Files changed in round 2

- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime/contracts.py`
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/runtime/__init__.py`
- `mate-platform-backend/packages/mate-kernel/tests/test_runtime_contracts.py`
- `mate-platform-backend/contracts/openapi/services/orchestrator.yaml`
- `mate-platform-backend/contracts/tests/test_openapi_ci.py`

### Preservation and concerns

`acceptance/repository-baseline.json`, both untracked `egg-info` directories, and `mate-platform-backend/uv.lock` remain untouched and unstaged. Existing services and databases were not modified.

The provider projection's existing custom `FrozenJsonDict` supports construction, validation, immutability, and serialization but does not expose Pydantic JSON-schema metadata; consequently direct `HostRuntimeProjection.model_json_schema()` generation currently raises `PydanticInvalidForJsonSchema`. This round avoids redefining that provider schema: the published interface uses the precise cross-service OpenAPI reference, and real provider-object acceptance/serialization is covered. Adding JSON-schema metadata to the Control Plane-owned preferences type would require a separately reviewed provider-contract fix.

### Round 2 commit

- `fbc5812 fix(runtime): consume control plane user projection`
