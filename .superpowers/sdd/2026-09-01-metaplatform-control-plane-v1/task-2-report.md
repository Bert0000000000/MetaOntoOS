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

## Review round 1 completion (2026-09-04)

### Outcome

Commit `969efa2 fix(control): enforce verified lifecycle persistence` closes every open review finding in SC-C1..SC-C4, SC-I1..SC-I5, TQ-I1..TQ-I3, and TQ-M1/M2 at the Task 2 boundary.

- The repository accepts only a sealed `VerifiedPrincipal` issued by `PrincipalVerifier`; it resolves an enabled `human` or `system` subject in the requested tenant before any canonical GUC is written, and it repeats that authoritative resolution before every repository operation so an actor disabled after issuance fails closed.
- `ResourceRef` is now a shared typed contract. `LifecycleCommand` carries that reference and an idempotency key. `publish` rejects any non-`publish` action and never searches resource UUIDs across tables.
- `create_draft`, `publish`, and `revise` persist a repository-selected operation plus the trusted idempotency key. A tenant/operation/key advisory lock serializes concurrent attempts, the foundation Outbox dedupe key supplies a database-wide uniqueness backstop, and a replay returns the original version row even when the retry names another resource type.
- Every resource table has an explicit mapping for all non-null natural columns. `revise` creates the next `DRAFT` version with `previous_version_id`; `publish` creates the typed immutable `PUBLISHED` successor.
- Every payload is recursively checked for token, session, secret, Runtime, employee, Run, Lease, Checkpoint, Artifact, Approval, projection, tenant, principal, and watermark authority fields before persistence.
- All seven combined lifecycle mappings have constrained discriminators: Position/Group, PolicyDefinition/Version, TenantDomain/Brand, Quota/Budget, Dictionary/Taxonomy, NotificationChannel/Webhook, and Theme/Locale.
- The append trigger now supplies `natural_key`, `idempotency_operation`, and `idempotency_key` to `control_plane_outbox`, and its foundation Outbox dedupe key is derived from the persisted operation/key.
- Every Task 2 table enables and forces RLS through a malformed-safe canonical tenant function. The migration requires a pre-provisioned `NOLOGIN`, `NOINHERIT`, `NOBYPASSRLS`, non-superuser `metaplatform_control_plane_app` role, grants only `SELECT`/`INSERT` on resource tables and `SELECT` on the reference table, and exposes a schema-qualified security-definer principal verifier.
- Static migration assertions now compare the exact unique-constraint columns, exact composite predecessor FK columns/targets, exact discriminator checks, trigger insert columns, role contract, and all 32 owned tables. The stale “twenty three” test name is gone.

This is current Task 2 source and disposable-database evidence. It is not production, recovery, dual-topology, Feature Done, PI Exit, or GA evidence.

### RED evidence

Shared typed lifecycle contract:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py::test_lifecycle_command_validates_version_action_and_actual_impact_digest -q
```

Result: collection failed with `ImportError: cannot import name 'ResourceRef'`.

Repository authority, mappings, lifecycle, and payload schemas:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_verifier_resolves_an_enabled_allowed_tenant_subject_before_any_guc_write mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_create_draft_supplies_every_non_null_natural_column mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_publish_is_bound_to_its_typed_resource_and_rejects_other_actions mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_revise_creates_the_next_draft_with_an_immutable_predecessor mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_every_resource_payload_schema_rejects_nested_authority_state -q
```

Result: `65 failed`; the first failures were missing `PrincipalVerifier` and shared `ResourceRef`, demonstrating that the reviewed source lacked the trusted authority and typed lifecycle entry points.

