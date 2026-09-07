# Sprint 1.2 0017 rollback attestation report

Date: 2026-09-08

Status: fix round 2 implemented and verified in a task-scoped disposable PostgreSQL 17
database. This is bounded local evidence, not `platform-ga`, cloud
preproduction, or connected-private preproduction acceptance.

## Scope and root cause

Migration `0017_runtime_work_item_priority_dependency_v1` guarded populated
`work_items` and `work_item_dependencies`, but an empty downgrade proceeded
without calling the maintenance rollback attestation authority. The existing
attestation table, seven-argument record function, parameterless assertion
function, and Python payload type were intentionally fixed to the historical
`0003b_control_approval_owner_v1 -> 0003a_control_seam_canonical_v1` pair, so
they could not represent the 0017 rollback pair.

## RED evidence

Before production changes, a task-owned PostgreSQL 17 container on a dynamic
loopback port was upgraded through the canonical chain to 0017. The runner set
`METAPLATFORM_0017_ROLLBACK_DATABASE_URL` only for this command:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py -q --tb=short
```

Result: exit 1, `2 failed, 7 passed`.

- `test_empty_downgrade_without_valid_attestation_refuses_before_drop` failed
  with `Failed: DID NOT RAISE <class 'Exception'>`; the empty downgrade was
  incorrectly allowed.
- `test_empty_downgrade_accepts_only_current_signed_0017_attestation` failed
  because `MaintenanceRollbackAttestation1` rejected both the 0017 source and
  0016 target literals.

The focused payload regression was also run before changing production code:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\packages\mate-tech-db\tests\test_maintenance_rollback_attestation.py::test_0017_revision_pair_is_valid_but_cross_revision_pairs_are_rejected -q --tb=short
```

Result: exit 1, `1 failed`; the same two literal validation errors proved the
missing attestation representation.

## Design decisions

- The Python signed payload contract now accepts exactly two closed revision
  pairs: the historical 0003b pair and the new 0017-to-0016 pair. Cross-pair
  combinations remain invalid.
- 0017 replaces the two independent historical source/target checks with one
  exact-pair check. The pair check is retained after downgrade because the
  successfully consumed 0017 attestation is an immutable historical fact.
  The 0017 writer overload is removed, so an 0016 database cannot create new
  0017 attestations.
- The historical seven-argument record function and parameterless assertion
  function are unchanged. 0017 adds owner-scoped SECURITY DEFINER overloads
  with explicit source and target parameters; both are owned by
  `metaplatform_control_fence_owner`, revoked from PUBLIC, and executable only
  through `metaplatform_control_database_executor`.
- The record overload repeats the existing database-side verification seam:
  closed payload keys, canonical/payload digest binding, current database,
  current Alembic head, exact revision pair, time window, nonce replay,
  restricted verifier login, and retained maintenance ACL digest.
- The downgrade keeps the pre-existing populated-table quiescence guard first,
  then invokes the exact 0017 assertion before dropping any 0017-owned object.
  No REST, frontend, application-side authority, 0003 source, or unrelated
  migration changed.

## GREEN and regression evidence

The same disposable PostgreSQL command was rerun after implementation.

Result: exit 0, `9 passed in 3.87s`. It exercised empty-table refusal without
attestation, detached Ed25519 verification, restricted projection recording,
function owner/ACL, current database/head/source/target binding, retained-ACL
drift refusal, successful downgrade, retained immutable attestation, removal
of the 0017 overload, and unchanged parameterless 0003b fail-closed behavior.

Focused regression:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py mate-platform-backend\packages\mate-tech-db\tests\test_maintenance_rollback_attestation.py mate-platform-backend\packages\mate-tech-db\tests\test_db_migrations.py -q -rA --tb=short
```

Result: exit 0, `29 passed, 2 skipped`. The two skips are the same live 0017
tests when the dedicated environment variable is absent; both passed in the
disposable run above.

Static and governance checks:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m ruff check mate-platform-backend\alembic\versions\0017_runtime_work_item_priority_dependency_v1.py mate-platform-backend\packages\mate-tech-db\src\mate_tech_db\maintenance_rollback.py mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py mate-platform-backend\packages\mate-tech-db\tests\test_maintenance_rollback_attestation.py
mate-platform-backend\.venv\Scripts\python.exe -m compileall -q mate-platform-backend\alembic\versions\0017_runtime_work_item_priority_dependency_v1.py mate-platform-backend\packages\mate-tech-db\src\mate_tech_db\maintenance_rollback.py mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py mate-platform-backend\packages\mate-tech-db\tests\test_maintenance_rollback_attestation.py
pwsh -NoProfile -File scripts\verify-release-plan.ps1
```

Results: Ruff `All checks passed`; compileall exit 0; release plan
`RELEASE_PLAN_VALIDATION_PASS` with 745 requirements, 43 interfaces, and 7/21
PIs/Sprints.

## Evidence limitations

- The signing key, storage inventory digest, backup reconciliation digest, and
  release digests were disposable test fixtures. No production trust root,
  SeaweedFS inventory, backup reconciliation, or signed release job was used.
- Cloud preproduction, connected-private preproduction, disconnected-cell,
  recovery/PITR, formal rollback observation, and `platform-ga` remain
  `NOT_EXERCISED`.
- The populated-table behavior was preserved byte-for-byte in the downgrade
  guard and remains covered by the migration contract test; this bounded run
  focused on the previously missing empty-table attestation path.

## Fix round 1: independent review corrections

The independent review found that the first implementation left the 0017
attestation reusable after 0016-to-0017 replay, retained an unregistered
cross-version constraint, and left the configured verifier fixed to 0003b.
The accepted authority ruling is to retain the signed attestation and a new
immutable consumption receipt as shared maintenance audit history. They are
not 0016 Runtime business objects and are never deleted or rewritten merely to
make the post-downgrade catalog byte-identical to a database that never ran
0017.

