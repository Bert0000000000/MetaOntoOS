# ADR: Runtime WorkItem priority and dependency authority

- Status: Accepted
- Date: 2026-09-08
- Scope: PI-1 / SPRINT-1.2 / `REQ-M02-WORKITEM-CREATE`, `REQ-M02-WORKITEM-READ`, `REQ-M02-WORKITEM-UPDATE`
- Owners: Runtime domain lead, data platform lead

## Context

The product requirement requires WorkItem reads to expose负责人、状态、优先级、期限和依赖, and requires draft updates to support priority. The current greenfield Runtime authority stores only the existing Ledger fields in migration `0003_runtime_employee_artifact_core_v1`; it has no authoritative priority type or dependency relation. Adding fields without defining their lifecycle would create an interface that cannot be safely authorized, replayed, or rolled back.

This ADR closes that semantic gap without rewriting migration `0003` or creating a second WorkItem authority.

## Decision

### Priority

`work_items.priority` is a server-owned PostgreSQL enum represented at API boundaries as the exact uppercase strings `LOW`, `NORMAL`, `HIGH`, and `URGENT`. `NORMAL` is the default for existing and newly created WorkItems. Ordering is `LOW < NORMAL < HIGH < URGENT`; clients must not submit numeric ranks or tenant-defined values. Adding a value requires a new versioned contract and additive migration; removing or renaming a value is a breaking change.

### Dependencies

Dependencies are authoritative rows in `work_item_dependencies`, not a JSON array copied into a WorkItem. Each row contains `tenant_id`, `business_session_id`, `work_item_id`, `depends_on_work_item_id`, creation actor and timestamps, and the immutable audit/fact Digest reference required by the Runtime ledger.

The relation is constrained as follows:

- both WorkItems must belong to the same tenant and the same open BusinessSession;
- a WorkItem cannot depend on itself;
- `(tenant_id, work_item_id, depends_on_work_item_id)` is unique;
- dependency insertion rejects a transitive cycle in the same transaction;
- edges are append-only facts for a WorkItem version. This slice supports dependency creation and read only; replacing or removing a dependency set requires a separate versioned-relation ADR and is not accepted by the current UPDATE contract;
- a dependency is satisfied only when the referenced WorkItem is `CLOSED` (the existing 0003 terminal success state); `OPEN`, `IN_PROGRESS`, `BLOCKED`, `CANCELLED` and `ARCHIVED` are not satisfied. This slice does not extend the existing WorkItem state enum.

The Runtime must not reveal the existence of an inaccessible dependency. If any edge or referenced WorkItem fails the current tenant, human/employee, BusinessSession, authorization, policy, relationship or revocation fence, the whole WorkItem read fails closed.

### Lifecycle and authority

- CREATE accepts optional `priority` (default `NORMAL`) and dependency IDs. It validates all dependency edges before the WorkItem fact is committed.
- READ returns the server-owned priority and deterministically ordered dependency summaries/IDs.
- UPDATE may change priority and the already-supported draft fields only while the WorkItem is an editable draft (`OPEN`) and requires expected `state_version`, idempotency key, current dual-subject authorization and all current watermarks. Updates recompute the WorkItem fact Digest and append audit/outbox facts in the same transaction. Dependency edges are not replaced or removed by this slice because the 0017 edge facts are immutable.
- The concrete PATCH field set for this slice is `scopes`, `budget`, `assigned_employee_instance_id`, `deadline`, and `priority`. `work_item_key`, `tenant_id`, `business_session_id`, `state`, `state_version`, and dependency edges are immutable through PATCH. Omitted fields retain their current value; `assigned_employee_instance_id: null` explicitly unassigns. At least one editable field must be supplied, and unknown fields are rejected. `scopes` must be non-empty, `budget` must remain positive, and `deadline` must be a future UTC timestamp at commit time. The target assignee must be an active same-tenant EmployeeInstance visible under the current dual-subject authorization and watermark fence.
- PATCH is accepted only while the WorkItem is `OPEN` and has no EmployeeRun row. `OPEN` is therefore an editable draft state only before execution begins; once a Run exists, updates fail closed with a typed conflict so the Run's assignment, scopes, budget and deadline remain immutable. Dependency replacement/removal continues to return `WORK_ITEM_DEPENDENCIES_IMMUTABLE`.
- A WorkItem with an unsatisfied dependency cannot start a Run; the action fails closed with a typed dependency-unmet result and a recovery path. READ remains available when the dependency is visible and current.
- Dependency edges never grant access and never bypass Run/Lease reauthorization.

### Migration and compatibility