Exact migration/idempotency/discriminator/role/trigger contracts:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_upgrade_declares_exact_natural_uniqueness_idempotency_and_predecessor_columns mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_combined_lifecycle_tables_constrain_every_declared_resource_kind mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_upgrade_installs_a_non_bypass_runtime_role_and_server_side_principal_verifier mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_append_trigger_supplies_the_reference_schema_and_global_operation_dedupe_key -q
```

Result: `4 failed`: idempotency uniqueness omitted the operation, discriminator checks were absent, the runtime-role/verifier contract was absent, and the trigger omitted `natural_key`.

Live PostgreSQL trigger/schema path, against disposable `postgres:16` target `metaplatform-task2-red-20260904205114`:

```powershell
$env:METAPLATFORM_TEST_DATABASE_URL = '<disposable metaplatform_task2_* database URL>'
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py::test_live_insert_executes_the_audit_and_outbox_trigger_path -q
```

Result: `1 failed` with PostgreSQL `UndefinedColumn: column "idempotency_operation" of relation "dynamic_roles" does not exist`. The named container was removed in `finally`.

Stale principal revalidation:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_repository_rechecks_a_verified_principal_before_each_guc_write -q
```

Result: `1 failed`; the old path wrote transaction context and reached the resource lookup instead of rejecting the no-longer-authorized principal.

Least-privilege role inheritance:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_upgrade_installs_a_non_bypass_runtime_role_and_server_side_principal_verifier -q
```

Result: `1 failed` because the source did not yet require `rolinherit = false`. A subsequent focused RED also rejected the unqualified verifier function contract before it was schema-qualified.

### GREEN evidence

Shared typed contract and OpenAPI catalogue:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py::test_lifecycle_command_validates_version_action_and_actual_impact_digest mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py::test_event_schema_and_openapi_catalogue_are_parseable_and_stable -q
```

Result: `2 passed in 0.12s`.

Final Task 2 repository, exact migration, and shared-contract suite:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py -q
```

Result: `141 passed in 2.21s`.

Final live PostgreSQL suite, against disposable `postgres:16` target `metaplatform-task2-final-20260904210513`:

```powershell
$env:METAPLATFORM_TEST_DATABASE_URL = '<disposable metaplatform_task2_* database URL>'
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py -q
```

Result: `47 passed in 50.23s`. It executed real `0001 -> 0002 -> 0001 -> 0002 -> base` migration paths, all 31 repository resource mappings, actual audit/Foundation-Outbox/reference triggers, disabled-after-verification denial, operation/key replay for create/publish/revise, typed version/predecessor chains, all 32 RLS context matrices, cross-tenant publish denial, and pooled borrower reset. The named container was removed in `finally`; existing Docker resources were not stopped, restarted, or changed.

Canonical migration-chain tests:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/tests/migrations/test_canonical_migration_chain.py -q
```

Result: `19 passed in 9.24s`, exit `0`. Pytest again emitted the pre-existing Windows temporary-directory cleanup `PermissionError` after the successful result.

