# Task 6 / B3 — controlled object queries and exact aggregates

Base: `b948b6f2c244f3477a809bb9601bbbc5dad9c97f`.
Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`.
Branch: `codex/acceptance-loop-fixes`.
Final commit: 38ac8bef2519aea3ad02069fcc75de151de84810 — `feat(ontology): query object rows with exact filtered aggregates`.

## Delivered

- Exact read-only `POST /api/ontology/objects/query`, authenticated with the current actor, explicitly classified as ontology read. The backend also checks DATA/full-data authorization inside the existing single workspace transaction; hidden fields, own scope and denied data access fail closed. Account sessions are checked again after query completion.
- Request envelope is exactly `{request: ObjectQuery}`. Caller identity headers, extra keys, query strings, encoded/traversal route aliases and unsupported grammar are rejected. No raw SQL, expressions, executable JS, dataset override or write action is accepted.
- Public repository method `OntologyRepository.queryObject(input:unknown):Promise<ObjectQueryResult>` validates input and opens exactly one `withBoundObjectReader` transaction. It does not load a separate model/preview, invoke a parser or copy persisted facts.
- `queryBoundObject(reader,input)` evaluates against the actual selected version's schema and canonical full scan. Canonical aliases and equivalent overlaps retain A3 deduplication; any later scan error rejects the entire query. Success counts/sums are independent of the returned page.
- Exact decimal comparison and summation use lexical `row.rawValues` and bigint arithmetic. `0.1+0.2='0.3'`; all five fixture rows sum to `'550001'`; amount strictly greater than `100000` AND unpaid matches two rows totaling `'220001'`.
- Native `metaontoos_object_query` is registered by the existing chart host, so the existing desktop and personal runtime boot paths both install it. The actual managed employee catalog, instructions and skill content include the tool, property-ID discovery and honest completeness rules.
- Browser host and personal broker admit the exact POST only, with the common bounded request grammar. Native session checks run before/after network awaits. Broker capabilities/grants are rechecked after upload and response buffering; original capability rotation and A1 account-authoritative error distinction remain intact.
- Curated personal runtime build allowlist includes the new query host and shared runtime contract. No official dsh package or node_modules was changed.

## Public contract

Shared runtime exports in `frontend/packages/workbench/src/contracts/object-query.mjs`; TypeScript declarations and DTOs in adjacent `object-query.d.mts`:

```ts
interface ObjectFilter {
  propertyId:string;
  op:'eq'|'gt'|'gte'|'lt'|'lte';
  value:string|number|boolean;
}
interface ObjectAggregate {propertyId:string;op:'sum'}
interface ObjectQuery {
  objectId:string; mode:'draft'|'published'; version?:string;
  filters?:ObjectFilter[]; page?:number; pageSize?:number;
  aggregates?:ObjectAggregate[];
}
validateObjectQueryShape(input:unknown):ValidatedObjectQuery;
validateObjectQueryEnvelope(input:unknown):ObjectQuery;
// Also exports objectQueryParameters (native JSON schema) and OBJECT_QUERY_LIMITS.
```

`mode` is required; `version` is allowed only for published mode. Omitted published version resolves the current formal release; the actual version is returned as `modelVersion`. Draft returns `modelVersion:null`.

Default page=1/pageSize=50. Page=1..50000, pageSize=1..100. At most 10 filters (AND) and 10 distinct numeric sum properties. Property IDs must exactly belong to the selected object's version; labels/keys are not aliases. Numeric properties support all five operators with decimal string or finite JSON number input; other supported types (string/date/enum/reference/boolean) support typed equality only. Numeric strings are recommended. There is no null operator, grouping, arbitrary ordering or free-form expression.

Every referenced filter/aggregate property must be mapped by every selected source, including empty sources. Unmapped platform properties do not receive inferred defaults. Source null/missing/malformed numeric values reject rather than becoming zero; aggregate inputs are validated even on nonmatching rows. Empty complete mapped sources or zero matches legitimately return a count of 0 and requested sums `'0'`.

Success DTO:

```ts
interface ObjectQueryResult {
  objectId:string; mode:'draft'|'published';
  modelVersion:string|null; revision:number; readAt:string;
  complete:true;
  page:number; pageSize:number;
  totalRows:number; matchingCount:number;
  rows:ObjectQueryRow[];
  sums:Record<string,string>; // property ID -> normalized exact decimal
  fields:{id:string;key:string;name:string;type:string;origin:string}[];
  evidence:{
    scannedRows:number;totalRows:number;complete:true;
    duplicateRecordIds:string[];missingIdentityRows:number;
    sources:{
      key:string;bindingIds:string[];sourceId:string;sourceEntity:string;
      kind:'file'|'inline';dataSetId?:string;sha256?:string;scope:string;
    }[];
  };
  limits:typeof OBJECT_QUERY_LIMITS;
}
```

Rows retain A3 recordId/canonicalRowId/typed values/rawValues/missingFields/identityStatus/provenance and optional updatedAt. Pagination limits only `rows`; both counts, identity evidence and sums cover the completed scan. Read-only duplicate/missing business IDs remain explicit evidence and do not erase facts; later business execution must reject unsafe identities.

Transport routes:

- Backend and personal broker: `POST /api/ontology/objects/query`, `{request:ObjectQuery}`.
- Browser host: `POST /metaontoos-platform/ontology-api/objects/query`, same envelope.
- Native tool: `metaontoos_object_query.execute(ObjectQuery, exec)`, same result DTO.

No frontend AppPage was introduced (Task 9).

## Bounds and precision

`OBJECT_QUERY_LIMITS` is returned in each success:

```text
maxFilters=10 maxAggregates=10 maxRows=50000 maxPageSize=100
requestBytes=16384 responseBytes=2097152
decimalDigits=100 decimalScale=100 decimalExponent=100 sumDigits=110
```

The reader's budget limits examined source rows before overlap deduplication. Overlapping plans whose combined work exceeds 50000 are rejected even if their final union would fit. Both 50000 successful persisted inline rows and 50001 refusal are covered.

Input decimal lexical text <=220 characters, decimal fractional digits <=100, absolute exponent <=100, resulting scale <=100, resulting coefficient <=100 digits. Bigint accumulation is normalized after addition and bounded to 110 coefficient digits; mixed extremes may overflow that coefficient bound and are rejected without rounding. Output omits exponent notation and unnecessary trailing zeros, normalizes negative zero, and never silently truncates.

Unsafe integer JSON filter arguments are rejected; exact large values must be strings. Existing legacy inline JSON numbers cannot regain precision lost before persistence; the calculation is exact over their persisted lexical representation. File rawValues retain the stored original decimal strings. `rows.values` remains A3's typed representation (numbers may be IEEE rounded); consumers requiring exact numeric detail must use `rows.rawValues`, and sums already use rawValues exclusively.

Validation/precision/source overflow, unavailable/foreign/disabled/incomplete sources and response-size errors are errors, never successful complete zero totals. Relevant codes include INVALID_OBJECT_QUERY, QUERY_PROPERTY_INVALID, QUERY_VALUE_MISSING, QUERY_VALUE_INVALID, QUERY_DECIMAL_INVALID, QUERY_DECIMAL_OVERFLOW, QUERY_RESPONSE_LIMIT, BOUND_SCAN_LIMIT, DATA_INCOMPLETE, ASSET_DISABLED and inherited A3 ambiguity errors.

## Same-AppTx downstream handoff

New exports in `backend/src/ontology/object-query.ts`:

```ts
interface ExactDecimal {coefficient:bigint;scale:number}
validateObjectQuery(input:unknown):ValidatedObjectQuery;
decimal(value:string|number):ExactDecimal;
addDecimal(a:ExactDecimal,b:ExactDecimal):ExactDecimal;
compareDecimal(a:ExactDecimal,b:ExactDecimal):number; // -1, 0, 1
formatDecimal(value:ExactDecimal):string;
compilePredicates(
  properties:OntologyProperty[], filters:ObjectFilter[],
):CompiledPredicate[];
matchesPredicates(
  row:Pick<BoundRow,'values'|'rawValues'>,
  predicates:CompiledPredicate[],
):boolean;
readExactDecimal(
  row:Pick<BoundRow,'values'|'rawValues'>, propertyId:string,
):ExactDecimal;
queryBoundObject(
  reader:BoundObjectReader, input:unknown,
):Promise<ObjectQueryResult>;
```

`compilePredicates` itself validates the bounded filter grammar and property/type semantics. `matchesPredicates` validates all referenced fields even when an earlier predicate is false. Do not manufacture `CompiledPredicate` or `ExactDecimal` objects from caller JSON; create them through these validated functions.

A3 `BoundObjectReader` now additionally exposes:

```ts
readonly selection:BoundSelection;
readonly fields:OntologyProperty[];
// Both are getter-produced clones and reject access after reader closure.
// Each BoundSourcePlan additionally exposes mappedPropertyIds:string[].
```

Existing preview/publish signatures and source/pin logic remain unchanged. Mutating returned selection/field copies cannot redirect subsequent reads.

C1/C2 integration without nested transactions or a second scan:

1. Establish the existing authenticated AppTx, shared/session/source/version locks and lifecycle guard. Call A3 `openBoundObjectReader(tx,context,selection)` directly, not public `repo.queryObject`.
2. Use its actual `fields` to call `compilePredicates`. Validate requested sums against those fields as numeric. Public query additionally requires source mappings for every used field; C1 may instead explicitly compose authorized platform defaults/state for platform-origin fields in its trusted service.
3. Call `reader.scan({maxRows:50000}, async batch=>...)` once. In each batch, C1 can load/compose its same-AppTx platform state onto separate in-memory row values/rawValues while retaining original source evidence; do not mutate persisted source rows. Use `readExactDecimal` to validate all requested numeric inputs, then `matchesPredicates` for the combined row, then `addDecimal` for matching values.
4. C2 can collect **every** matched row/identity/revision inside that same scan callback. This path has no public pageSize truncation. It should validate identity evidence and expected revisions after the scan successfully completes, before applying any writes. Any exception discards the collected candidates/totals. Callback delivery before a later scan failure is not completeness proof.
5. `queryBoundObject` is the ready-made source-only evaluator for consumers that need the public bounded result and no state overlay. It itself opens no transaction, never rereads sources, and awaits successful scan completion before constructing its result.

The DB test exercises `openBoundObjectReader + queryBoundObject` within an existing repository transaction and obtains the exact expected result. State/business mutations are intentionally not implemented here.

## TDD / test evidence

All DB commands run from `backend`, with `$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'`, explicit generated UUID scopes and sequential DB files. PowerShell is the requested absolute executable, login:false.

