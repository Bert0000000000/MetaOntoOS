# Task 7 / C1 — platform-managed state

> Current C2 handoff amendment (Task8 review round 1, `fa93cf5e1065ee45e90b38268140f8098b2d3397`): `openObjectStateSession` now accepts fourth argument `ObjectStateAdmission = {mode:'read'} | {mode:'write';assertWrite:()=>Promise<void>}`, default read. A read session cannot CAS (`STATE_WRITE_ADMISSION_REQUIRED`). Every legal CAS session must request write admission **before its initial state read**, on READ COMMITTED (`STATE_WRITE_ISOLATION_REQUIRED` otherwise); C1 then takes the workspace/object exclusive transaction advisory lock, independent of version/fingerprint, and rechecks admission after waiting. Query/create/capability stay read-only; C2 execute alone requests writer admission. The API/history below describes the original C1 delivery; use this amendment and Task8 report's “Review round 1” for the current writer protocol.

Status: DONE_WITH_CONCERNS (two existing dedicated-database tests cannot run on this shared local target; C1 focused verification passes).
Base: `38ac8bef2519aea3ad02069fcc75de151de84810`.
Final SHA: b7f4c13c086b462fbbbf5490091a686466d0602a.
Subject: `feat(data): persist platform-managed object state with revisions`.
Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`.
Branch: `codex/acceptance-loop-fixes`.

## Delivered boundary

- Formal object queries compose platform values/defaults onto the single canonical A3 scan before B3 predicates, full-population sums and pagination. Source `rawValues`, persisted dataset rows, SHA and row counts stay unchanged. No parser is invoked by the query/state implementation.
- An absent state row is revision zero. Reads never create state. Only an explicit validated formal default projects a value; otherwise an enabled state session projects `null` and omits its raw value. No example, label, first enum item or familiar status is interpreted as a default.
- Internal transaction-level CAS persists platform-property maps, revisions and actor/time/execution/version provenance. There is no HTTP write route, App runtime, confirmation bypass, reviewed-import endpoint, audit service or end-user execution claim in C1.
- Current ontology/full-data read checks remain on the actual public repository/controller path. Tests cover hidden platform fields, own scope and denied data permission through the current persisted Shared configuration.
- Draft queries retain B3 source-only behavior. Published objects with no enabled identity rule, no non-null default and no prior state retain legacy source-only behavior. In that mode unmapped platform values remain absent and platform predicates fail with the existing missing-value error. A default or existing state without an enabled identity rule instead fails `STATE_IDENTITY_UNAVAILABLE`, never silently ignores state.

## Task 9 producer/editor contracts

Shared contracts are in `frontend/packages/workbench/src/contracts/object-state.ts`, referenced by `OntologyProperty` and `IdentityRuleDefinition`.

```ts
type PlatformValue = string | boolean;
type PlatformDefaultRule = {kind:'literal'; value:PlatformValue} | null;
type IdentityRuntimeRule = {kind:'exact-tuple'; version:1} | null;