Compile and Alembic history:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m compileall -q mate-platform-backend\alembic\versions\0002_control_plane_v1.py mate-platform-backend\services\control-plane\src\mate_control_plane\domain\control_plane.py mate-platform-backend\packages\mate-kernel\src\mate_kernel\control_plane\contracts.py
mate-platform-backend\.venv\Scripts\python.exe -m alembic -c mate-platform-backend\alembic.ini history
```

Result: exit `0`; history remains `<base> -> 0001_platform_foundation -> 0002_control_plane_v1 (head)`.

No runtime DDL or in-memory authorization implementation:

```powershell
rg -n -g '*.py' 'create_all\(|metadata\.create_all|InMemory.*Authoriz' mate-platform-backend/services/control-plane mate-platform-backend/services
```

Result: no matches; ripgrep exit `1` is the expected no-match result.

```powershell
git diff --check
```

Result: exit `0`.

The required live suite also retains an explicit prerequisite guard: without `METAPLATFORM_TEST_DATABASE_URL`, it reports `47 skipped in 0.42s` with a message requiring a disposable `metaplatform_task2_*` database. This guard is not the evidence used above; the reported acceptance run had zero skips.

### Additional repository check and bounded concern

```powershell
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
```

Result: exit `1` with the two existing repository-wide findings `SOURCE_RUNTIME_DIRECTORY_PRESENT: mate-platform-backend` and `SOURCE_RUNTIME_DIRECTORY_PRESENT: metaplatform-frontend`. This baseline script describes the earlier documentation-only repository phase and is not altered in this task. The user-owned modification to `acceptance/repository-baseline.json` remains untouched and unstaged.

### Files changed in this fix round

- `.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/task-2-report.md`
- `docs/superpowers/plans/2026-09-01-metaplatform-control-plane-v1.md`
- `mate-platform-backend/alembic/versions/0002_control_plane_v1.py`
- `mate-platform-backend/contracts/openapi/services/control-plane.yaml`
- `mate-platform-backend/packages/mate-kernel/src/mate_kernel/control_plane/contracts.py`
- `mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py`
- `mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py`
- `mate-platform-backend/services/control-plane/src/mate_control_plane/domain/control_plane.py`
- `mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py`
- `mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py`

Preserved and unstaged: `acceptance/repository-baseline.json`, both `egg-info` directories, `mate-platform-backend/uv.lock`, all pre-existing running services, and all Docker resources outside the uniquely named disposable Task 2 containers.

## Review round 2 completion (2026-09-04)

### Outcome

Commit `8555c9d fix(control): bind authenticated lifecycle context` closes the four findings left by the scoped re-review: SC-C1, SC-I4, TQ-I1, and NEW-I1.

- `PrincipalVerifier` no longer has a tenant/principal UUID entry point. It accepts only a signed server authentication assertion validated against an exact trusted issuer and audience. The assertion proof covers tenant, principal, correlation, issuer, and audience before the database resolves the enabled allowed platform subject. Changing the signed tenant or principal to impersonate another enabled same-tenant or cross-tenant subject fails before SQL.
- Each of the 31 resource mappings now owns a distinct strict Pydantic payload model with `schema_version = "1.0"`, `extra = "forbid"`, immutable instances, and scalar allow-listed fields only. `DraftResource` and `RevisionCommand` require the exact model owned by their resource mapping, so aliases, opaque nested objects, token/session/secret/runtime/employee/artifact/approval/projection authority, and cross-resource payload routing are rejected. Tenant, principal, resource IDs, subject bindings, discriminators, and every natural authority value remain explicit typed columns rather than payload fields.
- PostgreSQL now parses tenant, principal, and correlation GUCs through malformed-safe UUID functions. Every Task 2 RLS policy requires a complete enabled same-tenant human/system context. The write trigger additionally binds `tenant_id`, `created_by`, and `updated_by` to that current context, and the append trigger uses the safely parsed principal/correlation rather than raw UUID casts.
- `publish` now permits only `DRAFT -> PUBLISHED`. `PUBLISHED`, `RETIRED`, `REVOKED`, and `ARCHIVED` source versions raise a typed `LifecycleConflict`; the insert-select repeats the `status = 'DRAFT'` predicate to fail closed on a concurrent state change. An exact idempotency replay still returns its original published result before transition validation.

This is Task 2 source and disposable PostgreSQL evidence only. It is not production, recovery, dual-topology, Feature Done, PI Exit, or GA evidence.

### RED evidence

Targeted authentication, typed-payload, lifecycle-transition, and migration-context tests:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_verifier_accepts_only_audience_and_issuer_validated_server_assertions mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_signed_assertion_cannot_be_changed_to_impersonate_another_subject mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_every_resource_has_a_distinct_versioned_allow_list_payload_schema mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_payload_model_for_one_resource_cannot_be_routed_to_another_table mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py::test_publish_rejects_every_non_draft_source_with_a_typed_conflict mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py::test_upgrade_authorizes_every_policy_and_trigger_from_safe_complete_context -q
```

Result: `40 failed in 0.98s`. Failures were the absent `AuthenticationAssertion`/validator, absent 31 `PAYLOAD_MODELS`, absent `LifecycleConflict`, and absent safe principal/correlation/context functions and policy binding.

Real PostgreSQL RED against disposable `postgres:16` container `metaplatform-task2-round2-red-20260904`, database `metaplatform_task2_round2_red_20260904`:

