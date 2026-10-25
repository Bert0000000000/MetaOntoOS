# Task 3 spec and quality review

Verdict: **Approved**. Critical: 0. Important: 0. Minor: 1 (non-blocking).

Reviewed base `af59ba8f1f51eec15655b2b4ce91517e9959f528` to head `8ae4a7704d81df51bbd77236224236e48d69278c`. Read the complete supplied 82,327-byte review package in bounded passes: all 19 added tool files, 342 added source lines. Read Task 3 brief, plan global constraints/Task 3, complete design spec, full append history of task3-report.md, and progress rulings. No regenerated diff, source/index/HEAD changes, suite reruns, browser actions, account changes, DDL, configuration changes, or process restarts. The only review write is this report.

## Spec compliance

- Scope complies: tools only; fixed dedicated PG database `metaontoos_personal_ai_146ddc8ebf`, new `g3_mapping_726216f45f` workspace/namespace, new synthetic HTTP source on 56658 and API/UI on 56657/56656. No product patch or production/deployment claim is hidden in this commit.
- `environment.mjs:16-18,32-38` and `safety.mjs:13-32` bind target, application-role restrictions, actual container identities, exact private file bytes, migration name/content and reviewed helper/guard hashes. Only the inspected 0017 SQL is admitted by migrate and wrapped in BEGIN/COMMIT. The historical migration review has the original pre-DDL helper hashes; changed fault-capability helpers correctly invalidate that old authorization. This review did not rerun migration or imply those historical hashes match current helpers.
- `runtime.mjs:22,28-29` records newly spawned processes immediately and uses exact executable/PID/arguments before stopping them; API mutations use assertRunning and listener ownership. Read-only current verification passed loadEnvironment and assertRunning for fixture 62432, backend 41948, and workbench 28712. Backend/workbench records bind config `cf1da098...`, manifest `ec2cc6f5...`, and capture HEAD af59; neither has a diagnostic preload field.
- Old G2 plan bytes and effective config were independently compared and remain equal. CIM and TCP readback independently confirmed the old backend PID 3100 and workbench PID 67908 still own loopback 56654/56653, with original 10:57 UTC creation times and expected command lines. The final preservation receipt records all 41 formal table counts/digests unchanged; this review inspected that receipt rather than rerunning full database snapshots.
- `faults.mjs:13-21` uses an in-memory capability tied to an actual live loopback HTTP server, verified fixed Neo4j upstream, exact allowed config replacement and byte restoration. It forwards only the fixed query/transaction protocol, ties response loss to the selected operation's transaction, and destroys the downstream response only after the upstream commit returns a successful bookmark. No generic external transport override is exposed.
- `faults.mjs:23-29` installs an owned suffix-named trigger only in the guarded test database. The trigger raises only for the exact workspace, UUID run and committed status. Cleanup removes only that trigger/function; final durability evidence reports zero owned trigger. The Graph marker and HTTP committed outcome survive the deliberately failing PG status update and explicit reconcile repairs PG.
- `gate-preload.mjs:7-18` restricts output to the ignored local trace directory and fixed local account-check path. It records only timing/status/error name/in-flight metadata, forwards original fetch arguments and response, and records no headers, body, cookie or token. Inspected actual trace keys were only at/pid/event/id/path/inflight/status/ms.

## Evidence inspected and strengths

Actual files under `.local/ontology-mapping-acceptance/` were inspected, not inferred from report prose:

