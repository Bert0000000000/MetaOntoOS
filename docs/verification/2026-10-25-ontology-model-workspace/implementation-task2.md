# Task 2 — Model workspace client and structured UI

Latest handoff: see **Fix round 2** at the end for integration-regression harness repairs; **Fix round 1** records the latest product-code correction and current official build digest. The original implementation evidence below remains historical.

Status: implemented and verified locally; Task 3 owns independent browser/Neo4j acceptance. Base: `1e9c6a5c`, branch `codex/ontology-model-workspace`. No shared runtime start/restart, configuration, database or main-checkout change.

Commit: `a77ef996d6b29bfdbb464500a33dbac2d0edbdd9` — `feat(ontology): add Neo4j model authoring workspace`. Worktree status after commit: clean (report/build receipt are task-local ignored evidence).

## Implemented

- Independent browser DTOs and account-session HTTP client for model directory, fixed revision model reads, checks, save/publish commands and operation reconciliation. No backend imports, model/credential browser storage, or caller workspace/principal headers.
- Strict canonical same-origin base paths, Unicode identifier/shape/pagination/uniqueness checks, browser WebCrypto SHA256 definition verification, bounded 2 MiB reads and 64 KiB commands. Local preflight failures never dispatch and leave inputs editable. Submitted commands deep-copy payloads and reject same-ID substitutions; malformed/network/uncertain receipts remain unknown.
- Structured object type/property and relation/role controls, including string/number/boolean, required, allowed object type checkboxes, min/max and optional per-object relation limit. Removed/renamed object references remain visibly unresolved until corrected. No arbitrary JSON editor.
- Directory with explicit total-version and page-only counts; new drafts, save/check/explicit publish confirmation, published/history read-only, explicit revision reads and copy to new version. Saved identities stay fixed; input changes revoke check approval.
- Account-generation/session and selection guards, aborted late reads/checks, unsaved keep/discard navigation and beforeunload protection. Official `currentServices` owns the model session across sidebar center unmount/remount, disposing it on account generation or plugin disposal. Reload protection remains bound while the model center is hidden. Pending commands freeze input and block new writes/navigation. Missing operation markers remain unresolved. Confirmed commits retain receipt after readback failure, and recover only through reads.
- Committed readback requests `receipt.revision` explicitly, verifies identity/status/definition digest, then reads latest to determine whether the receipt revision is still current. Concurrently advanced versions are shown as history. Regressed/substituted latest responses retain the confirmed receipt for recovery.
- Official account-scoped service registration and default 本体模型 entry. 既有建模 mounts original OntologyPage under the preserved WorkbenchUIProvider and ApplicationCapabilityContext; recognition/chart hashes still select legacy. Kernel stays mounted across model/legacy tab switches.

## TDD evidence

Initial HTTP command (from frontend): `node --test packages/workbench/tests/ontology-kernel-http.test.mjs`

- RED before implementation: `ERR_MODULE_NOT_FOUND ... src/services/http-ontology-kernel-service.ts`, 0 pass / 1 failed test file. This proved the requested public client did not exist; no existing implementation was being tested.
- GREEN after implementation: 7/7, zero failures.

Initial lifecycle command: `node --test packages/workbench/tests/model-workspace-state.test.mjs`

- RED before implementation: missing `features/ontology/kernel/workspace-state.ts`.
- GREEN first completed lifecycle suite: 9/9.
- Additional behavioral RED before the local preflight/identity fix: oversized form dispatched (`1 !== 0`), and saved model identity changed (`'other' !== '供应模型'`), 10/12 passing. Added shared preflight before pending plus identity guard; GREEN 12/12.
- Additional behavioral RED before current-read monotonicity fix: regressed latest read cleared receipt (`undefined` vs `'committed'`), 12/13 passing. Added latest revision/status/digest consistency and retained pending receipt; GREEN 13/13.

Component command: `node --test packages/workbench/tests/model-workspace-components.test.mjs`

