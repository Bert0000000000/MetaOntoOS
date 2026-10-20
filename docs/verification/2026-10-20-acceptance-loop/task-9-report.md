# Task 9 / C3 — formal reviewed application workflow

Status: DONE (implementation and local evidence complete; controller owns the final independent branch review).

Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`.
Branch: `codex/acceptance-loop-fixes`. Task base: `fa93cf5e1065ee45e90b38268140f8098b2d3397`.

## Commits and exact evidence boundary

| Commit | Change |
|---|---|
| `9edca7f2e4a5e5b190622bf6613b83276c6e9251` | Bounded durable proposal list, fresh response eligibility and strict identity-owned service/workflow |
| `e082f226348df05328cbc9358f8132fdb84dbf99` | Formal React APP, structured C1/C2 editors, registered tools, trusted navigation and browser acceptance |
| `6b4f9c244b7cebf94a88ec5a292125d02f90b347` | Decision/list consistency, pagination generation fence, business review labels and precise revision wording |
| `4b21e3b8a08c4310b5213e0070ba9f5bdc689594` | Strict dedicated-test database support in existing AI verification/migration guards and their tests |

The final real GoTrue/official client run used **6b4f9c2**. The later **4b21e3b** changes only the verification/migration guard and tests; it does not change the served application, production API application implementation or client. Final whole database regression used 4b21e3b. Subsequent documentation commits carry evidence only. [source-receipt.json](source-receipt.json) records raw source hashes, both source commits and the actual served client SHA-256 `10d1eda92be7ca15302e29f5003fd1980019603ac33d707811d81156ad06eb62`; the final local platform client matches it byte for byte.

## Implemented

- `mainPages.APP` mounts formal responsive React `AppPage`, with account-keyed services created by the existing identity factory. Service disposal cancels body decoding as well as headers/fetch. App unmount aborts its own consumers without disposing the shared service used by ontology capability inspection.
- Published object/action/flow selection → complete B3 query → durable proposal/list/detail → fixed-version business field names and before/after review → explicit human confirmation → separate explicit execute → actual immutable receipt/audit → fresh readback. No prototype iframe or browser proposal store supplies authority.
- `POST /proposals/list {limit,after?}` uses the exact current read gate, UUID ordering and at most `limit+1` gate checks, with limit 1–50. The private Agent broker keeps its exact single-UUID read allowlist; it gains no list/confirm/execute wildcard.
- Capability echoes the exact formal selection. Every view/replay recomputes conservative eligibility from the current account, trusted ingress, policy/group, expiry and actual durable lifecycle. Eligibility is excluded from immutable receipt storage. An old confirmed receipt after terminal execution cannot advertise execution authority.
- The HTTP consumer validates request/response identity, version/selection, digest, revision, targets, result changes, audit correlation, pagination and bounds. An invalid successful execute response is an unknown observation, requiring readback and the same execution key. The deterministic decision key survives page reconstruction without storing confirmation authority.
- The list consumer rereads bounded summaries after a fresh proposal revision/receipt or recovery. Refresh aborts the old pagination generation; even an abort-ignoring late page cannot append into a new list. Historical decision bodies do not overwrite current server summaries.
- Ontology draft cards explicitly remain definition-only. Inspection and APP query the actual service for one exact formal action/flow version. C1 controls expose `runtime:{kind:'exact-tuple',version:1}|null` and typed literal defaults. Leaving platform origin clears hidden defaults explicitly. C2 controls construct supported complete execution branches, replace inactive literal/parameter and sum/nonmonetary keys, and submit `execution:null` when disabled. Decimal values remain strings; enum/date/boolean/reference boundaries remain visible.
- `metaontoos_propose_action` and `metaontoos_get_proposal` join the existing B3 `metaontoos_object_query` through the actual shared chart/tool registration used by standard and personal native hosts. Preset/catalog and curated runtime imports are updated. No confirm/execute tool exists. Tools reuse verified native account bindings and the same backend; parameters contain no caller identity, arbitrary URL, SQL or JavaScript.
- Trusted proposal fragments accept only canonical UUIDs under the exact current-origin root target, preserve modified clicks and dispose listeners. Navigation only selects APP; current-account authorized GET is still required. Tool rendering supplies the service-generated minimal proposal link.
- SVG titles now contain single strings. Schema graph SSR checks for a real browser before reading `window.localStorage`; browser position persistence remains. Existing rendering tests run without the previous title/storage warnings. That file also normalizes its existing CRLF bytes while applying these small changes.
- Browser-equipped CI now invokes B1 registration, B2 recognition linking and C3 application browser scripts after Chromium installation. No remote CI result is claimed.

## Final real browser → HTTP → database acceptance

Authoritative run: [b5af9b50 report](application/b5af9b50-5e69-4a4b-907b-03b36caee2d5/report.json), **11/11 passed**, `errors=[]`, `servedClientMatches=true`, `modelCalls=0`.

- Workspace `test-application-ui-b5af9b50-5e69-4a4b-907b-03b36caee2d5`; independent browser/API ports **64128/64129**, private single-child platform build directory and isolated `DSH_HOME`/documents. Production `backend/src/main.ts`, official dsh and actual GoTrue with verified local TLS were used. The application role remained restricted.
- Four generated GoTrue accounts were created through normal account APIs. The CSV was parsed/persisted/registered through normal APIs; the formal object and supported single-step action were saved, checked and published normally. No SQL fixture inserted a success receipt or application state.
- The five exact string IDs were `001/002/003/004/005`; amounts and payment values were `120000/未付款`, `80000/未付款`, `150000/已付款`, `100000/未付款`, `100001/未付款`. Complete total **550001**. Strict `amount > 100000 AND payment = 未付款` returned **001/005**, amount **220001**, complete=true. UI and tools used server totals rather than adding page samples.
- Actual registered native `ctx.tools.execute` invoked query/propose/read under a production-verified binding, with deterministic arguments. The proposal was Agent-origin and pending, with zero state rows. This proves the registered tool/binding/backend chain; it is **not a live external-model conversation**.
- Proposal ID: `5a1d645c-27a8-448d-b815-73cbd3049a8f`. Actual proposer account `954ccaf6-00b7-4f32-b563-d0beab7152e9` / principal `author`; actual confirming/executing account `9c87dcf3-66e5-4fff-8b8d-dcbab8385b7a` / principal `confirmer`. Confirmation session evidence: `83a3f2c2-9915-400f-91b6-983839128878`.
- **Real UI clicks** confirmed and then executed separately. Proposal and human confirmation both left **zero business-state rows**. Execution changed only `001/005` to `待复核`, each revision 1; the other three projected `未复核`. Receipt ID `80ea93ea-adf8-45df-9534-9e930895af19`. Immutable proposed/confirmed/succeeded audit actors and the actual result match the receipt.
- Exact execution-key replay returned the same durable response with two state rows and no duplicate success audit. Reload and restart of **only the two owned service processes** retained the exact receipt and data. The original source rows and file hash were unchanged. Facts hash: `413bd2dd977df8ec623f04a7f36dfc399d8f2353625b072bb1b099d7d9134b23`; file hash: `de812737103e96ca74f17e060e1356945b51332a11de30df6263df7a83b952f4`.
- Outside-group human and read-only human calls were refused. Pending execute can reject 409 for lifecycle before group admission; confirmed outside-group execute was explicitly checked as 403 with no state write. Current group removal and an expired owned proposal showed disabled, truthful UI states. Expiry uses a controlled owned metadata change, not an elapsed ten-minute wait.
- A same-page switch to the real reader account cleared prior receipt/evidence; an intentionally held old-account 401 could not log out the replacement. Delayed body/disposal, stale errors and stable-key unknown recovery have additional focused consumer coverage; exact lock races, changed target conditions, revocation and failed receipts are covered by actual backend DB tests.
- Desktop, 768px, 390px and native dark palette were checked without document overflow. Final screenshots show business names from the fixed formal release, separate proposal/baseline revisions and matching list/detail statuses. Every new human account used a normal new native session; binding errors were not hidden with CSS.
- Final cleanup deleted the exact four generated provider accounts only after ID/email/nonce and preexisting-user checks, deleted its own workspace rows in FK order and stopped only tracked children. Original provider user stable-field hashes matched. Login/audit timestamps are not treated as immutable provider data; no provider audit records were deleted.

## TDD and verification

All DB-bearing suites ran serially with `NODE_ENV=test`, exact `METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_8e40a4114c`, and `METAONTOOS_ACCEPTANCE_MUTATIONS=true`. No `CI=true` or `configure-ci` was used against the local cluster.

RED → GREEN examples (commands from repository root unless stated):

1. `node --test frontend/packages/workbench/tests/application-rendering.test.mjs`: missing formal AppPage first failed; after implementation it passes and checks human review/explicit decisions plus fixed formal labels instead of draft names.
2. `node --test frontend/packages/workbench/tests/http-object-query-service.test.mjs`: malformed row/evidence response was accepted (`Missing expected rejection`); strict row, field and completeness checks now pass **2/2**, including delayed-body cancellation.
3. `node --test frontend/packages/workbench/tests/http-application-service.test.mjs`: malformed 200 execute returned `INVALID_APPLICATION_RESPONSE` rather than unknown; now **5/5**, with same-key reconciliation semantics. Other cases cover wrong proposal/selection/revision/receipt, bounds and disposed body reads.
4. `node --test frontend/packages/workbench/tests/application-workflow.test.mjs`: new-action clearing first failed (`workflow.clear is not a function`); now **5/5**, including ignored late responses, separate human confirm/execute, stale/expiry/group errors and reconstruction-stable keys.
5. `npm run test:application-browser --prefix backend`: new same-page confirmation/list assertion failed after 3 seconds while detail was confirmed and list pending. After the list generation fix **1/1 passed**, asserting confirm and unknown-result recovery synchronize actual React detail/list through real production handlers and DB. Its provider/native connection layers are synthetic and explicitly supplementary to the real run above.
6. `node --test frontend/packages/workbench/tests/application-list.test.mjs`: absent consumer first failed; **1/1 passed** and an old delayed page cannot append after refresh even if the test transport ignores abort.
7. Runtime editor branch and registered tool/navigation tests first failed with the absent implementation modules. Editor branch clearing passes **1/1**; registered binding/strict navigation tools pass **2/2**.
8. Initial full `test:db`: **114 total, 109 pass, 5 pre-connection guard rejections**. These were an environment-contract gap, not false business failures. Dedicated-profile guard regression with the corrected fixture gave **3 pass/1 fail** on the old guard; then **4/4** on the new guard. The migration executor's separate fixed database checks also refused before DDL; its real cases reproduced those rejections before the executor fix. Invalid-path tests now construct `URL.pathname` rather than a no-op replacement on nonce databases.

Final command/results:

| Check | Result |
|---|---|
| `npm test --prefix backend` | **256/256**, zero skipped, 122.627s, before the verification guard delta; its subsequent six focused checks and complete DB regression are below |
| Final `npm run test:db --prefix backend` | **122/122**, zero skipped, 74.834s, at 4b21e3b |
| Affected three AI DB files, `tsx --test --test-concurrency=1 tests/ai-employee-repository.test.ts tests/ai-migration.test.mjs tests/ai-runs-repository.test.ts` | **13/13**, including all original migration stateful subcases |
| Guard + migration-plan/target tests | **6/6**, environment restored in `finally`; rejection happens before connection |
| Whole source command in [checks.json](checks.json) | **1230 total, 1229 pass, 1 existing Windows skip**, zero fail; before final list/guard deltas |
| Final affected frontend consumers/rendering/service tests after list fix | **14/14**; the later guard changes have the focused six checks and full DB regression above |
| `python -m pytest engines/reverse-ontology/tests -q` | **170 pass + 6 subtests** |
| `python -m unittest discover -s infra/tencent/tests -p test_*.py -v` | **37 total, 27 pass, 10 existing Windows skips** |
| Git bash `-n` for both Tencent shell scripts | Pass |
| Backend, workbench, integration and website typechecks; website/standard/platform builds | Pass |
| `npm run check:engine --prefix backend` | Local fixture pass, zero model/database calls |
| `git diff --check` / staged check | Pass; ordinary LF/CRLF checkout notices only |

The first whole source run had stale curation fixtures and recognition-client mocks missing the newly created service/disposer. The approved runtime input list and isolated mocks were corrected; the related **12/12** passed, then the whole source command produced the 1230 result above. No test was skipped to conceal those failures. The previous SVG/localStorage warnings were resolved at their source, not suppressed.

## Dedicated database and preservation

The receipt-owned DB existed when this implementer resumed the preserved WIP. Its ownership comment, both private config paths and schema readiness were verified before use; it was never recreated. Existing role/password/strict 56422 production configuration guards were retained. Actual runtime used random private API/vault secrets, no external recognition bridge and a private runtime directory.

The controller approved a strict test-only profile in the existing AI helper and migrator: actual `NODE_ENV=test` plus a valid exact `metaontoos_personal_ai_<10hex>` name selects the **single** expected DB. In that mode even both `/postgres` URLs are rejected. Missing/invalid/non-test mode retains ordinary `/postgres`; mixed nonces, wrong ports/roles, remote admin host, query and fragment remain rejected. The migrator verifies saved versus independently supplied URL, actual current database/user, current workspace and atomic DDL as before; no caller argument can choose an arbitrary expected name. Production `readConfig` and CLI `captureStatus` were not weakened.

After all checks, owned DB activity was **[]**. The guarded helper restored both original private files by realpath and exact byte hash, output `{restored:true,exactBytes:true}`, then dropped only the comment/receipt-matched DB **without FORCE**. [database-cleanup.json](database-cleanup.json) records both original configuration hashes and 18 prepared migrations; private configurations and `.bak` contents are excluded.

Controller independently verified the restored files/paths and original `/postgres` target, both shared workspaces with `changedTables=[]`, unchanged original Auth/storage, zero new application/state rows in original targets, and identical shared listener PID/start-time fields. Final evidence: [preservation-after](reports/preservation-after.json), [local preservation-after](reports/preservation-local-after.json), [services before](reports/shared-services-before-c3.json), [services after](reports/shared-services-after-c3.json). A temporary PowerShell JSON date-text comparison false result was corrected with field/UTC comparisons; it was not a service fault and triggered no restart.

The controller additionally verified actual `pg_database` absence, unchanged non-superuser/non-createdb/non-createrole/non-bypassrls role flags and a successful restored restricted-role connection to the original database: [final resource check](reports/task-9-final-resource-check.json).

## Self-review and limits

Self-review checked source/consumer correlation; fresh eligibility versus immutable history; bounded list and generation cancellation; formal schema labels; explicit human decisions; stable execution recovery; same-session/body cancellation; typed branch replacement/null clearing; Agent authority confinement; actual DB/audit provenance; exact config restoration and owned-only cleanup. Final product/client hashes remain unchanged after the separate verification guard fix.

The registered-tool real run is deterministic native invocation, not a live external LLM conversation. The additional React fault-injection harness has a synthetic identity provider/native connection and is labeled accordingly. Unsupported external/script/multistep providers and incompatible state migrations remain unavailable by design. No remote CI, push, deployment or shared-service restart is part of this evidence. The controller retains independent final review ownership; this implementer spawned no reviewer/subagent and did not delete SDD scratch.

Sanitized task/review reports, original preflight ledger, decisions/costs, preservation receipts and screenshots are retained in this normal repository directory before any controller scratch cleanup.

## Review round 1 — terminal presentation and untrusted execution observation

Review base: `73d395928ff74b11a093371c376b9d2d8c4b8982`; archived review: [Task 9 initial gate](reports/task-9-review.md). Both P2 findings were reproduced and fixed. Code commits: `4f30dcea6806bb3b51f9d5d2782b2654d7272fc2` (preserve terminal receipt status after proposal/confirmation TTL) and `341a5e055d062c7b0881a72b7f30c78a35a5d633` (successful wrong/missing response type remains unknown, plus the unknown/in-flight expiry combination).

Expiry presentation now applies only to actionable pending/confirmed snapshots when no operation is in flight or unknown. Succeeded/failed retain their actual receipt and audit after TTL. An old confirmed snapshot in an unknown/in-flight execution cannot suggest a new proposal; it keeps the readback/wait instruction and disabled decisions. Stored TTL, result and audit data are unchanged.

Only the successful non-JSON response-type branch for execute now converts to APPLICATION_COMMIT_UNKNOWN. The workflow keeps the displayed decision, blocks retry until a fresh read, then reuses the exact original decision/key if the authoritative read still permits execution. Known JSON 403 remains APPLICATION_CONFIRM_GROUP_REQUIRED; discarded identity remains AbortError. Invalid JSON, oversized body and invalid UTF-8 still classify as unknown.

TDD commands/output (repository root):

- RED: `node --test frontend/packages/workbench/tests/application-rendering.test.mjs`: **7 total, 4 pass, 3 fail** (the two terminal child cases plus parent). Actual label was “已过期，需重新发起提案” for succeeded and failed; expected their committed terminal labels. GREEN after first fix: **7/7**.
- Combination RED, same rendering command: **10 total, 7 pass, 3 fail** (unknown/in-flight child cases plus parent), because an expired confirmed snapshot still offered reproposal.
- HTTP/workflow RED: `node --test frontend/packages/workbench/tests/http-application-service.test.mjs frontend/packages/workbench/tests/application-workflow.test.mjs`: **22 total, 16 pass, 6 fail** (wrong/missing type child cases and their two parents). Actual was INVALID_APPLICATION_RESPONSE / workflow unknown=false rather than APPLICATION_COMMIT_UNKNOWN / unknown=true.
- Final GREEN: `node --test frontend/packages/workbench/tests/application-rendering.test.mjs frontend/packages/workbench/tests/http-application-service.test.mjs frontend/packages/workbench/tests/application-workflow.test.mjs`: **32/32**, zero failure/skipped, 217.580 ms, no warnings. Includes valid receipt controls, pending/confirmed proposal/confirmation expiry, succeeded and failed after expiry, unknown and in-flight after expiry, missing/wrong response type, actual HTTP service-to-workflow readback/same-key recovery, body-corruption controls, JSON 403 and disposal abort.
- `npm run typecheck --prefix frontend/packages/workbench` and `npm run typecheck --prefix integrations/dsh-workbench`: exit **0**.
- Integration-directory build: `METAONTOOS_PLATFORM_DIR=.local/c3-review-fix-1 node scripts/build.mjs --platform --client-only`: exit **0**, existing prototype snapshot `a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25` (545 files) verified. New client SHA-256 **`fe9c9b1ee622fb20132e0b2bd17d8470df9d682aa33cee2b77edb327aae034d3`**.

Self-review checked that the expiry predicate cannot override an actual terminal result, uncertainty cannot invite reproposal, successful observation validation alone changes classification, and authoritative rejections/identity aborts stay distinct. Changed product/test hashes and the new build artifact are appended under reviewedUiDeltas in [source-receipt.json](source-receipt.json); no historical source/client hash was replaced.

**Evidence boundary:** this delta has focused tests, typechecks and a **build-only** new client. The real11 chain remains historical source **6b4f9c2**, served client **10d1eda92be7ca15302e29f5003fd1980019603ac33d707811d81156ad06eb62**. Backend evidence remains the prior **256** source-suite result and final **122** DB checks at guard commit **4b21e3b**. No DB was created/accessed, no restored private config was changed, no backend/full-source suite or real11 run was repeated for these UI/client fixes. Controller scoped re-review and whole-branch gates remain separate.
