# SDD ledger — plan: docs/superpowers/plans/2026-10-25-ontology-model-workspace.md

Base main ad389d86. Spec/plan commit 92486bc. Attached ontology-g0 worktree is clean on new branch codex/ontology-model-workspace; main untouched. Baseline focused backend 19/19 pass, no skips.

User approved previous explicit model-workspace proposal with OK. Ruling: treat that approval as implementation authorization; no repeated spec gate — developer instruction says preserve session authorization — implementation stays within those three deliverables.

Preflight interface scan:

| Tasks | Producer / consumer | Finding / ruling |
| --- | --- | --- |
| 1 / 2 | Backend models/check JSON and strict host → frontend independent contract | Exact shapes and pagination in Spec; frontend may not import backend sources. |
| 1 / 3 | Existing commands, new model directory → real acceptance | Dedicated namespace and app role; no schema migration necessary. |
| 2 / 3 | Official client workspace and explicit legacy entry → browser acceptance | Same official client; recognition/chart deep links route legacy. |
| 1 | Optional store browse methods / service fallback / tests | Older kernel adapters remain compatible; new service fails explicitly without listModels. |
| 2 | Structured editing / publish check / immutable versions | No JSON-only editor, no optimistic success, no automatic new-ID retry. |
| 3 | Fresh namespace / fixture / source → Graph facts and pinned relation | Relation creation for acceptance uses existing service; source relationship mapping deferred. |

Ruling: server check validates a saved fixed revision under model:read, not arbitrary submitted definitions; publish independently revalidates in existing authority transaction. No new semantic command kind.
Ruling: operation marker absence is unresolved. UI may explicitly repeat the exact frozen command with the same operationId; never auto-generate a second ID for unknown outcomes.

Task 1: in progress. BASE 92486bc. Backend implementer will report TDD and fresh checks; controller reviews before dispatching Task 2.

Task 1 implementation commit 1e9c6a5c. Implementer report records expected RED (8 missing backend features/3 unsupported host routes), follow-up RED for null/noncanonical queries, GREEN backend45/host13 and clean typecheck. Task reviewer model_backend_review reviewing review-92486bcd..1e9c6a5c.diff. No runtime changes. Exact JSON interface now defined in backend contracts as ModelDirectoryQuery/ModelDirectory/ModelCheck.

Other baseline: frontend semantic HTTP/components/host-consumer17/17 pass. Preservation check formalDatabaseUnchanged=true, oldPreviewConfigMatches=true, oldApiHealth200, oldUiAuthConfig200. Existing listeners 56653/54 and56656/57/58 retained; 56660/61/62 are currently free candidates for Task3 (must check again before launch).

Task2 integration notes written to task-2-integration-notes.md. Ruling: keep default kernel workspace separate from old OntologyPage; recognition/chart deep links retain old provider semantics. Entire legacy application/Orbit migration is outside this round, and delivery must not claim it.

Task 1: complete. Review task-1-review.md Approved, no Critical/Important/Minor. Reviewer checked validator error allowlist, Shared authority, Graph hydration, host dispatch semantics and app request body limits. Live runtime remains Task3 obligation.

Task 2: in progress. BASE 1e9c6a5c. Bind to new backend ModelDirectoryQuery/ModelDirectory/ModelCheck public shapes and current exact host routes; use independent frontend contracts. Report task-2-report.md.

Controller read-only runtime preflight while Task2 runs: new Graph listModels executes against existing mapping synthetic namespace with write=false and returns total1/items1. No initialize/schema operation called. Captured metadata-only `.local/ontology-model-acceptance/controller-prereq.json` with dedicated DB/container checks, 2 preserved config file hashes, 41-table formal DB snapshot. No new runtime/config/account writes. Task3 environment notes capture exact remaining setup and fault-test interpretation.

Task2 self-review found and TDD-fixed local command byte cap handling: a >64KiB definition must fail pre-dispatch and remain correctable, never become unknown. Last pre-final report: model30+semantic17=47 tests, full frontend501, integration consumer3, both typechecks and isolated build pass. Build is pre-final because next lifecycle ruling changes its source.

Ruling: currentServices owns the kernel workspace session across official main-center unmount/remount, in addition to model/legacy tabs. Dispose on identity/service generation change. Reason: the approved model→data center loop must not drop unsaved input or unresolved command when customers navigate. Cost if wrong: small account-scoped in-memory state until identity change. No browser persistent storage. Add remount/pending/late response/account disposal tests and rebuild after this change.

