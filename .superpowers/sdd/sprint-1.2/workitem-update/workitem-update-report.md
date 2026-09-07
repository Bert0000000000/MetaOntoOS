# WorkItem update slice evidence

## Contract

The accepted ADR now freezes the editable PATCH set as `scopes`, `budget`, `assigned_employee_instance_id`, `deadline`, and `priority`. Omitted values remain unchanged; an explicit assignee `null` unassigns. `work_item_key`, tenant/session identity, state, state version and dependency edges remain immutable. Only an `OPEN` WorkItem with no EmployeeRun is editable.

## TDD evidence

- RED: before the implementation, the combined PATCH route test returned HTTP 422 because the request model rejected the new fields.
- GREEN: focused backend API/runtime tests pass after the route, service forwarding, repository validation, no-Run fence, CAS/idempotency and digest changes.
- Frontend typed client tests pass for combined field serialization and response decoding.

## Verification

| Area | Command/result | Scope |
| --- | --- | --- |
| Backend focused | `python -m pytest ...test_runtime_api.py ...test_work_item_priority_dependency_runtime.py -q` → `34 passed, 3 skipped` | API/service/repository contract; live DB cases skipped without configured database |
| Backend lint | `ruff check` on changed backend files → pass | style/import/static checks |
| Python syntax | `python -m compileall` on changed Runtime packages → pass | syntax only |
| Frontend | `npm test -- --run src/m02/m02-runtime-client.test.tsx` → `11 passed`; `npm run typecheck` → pass | typed provider contract |
| Full orchestrator package | collection blocked by missing local `jsonschema` and `mate_tech_db` dependencies | NOT_EXERCISED; environment blocker, not a product result |
| Live PostgreSQL | 3 repository tests skipped because `METAPLATFORM_TEST_DATABASE_URL` is unset | NOT_EXERCISED |

## Review closure

An independent review found Important issues in the first implementation: Run visibility/error mapping and update race fencing, explicit null handling, and commit-time deadline enforcement. The implementation was amended to use typed `INVALID_WORK_ITEM_UPDATE`, transactional deadline/no-Run predicates, and OpenAPI Decimal string/number parity. A scoped re-review then found the SQL predicate referenced the old deadline column and the update schema still had a number-only budget; both were corrected to `:deadline > timezone('utc', now())` and the canonical number/string schema. Focused tests and Ruff were rerun after the fixes.

## Remaining blockers

This is an incremental delivery slice, not a formal Sprint/PI/GA completion. Live PostgreSQL, audit/outbox assertions, recovery/rollback observation, cloud/connected-private target evidence, four-host Gate evidence and `platform-ga=PASSED` remain unexercised.
