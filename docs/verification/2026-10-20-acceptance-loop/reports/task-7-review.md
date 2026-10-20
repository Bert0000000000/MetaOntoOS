# Task 7 / C1 review

## Spec Compliance

- ✅ Spec compliant for the C1 task-scoped boundary at `b7f4c13c086b462fbbbf5490091a686466d0602a` against `38ac8bef2519aea3ad02069fcc75de151de84810`. No Critical or Important findings.
- Checked the requested files/roles: additive migration, state domain/repository primitive, query composition, shared producer contracts and validation, real DB/domain tests, package test lists, local/CI/Tencent migration wiring all have corresponding changes.
- State is independently persisted with workspace/object/typed business identity, revision and actor/time provenance; the migration references the durable workspace, not the rebuilt object projection (`backend/migrations/0015_object_state.sql:2`, `backend/migrations/0015_object_state.sql:9`, `backend/migrations/0015_object_state.sql:14`).
- Reads do not create state. Revision zero projects only a validated explicit literal default; unset values become null without a raw fact. Disabled identity retains legacy source-only behavior only when neither state nor explicit defaults exist (`backend/src/data/object-state.ts:54`, `backend/src/data/object-state.ts:56`, `backend/src/data/object-state.ts:99`).
- Source row counts and source raw values are preserved through composition before predicates, sums and pagination (`backend/src/data/object-state.ts:98`, `backend/src/ontology/object-query.ts:89`, `backend/tests/object-state.test.ts:30`, `backend/tests/object-state.test.ts:53`).
- ⚠️ C1 establishes internal callback/session CAS primitives, not application business authorization, human confirmation, idempotency, immutable audit, GoTrue/browser acceptance or cloud deployment. These remain Tasks 8/9. `ObjectStateExecution.assertWrite` must be supplied by the trusted application service; its existence and UUID are not authority (`backend/src/data/object-state.ts:15`, `backend/src/data/object-state.ts:114`, `backend/src/data/object-state.ts:126`, `backend/src/data/object-state.ts:142`).
- ⚠️ Persistence evidence reconstructs a repository and uses real persisted rows; it does not restart a shared service/process (`backend/tests/object-state.test.ts:101`). Actual service/browser acceptance remains later work.
- ⚠️ Full backend success is not established: the supplied log reports 250/252 with the two dedicated-database guard refusals. The first DB regression run reports 103/107 with Shared global-hash interference; the report records a later serial AI-migration 8/8 recovery, not a fresh full-suite pass. Keep the dedicated guard and complete final checks on the controller-owned dedicated PostgreSQL target in Task 9.

## Strengths

