# Task 8 / C2 — confirmed application execution and durable audit

Status: DONE_WITH_CONCERNS (existing frontend warnings and Task9-owned live browser/native/dedicated-DB evidence remain outside C2).
Base: `b7f4c13c086b462fbbbf5490091a686466d0602a`.
Implementation: `c801c40e046add0168200fe6772ba05ca72776d1` — `feat(application): execute confirmed object updates with durable audit`.
Initial delivery final SHA: `8841e055ea9c0d2cc4fc6000e04cd44bc5485a8e` — `fix(application): verify live sources before advertising execution`.
Final SHA after review round 1: `fa93cf5e1065ee45e90b38268140f8098b2d3397` — `fix(application): serialize object writes and reject stale decisions`.
Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`.
Branch: `codex/acceptance-loop-fixes`.

## Delivered and evidence

- Registered `platform-property-update@1` is the only execution provider. Actions use a separate typed `execution` annotation; existing source `providerId` retains its descriptive/source-reference meaning.
- Proposals and confirmation write application metadata/audit only. They never insert object state or change canonical source facts. Execution consumes one complete B3/C1 scan within the application's SQL transaction, validates the entire target set, then performs C1 CAS.
- Actual production HTTP account API, platform sessions, restricted PostgreSQL, browser host handler and private runtime broker were exercised. Five persisted CSV rows have total `550001`; `amount > 100000 AND payment = 未付款` gives only `001/005`, exact amount `220001`; confirmation leaves zero state rows; first success persists only those two as `待复核`.
- Same-cookie Agent ingress can propose but cannot confirm or execute at either the private broker or backend. Human host confirmation succeeds using that same account cookie.
- Source values are compared before/after success; they are unchanged. Reconstructed application/server and object queries read the persisted result. This is a new local app instance, not restarting shared services.
- Tests prove exact-key receipt replay, changed payload conflicts, fresh-key terminal refusal, stale revisions, changed entire matching set, duplicate identity outside matching filter, current roles/hidden/own scopes, group membership, changed policy, proposer grant removal, current session revocation and expiry after a lock wait, SQL rollback and immutable actual-result audit, RLS, and formal withdrawal versus pending draft deletion.

## Task9 API and typed service

Contract files:

- `frontend/packages/workbench/src/contracts/application.mjs`: shared runtime validators, trusted header constant and bounds.
- `frontend/packages/workbench/src/contracts/application.d.mts`: all DTOs and `ApplicationService`.
- `frontend/packages/workbench/src/contracts/ontology-modeling.ts`: `ActionDefinition.execution?: ExecutionBinding | null`.

Backend routes (all require the host bearer, a real platform account cookie, and trusted ingress):

| Method | Backend | Browser host | Input / result |
|---|---|---|---|
| POST | `/api/application/capability` | `/metaontoos-platform/application-api/capability` | `ApplicationSelection` → `ApplicationCapability` |
| POST | `/api/application/proposals` | `/metaontoos-platform/application-api/proposals` | `ProposalInput` → `ApplicationView` |
| GET | `/api/application/proposals/:uuid` | `/metaontoos-platform/application-api/proposals/:uuid` | `ApplicationView`, including result and at most 100 audit entries |
| POST | `/api/application/proposals/:uuid/confirm` | `/metaontoos-platform/application-api/proposals/:uuid/confirm` | `ProposalDecision` → `ApplicationView` |
| POST | `/api/application/proposals/:uuid/execute` | `/metaontoos-platform/application-api/proposals/:uuid/execute` | `ProposalDecision` → `ApplicationView` |

**There is no proposal list endpoint in C2.** `GET /api/application/proposals` is not admitted by the private broker. Task9 may add its separately authorized bounded list for the formal list/refresh UI; do not manufacture an unbounded wildcard.

```ts
interface ApplicationSelection {
  objectId: string; version: string; actionId: string; flowId: string;
}
interface ProposalInput extends ApplicationSelection {
  filters: ObjectFilter[];              // B3 bounded AND predicates
  parameters: Record<string,string|boolean>;
  idempotencyKey: string;
}
interface ProposalDecision {
  digest: string;                      // exact server-displayed proposal digest
  revision: number;                    // pending=0, confirmed=1, terminal=2
  idempotencyKey: string;
}
interface ApplicationService {
  capability(selection: ApplicationSelection, signal?: AbortSignal): Promise<ApplicationCapability>;
  create(input: ProposalInput, signal?: AbortSignal): Promise<ApplicationView>;
  read(id: string, signal?: AbortSignal): Promise<ApplicationView>;
  confirm(id: string, input: ProposalDecision, signal?: AbortSignal): Promise<ApplicationView>;
  execute(id: string, input: ProposalDecision, signal?: AbortSignal): Promise<ApplicationView>;
}
```

The input is the direct JSON body, **not** `{request:...}`. Unknown body keys, supplied identities/targets/before values/policies/channel/session age, query strings and encoded/alias paths are rejected. UUID path values use canonical UUID syntax. Definition/version selection is explicit; missing fields do not default to the current release.

`ApplicationView` is `{proposal,audit}`. `proposal` contains:

- `id,status,revision,digest,request,createdAt,expiresAt,amount`
- `proposer:{accountId,principalId,invocation:'human'|'agent'}`
- `targets[]:{businessIdentityKey,canonicalRowId,revision,before,after,relevant,definitionFingerprint,identitySchemaFingerprint,platformSchemaFingerprint}`
- `pins:{definition,sources,provider,policy,policyId,policyVersion}` — independent fingerprints, not one conflated version.
- `confirmation:null|{accountId,principalId,sessionId,at,expiresAt,digest}`
- `result:null|{executionId,finishedAt,errorCode,changes[]}`; changes contain C1 identity/revision/values/time.

`ApplicationAudit` records UUID, proposal, event, current actor/account/ingress, timestamp, digest, safe error code and an immutable copy of the actual execution result. Proposed/confirmed events have null result. No cookie/provider credentials are exposed.

Capability response is `{status,code,humanConfirmationRequired:true,provider?}`. Current executable definition/policy plus successful bounded full identity scan gives `executable`; no executable binding with readable data gives `queryable`; no bound data gives `definition-only`; unsupported definitions, withdrawal, missing policy, disabled/incomplete/ambiguous data give `unavailable`. Capability scans are separate read-only requests, never evidence reused as execution authority. An executable capability does not bind future parameters/targets; proposals and execution independently validate their current inputs.

Limits: body 16 KiB, response 2 MiB, targets maximum 1000, full scan B3 maximum 50000 source rows. Target overflow rejects; there is no page-size truncation. Amount uses exact B3 decimal accumulation and must round-trip exactly through the Shared numeric permission interface; unsupported amounts reject. `maxAmount` remains an automatic approval threshold. Actual human confirmation is still mandatory both below and above it.

## Task9 editor / provider contract

```ts
execution: {
  provider: 'platform-property-update',
  version: 1,
  resourceId: 'application',
  assignments: [
    {propertyId:'review', value:'待复核'}
    // or {propertyId:'review', parameter:'status'}
  ],
  preconditions: [
    // {propertyId:'payment', op:'eq', value:'未付款'}
  ],
  amount: {kind:'sum', propertyId:'amount'}
  // or {kind:'nonmonetary'} (explicit zero monetary basis)
}
```

Parameters must also exist on the action's existing `parameters` array, with the same platform `propertyId`, matching property type and `required:true`. All declared parameters must be used by supported assignments. No arbitrary assignments are accepted outside that published binding. Numeric platform values/parameters are fixed decimal **strings**, not JSON numbers; C1 date/enum/boolean/required/type validation applies.

Shared model validation checks binding shape, property ownership/types, literals, parameter linkage and numeric amount property. Runtime revalidates the frozen contract. `execution:null` explicitly disables it; omission preserves it. `save-definition` treats **only `actions.execution`** as a complete typed replacement when supplied, permitting atomic sum→nonmonetary and literal→parameter switches. Unrelated discovery extension objects continue recursive preservation.

Supported flow: one action, optionally one start and/or one end, exactly linear linked `nextIds`. Multiple actions, branches, loops, condition steps, executable URLs/scripts/external providers and free-text step `condition/inputs/outputs` are unavailable. Nonempty action `precondition` prose and flow `endCondition/exceptionPath` prose are conservatively unsupported; the editor must clear those descriptive executable conditions when configuring the supported structured path. They are never interpreted.

C1 identity/default UI contracts remain exactly those in `task-7-report.md`. A runtime-enabled exact-tuple identity is required for execution. A new version is never silently substituted for the requested pinned version. Current formal deletion blocks older releases; removing only the draft remains pending-deletion and does not withdraw the formal release.

## Trusted ingress and service exports

`APPLICATION_INGRESS_HEADER = 'x-metaontoos-application-ingress'`.

- Browser handler supplies `human`; private broker supplies `agent`.
- Caller channel/identity headers cannot establish the channel. Both external handlers reject caller marker/identity headers. The broker forwards only its own established account cookie and host bearer; it never forwards a caller marker.
- Backend first authenticates the private host bearer and resolves the account cookie. It then requires exactly `human` or `agent`, rejects extra identity/path declarations, and always refuses Agent confirm/execute, even with a valid human principal/cookie.
- Confirm and execute require current human group membership; execute requires the **same confirming account** through a fresh current platform session. It need not be the exact original session; old confirmation session metadata is audit evidence, not reusable authority.
- No account-auth configuration/evidence means refusal; no operator fallback.

Exports:

- `backend/src/application/repository.ts`: `ApplicationRepository(config)` with `capability/create/read/confirm/execute(actor,...)/close`; `ApplicationActor={identity:VerifiedIdentity,invocation:'human'|'agent'}` is built only at the authenticated controller boundary.
- `backend/src/application/controller.ts`: `applicationController(repository)`, wired in actual `app.ts`.
- `backend/src/application/provider.ts`: `PROVIDER`, `resolveProvider`, `assignments`, deterministic canonical fingerprint helpers.
- `backend/src/application/authority.ts`: current complete read and execution-policy admission helpers.
- `integrations/dsh-workbench/src/application-api-host.mjs`: `applicationApiPrefix`, `createApplicationApiHandler`, `registerApplicationApiHost`; wired in **both** `src/host.mjs` and `src/personal-runtime-gateway.mjs`.
- Broker exact allowlist: POST capability, POST proposals, GET single canonical proposal UUID. No confirm/execute/result/audit wildcard. Result/audit is included only via the authorized proposal read.

Task9 owns the frontend HTTP service implementation, native tool registration, visible editor/forms/list/detail workflow and real browser/native conversation. C2 does not claim those exist. Curated runtime includes the public `application.mjs` dependency so the extended shared contract imports are available.

## Transaction, authorization, failure and locking

AppTx uses **READ COMMITTED**:

1. Set existing scoped workspace/operator GUCs.
2. Lock persisted Shared workspace FOR SHARE; normalize registry in memory without rewriting it.
3. `assertPersistedCurrentSession` locks/checks the full real session/account evidence. No provider network calls occur under SQL locks.
4. Lock ontology workspace FOR SHARE; lock asset-status workspace advisory key shared.
5. Lock per-account/idempotency key then proposal row; source reader and C1 state run within that same AppTx.
6. Await complete single scan and compare target set, conditions/relevant values, identity/schema/default/revision/definition/source/provider/policy pins.
7. C1 CAS performs sorted state updates within its same-connection savepoint, using trusted verified principal and pre/post authority callbacks.
8. Success receipt + proposal + immutable result audit commit atomically with state; authority/session/confirmation/proposal time gates run after lock waits and at the final successful commit boundary.

Every operation requires current ontology/DATA/application full read, active current member and applicable published policy; execution also rechecks the initiating human's current grants. Explicit deny/own-only/hidden fields fail closed. Published unique policy/group membership uses stable member IDs, not reviewer display names. Protected `application` resource is APP/business. Existing workspaces gain only registry metadata in memory/next authorized save; no grants or policies are silently installed.

Asset lock: `lockWorkspaceAssets(tx,workspaceId,write)` uses `hashtextextended(JSON.stringify(['application-assets-v1',workspaceId]),0)`. Application uses shared mode; supported `DataRepository.save` uses exclusive mode **before lookup/upsert**, covering first-row insertion. Application opens the reader only after lock admission with READ COMMITTED, so waiting behind a first disabled-row insertion sees the committed row. The real deterministic DB test queues a supported first disable before execution and proves no state revision changes. No read-created settings rows.

Nested application savepoint includes scan, C1 CAS, success proposal/receipt/audit. Known validation/CAS/SQL errors roll back it first, then persist failed result/audit in the healthy surrounding transaction. Real `SELECT 1/0` after actual CAS verifies rollback of all changed revisions and durable failed receipt.

A known outer rollback (including revoked/expired admission) may require a fresh healthy evidence transaction. `recordRejectedExecution` can terminalize only the matching confirmed proposal for its exact confirming account/digest/revision; it cannot execute or disclose business values, and cannot overwrite an existing key/receipt. Its audit and receipt preserve safe failure details.

An ambiguous connection/commit response returns HTTP 503:

```json
{"status":"unknown","code":"APPLICATION_COMMIT_UNKNOWN",
 "reconciliation":"read-proposal-and-retry-same-key","message":"..."}
