# Task 2 report — data-center mapping, governance and host transport

Implemented against plan `2026-10-25-data-mapping-governance.md`, base `551a6ad9`, in the shared `codex/data-mapping-governance` checkout. Task 1 owns both shared DTOs; neither DTO was edited by Task 2. No backend/tools/database/process changes or staging performed by this task.

## Delivered

- Six workspaces: 数据资产、数据集成、数据治理、数据运算、运行中心、数据服务. Existing source management, HTTP dataset history, file/API directory and new-dataset/import flow remain reachable. Data services are explicitly unavailable. Current object/relation query stays in data operations; unimplemented aggregation/path features remain described as future scope.
- `DataMappingPanel` reads actual full-management context and provides source snapshot → active published model/type → identity and explicit typed property conversions → persisted check. It never auto-applies. Recheck keeps previous run linkage and identity strategy while selecting the current complete source snapshot; unchanged source version blocks recheck.
- `MappingRunPanel` lists actual persisted runs, actual issue/comparison records and HTTP dataset links. `MappingRunDetails` displays total/valid/create/update/issues, truncation, source/model/operation references, resolved/remaining/unmatched, actor-derived canAct, explicit apply and explicit receipt reconciliation.
- Strict mapping HTTP service validates exact DTO keys, identifiers, models, request/run correspondence, pages and outcome ownership. The committed receipt must be `materializeObjects`, requested run UUID and revision 1. All requests are same-origin/no-store, redirects error, 64 KiB request and 2 MiB streamed response limits. Explicit HTTP errors retain their status even when error bodies are invalid; unconfirmed dispatched actions return the same operation's unknown outcome without retry.
- Mapping routing is added inside the existing semantic host prefix. Exact routes/methods/query/body fields, unique platform cookie, same-origin mutation and existing identity-header guards apply. Only `{revision}` reaches apply/reconcile. Existing four generic command receipts retain their original checks.
- Mapping service participates in existing identity-generation factory. UI owner scopes abort synchronously when service/account/selection changes; late context/check/action results cannot become visible. Known committed/unknown operation evidence lives only in the current identity's service instance and UI state; no localStorage facts. Lagging ready PG reads cannot reopen apply; known committed evidence cannot be downgraded by a later uncertain reconciliation. Server reads still supply plan/revision/canAct.
- Strict public semantic object parser accepts optional exact source provenance and rejects keyDigest/rawKey/extra fields. Current and historical object details show the source-owned read-only label, actual source snapshot, row and mapping run.

## RED evidence (executed before implementation/fixes)

Working directory `frontend` unless otherwise noted.

1. `node --test packages/workbench/tests/mapping-http.test.mjs`: first missing-module setup failure, then deliberate empty-service stub produced **0 pass / 3 fail** with `Expected values to be strictly deep-equal: + undefined - {canManage:true,...}` and missing expected rejection assertions. Implemented strict transport/decoder after this assertion RED.
2. `node --test packages/workbench/tests/mapping-components.test.mjs`: **0 pass / 6 fail**. Representative missing wizard/summary text assertions (`/产品副本/`, `/创建 2/`, `/复检/`), missing 数据集成 workspace and missing source provenance label. Added production workflow/components after RED.
3. Integration working directory: `node --test test/semantic-api-host.test.mjs`: **9 pass / 1 fail**, mapping context expected 200 but received 400. Added fixed mapping host routes and validation after RED.
4. `node --test packages/workbench/tests/semantic-http.test.mjs`: **4 pass / 1 fail**, exact public source object rejected as `INVALID_SEMANTIC_RESPONSE`. Added exact optional source parser after RED.
5. Integration: `node --test test/data-center-client.test.mjs`: **3 pass / 1 fail**, `actual entry supplies mapping service` assertion. Added generation-bound mapping factory/actual DATA prop after RED.
6. Empty-input edge: mapping HTTP test **3 pass / 1 fail**, valid blocked row-zero `EMPTY_INPUT` rejected. Backend confirmed totalRows=0/validRows=0/issueCount=1 semantics; decoder now handles this explicit exception.
7. Explicit invalid HTTP error body: integration host **9 pass / 1 fail**, `200 !== 403` for known upstream rejection. Preserved known upstream status before body validation.
8. Receipt read lag: mapping HTTP **4 pass / 1 fail**, ready differed from committed. Added ephemeral operation evidence projection for detail/list reads; a new service instance has no prior evidence.
9. Later uncertain reconciliation: mapping components **7 pass / 1 fail**, confirmed commit downgraded to unknown. Preserved confirmed receipt in the run UI after RED.

