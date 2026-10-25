# Task 3 progress — guarded source mapping acceptance

Status: scoped actual acceptance complete after final minimal business-route classification fix `af59ba8f`; final normal/no-preload fresh browser passed once, followed by independent restart durability and old-environment preservation. Tools committed as `8ae4a7704d81df51bbd77236224236e48d69278c` under controller's serialized grant; index empty. Controller review remains pending. Native availability intermittence remains an explicitly bounded limitation below; no claim that its root cause was solved.

## Safety and migration

- Initial safety RED: 5 expected assertion failures; GREEN 5/5. Additional main-checkout normalization and migration attestation RED: 2 expected failures; GREEN 8/8 with fixture. Fault transport capability RED: 1 expected failure; current GREEN 9/9.
- `node --test tools/ontology-mapping-acceptance/safety.test.mjs tools/ontology-mapping-acceptance/fixture.test.mjs` passed 9/9; helper syntax checks passed.
- New workspace/Graph namespace `g3_mapping_726216f45f`, checked empty before startup. Dedicated existing PG database `metaontoos_personal_ai_146ddc8ebf`; exact container IDs and role superuser=false/bypassRls=false verified. Private config SHA256 `cf1da0982db064ca475ce32bcb1040c3892a7aa6bc41388e516a1164b75738a2`.
- Controller inspected and granted hash-bound `0017_data_mapping.sql`; applied only to the fixed dedicated test DB in BEGIN/COMMIT. SQL SHA256 `7415c18115f90bc8ae740ab2d68331a2d6cc93b835b9086f784d0b6d1c18f87a`. Receipt `.local/ontology-mapping-acceptance/migration-2026-10-25T11-52-51-039Z.json`. Formal postgres database table counts/digests unchanged before/after. No database/role/password/container changes.
- Later fault-capability additions changed helper hashes after that completed migration; the old review attestation intentionally cannot authorize another migration with changed helpers.

## Actual runtime evidence so far

- New owned fixture PID 62432 on 127.0.0.1:56658; backend PID 57184 on 56657. Immediate spawn receipt in ignored `processes.private.json`. Official UI 56656 not started yet.
- Actual GoTrue administrator initialization, provider admin-user readback, Graph model save/publish, and two additional restricted/denied real accounts passed.
- Setup attempt `.local/ontology-mapping-acceptance/setup-2026-10-25T11-57-35-504Z/receipt.json` retained including failed source creation.
- First actual POST `/api/data/integration/sources` returned 500 `PERSISTENCE_FAILED`. Read-only PG evidence: shared workspace count 1, ontology workspace count 0, HTTP source count 0. IntegrationStore source INSERT references `metaontoos_ontology.workspaces`, but the fresh account + Graph-model path has not initialized that persistence anchor. Controller accepted this as a real bug and delegated repair to backend. No direct seed or legacy UI visit used to conceal it.
- Latest `preserve.mjs` passed: formal PG tables unchanged, old G2 plan bytes and effective UI config unchanged, old 56653 auth config and 56654 health both 200.

## Helpers prepared, not yet live-passed

- `live.mjs setup/preflight/readback`: real source/copy snapshot sync, blocked bad input with empty Graph, idempotent check, new complete snapshot/recheck, old snapshot immutability, provenance and independent PG/Graph readback.
- `browser.mjs`: fresh official dsh context/login, governance/ready/explicit apply, desktop/phone and source history screenshots, exact client/served/host fingerprints.
- `boundaries.mjs`: stale Graph/input atomic rejection, native relation historical pinning, stable object identity across source snapshots, current role revocation/logout.
- `faults.mjs unknown/pg/cross`: fixed G0 upstream commit-bookmark response loss, only-owned-workspace/run status trigger, dedicated mapping reconcile, new GoTrue cross-workspace identity, original config bytehash restoration.
- Helpers remain reviewable WIP and will need actual-run corrections against finalized product source. Product test suites are controller-owned; no full-suite reruns here.

## Next

Restart only the owned new API after backend's fresh-workspace repair, rerun setup's first source creation and preserve prior failure evidence. After frontend stable build, start only new official UI and run preflight→UI explicit apply→independent readback→boundary/fault scenarios. Capture final source manifests and controller commit binding; preserve new previews and evidence. Await serialized index grant before staging.

## Continuation 2026-10-25 12:03 UTC

