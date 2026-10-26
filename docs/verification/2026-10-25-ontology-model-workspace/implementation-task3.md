# Task 3 implementer report

Status: DONE. All authorized implementer phases completed; controller independent branch review remains its next gate. No product-code edits, merge, push, deployment, migrations, cleanup or shared-runtime restarts.

## Implemented

- Added `tools/ontology-model-acceptance` guarded environment, runtime, synthetic HTTP fixture, real-account/API harness, official browser workflows, negative/history/durability checks, preservation verification, metadata-only evidence curation and commands.
- Explicit opt-in `METAONTOOS_MODEL_ACCEPTANCE=1`; exact checkout; dedicated database `metaontoos_personal_ai_146ddc8ebf`; normal application role; fixed verified local containers with full IDs/images/volumes; fresh workspace/namespace `g4_model_2428bba302`; UI/API/fixture 56660/56661/56662. Empty namespace/workspace and free ports verified before runtime startup.
- Preserved controller-prereq.json and the existing ignored directory. Exclusive writes create fresh private plan/config; independent build at `integrations/dsh-workbench/.local/ontology-model-live`. All actual credentials/config/logs/screens/raw receipts stay ignored.
- Added curated `docs/verification/2026-10-25-ontology-model-workspace/README.md` and metadata `evidence.json`, and updated the agreed roadmap with this slice's exact completed scope and future work.

## Real proof

1. Real GoTrue synthetic account bootstrap, provider user identity readback, Shared admin/reader roles and actual fresh browser login.
2. Official model UI structured definition of 产品供应模型, product/supplier properties and supply roles; real initial save, later price-required edit/save, bound revision2 check, explicit v1 publish revision3. v1 digest `0584c787cc15eab5959c138226a2f57e61f7a072062ef279c55ff9bb58c3571e`.
3. Controlled browser delivered-response replacement after one actual platform committed save. UI frozen inputs and original-operation reconciliation; original marker matches exact committed receipt; native Graph model revision count remains one across reconciliation. This is not a Neo4j commit-response fault.
4. Draft absent from data mapping context and unpublished instance write rejected. Real production HTTP connector created two complete immutable platform copy snapshots, two products and two suppliers.
5. Official data UI selected exact model/version/digest, explicit code identity, name/string and price/number mappings, saved preflights and explicitly applied BOTH mappings. Four source objects persisted with exact ModelRef, source runs, mapping IDs and object revision1; original source rows unchanged.
6. Existing authenticated platform command created g4_supply revision1 with product/supplier roles pinned to object revision1. Wrong property type, participant type, cardinality, immutable model and stale revision rejected with no new graph revisions or markers.
7. Reader first read model; write denied; legal published role change revoked ontology permission. Model list/check/operation current requests return403; graph counts unchanged.
8. Official UI copied v1 to v2, added optional description, edited role maximum2→1, saved, checked, explicitly published revision2 in a 390×844 viewport; real scroll/clicks reached role, save, check, modal and history controls. v2 digest `da635e2932160190d6c6f05a381283614f771ec9d9e546b44a0fc8ec54a40d60`. Historical draft is read-only. Old definitions/facts remain identical; new old-version write rejects MODEL_NOT_ACTIVE.
9. Only owned API restarted after exact PID/executable/arguments/listener guard: original65324 → final37828. Models v1/v2, four source objects, relation, snapshots, and original operation marker deep-equal after restart.
10. Final read-only browser query after v2/restart selected old v1, read object history1, read relation history1 response200, waited for loading to disappear, asserted two visible fixedrevision1 participants, captured desktop/mobile, clicked product participant and read its pinned objectrevision1/source history. Final receipt `browser-query-2026-10-25T15-46-03-063Z/receipt.json`.
11. Each selected browser phase independently asserts consoleErrors=[], pageErrors=[], servedClientMatches=true. Independent client build SHA `0ed4319c5126383a66b904b4695263afdc2f7a96dd7054704c07596d6f9b0521`; served /plugins/ bytes contain exact bundle. Build and final product source manifests deep-equal. Runtime source HEAD4e0020961e233b9238809aae776d54cef8829e35; product code corresponds c1d3231e. Helper/doc commits do not change that product evidence.
12. Formal41 PG tables row counts/content digests unchanged;7 prior private files exactly same SHA including controller prerequisite;5 old preview processes/listener owners preserved and old UI/API200. Existing PG/Neo4j container identities/images/volumes and app role remain verified.

