# Runtime WorkItem priority/dependency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the authoritative Runtime WorkItem contract with stable priority and same-session dependency facts so `REQ-M02-WORKITEM-READ` can be implemented without creating a second authority.

**Architecture:** Append migration `0017_runtime_work_item_priority_dependency_v1` after `0016`; keep PostgreSQL Runtime Ledger authoritative, use a normalized immutable dependency edge table, and enforce tenant, BusinessSession, dual-subject, watermark, CAS, idempotency and cycle fences in the existing repository/service path. This slice creates and reads dependency facts; dependency-set replacement/removal is explicitly deferred to a separate versioned-relation ADR. Update typed REST/OpenAPI and UI provider contracts from the same schema.

**Tech Stack:** PostgreSQL/Alembic, Python 3.12, SQLAlchemy, FastAPI/Pydantic, canonical OpenAPI YAML, pytest, Ruff, existing Runtime contract and migration validators.

**Spec:** `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`

## Global Constraints

- `0003` remains unchanged; the canonical migration head advances by one additive `0017` revision.
- Priority values are exactly `LOW | NORMAL | HIGH | URGENT`, with `NORMAL` as the default.
- Dependencies are same-tenant, same-BusinessSession prerequisite edges; self-edges, duplicate edges and transitive cycles are rejected.
- Inaccessible dependency facts fail closed and never disclose resource existence.
- Mutations require current human/employee authorization, watermarks, expected `state_version` and idempotency; no runtime DDL or in-memory authority.
- Dependency edges are immutable in this slice; UPDATE changes priority/approved draft fields only and cannot replace or remove dependency edges.
- Existing user WIP and runtime services are preserved.

---

### Task 1: Migration and database authority

**Files:**
- Create: `mate-platform-backend/packages/mate-tech-db/src/mate_tech_db/migrations/versions/0017_runtime_work_item_priority_dependency_v1.py`
- Modify: migration registry/chain and ownership manifests that enumerate the canonical head
- Test: existing migration chain, replay, rollback and Runtime ledger suites

**Interfaces:**
- Consumes: migration `0016_control_plane_outbox_retry_v1` and `work_items` primary/tenant/session keys.
- Produces: `work_items.priority` with default `NORMAL`; `work_item_dependencies` with tenant/session composite ownership, uniqueness, self-edge guard and a transaction-safe cycle check.

- [x] Write failing migration tests for head linkage, default backfill, duplicate/self/cross-tenant/cross-session rejection, cycle rejection, down/replay and clean ownership.
- [x] Run the focused migration tests and confirm they fail because revision `0017` and its objects do not exist.
- [x] Implement additive upgrade/down/replay with explicit owner comments and no changes to `0003`.
- [x] Run migration tests, SQL lint/compile checks and the repository baseline validator.
- [x] Commit only migration and its tests with `feat(db): add work item priority dependency authority` (`ba059f8`).

### Task 2: Kernel and repository contracts

**Files:**
- Modify: `mate-tech-kernel` WorkItem contract and `mate-tech-orchestrator` SQL model/repository/service
- Test: Runtime repository/service and tenant integration tests

**Interfaces:**
- Consumes: Task 1 schema and existing `VerifiedRuntimePrincipal`/dual-subject fence.
- Produces: typed `priority` and deterministically ordered dependency records; CREATE/READ dependency facts plus UPDATE priority with CAS and idempotent replay.

- [x] Add failing unit and repository tests for default/invalid priority, visible dependencies, dependency fail-closed, cycle rejection, stale watermarks, CAS mismatch and replay.
- [x] Run those tests to confirm the new fields and methods are absent.
- [x] Implement the smallest repository/service changes; keep all authorization predicates in the SQL authority query, recompute fact Digests on supported priority updates, and reject dependency replacement/removal as an explicit unsupported mutation.
- [x] Run focused Runtime, tenant and migration suites; live PostgreSQL cases are explicit skips when `METAPLATFORM_TEST_DATABASE_URL` is absent.
- [x] Commit with `feat(runtime): enforce work item priority dependency lifecycle` (`ab3d272`), then close replay/state issues in `ebccbdb` and `da1ec15`.

### Task 3: REST/OpenAPI/UI contracts

**Files:**
- Modify: `mate-tech-orchestrator` Runtime API, canonical `contracts/openapi/services/orchestrator.yaml`, M02 route contract tests and typed frontend Runtime client/provider
- Test: API/OpenAPI/provider contract and frontend tests

**Interfaces:**
- Consumes: Task 2 `WorkItemRecord` and dependency summary types.
- Produces: `getWorkItem` and mutation schemas exposing priority/dependencies without tenant or subject fields in request bodies.

- [x] Add failing route/schema tests for default priority, deterministic dependency ordering, typed invalid-priority and dependency-unmet responses, and stale `If-Match`/idempotency behavior.
- [x] Run API/OpenAPI/frontend tests to confirm the schema mismatch is detected.
- [x] Implement route and typed client changes; retire or correct the stale static create schema in the same patch.
- [x] Run backend focused tests, frontend tests, TypeScript typecheck, OpenAPI contract validator and `git diff --check`.
- [x] Commit with `feat(api): expose work item priority dependencies` (`df83e74`), then close response/header/type-safety findings in `d4625d0` and `0603634`.

### Task 4: Recovery, rollback and evidence

**Files:**
- Create: `.superpowers/sdd/sprint-1.2/workitem-priority-dependency-brief.md` and review report
- Modify: `docs/superpowers/iterations/sprints/sprint-1.2.md`, SDD progress ledger, current evidence manifest/registry references
- Test: recovery/rollback and CI workflow validation

**Interfaces:**
- Consumes: Tasks 1–3 commits and their test outputs.
- Produces: digest-bound evidence that distinguishes local/disposable/live-target status and keeps `VALIDATION`/`EVIDENCE_PACKAGE` blocked until formal gates pass.

- [x] Record implementation, contract, integration, security, audit, observability, recovery and rollback evidence with exact commands and results; bounded local evidence is recorded in `.superpowers/sdd/sprint-1.2/rollback-attestation-report.md`.
- [x] Run the independent scoped review; fix every Critical/Important finding before documentation (`7f35cb1` → `6e8bb2f` → `c7fd7e7`, final scoped review APPROVE).
- [x] Run GitHub Actions and record successful run `34164754473` against documentation commit `a23f647`.
- [x] Update Sprint 1.2 only to the achieved status; explicitly retain any NOT_EXERCISED or formal-target blockers.
- [x] Commit docs and push `main`; verify local/remote SHA and preserve the four pre-existing user paths.