Task2 implementation commit a77ef996d6b29bfdbb464500a33dbac2d0edbdd9. Report task-2-report.md: final53 focused (36 model +17 semantic), full frontend507, model host3, frontend/integration typechecks pass. Final isolated bundle .local/ontology-model-validation/plugin/client.js SHA256 d8fcc9f5b0c332563efcf49224fae2db5ca6dc689d726c9a6331e979144350d6,2590807bytes; build receipt binds postcommit SHA. Reviewer model_frontend_review reviewing package review-1e9c6a5c..a77ef996.diff. Worktree clean; no runtime starts/new Graph writes yet.

Task2 review Needs fixes: one Important strict DTO defect at model-contract-validation.ts:17 coerces property.kind with String(), so kind:['string'] can pass including signed HTTP records. No live corruption claim; normal backend does not generate such records. Fix round1 dispatched to original model_frontend implementer (BASEa77ef996), require behavioral RED/GREEN for no-dispatch local validation and malformed signed response rejection. Equivalent new-validator enum coercions may be fixed if found; no unrelated refactor. Task3 runtime acceptance stays gated until approval.

Task2 fix round1 commit c1d3231e91ccbaac49878a0bd80505f7c26d430b. Four behavioral RED failures then40 covering GREEN. Fix property.kind and identical receipt.kind coercion. Typechecks/build refreshed; current bundle SHA0ed4319c5126383a66b904b4695263afdc2f7a96dd7054704c07596d6f9b0521,2590851bytes. Old507 full frontend result remains clearly labeled pre-fix. model_frontend_review doing scoped package review-a77ef996..c1d3231e.diff; report task-2-re-review-1.md pending.

Task 2: complete. Scoped re-review task-2-re-review-1.md Approved, no new findings; both coercion cases closed. Live runtime/browser proof remains Task3.

Task 3: in progress. BASE c1d3231e. Fresh implementation agent model_acceptance implements guarded environment/helpers and official UI→HTTP snapshot→Neo4j→history/restart proof. No new schema migration needed. Root later owns independent task and whole-branch reviews; no implementer-spawned reviewers.

Controller fresh currentc1d frontend full511/511 pass, log .local/ontology-model-acceptance/frontend-regression-c1d3231e.log. Full integration regression536total/526pass/10fail, raw host-regression-c1d3231e.log. Investigated two root causes:7 recognition-binding-client harness cases stub new class import as nonconstructable generic arrow;3 runtime curation fixtures default to absent .local/platform client artifact. Actual build exists under model-validation and runtime helper supports METAONTOOS_PERSONAL_CLIENT_FILE override. No production behavior failure demonstrated by these10 failures.

Task3 interrupted at a safe pre-runtime checkpoint: added only tools/ontology-model-acceptance/safety.mjs and safety.test.mjs, tests RED4 thenGREEN4. No private plans/configs/DB/namespace/accounts/process changes. Preserve files; resume after Task2 regression repair. Original model_frontend implementing post-approval fix round2 for stale harness; run full integration with explicit independent client artifact. No weakening existing recognition/auth assertions or overwriting default build.

Task2 regression fixround2 commit4e002096. Three test-only harness files6insert2replace. Full integration with explicit METAONTOOS_PERSONAL_CLIENT_FILE=.local/ontology-model-validation/plugin/client.js GREEN538total536pass0fail2existingenvskips (dual physical Loader install and non-root umask). RED attempts/logs preserved; no product source, assertions or skip changes. Product bundle remains c1d0ed4319... . Scoped reviewer model_frontend_review checks package review-c1d3231e..4e002096.diff/report task-2-re-review-2.md before Task3 resume.

Controller backend regression invoked existing verified guarded tools/ontology-platform-acceptance/verify.mjs regression with METAONTOOS_PLATFORM_ACCEPTANCE=1 against fixed dedicated testDB. Firstphase338/338 nofail/skips, duration140924ms. Logs .local/ontology-platform-acceptance/regression-2026-10-25T15-25-38-580Z/. DBphase running; session35081. No formal config/old runtime changes.

Task2 regression re-review task-2-re-review-2.md Approved: assertions/auth/skip unchanged; no new findings. Task3 resumed via followup_task on model_acceptance at HEAD4e002096; old checkpoint preserved. Root sent exact regression evidence paths and noted product remains c1d0ed4319 bundle until independent Task3 rebuild. No need repeat broad suites without new product changes/failures.

Controller regression complete: backend338/338, database153/153, frontend511/511; integration538total536pass0fail2existingenvskips. Backend/DB session35081 exit0 closed; backend source receipt head4e0020961e233b9238809aae776d54cef8829e35, manifest9cc4c0b91ce19818b9ad5b8ae0d9093ade1db1f3c077a1e330b24cc36298f633. Accurate metadata+raw-log hashes saved .local/ontology-model-acceptance/controller-regression.json. Backend/DB authmode baseline-with-auth-disabled, so cannot replace upcoming actual-account live proof.

