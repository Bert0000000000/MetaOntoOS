# WorkItem retire Task 2 report

Date: 2026-09-08
Requirement: `REQ-M02-WORKITEM-RETIRE`
Plan: `docs/superpowers/plans/2026-09-08-runtime-work-item-retire.md`
Authority: `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`, WorkItem retire addendum

## TDD evidence

The service/repository RED tests were added before production changes. The
initial focused result was `10 failed`, with the expected missing-method and
missing-prerequisite-fence failures. After implementation and review fixes:

```text
python -m pytest packages/mate-tech-orchestrator/tests/test_work_item_retire_runtime.py -q
11 passed
```

The tests cover service authority forwarding, the cancel/close/archive result
matrix, CAS and ImpactReport Digest inputs, active Run/Lease fencing, replay and
content conflict, append-only ledger SQL shape, prerequisite fencing, and
fail-closed dependency visibility.

## Implementation

- `WorkItemImpactReport` is an immutable typed projection.
- `get_work_item_impact` and `retire_work_item` are bound to the verified
  dual-subject principal.
- Retire locks the WorkItem, BusinessSession, employee instance, assignment,
  active Runs/Leases and prerequisites before recomputing the current report.
- Dependency and reverse-dependency projections fail closed when any edge or
  prerequisite is not visible under the current tenant, session, subjects and
  watermarks.
- Cancel/close/archive transitions use state-version CAS and append an
  immutable 0018 command receipt with command/result/ImpactReport Digests.
- `create_run` locks prerequisites and rejects any prerequisite not `CLOSED`.

Focused regression verification:

```text
python -m pytest \
  packages/mate-tech-orchestrator/tests/test_work_item_retire_runtime.py \
  packages/mate-tech-orchestrator/tests/test_runtime_api.py \
  packages/mate-tech-orchestrator/tests/test_work_item_priority_dependency_runtime.py \
  packages/mate-tech-orchestrator/tests/test_runtime_ledger.py -q
50 passed, 42 skipped

python -m ruff check <Task 2 sources and tests>
All checks passed!
```

## Remaining acceptance boundary

This task is not Feature Done or a Sprint Gate pass. Real PostgreSQL tests are
still required for trigger-produced audit/outbox rows, concurrent lock order,
ledger replay, migration upgrade/down/replay and recovery. API/OpenAPI/frontend
surfaces and Cloud/Connected Private/Disconnected Cell evidence remain open.
