# Task 2 — A2 exact preview broker and truthful counts

Implemented in the attached `acceptance-loop-fixes/MetaPlatform-Ontology` worktree, based on `d731ec4b744a849a077390f8620093f4bfe6c3d2`. No primary-checkout edit, shared-service change, database write, deployment, push, official dsh dependency/core edit or subagent was used.

## Changes

- `integrations/dsh-workbench/src/personal-runtime-broker.mjs`: allow only the exact `/api/ontology/modeling/preview` POST, with a 16 KiB request budget and JSON `{request}` validation. Whitelist objectId/mode/version/limit/pagination and nested target fields; reject caller identity, URLs/extra keys, invalid types/ranges, conflicting pagination/limit and inapplicable versions. Default published, explicit published/draft/local and bounded targeted paging remain accepted. Reject normalization aliases as well as query/encoded/unknown routes and unsupported methods.
- The route goes through the existing capability admission, live grant verification before/after body read and response buffering, trusted backend service transport, server-generated account-match header and current-capability checks. Task 1's confirmed `PERSONAL_ACCOUNT_UNAUTHORIZED` / `PERSONAL_ACCOUNT_FORBIDDEN` distinction from `PERSONAL_RUNTIME_UNAVAILABLE` remains unchanged.
- `integrations/dsh-workbench/src/metaontoos-chart-host.mjs`: count only original-scope full pagination metadata or explicit nonnegative safe-integer `dataRowCount`. Never count sampled `rows.length` or headers. Require available storage, complete file/sheet coverage and no denied/incomplete source. Unknown totals are `null`, including unbound/unavailable, missing metadata, omitted files/sheets, saved samples, text-only evidence and numeric overflow; genuinely empty persisted data is `0`. Existing successful summary keys remain compatible.
- HTTP failures preserve only the known safe personal-runtime/account codes or local generic categories, plus HTTP status; upstream error message text and unregistered diagnostic fields are not exposed. Model reads reject; per-object preview failures retain an unavailable object with an unknown total. Abort/revocation continues to reject tool completion.
- `integrations/dsh-workbench/test/personal-runtime-broker.test.mjs`: real HTTP broker-to-backend request/response assertions, argument and routing denial matrix, safe denial code and zero-backend-hit checks. Existing suspend/revoke body/response race tests now exercise both credentials and preview.
- `integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs`: complete/empty/unavailable/incomplete table-driven cases; safe failure propagation; unregistered-diagnostic filtering.

## RED / GREEN evidence

All commands ran from `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`, using the available Node runtime and ephemeral loopback test servers. No full runtime or database fixture was required.

### Initial RED

```powershell
node --test integrations/dsh-workbench/test/personal-runtime-broker.test.mjs integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs
```

Exit 1: **69 tests; 24 passed, 45 failed, 0 skipped/cancelled**. Positive preview forwarding returned 404 instead of 200; method/body tests hit the same missing route. Unavailable and unbound previews produced 0 instead of null; partial/sample counts produced numbers; malformed null preview crashed; failure categories were lost. The existing broker/session/chart tests passed. After the initial implementation, the same command exited 0: **69/69 passed**.

### Completeness self-review RED

```powershell
node --test --test-name-pattern="object data counts" integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs
```

Exit 1: **21 tests; 19 passed, 2 failed** (the failed case and its parent). A file declaring two bound sheets but returning only one incorrectly reported 5 instead of null. Added explicit sheet-coverage validation. Same command then exited 0: **21/21 passed**.

### Exact-route/type self-review RED

```powershell
node --test --test-name-pattern="bounded preview POST" integrations/dsh-workbench/test/personal-runtime-broker.test.mjs
```

Initial exit 1: **35 tests; 32 passed, 3 failed**: null mode was accepted as default published, and a traversal-alias regression needed explicit raw HTTP request options (the URL form in Node normalizes client-side). Corrected the fixture to pass `path` directly; with the exact-path guard absent the raw-path regression independently remained RED: **35 tests; 33 passed, 2 failed**, reporting 200 instead of 400. With strict undefined-only mode defaulting and the exact raw-path guard, it passed in the combined GREEN below.

### Safe-diagnostic self-review RED

```powershell
node --test --test-name-pattern="unregistered diagnostic" integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs
```

Exit 1: **1 test, 1 failed**. An unexpected successful-response `error` property leaked an unregistered diagnostic. The successful preview reader now retains only its known data fields; this regression passes in final GREEN.

### Final GREEN

```powershell
node --test integrations/dsh-workbench/test/personal-runtime-broker.test.mjs integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs integrations/dsh-workbench/test/recognition-proxy.test.mjs integrations/dsh-workbench/test/recognition-security.test.mjs
git diff --check
```

