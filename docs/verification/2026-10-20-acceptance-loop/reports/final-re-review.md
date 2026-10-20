# Final scoped re-review

Date: 2026-10-20. Base: `2d4cdb3b5f339dca1f6cc742f4ed15f7fb818d4b`. Reviewed HEAD: `7848a7aadfe37fab426ffd2ec6cd759760c863d0`. Product/test freeze: `f143cdc676770d0e353c1ee9d95d1ab8740bf0e1`.

**P1: ADDRESSED. P2: ADDRESSED. Ready for LOCAL delivery: YES, with the evidence limitations below retained.** No new Critical, Important or Minor issue requiring a change was identified in this fix diff. This is the single scoped re-review of the two findings, not a second whole-branch audit or a cloud-release approval.

## Scope and method

Read `final-review-brief.md` first, then `final-review.md`, `final-fix-report.md`, and the supplied `review-2d4cdb3b..7848a7aa.diff` packet in bounded sections. Used the requesting-code-review reviewer criteria. Examined the changed product/test files and only the unchanged integration code needed to understand these two contracts: host registration, production broker ingress, C1 merged-state producer and HTTP response bounds. Checked Rulings 24–25 against the implemented changes.

Verified HEAD and initially clean Git status. The freeze-to-HEAD diff contains only retained documentation/evidence. All nine `finalIntegrationFixes.changedFileSha256` entries match current files, and all four current browser report source hashes match. The retained passing client artifact hashes to `743fac1b3d45790dff9e7bb2a099c5907cf349e96809e9a2c7d74b90b635050b`, matching the current receipt and both attempts. `git diff --check` over the review range passed.

No tests, package scripts, no-I/O microchecks, listeners, browser sessions, database access, configuration changes, service actions, source/index/HEAD changes, push or deployment were performed. Saved commands and results were inspected rather than rerun. Only this scratch report was written.

## Finding 1 — personal application tools and broker ingress

**ADDRESSED.**

- `integrations/dsh-workbench/personal-runtime/host.mjs:22` now supplies the fixed server configuration `applicationTransport:'personal-broker'`. The actual call at `:43` passes this configuration and `publicOrigin` through chart registration; `integrations/dsh-workbench/src/metaontoos-chart-host.mjs:46` forwards them to application registration.
- `integrations/dsh-workbench/src/metaontoos-application-host.mjs:12` snapshots the adapter, defaults the ordinary host to `direct-backend`, and rejects unsupported adapter values before tool registration. At `:14` the direct adapter supplies fixed Agent ingress while the personal adapter supplies none; the actual request uses that choice at `:25`.
- The adapter is not a tool argument. Only create/read tools are registered at `:15`, with strict request validation at `:21`, repeated binding checks at `:22`, bounded JSON at `:27`, and rejection of Agent responses carrying human eligibility at `:29`.
- The production broker is unchanged: `integrations/dsh-workbench/src/personal-runtime-broker.mjs:105` checks the configured trusted origin; `:108` rejects caller ingress/identity/channel assertions; `:110` restricts routes; `:125` validates application bodies; `:134` rechecks the grant; and `:136` supplies server-owned Agent ingress, live cookie, backend token and verified account match upstream. The fix therefore resolves the producer/receiver mismatch without transferring ingress authority to the private runtime.

The new regression covers the integration that was previously missing. `integrations/dsh-workbench/test/application-personal-chain.test.mjs:17` explicitly installs the matching public origin. At `:21` it curates the actual private package; the helper at `test/helpers/personal-application-tools.mjs:6` evaluates the actual host callsite and uses actual chart/application registration, while stubbing unrelated startup and binding discovery. Actual registered propose/read calls cross real HTTP into the unchanged broker at test `:24`. Assertions at `:26` verify no incoming ingress header and the exact upstream Agent/account/cookie/backend-token assertions. Tests at `:30` reject forged human/agent ingress, identity/channel headers, confirm/execute routes and caller transport/identity fields. Unsupported server adapter values are covered by `test/application-tools.test.mjs:26`.

The stronger actual-backend chain is in `backend/tests/application-merged-state.test.ts:59`: production broker session resolution is used, the correct configured public origin is explicitly set at `:61`, and actual registered private tools reach the application API at `:88`. It verifies Agent proposer identity, pending read, durable succeeded read, direct-backend compatibility, denied forged headers and confirm/execute routes, and unchanged audit after denials at `:89`–`:104`.

Saved RED evidence contains `PERSONAL_RUNTIME_UNAVAILABLE`/403 from this backend chain; saved GREEN contains its passing child test. The earlier pure-chain RED omitted public-origin setup, as the report discloses, so that early 403 is not treated as an independently isolated proof of ingress rejection.

## Finding 2 — C1 full merged state and application result validation

**ADDRESSED.**

- `frontend/packages/workbench/src/contracts/application-response.mjs:14` requires every frozen assignment to be an own key of the returned state with the exact primitive value. `:49` uses this assignment check while retaining exact result/target count, target business identity and `target.revision + 1` correlation.
- Full result values are still validated at `:21`. The common value-map validator at `:10` preserves nonempty keys up to 4000 characters and boolean/string values up to 4000 characters, adding a serialized UTF-8 bound of 2 MiB at `:11`. Retained fields cannot bypass these rules. It does not accidentally impose the narrower C2 assignment-ID syntax on retained C1 fields.
- Target and change identities remain independently unique at `:44` and `:21`. Status/revision/confirmation/result requirements remain at `:46`–`:49`, and existing audit shape, digest, error and result checks remain at `:50`–`:51`. Exact response/request correlation remains at `:53`–`:57`.
- C1 has not been modified. `backend/src/data/object-state.ts:150` merges stored platform values with requested assignments and `:156` returns that complete persisted state. This change makes the consumer accept the actual supported producer contract; it does not project away retained state or alter persisted receipts/audits.