RED:

1. `npx tsx --test --test-concurrency=1 tests/object-query-domain.test.ts tests/object-query.test.ts` before implementation: **0 pass / 7 fail**, exit 1. Missing object-query.ts; `repo.queryObject is not a function`; authenticated query route returned 404 rather than expected 401. Expected missing-feature failures.
2. `node --test integrations/dsh-workbench/test/object-query.test.mjs` before transport/tool implementation: **0 pass / 10 fail**, exit 1. Query tool not registered and both browser host/broker returned 404 instead of 200.
3. Added hardening RED after first implementation: backend focused command **10 pass / 2 fail**. `compilePredicates` did not reject unsupported numeric `ne`; empty unmapped sum incorrectly returned a successful zero. Fixed independent grammar validation and per-source mapped-property validation.

Fixture corrections, not product authorization relaxations:

- Initial frozen-schema test tried deleting/changing the ID of a bound published property and correctly hit existing dependency protection. Updated it to alter the draft label/add a new property and verified frozen fields/IDs reject that draft-only property.
- First combined regression run had **66 pass / 2 fail** (one failed child plus parent): the new full-chain harness accidentally used the central admin host's default native binding for an ordinary read-only account, correctly yielding BINDING_FORBIDDEN. The final harness uses a real personal broker and its live session verification path. No product admission check was weakened.

