# Task 2 — Control Plane V1 lifecycle storage report

## Delivered scope

The migration owns exactly 32 Control Plane tables and registers exactly those `table:` objects under `0002_control_plane_v1`. It uses `platform_tenants` and `platform_subjects` as the only foundation roots, applies canonical tenant RLS, and makes `control_plane_outbox` an immutable, payload-free reference to foundation `outbox_events`.

The repository uses `SET LOCAL` for `app.tenant_id`, `app.principal_id`, and `app.correlation_id`; rejects malformed UUID context before a PostgreSQL cast; fails closed for missing/cross-tenant resources; and creates a new immutable published version in the selected resource table. The corrected scope includes consent, projection revocation, My Work state, positions/groups, permission packages, role assignments, config schemas, notification templates, and theme/locale mappings. Runtime employee assignments, employees, Runs, Leases, Artifacts, and Approvals remain external.

## TDD evidence

### Original 23-table implementation

RED:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q
```

Failed collection with `ModuleNotFoundError: mate_control_plane`; production repository source was absent.

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q
```

Failed 5 tests because revision `0002_control_plane_v1` was absent and its manifest had no owned objects.

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_publish_creates_a_new_immutable_version_in_the_referenced_resource_table -q
```

Failed because publish hard-coded `dynamic_roles`.

GREEN:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q
```

`9 passed in 0.42s`.

### Corrected 32-table amendment

RED:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q
```

Collection failed because `ALL_RESOURCE_TYPES` was absent. The static suite then failed 7 tests: the 9 corrected tables and manifest entries were absent, Outbox still contained `payload`, and `alembic/env.py` lacked `transaction_per_migration=True`.

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_downgrade_removes_special_triggers_before_dropping_their_tables -q
```

Failed because special triggers were removed after their tables.

GREEN:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q
```

`44 passed in 0.48s`.

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m compileall -q mate-platform-backend\alembic\versions\0002_control_plane_v1.py mate-platform-backend\services\control-plane\src\mate_control_plane\domain\control_plane.py
mate-platform-backend\.venv\Scripts\python.exe -m alembic -c mate-platform-backend\alembic.ini history
```

Both exited 0; Alembic showed `0001_platform_foundation -> 0002_control_plane_v1 (head)`.

The no-runtime-DDL/in-memory-authorizer scan used the underlying ripgrep binary because this workstation's `rg.cmd` wrapper mishandles the required multi-path invocation:

```powershell
& "C:\Users\houuu\AppData\Roaming\TRAE SOLO CN\ModularData\ai-agent\vm\tools\app\ripgrep\rg.exe" -n -g "*.py" "create_all\(|metadata\.create_all|InMemory.*Authoriz" "mate-platform-backend/services/control-plane" "mate-platform-backend/services"
```

No matches; exit 1 denotes no match.

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/tests/migrations/test_canonical_migration_chain.py -q
```

`19 passed in 8.81s` and exited 0. Pytest emitted a non-fatal Windows temporary-directory cleanup `PermissionError` at exit.

## Behavior guarded

- Repository tests guard canonical transaction context, UUID validation, fresh context for every resource/borrower, cross-tenant invisibility, stale/missing publish denial, and next-version publishing.
- Migration tests guard the exact 32-table manifest, lifecycle columns, tenant/natural/version uniqueness, immutable version references, foundation roots, every RLS policy/GUC, corrected object mappings, payload-free Outbox authority, Alembic `NullPool`/per-migration transactions, and bounded downgrade ordering.

## Files changed

- `acceptance/release/v1/migration-chain.yaml`
- `mate-platform-backend/alembic/env.py`
- `mate-platform-backend/alembic/versions/0002_control_plane_v1.py`
- `mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py`
- `mate-platform-backend/services/control-plane/src/mate_control_plane/domain/control_plane.py`
- `mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py`

## Commits

- `633d390 feat(control): add tenant-isolated lifecycle storage` — original implementation, retained unchanged.
- `e5fd82b fix(control): complete lifecycle storage authority` — corrected 32-table scope, Outbox boundary, transaction configuration, manifest, and tests.

## Scope review and limitations

Only Task 2 migration, repository, test, Alembic environment, and migration ownership files changed. `acceptance/repository-baseline.json`, both `egg-info` paths, and `uv.lock` remain untouched/un-staged user changes.

`scripts/validate-migration-chain.ps1` still reports `MIGRATION_CHAIN_REVISION_SOURCE_MISSING` because later registry sources (`0003+`) are absent. This task verified the local `0001 -> 0002` Alembic chain and did not modify later revisions outside scope.

Docker and `METAPLATFORM_TEST_DATABASE_URL` were unavailable. There is **no live PostgreSQL RLS, pooled-connection, downgrade/rollback, recovery, deployment, or Feature Done evidence**; all proof here is static source/migration contract evidence.

## Review round 1 (in progress)

RED evidence added for forced RLS, enabled tenant-subject guards, durable idempotency columns, corrected combined-object discriminators, and Outbox trigger/schema agreement:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_upgrade_forces_rls_binds_enabled_subjects_and_persists_idempotency -q
```

It failed because the migration did not force RLS, persist idempotency, or install an enabled-subject guard. A discriminator test then failed because `tenant_domains` lacked `resource_kind`.

The amended static verification currently reports `45 passed in 0.49s` for the focused Task 2 suite. Docker was rechecked with `docker version`; it failed to connect because `//./pipe/dockerDesktopLinuxEngine` does not exist. The disposable PostgreSQL integration suite therefore remains blocked and no live result is claimed.

This round is not complete: trusted server-derived authentication, durable replay outcome, typed per-resource write mappings, action-bound next-draft lifecycle, and real PostgreSQL integration evidence remain required before Task 2 can pass re-review.