- RED before UI implementation: esbuild could not resolve the five requested workspace/editor/directory/center component modules.
- GREEN initial complete component suite: 9/9, including label-driven structured editing, allowed types and dangling reference repair, explicit publish confirmation, unsaved keep, pending reload protection, immediate identity clearing, historical read-only/copy and legacy deep links.
- Controller ruling: parent navigation includes official sidebar center unmount/remount, not only model/legacy tabs. Added behavioral RED: account-owned unsaved input was absent (`undefined` vs `跨中心输入`), external pending operation was absent, and hidden-center reload helper was absent; 23/26 passed. Added externally owned session props and official account-service ownership/disposal plus account-bound reload protection. GREEN covering suite 26/26, then expanded unknown/committed readback remount and late-write identity disposal coverage to 28/28 (13 component + 15 lifecycle).

## Final verification

From frontend:

```text
node --test packages/workbench/tests/ontology-kernel-http.test.mjs packages/workbench/tests/ontology-kernel-host-consumer.test.mjs packages/workbench/tests/model-workspace-state.test.mjs packages/workbench/tests/model-workspace-components.test.mjs packages/workbench/tests/semantic-http.test.mjs packages/workbench/tests/semantic-components.test.mjs packages/workbench/tests/semantic-host-consumer.test.mjs
53 tests, 53 pass, 0 fail, 0 cancelled, 0 skipped
```

Model-only breakdown: 7 HTTP + 1 actual host/consumer HTTP protocol + 15 lifecycle + 13 component = 36 tests. The real host/consumer test verifies current-account cookie filtering, trusted host transport, save/check/publish, lost publish receipt reconciliation with the same ID, and immutable published/draft historical reads. Its upstream is a synthetic HTTP fixture; it is not live engine acceptance.

```text
npm test
507 tests, 507 pass, 0 fail, 0 cancelled, 0 skipped

npm run typecheck
@metaontoos/website tsc --noEmit: exit 0
@metaontoos/workbench tsc --noEmit: exit 0
```

From integrations/dsh-workbench:

```text
npm run typecheck
tsc --noEmit: exit 0

node --test test/ontology-model-host.test.mjs
3 tests, 3 pass, 0 fail

$env:METAONTOOS_PLATFORM_DIR='.local/ontology-model-validation'; npm run build:platform
HuntianOS client built; verified prototype snapshot a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25 (545 files).
exit 0
```

`git diff --check`: exit 0. Final new-test outputs have no runtime warnings/errors.

## Build artifact for Task 3

- Isolated bundle: `integrations/dsh-workbench/.local/ontology-model-validation/plugin/client.js`
- SHA256: `d8fcc9f5b0c332563efcf49224fae2db5ca6dc689d726c9a6331e979144350d6`
- Bytes: `2590807`
- Plugin metadata: `integrations/dsh-workbench/.local/ontology-model-validation/plugin/package.json`
- Host shim: `integrations/dsh-workbench/.local/ontology-model-validation/plugin/host.mjs`
- Build receipt: `integrations/dsh-workbench/.local/ontology-model-validation/build-receipt.json` (written after source commit with its exact SHA).

## Changed files

All paths below are repo-relative; production files are limited to frontend and official client integration.

- `frontend/packages/workbench/src/contracts/ontology-kernel.ts`
- `frontend/packages/workbench/src/services/http-ontology-kernel-service.ts`
- `frontend/packages/workbench/src/services/model-contract-validation.ts`
- `frontend/packages/workbench/src/features/ontology/kernel/OntologyModelWorkspace.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/ModelDefinitionEditor.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/RelationTypeEditor.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/ModelVersionDirectory.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/OntologyCenterPage.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts`
- `frontend/packages/workbench/src/features/ontology/kernel/model-messages.ts`
- `frontend/packages/workbench/src/features/ontology/kernel/model-workspace.css`
- `integrations/dsh-workbench/src/client.tsx`
- `frontend/packages/workbench/tests/ontology-kernel-http.test.mjs`
- `frontend/packages/workbench/tests/ontology-kernel-host-consumer.test.mjs`
- `frontend/packages/workbench/tests/model-workspace-state.test.mjs`
- `frontend/packages/workbench/tests/model-workspace-components.test.mjs`
- `frontend/packages/workbench/tests/model-workspace-component-driver.mjs`

## Self-review and boundaries