```

No blind new-key execution is authorized. Durable proposal/receipt reconciliation determines whether SQL committed; the local SQL transaction itself remains atomic. Unknown is the requesting client's observation, not a fabricated durable success/failure. The test simulates a connection-loss exception **after a real committed transaction**, verifies unknown transport response, then same-key/read recovery of the single durable success. It is fault injection, not an observed actual network outage.

## Migration and runtime privileges

`0016_application.sql` follows existing max `0015` and adds `metaontoos_application.proposals`, `receipts`, `audit`.

- Workspace FK and application proposal FK only; no FK to rebuilt `ontology.objects`.
- ENABLE + FORCE RLS on all three tables; workspace GUC + existing owner-scoped workspace fence.
- PUBLIC has no schema/table grants; runtime SELECT/INSERT only for audit/receipts, SELECT/INSERT/UPDATE for proposal lifecycle. No runtime audit/receipt UPDATE/DELETE.
- Wired `backend/scripts/migrate-data.mjs`, `configure-ci.mjs`, explicit test scripts and ordered `infra/tencent/migrate.mjs`.
- Ran only `npm run migrate:data`, which verified the existing saved/current Supabase target and applied additive migration under the existing advisory migration lock. No configure-ci against developer DB, reset, drop, deployment, restart or shared data rewrite.

## TDD and verification commands

RED:

1. `backend: npx tsx --test tests/application-domain.test.ts`: **0 pass / 1 fail**, missing shared application module before implementation (`ERR_MODULE_NOT_FOUND`).
2. `METAONTOOS_ACCEPTANCE_MUTATIONS=true; npx tsx --test tests/application.test.ts`: **0 pass / 2 fail**, actual authenticated proposal POST returned 500 `PERSISTENCE_FAILED` before the new application schema migration existed. The isolated fixture was cleaned.
3. `npx tsx --test tests/application-domain.test.ts`: **3 pass / 1 fail** for actual atomic action command switching; merged old amount/assignment discriminator keys caused `应用执行绑定无效`. Fixed only typed `actions.execution` replacement. An earlier test-harness invocation omitted required modeling context; it was corrected before the valid behavior RED.
4. Capability hardening RED: `npx tsx --test --test-concurrency=1 tests/application.test.ts`, expected disabled status `unavailable`, actual `executable`. The subsequent tests in that RED run also refused because the intentional failed assertion prevented re-enabling that fixture asset; all generated workspace rows were still removed in final cleanup. Final capability consumes one read-only successful full scan.

GREEN:

1. Backend relevant sequential regression:

   `npx tsx --test --test-concurrency=1 tests/application-domain.test.ts tests/application.test.ts tests/object-state-domain.test.ts tests/object-state.test.ts tests/object-query.test.ts tests/shared-domain.test.ts tests/shared-api.test.ts tests/account-api.test.ts tests/ai-session-admission.test.ts tests/modeling.test.ts tests/data-repository.test.ts`

   **103/103 passed**, exit 0, ~43 seconds. Log `backend/.local/task8-backend.log`.

2. After actual-result audit change:

   `npx tsx --test --test-concurrency=1 tests/application-domain.test.ts tests/application.test.ts`

   **14/14 passed**, exit 0. Log `backend/.local/task8-final.log`.

3. After capability hardening: same focused command, **14/14 passed**, exit 0, ~11.8 seconds; backend typecheck also passed after it. Log `backend/.local/task8-capability-green.log`. No unrelated DB suite was run concurrently.

4. Host/broker/gateway regression:

   `node --test integrations/dsh-workbench/test/application-api.test.mjs integrations/dsh-workbench/test/personal-runtime-broker.test.mjs integrations/dsh-workbench/test/personal-runtime-gateway.test.mjs integrations/dsh-workbench/test/ontology-api-host.test.mjs integrations/dsh-workbench/test/personal-runtime-image.test.mjs`

   **97 passed, 0 failed, 1 existing skipped** (Windows Unix-umask/mode test), exit 0. Log `.local/task8-integration.log`. Includes 16 KiB/2 MiB bounds, fixed channel, exact routes, payload/identity/encoded-path rejection and admission revocation after upstream response.

5. Backend and workbench `npm run typecheck`: exit 0. Final backend typecheck rerun after the capability change.
6. Workbench `npm test`: **362/362 passed**, exit 0. Existing SVG title multi-child warnings and SSR/localStorage ExperimentalWarning remain; root owns these known Task9 follow-ups. Log `backend/.local/task8-workbench.log`. An initial log redirection used one extra parent directory and did not launch tests; the corrected command produced this actual result.
7. `git diff --check` / staged diff check: exit 0. Existing LF→CRLF normalization notices only.

## Files / cleanup / self-review

New application modules: `authority.ts`, `controller.ts`, `provider.ts`, `repository.ts`; `data/asset-lock.ts`; migration 0016; shared application runtime/TS contracts; application HTTP host; application domain/real DB/API/host/broker tests. Updated only app wiring, data save locking, Shared registry protection, action producer validation/typed replacement, migration/test/build allowlists, and exact broker/gateway/host entrypoints. `git show --stat` lists all 26 initial files and the final capability fix.

All DB fixtures use generated UUID workspace/account/proposal/session scopes. Cleanup is exact workspace equality, child-first receipts→audit→proposals→object_state→asset_settings→identity sessions/accounts→ontology children→Shared children→ontology workspace→Shared workspace; canonical datasets cascade from only that workspace. Test provider/local HTTP servers and repository connections close. No wildcard prefix sweeps, shared services/containers/data deletion, primary checkout WIP edits, official dsh/node_modules writes, push, deployment, or memory update.

Self-review checked: no parser calls in runtime; one full facts scan per proposal/execute; full scan completion before CAS; independent pins; zero state writes before execution; current account evidence rather than stored claim; group IDs; no implicit approval from auto policy; actual executed result retained in append-only audit; live time checks after waits/final commit; first asset settings insert serialization under READ COMMITTED; immutable receipt replay and no fresh-key terminal reexecution; exact Agent confinement; command typed-union replacement; no projection FKs; read-only capability truthfulness.

Evidence limits: identity provider is `identity-provider-fixture.ts`, not live GoTrue; host/broker tests use real production handlers and loopback HTTP, not an official native model conversation or interactive browser. No native tool or UI is claimed by C2. Full backend/native-credential suites against a dedicated DB, real browser/GoTrue/native conversation and UI list/editor/confirmation views are reserved for Task9 under root's dedicated-DB ruling. These are not replaced by the 103 focused passes.

## Review round 1 — two Important findings fixed

Review source: `.superpowers/sdd/2026-10-20-acceptance-loop/task-8-review.md`.
Fix base: `8841e055ea9c0d2cc4fc6000e04cd44bc5485a8e`.
Fix commit: `fa93cf5e1065ee45e90b38268140f8098b2d3397`.

Both findings were valid and reproduced by real DB/API regression tests before the fixes.

### Full-population writer protocol

`openObjectStateSession` now has an explicit fourth trusted argument:

```ts
export type ObjectStateAdmission =
  | {mode:'read'}
  | {mode:'write'; assertWrite:()=>Promise<void>};

