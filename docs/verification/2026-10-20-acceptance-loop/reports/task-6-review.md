# Task 6 / B3 review

## Spec compliance

- ✅ **Spec compliant for the Task 6 scope.** Reviewed `b948b6f2c244f3477a809bb9601bbbc5dad9c97f..38ac8bef2519aea3ad02069fcc75de151de84810` against `task-6-brief.md` and the binding constraints. No missing, extra, or misunderstood requirement requiring a fix was found.
- The query uses the actual selected reader schema, validates property IDs and types, checks mappings even for empty sources, and awaits one complete bounded scan before constructing a success response (`backend/src/ontology/object-query.ts:80–100`). Public pagination affects returned rows only; count and sum cover all matching rows (`:89–98`).
- Exact comparisons and sums use lexical `rawValues`, bigint coefficients, explicit precision limits, and decimal string output (`backend/src/ontology/object-query.ts:18–43`, `:60–74`). Unavailable, incomplete, over-limit, unauthorized, missing, and malformed inputs cannot become a complete-zero response.
- The repository entry opens the existing authorized reader transaction; the downstream entry accepts that reader without opening another transaction (`backend/src/ontology/repository.ts:69–85`; `backend/src/ontology/object-query.ts:80`). Selected schema/selection accessors return copies and enforce the reader lifetime (`backend/src/ontology/bound-data.ts:153–154`).
- The exact POST, read classification, body limits, current-session check, bounded native tool, browser host policy, and broker policy are connected (`backend/src/app.ts:143–148`, `:186`, `:214`; `integrations/dsh-workbench/src/metaontoos-object-query-host.mjs:6–31`; `integrations/dsh-workbench/src/ontology-api-host.mjs:52–81`; `integrations/dsh-workbench/src/personal-runtime-broker.mjs:105–133`).
- Catalog/instructions and curated runtime imports have corresponding changes, with actual existing consumers identified below. No AppPage, business-state mutation, publication bypass, raw-expression execution, or parser-based aggregate was added.
- ⚠️ **Cannot independently verify from this review:** reported execution results were evaluated from the implementer report and test source, not rerun. A built Docker image, live GoTrue deployment, browser acceptance, and an official dsh/model conversation are not established by this diff or report. They are explicitly excluded from Task 6 evidence, not silently treated as completed.

## Strengths

- **Completeness is structural:** output is constructed only after `await reader.scan(...)`; aggregate inputs and all predicate fields are validated even on nonmatching rows (`backend/src/ontology/object-query.ts:64–74`, `:89–100`). The late-scan-failure and empty-unmapped-source regression exercises exactly those failure modes (`backend/tests/object-query-domain.test.ts:27–34`).
- **Precision does not depend on typed JavaScript numbers:** the raw lexical path is explicit and reusable by subsequent same-AppTx state composition; tests include `0.1 + 0.2`, large exact decimals, and a strict boundary differing beyond IEEE precision (`backend/src/ontology/object-query.ts:60–74`; `backend/tests/object-query-domain.test.ts:5–25`).
- **Producer-to-consumer tests carry useful evidence:** persisted five-row results, strict `>100000`, paid exclusion, page independence, frozen schema, source failures, authorization, and the registered native execute → broker → production API → persisted DB path are covered (`backend/tests/object-query.test.ts:41`, `:70`, `:84`, `:96`, `:112`, `:129`).
- **Capability revocation checks survive asynchronous boundaries:** the native tool rechecks its binding around response reads, and broker tests add the query route to both request-upload and buffered-response capability-rotation cases (`integrations/dsh-workbench/src/metaontoos-object-query-host.mjs:15–28`; `integrations/dsh-workbench/test/personal-runtime-broker.test.mjs:45–62`).
- **Scope is controlled:** database fixtures generate a UUID workspace and cleanup statements are limited to that exact workspace (`backend/tests/object-query.test.ts:24–25`, `:167–176`). The reviewed production path performs no business writes or source reparsing.