- Corrected local over-limit failures incorrectly becoming unknown, saved identity substitution, and regressed latest readback. Added explicit behavioral failure/pass evidence above.
- Focused modules separate public contracts, validation/digest/preflight, transport, lifecycle, directory, object/property editor, relationship/role editor, center routing and UI presentation.
- Browser layout/console/mobile, real account permissions, true Neo4j persistence/restart, source mapping/data-center consumption and cross-version fact history are Task 3 acceptance, not claimed from these tests/builds.
- Existing PostgreSQL recognition/application/Orbit model definitions remain under 既有建模; there is no automatic legacy migration, source relationship import or identity merge.

## Fix round 1 — Strict primitive enum validation

Fix commit: `c1d3231e91ccbaac49878a0bd80505f7c26d430b` — `fix(ontology): reject coerced model enum values`; base `a77ef996`. Worktree clean after commit.

Review finding: property `kind` passed through `String()`, allowing JSON `['string']` to satisfy the public string enum. A response containing that value and its matching canonical SHA256 could enter the editor. The same helper approved local command preflight.

Changes:

- Require `typeof property.kind === 'string'` before comparing the original value with the allowed property enum.
- Audited equivalent enum comparisons in this newly added validator. Found and fixed the same coercion in receipt `kind`, which could accept `['saveModel']` or `['publishModel']` when an operation read had no retained command. All other enums in this validator already use strict primitive equality.
- Added digest-matching malformed response cases (`['string']`, `['number']`, `['boolean']`, nested array, null, boolean, number), direct HTTP command preflight no-dispatch/correction, state-level no-pending/editable/correctable form, and operation-reader receipt enum regressions.

TDD RED command from frontend:

```text
node --test packages/workbench/tests/ontology-kernel-http.test.mjs packages/workbench/tests/model-workspace-state.test.mjs
26 tests, 22 pass, 4 fail
```

Expected failures before production correction:

- State-level malformed property dispatched a command: `1 !== 0`.
- Digest-matching malformed HTTP model: `Missing expected rejection.`
- Direct local command preflight: `Missing expected rejection.`
- Operation read with an array-valued receipt enum: `Missing expected rejection.`

TDD GREEN and covering verification:

```text
node --test packages/workbench/tests/ontology-kernel-http.test.mjs packages/workbench/tests/model-workspace-state.test.mjs packages/workbench/tests/model-workspace-components.test.mjs packages/workbench/tests/ontology-kernel-host-consumer.test.mjs
40 tests, 40 pass, 0 fail, 0 cancelled, 0 skipped
```

Breakdown: 10 HTTP + 16 lifecycle + 13 component + 1 real host/consumer protocol. Output clean. From frontend `npm run typecheck`: website and workbench `tsc --noEmit`, exit 0. From integrations/dsh-workbench `npm run typecheck`: exit 0. `git diff --check`: exit 0. The original 507-test full frontend run belongs to the pre-fix implementation; it was not repeated for this narrow correction, per controller scope.

Refreshed isolated official build:

```text
$env:METAONTOOS_PLATFORM_DIR='.local/ontology-model-validation'; npm run build:platform
HuntianOS client built; verified prototype snapshot a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25 (545 files).
exit 0
```

- Current `plugin/client.js` SHA256: `0ed4319c5126383a66b904b4695263afdc2f7a96dd7054704c07596d6f9b0521`.
- Current bundle bytes: `2590851`.
- Current receipt: `integrations/dsh-workbench/.local/ontology-model-validation/build-receipt.json` (updated to fix commit).
- Scope: only `model-contract-validation.ts`, `ontology-kernel-http.test.mjs`, and `model-workspace-state.test.mjs`. No runtime/config/database/main changes.
- Self-review: no remaining enum-coercion comparisons in the new validator; valid primitive enums retain existing behavior. No concerns beyond Task 3 live acceptance already recorded.

## Fix round 2 — Integration regression test boundaries

Commit: `4e0020961e233b9238809aae776d54cef8829e35` — `test(workbench): isolate model workspace client fixtures`. Post-commit status contains only Task 3's pre-existing untracked `tools/ontology-model-acceptance/` files; no tracked changes remain.

Base: `c1d3231e`. Controller's fresh frontend `npm test` reported 511/511 passing, then its full integration run reported ten failures: seven recognition client loader constructor errors and three missing default client artifact setup failures. Original controller log preserved at `.local/ontology-model-acceptance/host-regression-c1d3231e.log`.

Root causes and narrow harness changes:

