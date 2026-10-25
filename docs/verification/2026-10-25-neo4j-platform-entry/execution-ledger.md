# SDD ledger — plan: docs/superpowers/plans/2026-10-25-neo4j-platform-entry.md

User authorized next step on 2026-10-25; approved Neo4j design retained. Branch codex/neo4j-platform-entry; start fe883668, plan commit4c7542e. Main eca173f9 clean, prior worktree clean, dedicated G0 containers healthy.

| Interface/task | Preflight | State |
|---|---|---|
| Task1 authority→core | Persisted verified identity explicit sessionId; PG Shared/session locks precede Graph lock; no provider network under lease | Ready |
| Task1 DTO→Task2 client | semantic-data.ts owned by Task1, exact public contract in both briefs; Task2 never imports backend | Ready |
| Task1 API→Task2 proxy | Two fixed path prefixes; server binds workspace; model publish separately authorized | Ready |
| Task1 store→Task3 verification | New namespace in dedicated verified Neo4j; schema-only new PG database; all main rows preserved | Ready |
| Task2 UI→Task3 official workbench | Actual service injection, same-origin cookie forwarding, identity generation reset; no JSON/Cypher editor | Ready |
| Task1 self | Config optional/lazy, old APIs default unchanged; explicit backend role/current-session tests and Graph result preservation | Ready |
| Task2 self | Readonly asset/query view, existing fact/import paths retained, bounded typed DTOs | Ready |
| Task3 self | Provision safety review before first CREATE DATABASE; new DB only, no role/password edits; actual GoTrue new users | Ready |

Commits serialized by controller; workers do not commit until granted. Each task review gets owned-path diff plus exact start/head; final review covers whole branch. No rulings/deferred findings yet.

## Implementation and review state — 2026-10-25

- Task 1 implementation f138bf3cad1170cce775db9f2451be1f6842e724; 35 focused tests and typecheck passed per report. Independent backend review Approved: no Critical/Important/Minor; read-only full diff check. External evidence attached by controller from Task3.
- Task 1: complete (commits 4c7542e..f138bf3, review clean).
- Task 2 implementation af795612349a6de611ae3e7c782c09c071ea72c8; 71 focused tests, frontend/integration typecheck/build per report. Actual Task2 diff f138bf3..af795612 includes all Task2-owned changes; intervening Task1 had no Task2 path edits.
- Task 2 review Needs fixes: P2 historical detail rejects cross-model-version revisions; P2 host accepts malformed/mismatched JSON command receipts. Fix round1 dispatched to original implementer; Task2-owned paths only, serialized commit pending.
- Task 3 implementation/evidence ready, tools-only commit grant issued. Actual GoTrue 9/9 live checks; leases2/2; commit-response-loss2/2; crossworkspace2/2; source data41 tables unchanged. Initial native409 preserved; standard new-session action resolved overlay without relaxing guards.
- Full backend regression completed on new isolated DB: exit0,315/315 pass,0fail,0skip,213450.8673ms. Log .local/ontology-platform-acceptance/backend-full-tests.log. This is controller-run independent evidence, not a reviewer rerun.

## Controller rulings

