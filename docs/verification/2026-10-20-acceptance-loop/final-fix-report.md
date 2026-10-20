# Final integrated fix wave

Base: `2d4cdb3b5f339dca1f6cc742f4ed15f7fb818d4b`.
Product/test commit: `f143cdc676770d0e353c1ee9d95d1ab8740bf0e1` — `fix(application): align private tools and merged state receipts`.
Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`, branch `codex/acceptance-loop-fixes`.
Status: **DONE_WITH_CONCERNS** — both reviewed defects fixed and current real acceptance passes; one earlier unclassified transient and policy-blocked removal of isolated ignored runtime directories are disclosed below.

## Findings and changes

P1: the actual personal host now supplies the server-owned `applicationTransport:'personal-broker'` configuration. Application tool registration snapshots one of two supported adapters, rejecting unknown configuration values before registering. The ordinary direct-backend adapter still supplies fixed `agent` ingress; the private adapter supplies none. The production broker is unchanged and remains the sole source of Agent ingress and account-match metadata upstream. No transport/channel/identity tool parameter, confirm/execute tool, wildcard route, or human override was added.

P2: successful receipts retain exact target count, identity uniqueness, target-to-change identity/revision correlation, status, result and error checks. Every frozen assignment must be an own property of the returned full state with exactly the frozen primitive value. Retained fields independently pass the existing nonempty key ≤4000 and boolean/string ≤4000 contract, plus an explicit serialized UTF-8 map bound of 2 MiB; both HTTP/native consumers also retain their outer response bounds. The existing broader response-key bound was preserved because C1 CAS identifies fields by formal-property lookup, without C2's assignment-ID regex/160 limit. No new smaller state schema cap was imposed. C1 merge behavior, source facts, repository receipts and audits were not changed.

## RED → GREEN and test scope

Commands below ran at repository root except the backend commands explicitly marked. Logs are retained in `reports/final-fix-*.log`.

1. `node --test integrations/dsh-workbench/test/application-personal-chain.test.mjs frontend/packages/workbench/tests/application-merged-state.test.mjs`
   - RED: **3 total, 1 pass, 2 fail**. Complete persisted state failed `INVALID_APPLICATION_RESPONSE`; the actual curated host's registered tool reached the actual HTTP broker and failed **403 `PERSONAL_RUNTIME_UNAVAILABLE`**. An earlier test-harness URL-to-CommonJS require error was corrected. This early pure-chain fixture also omitted the personal host's public-origin environment; that omission was corrected before the decisive real-backend RED below, so this pure 403 alone is not used to distinguish ingress-header denial from origin denial.
   - GREEN: **3/3**, zero skipped. The private package was actually curated, its host callsite executed, its actual chart/application registration used, and real socket requests traversed the unchanged production broker. Upstream asserts agent/account-match/private backend token/live account cookie; incoming runtime request has no ingress assertion. Forged human/agent ingress, identity/channel headers, payload identities, caller transport, and confirm/execute paths remain refused. Unrelated startup services and binding discovery are explicit fixtures.
2. Backend, strict owned test environment: `node --import tsx --test --test-concurrency=1 tests/application-merged-state.test.ts`
   - RED: **3 total, 0 pass, 3 fail** (two failing child cases plus parent). The first full write succeeded; the second real committed partial write became **`APPLICATION_COMMIT_UNKNOWN`** in the actual HTTP service. The personal tool path separately failed **403 `PERSONAL_RUNTIME_UNAVAILABLE`**. An initial SQL diagnostic assertion selected a nonexistent audit `event` column; it was corrected to the real `record` column before this meaningful RED capture.
   - GREEN after product fix: **3/3**. Final backend command also includes `tests/application-domain.test.ts`: **7/7**, zero skipped, 4.452 seconds.
   - The producer chain uses the actual restricted-role database, parsed/persisted five-row CSV, formal object publication, Shared policy/group, production application API, C1 CAS, immutable receipt/audit and HTTP human proxy. First action assigns both `review` and `note`; second changes `review` only. Both 001/005 progress revision 1→2 and retain the first action's note. Each execution-key replay returns the same response, with unchanged revisions/audit IDs. HTTP read and registered direct/private tool reads accept the durable result; production broker propose/read reaches the actual backend. Source row hash stays identical; total remains 550001.
   - Identity-provider and native runtime binding discovery in this two-field regression are fixtures. Broker live session verification uses the production account API. This is not a real external model conversation or a personal Docker container run.
3. Focused consumer/runtime command:

   ```text
   node --test --test-concurrency=1 frontend/packages/workbench/tests/application-merged-state.test.mjs frontend/packages/workbench/tests/http-application-service.test.mjs frontend/packages/workbench/tests/application-workflow.test.mjs frontend/packages/workbench/tests/application-rendering.test.mjs frontend/packages/workbench/tests/application-list.test.mjs integrations/dsh-workbench/test/application-tools.test.mjs integrations/dsh-workbench/test/application-api.test.mjs integrations/dsh-workbench/test/application-personal-chain.test.mjs integrations/dsh-workbench/test/personal-runtime-broker.test.mjs integrations/dsh-workbench/test/build-reproducibility.test.mjs
   ```

   **97/97**, zero failed/skipped, 3.051 seconds. Wrong/missing assignment, wrong identity/revision, duplicate target, success-with-error, invalid retained null/number/object/array/string/key bounds, oversized retained map, and malformed audit state reject. Valid existing key/value maximums pass. Existing terminal TTL, unknown/in-flight expiry, authoritative JSON 403, AbortError, stable same-key recovery, list generation, ordinary fixed Agent ingress and revoked broker capability checks remain green.
4. `npm run typecheck --prefix backend`, `npm run typecheck --prefix frontend/packages/workbench`, `npm run typecheck --prefix integrations/dsh-workbench`: **exit 0**. The first backend typecheck found undeclared JS-module imports and union-header inference in the new test; the test now loads actual JS entrypoints by URL and explicitly types header maps, with no production weakening or diagnostic suppression.
5. `git diff --check` and staged check: **exit 0**; only normal Windows LF/CRLF notices.

The unchanged historical full suites were not repeated: backend source 256/256, final DB 122/122 at 4b21e3b, full source 1229 pass/1 existing Windows skip, Python 170 plus 6 subtests and Tencent 27 pass/10 existing Windows skips remain historical evidence. This wave's new DB regression is wired into `backend/package.json` `test:db`.

## Current frozen-source real browser proof

**11/11 PASS** at frozen product source **f143cdc**, run [c19f3b05](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/report.json). The existing `backend/scripts/verify-application-browser.mjs` was used with a fresh owner receipt; no verifier/query/permission/timeouts were changed.

Command:

```text
NODE_ENV=test
METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_ba89b3332a
METAONTOOS_ACCEPTANCE_MUTATIONS=true
METAONTOOS_APPLICATION_DATABASE_RECEIPT=<worktree>/.superpowers/sdd/2026-10-20-acceptance-loop/final-fix-owned-db.json
NODE_OPTIONS=--require <worktree>/.superpowers/sdd/2026-10-20-acceptance-loop/final-fix-network-diagnostic.cjs
node backend/scripts/verify-application-browser.mjs
```

The first attempt used the same command without NODE_OPTIONS. Actual GoTrue config came from `development.json.runtimeRoot/backend-config.json`, with verified local TLS `https://127.0.0.1:56421`. Both runs built the same exact new client SHA-256 **`743fac1b3d45790dff9e7bb2a099c5907cf349e96809e9a2c7d74b90b635050b`**. The passing run explicitly verifies the served client matches. The build uses only its fresh single-child `.local/app-acceptance-c19f3b05-d0e3-4dce-a89e-4b22d92c223c` and isolated DSH_HOME/documents; the approved prototype snapshot remains `a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25` (545 files).