openObjectStateSession(
  tx: OntologyTransaction,
  context: {scope: RuntimeConfig; snapshot: OntologySnapshot},
  source: BoundObjectReader,
  admission: ObjectStateAdmission = {mode:'read'},
): Promise<ObjectStateSession|undefined>;
```

Default/read sessions cannot call `compareAndSet`, even after a successful full scan and with a supplied execution callback. They reject `STATE_WRITE_ADMISSION_REQUIRED`; they do not acquire the object writer lock. There is no read→write upgrade after state has already been read.

Writer admission:

1. Captures the trusted `assertWrite` callback and invokes it before lock acquisition.
2. Requires actual PostgreSQL `transaction_isolation = 'read committed'`; a retained REPEATABLE READ snapshot rejects `STATE_WRITE_ISOLATION_REQUIRED`. This prevents the asset-lock-style old snapshot problem for state waiters.
3. Acquires `pg_advisory_xact_lock(hashtextextended(JSON.stringify(['object-state-writer-v1',workspaceId,objectId]),0))` **before the first `object_state` SELECT**.
4. Invokes current admission again after the wait, before reading platform state or scanning the population.
5. Retains the exclusive transaction lock through successful state/receipt/audit commit. Rolled-back savepoint work cannot leave committed business writes. CAS also rechecks the captured admission before/after its write savepoint alongside its execution callback.

The writer key is only workspace/object, independent of version, defaults, identity/schema fingerprint, selected predicate or target keys. Every legal C1 CAS now requires this mode, so disjoint target sets cannot evade it.

The only production writer remains C2 execute. `scan(a,input,assertWrite?)` passes writer admission only for execute's recheck scan. Query/create/capability retain read mode and cannot CAS. Existing order is preserved: Shared → persisted session → ontology → asset status → idempotency/proposal → object writer admission → state SELECT/full scan → sorted state CAS. Full authority/session/proposal/confirmation expiry checks still run after waits and immediately before successful commit.

The deterministic HTTP test first creates one X and four Y rows using actual confirmed platform updates. It then confirms P (X→Y) and Q (Y→X). Both requests complete their **real** outer identity resolutions before a test-only scheduling barrier allows AppTx entry; no identity provider/session implementation is replaced. P is paused after its real full scan. Q is admitted and either completes its scan (old RED behavior) or is observed waiting on the exact object advisory key (fixed behavior). The test then releases P. Fixed result: P succeeds, Q reads the new complete population and fails `APPLICATION_TARGETS_STALE`. Only P changes state revisions; both durable receipts and immutable audits match their actual results; canonical source rows are identical. Waits have explicit deadlines and release paths rather than requiring both scans to finish while a writer lock is held.

### Decision admission before durable attempt

After locking the proposal, execute checks `confirmed`, same confirming account, **exact persisted digest and revision** before entering the savepoint/failure-conversion boundary. A wrong digest, past revision or future revision with a fresh key now returns 409 `APPLICATION_PROPOSAL_STALE`, leaving proposal status/revision/confirmation/audit unchanged, creating no receipt and writing zero state rows. A subsequent correct decision still succeeds.

An admitted attempt records its persisted revision in `admittedRevision`; failure increments that value, never caller input. Expiry/policy/SQL/CAS failures of an exact admitted decision remain durable failed outcomes. Exact-key success replay still returns its original durable receipt.

### Review-round TDD evidence

All DB runs serial, with `$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'`, from `backend`.

