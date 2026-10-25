# 来源对象映射与治理复检 Implementation Plan

> Use subagent-driven-development. The user approved the ontology-first architecture and explicitly requested advancing this round after merging main. Do not repeat product approval. Run TDD, task review/fix loops, then one whole-branch review. Commit only owned paths with serialized index grants.

**Goal:** Ship persisted HTTP snapshot → object mapping → governance/recheck → explicit Neo4j materialization → provenance readback in the official data center.
**Spec:** ../specs/2026-10-25-source-object-mapping-design.md. Base main/origin main `551a6ad900a64c98928e84df3c2bd9d48583d4e5`; reuse the attached ontology-g0 worktree on `codex/data-mapping-governance`.

## Global constraints

- Preserve main, existing 56653/56654 preview, all business data and shared containers. New official preview ports 56656/56657; synthetic owned HTTP fixture56658. Reuse guarded dedicated PG database `metaontoos_personal_ai_146ddc8ebf`, create new workspace/namespace; migration only in that DB. Do not run main migrate scripts. Actual GoTrue new identities only. Credentials/configs stay ignored.
- First round supports HTTP copy complete current sync snapshots → source-owned objects. No relationship import, cross-source identity merge, arbitrary transforms, automatic source deletion, source-system writes, scheduler or production cutover claims.
- Mapping parameters are an immutable operational execution plan in PG, not a second ontology rule authority. Published model semantics and Graph provenance/ownership remain authoritative. Raw snapshot rows never change.
- All mapping entry points require account mode and full current ontology/read+write and data/read+write+manage; deny own/hiddenFields. Actual identity/provider validation outside PG lease. Lock Shared→session→source/dataset→run. Source/config FOR SHARE spans Graph. No host-owner fallback or caller identity/workspace/rawrows.
- One atomic Graph batch uses workspace lock, active model and digest, all expected revisions/source ownership, object history/provenance and operation marker. Bulk reads/writes; no per-row independent commits. Store marker first on replay. Preflight N matches write-transaction revision N+1 (the store increments at lock admission).
- Normal putObject rejects any existing source-owned object. Generic public command payload cannot provide source. Internal keyDigest never appears in public object/provenance or quality issues. Hidden field values cannot leak through source keys.
- Graph committed/unknown survives PG status-update AND lease cleanup failure; no automatic retry. Reconcile serializes behind Graph writes before declaring absent marker not_committed; historical reconciliation must not require old input remains current. Unknown retains same operationId.
- Request64KiB/response2MiB, fixed routes, strict DTO/request consistency, unique session cookie/same-origin. Complete input ≤2000 rows and2MiB materialized batch; fail explicitly above bounds. All rows checked; first issue per row, internal≤2000, public≤200 plus explicit truncation/count.
- Independent tasks never stage concurrently. Backend owns shared DTOs and notifies frontend immediately. Final source/build/runtime evidence are distinct; cloud CI is currently billing-blocked (8jobs,0steps,runner0), not passing.

## Shared frontend/HTTP contract (Task1 owns both DTO files)

`contracts/semantic-data.ts`: add optional `source:SemanticSourceRef` to SemanticObject. Public source has exact fields below; internal core adds keyDigest but readObject projects it out.

```ts
type SemanticSourceRef={kind:'http-snapshot';datasetId:string;sourceId:string;runId:string;row:number;inputDigest:string;mappingRunId:string;planDigest:string};
type MappingPlan={datasetId:string;sourceRunId:string;model:{modelId:string;version:string;digest:string};typeId:string;identityColumnId:string;fields:{propertyId:string;columnId:string;conversion:'string'|'number'|'boolean'}[]};
type MappingIssue={row:number;code:string;field?:string;message:string;objectId?:string};
type MappingOutcome={state:'committed';operationId:string;receipt:{kind:'materializeObjects';entityId:string;revision:1}}|{state:'rejected';operationId:string;code:string}|{state:'conflict';operationId:string;code:string;actualRevision?:number}|{state:'unknown';operationId:string;reconciliationRequired:true};
type MappingStatus='blocked'|'ready'|'committed'|'rejected'|'conflict'|'unknown'|'not_committed';
type MappingRun={id:string;revision:number;createdAt:string;updatedAt:string;canAct:boolean;plan:MappingPlan;source:{sourceId:string;datasetRevision:number;sourceRevision:number;rowCount:number;inputDigest:string};graphRevision:string;status:MappingStatus;summary:{totalRows:number;validRows:number;issueCount:number;createCount:number;updateCount:number};issues:MappingIssue[];issuesTruncated:boolean;comparison:{previousRunId:string;resolved:number;remaining:number;unmatched:number}|null;operationId:string;outcome:MappingOutcome|null};
type MappingContext={canManage:boolean;sources:{datasetId:string;datasetName:string;sourceName:string;runId:string;rowCount:number;columns:{id:string;name:string}[]}[];targets:{model:{modelId:string;version:string;digest:string};objectTypes:{id:string;properties:{id:string;kind:'string'|'number'|'boolean';required:boolean}[]}[]}[]};
interface DataMappingService {
 context(signal?:AbortSignal):Promise<MappingContext>;
 runs(query?:{page?:number;pageSize?:number},signal?:AbortSignal):Promise<{items:MappingRun[];page:number;pageSize:number;total:number}>;
 check(input:{requestId:string;plan:MappingPlan;previousRunId?:string},signal?:AbortSignal):Promise<MappingRun>;
 run(id:string,signal?:AbortSignal):Promise<MappingRun>;
 apply(id:string,input:{revision:number},signal?:AbortSignal):Promise<MappingOutcome>;
 reconcile(id:string,input:{revision:number},signal?:AbortSignal):Promise<MappingOutcome>;
}
```