GREEN:

1. Relevant backend regression command:

   `npx tsx --test --test-concurrency=1 tests/object-query-domain.test.ts tests/object-query.test.ts tests/bound-data.test.ts tests/file-bindings.test.ts tests/modeling.test.ts tests/api.test.ts tests/account-api.test.ts tests/account-authorization.test.ts`

   The combined run passed **all 56 existing regression cases** plus 10 new cases, with only the new fixture issue described above. After its correction, reran only changed query files:

   `npx tsx --test --test-concurrency=1 tests/object-query-domain.test.ts tests/object-query.test.ts`

   Final **12/12 passed**, exit 0 (~9.4 seconds). Includes exact decimals/boundary/page independence, 50000/50001, actual DB mapping/aliases, frozen schema, disabled/foreign/incomplete sources, typed errors, same-AppTx use, copy/lifecycle guards, hidden/own/denied full-data access and full native/broker/API/DB path.

2. Root related integration command:

   `node --test integrations/dsh-workbench/test/object-query.test.mjs integrations/dsh-workbench/test/ontology-api-host.test.mjs integrations/dsh-workbench/test/personal-runtime-broker.test.mjs integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs integrations/dsh-workbench/test/metaontoos-agent-preset.test.mjs integrations/dsh-workbench/test/personal-runtime-image.test.mjs`

   **141 passed, 0 failed, 1 skipped**, exit 0. The exact skip is existing `curated runtime code stays readable by the non-root image user under a private release umask`, gated by `{skip:process.platform==='win32'}`: Unix umask/mode 0644/0755 assertions do not apply on this Windows host.

