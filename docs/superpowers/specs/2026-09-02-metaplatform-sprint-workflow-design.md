# MetaPlatform Sprint Workflow Design

## Purpose

Define the mandatory execution workflow for every MetaPlatform Sprint across PI-0 through PI-6. The workflow produces the evidence that may support a Sprint delivery-goal transition; it does not replace the existing Goal Board or change first-release scope.

## Boundary

The Sprint Workflow is the operational lifecycle of one Sprint. The Goal Board remains the single delivery-status projection.

```text
PRD -> technical design -> TDD red/green -> implementation -> test -> local deployment -> validation -> evidence package -> goal transition
```

Only valid, current evidence from the workflow may support `PLANNED -> READY -> ACTIVE -> DELIVERABLE`. `DELIVERABLE` remains pre-deployment readiness, not Feature Done, PI Exit, Docker execution, or GA.

## Required Workflow Stages

### 1. PRD

Each Sprint must publish a versioned PRD containing users, business scenario, outcome, in-scope and non-goals, Requirements, success metrics, acceptance criteria, risks, and explicit dependencies. A Story cannot enter `READY` without a unique DRI and mapped Requirement/authority references.

### 2. Technical Design

The design records authoritative objects and lifecycle operations, tenant and dual-subject authorization, API/MCP/A2A/event/UI contracts, schema and migration ownership, failure modes, observability, recovery, rollback, and compatibility. It must cite the authoritative Interface Registry rather than duplicate it.

### 3. Implementation

Work follows Adopt -> Configure -> Extend -> Build. Every behavior starts with a focused failing test whose failure is observed before production code is written; the minimal implementation must make it pass, followed by the affected regression suite and review. A bug starts with the same reproduce-fail-fix-regress cycle and must close within the current Sprint or invalidate the goal. Changes are small, reviewed, and keep authority boundaries intact. AI output remains a candidate and cannot become approval, publication, or external-side-effect fact.

### 4. Test

The required evidence set is independently classified: unit, contract, integration, real business E2E, security/tenant failure-closed, audit/observability, fault injection, recovery, and rollback. One digest or generic SHA reference cannot satisfy more than one evidence class. Failed tests are fixed within the same Sprint or explicitly invalidate the goal; no silent carryover or technical debt is hidden in a passing state.

### 5. Local Deployment

The Sprint deployment package declares the local runtime composition, immutable images/configuration, migration procedure, secrets by reference, health checks, shutdown, and rollback. It may run only the services authorized for the Sprint; it must not expose future-PI capability. Platform-wide Docker Compose remains governed by `GOAL-UNIFIED-DEPLOY`.

### 6. Validation

Validation runs the declared user scenario in the real Sprint target environment and verifies behavior, authorization, audit trail, observability, recovery, and rollback. Evidence binds the candidate Git commit/tree, target environment, configuration/policy/schema/artifact digests, operator, validity period, and invalidation triggers.

### 7. Evidence Package and Goal Update

The evidence package references the PRD, design, implementation candidate, independent test classes, deployment result, validation result, and approvals. Only after validation succeeds may the governed command transition the Sprint goal. Changed source authority, expired evidence, candidate drift, failed recovery/rollback, or failed Gate invalidates the goal.

## Workflow Contract

Every current and future Sprint will have a single workflow record containing:

- `sprint_id`, `goal_id`, `prd_ref`, `design_ref`, and DRI;
- requirement, interface, ownership, migration, and design-input references;
- ordered stage status and immutable evidence references;
- local deployment contract and authorized service boundary;
- Gate/environment/configuration/policy/schema/artifact bindings;
- approvals, decision, recovery and rollback results;
- current candidate commit/tree, validity window, and invalidation conditions.

The record is an evidence projection. Requirement, Interface, ownership, Goal Board, receipts, and release governance remain their existing authorities.

## Sprint 0.1 Application

Sprint 0.1 establishes the reusable workflow record/schema, validator, PRD and technical-design templates, independent evidence classifications, and the pre-deployment `GATE-0` Enabler Gate. It does not create product runtime, database migrations, Docker services, or future-PI capabilities. Sprint 0.1 becomes eligible for `DELIVERABLE` only when its workflow artifacts and real validation evidence satisfy its declared Enabler scope.

## Quality and Change Control

All workflow schema, validator, templates, and CI changes use TDD and task-level review. Any conflict with frozen Requirement, Interface, ownership, or Goal authorities is raised as a controlled change and re-frozen under existing governance; this workflow specification itself does not add or remove product scope.
