# Sprint PRD: SPRINT-0.2

- Sprint ID: SPRINT-0.2
- Goal ID: GOAL-SPRINT-0.2
- DRI: cross-functional-delivery-lead
- Story: STORY-0.2-01
- Story delivery lead: Platform Foundation Lead

## Users

Platform foundation engineers and delivery-governance participants preparing the first greenfield migration and non-business frontend-state contracts.

## Business scenario

The team needs a single, machine-verifiable foundation ownership and migration ledger before later Stories create any product runtime, identity chain, migration-job, recovery, or GA capability.

## Outcome

Align the Sprint 0.2 workflow with the approved foundation scope: bootstrap paths, `0001_platform_foundation`, its seven owned objects, and a future non-business frontend state shell only.

## In scope

- `STORY-0.2-01` ownership of backend/bootstrap, `0001`, migration-test, frontend-bootstrap, and foundation-shell paths.
- The six foundation tables: `platform_tenants`, `platform_subjects`, `policy_watermarks`, `audit_events`, `outbox_events`, and `migration_receipts`.
- The neutral `tenant_id` column ownership entry.
- Strict predecessor ownership and migration PI metadata validation.

## Non-goals

- No product Requirement, Interface Registry record, product API, runtime authority, deployment, Docker stack, migration job, identity chain, recovery flow, or frontend shell implementation is delivered here.
- No Goal transition, Gate pass, execution receipt, real-environment approval, recovery, rollback, or GA evidence is created.

## Requirements and authority references

SPRINT-0.2 has zero product Requirements and zero Interface Registry assignments. The registered authorities remain authoritative:

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)

## Success metrics

- Exactly one Create owner exists for each owned resource, and successor Modify records cite an earlier same-resource predecessor.
- `0001_platform_foundation` has `base` as its predecessor and exactly the seven registered foundation objects.
- The migration registry rejects an introduced PI later than the feature-activation PI.

## Acceptance criteria

1. The PRD and technical design identify `SPRINT-0.2`, `GOAL-SPRINT-0.2`, and `STORY-0.2-01`.
2. Both documents list no product Requirement or Interface and enumerate the seven foundation objects.
3. The release-plan validator rejects a missing Sprint 0.2 document pair, duplicate Create ownership, unordered predecessors, invalid `0001` metadata, duplicate foundation ownership, and PI inversion.
4. `GATE-0` remains `ENABLER` / `PRE_DEPLOYMENT` / `NOT_EXERCISED`; the Goal remains `PLANNED` and evidence remains empty.

## Risks

- A future Story could silently become a second Create authority instead of declaring an ordered Modify predecessor.
- Governance documents could be misread as delivery, approval, recovery, rollback, or Gate evidence.

## Dependencies

- The approved [Sprint 0.2 scope-alignment design](../../specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md).
- Real-environment approval, recovery, and rollback evidence are absent external inputs and are not substituted with local validation.