RED command:

`npx tsx --test --test-concurrency=1 tests/application.test.ts tests/object-state.test.ts`

Result: **29 tests, 24 pass, 5 fail**, exit 1; failures include the two parent tests plus these three expected child failures:

- Wrong digest expected 409, actual 200 with proposal `failed`, revision 2 and `APPLICATION_PROPOSAL_STALE`.
- Concurrent Q expected `failed`, actual `succeeded`: both disjoint updates committed.
- Default read session expected `STATE_WRITE_ADMISSION_REQUIRED`, actual `Missing expected rejection`.

Log: `backend/.local/task8-review1-red.log`.

GREEN command:

`npx tsx --test --test-concurrency=1 tests/application-domain.test.ts tests/application.test.ts tests/object-state-domain.test.ts tests/object-state.test.ts`

Result: **37/37 passed**, exit 0, ~18.6 seconds. Log: `backend/.local/task8-review1-green.log`.

After adding the same-protocol checks for no advisory writer lock on read sessions and explicit REPEATABLE READ writer refusal:

`npx tsx --test --test-concurrency=1 tests/object-state.test.ts`

Result: **19/19 passed**, exit 0, ~4.6 seconds. Log: `backend/.local/task8-review1-state-final.log`.

Final `npm run typecheck`: exit 0. Final `git diff --check` and staged diff check: exit 0 (normal LF→CRLF notices). No broad suite, UI/warning work, migration or shared service operation was added.

