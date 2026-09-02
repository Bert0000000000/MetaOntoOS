# Sprint Technical Design: SPRINT-0.2

- Sprint ID: SPRINT-0.2
- Goal ID: GOAL-SPRINT-0.2
- DRI: cross-functional-delivery-lead
- Story: STORY-0.2-01

## Authority references

This workflow record projects rather than replaces the approved scope and release registries.

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)
- [Scope-alignment design](../../specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md)

## Authoritative objects and lifecycle

The ownership matrix is authoritative for `OwnershipEntry { kind, name, operation, owner_story, predecessor_story, source_plan }`; it includes `column` and `migration-revision`. The migration chain is authoritative for `MigrationRevision` metadata. Sprint 0.2 owns only the six foundation tables (`platform_tenants`, `platform_subjects`, `policy_watermarks`, `audit_events`, `outbox_events`, `migration_receipts`) and the `tenant_id` column entry. It creates no product object lifecycle, Requirement, or Interface.

## Tenant and dual-subject authorization

The future `0001` contract binds tenant-scoped facts with `tenant_id` and must fail closed without the database tenant context. Human, Service, and Runtime subject mapping remains neutral; no identity broker, credentials, runtime action, or authorization decision is implemented by this task.

## Contracts and compatibility

The validator accepts a single Create owner and explicit same-resource, earlier predecessor-based Modify succession. `0001_platform_foundation` records `introduced_pi=PI-0`, `feature_activation_pi=PI-0`, and `down_revision=base`. Future migration-job, identity, recovery, evidence, and GA paths are owned by their specified Stories, and expose no contract through this Sprint.

## Schema and migration ownership

`STORY-0.2-01` is the single Create owner for the backend and frontend bootstrap paths, migration revision entry, and seven foundation ownership entries. `STORY-0.3-01` owns migration-job/release-evidence framework paths; `STORY-1.1-01` owns identity-chain paths; `STORY-6.2-01` owns recovery/PITR paths; `STORY-6.3-01` owns release-evidence and GA paths. This task registers metadata only; it creates no Alembic revision or DDL.

## Failure behavior

Release-plan validation fails closed for absent Sprint 0.2 workflow documents, duplicate Create ownership, a Modify without an earlier same-resource predecessor, an invalid `0001` base ancestor, an unexpected or multiply-owned foundation object, and introduced-PI/feature-activation-PI inversion. It does not infer a Goal or Gate transition.

## Observability

The validator emits stable failure codes for release governance. Its output is local planning validation only and creates no audit event, execution receipt, operational telemetry, or target-environment evidence.

## Recovery

Real-environment recovery evidence is an absent external input. If the ledger is defective, restore the last compatible reviewed governance revision, rerun the release-plan validations, and reconcile the affected ownership and migration entries; do not claim a database recovery drill.

## Rollback

Real-environment rollback approval and evidence are absent external inputs. Rollback is a compatible source-level restoration of the workflow documents, schemas, registry metadata, and validator. `GATE-0` remains `ENABLER` / `PRE_DEPLOYMENT` / `NOT_EXERCISED`; `GOAL-SPRINT-0.2` remains `PLANNED`.