3. Added oversized-response and query-specific suspend/revoke cases; reran only affected integration files:

   `node --test integrations/dsh-workbench/test/object-query.test.mjs integrations/dsh-workbench/test/personal-runtime-broker.test.mjs`

   Final **64/64 passed**, exit 0. Includes capability rotation during both request upload and buffered response for the new exact query route, all A1 account error distinctions, 16KiB body and 2MiB response bounds, paths/methods/grammar, catalog and source allowlist.

4. Backend `npm run typecheck`: passed, exit 0 (also rerun after final test harness changes).
5. Workbench `npm run typecheck`: passed, exit 0.
6. `git diff --check`: passed; Git reports the existing LF-to-CRLF normalization notice for bound-data.ts, not a whitespace error.

## Evidence classification

- Identity provider: **`backend/tests/identity-provider-fixture.ts` HTTP provider fixture**, not a live GoTrue deployment. It issues test tokens behind the production identity API; no external model or real provider credentials are invoked.
- Account authorization/session persistence: production platform IdentityService, account/session DB tables, SharedRepository and full-data checks, using the fixture-backed verified login and generated workspace.
- Native tool: actual tool registration and direct invocation of its registered `execute` method with a controlled in-memory native agent/session object and production createBindings. **No actual official dsh conversation/model round or browser session is claimed.**
- Tool transport: real loopback HTTP through production personal broker and production Nest/Fastify endpoint, using the fixture-backed platform login cookie and broker capability.
- Facts: real canonical persisted dataset rows and production A3 reader/query services in PostgreSQL; no fake aggregate response in this full-chain test.
- Separate integration tests deliberately use synthetic HTTP payloads to test malformed/error/oversize responses and revocation barriers. No cloud deployment, Docker image build, live browser or Task 9 acceptance is claimed.

## Files and scope

- backend/src/ontology/object-query.ts (new domain/service)
- backend/src/ontology/bound-data.ts (selected schema metadata only)
- backend/src/ontology/repository.ts
- backend/src/app.ts
- backend/tests/object-query-domain.test.ts (new)
- backend/tests/object-query.test.ts (new)
- backend/package.json (domain test in test; DB query test in test:db)
- frontend/packages/workbench/src/contracts/object-query.mjs (new)
- frontend/packages/workbench/src/contracts/object-query.d.mts (new)
- frontend/packages/workbench/src/contracts/metaontoos-agent.json
- integrations/dsh-workbench/src/metaontoos-object-query-host.mjs (new)
- integrations/dsh-workbench/src/metaontoos-chart-host.mjs
- integrations/dsh-workbench/src/ontology-api-host.mjs
- integrations/dsh-workbench/src/personal-runtime-broker.mjs
- integrations/dsh-workbench/scripts/build-personal-runtime.mjs
- integrations/dsh-workbench/test/object-query.test.mjs (new; existing test/*.test.mjs inclusion)
- integrations/dsh-workbench/test/personal-runtime-broker.test.mjs

## Cleanup and self-review

- New DB test always deletes only its exact generated workspace: identity sessions/accounts, asset settings, recognition/draft/model children, ontology workspace, then shared history/secrets/workspace. Dataset/row/alias cleanup follows the existing workspace/dataset ON DELETE CASCADE constraints in 0010_recognition_data.sql. Every cleanup statement is awaited in finally. No test-prefix deletion or sweep.
- Loopback API/provider/broker servers close and connections are disposed; no shared 3103/3104/56422 process is restarted. Existing ignored config is read without printing credentials.
- Self-review checked actual reader scan awaited before return, pagination independent sums, raw decimal source, no default state invention, schema from actual frozen release, copy/lifecycle enforcement, current actor and read-vs-write guard classification, narrow proxy paths, revocation checks, A1 safe errors, curated imports and actual catalog.
- Original definition/source/reference/pin/storage behavior is retained; existing publication/preview/binding regressions pass. Large existing app.ts/controller and broker code were modified only at the exact query integration points.
- Known boundaries are deliberate: maximum scan/precision/response sizes, strict full-data access, legacy preexisting JSON number precision, no state/business writes and no end-user browser/model acceptance in Task 6. No unresolved implementation blocker identified.