The passing run verifies all five persisted rows sum to **550001**, strict amount>100000 and unpaid selects **001/005**, total **220001**, and proposal/confirmation leave zero business-state rows. Actual human UI execute persists only those two at revision 1, with immutable proposed/confirmed/succeeded audit. Same-key replay, reload and restart of only its tracked API/workbench processes preserve the receipt and source facts. Desktop/768/390/dark, current revoked-group/expiry behavior and replacement-account/late-old-401 behavior pass; `errors=[]`, `modelCalls=0`. Four generated provider accounts and the owned workspace are cleaned, preexisting provider users match. Desktop and 390px screenshots were visually inspected.

New own browser/API ports were 54200/54201; owned service restart PIDs were API 7208→64076 and workbench 50248→10536. These processes were stopped in the script's finally path and the four ports across both attempts (51576/51577/54200/54201) were independently observed to have no listeners afterward. The native proof remains actual registered `ctx.tools.execute` with verified binding and deterministic arguments, not a live external-model conversation or personal Docker application session.

The first attempt `44bac056-293f-4496-a3c8-c426e57379c5` completed three checks, then timed out awaiting the all-row query. Its screenshot showed the ontology host's generic service-unavailable message and native reconnecting indicator. The exact displayed message corresponds to the existing ontology proxy catch branch (503); the first run did not capture network responses or the underlying exception, so an upstream connection failure versus post-upstream JSON/admission exception is **not established**. No pageerrors were reported. Four generated accounts and the own workspace were cleaned and preexisting provider users preserved. The failed report/screenshot is retained rather than represented as a pass.

