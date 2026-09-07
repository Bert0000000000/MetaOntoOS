# Runtime WorkItem update contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the bounded `REQ-M02-WORKITEM-UPDATE` PATCH contract for editable WorkItem drafts while preserving immutable identity, dependency facts and Run execution facts.

**Architecture:** Keep the existing Runtime repository as the single PostgreSQL authority. Extend the existing PATCH through a typed optional-field request, a single locked SQL update, and the existing dual-subject/watermark predicates. A WorkItem is editable only in `OPEN` with no EmployeeRun; all updates recalculate the WorkItem Digest and remain CAS/idempotent/audited.

**Tech Stack:** Python 3.12, FastAPI/Pydantic, SQLAlchemy/PostgreSQL, pytest, TypeScript/Vitest, canonical OpenAPI YAML, Docker Compose disposable PostgreSQL.

**Spec:** `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`, `acceptance/release/v1/requirements.yaml` (`REQ-M02-WORKITEM-UPDATE`), `docs/superpowers/specs/2026-09-01-metaplatform-product-modules-design.md`.

## Global Constraints

- Editable PATCH fields are exactly `scopes`, `budget`, `assigned_employee_instance_id`, `deadline`, and `priority`.
- `work_item_key`, tenant/session identity, state, state version and dependency edges are immutable through PATCH.
- Omitted fields retain current values; `assigned_employee_instance_id: null` means explicit unassignment; at least one editable field is required.
- Only `OPEN` WorkItems with no EmployeeRun may change; otherwise fail closed with a typed conflict.
- Every mutation requires current dual-subject authorization, all watermarks, `If-Match`, `Idempotency-Key`, tenant fencing, Digest recomputation and transactional audit/outbox facts.
- Preserve user WIP, running services and the existing 0017 dependency/rollback authority.

---

### Task 1: Freeze contract and failing backend tests

**Files:**
- Modify: `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/tests/test_runtime_api.py`
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/tests/test_work_item_priority_dependency_runtime.py`
- Create: `mate-platform-backend/tests/runtime/test_work_item_update_contract.py`

**Interfaces:**
- Request: `WorkItemUpdateRequest` with optional `scopes`, `budget`, `assigned_employee_instance_id`, `deadline`, `priority`, plus existing rejected `dependency_ids`.
- Repository: `update_work_item(..., scopes, budget, assigned_employee_instance_id, deadline, priority, ...)` using an explicit sentinel for omitted fields.
- Errors: typed errors for empty patch, non-OPEN/Run-started mutation, invalid deadline/assignee and CAS/idempotency conflict.

- [x] Add the ADR field/lifecycle rules before production changes.
- [x] Add failing API tests for a combined patch, omitted-field preservation, explicit null unassignment, empty-body rejection, unknown-field rejection and dependency rejection.
- [x] Add failing repository/service tests for no-Run fence, future UTC deadline, positive budget/non-empty scopes, assignee visibility, full-patch idempotent replay and stale CAS.
- [x] Run the focused tests and record the expected RED failures.

### Task 2: Implement Runtime backend mutation

**Files:**
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/api/runtime.py`
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/runtime/service.py`
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/runtime/repository.py`
- Modify: `mate-platform-backend/services/runtime/runtime_server.py`
- Modify: backend runtime model/error modules as required by existing patterns.

**Interfaces:**
- The route passes only server-validated fields and headers to Runtime; it never accepts tenant or subject identity from JSON.
- The repository locks the WorkItem, checks current authorization and watermarks, rejects any existing Run, validates the target assignee, applies a CAS update and writes one Digest/audit/outbox fact in the same transaction.

- [x] Implement the minimal optional-field/sentinel plumbing and typed validation.
- [x] Implement the locked no-Run predicate and target assignee same-tenant/current-authority checks.
- [x] Include all resulting fields and deterministically ordered dependencies in the canonical Digest; compare complete request content for replay.
- [x] Run focused backend tests, then the complete orchestrator test suite and Ruff/type checks.
- [x] Commit as `feat(runtime): complete work item draft update contract` (`8c594e1`).

### Task 3: REST/OpenAPI and frontend typed client

**Files:**
- Modify: `mate-platform-backend/contracts/openapi/services/orchestrator.yaml`
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/tests/test_runtime_api.py`
- Modify: `metaplatform-frontend/apps/web/src/m02/m02-runtime-client.ts`
- Modify: `metaplatform-frontend/apps/web/src/m02/m02-runtime-client.test.tsx`

**Interfaces:**
- OpenAPI PATCH properties mirror the exact backend field set, all optional, with `minItems: 1`/positive budget/future date constraints where representable.
- The frontend request type preserves omission versus explicit `null`, sends CAS/idempotency headers, decodes the unchanged WorkItem response and maps typed backend conflicts.

- [x] Add failing frontend/OpenAPI tests for combined patch serialization, explicit null, empty patch and Run-started conflict mapping.
- [x] Update the canonical schema and typed client/error classes without exposing tenant or subject fields.
- [x] Run Vitest, TypeScript strict checks, API/OpenAPI tests and diff checks.
- [x] Commit as `feat(api): expose editable work item draft fields` (included in `8c594e1`).

### Task 4: Disposable PostgreSQL, recovery evidence and documentation

**Files:**
- Modify: `.superpowers/sdd/sprint-1.2/progress.md`
- Create: `.superpowers/sdd/sprint-1.2/workitem-update-report.md`
- Modify: `docs/superpowers/iterations/sprints/sprint-1.2.md`
- Modify: `docs/superpowers/plans/2026-09-08-runtime-work-item-update.md`
- Modify: current acceptance evidence/registry references only when the executed evidence supports it.

**Interfaces:**
- Evidence distinguishes focused/unit, disposable PostgreSQL, local Docker, remote CI and formal target Gate status.
- Recovery evidence proves replay/idempotency, stale-CAS refusal and rollback preserves immutable dependency facts; it does not claim GA.

- [ ] Run the disposable PostgreSQL positive/negative/replay/CAS/no-Run cases and capture exact commands/results.
- [x] Run repository baseline/release-plan validators and GitHub Actions; record remote SHA and workflow conclusion (`6ddfd6e`, workflow `34167925885` success).
- [x] Have an independent scoped review inspect the implementation diff and fix all Critical/Important findings through the implementer.
- [x] Update Sprint 1.2 achieved evidence while retaining formal target blockers; commit docs and push only the task commits.