### Round 1 RED

Tests were added before the round 1 production change.

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\packages\mate-tech-db\tests\test_maintenance_rollback_attestation.py::test_configured_verifier_can_pin_the_closed_0017_revision_pair -q --tb=short
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py::test_revision_is_single_head_after_0016 -q --tb=short
```

Both exited 1. The verifier failed with `unexpected keyword argument
'source_revision'`; the registry test reported the missing retained
constraint, receipt table and record/assert/consume/guard functions.

The task-scoped PostgreSQL 17 runner then executed:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py::test_empty_downgrade_accepts_only_current_signed_0017_attestation -q --tb=short
```

Result: exit 1. The first missing implementation fact was
`UndefinedTable: relation public.maintenance_rollback_attestation_receipts
does not exist`; the test also already required same-attestation replay
refusal, nonce replay/mutation behavior, wrong database/head/expiry rejection,
retained constraint registration and an immutable receipt.

### Round 1 implementation

- `MaintenanceRollbackVerifier` now has a closed, validated source/target pair
  configuration. Its backwards-compatible default remains 0003b-to-0003a;
  production callers can explicitly pin 0017-to-0016, and mixed pairs fail at
  construction.
- 0017 creates `maintenance_rollback_attestation_receipts` as FORCE-RLS,
  fence-owner, append-only audit authority. Each attestation has at most one
  receipt, and the receipt binds the attestation and signature Digests,
  database, source/target, retained ACL Digest, transaction, consuming session
  and execution Digest.
- `runtime_consume_maintenance_rollback_attestation(text,text)` takes a
  database/revision-scoped transaction advisory lock, reuses the existing
  assertion checks, selects only an unconsumed current attestation and appends
  the receipt atomically. The downgrade consumes before its first DROP.
- The signed attestation, exact revision-pair constraint, receipt table and
  receipt immutability guard persist across downgrade and replay. Runtime
  overloads and WorkItem objects are removed. Replay can re-record the same
  nonce idempotently, but the retained receipt prevents it from authorizing a
  second downgrade; a newly signed nonce is required.
- The migration registry and schema now enumerate the constraint, retained
  receipt authority and overloads, and state the rollback, replay and
  cross-version compatibility semantics. The accepted WorkItem ADR records the
  same authority boundary.

### Round 1 GREEN

The same disposable PostgreSQL runner executed the full 0017 migration test:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py -q -rA --tb=short
```

Result: exit 0, `9 passed in 5.00s`. The run executed the one-time consumption,
0016 target Runtime-object removal, retained constraint/receipt assertions,
0017 replay and second-downgrade refusal. It also executed idempotent same-nonce
recording, changed-payload nonce reuse rejection, wrong database, wrong current
head, expired projection, retained ACL drift and missing-attestation negative
paths.

The final focused regression command covered the 0017 migration, attestation
helper, database migrations and canonical chain: `64 passed, 2 skipped in
19.83s`. The two environment-gated live tests were both exercised separately
by the disposable PostgreSQL run above. Targeted Ruff reported `All checks
passed!`; `compileall` reported `COMPILEALL_VALID`; and
`scripts/verify-release-plan.ps1` reported `RELEASE_PLAN_VALIDATION_PASS`.
The optional extended `scripts/tests/verify-release-plan.tests.ps1` harness
was stopped after more than 60 seconds of repeated line-ending warnings, so it
is not reported as passing.

The retained audit extension is deliberate and registry-authorized. Formal
cloud/connected-private/disconnected-cell release and recovery evidence remain
`NOT_EXERCISED`; disposable signing and digest fixtures remain non-production.

## Fix round 2: deeper rollback compatibility

The retained receipt initially referenced the 0003b-owned
`maintenance_rollback_attestations` table with an `ON DELETE RESTRICT` foreign
key. Consequently, a consumed 0017 receipt would block the unchanged 0003b
downgrade when it dropped that table.

### Round 2 RED

Before changing the receipt DDL, the new lifecycle contract ran as:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py::test_retained_receipt_does_not_own_the_attestation_table_lifecycle -q --tb=short
```

Result: exit 1. It found `REFERENCES
public.maintenance_rollback_attestations(attestation_id) ON DELETE RESTRICT` in
the receipt definition. A second RED after removing only that FK required the
missing unique consumed-payload binding, proving that a rebuilt attestation
projection could not rely on a regenerated UUID for replay prevention.

### Round 2 implementation and GREEN

The receipt now stores the attestation UUID as evidence without a foreign key,
and upgrade defensively drops the former generated FK constraint on replay.
Its payload Digest is a named unique constraint and the consume selector tests
that Digest, rather than only the projection row UUID, against prior receipts.
The existing payload/signature, database, revision-pair, ACL, consumer,
transaction and execution bindings and the immutable receipt guard remain.

The focused lifecycle contract passed after the change. A task-scoped
PostgreSQL 17 run then executed the complete signed 0017 lifecycle test:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend\tests\migrations\test_0017_runtime_work_item_priority_dependency.py::test_empty_downgrade_accepts_only_current_signed_0017_attestation -q --tb=short
```

Result: exit 0, `1 passed in 4.12s`. At the 0016 state it verified that the
receipt had no foreign-key constraint, actually dropped the 0003b-owned
attestation table inside a PostgreSQL transaction, read the self-contained
receipt after the DROP, rolled the DDL back, and completed the existing 0017
replay and second-consumption refusal checks. The full signed 0003b-to-0003a
Alembic downgrade was not executed; the exact blocking catalog operation was.
