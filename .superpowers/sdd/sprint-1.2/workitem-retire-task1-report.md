# WorkItem retire Task 1 RED report

Date: 2026-09-08
Requirement: `REQ-M02-WORKITEM-RETIRE`
Plan: `docs/superpowers/plans/2026-09-08-runtime-work-item-retire.md`
Authority: `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`, WorkItem retire addendum

## Scope

Task 1 adds only failing migration/contract tests. No Alembic migration,
production Runtime code, canonical migration manifest, or API contract was
implemented in this step. Existing user WIP and untracked build artifacts were
left unchanged.

## Tests added

`mate-platform-backend/tests/migrations/test_0018_runtime_work_item_lifecycle.py`
contains seven RED tests using the repository's existing static Alembic
operation-trace pattern:

1. 0018 must be the single head after 0017 and be registered with its owner,
   story, and owned command-ledger table.
2. The additive `work_item_lifecycle_commands` table must contain the tenant,
   session, WorkItem, action, command/ImpactReport/result Digests, expected and
   result versions/states, dual subjects, watermarks, and creation timestamp.
3. Command and actor references must be tenant/session bound and protected by
   tenant RLS; the existing 0017 dependency authority must remain separate.
4. Idempotency and command-Digest uniqueness must make replay deterministic and
   retain the immutable result fact; command-content conflicts cannot silently
   create a second receipt.
5. The closed action/state/ImpactReport contract must cover cancel/close/archive,
   the five relevant WorkItem states, SHA-256 Digests, and one state-version
   advance.
6. Downgrade must refuse a populated command ledger and remove only 0018 objects,
   never 0017 dependency or priority facts.
7. The canonical chain entry must record idempotent replay, rollback, and all
   three evidence slots.

## RED execution evidence

Command, from `mate-platform-backend`:

```text
python -m pytest tests/migrations/test_0018_runtime_work_item_lifecycle.py -q
```

Result:

```text
7 failed in 0.38s
```

Six tests fail at the explicit RED guard because
`mate-platform-backend/alembic/versions/0018_runtime_work_item_lifecycle_v1.py`
does not exist yet. The chain-registration test fails because
`acceptance/release/v1/migration-chain.yaml` still has 0017 as its head and has
no 0018 entry. This is the intended pre-implementation RED state.

The test file's focused lint check also passes:

```text
python -m ruff check tests/migrations/test_0018_runtime_work_item_lifecycle.py
All checks passed!
```

## Implementation handoff

The next implementation step must create the 0018 migration and update the
canonical migration-chain/schema manifests so these tests exercise the actual
SQL operation trace. It must preserve the 0003 WorkItem authority and 0017
immutable dependency facts, and should add disposable PostgreSQL evidence
before claiming anything beyond local contract RED/green status.

## Implementation evidence (local contract only)

The additive migration and canonical chain registration were then implemented:

- `mate-platform-backend/alembic/versions/0018_runtime_work_item_lifecycle_v1.py`
- `acceptance/release/v1/migration-chain.yaml`
- `acceptance/release/v1/migration-chain.schema.json`
- the historical 0017 registration assertion was updated to allow its registered 0018 successor.

Focused verification from `mate-platform-backend`:

```text
PYTHONPATH=packages/mate-tech-db/src python -m pytest \
  tests/migrations/test_0017_runtime_work_item_priority_dependency.py \
  tests/migrations/test_0018_runtime_work_item_lifecycle.py -q
15 passed, 2 skipped

python -m ruff check \
  tests/migrations/test_0018_runtime_work_item_lifecycle.py \
  alembic/versions/0018_runtime_work_item_lifecycle_v1.py
All checks passed!
```

Repository-level migration/schema checks also pass:

```text
MIGRATION_CHAIN_VALID
RELEASE_SCHEMA_TESTS_PASS assertions=13
```

This is not a Feature Done or Sprint Gate claim. Disposable PostgreSQL upgrade,
append-only/audit/outbox behavior, signed rollback/recovery, API/UI, and the
three target-environment evidence slots remain required before closing
`REQ-M02-WORKITEM-RETIRE`.