Ruling: Public identifiers use string.length<=128 UTF-16 units, while existing internal validator remains200 — match JS/HTTP boundary and avoid altering existing core semantics; Chinese/colon/Unicode URI roundtrips covered — if wrong, long/astral IDs need later endpoint compatibility work; no production data migrated.
Ruling: Allow ephemeral127.0.0.1:0 fault proxy for the target operation only — necessary to test actual committed Graph response loss with fixed verified upstream; restore private config bytes/SHA and close owned sockets — if wrong, isolated preview availability/config requires repair, main remains untouched.
Ruling: Full regression uses separate auth-off baseline workspace; actual GoTrue UI has a separate workspace in the new test DB — prevent regression fixtures polluting browser proof — if wrong, repeat isolated acceptance after separating test namespaces.
Ruling: Browser acceptance uses fresh Playwright contexts and never imports main cookies — 127.0.0.1 cookies cross ports and could overwrite3103 session — if wrong, user must reauthenticate main session; current evidence confirms isolated contexts.
- Task2 fix round1 implementation45fb11d5379cdbda9250d1297449cb3baa8d66a3; parentf5d765ee. Full4-path fix report includes RED/GREEN,76/76 and build/typechecks. Scoped re-review dispatched to original reviewer; Task3 intervening commit excluded from scoped package because tools-only; whole-branch review will include it.
- Database regression controller run completed:151/151,0fail,0skip,114489.2975ms,exit0; backend-db-tests.log.
- Task3 review Needs fixes: regressionCLI loses failingchildexit; actualUI config not revalidated beforestop/start. Reviewer confirmed currenteffectiveUI config is correct and41tables unchanged; no actual main mutation. Originalimplementer fixround1 dispatched; narrow experiment overrides required, RED/GREEN, ownedtools only.
- Task 2: fix round1/5 (2 addressed,0open; actualhistorymodel and commandresultownership; commitsaf795612..45fb11d5, tools-onlyinterveningexcluded).
- Task 2: complete (commitsf138bf3..45fb11d5, reviewclean; actualcrossmodelbrowserrefreshtofollowTask3).
- Task3 fixround1 implementationd79534c8beadadea2ba45851f0c126cc6d59bed4; scopedreviewbothImportantADDRESSED, no newbreakage, Approved. RED4/4expectedfail -> GREEN12/12; validatesactualeffectiveconfigbeforeprocessops, capability-limitedexperiments, preservesreceiptthenfailsCLI. ActualcrossmodelUI/finalexactbundlepending.
- Task3 refreshcommit72ebbd63c1c52612e6b26e741839290c836e0c4e; actual10/10live,21/21focused, newhostprocessverified; modelv2current/modelv1history desktop+phone inspected independently. Initial9/10 locatorfailure retained; actual label includes option text, scopedlocator corrected without productchanges.
- Controller binds actual338rawruntimefiles/manifest7cd736b098d2980282c9c226117c646c8087aecd78f44a7a750bfdf5211deba2 to72ebcontent; Gitcheckoutlineendings accounted, allcontentmatch. Initialinapplicable rawonly/gitfilteredonlycomparisons retained in ignored evidence; 2existingCRLFblobs preserved.
- Task 3: fix round1/5 (2 addressed,0open; childexitpropagation andeffectiveconfigguard; f5d765ee..d79534c8); finalrefresh72ebbroadreviewpending.
- Task 3: complete (commitsaf795612..72ebbd63, reviewclean forfix; finalrefreshcoveredwholebranchreview).
- Alltaskcommits complete; controllercuratedreport+d1122a9 includesfinalUI/sourcebinding/tests/preservation andscreens. Publicreportsecretmatch9realprivatevalues,0matches;21locallinksvalid. Fullbranchreviewdispatchedbasefe883668..d1122a9. Mainstill eca173f9 clean.
- Finalwholebranchreviewfe883668..d1122a9 Approved/ReadytoMergeYes; noCritical/Important/Minor. Reviewerindependentlymatched338files and41tableproof; no newfixwave.
- Closingavailabilitycheck:56653authconfig/56654health200;3103/3104nolisteners,10/20recordedPIDs57160/15412absent. Lifecycleunchangedbythisbatch; no baselineavailabilitycapturemeans no assertionaboutwhen/whytheystopped. Main eca173f9 clean.
- Finishwithinapprovedisolationboundary: keepbranch/worktree/previewandtestresources; no mainmerge/push/deploy. Archiveledger,reports,andfinalreviewintotrackeddocsbeforedeletingonlythisplanignoredscratchworkspace. No required productwork remains inthisbatch; sources/governance/path/backups/migrationarefuturegates.
