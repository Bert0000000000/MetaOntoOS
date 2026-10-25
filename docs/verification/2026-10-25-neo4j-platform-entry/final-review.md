# Whole-branch architecture and integration review

Reviewed: `fe883668..d1122a96689e046911c32de480520865b472dbd6`, branch `codex/neo4j-platform-entry`, 2026-10-25. **Ready to merge: Yes.**

## Scope and method

Read the supplied whole-branch package in passes, the implementation plan, linked semantic contract and ADR, controller rulings, relevant task reports, and final evidence. Traced the changed backend, frontend, host and acceptance tooling together. Inspected the existing kernel authorization recheck and persisted-session implementation specifically to resolve the lease/commit ordering risk. Did not regenerate the diff, rerun test suites, spawn reviewers, or change source, index, HEAD, configurations, processes, accounts or databases. This report is the only review write.

## Strengths

- **Trust and authorization have one service boundary.** The application guard resolves actual account identity before entering the service. `platform-authority.ts:40` then requires explicit persisted session evidence, locks Shared before the session, and builds permissions from published Shared state. Scope/principal mismatches and `own` scope fail closed. Publish is separate from model write; object/relation maintenance requires the three planned grants. Expiry checks are carried into every kernel authorization and its final recheck.
- **Outcome ownership remains with Graph.** `platform-authority.ts:33` retains completed `committed` and `unknown` results when the read-only PG lease cleanup fails. The service does not retry. `semantic-api-host.mjs:36` validates operation identity and all command-result branches, including kind/entity/next revision for committed; after dispatch, an unconfirmable receipt becomes the original operation's unknown. No cross-database ACID claim is made.
- **Reads retain semantic and authorization checks.** `platform-service.ts:32` builds a bounded catalog with projected property counts. Pages use server-bound namespace/workspace and before/after Graph revisions, then invoke kernel object/relation reads for field and participant authorization. Historical reads use current authorization. Response limits fail explicitly instead of truncating data.
- **The official consumer is connected and defensive.** `http-semantic-data-service.ts:26` checks model, identity, revision, pagination completeness and DTO shape; `SemanticDataExplorer.tsx:15` separates identity generations, aborts old work and hides late responses. The cross-model history fix accepts the record's actual published model, while retaining request ID/revision checks. `DataCenterPage.tsx:21` and the dsh service factory integrate the real service and preserve existing file/HTTP entry paths and confirmed-import navigation.
- **The transport is fixed and bounded.** `semantic-api-host.mjs:44` restricts routes, methods, canonical query encoding, same-origin writes and caller identity headers; only the server token and unique platform cookie are forwarded. Request/response bounds, redirect rejection, cancellation and command reconciliation behavior are covered by focused real-HTTP tests.
- **The acceptance harness protects shared resources.** `environment.mjs:74` checks the isolated target before schema-only provisioning and directs schema writes to the generated DB. `safety.mjs:18` validates the actual UI config, with narrowly scoped in-process experiment permits. `verify.mjs:59` validates the configuration before stopping an owned process, checks recorded PID/arguments, and supports the newly added workbench restart. Regression failure is preserved in a receipt and propagated to the CLI.

## Findings

### Critical

None found.

### Important

None found. The four previously reviewed Important findings are addressed in the final code. The final additions for cross-model browser proof, real host command receipts, and owned workbench restart introduce no new blocking issue in the reviewed scope.

### Minor

None identified as an actionable defect in this change.

## Evidence assessment

- Read the controller logs: backend **315/315**, DB **151/151**, both zero failures/skips; final focused tooling/host log **21/21**, zero failures/skips. Task 1 records **35/35** focused kernel/platform tests and typecheck; Task 2's fix report records **76/76**, frontend build/typecheck, integration typecheck and isolated official client build. These are existing execution evidence, not tests rerun by this reviewer.
- Final actual receipt contains **10/10** passing checks from `2026-10-25T10:57:25.646Z` to `10:57:59.307Z`, with zero console/page errors for that run. It includes actual GoTrue verification, HTTP writes, restricted and denied accounts, current permission revocation, independent Neo4j readback, backend restart, official UI, cross-version history, and real host committed/rejected/conflict equality. Lease, unknown-outcome and cross-workspace receipts each provide the separate two passing checks described in the report.
- Inspected the committed desktop current-version and phone historical-version screenshots. They show the same `g2_evolving` object as model v2/revision 2/current value 228.5 and model v1/revision 1/historical value 128.5, respectively. The screenshots supplement the HTTP and independent storage evidence.
- Independently checked all **338** current runtime files against the final receipt's byte lengths and SHA-256 values: **zero mismatches**. The receipt manifest is `7cd736b098d2980282c9c226117c646c8087aecd78f44a7a750bfdf5211deba2`. The supplied committed-source mapping explains captured `d79534c8` plus three tool edits becoming `72ebbd63`, including existing checkout CRLF differences. Final `d1122a9` adds documentation; the report does not falsely claim the run originally captured that final HEAD.
- Final workbench receipt records owned restart `63208 -> 67908`, matching source manifest and host SHA `f9cec105d24935f5fd6a8f418358819ee9ccb20d8c372dd4f768d70c4dc7c226`; browser-served client bytes matched SHA `38cfcfba261b0609375492c7ff26180133ef6bda8326c2ce6bb4658bc7b60cf3`.
- Independently compared all table/count/digest entries in committed preservation evidence: **41 before, 41 after, zero differences**; the final snapshot is after the final UI run. This is an assessment of retained evidence, not a fresh database query. Config restore hashes in the fault and cross-workspace receipts agree. The original 409/console error and first 9/10 locator failure remain disclosed rather than overwritten.

## Plan alignment and readiness

The implementation satisfies this batch's approved identity/Shared lease/API/official data-center/isolated acceptance scope. The UTF-16 public identifier bound, ephemeral fault proxy, separate auth-off regression workspace, and fresh browser contexts match the controller's explicit rulings. Existing data and business entry points remain outside the migration scope.

**Merge readiness is not production enablement.** Source mapping/governance, formal model conversion, general paths/aggregations/search, native backups, hard failure/upgrade recovery and production authority switching are explicitly unshipped. The documentation states those limits accurately; they are not missing work promised by this batch. Proceed with the planned merge/integration process without a new fix wave; preserve these production gates for their separately authorized iterations.
