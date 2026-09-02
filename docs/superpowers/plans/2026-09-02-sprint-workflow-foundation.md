# Sprint Workflow Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the reusable PRD-to-validation workflow that every PI-0 through PI-6 Sprint uses to produce evidence for its existing delivery goal.

**Architecture:** Add a workflow projection and validator without creating a second Requirement, Interface, ownership, Goal Board, or release authority. Sprint 0.1 supplies the first workflow record and a pre-deployment Enabler Gate; product services, migrations, and platform-wide Compose remain out of scope.

**Tech Stack:** JSON Schema, JSON-compatible YAML, PowerShell 7 validation scripts, Pester-style PowerShell tests, Git blob/Digest bindings, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-09-02-metaplatform-sprint-workflow-design.md`

## Global Constraints

- Workflow is mandatory for every Sprint but is evidence projection only; existing Requirement, Interface, ownership, Goal Board and receipt artifacts remain authoritative.
- No Sprint becomes `DELIVERABLE` from documentation, local checks, mocks, generic SHA strings, or reused evidence classes.
- All production changes and bug fixes use TDD: write one focused behavior test, observe its expected failure before production code, implement the minimum change, run focused plus affected regressions, then review before the next task.
- Sprint 0.1 must not introduce product runtime, Alembic revisions, Docker services, or future-PI capability.
- All invalid input and missing evidence fails closed with stable error codes.

---

### Task 1: Register the Sprint Workflow authority

**Files:**
- Create: `acceptance/release/v1/sprint-workflows.schema.json`
- Create: `acceptance/release/v1/sprint-workflows.yaml`
- Modify: `scripts/lib/ReleasePlan.Validation.psm1`
- Modify: `scripts/tests/verify-release-plan.tests.ps1`

**Interfaces:** Produces `SprintWorkflow { sprint_id, goal_id, prd_ref, design_ref, story_dri, stages, evidence_manifest_ref, gate_id }`; consumes existing Sprint Board and Goal Board IDs.

- [ ] Write a failing test that rejects a workflow with an unknown Sprint/Goal pair, duplicate workflow, missing PRD/design, or Story DRI different from the registered commitment.
- [ ] Run `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1` and record the expected stable workflow validation failures.
- [ ] Create strict schema and a Sprint 0.1 workflow record; extend release validation to require exactly one matching workflow for every Board Sprint and to reject a second authority reference.
- [ ] Re-run the focused test and `pwsh -NoProfile -File scripts/verify-release-plan.ps1`; require pass for the valid record.
- [ ] Commit with `feat(workflow): register sprint workflow contracts`.

### Task 2: Add PRD and technical-design templates with machine references

**Files:**
- Create: `docs/superpowers/workflows/templates/sprint-prd-template.md`
- Create: `docs/superpowers/workflows/templates/sprint-technical-design-template.md`
- Create: `docs/superpowers/workflows/sprint-0.1/prd.md`
- Create: `docs/superpowers/workflows/sprint-0.1/technical-design.md`
- Modify: `scripts/lib/ReleasePlan.Validation.psm1`
- Modify: `scripts/tests/verify-release-plan.tests.ps1`

**Interfaces:** Consumes `SprintWorkflow`; produces linked PRD/design documents with exact Sprint, Goal, DRI, authority references, acceptance criteria, authorization, failure, recovery, and rollback sections.

- [ ] Write a failing test that rejects a PRD or design without the required identifier/header, authority links, acceptance criteria, failure behavior, or recovery/rollback section.
- [ ] Run the test and confirm it fails because the template validator is absent.
- [ ] Implement template/document validation; author the Sprint 0.1 governance-Enabler PRD and design without adding product requirements or future-PI runtime.
- [ ] Re-run focused and release-plan validation; ensure Markdown remains a projection rather than a new ownership source.
- [ ] Commit with `docs(workflow): add sprint PRD and design contracts`.

### Task 3: Make evidence classes independent and candidate-bound

**Files:**
- Create: `acceptance/release/v1/sprint-evidence-manifest.schema.json`
- Create: `acceptance/release/v1/sprint-evidence-manifests.yaml`
- Modify: `acceptance/release/v1/delivery-receipts.schema.json`
- Modify: `scripts/lib/DeliveryGoals.Validation.psm1`
- Modify: `scripts/tests/verify-delivery-goals.tests.ps1`

**Interfaces:** Produces `SprintEvidenceManifest` with separate unit, contract, integration, e2e, security, audit, observability, recovery, rollback, gate, deployment references and Git/sha256 bindings.

- [ ] Write failing tests for one SHA reused across evidence classes, missing required class, unresolved external SHA, candidate mismatch, and expired evidence.
- [ ] Run focused delivery-goal tests and confirm each failure has its intended stable code.
- [ ] Implement strict manifest schema and validator; require class-specific immutable bindings before a `DELIVERABLE` receipt can validate.
- [ ] Re-run delivery-goal tests, release-schema tests and a valid empty-PLANNED board verification.
- [ ] Commit with `feat(workflow): bind independent sprint evidence`.

### Task 4: Establish the structured GATE-0 Enabler Gate

**Files:**
- Create: `acceptance/gates/schema.json`
- Create: `acceptance/gates/environment-schema.json`
- Create: `acceptance/gates/component-matrix.yaml`
- Create: `acceptance/gates/gate-0-enabler.yaml`
- Create: `scripts/verify-sprint-gates.ps1`
- Create: `scripts/tests/verify-sprint-gates.tests.ps1`
- Modify: `acceptance/release/v1/sprint-board.schema.json`
- Modify: `acceptance/release/v1/sprint-board.yaml`

**Interfaces:** Produces a registered `GATE-0` with environment identity, validity, invalidation conditions, evidence classes and status (`NOT_EXERCISED`, `FAILED`, `PASSED`).

- [ ] Write failing tests for a free-text gate, absent environment identity, stale evidence, `NOT_EXERCISED` treated as pass, and Sprint 0.1 without a registered Enabler Gate.
- [ ] Run `pwsh -NoProfile -File scripts/tests/verify-sprint-gates.tests.ps1` and confirm failures.
- [ ] Implement schemas, matrix, verifier and structured Sprint Board gate dependency; record GATE-0 as Enabler pre-deployment and `NOT_EXERCISED`, never `PASSED`.
- [ ] Re-run focused Gate/release tests; prove the verifier refuses to treat the declared Gate as satisfied.
- [ ] Commit with `test(workflow): establish sprint enabler gate`.

### Task 5: Close Sprint 0.1 repository workflow and CI verification

**Files:**
- Create: `.github/workflows/sprint-workflow-validation.yml`
- Modify: `docs/superpowers/iterations/sprints/sprint-0.1.md`
- Modify: `docs/superpowers/iterations/pi-0-foundation-and-scope.md`
- Modify: `docs/README.md`
- Modify: `scripts/verify-release-plan.ps1`
- Modify: `scripts/tests/verify-release-plan.tests.ps1`

**Interfaces:** Consumes workflow, PRD/design, evidence manifest and Gate artifacts; produces Sprint 0.1 current-state validation and explicit blocked external evidence list.

- [ ] Write a failing test that rejects a Sprint workflow missing CI validation, its declared workflow documents, or a DRI/approval handoff.
- [ ] Run the focused test and verify the absent CI/workflow contract fails.
- [ ] Add CI validation and update PI/Sprint documentation with the Workflow stages, current `PLANNED` evidence state, external target/approval dependencies, and invalidation rules.
- [ ] Run all workflow, delivery-goal, release-plan, release-schema and repository-baseline tests; run their CLI validators; fix every defect in this Sprint before review.
- [ ] Commit with `test(workflow): close sprint zero one repository workflow`.

## Verification

The implementation is complete only when the workflow, Gate and evidence validators reject each documented negative case; all repository-level tests pass; documentation states Sprint 0.1 remains non-DELIVERABLE until real target-environment validation and human approvals occur. A final independent review verifies no new authority, product runtime, migration, Docker service, false `PASSED`, `DELIVERABLE`, deployment, or GA claim was introduced.