- Backend fresh-workspace repair retested through the same source creation request ID after owned API restart. Setup passed all four real checks; receipt `setup-2026-10-25T12-03-26-369Z/receipt.json`.
- Preflight passed all three actual chains: bad complete snapshot blocked with zero Graph objects; missing/full-field grants and forged inputs rejected; new complete good snapshot resolves one prior issue, ready/createCount=2, original raw rows and old blocked run unchanged. Receipt `preflight-2026-10-25T12-03-41-813Z/receipt.json`.
- Official new workbench now PID 17756 at 56656, backend PID 42240 at 56657, fixture PID 62432. `verify-processes.mjs` checks all three actual PIDs, exact executable/arguments, and TCP listener owning PID/address. API mutation helpers repeat the check before writes.
- New isolated official bundle built: client SHA256 `7ace6337ab276fae14f6a938186aab52fc449fa14164314156ebdd8330ced362`; host semantic module SHA256 `6e3db20d3eeb2d3c9de418467e6a66d4b57fcd1f0c9ba13791a3bfa31cd5b570`. Build source manifest retained; it records then-current HEAD and WIP separately.
- Actual fresh browser login and six-workspace navigation worked, but governance GET `/api/data/semantic/mapping/runs?page=1&pageSize=20` returned 500 `PERSISTENCE_FAILED`. Failed screenshot/DOM/receipt retained under `browser-2026-10-25T12-04-11-378Z`. No apply occurred; good run remains ready.
- Read-only diagnosis confirmed actual IdentityService.resolve→DataMappingService.runs succeeds with total=2; app-role READ ONLY MappingRepository.list succeeds total=2. Controller `mappingPage` spreads the actual Fastify request before passing headers to semanticRequest, losing Fastify's prototype headers getter; `Object.keys(undefined)` fails. Plain-object unit fixtures did not reproduce the getter boundary. Sent precise defect to controller for backend ownership.
- Await only list-route repair before restarting owned API and retrying official UI. No manual apply or fixture manipulation used to bypass this UI defect.

## Actual business acceptance completed 12:14–12:18 UTC

- After backend list-controller fix `5f98b56e`, official fresh-context browser passed: `browser-2026-10-25T12-14-35-702Z/receipt.json`; actual explicit UI apply outcome exactly equals direct API persisted outcome. Captured governance issues, resolved/ready desktop+phone, committed run and source history. Exact served bundle matched the then-built client; no page errors.
- Independent readback passed in `readback-2026-10-25T12-14-56-792Z/receipt.json`: two source objects at revision 1, PG committed, duplicate apply stable, actual source provenance, public keyDigest absent, forged source and ordinary overwrite rejected, bad snapshot unchanged.
- `boundaries-2026-10-25T12-16-42-785Z.json`: 5 checks passed. Stale Graph and stale input yield no new source revisions or marker; native platform relation fixes object revision 1; new snapshot updates same identities to revision 2 while original provenance and relation history remain; current role revocation returns 403 and actual logout returns 401.
- `unknown-2026-10-25T12-17-37-817Z.json`: actual upstream commit bookmark confirmed, response withheld exactly once, actual HTTP unknown, original configuration restored exactly, dedicated reconciliation returns committed, independent Graph exactly one marker and two revisions attributable to that run; repeated reconcile stable.
- `pg-status-failure-2026-10-25T12-17-59-929Z.json`: only-owned workspace/run trigger causes PG status update failure after actual Graph commit; HTTP remains committed while PG remains ready. Removed only owned trigger/function; explicit reconcile repairs PG to committed.
- `cross-workspace-2026-10-25T12-18-32-420Z.json`: real new GoTrue account in new workspace cannot use original session/read original mapping; returning to original workspace rejects second cookie. Original config byte SHA256 restored to `cf1da0982db064ca475ce32bcb1040c3892a7aa6bc41388e516a1164b75738a2`.

## Final bundle attempt and unresolved native gate behavior