// OntologyProperty:
defaultRule?: PlatformDefaultRule;
// Existing IdentityRuleDefinition (reuse existing objectId and keys):
runtime?: IdentityRuntimeRule;
```

Identity rules reuse their existing property-ID `keys`; no second identity registry and no parsing of `OntologyObject.identifier` prose. Exactly one runtime-enabled rule per object is allowed. Keys must be 1–8 distinct required **source** properties of type string, number or boolean. Other runtime kinds/versions, mutable keys, empty/duplicate keys and multiple active rules reject during actual model validation.

Platform values support string, boolean, decimal number encoded as a string, YYYY-MM-DD date, and enum string from the selected semantic version. Reference properties are unsupported for defaults/writes. String values are limited to 4000 code units; required strings cannot be empty. Decimal state/defaults use plain fixed decimal text, no exponent notation, no leading-zero integer forms except zero, and at most 100 digits. No float conversion is used by B3 comparisons/sums. Date values must be real calendar dates. Enum validation resolves `__draft__` while editing, and publication freezes and validates the actual semantic version. JSON number inputs for platform numeric state/defaults are rejected.

`null` clears the **annotation**, not existing business state. Omission preserves the old extension under `mergeExtensions`; editor controls must explicitly submit `defaultRule:null` or `runtime:null`. Both default and identity clear behavior are tested through actual command/patch and publication. A new release clearing the default projects null only where the property has no stored assignment; previously stored values remain. A pinned old release retains its frozen default. Clearing runtime identity while state exists makes the new release's state query unavailable; an authorized old pinned release can still read its compatible state. No old release or stored row is rewritten.

`validateDefaultRule`, `validatePlatformValue`, `validateIdentityRuntime`, and `enumValues` are shared validators. `validateOntologyModel` invokes the annotation validators for working definitions and historical snapshots, so direct model saves, modeling commands and publication checks share the producer boundary. The runtime revalidates frozen defaults, identity and stored/update values.

## Identity, compatibility and bounds

The lossless key is JSON text of an ordered typed tuple:

```json
[["id","string","001"]]
```

`"001"` and `"1"` remain distinct strings. Number identities are normalized with B3 `decimal`/`formatDecimal`; booleans stay booleans. Missing/empty or wrong-typed identities reject. No display names, source row offsets, source keys or prose become the business key.

Every distinct canonical row in the entire successful source scan contributes to the identity uniqueness check, including rows outside all filters/page boundaries. Duplicates reject query/completion and leave CAS disabled. A3's canonical alias deduplication happens before this check.

Fingerprints are SHA-256 of JSON arrays:

- `identitySchemaFingerprint`: `[rule.id, ['exact-tuple',1], orderedKeys.map(p=>[p.id,p.type])]`. Names/prose, release numbers and default changes are excluded. Changing rule identity, key order, key IDs or key types changes the fingerprint and refuses existing state. No implicit migration/rebinding exists.
- `platformSchemaFingerprint`: platform properties sorted by ID as `[id,type,required, sortedEnumValuesOrNull]`. Origin is implicit because only `origin:'platform'` properties enter this list. Adding/removing/retyping/changing requiredness or enum value sets is conservatively incompatible once state exists.
- `definitionFingerprint`: `[identitySchemaFingerprint, platformSchema, sortedPlatformDefaults]`, where a default is canonical `['literal',value]` or null. This detects default changes for future proposals without making persisted assignments incompatible.

Default and runtime object member order is not fingerprint authority. Compatible publication preserves prior values/revisions. A fingerprint does **not** substitute for the pinned object version, source pins, action/provider/policy identity or execution eligibility; Task 8 must preserve those separately.

`OBJECT_STATE_LIMITS={identityBytes:1024,scopeBytes:200}`. These are UTF-8 bytes: lossless tuple ≤1024; workspace and object IDs each ≤200. Runtime checks precede writes; matching named SQL CHECKs keep the composite btree entry bounded. Tests reject random incompressible 1200-character and 400-Chinese-character keys during reads, and successfully CAS/read a 900-character random identity. This addressed the controller's index-size concern without hashing away identity or rebuilding data.

## Task 8 same-AppTx API

Exports in `backend/src/data/object-state.ts`:

```ts
interface StatefulRow extends BoundRow {
  state: {
    businessIdentityKey:string;
    identitySchemaFingerprint:string;
    platformSchemaFingerprint:string;
    definitionFingerprint:string;
    revision:number;
    updatedAt:string|null;
  };
}
interface ObjectStateUpdate {
  businessIdentityKey:string;
  expectedRevision:number;
  values:Record<string,PlatformValue>;
}
interface ObjectStateExecution {
  executionId:string;              // UUID, from the trusted application service
  assertWrite:()=>Promise<void>;    // current application authority/session/policy gate
}
interface AppliedObjectState {
  businessIdentityKey:string; revision:number;
  values:Record<string,PlatformValue>; updatedAt:string;
}
interface ObjectStateSession {
  reader:BoundObjectReader;
  compareAndSet(execution:ObjectStateExecution,
    updates:ObjectStateUpdate[]):Promise<AppliedObjectState[]>;
}
openObjectStateSession(
  tx:OntologyTransaction,
  context:{scope:RuntimeConfig;snapshot:OntologySnapshot},
  source:BoundObjectReader
):Promise<ObjectStateSession|undefined>;
```

Public `ObjectQueryRow` now has optional `state:ObjectStateEvidence`; enabled sessions produce it for every row. For direct session scans the consumer can narrow/cast batch rows to exported `StatefulRow`; the common reader signature remains compatible with B3.

Integration sequence:

1. Establish current trusted actor/session, Shared/ontology/source locks and full ontology/data admission in the caller's AppTx. Use A3 `openBoundObjectReader(tx,...)` with a real lifecycle guard and selected formal version.
2. `openObjectStateSession(tx,{scope,snapshot},source)` resolves that exact release, reads bounded state in the same transaction, validates compatibility and returns a wrapper. Undefined is the explicit legacy mode described above; Task 8 must require a session for platform updates.
3. Call `queryBoundObject(session.reader,input)` for bounded public results, **or** call the wrapper's `scan` exactly once and use B3 `compilePredicates`, `matchesPredicates`, `readExactDecimal`, `addDecimal`/`formatDecimal` for the full proposal target set. The scan wraps the actual A3 scan once, composes defaults/state, and privately retains the validated identity/revision population. Do not call public `repo.queryObject` or open a second transaction from application execution.
4. Await successful scan completion before any write. CAS before completion, after failed scan, after reader closure, against unknown/duplicate targets, or with invalid field/type/revision fails. `readPage` is deliberately unavailable on the state wrapper; a second scan is rejected.
5. Before CAS, Task 8 must compare its frozen target set, predicate, before values, revisions, definition/source/action/provider/policy pins, confirmation and current formal execution eligibility. C1 is intentionally not that application authority.
6. Pass current application admission in `assertWrite`; it runs before mutation and again before the savepoint succeeds. The actor used for `updated_by` comes from trusted scope (`principalId ?? operatorId`), never an update DTO. Task 8 must use its verified account principal and cannot treat this internal compatibility fallback as account authorization.
7. State updates are sorted by lossless key. Revision zero inserts `ON CONFLICT DO NOTHING RETURNING`, refusing a collision; positive revisions update `WHERE revision=expected`. A PostgreSQL **savepoint on the same AppTx** rolls back every state change if any target/SQL/admission check fails, even if the application catches the error. It opens no independent connection/transaction. Execution receipt and audit belong in the surrounding AppTx; session/confirmation expiry must also be checked at its final commit boundary.

The session privately captures input/update copies and rejects parallel CAS calls. Its source lifecycle getter fences escaped sessions. Repeated successful CAS is possible only with new exact revisions and current admission; idempotency and proposal terminal guards are Task 8 responsibilities.

Relevant errors: `STATE_SCAN_REQUIRED`, `STATE_SCAN_REUSED`, `STATE_IDENTITY_UNAVAILABLE`, `STATE_IDENTITY_AMBIGUOUS`, `STATE_IDENTITY_MISSING`, `STATE_IDENTITY_DUPLICATE`, `STATE_IDENTITY_INVALID`, `STATE_IDENTITY_SCHEMA_CHANGED`, `STATE_PROPERTY_SCHEMA_CHANGED`, `STATE_PROPERTY_FORBIDDEN`, `STATE_SCHEMA_INVALID`, `STATE_REVISION_INVALID`, `STATE_REVISION_CONFLICT`, `STATE_EXECUTION_REQUIRED`, `STATE_VALUES_INVALID`, `STATE_LIMIT`, plus A3/B3 source/lifecycle/precision failures.

## Schema, migration and target

Inspected greatest migration: 0014; added `0015_object_state.sql`. Table `metaontoos_data.object_state` has composite workspace/object/identity-fingerprint/lossless-key primary key, platform schema hash, platform-only JSON values, positive safe bigint revision, actor/timestamp, applying execution UUID and object version. Source amounts/payment remain solely in the canonical data store except when explicitly part of a chosen identity tuple.

Workspace FK only. No FK to `ontology.objects`, whose projection is rebuilt on ordinary saves. Real DB tests perform ordinary saves, separately delete dependent draft definitions then the object draft, and verify formal reads/state survive. Draft absence does not withdraw its formal release; C2 must check published-deletion eligibility.

ENABLE/FORCE RLS, workspace GUC/existing owner-scoped workspace fence, no PUBLIC grants, restricted application SELECT/INSERT/UPDATE only, no DELETE. Actual restricted-role RLS denial was checked for cross-workspace inserts and reads; table flags and privileges were read from PostgreSQL.

Wired `configure-ci.mjs`, `migrate-data.mjs`, backend test lists, and Tencent's ordered migration list. `npm run migrate:data` verified Docker project/compose/workdir labels, running loopback port 56422, saved/current Supabase DB URL equality, then used the existing advisory transaction lock. The idempotent runner applied the additive state table/constraints and printed:

`Verified existing Supabase target; data asset settings and object state schemas prepared without copying or rewriting file data.`

No configure-ci invocation, schema reset/drop, deployment, push, service restart, original dsh/node_modules edit or main-checkout WIP copy.

## TDD and verification

RED:

1. `npx tsx --test tests/object-state-domain.test.ts`: 0/3 passed. Default/identity invalid definitions produced `Missing expected exception`; invalid default publication returned `true !== false`.
2. `METAONTOOS_ACCEPTANCE_MUTATIONS=true; npx tsx --test tests/object-state.test.ts`: default projection expected five `未复核` values but got five `undefined`; state module was then absent. The first assertion is the missing behavior, not a mocked response.
3. Enum draft test first failed `默认规则无效：枚举固定定义不可用` because the resolver needed the real `__draft__` marker; corrected and verified actual enum publication freeze.
4. UTF-8 identity boundary test first failed `Missing expected rejection` for a random long key. Added runtime/SQL byte limits; long-key refusal and below-limit actual CAS now pass.

GREEN/final focused:

- `METAONTOOS_ACCEPTANCE_MUTATIONS=true; npx tsx --test tests/object-state-domain.test.ts tests/object-state.test.ts`: **21 tests, 21 pass, 0 fail**, duration 4823.5968 ms.
- Backend `npm run typecheck`: exit 0.
- Workbench `npm run typecheck`: exit 0.
- Workbench `npm test`: **362/362 pass**.
- `git diff --check`: exit 0; only standard checkout LF/CRLF warnings.
- Five real persisted CSV rows sum `550001`; amount>100000 and unpaid returns 001/005 and `220001`, independent of pageSize. Composed review filter returns exactly those two after internal CAS. Numeric platform default `0.1` on five rows sums exactly `0.5` before pagination.
- Source stored rows were serialized before/after and identical; state JSON stores only `{review:'待复核'}` for two targets. New repository instance reads the durable state. This is repository reconstruction, not a restarted shared service.
- Real SQL conflict paths tested, including zero insert collision, changed persisted positive revision, stale second batch target after first mutation, and admission expiry on the post-write gate. All roll back correctly. Escaped-session CAS fails.

Broader regressions and precise limits:

- Full backend `npm test`: **252 total, 250 pass, 2 fail**. Both failures are existing native-credentials tests refusing this shared target with `Dedicated acceptance database required`. No dedicated DB guard was bypassed and no CI=true spoof was used. They are an environment limitation, not a C1 pass claim.
- Full `npm run test:db`: **107 total, 103 pass, 4 fail** initially (three AI-migration subtests and their parent). I incorrectly overlapped it with the full backend run; that migration test fingerprints all Shared rows and observed concurrent generated-test workspace/history writes. All other DB tests passed.
- After both processes finished, serial `METAONTOOS_ACCEPTANCE_MUTATIONS=true; node --test tests/ai-migration.test.mjs`: **8/8 pass**, duration 1843.7637 ms. No further broad suite repeat, per controller instruction.
- Full suite logs remain local in this report directory as `task-7-backend-test.log`, `task-7-db-test.log`, and `task-7-frontend-test.log`. These logs and this coordination report follow existing ignored `.superpowers` convention, outside the implementation commit.

## Cleanup, self-review and limits

New DB tests use only generated `test-state-<UUID>` / `test-state-identities-<UUID>` scopes. Finally cleanup deletes their own state, ontology object/history/draft children, exact workspace, and own Shared history/secrets/workspace in child-first order. Canonical dataset children follow existing workspace cascade. SQL collision probes explicitly roll back their own outer transaction. No prefix sweep or global deletion. Connections close. Final read-only verification returned `{"remaining_state_rows":0}`.

Self-review checked formal-vs-draft resolution, no read-created state, whole-population identity gate, unchanged source facts, exact decimal composition, fingerprint stability and strict incompatibility, explicit null handling, typed enum/default validation, byte-bound/index compatibility, RLS/no projection FK, savepoint atomicity, trusted actor derivation, and finite reader lifecycle.

C1 authorization tests use persisted Shared permissions plus internal `forActor` test binding. C1 CAS tests intentionally supply internal admission callbacks; they do **not** establish application business permission, human confirmation or an audit trail. Real GoTrue, browser/AppPage, Agent-vs-human confirmation, provider registry, action/policy pins, idempotency and immutable execution audit remain Tasks 8/9. No live/cloud acceptance is claimed.

Conservative schema changes need a future explicit migration workflow; this task rejects rather than migrates/rebinds state. Public query remains bounded at 50000 canonical scan work and a 2 MiB response. Historical reads may use compatible pinned releases; future execution eligibility must honor current formal withdrawal separately.

## Implementation files

- `backend/migrations/0015_object_state.sql`
- `backend/src/data/object-state.ts`
- `backend/src/ontology/repository.ts`
- `backend/tests/object-state-domain.test.ts`
- `backend/tests/object-state-fixture.ts`
- `backend/tests/object-state.test.ts`
- `backend/scripts/migrate-data.mjs`
- `backend/scripts/configure-ci.mjs`
- `backend/package.json`
- `frontend/packages/workbench/src/contracts/object-state.ts`
- `frontend/packages/workbench/src/contracts/object-query.d.mts`
- `frontend/packages/workbench/src/contracts/ontology.ts`
- `frontend/packages/workbench/src/contracts/ontology-modeling.ts`
- `frontend/packages/workbench/src/services/ontology-service.ts`
- `infra/tencent/migrate.mjs`
