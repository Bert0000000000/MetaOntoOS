# WorkItem retire Task 4 evidence snapshot

Date: 2026-09-08  
Requirement: `REQ-M02-WORKITEM-RETIRE`  
Plan: `docs/superpowers/plans/2026-09-08-runtime-work-item-retire.md`

## Disposable PostgreSQL evidence

An isolated PostgreSQL 17 container was started from
`mate-platform-backend/docker-compose.test-postgres.yml` on loopback port
55433 with database `metaplatform_runtime_task2_retire_20260908`. The signed
projection-owner role was provisioned in that disposable database before
Alembic upgrade. The test URL used the installed `psycopg2` driver; no
production database or running service was changed.

```text
python -m pytest \
  packages/mate-tech-orchestrator/tests/test_runtime_ledger.py \
  packages/mate-tech-orchestrator/tests/test_work_item_priority_dependency_runtime.py \
  packages/mate-tech-orchestrator/tests/test_work_item_retire_live.py -q
60 passed
```

The new live acceptance tests exercised:

- current ImpactReport Digest → cancel CAS → idempotent replay;
- stale ImpactReport rejection before state mutation;
- immutable lifecycle command fact with result state/version;
- trigger-produced `audit_events` and `runtime_outbox` references for the
  WorkItem create/update lifecycle (one row per state-changing fact).
- archive after cancel using a fresh ImpactReport Digest;
- active Run rejection for close;
- unmet prerequisite rejection for close.

The disposable database was queried after the run: the lifecycle command had
`result_state=CANCELLED`, `result_state_version=1`, and its ImpactReport Digest
matched the report used for the command. The paired WorkItem outbox/audit rows
were present and distinct for the create and cancel state changes.

A second isolated database also completed the additive migration lifecycle:

```text
upgrade head  -> 0018_runtime_work_item_lifecycle_v1
downgrade     -> 0017_runtime_work_item_priority_dependency_v1
upgrade head  -> 0018_runtime_work_item_lifecycle_v1
```

All three Alembic operations completed successfully with an empty lifecycle
ledger. This is migration replay evidence only; it does not satisfy the
signed production rollback, backup/PITR or target-environment recovery Gate.

## Defect fixed during live verification

The first live run exposed two real issues. WorkItem PATCH sent a Python list
to a PostgreSQL `jsonb` column under the psycopg2 driver, and the retire query
attempted a row lock on `execution_leases` even though the Runtime role
intentionally has no UPDATE privilege there. The implementation now casts the
JSON payload explicitly and relies on the already locked WorkItem/active Run
fence while reading active leases without requesting an UPDATE lock. The live
regression passed after both fixes.

## Remaining acceptance boundary

Recovery/rollback drills, explicit concurrent retire/lease race evidence,
cloud/connected-private/disconnected-cell validation, formal target security
and current Gate evidence remain open. This snapshot is incremental PostgreSQL
evidence only; it is not Feature Done, Sprint Done, `DELIVERABLE` or
`platform-ga=PASSED`.