- Built final frontend revision `a828a9a69ac4765a30bc436e9f71f251336e6744`. Client SHA256 `e351ac378b936439bd19da91fc6ae526f897511cd679cb11277a327849b1cb40`; semantic host SHA256 `6e3db20d3eeb2d3c9de418467e6a66d4b57fcd1f0c9ba13791a3bfa31cd5b570`. Runtime source manifest `d1e19f9021b35d2f5cfa0a6e7f282f809aa86e499f230f596e5064105893b9c2` captured with WIP tool bytes separately from HEAD.
- Exact owned restart produced API PID 45432 and official workbench PID 29356; fixture remains PID 62432. No old preview restarts. Source/config hashes attached to each new process receipt.
- Final browser attempts `12-20-57-873Z` and `12-22-39-654Z` reached durable committed governance UI but semantic read failed with `ERR_EMPTY_RESPONSE`, `ERR_INCOMPLETE_CHUNKED_ENCODING`, and remote.mux 503. Both failures retained.
- To test diagnostic interference, moved expensive CIM/Docker process checks before Chromium startup; no diagnostic subprocess ran during the third attempt `browser-2026-10-25T12-27-38-962Z`. It still failed before governance list: 12:27:53 `/api/session/create` and `/metaontoos-platform/semantic-data-api/mapping/runs` returned 503; `/plugins/events` stream closed; `/api/credentials/describe` returned 503. UI displayed `工作台权限暂不可确认，请重试。 · 503 · DATA_MAPPING_UNAVAILABLE` from NativeAccountGate.
- Root confirmed full tests ended before final host build/start and did not mutate/restart these processes. New host log empty; API log only normal ready banner. All PIDs, exact arguments and listener ownership remained valid.
- Direct actual API semantic status/catalog/list remain 200 with correct state; `/auth/session` returns administrator capability. NativeAccountGate invokes `/api/auth/accounts` with a 2000 ms bound and closes tracked sockets on failures. Read-only timing receipt `gate-latency-2026-10-25T12-30-09-355Z.json`: serial accounts 898 ms/status 1731 ms/catalog 1590 ms/list 171 ms; four concurrent same-cookie calls 751–840 ms, all 200. This does **not** prove PG contention; exact gate failure cause needs product-owner instrumentation. Do not weaken authorization or attribute it solely to load without evidence.
- Final `preserve.mjs` again passed formal PG table counts/digests, old G2 plan/config equality, old API/UI 200. Guard+fixture tests still 9/9 with live fixture.

Pending: product-owner diagnosis of native gate failures; final official desktop/phone source-history screenshots and restart durability readback once fixed; controller review/serialized commit and final source binding. Earlier baseline passing screenshots must remain labeled with their original bundle, not relabeled as final client evidence.

## Authorized gate tracing 12:35–12:36 UTC

- Controller authorized diagnostic-only preload for the new owned workbench. Restarted only its exact PID/arguments to PID 35484 at 12:35:48 with fixed `NODE_OPTIONS --import` to `tools/ontology-mapping-acceptance/gate-preload.mjs`; SHA256 `24c791252ba4fbb6241d02369bdc595c085e95e911b5c0d920c2194bdaac5d6c`. Original API config bytes unchanged. No body, header or token logging, no request/result transformations.
- Trace `.local/ontology-mapping-acceptance/gate-trace-2026-10-25T12-35-48-773Z.jsonl`: 53 actual `/api/auth/accounts` requests during about 7 seconds, peak 6 in flight, all returned 200 in 42–307 ms. This proves overlapping bursts; it does not prove earlier timeout causality.
- Fresh browser `browser-2026-10-25T12-36-18-875Z/receipt.json` passed complete final-client readback with 6 screenshots, no page errors, no console errors, exact served bundle match. Mobile source-history screenshot now visibly includes original snapshot/run provenance. Normal asset request abort on navigation is recorded explicitly in network events.
- This is a **pre-gate-fix** pass: spawn source manifest account-webserver SHA256 `65c69518b7b29b398a3b8294f206c0d012b6ebd878f71ed920a3742a36e34816`; frontend owner confirmed new delegation WIP was written at 12:37:30, after this run. Keep original intermittent failures and this clean pre-fix sample distinct. Pending final product fix/refresh and final source binding.

## Final normal run — 12:42–12:43 UTC

