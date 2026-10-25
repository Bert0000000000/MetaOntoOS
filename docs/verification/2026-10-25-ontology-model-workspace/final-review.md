# Final whole-branch review — ontology model workspace

## Scope and method

- Branch: `codex/ontology-model-workspace`.
- Reviewed base: `ad389d86a08e1470017da0e11d221bf586eec481`.
- Reviewed HEAD: `862afef104d594088c8190889166375255d538c0`.
- Binding requirements: `docs/superpowers/specs/2026-10-25-ontology-model-workspace-design.md`, `docs/superpowers/plans/2026-10-25-ontology-model-workspace.md`, and the controller rulings in `.superpowers/sdd/2026-10-25-ontology-model-workspace/progress.md`.
- Independently reviewed the final product changes in bounded passes: backend/store/controller and authorization dependencies; host/client contracts; UI/session state and account owner; focused tests and regression-harness changes; acceptance guards, browser scenarios and evidence curation. Archived module reports were supporting context, not substitutes for reading the final implementation.
- Read-only review, except this requested report. No source, index, branch, configuration, process or database changes; no subagents; no suite reruns or new browser/provider actions. Git status was clean immediately before writing this ignored report.

## Strengths

1. **The model authority and legacy boundary are explicit.** The new default workspace sends model commands to the existing Neo4j authority, and the original PostgreSQL modeling/recognition UI remains behind the labeled legacy entry. Recognition/chart hash links still select that entry, and the application capability provider remains present (`frontend/packages/workbench/src/features/ontology/kernel/OntologyCenterPage.tsx:10`, `integrations/dsh-workbench/src/client.tsx:262`). There is no new migration, model dual-write or automatic conversion path in the reviewed product diff.

2. **Directory and check are authenticated, bounded reads with consistency checks.** `backend/src/ontology-kernel/platform-service.ts:67` obtains the current authority lease before store access, verifies each returned model, rechecks access, rejects changed Graph revisions, and checks lease expiry. The read-only saved-revision check at line 86 invokes the existing publish validator and only converts its known business-validation codes into issues. Publishing still uses the existing atomic command transaction, expected revision, immutable published record and active-model update. `backend/src/ontology-kernel/neo4j/store.ts:40` uses scoped, parameterized, stable current-version pagination; optional browsing does not break older kernel-only adapters.

3. **The frontend does not turn an uncertain result into success.** `frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts:80` performs full local preparation before installing pending state, so over-limit commands stay correctable without dispatch. Commands freeze their payload, revision, kind and operation ID. Unknown results remain locked; absent operation markers remain unresolved. `workspace-state.ts:100` verifies the committed revision, canonical definition digest, expected status and current-record consistency before clearing pending state. If the current revision advanced, the exact committed revision is retained as historical/read-only.

4. **Checks and identity are tied to the appropriate lifetime.** Local edits clear the saved-revision check, and publication requires the saved revision/digest/key to match. The official account-owned session survives navigation to another main center, while account/service generation changes and plugin disposal clear the old editor/pending state and abort work (`integrations/dsh-workbench/src/client.tsx:158`, `:163`, `:176`; `workspace-state.ts:31`). Selection tokens and post-await guards prevent late reads/checks/readbacks from replacing a newer selection or disposed account. No new persistent browser model or credential storage was introduced.

5. **Transport and public DTOs are checked at both boundaries.** The existing host keeps account-cookie and host-token authority distinct, refuses identity headers and noncanonical paths/queries, and limits bodies/responses. The independent frontend service accepts canonical same-origin paths and validates model keys, revisions, directory pagination, strict enum kinds and SHA-256 definition digests (`frontend/packages/workbench/src/services/http-ontology-kernel-service.ts:20`; `model-contract-validation.ts:15`, `:36`). The final strict-enum repair is present. The regression fixture changes are confined to constructible disposable model-session stubs and explicit client-artifact selection; they do not weaken existing recognition/auth assertions or add skips.

6. **The local acceptance package demonstrates the producer-to-consumer path and names its limits.** The final browser script creates/edits/publishes models, maps two actual HTTP snapshots through the data UI, exercises unknown reconciliation, publishes version 2, and reads old facts/roles/pinned participant history. The owned API restart is guarded by environment, PID, executable, arguments and listener checks (`tools/ontology-model-acceptance/runtime.mjs:29`). Final evidence explicitly supersedes earlier loading-state screenshots and separates historical regression status from later live acceptance.

## Issues

### Critical — 0

No Critical finding identified.

### Important — 0

