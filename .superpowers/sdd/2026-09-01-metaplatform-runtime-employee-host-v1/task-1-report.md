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