The backend regression creates and publishes an object with two platform fields and two actions at `backend/tests/application-merged-state.test.ts:47`. The first writes both fields; the second writes only `review`. Through the actual application API/C1 writer and HTTP service, `:66` verifies full then partial execution, exact selected 001/005 targets, amount 220001, retained note and revisions 1 then 2, actual database readback, same-key replay, fresh reads and stable immutable audit. At `:93` and `:96`, actual private/direct tools read the durable merged result. At `:105`, the source-row hash remains unchanged; the fresh query still totals 550001 and shows the retained note on only the two updated rows.

The focused consumer test at `frontend/packages/workbench/tests/application-merged-state.test.mjs:12` accepts complete merged state through validation and HTTP execute/read, including the existing maximum key/value lengths. Its negative controls at `:21` reject wrong/missing assignment, wrong identity, wrong revision, duplicate change, success with error, invalid retained null/number/object/array/string/key values, oversized retained map and malformed audit state. Thus accepting retained fields does not remove the assignment, correlation or bounded-state checks.

Saved backend RED shows the actual HTTP consumer reporting `APPLICATION_COMMIT_UNKNOWN` for the partial-write chain. Saved GREEN shows both sequential producer and broker-tool cases passing. This directly exercises the original committed-success reconciliation failure, beyond a hand-built successful DTO.

## Evidence and quality assessment

The saved commands in `final-fix-report.md` match the test files and named outputs inspected:

- `final-fix-green-pure.log`: 3/3, no failures or skips. Despite its filename, this command includes a real HTTP broker fixture and package curation; it is not a no-I/O test.
- `final-fix-green-db.log`: 7/7, no failures or skips, combining four application domain tests with the new parent/two-child real database integration test. The regression is registered in `backend/package.json` `test:db`.
- `final-fix-green-focused.log`: 97/97, no failures or skips, covering the new paths plus existing HTTP/workflow/render/list/tool/broker/build-reproducibility cases listed by the command. Both new test names appear in this log.
- All three retained typecheck logs show their expected typecheck commands and no diagnostics; the fix report records exit 0. These are saved execution records, not fresh typecheck executions by this reviewer.

The product fix is confined to three files. Broker admission, C1 transactions, application repository persistence, auth guards and migrations are unchanged. The adapter choice is small and explicit; the receipt change accurately separates assignment equality from full-state validation. Tests exercise actual producers/consumers, with fixture boundaries disclosed. No additional fix wave is requested.

The current retained real-browser report `application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/report.json` records **11 checks, zero errors, zero model calls**, real local GoTrue, actual API and official workbench. Its exact frozen source/client attribution is verified above, and `servedClientMatches` is true. It records deterministic actual registered `ctx.tools.execute`, verified native binding, 550001 total, strict filtered 001/005 total 220001, separate confirmation/execution, same-key/reload/owned-restart persistence, responsive widths, revoked-group/expiry behavior and replacement-account stale-response protection.

This current browser run and the separate two-field broker/API regression establish different facts. The latter uses explicit identity-provider and native binding-discovery fixtures; neither proves a personal Docker application session or an external LLM conversation. The historical real11 at `6b4f9c2`/client `10d1eda9…`, earlier build-only `fe9c9b1e…`, and historical larger suites retain their original scope; they are not recast as all suites rerun at the final documentation HEAD. Historical Windows skips remain disclosed, not new failures or current fresh passes.

## Retained limitations and resource protection

The same-source first attempt `44bac056-293f-4496-a3c8-c426e57379c5` passed three checks then timed out awaiting the all-row query, with service-unavailable/native-reconnecting observations. Its failure report and log remain separate. The second attempt used the identical client/source plus the ignored observation preload retained as `reports/final-fix-network-diagnostic.cjs`. Inspection confirms it calls the original fetch with unchanged input/options, returns its response, rethrows its errors, and logs pathname/status/timing/error metadata and process exits without changing retries/timeouts. Its five query responses were 200. This is useful observation of the passing attempt, not first-failure diagnosis or proof of an unrelated transport fix.

Read the retained new cleanup receipt and controller `final-wave-*` receipts. They record exact original configuration bytes/realpaths restored, owned database absent, restricted application role and original connection preserved, protected workspaces with `changedTables=[]`, Auth/storage unchanged, zero new protected business-state/application rows, and shared 3103 PID 47132 / 3104 PID 19352 with original start times preserved. These are controller/cleanup observations; no fresh database or process checks were made by this reviewer.

The cleanup disclosure is accurate and must travel with delivery: automatic approval rejected recursive deletion of the four generated isolated home/documents directories with only **“blocked by policy”**. No bypass was attempted; the four ignored directories remain. Their retained presence is not described as successful directory cleanup. Generated accounts/workspaces, owned listener cleanup, absent private API/runtime config files and intentionally retained build artifacts are separately recorded in `final-fix-owned-runtime-cleanup.json`.

## Final verdict

**Spec compliance: PASS for both scoped remediation requirements and Rulings 24–25.**

**Code quality: PASS within the reviewed diff; no new actionable breakage found.**

**Ready for LOCAL delivery: YES.** Retain the unclassified first-attempt transient, fixture/model/container limits, historical evidence boundaries and policy-blocked directory cleanup disclosure. This verdict does not claim deployment, cloud acceptance, external-model execution or diagnosis/fix of the earlier reconnect symptom.