Base `/api/data/semantic/mapping` (host `/metaontoos-platform/semantic-data-api/mapping`). GETcontext; GETruns?page=1&pageSize=20(max50); POSTchecks; GETruns/:uuid; POSTruns/:uuid/apply|reconcile with only `{revision}`. ID=requestId for check idempotency, operationId=`mapping-${id}`. Apply/reconcile committed receipt entityId=id/revision1; rejected/conflict/unknown remain known union. Extra fields/query/duplicate params/identity headers reject. `canAct` reflects actor ownership (never accept client actor), reading/managing still requires all grants.

## Task 1 — Server snapshot, quality, atomic Graph and persisted runs

**Own:** new `backend/src/data-mapping/{contracts,validation,snapshot,repository,service,controller}.ts` (split additional focused helpers under data-mapping as needed), `backend/src/ontology-kernel/source-import.ts`, `backend/migrations/0017_data_mapping.sql`, focused backend tests `data-mapping*.test.ts`, DTO `frontend/packages/workbench/src/contracts/data-mapping.ts` and semantic-data.ts. Necessary edits to kernel contracts/service/neo4jstore/platform-authority/platform-service, app.ts, package.json, migrate-data.mjs/configure-ci.mjs. Never edit frontend components/host or acceptance tools.

- [ ] RED real assertions: strict plan/typed conversion and duplicate/blank identities; full frozen source rows; failed quality no Graph objects; PG input immutability/RLS; source objects reject public writes/forged source; all-or-nothing batch, stale revision/model/input, current authorization/session, same-id replay and source provenance history; Graph committed/unknown preserved if later PG update/cleanup fails.
- [ ] Build shared DTOs first and notify controller. Core objectsource optional, public projection excludes keyDigest; widen Receipt kind separately from unchanged four public Command kinds. KernelTransaction optional capabilities for bounded bulk object read/write; Neo4j implementation uses UNWIND and existing key+namespace/workspace invariants.
- [ ] Implement pure `mappingObjectId(datasetId,typeId,key)=src_+sha256(canonical([...]))`; explicit conversion/target validation; scan complete rows, duplicate detection before write, ownership and expected revisions, first deterministic issue per row. Exceptions for provider/store/auth stay failures, never quality success. Immutable source digest/plan digest; recheck resolved only when same key exists and new row valid, disappeared/unidentifiable unmatched.
- [ ] Add PG transaction to trusted AuthorizationLease (server internal only), use one same lease/current Shared/session for source rows and run record. SELECT source/dataset FOR SHARE and immutable run rows in same snapshot; use full frozen columns/count. No source network under lease. Required permissions include read grants and full management. Runlist bounded; actor-bound operation, canAct server-derived.
- [ ] PG table input/fingerprint/actor immutable by column grants; state/outcome revisions CAS. check requestId same actor+fingerprint idempotent; source data not copied into run store. Full internal issues/expected revision scope in input JSON, projected public DTO bounds. Input rowcount/digest/current active source rechecked before apply.
- [ ] Source-import service validates complete expected batch under Graph workspace lock, bulk append same source ownership, marker `{kind:'materializeObjects',entityId:runId,revision:1}` in same transaction. Recheck all current permissions/expiry immediately before commit. Marker replay authorizes original scope and actor/digest before returning. Reconcile Graph lock barrier then marker proof, preserve unknown on any ambiguous barrier.
- [ ] Add fixed mapping controller to identical account/header/origin/body guards as other semantic controllers; do not accept rows/values/principal/workspace from HTTP. Outcome preserve wrapper must cover PG update exceptions inside callback, not only PG transaction cleanup.
- [ ] GREEN focused + existing kernel/platform regression, backend typecheck, new real PG/RLS tests on guarded testDB (coordinate migration with Task3). Changes to migration entrypoints only register new file; never execute them against main.
- [ ] Report commands/output/RED/GREEN and risks, await serialized commit grant; stage owned paths only.

Example assertions/interfaces for implementer:
```ts
assert.notEqual(mappingObjectId('d1','product','A'),mappingObjectId('d2','product','A'));
assert.equal(convertMappingValue('12.5','number'),12.5);
assert.throws(()=>convertMappingValue('12.5x','number'));
// Apply after check N; a separate Graph command advances N: conflict, zero new source objects.
// Existing source object + public putObject(expectedRevision=current) => rejected SOURCE_OBJECT_READ_ONLY.
// Graph commit succeeds, PG outcome UPDATE throws: result remains committed; explicit reconcile repairs PG.
```