## GREEN evidence

All commands below exited **0** on the final product source state.

From `frontend`:

```text
node --test packages/workbench/tests/mapping-components.test.mjs packages/workbench/tests/mapping-http.test.mjs packages/workbench/tests/semantic-http.test.mjs packages/workbench/tests/semantic-components.test.mjs packages/workbench/tests/semantic-host-consumer.test.mjs packages/workbench/tests/data-integration-components.test.mjs packages/workbench/tests/http-data-integration-service.test.mjs packages/workbench/tests/http-data-service.test.mjs packages/workbench/tests/http-data-service-integration.test.mjs packages/workbench/tests/data-page.test.mjs packages/workbench/tests/data-registration.test.mjs packages/workbench/tests/data-views.test.mjs
tests 79; pass 79; fail 0; cancelled 0; skipped 0

node --test packages/workbench/tests/mapping-host-consumer.test.mjs
tests 1; pass 1; fail 0

npm run build
website tsc --noEmit; workbench tsc --noEmit; vite build
44 modules transformed; built in 542ms; exit 0
```

The additional production consumer→real host test checks actual source-plan JSON, fixed upstream routes, unique cookie/host token transport and receipt ownership, including a lagging metadata read after confirmed commit.

From `integrations/dsh-workbench`:

```text
node --test test/data-center-client.test.mjs test/semantic-api-host.test.mjs
tests 14; pass 14; fail 0; cancelled 0; skipped 0

npm run typecheck
node node_modules/typescript/lib/tsc.js --noEmit; exit 0

$env:METAONTOOS_PLATFORM_DIR='.local/mapping-task2-build'; npm run build:platform
HuntianOS client built; verified prototype snapshot
a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25 (545 files).
exit 0
```

The integration build wrote only the separate ignored `.local/mapping-task2-build/plugin` output. It did not restart or rewrite either existing preview configuration/process. Repository `git diff --check -- <owned paths>` exited 0 (only existing LF→CRLF normalization notices).

## Owned files / delivery boundary

New product files: services/http-data-mapping-service.ts; features/data/{DataMappingPanel.tsx,MappingRunPanel.tsx,mapping-state.ts,mapping-data.css}. Necessary edits: DataCenterPage.tsx, SemanticDataExplorer.tsx, http-semantic-data-service.ts, integration client.tsx and semantic-api-host.mjs. Tests: mapping-{fixture,http,components,host-consumer}, updated semantic HTTP/component driver/nav expectations, host and actual DATA client tests.

Actual new-account HTTP/PG/Graph/browser acceptance, runtime source fingerprints and desktop/phone screenshots belong to Task 3. These component/transport checks and builds do not claim that acceptance, deployment or remote CI passed. Full whole-branch suites/review remain controller-owned. Await serialized index grant before staging/commit.

## Task 2 fix round 1 — R1 stable semantic target and R2 pending-check invalidation

Initial Task 2 commit: `354ea43f5350ac4f464b89d99ca85199901ae503` (20 owned files, empty index afterward). This round changes only `DataMappingPanel.tsx` and `mapping-components.test.mjs`; backend/DTO/tools/runtime remain outside Task 2 scope. No staging or preview restart was performed during the fix round.

Confirmed root causes from `task2-review.md` and local reproduction: recheck draft used positional target 0 and therefore switched model when context order differed; pending checks shared only account/service ownership, so input edits did not cancel or invalidate their results.

R1 now stores stable modelId/typeId selections. Recheck locks the original semantic model/type identity, accepts the current active version/digest of that same modelId, and blocks when the original model/type disappears. The explicit “开始独立映射” action clears the previous-run comparison and starts a separate mapping; it cannot relabel a different model as a recheck. Ordinary explicit model selections also survive context ordering changes. Missing original targets remain visibly explained even when a refresh removes the model at the field step.

R2 now gives each check a child AbortController, input generation and request token. Back navigation, source/model/type/key/field/conversion edits, context refresh and starting another mapping invalidate the prior check synchronously. A late success or error is ignored even when the transport ignores cancellation. Same-plan request-ID replay remains available after a genuine unchanged-input failure; a changed plan creates a new request ID. The deferred source-change regression proves the old run cannot become actionable and the next explicit preflight is bound to the newly selected dataset.

### RED

From `frontend`:

```text
node --test packages/workbench/tests/mapping-components.test.mjs
tests 12; pass 9; fail 3
R1 ordered-target assertion: actual 0, expected 'supply'
R1 unavailable-model output silently showed other-model, missing expected unavailable-target notice
R2 deferred check: signal.aborted actual false, expected true
```

