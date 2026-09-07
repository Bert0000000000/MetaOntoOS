# Sprint 1.2 WorkItem READ foundation report

## Scope and authority

This bounded slice adds `GET /api/v1/runtime/work-items/{work_item_id}` for the
fields that are already authoritative in the PostgreSQL Runtime ledger:
`id`, `tenant_id`, `business_session_id`, `state`, `state_version`,
`assigned_employee_instance_id`, `scopes`, `budget`, and `deadline`.

`RuntimeRepository.get_work_item` executes within
`PostgreSQLAuthorityStore.transaction()` and joins the owning
`business_sessions` row with the active assigned/current employee authority.
It requires exact tenant, human subject, employee subject, authorization
Digest, policy/relationship/revocation watermarks, current assignment
authority, and an `OPEN` BusinessSession. A missing, cross-tenant, stale,
closed, archived, or otherwise invisible fact raises the same not-found result.

The endpoint is carried through `RuntimeService` and `DatabaseRuntimeService`.
The OpenAPI catalogue declares operation `getWorkItem` and the closed
`WorkItemRead` schema; it intentionally exposes no synthetic status, priority,
or dependency fields.

## TDD and verification evidence

The first focused RED run was executed before production implementation:

```text
5 failed, 12 passed
```

The failures were the absent REST route, absent `RuntimeService` method, and
absent `getWorkItem` catalogue/OpenAPI contract. The subsequent focused
API/contract suite passed:

```text
17 passed
```

Focused Runtime regression after the catalogue normalization update:

```text
36 passed, 77 skipped, 2 dependency deprecation warnings
```

The 77 skips are existing optional live PostgreSQL tests. This environment has
no `METAPLATFORM_TEST_DATABASE_URL`, so the new live success and session-fence
tests were explicitly skipped rather than simulated. Ruff passed for all
changed Python files, `compileall` passed for the Runtime source and service,
and `git diff --check` passed.

## Review correction

Review correction I1 makes `RuntimeService.get_work_item` accept the exact
same sealed `VerifiedRuntimePrincipal` that the REST route supplies. A distinct
sealed principal is rejected by identity, while a `DualSubject` still requires
an exact value match. The focused RED recorded the former implementation
rejecting the bound sealed principal; the corrected facade test passes.

Review correction I2 adds a live fence for a current, same-tenant, same-human
principal with only the employee subject changed. It must not read the known
WorkItem. This mutation specifically protects
`employee_instances.employee_subject_id = :employee_id`; removing that
predicate makes the work item visible through the other active instance.

## Requirement status and next slice

`REQ-M02-WORKITEM-READ` remains incomplete. Its product contract requires
priority and dependencies, but neither has an authoritative WorkItem schema nor
a governed create contract. No migration, synthetic values, update/retire
operation, or frontend provider change was made here.

The next bounded slice must first define the priority/dependency lifecycle and
ownership, add the single-head Alembic migration, extend create/read contracts,
then add authorization and lifecycle tests before this Requirement can be
reported complete.
