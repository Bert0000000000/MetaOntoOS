# Sprint 0.2 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the governed Sprint 0.2 greenfield foundation: precise ownership, a single-head `0001_platform_foundation` migration, and a non-business frontend rendering-state contract.

**Architecture:** First make the Board, Workflow, ownership matrix and migration-chain schema express exactly what Sprint 0.2 owns. Then add a Python/Alembic foundation with no service surface, followed by a TypeScript frontend shell with no business route. Validators and CI compose the checks but must preserve `PLANNED`, empty delivery evidence and `GATE-0=NOT_EXERCISED`.

**Tech Stack:** Python 3.12, Alembic, SQLAlchemy, PostgreSQL SQL contracts, pytest, PowerShell 7, JSON Schema, React, Vite, TypeScript strict, Vitest, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md`

## Global Constraints

- `STORY-0.2-01` owns only reusable bootstrap assets, `0001_platform_foundation`, its foundation schema objects, migration tests and the non-business frontend state contract.
- No PI-1 through PI-6 feature table, API, event subject, product page, runtime authority, Keycloak/Supabase implementation, Kubernetes resource, shared Compose project, production DDL or passed Gate is allowed.
- `0001` creates only Tenant, Subject mapping, policy watermarks, audit, durable Outbox and migration-receipt foundation objects; it has one bounded downgrade and never creates human credentials.
- All application paths reject runtime DDL and `create_all()`; a production application account never receives DDL authority.
- Workflow, Requirement, Interface, ownership, Goal and receipt registries remain distinct authorities. Sprint 0.2 remains `PLANNED` until current independent real-environment evidence and approvals exist.
- Each behavior change follows RED → GREEN → focused regression; every implementation task receives an independent review before the next task begins.

---

### Task 1: Align Sprint 0.2 authority, ownership and migration metadata

**Files:**
- Create: `docs/superpowers/workflows/sprint-0.2/prd.md`
- Create: `docs/superpowers/workflows/sprint-0.2/technical-design.md`
- Modify: `acceptance/release/v1/ownership-matrix.schema.json`
- Modify: `acceptance/release/v1/ownership-matrix.yaml`
- Modify: `acceptance/release/v1/migration-chain.schema.json`
- Modify: `acceptance/release/v1/migration-chain.yaml`
- Modify: `scripts/lib/ReleasePlan.Validation.psm1`
- Modify: `scripts/tests/verify-release-plan.tests.ps1`

**Interfaces:** Consumes `SPRINT-0.2`, `GOAL-SPRINT-0.2`, the confirmed scope-alignment design, and the existing workflow projection. Produces `OwnershipEntry { kind, name, operation, owner_story, predecessor_story, source_plan }` supporting `column` and `migration-revision`, plus `MigrationRevision { revision, down_revision, owner_story, pi, introduced_pi, feature_activation_pi, owned_objects, rollback, replay, compatibility, evidence_slots }`.

- [ ] Write focused PowerShell test cases which copy a valid release fixture, then reject: a missing Sprint 0.2 PRD or design; a duplicate `Create` owner; a `Modify` record without its create predecessor; an out-of-order predecessor; a duplicate foundation table or column owner; `0001` with a non-`base` down revision; and a migration whose introduced PI is after its feature activation PI.
- [ ] Run `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1` and record each expected stable failure before modifying a validator.
- [ ] Extend the strict schemas and release-plan validation so Create ownership is unique per `(kind,name)`, Modify ownership references an earlier Create/Modify predecessor, and each `0001` owned object is present exactly once in the ownership matrix. Add the seven foundation object/table and tenant-column entries, bootstrap paths, frontend shell paths, and migrated future owner assignments specified by the scope-alignment design.
- [ ] Author PRD and technical design using the Sprint templates. Both documents must name `STORY-0.2-01`, list no product Requirement or Interface, enumerate the seven foundation objects, identify `GATE-0` as `NOT_EXERCISED`, and list real-environment approval/recovery/rollback evidence as absent external inputs.
- [ ] Re-run the focused release-plan tests and `pwsh -NoProfile -File scripts/verify-release-plan.ps1`; require a valid Sprint 0.2 document pair and ownership/migration registry.
- [ ] Commit `docs(sprint): align sprint zero two delivery authority`.

### Task 2: Create the Python/Alembic bootstrap and canonical migration validator

**Files:**
- Create: `mate-platform-backend/pyproject.toml`
- Create: `mate-platform-backend/alembic.ini`
- Create: `mate-platform-backend/alembic/env.py`
- Create: `mate-platform-backend/alembic/versions/0001_platform_foundation.py`
- Create: `mate-platform-backend/packages/mate-tech-db/src/mate_tech_db/__init__.py`
- Create: `mate-platform-backend/packages/mate-tech-db/src/mate_tech_db/migration_contracts.py`
- Create: `mate-platform-backend/tests/migrations/test_canonical_migration_chain.py`
- Create: `scripts/validate-migration-chain.ps1`
- Test: `mate-platform-backend/tests/migrations/test_canonical_migration_chain.py`

**Interfaces:** Consumes the Task 1 migration registry. Produces `FOUNDATION_REVISION = "0001_platform_foundation"`, `FOUNDATION_DOWN_REVISION = "base"`, `FOUNDATION_OBJECTS`, and `Validate-MigrationChain -Chain <path> -ProjectRoot <path>` which returns stable failure codes.

- [ ] Write pytest cases that import the future `migration_contracts` module and expect exact `FOUNDATION_REVISION`, exact object names, a `base` down revision, one chain head, and rejection of `create_all(` or `metadata.create_all(` in any application source path. Write PowerShell cases that corrupt an isolated chain fixture with a second head, unknown down revision, PI-order inversion, missing owned object or a revision source mismatch.
- [ ] Run the pytest file and `pwsh -NoProfile -File scripts/validate-migration-chain.ps1 -Chain <fixture>`; observe imports and validator behavior fail because the bootstrap and validator do not exist.
- [ ] Add the minimal pyproject dependency groups for Alembic, SQLAlchemy, psycopg and pytest; implement the migration constants and PowerShell validator without FastAPI, application startup, HTTP route, worker or runtime state. Use source parsing and registry data, not an in-memory substitute, for the DDL prohibition check.
- [ ] Add `0001_platform_foundation.py` with Alembic `revision`, `down_revision`, `upgrade()` and `downgrade()` declarations that use only the Task 1 foundation object names. Do not create `0002` or any product table.
- [ ] Re-run the focused pytest and PowerShell validator; require the valid canonical registry and source to pass, then run `git diff --check`.
- [ ] Commit `feat(database): establish sprint zero two migration bootstrap`.

### Task 3: Implement and test the bounded `0001_platform_foundation` schema

**Files:**
- Modify: `mate-platform-backend/alembic/versions/0001_platform_foundation.py`
- Create: `mate-platform-backend/tests/migrations/test_0001_platform_foundation.py`
- Create: `mate-platform-backend/tests/migrations/sql_assertions.py`
- Test: `mate-platform-backend/tests/migrations/test_0001_platform_foundation.py`

**Interfaces:** Consumes `FOUNDATION_OBJECTS`. Produces an Alembic revision whose `upgrade()` creates `platform_tenants`, `platform_subjects`, `policy_watermarks`, `audit_events`, `outbox_events` and `migration_receipts` with tenant binding and RLS policies; `downgrade()` removes only those objects in dependency-safe order.

- [ ] Write tests that inspect the emitted PostgreSQL DDL from `upgrade()` and fail when any required foundation table, `tenant_id`, RLS enablement, tenant policy, immutable audit payload constraint or durable outbox table is missing. Add negative tests that reject a `users` credential column, a `runs`/`leases` product table, a non-tenant audit/outbox table, a `create_all()` call, and a downgrade that drops an unknown future object.
- [ ] Run `python -m pytest mate-platform-backend/tests/migrations/test_0001_platform_foundation.py -q`; observe the expected failures against the Task 2 skeletal revision.
- [ ] Implement only the DDL required by the tests. Use `op.create_table`, database constraints and `op.execute` for RLS; do not create a service connection, a runtime DDL helper, an in-memory Outbox or a success Receipt producer. Make `downgrade()` reverse only its own revision objects.
- [ ] Re-run the migration test plus canonical-chain test. If an isolated disposable PostgreSQL URL is explicitly supplied through `METAPLATFORM_TEST_DATABASE_URL`, run a clean `base → 0001 → base → 0001` integration assertion; otherwise report it as unavailable without substituting a mock for target-environment evidence.
- [ ] Commit `feat(database): add platform foundation migration`.

### Task 4: Create the non-business frontend rendering-state contract

**Files:**
- Create: `metaplatform-frontend/package.json`
- Create: `metaplatform-frontend/tsconfig.json`
- Create: `metaplatform-frontend/vite.config.ts`
- Create: `metaplatform-frontend/apps/web/index.html`
- Create: `metaplatform-frontend/apps/web/src/main.tsx`
- Create: `metaplatform-frontend/apps/web/src/foundation/rendering-state.ts`
- Create: `metaplatform-frontend/apps/web/src/foundation/FoundationShell.tsx`
- Create: `metaplatform-frontend/apps/web/src/foundation/FoundationShell.test.tsx`
- Test: `metaplatform-frontend/apps/web/src/foundation/FoundationShell.test.tsx`

**Interfaces:** Produces `RenderingState = "EMPTY" | "LOADING" | "ERROR" | "DEGRADED"` and `FoundationShell({ state, message? })`. It consumes no API URL, authorization input, receipt, product route, Requirement or Interface Registry record.

- [ ] Write Vitest/React Testing Library cases that import the future type and component, render each state, reject an unsupported state at TypeScript compile time, and assert no navigation element targets a product route or external endpoint.
- [ ] Run the focused frontend test and `npm run typecheck`; observe failure because the frontend package and state contract do not exist.
- [ ] Add the strict Vite/React package, type contract and a single shell component that renders only the supplied state and optional text. Do not add a router, mock provider, API client, authorization evaluator, product page or production build/deploy configuration.
- [ ] Re-run the focused test, typecheck and production build. Record the artifact as a non-business scaffold, not a deployed frontend service.
- [ ] Commit `feat(frontend): add foundation rendering state contract`.

### Task 5: Close the Sprint 0.2 repository workflow without fabricating delivery evidence

**Files:**
- Modify: `.github/workflows/sprint-workflow-validation.yml`
- Modify: `docs/superpowers/iterations/sprints/sprint-0.2.md`
- Modify: `docs/superpowers/iterations/pi-0-foundation-and-scope.md`
- Modify: `docs/README.md`
- Modify: `scripts/verify-release-plan.ps1`
- Modify: `scripts/tests/verify-release-plan.tests.ps1`

**Interfaces:** Consumes the Task 1–4 workflow records, foundation contracts and test commands. Produces a CI closure contract that checks all Sprint 0.2 governance, migration and frontend commands, plus current-state documentation that leaves its Goal and Gate unpassed.

- [ ] Write release-plan tests that remove each Sprint 0.2 command from an isolated CI fixture and expect `SPRINT_WORKFLOW_CI_INVALID`; add a test that rejects Sprint 0.2 documentation claiming `DELIVERABLE`, `PASSED`, deployment or GA while the evidence manifest is empty.
- [ ] Run `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1` and record the expected CI/document contract failures.
- [ ] Add the exact backend migration, frontend test/typecheck/build and existing repository validation commands to CI. Update the PI, Sprint and documentation index with the actual scope, test evidence and explicit missing target-environment/approval/Gate evidence. Do not write a Goal transition, receipt, passed Gate, deployment candidate or Docker compose execution.
- [ ] Run all workflow, release-plan, delivery-goal, Gate, release-schema, repository-baseline, migration and frontend test commands. Run `git diff --check`; fix every discovered Sprint 0.2 defect before review.
- [ ] Commit `test(workflow): close sprint zero two repository foundation`.

## Verification

The branch is complete only when every Task review is clean; ownership and migration errors fail closed; `0001` contains only the defined foundation facts and bounded downgrade; the frontend exposes only the four rendering states; the CI contract requires every new command; and Sprint 0.2 documentation still records `PLANNED`, empty evidence and `GATE-0=NOT_EXERCISED`. A final whole-branch review must confirm no future PI capability, product API, service deployment, Docker platform stack, false receipt, DELIVERABLE or GA claim was introduced.