Task3 implementation commit6e1c14ddd87f9cf94f76e88174c61090f577199a (14 tools/docs/roadmap files). Report task-3-report.md; 4safety tests and9selected real phases pass. Dedicated workspace/namespaceg4_model_2428bba302; ownUI56660 PID44140/API56661 PID37828(original65324)/fixture56662 PID46016. Current independent client0ed4319... actualserved includes matching bundle. No product code edits.

Actual modelv1 publishedrev3 digest0584c787cc15eab5959c138226a2f57e61f7a072062ef279c55ff9bb58c3571e; v2 publishedrev2 active digestda635e2932160190d6c6f05a381283614f771ec9d9e546b44a0fc8ec54a40d60. Both HTTP snapshots/mappings produced4source objects; platformrelationg4_supply rev1 pins product/supplier objectrev1. Invalid commands leave no markers/revisions. Legal current role revocation blocks modelreads/checks/ops403. Unknown test is controlled delivered browser response after real commit, not a Neo4j commit-response loss.

Preserved failed attempts: browser selector timeouts(2), invalid empty-role grant422 protected/replaced with legal ontology revocation; early query screenshots captured loading, not finalhistoryproof. Final corrected query browser-query-2026-10-25T15-46-03-063Z exactresponse200/body+loadinghidden+2fixedparticipants and actualparticipantclick; desktop/mobile images visually verified by root. Other model/mobile/publish screenshots also rootviewed. All final selected browser phases console0/page0.

Root supplemental proofs controller-model-readback.json and controller-final-readback.json compare current-account API to nativeGraph, latestdirectory v1inactive/v2active, fixedrelation+sourcehistory and absent privatekeyDigest, exactcurrentbackendPID/exe/args/listener versuspriorPID. Pure reads. Finalpreserve41formal platformtables,7priorfilehashes and5oldpreviewprocess/listeners unchanged. Maincleanad389d86.

Task3 review pending: package review-4e002096..6e1c14dd.diff. Wholebranchreview follows Task3 approval. No merge/push/deploy authorized for this new round yet; current branch retained for user review. All raw state preserved under ignored local root.

Task 3: complete. task-3-review.md Approved:0Critical/0Important/2Minor. Independently rehashed41 indexedfiles and351productfiles; final query helper and resolved screenshots match. Minor1 archival wording is being clarified without touching immutable old rawreceipts: regression pending statement is historical; no-new-product-bug statement refers only to Task3, earlier Task2 fixes remain documented. Safety RED rawlog not retained, only report/contemporaneous checkpoint; disclose that instead of inventing a rawlog.

Ruling on Minor2: defer long-line acceptance-helper formatting — current executed helper fingerprint and real proofs are valid, no functional defect; formatting now would force unnecessary evidence churn. Root will retain issue in review archive for later maintenance.

Root archival step: copy module implementation/review reports into curated docs, preserve private rawdata; add final timing qualifier to evidence curator/index and clarify README; then whole-branch final review. This is metadata-only, no product/runtime/testDB changes.

Archival commit862afef104d594088c8190889166375255d538c0; metadata-only curator run passed9phases. Whole-branch final reviewer model_final_review (gpt-6-astra high per skill most-capable final gate) reviewed ad389d86..862afef1. final-review.md Approved/ReadytoMergeYes withinlocalverifiedscope:0Critical/0Important/1deferredMinor(helperlonglines). Independently checked41evidencefiles+351productfiles, exactruntime→HEADproductdiff empty, client0ed4319 bytes, final desktop/mobile pinnedrelation images. No new blocker; no suite/browser/runtime mutation by reviewer.

Final clarification ruling: earlier “may repeat original command” was an allowed future recovery option, not a delivered required retry control. Current UI only queries original operation markers. An absent marker remains unknown/frozen; no UI redispatch and no durable browser buffer recovery is claimed. Spec/README/evidence limitation now explicitly reflect implementation. This preserves the originally approved safe model lifecycle scope and does not alter product behavior.

Finishing-a-development-branch workflow: current attached namedworktree verified, base mainad389 known, exactproductsource already passedfullregressions and9livephases; metadata-only changes do not justify repeating broadsuites. Ruling: retain currentbranch/runtime for userreview; user authorized this round's implementation, previousmainmergewasalreadyfulfilled for prior round. No new merge/push/deploy/cleanup action inferred, no redundant permission menu. Final metadata archive will copy this finalreview and ledger, mark planstepscomplete, reverify evidence+preservation+cleanGit.

All Tasks1–3: complete. Code functionality and required local acceptance achieved; no outstandingrequiredimplementation or blockingreviewfinding. Residual scopes are explicit limitations/nextwork, not silent completion claims.