No Important finding identified in the reviewed scope. No open correctness, authorization, model-version consistency, cross-center state ownership or legacy compatibility defect was found.

### Minor — 1, previously identified and deferred

1. **Acceptance scenario readability makes future changes harder to review.**
   - File: `tools/ontology-model-acceptance/browser.mjs:54` (also similar dense helper sequences elsewhere in that tool directory).
   - The final history/query workflow puts many dependent request waits, response comparisons, DOM assertions and screenshots on one very long line. Its final executed behavior and artifacts are coherent, but this presentation obscures ordering mistakes and makes later diff review unnecessarily difficult.
   - Follow-up: split the sequence into named steps and normal multiline statements in a separate maintenance change, then regenerate the relevant source/evidence fingerprints. This is not a functional blocker and does not justify changing the already accepted execution package now.

## Independent evidence checks performed in this review

- Recomputed all 37 indexed receipt/screenshot hashes plus all 4 regression-log hashes: **41/41 match**.
- Recomputed the build manifest hashes for all **351 product files: 351/351 match**.
- Compared runtime source `4e002096` to reviewed HEAD under `backend/src`, `frontend/packages/workbench/src` and `integrations/dsh-workbench/src`: **no product source difference**.
- Recomputed the independent client artifact hash: **matches** `0ed4319c5126383a66b904b4695263afdc2f7a96dd7054704c07596d6f9b0521`. Inspected the browser helper's served-plugin byte comparison and final evidence receipts; these tie the actual browser acceptance to that artifact. This review did not fetch the runtime again.
- Read the original current regression log tails, not just their summary: backend **338/338**, database **153/153**, frontend **511/511**, integration **538 total / 536 pass / 0 fail / 2 skips**. The two integration skips remain the documented environment prerequisites.
- Inspected the final selected query receipt path `browser-query-2026-10-25T15-46-03-063Z/receipt.json`, its response/DOM-ready/pinned-participant-click assertions, and visually viewed its desktop and phone relation screenshots. Both screenshots show resolved product/supplier roles with fixed revision 1, rather than a loading state.
- Read the controller's final independent API/native-Graph readback: active version 2; old relation/model version 1; both participants fixed at object revision 1; source provenance present; private key digest absent; API PID 37828 after prior PID 65324. That record reports exact owner checks and read-only Graph access. I did not repeat those live reads.
- The nine selected live phases and preservation receipts are consistent with the final report: 41 formal platform tables, seven prior file hashes and five existing preview owners/listeners preserved. Hash verification establishes that these are the archived receipts reviewed; it is not a new live preservation probe.

## Qualifications and recommendations

- **Unknown recovery is conservative.** The current UI exposes original-operation lookup, not an explicit redispatch button. If no marker ever appears, it retains the frozen unresolved operation; it neither proves rollback nor invents a new operation ID (`workspace-state.ts:92`). The ledger permits exact-command repetition but does not require a retry control. Do not describe the current UI as offering that additional recovery action or durable browser pending-state recovery. Browser reload/account disposal intentionally does not persist these buffers.
- The delivered unknown scenario replaces a browser response after an actual successful commit. It proves original-operation reconciliation and one saved revision; it does **not** prove Neo4j commit-response loss, arbitrary network partitions, or all pre-dispatch failure recovery paths.
- Backend/database broad regression ran with baseline authentication disabled. Current GoTrue account/Shared authorization evidence comes from the separate real local phases, including legal revocation; it must remain separately attributed. Account-switch/late-response coverage includes focused frontend tests, not an additional simultaneous two-real-browser-account acceptance.
- Safety-helper RED is documented in contemporaneous reports/checkpoints without an archived original raw RED log. Current raw GREEN is retained. This is an evidence qualification, not an invented missing result or a demonstrated runtime defect.
- This acceptance uses synthetic loopback HTTP data and an owned API restart. It does not prove container restart, upgrade/rollback, backup/restore, production migration, source-relationship import, identity merging, legacy application/Orbit migration, CI on a remote exact revision, or cloud deployment.
- Preserve the branch and current dedicated runtime for user review. Merge, push and deployment remain separate user decisions; this review performs none of them.

## Assessment

**Ready to merge? Yes — within the verified local model-workspace scope.**

**Verdict: Approved. Counts: 0 Critical, 0 Important, 1 deferred Minor; no new blocker.** The final implementation satisfies the approved modeling lifecycle, account authority, immutable-version and data-consumer boundaries, and its exact product files are tied to the reviewed local regression and real-provider/browser evidence. This is a technical readiness assessment, not authorization to merge or a claim of production deployment/readiness beyond the stated validation limits.