- `migration-review.json` and `migration-2026-10-25T11-52-51-039Z.json`: exact 0017 SQL hash `7415c181...`, completed BEGIN/COMMIT and preserved formal tables.
- `setup-2026-10-25T12-03-26-369Z/receipt.json`: real GoTrue provider identity, published model, three actual accounts, real HTTP connector inspection/copy dataset/succeeded complete two-row snapshot.
- `preflight-2026-10-25T12-03-41-813Z/receipt.json`: invalid price blocked with zero Graph objects; current grants/forgery checks; new snapshot ready with resolved=1/createCount=2 while old raw rows and blocked run stay unchanged.
- `browser-2026-10-25T12-14-35-702Z/receipt.json` and `readback-2026-10-25T12-14-56-792Z/receipt.json`: actual explicit UI apply, matching direct persisted outcome, independent PG/Graph source object revision-1 evidence, replay, ordinary overwrite and forged source rejection.
- `boundaries-2026-10-25T12-16-42-785Z.json`: all five checks passed; stale Graph/input leave source revision counts and marker unchanged; native relation pins revision 1; new snapshot preserves identities; current role revocation returns 403 and logged-out cookie returns 401.
- `unknown-2026-10-25T12-17-37-817Z.json`: one confirmed upstream bookmark/one dropped response, HTTP unknown with original operation ID, exact restored config, explicit committed reconciliation, one marker and two revisions, stable repeated reconciliation.
- `pg-status-failure-2026-10-25T12-17-59-929Z.json` and `cross-workspace-2026-10-25T12-18-32-420Z.json`: committed Graph/ready PG followed by repaired PG; real additional GoTrue workspace and rejected cross-workspace sessions; original config restored.
- Failed browser receipts at 12:20, 12:22 and 12:27 retain their 503/socket/stream failures. The 12:36 preload trace contains 53 account checks, peak 6 concurrent, all 200, max 307 ms. Its passing browser receipt is correctly labeled pre-fix.
- `browser-2026-10-25T12-42-49-759Z/receipt.json`: final fresh normal-browser pass, six screenshot paths, pageErrors=[] and consoleErrors=[], explicit navigation asset abort retained. Visually inspected desktop governance and phone source-history PNGs: resolved=1 and original snapshot/mapping provenance are visible. This final browser readback does not falsely claim a new apply; the earlier 12:14 apply remains the mutation evidence.
- `durable-2026-10-25T12-43-24-575Z.json`: two source identities/eight revisions, current and historical field projection, no public keyDigest/raw key, historical reconciliation without extra revisions, old snapshot immutability and zero owned trigger.
- Final build, backend and workbench logs were inspected. Exact final client hash is `e351ac378b936439bd19da91fc6ae526f897511cd679cb11277a327849b1cb40`; final receipt confirms it is contained in the actual served plugin response. Current account-webserver hash is `aaa7b2d4fd458c551e9d729c6ea181b42e363f85f5dc81ffb85e3ed5284f45e3`, matching the final captured manifest.
- Independently revalidated all 359 entries in `source-binding-8ae4a770.json` against current raw files and exact commit blobs: 28 byte-identical, 331 CRLF/LF-only, no logical mismatch. Capture HEAD remains af59, while the separate receipt binds content to 8ae. Old receipts were not relabeled.
- Root regression receipt and actual log tails under `.local/ontology-platform-acceptance/regression-2026-10-25T12-15-47-458Z/` confirm backend 328/328 and DB 153/153, both exit 0, zero failures/skips. DB suite ended 12:20:04 UTC before final build attempts. No suite was rerun for this review; focused 9/9 guard/fixture results remain the implementer/controller evidence described in the task report.

## Findings

### Critical

None.

### Important

None.

### Minor — browser PASS does not enforce recorded console errors

`tools/ontology-mapping-acceptance/browser.mjs:27` checks servedClientMatches and pageErrors before setting status=pass, but does not check consoleErrors collected at line 17. A future browser run can therefore produce a PASS receipt containing console errors, requiring the controller to notice that manually. Add an empty-console assertion, or an explicit narrowly documented allowlist if a known benign console message is expected. This is non-blocking for the present acceptance because the inspected final receipt's consoleErrors is actually empty and earlier failures remain preserved; it does not invalidate the reported final run.

## External proof limits, not new code findings

- Native 503 latency/root cause remains **unknown**. The successful pre-fix traced run prevents treating final success as causal proof that the four-prefix classification fix cured native availability. Keep this limitation in final delivery.
- Evidence proves a bounded two-record synthetic HTTP source against real local provider, PG, Graph, host and UI. It is not production-source scale evidence or cloud deployment/CI proof.
- Final source binding proves inspected source content correspondence, not a fresh execution of every historical scenario after commit. Earlier explicit apply/fault phases and final restart readback must retain their own timestamps and source manifests.

Quality conclusion: **Approved** for the specified Task 3 scope, with the optional Minor improvement above and the stated external limitations preserved.