```powershell
$env:METAPLATFORM_TEST_DATABASE_URL = '<disposable metaplatform_task2_* database URL>'
mate-platform-backend\.venv\Scripts\python.exe -m pytest 'mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py::test_live_authentication_assertion_blocks_same_and_cross_tenant_impersonation' 'mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py::test_live_publish_rejects_every_non_draft_source_status' 'mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py::test_live_missing_malformed_stale_and_cross_tenant_context_fail_closed_for_every_table[dynamic_roles]' 'mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py::test_live_write_triggers_reject_invalid_or_impersonated_principal_context_for_every_resource[dynamic_roles]' -q
```

Result: `7 failed in 26.25s`. The live database showed the missing assertion and lifecycle types, tenant-only RLS exposing a tenant-A row with invalid principal context, and the append trigger raising a raw invalid-UUID cast instead of the enabled-current-subject guard. The named RED container was removed after the run.

### GREEN evidence

Final static repository, exact migration, and shared contract suite:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py -q
```

Result: `181 passed in 2.36s`.

Final real PostgreSQL suite against disposable `postgres:16` container `metaplatform-task2-round2-green-20260904`, database `metaplatform_task2_round2_green_20260904`:

```powershell
$env:METAPLATFORM_TEST_DATABASE_URL = '<disposable metaplatform_task2_* database URL>'
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py -q
```

Result: `83 passed in 51.68s`, zero skips. The run covered real migration up/down/re-upgrade, all 31 mapped repository inserts, audit/Foundation-Outbox/reference triggers, signed assertion validation and same/cross-tenant impersonation denial, disabled-after-issuance rejection, create/publish/revise replay, valid lifecycle chains, all non-DRAFT publish conflicts, discriminator constraints, all 32 tables over missing/malformed/disabled/cross-tenant tenant-principal-correlation contexts, all 31 resource write triggers over missing/malformed/disabled/cross-tenant/same-tenant-impersonated principal contexts, cross-tenant repository denial, and pooled borrower reset. The named GREEN container was removed; `docker ps --filter "name=metaplatform-task2-round2"` returned no containers.

Canonical migration-chain verification:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m pytest mate-platform-backend/tests/migrations/test_canonical_migration_chain.py -q
```

Result: `19 passed in 9.19s`, exit `0`, followed by the pre-existing non-fatal Windows pytest temporary-directory cleanup `PermissionError`.

Compile, Alembic history, runtime-DDL/in-memory-authorizer scan, and diff hygiene:

```powershell
mate-platform-backend\.venv\Scripts\python.exe -m compileall -q mate-platform-backend\alembic\versions\0002_control_plane_v1.py mate-platform-backend\services\control-plane\src\mate_control_plane\domain\control_plane.py
mate-platform-backend\.venv\Scripts\python.exe -m alembic -c mate-platform-backend\alembic.ini history
rg -n -g '*.py' 'create_all\(|metadata\.create_all|InMemory.*Authoriz' mate-platform-backend/services/control-plane mate-platform-backend/services
git diff --check
```

Result: compile and history exited `0`; history remains `<base> -> 0001_platform_foundation -> 0002_control_plane_v1 (head)`; the source scan returned no matches (expected ripgrep exit `1`); staged diff check exited `0`.

Repository baseline check:

```powershell
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
```

Result: exit `1` with the two pre-existing repository-wide findings `SOURCE_RUNTIME_DIRECTORY_PRESENT: mate-platform-backend` and `SOURCE_RUNTIME_DIRECTORY_PRESENT: metaplatform-frontend`. The baseline contract and user-owned `acceptance/repository-baseline.json` modification were not changed.

### Files changed in review round 2

- `.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/task-2-report.md`
- `mate-platform-backend/alembic/versions/0002_control_plane_v1.py`
- `mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py`
- `mate-platform-backend/services/control-plane/src/mate_control_plane/domain/control_plane.py`
- `mate-platform-backend/services/control-plane/tests/test_control_plane_postgres.py`
- `mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py`

Preserved and unstaged: `acceptance/repository-baseline.json`, both `egg-info` directories, `mate-platform-backend/uv.lock`, all user WIP and pre-existing services, and every Docker resource outside the two uniquely named disposable round-2 containers.