- Typed identity reuses the published `identityRules.keys`, preserves string leading zeros, normalizes numeric keys through exact decimal operations, bounds UTF-8 bytes, and rejects duplicate identities in the full canonical population before enabling writes (`backend/src/data/object-state.ts:23`, `backend/src/data/object-state.ts:63`, `backend/src/data/object-state.ts:85`, `backend/src/data/object-state.ts:107`; failure-path test at `backend/tests/object-state.test.ts:194`).
- Identity/platform schema compatibility fails closed while defaults are tracked separately in the definition fingerprint. Names, release numbers and object member order do not silently rebind business state (`backend/src/data/object-state.ts:66`, `backend/src/data/object-state.ts:72`).
- Validation is shared across model saves/publication and runtime, including source ownership, explicit null clearing, actual enum version values, numeric strings, dates and identity grammar (`frontend/packages/workbench/src/contracts/object-state.ts:12`, `frontend/packages/workbench/src/contracts/object-state.ts:20`, `frontend/packages/workbench/src/contracts/object-state.ts:37`, `frontend/packages/workbench/src/contracts/object-state.ts:43`; `backend/tests/object-state-domain.test.ts:34`).
- CAS clones update input, prevents concurrent writes in the same session, checks the private validated population, sorts targets and performs all mutations under one same-AppTx savepoint. The final admission/lifecycle check is inside that savepoint, so caught batch conflicts and late admission failures roll back the whole batch (`backend/src/data/object-state.ts:116`, `backend/src/data/object-state.ts:128`, `backend/src/data/object-state.ts:142`; meaningful SQL tests at `backend/tests/object-state.test.ts:64`, `backend/tests/object-state.test.ts:87`).
- Ordinary draft saves/deletions preserve existing published-state reads, matching the controller's pending-deletion ruling. Current formal withdrawal must still be checked separately by C2 execution (`backend/tests/object-state.test.ts:101`).
- RLS is enabled and forced with restricted SELECT/INSERT/UPDATE grants and no DELETE grant; tests exercise actual cross-workspace denial and current persisted Shared read restrictions (`backend/migrations/0015_object_state.sql:26`, `backend/migrations/0015_object_state.sql:35`, `backend/tests/object-state.test.ts:111`, `backend/tests/object-state.test.ts:122`).
- Test scopes use generated UUID suffixes and cleanup targets their exact workspaces. Source rows are compared before/after, five identities and the 550001/220001 acceptance values are asserted, and the reported service/authorization limits are largely candid (`backend/tests/object-state.test.ts:18`, `backend/tests/object-state.test.ts:30`, `backend/tests/object-state.test.ts:53`, `backend/tests/object-state.test.ts:161`).

## Issues

### Critical

- None found.

### Important

- None found within C1.

### Minor

- **Unreported test-output warnings.** `.superpowers/sdd/2026-10-20-acceptance-loop/task-7-frontend-test.log:186` contains repeated React warnings that `<title>` receives multiple children, with stacks through `OntologySchemaGraph`/`ModelingGraph`; line 701 also reports the Node localStorage experimental warning. The 362/362 pass claim is accurate (lines 885–888), but the output is not pristine and these warnings are omitted from the implementation report. Record them in the evidence/Task 9 follow-up and attribute them before claiming clean final validation. This diff does not establish that C1 introduced them, so they do not block this task.

## Named checks and review scope

- Read the provided diff in consecutive segments without truncation; no git commands or covered suites were rerun. A later mechanical diff-to-source line mapping was used only to obtain exact references.
- **Risk: query integration bypasses current admission or lets sessions escape.** The repository diff cuts off the enclosing transaction/reader methods, so their complete relevant bodies were read at `backend/src/ontology/repository.ts:31` and `backend/src/ontology/repository.ts:82`. Authorization precedes use, the workspace is locked, the public bound reader invokes full DATA admission, and the lifecycle closes in `finally`. Persisted actor permission tests cover this repository path; end-to-end GoTrue/API identity is not inferred from those tests.
- **Risk: successful source scan means only a partial/filter-limited population.** Focused unchanged code check at `backend/src/ontology/bound-data.ts:155` confirms incomplete/unavailable sources and over-limit populations reject, every canonical row is scanned, aliases are deduplicated before callbacks, callback failures propagate, and success returns only after all batches. C1 sets `complete` only after that success.
- **Risk: composition loses source decimal precision or calculates aggregates after pagination.** Focused unchanged code check at `backend/src/ontology/bound-data.ts:147` and `backend/src/ontology/object-query.ts:60` / `:89` confirms stored file raw strings survive into exact-decimal comparisons/sums and pagination only selects output rows.
- Reviewed the approved C1/common acceptance text at `docs/superpowers/specs/2026-10-20-acceptance-loop-design.md:29` and `:34`, the implementation report, and the supplied backend/DB/frontend logs. No new test was necessary to resolve an unanswered code doubt.
- No source, index, HEAD or DB changes were made. This review file is the only write.

## Assessment

**Task quality: Approved, with the minor evidence warning above.**

The implementation meets the bounded C1 requirements with meaningful real-database regression coverage and a sound same-transaction rollback boundary. Approval does not imply a clean full backend run or completion of the later application execution, authentication, browser and deployment acceptance gates.
