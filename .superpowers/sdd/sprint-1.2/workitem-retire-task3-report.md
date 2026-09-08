# WorkItem retire Task 3 report

Date: 2026-09-08  
Requirement: `REQ-M02-WORKITEM-RETIRE`  
Plan: `docs/superpowers/plans/2026-09-08-runtime-work-item-retire.md`  
Authority: `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`, WorkItem retire addendum

## TDD evidence

The API/OpenAPI RED tests were added before route and client implementation. The
initial focused result was:

```text
14 failed, 28 passed
```

The failures were the expected missing impact/retire routes, operation IDs,
request schema and typed client surface. After implementation:

```text
python -m pytest \
  packages/mate-tech-orchestrator/tests/test_runtime_api.py \
  services/runtime/tests/test_runtime_m02_routes_contract.py -q
42 passed

npm run typecheck
passed

npm test -- --run
63 passed
```

## Implementation

- Added typed `GET /api/v1/runtime/work-items/{work_item_id}/impact` with a
  re-authorized `WorkItemImpactReport` response.
- Added `POST /api/v1/runtime/work-items/{work_item_id}:cancel|close|archive`
  with exact `If-Match` and `Idempotency-Key` preconditions and a digest-only,
  `extra=forbid` request body.
- Existing `RuntimeContractError` handling exposes stable conflict codes for
  stale impact, active Run, unmet dependency, invalid transition and CAS
  conflict without inventing a second error protocol.
- Synchronized the canonical OpenAPI catalogue and the frontend typed client,
  including digest validation and action-path/header tests.

## Static and contract verification

```text
python -m ruff check <Task 3 backend sources and tests>
All checks passed

OpenAPI catalogue JSON parse
OPENAPI_JSON_VALID

git diff --check
passed
```

## Remaining acceptance boundary

This task is not Feature Done or a Sprint Gate pass. Disposable/live
PostgreSQL lifecycle, audit/outbox exactly-once behavior, recovery/rollback,
cloud/connected-private/disconnected-cell and formal Gate evidence remain
open for Task 4. `METAPLATFORM_TEST_DATABASE_URL` is not configured in this
workspace, so the current API tests are authority-bound contract tests rather
than real PostgreSQL acceptance.