After implementing those fixes, an additional disappearing-target regression was written before its final UI fix:

```text
node --test packages/workbench/tests/mapping-components.test.mjs
tests 15; pass 14; fail 1
refresh removing original model at field step: missing /原模型或对象类型当前不可用/
```

### GREEN

Final scoped test command, from `frontend`:

```text
node --test packages/workbench/tests/mapping-components.test.mjs packages/workbench/tests/mapping-http.test.mjs packages/workbench/tests/mapping-host-consumer.test.mjs packages/workbench/tests/semantic-components.test.mjs packages/workbench/tests/semantic-http.test.mjs packages/workbench/tests/semantic-host-consumer.test.mjs packages/workbench/tests/data-integration-components.test.mjs
tests 51; pass 51; fail 0; cancelled 0; skipped 0
```

The six added tests cover: two-model ordering and same-ID active version upgrade; unavailable original model/type; back/back/source change while check is pending and late-success suppression; ordinary explicit model selection across reorder and explicit new-mapping branch without previousRunId; field edits/context refresh invalidation; original target disappearing during field-step refresh.

From `integrations/dsh-workbench`:

```text
node --test test/data-center-client.test.mjs test/semantic-api-host.test.mjs
tests 14; pass 14; fail 0; cancelled 0; skipped 0

npm run typecheck
node node_modules/typescript/lib/tsc.js --noEmit; exit 0

$env:METAONTOOS_PLATFORM_DIR='.local/mapping-task2-build'; npm run build:platform
HuntianOS client built; verified prototype snapshot
a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25 (545 files).
exit 0
```

From `frontend`:

```text
npm run build
website tsc --noEmit; workbench tsc --noEmit; vite build
44 modules transformed; built in 574ms; exit 0
```

`git diff --check -- frontend/packages/workbench/src/features/data/DataMappingPanel.tsx frontend/packages/workbench/tests/mapping-components.test.mjs` exited 0. Whole-repository suites were not rerun. Actual preview acceptance remains Task 3 owned; no attempt was made to bypass its reported backend HTTP failure. Await scoped review and serialized commit grant.

Fix-round-1 serialized grant received. Committed exactly `DataMappingPanel.tsx` and `mapping-components.test.mjs` as `a828a9a69ac4765a30bc436e9f71f251336e6744` (`fix(data): bind rechecks and cancel stale mapping preflights`). `git diff --cached --check` exited 0 before commit; staged name list contained only those two files; `git diff --cached --name-only` was empty afterward. Root spec WIP, verification docs and tools remained outside the commit. No tests were rerun and no preview/service process was changed during commit. Index released for controller/re-review.

## Task 2 fix round 2 — fixed business gateway classification

Controller expanded this task's ownership to the account webserver boundary for the confirmed route-classification gap. Product changes are limited to `integrations/dsh-workbench/src/account-webserver.mjs`; focused test changes are in `test/account-webserver.test.mjs`. `account-auth-host.mjs`, native admission/recheck logic, 2000 ms bound, per-request checks, epoch/mutation behavior and stream revocation were not changed. No authorization cache or inflight coalescing was added, per controller ruling.

### Findings and actual-runtime limits

- Code inspection proved that registered semantic-data-api, ontology-kernel-api, data-api and application-api gateways were absent from the delegated route set, although their actual handlers enforce transport checks and backend domain/session permissions. In account mode, the carrier consequently required unrelated account-management permission and tracked these HTTP sockets as native streams. The actual application gateway constant is `/metaontoos-platform/application-api`, not an invented businessapplication-api route.
- Task 3's preexisting `browser-2026-10-25T12-27-38-962Z/receipt.json` records native session/create 503 at 12:27:53.151Z, semantic mapping/runs 503 at 12:27:53.279Z, then plugin stream termination; earlier 12:20/12:22 attempts also failed. Those failures remain preserved.
- Direct read-only latency receipt `gate-latency-2026-10-25T12-30-09-356Z.json` reports serial accounts/status/catalog/list 898/1731/1590/171 ms and concurrent 751–840 ms, all HTTP 200. These measurements do not establish contention or timeout as the earlier failure cause.
- Task 3 installed its own pass-through fetch trace and restarted only its owned new host at 12:35:48Z. The 12:36:18 browser run passed before this product fix was written. Trace `gate-trace-2026-10-25T12-35-48-773Z.jsonl` contains 53 account checks over roughly seven seconds, maximum six inflight, all HTTP 200 in 42–307 ms. Our product file's first write was 12:37:30Z (`LastWriteTimeUtc`), after that host startup and browser run. Task 3 was told this is a **pre-fix passing run**, not evidence that this fix caused browser success. No trace captures a failed native check from the earlier 503 attempts; their exact cause is **UNKNOWN**.
- Duplicate concurrent checks are observed, but causality is unproven. Controller explicitly ruled to keep only the classification repair and preserve native checks exactly. No timeout increase, resolved-grant cache, disabled check or inflight coalescing workaround was introduced.