## Issues

### Critical

None found.

### Important

None found.

### Minor

None requiring action in this task.

## Named focused checks

The supplied diff was read in segments once. One tool output truncated the middle; that missing diff span was recovered. No complete changed source file was reread. Focused line lookups supplied exact report locations. No git command or test suite was run.

1. **Risk: the new repository entry might bypass the actor/data authorization or open a separate read context.** Checked the previously existing transaction and reader wrapper only (`backend/src/ontology/repository.ts:30–42`, `:77–85`), the app's transaction authorization callback (`backend/src/app.ts:53–58`), and the full-data guard (`backend/src/data/legacy-access.ts:11–15`; `backend/src/data/domain.ts:42–48`). The app checks actor session and ontology access against shared state; the reader checks DATA access; own scope, denied access, and any hidden fields fail closed. The workspace snapshot is acquired under the existing transaction lock.

2. **Risk: typed conversion, source aliases, or scan behavior might invalidate exactness/completeness.** Checked the existing reader's type conversion, selected release, source resolution, persisted row access, and scan completion (`backend/src/ontology/bound-data.ts:41–65`, `:90–140`, `:155–178`). Numeric typed values may round, but the new evaluator uses preserved raw strings. Source aliases are deduplicated, conflicting overlaps fail, every page's size is checked, and the scan reports the final canonical union. This was a focused A3 consumer-contract check, not a fresh whole-A3 review.

3. **Risk: adding a tool module/catalog entry might leave it unreachable in runtime.** Checked existing registration call sites (`integrations/dsh-workbench/src/host.mjs:39`; `integrations/dsh-workbench/personal-runtime/host.mjs:43`), the canonical definition's preset consumer (`integrations/dsh-workbench/src/metaontoos-agent-preset.mjs:5–21`), and built-in employee consumer (`frontend/packages/workbench/src/features/ai/employees/BuiltinEmployee.tsx:4–7`, `:29–33`). Both host paths register the chart host, whose new hook registers the query tool. The preset consumes the updated instructions/skills, and the built-in employee uses the same definition, including its allowed-tool catalog. The curated build list includes both new imports (`integrations/dsh-workbench/scripts/build-personal-runtime.mjs:18`).

4. **Risk: tests could overstate live end-user evidence.** Reviewed the test setup and actual native invocation (`backend/tests/object-query.test.ts:129–164`) and the explicitly synthetic transport tests (`integrations/dsh-workbench/test/object-query.test.mjs:11–67`). Evidence is **HTTP identity-provider fixture + production platform identity/session/authorization persistence + directly invoked registered native execute using a controlled native agent/session object + real personal broker/API/PostgreSQL facts**. It is **not** a live GoTrue, browser, or official dsh/model conversation. The implementer's classification is accurate.

## Validation assessment

- The report contains initial backend/tool RED evidence and later hardening RED evidence, including the two fixed doubts about unsupported predicate operators and empty unmapped sums.
- Reported final checks: backend query files **12/12**, affected transport/broker files **64/64**, related integration regression **141 passed / 0 failed / 1 skipped**, backend and workbench typechecks passed. Earlier broader backend regression and the fixture correction are distinguished rather than represented as a wholly passing combined run.
- The single reported skip is the existing Unix umask/non-root permission check on Windows. The reported LF-to-CRLF notice is an existing Git normalization notice, not a passing claim for a failed test or a new runtime warning. Neither establishes Linux image execution.
- No additional test was justified: source inspection did not raise a specific unanswered behavioral doubt beyond the supplied coverage. No database, source, index, HEAD, primary checkout, or running service was changed during review; only this report was written.

## Assessment

**Task quality: Approved.**

The implementation maintains one canonical authorized scan, explicit completeness, exact decimal semantics, and bounded public/transport contracts with meaningful failure and integration coverage. Reusable same-AppTx functions support later state overlay and full target collection without claiming those future tasks are already implemented.
