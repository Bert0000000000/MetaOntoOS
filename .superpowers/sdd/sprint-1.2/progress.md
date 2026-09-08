# SDD ledger — plan: docs/superpowers/iterations/sprints/sprint-1.2.md

## Scope scan for the next bounded slice

| Task | Shared files/interfaces | Result |
|---|---|---|
| Checkpoint read → existing Runtime reads | `runtime/repository.py`, `runtime/service.py`, `api/runtime.py`, OpenAPI catalogue | Additive GET/read-only surface; does not alter append semantics or authority ownership. |
| Checkpoint read → Lease/Command/DLQ reads already landed | Same Runtime authority and route catalogue | Consumer-compatible: new route uses existing `RuntimeRepository.transaction()` and typed `RunCheckpoint`. |

Ruling: implement only authoritative Checkpoint READ in this slice. Update/retire remain prohibited because checkpoints are immutable facts; the corresponding Requirement is satisfied by append-only visibility plus fail-closed current dual-subject reauthorization. Full Sprint/PI/Gate status remains unchanged.

## Task 1: completed source slice; formal evidence remains open

Bounded task brief: `checkpoint-read-brief.md`.
Task 1: complete (commits ba9ede9 + 457b457; independent review APPROVE; live PostgreSQL acceptance remains NOT_EXERCISED because METAPLATFORM_TEST_DATABASE_URL is unset)
Task 2: complete (commits d193375 + 7dd0821; independent review APPROVE; live PostgreSQL acceptance remains NOT_EXERCISED because METAPLATFORM_TEST_DATABASE_URL is unset)
Task 3: WorkItem READ foundation complete (commits 7b8b357 + 19b27da; independent review APPROVE; live PostgreSQL acceptance remains NOT_EXERCISED).

## WorkItem priority/dependency follow-up slice

- Task 1 migration authority: `ba059f8`; tenant creator-fence correction: `f7547c3`; migration-focused tests `23 passed` and release-plan validation passed.
- Task 2 kernel/repository/service: `ab3d272`; CLOSED dependency-state correction: `ebccbdb`; replay SQL/order correction: `da1ec15`; independent review final `APPROVE` (C/I/M `0/0/0`).
- Task 3 REST/OpenAPI/frontend: `df83e74`; response-model/typed client correction: `d4625d0`; create precondition/OpenAPI-validator/dependency-decoder correction: `0603634`; final scoped review `APPROVE` (C/I/M `0/0/0`).
- Current local verification: backend API/OpenAPI/route contracts `29 passed`; orchestrator package `138 passed, 133 skipped`; frontend `62 passed`; TypeScript typecheck, Vite build, Ruff, compileall, OpenAPI parse and `git diff --check` passed. Live PostgreSQL remains `NOT_EXERCISED` because `METAPLATFORM_TEST_DATABASE_URL` is not configured.
- `REQ-M02-WORKITEM-READ` is source-contract complete for priority/dependency fields, but formal Requirement/Sprint completion remains open until current candidate evidence includes live PostgreSQL, recovery/rollback, audit/observability and formal-target Gate evidence.

## Task 4 rollback-attestation fix round 1

- Review verdict: Spec compliance FAIL; Code quality CHANGES.
- Critical: retained 0017 attestation can authorize a later repeated downgrade after replay/re-upgrade; require one-time consumption or equivalent execution binding and a regression test.
- Important: downgrade leaves 0017 revision-pair constraint in the 0016 schema; restore the canonical 0016 constraint/state while retaining only immutable historical facts, and test schema equivalence.
- Important: migration-chain ownership/rollback text omits the new attestation constraint and overloads; synchronize the authoritative registry and rollback semantics.
- Important: configured Python verifier remains hard-coded to 0003b; add a production-shaped 0017 configuration path and tests.
- Important: add executed replay/nonce negative coverage and avoid relying only on SQL string assertions.
- Ruling: retain immutable 0017 attestation history and its one-time consumption receipt across downgrade rather than deleting or mutating the historical maintenance row; restore the 0016 Runtime business schema and explicitly register the cross-version audit extension. This preserves the project's immutable evidence rule; the cost if wrong is a deliberately documented, additive audit-schema difference from a pristine 0016 database.
- Fix round 1 scoped re-review: one Important finding remains. The retained receipt table has an `ON DELETE RESTRICT` foreign key to `maintenance_rollback_attestations`, so the unchanged 0003b downgrade cannot drop its table during a deeper rollback. Fix round 2 must make retained receipts self-contained immutable evidence (digest binding without a blocking FK) and exercise the deeper rollback path or an equivalent database constraint check.
- Task 4 fix round 1: `6e8bb2f` consumed rollback attestations once, added retained audit ownership and configured verifier support; scoped re-review found the deeper 0003b drop dependency.
- Task 4 fix round 2: `c7fd7e7` removed the retained receipt foreign-key lifecycle dependency and added disposable PostgreSQL coverage for dropping the attestation projection while retaining self-contained receipt history. Scoped re-review APPROVE (C/I/M=0/0/0); focused local regression `31 passed, 2 skipped`, disposable lifecycle `10 passed`.
- Task 4: complete for the bounded local evidence slice (commits `7f35cb1`..`c7fd7e7`, review clean). Formal target validation, production signing/storage/backup trust, and `platform-ga` remain blocked/NOT_EXERCISED.
- Fix round 2 resolution: receipt evidence has no FK to the 0003b-owned attestation projection, uniquely consumes the signed payload Digest across projection teardown/recreation, and remains immutable. A disposable PostgreSQL 17 regression executed the exact 0016-state parent-table DROP inside a transaction, verified the receipt remained readable, rolled back, and completed the existing replay/refusal lifecycle.

