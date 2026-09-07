# Sprint 1.2 0017 rollback attestation report

Date: 2026-09-08

Status: implemented and verified in a task-scoped disposable PostgreSQL 17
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