1. Recognition binding's actual-client dependency loader deliberately keeps unrelated center/service modules inert. The newly imported `ModelWorkspaceSession` fell through its generic arrow-function Proxy, which cannot be constructed. Added explicit inert kernel-service factory and constructible/disposable workspace-session boundary; retained the real client apply, recognition controller/status component, broker/auth paths and every existing assertion unchanged.
2. With the approved independent artifact selected through `METAONTOOS_PERSONAL_CLIENT_FILE`, the EOL fixture inherited that external path even though it creates its own fixed `.local/platform/plugin/client.js` inside a temporary checkout. It now explicitly passes that fixture artifact to its curator; exact-byte/EOL and manifest assertions are unchanged.
3. The personal-host fixture explicitly hardcoded the real checkout's missing default artifact, overriding the curator's environment selector. It now uses `METAONTOOS_PERSONAL_CLIENT_FILE` with the existing default fallback, matching the production curator contract. Durable session persistence, policy-loader scope and authorization assertions are unchanged.

Controller approved the latter two fixture corrections after the first full independent-artifact attempt exposed them. No product code or product path guard was changed. No new assertion skip or weakened assertion was introduced.

TDD and raw logs (all repo-relative):

- Recognition RED: `node --test test/recognition-binding-client.test.mjs` → 7 tests, 0 pass, 7 fail; all fail before recognition assertions with `ModelWorkspaceSession is not a constructor`. `.local/ontology-model-acceptance/task-2-round2-recognition-red.log`.
- Recognition GREEN: same command → 7/7 pass. `.local/ontology-model-acceptance/task-2-round2-recognition-green.log`.
- First full run with independent-artifact env after recognition fix → 538 tests, 533 pass, 3 fail, 2 existing skips. Preserved unchanged at `.local/ontology-model-acceptance/task-2-round2-integration-green.log` (the initial filename reflects intended GREEN, but this attempt failed and is retained as RED evidence).
- EOL RED with env: `node --test test/build-reproducibility.test.mjs` → 3 tests, 2 pass, 1 fail (`ENOENT` for the external artifact name inside the temporary checkout). `.local/ontology-model-acceptance/task-2-round2-curation-red.log`.
- EOL GREEN after selecting the fixture's own artifact: same command/env → 3/3 pass. `.local/ontology-model-acceptance/task-2-round2-curation-green.log`.
- Personal-host RED with env: `node --test test/personal-runtime-host-runtime.test.mjs` → 2 tests, 0 pass, 2 fail (`ENOENT` for real-checkout default artifact). `.local/ontology-model-acceptance/task-2-round2-personal-host-red.log`.
- Personal-host GREEN after honoring the env override: same command/env → 2/2 pass. `.local/ontology-model-acceptance/task-2-round2-personal-host-green.log`.

Final full integration command from `integrations/dsh-workbench`:

```text
$env:METAONTOOS_PERSONAL_CLIENT_FILE='.local/ontology-model-validation/plugin/client.js'; npm test
538 tests, 536 pass, 0 fail, 0 cancelled, 2 skipped, 0 todo
exit 0
```

Final complete raw log: `.local/ontology-model-acceptance/task-2-round2-integration-final.log`. The two unchanged environment skips are the dual-physical-installation Loader prerequisite and the non-root image-user/private-umask case; no skip conditions were edited.

Scope and self-review:

- Exactly three test files: `integrations/dsh-workbench/test/recognition-binding-client.test.mjs`, `test/build-reproducibility.test.mjs`, and `test/personal-runtime-host-runtime.test.mjs` (last two relative to the same integration root). Six inserted lines, two replaced lines.
- `git diff --check`: exit 0. Recognition/auth/permission/EOL assertions and skip policies unchanged. The code under test still executes the actual client, broker, curated host, persistent session and policy adapter.
- No source/runtime/config/database/main changes. No official bundle rebuild needed for test-only wiring; product artifact remains the `c1d3231e` build with SHA256 `0ed4319c5126383a66b904b4695263afdc2f7a96dd7054704c07596d6f9b0521`.
- Verified real-checkout `integrations/dsh-workbench/.local/platform/plugin/client.js` remains absent; no shared/default artifact was created or overwritten. Temporary fixture artifacts remain within their existing test-owned temporary checkouts.
- Task 3's untracked `tools/ontology-model-acceptance/` files preserved and excluded from staging.