## WorkItem update incremental slice

- Contract frozen in `docs/adr/2026-09-08-runtime-work-item-priority-dependency.md`: editable fields are `scopes`, `budget`, `assigned_employee_instance_id`, `deadline`, and `priority`; identity/dependencies remain immutable; only OPEN/no-Run drafts may change.
- TDD RED observed before implementation: combined PATCH request was rejected as 422 by the priority-only request model.
- Backend implementation adds tri-state PATCH parsing, typed validation, assignee/watermark fencing, no-Run and commit-time deadline predicates, CAS/idempotency and Digest preservation. Frontend/OpenAPI contracts are synchronized.
- Focused verification: backend `34 passed, 3 skipped`; frontend `11 passed`; TypeScript and Ruff passed. Full package collection is blocked by missing local `jsonschema`/`mate_tech_db`; live PostgreSQL remains NOT_EXERCISED because `METAPLATFORM_TEST_DATABASE_URL` is unset.
- Independent review fix round: Important findings addressed; remaining formal target, recovery/rollback, audit/outbox and GA evidence blockers are retained in `workitem-update-report.md`.
- Scoped re-review found two Important issues (old-column deadline predicate and update OpenAPI budget parity); both were fixed. Final focused verification `46 passed, 3 skipped`, Ruff passed, and the scoped review is clean for the bounded code slice. Live PostgreSQL and formal target evidence remain NOT_EXERCISED.

## WorkItem retire incremental slice

- Task 1 migration and Task 2 Runtime authority are complete in commits `74c41ce` and `857df30`; both preserve the formal Sprint/Gate boundary. Task 2 review closed all Critical/Important findings, including dependency visibility fail-closed, prerequisite lock ordering and replay reauthorization.
- Task 3 REST/OpenAPI/frontend is complete as a bounded source slice. TDD RED was `14 failed, 28 passed`; implementation adds the typed ImpactReport GET, cancel/close/archive command routes, digest-only request schema, stable RuntimeContractError mapping and typed frontend methods. Task 3 report: `workitem-retire-task3-report.md`.
- Current Task 3 verification: backend API/route contracts `42 passed`; combined Runtime regression `69 passed, 42 skipped`; frontend `63 passed`; TypeScript typecheck, OpenAPI parse, Ruff and `git diff --check` passed.
- Task 4 disposable PostgreSQL migration/lifecycle/recovery/rollback and local audit/outbox evidence are complete for this bounded slice: the fresh final run covered cancel/archive, stale Digest, active Run, unmet dependency, residual Lease, forged ledger INSERT, concurrent cancel and signed-attestation downgrade/re-upgrade checks (`64 passed`). Independent review findings were closed in the migration/repository and live tests; see `workitem-retire-task4-report.md` and `workitem-retire-recovery-report.md`. Formal cloud/connected-private/disconnected-cell target evidence, backup/PITR observation and Gate evidence remain open; no Feature Done or Sprint/Gate claim is made.

## Runtime disposable E2E readiness follow-up (2026-09-08)

- `7c250b7` fixed the disposable Runtime database health gate: readiness now requires the target database plus both injected login roles, with a bounded five-minute retry window. `301af65` added bounded polling for `runtime-api` health before invoking the HTTP E2E, keeping readiness failures inside exact cleanup scope.
- Focused architecture checks after both fixes: `6 passed`; Compose config validation and PowerShell parse passed. In a fixed disposable project, DB became `healthy`, migration and seed exited `0`, API became `healthy`, and `e2e_http.py` passed `health=PASS`, unauthenticated `401`, signed missing-run `404`, and projection `200`; all containers, volume and network were then removed.
- A full `run-sprint12-runtime-e2e.ps1 -Cleanup` invocation reached the corrected DB/seed/API stages but the host BuildKit export stalled before container creation; it is not acceptance evidence. The runner remains fail-closed and cleanup-safe, and Sprint 1.2 formal target, recovery/rollback, security and Gate evidence remain open.

## Runtime runner observability recheck (2026-09-08)

- The runner's health polling is bounded, but `docker compose ... up -d --build`
  and the Python HTTP E2E are synchronous calls without build/command timeouts
  or automatic `ps`/service-log capture on failure. A BuildKit export stall can
  therefore outlive the health timeout and provide no bounded diagnostic result.
- No timeout/termination patch was applied in this slice: safely adding one
  requires an explicit policy for terminating only the exact disposable Docker
  CLI/BuildKit process and for bounding the diagnostic commands themselves.
  Changing that lifecycle without the policy could leave a build process or
  disposable resources behind. This remains a separate runner-observability
  task; it does not convert the prior stalled run into acceptance evidence.