- After frontend's minimal four-business-prefix delegation commit `af59ba8f1f51eec15655b2b4ce91517e9959f528`, rebuilt only `.local/ontology-mapping-live`, restarted only owned API/workbench, and ran **one** fresh browser acceptance without diagnostic preload or warm-up. No loop-until-pass.
- Final processes retained: fixture PID 62432, API PID 41948, official workbench PID 28712. All final process records have no diagnostic field. New runtime config SHA256 remains `cf1da0982db064ca475ce32bcb1040c3892a7aa6bc41388e516a1164b75738a2`.
- Final source manifest `ec2cc6f5c343a7fa765cab8dbe7957db8839b9a105c46064efeff466c343990e`, captured with HEAD `af59ba8f` and then-uncommitted Task 3 helper bytes. Crucial loaded account-webserver source SHA256 is `aaa7b2d4fd458c551e9d729c6ea181b42e363f85f5dc81ffb85e3ed5284f45e3`, matching the committed classification fix. Client SHA256 `e351ac378b936439bd19da91fc6ae526f897511cd679cb11277a327849b1cb40` matched the actual served `/plugins/` response.
- `browser-2026-10-25T12-42-49-759Z/receipt.json`: PASS, pageErrors=[], consoleErrors=[], 6 screenshots: governance bad snapshot; desktop/phone resolved committed run; committed receipt; desktop/phone original source history. One expected asset request cancellation on navigation is explicitly recorded. Original UI explicit apply remains evidenced by the earlier 12:14 receipt; this final browser proves that original outcome and history survive the final restarted code.
- `durable-2026-10-25T12-43-24-575Z.json`: PASS. Two source object identities and eight source revisions retained; current and revision-1 restricted-reader values hide price, public provenance hides keyDigest/raw source keys, old source run remains readable, historical mapping reconciliation succeeds even when a newer source is current, no additional Graph revisions, old bad snapshot unchanged, owned fault trigger count=0.
- `preserved-2026-10-25T12-43-39-053Z.json`: PASS. Formal postgres table counts/digests unchanged, old G2 plan bytes/effective config unchanged, old API and UI auth config both 200.
- Final focused command `node --test tools/ontology-mapping-acceptance/safety.test.mjs tools/ontology-mapping-acceptance/fixture.test.mjs`: 9 passed, 0 failed with live fixture. Controller owns full product suites; not rerun here.

Reviewable limits: actual imported input is a two-record synthetic HTTP source in the dedicated local environment. Provider/Graph/PG/host/UI are real. Native 503 failures at 12:20/12:22/12:27 remain retained and their ultimate latency cause is unknown; deterministic frontend tests established misclassification, while pre-fix tracing also passed. The final code changes business gateway classification only; it does not relax native authorization or claim general native availability repair. No cloud deployment/CI pass claimed. Bind this captured WIP manifest to the eventual Task 3/final commit by source-byte equality; do not relabel old capture HEADs.

## Commit and source binding

- Controller serialized grant used for only 19 files under `tools/ontology-mapping-acceptance/**`. Compared all 19 against 13 actual private credential values collected from new and prior G2 private plans: zero matches. Staged scope assertion and `git diff --cached --check` passed. Root's spec and verification documents were excluded.
- Commit: `8ae4a7704d81df51bbd77236224236e48d69278c` (`test(data): add guarded real source mapping acceptance`). Index confirmed empty after commit; root WIP preserved.
- Separate ignored binding receipt `.local/ontology-mapping-acceptance/source-binding-8ae4a770.json` verifies all **359** files in captured manifest `ec2cc6f5c343a7fa765cab8dbe7957db8839b9a105c46064efeff466c343990e`: 359/359 current raw SHA256 values equal the original capture; 28 Git blobs byte-identical and 331 differ only by Git CRLF/LF normalization. Every Git blob was read from exact commit `8ae4a7704d81df51bbd77236224236e48d69278c` and checked. Original browser receipt still truthfully records capture HEAD `af59ba8f`; migration review/hashes also retain their historical timestamps/content.
- No business flows were rerun after this content-identical commit. Runtime, accounts, data, original failures and diagnostic traces remain intact.

Final six screenshots (all under the exact final fresh-browser attempt):

- `.local/ontology-mapping-acceptance/browser-2026-10-25T12-42-49-759Z/governance-bad-snapshot.png`
- `.local/ontology-mapping-acceptance/browser-2026-10-25T12-42-49-759Z/desktop-recheck-durable.png`
- `.local/ontology-mapping-acceptance/browser-2026-10-25T12-42-49-759Z/phone-recheck-durable.png`
- `.local/ontology-mapping-acceptance/browser-2026-10-25T12-42-49-759Z/desktop-committed.png`
- `.local/ontology-mapping-acceptance/browser-2026-10-25T12-42-49-759Z/source-history-desktop.png`
- `.local/ontology-mapping-acceptance/browser-2026-10-25T12-42-49-759Z/source-history-phone.png`