### Test scheduling correction and exact cleanup

Two initial harness attempts stalled because the HTTP second request had not completed real `IdentityService.resolve`: the first execution held Shared while the second resolve needed its existing exclusive Shared lock. The harness was corrected to schedule both real outer resolutions before AppTx; product identity locking was unchanged. These stalled attempts are not counted as RED/GREEN evidence.

Only the generated test process trees rooted at the observed npx PIDs `60516` and `67896` were terminated. Their exactly identified UUID workspaces `app-b2a3910c-00ee-4f72-b9a2-82c7e41886a5` and `app-6b38838c-4f18-45f5-bf25-98d3ace25fa6` were cleaned child-first with explicit equality predicates, then workspace rows. Later successful RED/GREEN fixtures used normal `finally` cleanup. No prefix delete, service/container restart or shared business row cleanup occurred.

Self-review: confirmed the protocol is encoded at C1 admission rather than only the HTTP method, key independence from definitions/predicates, admission before initial state read, current callback after lock wait, default read-only semantics, fresh READ COMMITTED snapshot requirement, error recorder's exact-match guard, and persisted revision derivation even when the success object was temporarily mutated before rollback. Changes are confined to the two runtime modules and their two meaningful real tests. No unresolved review-round issue is known; root owns the scoped independent re-review.