The implementation uses a new single-head migration `0017_runtime_work_item_priority_dependency_v1` after the current `0016_control_plane_outbox_retry_v1`. Migration `0003` remains unchanged. Upgrade is additive and backfills `NORMAL` for existing rows; dependency rows start empty. Downgrade removes the 0017 Runtime objects only after atomically consuming one current, exact signed quiescence attestation into an immutable execution receipt. The receipt is self-contained audit authority: it binds the attestation UUID, payload and signature Digests, database, revision pair, retained ACL Digest and execution identity, but has no foreign key that owns or blocks the 0003b attestation table lifecycle. Its unique consumed payload Digest survives deeper attestation projection teardown/recreation, so the same signed payload cannot authorize another downgrade and each later execution requires a new signed nonce. The attestation row and exact-pair constraint remain immutable while the 0003b projection exists; 0003b may remove its own table during a deeper rollback without deleting the retained receipt. This cross-version audit extension is explicitly registered in the canonical migration chain and never rewrites immutable historical facts. Replay is otherwise idempotent and preserves the same WorkItem and edge Digests.

The Runtime typed contract, canonical OpenAPI, Interface Registry and tests are updated together. The stale static `CreateWorkItemRequest` definition must not be used as an authority; it is corrected or explicitly retired in the same change.

## WorkItem retire addendum (2026-09-08)

The `REQ-M02-WORKITEM-RETIRE` lifecycle is a separate command contract; it is not an implicit extension of PATCH. The Runtime exposes an immutable, tenant-scoped WorkItem ImpactReport projection and requires its current Digest on every retire command. The report includes the WorkItem identity, current state/version/fact Digest, active Run count, dependency and reverse-dependency Digests, blockers and retention/recovery implications. A changed dependency or state invalidates the confirmation.

The command surfaces are `POST /work-items/{id}:cancel`, `POST /work-items/{id}:close`, and `POST /work-items/{id}:archive`. Each requires `If-Match` and `Idempotency-Key`; the JSON body contains only `impact_report_digest` (archive additionally requires the same field, not a caller-supplied state). The command ledger is append-only and records command Digest, expected/result versions, result state, ImpactReport Digest, actor/watermarks and immutable result fact Digest, so replay remains correct after later lifecycle commands.

The bounded state matrix is:

- `cancel`: `OPEN` or `BLOCKED` → `CANCELLED`; no active EmployeeRun is permitted. `IN_PROGRESS` with an active Run fails closed with `WORK_ITEM_ACTIVE_RUN` and must be cancelled through the Run/Lease command path; `CANCELLED` is an idempotent replay only.
- `close`: `OPEN` or `BLOCKED` → `CLOSED`; no EmployeeRun exists and every visible prerequisite is `CLOSED`. `IN_PROGRESS`, `CANCELLED` and `ARCHIVED` reject the command.
- `archive`: `CLOSED` or `CANCELLED` → `ARCHIVED`; no active Run, current ImpactReport Digest and no unresolved blocker. `ARCHIVED` is terminal and cannot be reopened.

All commands re-authorize the current tenant, BusinessSession, human/employee subjects and policy/relationship/revocation watermarks, lock the WorkItem, compare the expected version and recompute the ImpactReport inside the same transaction before changing state. Triggers continue to append audit and outbox facts. Cancel/archive transitions do not rewrite dependency edges; dependents observe the prerequisite's non-`CLOSED` state and cannot create a Run until all prerequisites are satisfied. `create_run` must enforce this invariant, not only the read projection.

The addendum requires an additive lifecycle-command migration and synchronized REST/OpenAPI/frontend contracts. It does not claim WorkItem retire completion until real PostgreSQL, active-Run/Lease, dependency, ImpactReport staleness, replay, audit/outbox, recovery and rollback evidence are current.

## Alternatives rejected

- JSONB dependency lists: rejected because they cannot enforce tenant/session ownership, uniqueness, or cycle checks transactionally.
- Numeric or tenant-configurable priority: rejected because ordering and compatibility would not be stable across projections and replays.
- Cross-session dependencies: rejected for this slice because the current WorkItem authority and visibility fence are BusinessSession-scoped; a future cross-session relation requires a separate Requirement and ADR.
- In-place mutation of dependency facts: rejected because Runtime facts and audit references must remain replayable and immutable.

## Consequences

This decision makes the missing WorkItem fields implementable and testable, but it does not complete the broader Sprint 1.2 goal. Dependency-set replacement/removal remains an explicit follow-up design item, not an implicit technical debt item. The implementation still needs migration evidence, REST/OpenAPI/UI contracts, tenant and dual-subject tests, cycle and CAS tests, idempotency replay, recovery/rollback evidence, and current Gate evidence before `REQ-M02-WORKITEM-READ` or Sprint 1.2 can be marked complete.