Node exit 0: **92 tests passed, 0 failed, 0 skipped/cancelled**. This includes the original credential rotation tests plus four preview body/response suspend/revoke races and trusted-account forwarding. `git diff --check` exit 0. Earlier intermediate expanded runs passed 87/87 and 91/91 before the final safety regression was added; the final 92-test run is authoritative.

## Self-review and boundaries

- Reviewed the final four-file source/test diff against the Task 2 brief and plan/spec constraints. No authorization shortcut or wildcard routing was added; identities come from verified current grants. Invalid preview input is rejected before contacting the backend. Successful summaries still contain revision/readAt/object/binding/file/sheet evidence and do not return raw rows.
- Unknown is deliberately conservative: non-file source previews without complete totals, text evidence and historical saved samples do not become zero. This task does not expand the backend preview contract or solve canonical binding resolution (Task 3), nor claim exact aggregation across logical records (Task 6).
- HTTP tests run the actual broker and tool code against controlled real loopback HTTP backends, not the full NestJS/PostgreSQL business stack. Cloud/browser/business acceptance and full-package verification remain for the parent plan. No claim of deployment or live production acceptance is made.
- Only the four Task 2 implementation/test files will be committed. This report remains in the ignored `.superpowers/sdd/...` evidence area like the other task reports.

Commit message: `fix(dsh): admit bounded data previews and preserve unknown counts`.

Committed as `0bdc033a3c818d7085cf7420c3f518c72fd98ef6`. Post-commit `git status --short` is empty; only the four listed source/test files are included.

## Task 2 fix round 1 — affirmative source coverage (P2)

Reviewed `task-2-review.md` and verified the concrete producer boundary: `localSourceInformation` derives files from adoption receipts; `previewStoredData` initializes a file-less response as `status:'empty'` with `sources:[]`, even though current model bindings may reference inline records or an unresolved file dataset. This shape proves no previewed files, not an object-wide empty read. The earlier zero expectation for an empty file list was incorrect and is superseded by this fix.

Changes are limited to `integrations/dsh-workbench/src/metaontoos-chart-host.mjs` and its focused test file. The summary now receives current raw object bindings and registered sources. Every binding must resolve an available file source/entity with a trusted local-file reference, matching checksum and source sheet, plus matching dataset ID (when specified) or task/file identity. An explicit mismatched dataset cannot fall back to the same upload because it may describe a different selected range. Shared canonical dataset IDs still cover upload aliases without adding duplicate rows. A source preview with no matching fully covered binding cannot be ignored. File-less previews always return `totalRows:null`; only complete affirmative file/sheet evidence permits a numeric count, including `0` for a genuinely empty persisted sheet. Inline/unknown/unresolved/mixed source coverage remains unknown pending the backend reader work in Task 3.

### Round 1 RED

```powershell
node --test integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs
```

Exit 1: **47 tests; 35 passed, 12 failed, 0 skipped/cancelled**. Meaningful failures returned `0` instead of `null` for the producer-shaped file-less response with a model containing registered inline records or an unresolved file binding. Mixed inline/file and unresolved second-file bindings returned the file-only count `5`; available source metadata without a full count was also ignored. File identity/checksum mismatch was not considered. Genuine complete empty/populated sheet fixtures already passed. The safety-only test's old empty-file expectation was corrected alongside the table-driven false-zero expectation.

After the initial coverage implementation, the same command exited 0: **47/47 passed**.

### Round 1 scope self-review RED

```powershell
node --test --test-name-pattern="every current binding" integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs
```

Exit 1: **15 tests; 13 passed, 2 failed** (one case plus its parent). The same task/file and checksum could still mask a different explicit dataset selection, returning `5` instead of `null`. Added dataset-first matching with no upload-identity fallback on explicit dataset mismatch; canonical same-dataset upload aliases, disabled sources and missing checksums are separately covered.

### Round 1 final GREEN

```powershell
node --test integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs integrations/dsh-workbench/test/personal-runtime-broker.test.mjs
git diff --check
```

Exit 0: **100 tests passed, 0 failed, 0 skipped/cancelled**. All corrected source-coverage and true-empty regressions pass; the unchanged broker exact-route/auth/revocation tests pass. `git diff --check` exited 0. The broader recognition proxy/security suites were not repeated because this round does not touch those paths.

Self-review: binding/source checks affect count confidence only; no caller identity, raw rows or asset reference is added to public output. No backend resolver, authorization, broker admission, shared service, database, official dsh dependency or primary checkout change. Canonical alias IDs not explicitly correlated by current metadata conservatively return unknown; Task 3 may improve that evidence. Full database/browser/cloud acceptance remains unclaimed. This round will be a separate fix commit containing only the two source/test files.

Round 1 committed as `60f8f7a7b3da8c0ee0d56d1535d31c50dbaab0df` — `fix(dsh): require complete binding coverage for instance totals`. Post-commit `git status --short` is empty.