### RED

Before changing product routing, from `integrations/dsh-workbench`:

```text
node --test --test-name-pattern="strict semantic|in-flight slow" test/account-webserver.test.mjs
tests 2; pass 0; fail 2; exit 1
member authorized by the business backend: semantic mapping/context actual 403, expected 200
holding a native account check: independent strict business context actual 503, expected 200 (~2019ms)
```

These exercise the real carrier over HTTP with production semantic/kernel/data/application handler functions and an upstream fixture. They independently reproduce the confirmed classification defect; they do not claim to reproduce the original live 503 cause.

### Repair

Added only four fixed registered prefixes to the existing delegated set: `/metaontoos-platform/semantic-data-api`, `/metaontoos-platform/ontology-kernel-api`, `/metaontoos-platform/data-api`, `/metaontoos-platform/application-api`. The official outer Host/Origin trust fence still runs. The handler then performs its own exact route/method/session/body guards and the backend decides current domain permissions. Near-prefix paths, arbitrary native routes, entrypage/fallback and all upgrades keep native administrator checks and stream tracking.

### GREEN

From `integrations/dsh-workbench`:

```text
node --test test/account-webserver.test.mjs test/account-auth-host.test.mjs test/account-webserver-patch.test.mjs test/account-webserver-client-discovery.test.mjs test/semantic-api-host.test.mjs test/data-center-client.test.mjs
tests 66; pass 66; fail 0; cancelled 0; skipped 0

node --test test/data-api-host.test.mjs
tests 18; pass 18; fail 0

node --test test/application-api.test.mjs
tests 2; pass 2; fail 0

node --check src/account-webserver.mjs
exit 0

npm run typecheck
node node_modules/typescript/lib/tsc.js --noEmit; exit 0

$env:METAONTOOS_PLATFORM_DIR='.local/mapping-task2-build'; npm run build:platform
HuntianOS client built; verified prototype snapshot
a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25 (545 files).
exit 0
```

New real-server tests prove business-domain permissions work without account/manage, missing/foreign cookies and current domain revocation still deny, near-prefix/native/workbench/upgrades keep administrator denial, a held native check does not delay business calls, and logout closes native WebSockets while preserving an already accepted business response. Another test proves completed native grants are checked again and cannot be borrowed by a different cookie. Existing tests still prove Shared/session mutations, late admission after logout, native SSE/upgrade revocation, malformed provider replies and unreadable configuration fail closed.

From `frontend`, covering original R1/R2 and consumer/host interaction:

```text
node --test packages/workbench/tests/mapping-components.test.mjs packages/workbench/tests/mapping-http.test.mjs packages/workbench/tests/mapping-host-consumer.test.mjs packages/workbench/tests/semantic-host-consumer.test.mjs
tests 22; pass 22; fail 0; cancelled 0; skipped 0
```

Owned-path `git diff --check` and `git diff --cached --name-only` were empty/successful (index remains empty). Whole-branch suites were not rerun. No global configuration, API/host process or old preview was modified by Task 2. Await serialized commit grant; Task 3 owns final new-host restart/load fingerprint and fresh browser readback after commit.

Fix-round-2 serialized grant received. Committed only `integrations/dsh-workbench/src/account-webserver.mjs` and `integrations/dsh-workbench/test/account-webserver.test.mjs` as `af59ba8f1f51eec15655b2b4ce91517e9959f528` (`fix(host): delegate strict business APIs to domain authorization`). Pre-stage index was empty, staged list contained exactly those two paths, staged diff check exited 0 and post-commit index was empty. Root spec/docs/tools remained outside the commit. Current account-webserver file SHA256 is `aaa7b2d4fd458c551e9d729c6ea181b42e363f85f5dc81ffb85e3ed5284f45e3`; Task 3 must bind its actual loaded source to this hash in the final normal no-preload preview. No extra native coalescing/timeout/cache changes, rerun tests or process changes during commit. Index released.