A second run used the identical frozen source plus an ignored observation-only preload wrapping fetch without changing arguments, response, errors, retry or timeout. It logs only query pathname/status/elapsed time/error name/code and process exits; no full URLs, bodies, credentials or tokens. The original workbench PID50248 logged five `/api/ontology/objects/query` upstream **200** responses in **163,177,165,424,178ms**, and all 11 checks passed. No upstream query exception or spontaneous service exit was observed in that run; only the requested owned restart/cleanup occurred. The first attempt did not record sufficient child exit/error evidence to determine its original cause. A successful same-source retry does **not** establish a fix for the original native transport symptom; no unrelated product fix was introduced.

The historical real11 baseline `6b4f9c2` / client `10d1eda9…`, and the previous 32-check **build-only** client `fe9c9b1e…`, remain untouched in `source-receipt.json`. This run is appended as separate current evidence with changed-file hashes and an explicit observation-preload scope.

## Database ownership and cleanup

Only new DB `metaontoos_personal_ai_ba89b3332a` was created, using new scratch helper/receipt/backup prefix `final-fix-*`. The old dropped DB and `task-9-*` receipts/backups were not reused or overwritten. Root was notified before exclusive private-config switching.

The helper verified current Supabase Docker project/workdir/loopback 56422 target, exact saved/current admin URL, absent generated DB name and restricted application-role flags. It read the actual configure-ci migration list, required exactly 18 unique ordered SQL files, audited against global role/user/database/system DDL, dblink/termination/connect statements, then executed only those schema migrations in the new database. Existing role/password were reused unchanged; configure-ci/CI spoof/reset/shared restarts were not used. Both worktree private configuration realpaths and original byte hashes were recorded, with exclusive new backups. The switched runtime config contains only fresh private test credentials, selected test database, test workspace/operator/port/origin and no external bridge.

All DB-bearing commands set `NODE_ENV=test`, exact `METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_ba89b3332a`, and `METAONTOOS_ACCEPTANCE_MUTATIONS=true`. No test ran against protected `/postgres`.

After browser and test connections closed, the helper returned **`{"restored":true,"exactBytes":true}`**, verifying both realpaths and original byte hashes, then **`{"dropped":true,"ownedName":"metaontoos_personal_ai_ba89b3332a"}`**. Database drop required the exact ownership comment and zero connections and used no FORCE. Exclusive config phase was explicitly released to root before any independent verification. Sanitized new receipt: [final-fix-database-cleanup.json](final-fix-database-cleanup.json). Old cleanup receipt is unchanged.

Root then independently verified at 13:15Z: both protected workspaces `changedTables=[]`, Auth/storage unchanged, zero new object-state/application rows, original shared 3103 PID47132/3104 PID19352 and start times unchanged; both original config bytes/realpaths restored to `/postgres`; new DB actually absent; restricted role flags and original restricted-role connection unchanged/working. These controller results are retained separately as `reports/final-wave-preservation-after.json`, `reports/final-wave-preservation-local-after.json`, `reports/final-wave-shared-services-after.json`, and `reports/final-wave-resource-check.json`.

**Local artifact cleanup limitation:** the script deleted both own private `api.json` and `runtime.json` files and stopped tracked children. I attempted to additionally delete only the two generated runs' isolated `home`/`documents` directories. Automatic approval review rejected a guarded batch recursive removal and then the narrower four verified literal absolute paths; it provided only **“blocked by policy”**, no specific reason. The directories were verified ordinary directories (no reparse/link), inside the owned worktree. I stopped after those rejections and did not use another deletion mechanism. Those four ignored directories therefore remain; the owned runtime cleanup receipt records them as retained, not removed. Build/client/log artifacts are intentionally retained for source proof. No user permission or shared-resource changes were inferred from the failure.

## Self-review and limits

Self-review covered both producer/consumer boundaries, fixed direct/private adapter selection, exact own-key assignments and independently validated retained state, all existing correlation checks, same-key revision/audit stability, source hash preservation, source-to-build attribution and test-profile ownership. Source diff contains only three product files, focused tests/helper and DB test registration. No broker, C1 writer, auth guard, migration, external provider, multistep runtime or state schema migration behavior changed.

No subagent or reviewer was spawned; no push/deploy/primary checkout edits/shared service restart occurred. The initial real-browser transient is explicitly disclosed and does not justify an unrelated product change without evidence. Root owns the single scoped re-review after this handoff.
