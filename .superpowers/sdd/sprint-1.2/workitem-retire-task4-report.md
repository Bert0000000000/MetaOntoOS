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
  packages/mate-tech-orchestrator/tests/test_work_item_retire_live.py \
  packages/mate-tech-orchestrator/tests/test_work_item_retire_recovery_live.py -q
64 passed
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
- residual active Lease rejection after its Run is terminal;
- direct runtime-role INSERT with a forged employee subject rejection;
- two-connection concurrent cancel with exactly one commit and one fail-closed result.

The disposable database was queried after the run: the lifecycle command had
`result_state=CANCELLED`, `result_state_version=1`, and its ImpactReport Digest
matched the report used for the command. The paired WorkItem outbox/audit rows
were present and distinct for the create and cancel state changes.

A second isolated database also completed the additive migration lifecycle and
the signed rollback boundary:

```text
upgrade head  -> 0018_runtime_work_item_lifecycle_v1
downgrade     -> 0017_runtime_work_item_priority_dependency_v1
upgrade head  -> 0018_runtime_work_item_lifecycle_v1
```

The populated-ledger downgrade first refused without changing the Alembic head
or command fact. After the fact was truncated only in the disposable database,
the signed 0018→0017 attestation was registered and consumed, the empty
downgrade/re-upgrade completed, and the pre-existing CANCELLED WorkItem was
archived after replay. The test also joined the three WorkItem state-change
facts to exactly three distinct audit/outbox pairs. This is bounded local
evidence; it does not satisfy signed production rollback, backup/PITR or
target-environment recovery Gate evidence.

## Defect fixed during live verification

The live runs exposed and closed four issues: WorkItem PATCH sent a Python list
to PostgreSQL `jsonb`; retire attempted an unauthorized `execution_leases` row
lock; residual leases were hidden when their Run was terminal; and the 0018
ledger trigger did not fully revalidate the current dual subject, assignment
and watermarks. The implementation now casts JSON explicitly, reads leases
without requesting UPDATE privilege, treats unrevoked leases as blockers, and
uses a dedicated signed 0018 rollback seam plus current authority checks.

## Remaining acceptance boundary

Cloud/connected-private/disconnected-cell validation, formal target security,
backup/PITR observation and current Gate evidence remain open. This snapshot is
incremental disposable-PostgreSQL evidence only; it is not Feature Done, Sprint
Done, `DELIVERABLE` or `platform-ga=PASSED`.