## Tests and TDD evidence

Focused safety command: `node --test tools/ontology-model-acceptance/safety.test.mjs`.

- Initial absent module was only test setup discovery; not counted as RED.
- RED after callable allow-all stubs: 4 tests,0 pass,4 fail, each `AssertionError: Missing expected exception` or `Missing expected rejection`; established that accepting main DB/old namespace/shared port/config drift/unsafe role/container drift/process/listener drift was not rejected.
- GREEN after minimal guards:4 tests,4 pass,0 fail,0 skip, exit0. Final repeat also4/4, output pristine. Guards test exact target identity, full runtime metadata and normal role, any configuration drift, exact process plus loopback listener, and every shared runtime port refusal.
- Build command `node tools/ontology-model-acceptance/runtime.mjs build` exit0; actual own process startup and final runtime checks passed.
- Real phase commands and exact invocation with `node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json ...` are in tools README. Nine final selected phase receipts pass and are hashed in evidence.json.
- Final `node tools/ontology-model-acceptance/preserve.mjs`, `node tools/ontology-model-acceptance/evidence.mjs`, syntax checks and `git diff --check` passed. Evidence curator rehashes every selected receipt/screenshot and root regression log, compares product files against independent build, and verifies actual current client bytes.

Controller independently ran backend338/338, database153/153, frontend511/511 and integration538total/536pass/0fail/2existing environment skips, metadata `.local/ontology-model-acceptance/controller-regression.json`. Log hashes were independently reread by curator. Backend/DB use baseline-with-auth-disabled, distinct from actual account proof above. Existing skips: dual physical Loader prerequisite and non-root image-user/private-umask. No product changes occurred, so broad suites were not repeated.

Supplemental controller native Neo4j/API readback and post-restart process proof are hashed separately; they corroborate, not replace, official browser data/roles/history proof.

## Self-review and preserved failures

- No product bug was found. All task edits are in tools/docs; existing product sources remain unchanged.
- Two initial browser selector timeouts were caused by exact wrapped-select labeling and missing whitespace in a directory accessible name; corrected only test locators. Neither failed browser phase saved a model.
- A negative permission fixture tried an empty-grant Shared role and received valid422 protection. Kept that protection and used a legal remaining data-read grant to revoke ontology permissions. Original partial phase retained; final full boundary phase passed.
- Initial query screenshots were captured immediately after a history click and showed loading. The original receipt/screens remain; final query adds exact history response200/body equality, final DOM/readiness/loading-hidden assertions, mobile detail scroll and actual pinned participant click. Superseded query attempts are explicitly indexed and not final historical-read proof.
- Removed unused direct-SQL helper and inherited dormant diagnostic branch. Restart only accepts backend, with full environment and exact listener/process verification before termination.
- Read final diff, checked scoped staging and private secret absence; no tracked secrets/raw logs/screens/config.

## Limitations and next gate

This proves the local synthetic scope. No enterprise source systems, production migration, cloud deployment, container restart/upgrade/rollback, backup/restore, relation-source import or identity merge. Account switching/late results have focused frontend tests; no two simultaneous real browser identities were added in this slice. Final independent whole-branch review is controller-owned and pending; no review agent spawned here.

Raw root: `.local/ontology-model-acceptance`. Curated summary: `docs/verification/2026-10-25-ontology-model-workspace/README.md`; machine index: `evidence.json`. Root should retain all phase state and screenshots. This report itself is ignored according to repository convention and available to controller directly.

Commit: `6e1c14ddd87f9cf94f76e88174c61090f577199a` — `test(ontology): verify official model workspace lifecycle in isolation`. Scoped14 files (tools, curated docs, roadmap); working tree clean after commit. The ignored report is not in Git. Normal Windows LF→CRLF staging notices were informational; cached whitespace check passed.
