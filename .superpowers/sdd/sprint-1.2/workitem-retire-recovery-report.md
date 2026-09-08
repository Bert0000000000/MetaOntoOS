# WorkItem retire recovery and rollback evidence

Date: 2026-09-08
Requirement: `REQ-M02-WORKITEM-RETIRE`
Migration: `0018_runtime_work_item_lifecycle_v1`

## Disposable PostgreSQL run

The test used the task-owned PostgreSQL 17 Compose project on loopback port
55433 and a fresh database named
`metaplatform_runtime_task2_recovery_20260908`. It was not a production or
shared target database. The command was run from `mate-platform-backend` with
`METAPLATFORM_TEST_DATABASE_URL` set only for the process:

```powershell
python -m pytest `
  packages/mate-tech-orchestrator/tests/test_runtime_ledger.py `
  packages/mate-tech-orchestrator/tests/test_work_item_priority_dependency_runtime.py `
  packages/mate-tech-orchestrator/tests/test_work_item_retire_live.py `
  packages/mate-tech-orchestrator/tests/test_work_item_retire_recovery_live.py -q --tb=short
```

Result: `64 passed` in the final fresh disposable run.

## Recovery and rollback slice

`test_0018_populated_downgrade_refuses_then_replays_and_recovers` exercised
the following real database sequence:

1. Create a WorkItem and cancel it through the Runtime repository, producing a
   lifecycle command fact in the 0018 ledger.
2. Attempt `0018 → 0017`; the populated-ledger guard rejects the downgrade.
   The Alembic head remains 0018 and the command fact remains present.
3. Register and consume a deployment-signed 0018→0017 attestation, then, in
   the disposable database only, truncate the test ledger after the refusal
   assertion and execute `0018 → 0017` successfully.
   The attestation and immutable receipt are stored in the dedicated 0018
   rollback archive; the shared 0003b/0017 maintenance tables are not widened.
4. Execute `0017 → 0018` and verify the lifecycle table and Alembic head are
   restored.
5. Read the pre-existing CANCELLED WorkItem after replay and archive it using
   a fresh ImpactReport Digest; the new ARCHIVED command fact is persisted.

This proves migration guard behavior, transaction-preserving refusal,
empty-ledger downgrade/re-upgrade, preservation of the parent 0017 rollback
constraints, and post-replay lifecycle recovery. The test does not make
production lifecycle facts deletable; the truncate is explicitly restricted
to the disposable evidence database.

## Boundary

This is bounded local PostgreSQL evidence. Signed production rollback
operations, backup/PITR restore, cloud and connected-private target recovery,
formal target security, and current `platform-ga` evidence remain open. No
Feature Done, Sprint Done, Deliverable, or GA claim is made.
