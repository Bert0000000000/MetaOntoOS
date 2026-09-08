# Runtime WorkItem retire lifecycle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the governed WorkItem cancel/close/archive lifecycle without bypassing ImpactReport confirmation, Run/Lease safety, dependency satisfaction or immutable command replay.

**Architecture:** Add an additive lifecycle-command ledger after migration 0017; keep WorkItem state in the existing Runtime Ledger and use the ledger only for immutable command receipts/replay. Compute a tenant-scoped ImpactReport projection from locked current facts, bind its Digest to every command, and use one transactional CAS transition with existing audit/outbox triggers.

**Tech Stack:** Alembic/PostgreSQL, Python/FastAPI/Pydantic, pytest, canonical OpenAPI YAML, TypeScript/Vitest, Docker Compose PostgreSQL.

**Spec:** `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md` (WorkItem retire addendum), `acceptance/release/v1/requirements.yaml` (`REQ-M02-WORKITEM-RETIRE`).

## Global Constraints

- `cancel`: OPEN/BLOCKED → CANCELLED; active Run rejects with `WORK_ITEM_ACTIVE_RUN`.
- `close`: OPEN/BLOCKED → CLOSED; no Run and all visible prerequisites CLOSED.
- `archive`: CLOSED/CANCELLED → ARCHIVED; current ImpactReport Digest, no blockers and no active Run.
- All commands require current dual-subject authorization, watermarks, `If-Match`, `Idempotency-Key`, tenant/session fencing and append-only command replay.
- Dependency edges remain immutable; `create_run` must fail closed when any prerequisite is not CLOSED.
- User WIP, running services and existing 0017 rollback authority are preserved.

---

### Task 1: Contract RED and migration design

**Files:**
- Modify: `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`
- Create: `mate-platform-backend/alembic/versions/0018_runtime_work_item_lifecycle_v1.py`
- Modify: `acceptance/release/v1/migration-chain.yaml` and migration ownership/schema manifests
- Test: migration chain and lifecycle contract tests

**Interfaces:**
- `work_item_lifecycle_commands`: tenant/work-item, action, command Digest, expected/result version/state, ImpactReport Digest, actor/watermarks, immutable result fact Digest.
- Migration remains one-head, additive, replayable and rollback-fenced under the existing signed maintenance authority.

- [x] Freeze the state matrix, ImpactReport Digest and command replay rules in the ADR addendum.
- [x] Add failing migration tests for 0018 linkage, append-only command facts, uniqueness, tenant ownership and rollback/replay.
- [x] Run migration tests and record RED before implementing 0018; local contract is green after the additive migration.

### Task 2: Runtime repository and dependency/run safety

**Files:**
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/runtime/repository.py`
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/runtime/service.py`
- Modify: `mate-platform-backend/services/runtime/runtime_server.py`
- Test: Runtime repository/service lifecycle tests

**Interfaces:**
- `get_work_item_impact(work_item_id, principal) -> WorkItemImpactReport`.
- `retire_work_item(action, work_item_id, expected_state_version, impact_report_digest, idempotency_key, principal) -> WorkItemRecord`.

- [x] Add failing tests for state matrix, current ImpactReport Digest, active Run/Lease rejection, prerequisite satisfaction, CAS, replay and command-content conflict.
- [x] Implement locked ImpactReport computation and append-only command receipt.
- [x] Enforce prerequisite `CLOSED` in `create_run` and preserve dependency edge facts.
- [x] Run focused repository/service tests and static checks.

### Task 3: REST/OpenAPI/frontend surfaces

**Files:**
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/api/runtime.py`
- Modify: `mate-platform-backend/contracts/openapi/services/orchestrator.yaml`
- Modify: `mate-platform-backend/packages/mate-tech-orchestrator/tests/test_runtime_api.py`
- Modify: `metaplatform-frontend/apps/web/src/m02/m02-runtime-client.ts`
- Modify: `metaplatform-frontend/apps/web/src/m02/m02-runtime-client.test.tsx`

**Interfaces:**
- `GET /work-items/{id}/impact` returns typed Digest/blockers.
- `POST /work-items/{id}:cancel|close|archive` returns `WorkItemRead`; body never contains tenant/subject/state.
- Typed errors include stale ImpactReport, active Run, unsatisfied dependency, invalid transition and CAS conflict.

- [x] Add failing API/OpenAPI/frontend tests for headers, typed action paths, stale impact and error decoding.
- [x] Implement routes/client methods and canonical schemas.
- [x] Run backend contract tests, Vitest, TypeScript and OpenAPI validators.

### Task 4: Real PostgreSQL, recovery and evidence

**Files:**
- Create: `.superpowers/sdd/sprint-1.2/workitem-retire-report.md`
- Modify: `.superpowers/sdd/sprint-1.2/progress.md`, `docs/superpowers/iterations/sprints/sprint-1.2.md`
- Test: disposable PostgreSQL lifecycle and recovery/rollback checks

**Interfaces:**
- Evidence distinguishes local focused tests, disposable PostgreSQL, CI and formal target Gate evidence.

- [ ] Run migration upgrade/down/replay and lifecycle positive/negative/replay tests against disposable PostgreSQL.
- [ ] Verify audit/outbox one-and-only-once, dependency blocking after cancel/archive and active-Run/Lease fail-closed behavior.
- [ ] Run independent scoped review and close all Critical/Important findings.
- [ ] Update Sprint evidence without claiming formal completion; push task commits and record CI.