## Task 2 — Data-center integration, governance, strict host/client

**Own:** new services/http-data-mapping-service.ts; features/data/DataMappingPanel.tsx, MappingRunPanel.tsx, mapping-data.css (focused additional UI helpers allowed); mapping tests; necessary DataCenterPage/DataDatasetPanel/SemanticDataExplorer and strict semantic HTTP source DTO parser; client.tsx service lifecycle; semantic-api-host.mjs and host/client tests. DTO files consumed, not edited. No backend/tools edits.

- [ ] RED strict DTOs, request/run/model/outcome consistency, unknown no retry, fixed routes/cookie/identity/size, service/account switch and late checks/outcomes hidden, old import/navigation retained, invalid/recheck/ready/apply/unknown workflows.
- [ ] Six named workspaces; keep old assets/source/file+HTTP paths; source management inside integration plus object mapping. Governance actual issue runs, recheck prefilled with current complete snapshot; run center actual mapping receipts plus source dataset links; data services visibly unavailable. No arbitrary JSON editor, fake count or autoapply.
- [ ] Wizard source version→active target model/type→identity+property conversion mapping→persisted preflight. Show total/valid/create/update/issues and explicit truncation; problems row/field/messages, source snapshot link. Recheck produces new run and resolved/remaining/unmatched; do not mark deleted rows fixed. Explicit confirm only ready/canAct. Preserve locally known committed/unknown if metadata read lags; offer explicit receipt reconciliation.
- [ ] Source-owned semantic objects show source snapshot/run provenance and immutable-source label, including historical versions. Reject public DTO extra keyDigest/rawkey fields. UI never obtains backend tokens/namespace/credentials.
- [ ] Host allows only exact new routes/methods and validates bodies; for apply/reconcile validate MappingOutcome op=`mapping-${id}` and receipt expected kind/entity/rev. Dispatched unconfirmed response→originalop unknown; explicit known HTTP errors preserved; no retries. Requests64KiB/results2MiB/no redirects.
- [ ] GREEN focused+old semantic/data/host regressions; frontend/integration typechecks/build. Actual browser on new preview belongs Task3. Report coverage+output; await commit grant.

## Task 3 — Safe migration, real HTTP source, actual account/Graph/UI evidence

**Own:** new tools/ontology-mapping-acceptance/**; ignored .local/ontology-mapping-acceptance and isolated build outputs. No product code changes; send defects to owners. Controller owns final docs.

- [ ] RED guards reject main DB/config/workspace/namespace, wrong runtime IDs/roles, occupied ports, forged owned process, config drift. Register synthetic fixture only127.0.0.1:56658, API56657/UI56656; exact source allowlist+IP, no broad private-network exception. Save process receipt immediately on spawn, windowsHide. Every state-changing helper validates actual effective config before stop/start/query.
- [ ] Read existing G2 guarded private plan only for DB target/auth trusted CA/keys; new workspace/namespace/bootstrap/vault/token/accounts and new private config. Do not alter G2 config/preview. Inspect helper before first schema write, then apply only0017 SQL to the exact dedicated test DB; no CREATE/DROP DB or role/password changes. Capture formal source tables count/digests before/after.
- [ ] Actual GoTrue admin/restricted/denied accounts, actual platform HTTP source+copydataset+sync. Bad price blocks preflight and Graph remains empty. Fixture new data→new complete snapshot→recheck resolved/ready→official UI explicit confirmation→2 source objects and provenance independent PG/Graph readback. Old snapshot unchanged; duplicate check/apply stable. Actual host response matches direct operation data.
- [ ] Prove ordinary putObject/source forging rejected, crossworkspace/current session/role revocation, stale Graph/input/mapping body. Atomic failure leaves no domain changes/marker. Native relation can pin source-object history through existing API.
- [ ] Real Neo4j confirmed-commit response loss→HTTP unknown→restore config bytehash→explicit reconcile committed, one revision/marker. Real PG status update failure after Graph commit→HTTP committed, PG pending→remove only owned failing trigger in testDB→reconcile repairs status. Scope fault overrides to owned loopback listener and fixed verified upstream.
- [ ] Build/restart only new owned official host/API; fresh Playwright browsercontext, actual login, current screenshots desktop+phone+governance+source history, precise source+host+servedclient hashes. Preserve failed attempts and resources; root runs full suites once final product code stabilizes, not every worker.
- [ ] Guard/focused checks then report; serialize commit. Bind captured WIP content to finalcommit via source hashes without falsely claiming oldreceipt capturednewHEAD.

## Controller completion

Each task spec+quality review, at most5 fix rounds with scoped re-review; one strongest-model whole-branch review. Root writes curated verification/merge-main receipt/CI billing evidence/screenshots and updates roadmap status; no source fixes by controller. Preserve all ignored runtime evidence. Main and old preview unchanged during this next round. End with module demonstration and actual limits, then integrate only within user-authorized scope.
