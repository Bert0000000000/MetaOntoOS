# Task 1: Freeze contract and failing backend tests

You are the first implementation agent for `REQ-M02-WORKITEM-UPDATE` in Sprint 1.2. Read this brief first; it is the complete task contract.

The accepted ADR is `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`. The concrete PATCH fields are optional `scopes`, `budget`, `assigned_employee_instance_id`, `deadline`, and `priority`; `work_item_key`, tenant/session identity, state, state_version and dependency edges are immutable. Omission preserves a value, explicit assignee null unassigns, and at least one editable field is required. Updates are permitted only for OPEN WorkItems with no EmployeeRun.

Files:
- Modify `mate-platform-backend/packages/mate-tech-orchestrator/tests/test_runtime_api.py`.
- Modify `mate-platform-backend/packages/mate-tech-orchestrator/tests/test_work_item_priority_dependency_runtime.py`.
- Create `mate-platform-backend/tests/runtime/test_work_item_update_contract.py` if a focused test module is needed.
- Do not implement production code in this task; this is the RED contract task.

Write failing tests that demonstrate:
1. A combined PATCH accepts all five editable fields and preserves omitted-field semantics.
2. Explicit `assigned_employee_instance_id: null` is distinguishable from omission.
3. Empty PATCH and unknown fields are rejected.
4. Dependency replacement still returns `WORK_ITEM_DEPENDENCIES_IMMUTABLE`.
5. Repository/service contract requires OPEN + no Run, future UTC deadline, positive budget, non-empty scopes, target-assignee authority and full-patch idempotent replay; stale CAS remains rejected.

Use existing fixtures and error conventions. Tests must fail because current implementation only accepts required priority and does not forward the new fields/no-Run contract. Run the focused tests and confirm RED for the intended missing behavior, not a test typo. Preserve pre-existing user WIP and do not touch generated egg-info/uv.lock files.

Report path: `.superpowers/sdd/sprint-1.2/workitem-update/task-1-report.md`. Return only status, changed files, test command/result and concerns after writing the detailed report there. Do not commit documentation outside this task, do not spawn subagents and do not modify production code.
