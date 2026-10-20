# Task 3 / A3 implementation report

Base: `60f8f7a7b3da8c0ee0d56d1535d31c50dbaab0df`. Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`.
Final commit: `44d830fd6c0824fd8d08c267f657a944a40ff9b5` — `fix(ontology): read file bindings from canonical persisted datasets`. Tracked worktree clean after commit; this report remains in the existing ignored SDD evidence directory.

## Delivered

- Manual bindings without binding.assetRef follow the registered entity/source to persisted canonical datasets; automatic bindings use the same resolver. No read invokes parsing or copies fact rows into entity.records.
- Alias canonicalization, workspace/SHA/sheet/header/column/explicit row-bound checks, actual stored counts, asset enabled checks, exact metadata column coordinates, property-ID typed mapping, original numeric lexical strings, and row provenance are shared.
- Draft returns mapped SourcePreview rows plus optional per-source totalRows/complete. File local/published DTOs retain localData.files/tables/pagination and sources=[].
- Manual files join existing adoption descriptors. Existing unbound text/adoption evidence is retained. Attachments are not required to read stored rows.
- New releases pin canonical references/ranges in server-owned `release.boundFilePins`, plus localSource. The user definition snapshot remains unchanged by data resolution. Published inline/file reads consume frozen sources and the matching server pin. Existing old releases with pins embedded in snapshot references remain readable and are never rewritten. Legacy files without verifiable frozen source definitions fail unavailable rather than borrow today's file configuration.
- Automatic binding repair no longer overwrites reviewed existing keys/mappings/provider pins.
- Same canonical dataset/sheet aliases merge only when mappings/identity agree. Different ranges remain distinct source plans; full scan deduplicates identical SHA/sheet/original-row coordinates only if mapped physical column coordinates, keys, fields, raw values, and typed values agree. Conflicts fail explicitly. Mapping array order is immaterial.
- Bounded previews cannot prove unions of distinct ranges. They set localData.boundDataComplete=false/status unavailable while retaining readable file pages. A minimal dsh summary guard consumes boundDataComplete, preserving unknown totals.
- Full scans reject unbound, unavailable, incomplete/saved-sample, missing-field, inconsistent row-count, invalid typed values and limit violations. Successful result includes distinct row count and missing/duplicate business identity evidence; true empty is zero.
- Data read authorization happens before metadata/rows, inside the same transaction; shared authorization locks remain held. Repository reader handles cannot escape the callback. Existing legacy full-data and hidden-field checks/revision recheck remain.

## Reusable APIs (final signatures)

Exported from `backend/src/ontology/bound-data.ts`:

```ts
interface BoundSelection {
  objectId: string;
  mode: 'draft' | 'published';
  version?: string;
}
openBoundObjectReader(
  tx: OntologyTransaction,
  context: {
    scope: RuntimeConfig;
    snapshot: OntologySnapshot;
    assertDataRead: () => Promise<void>;
    assertActive: () => void;
  },
  selection: BoundSelection,
): Promise<BoundObjectReader>;

interface BoundObjectReader {
  revision: number;
  modelVersion: string | null;
  sources: BoundSourcePlan[];
  readPage(sourceKey: string, page: {offset: number; limit: number}): Promise<BoundRow[]>;
  scan(
    options: {batchSize?: number; maxRows: number},
    consume: (batch: BoundRow[]) => Promise<void>,
  ): Promise<{
    scannedRows: number; totalRows: number; complete: true;
    duplicateRecordIds: string[]; missingIdentityRows: number;
  }>;
}
```

Exported method on `OntologyRepository`:

```ts
withBoundObjectReader<T>(
  selection: BoundSelection,
  consume: (
    reader: BoundObjectReader,
    tx: OntologyTransaction,
    snapshot: OntologySnapshot,
  ) => Promise<T>,
): Promise<T>;
```

`BoundRow` exposes recordId, optional updatedAt, values, rawValues, missingFields, canonicalRowId, provenance `{dataSetId?,sha256?,sheet,originalRow?,bindingIds,sourceId}`, and identityStatus `present|missing`.
`BoundSourcePlan` exposes key/bindingIds/source IDs/labels/entity, file|inline kind, available|unavailable status/error, nullable totalRows, complete, original|saved-sample|inline scope, missingFields, optional canonical ID/SHA/table metadata/file descriptor. Returned plans are cloned; mutating the public source list cannot redirect internal reads.

Task6 should call repository.withBoundObjectReader, validate its query and maxRows=50000, then collect predicates/page/exact sums during a single awaited scan. Do not aggregate preview values or plan totals, and do not use typed JS numbers for exact decimal sums; use file rawValues.
Task8 may call openBoundObjectReader directly with its already-authorized Tx, scope/snapshot and lifecycle guard after establishing its Shared→session→ontology→proposal/state lock order. This function does not open another transaction/connection or grant application write authority.
The direct caller owns transaction lifetime and must close its assertActive guard in finally. Repository wrapper does this automatically. Every scan/read/callback must be awaited before transaction completion.

## RED evidence

All DB commands used PowerShell `$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'` and generated `test-bound-<UUID>` or the existing UUID fixture scopes. All DB suites ran sequentially (`--test-concurrency=1` for multiple files).

1. `npx tsx --test tests/bound-data.test.ts`: initial RED, 0 pass/1 fail, actual draft status `empty`, expected `available` for five persisted rows and empty entity.records.
2. Same command after first implementation: local invalid-current-source RED, actual `empty`, expected `unavailable`; then fixed coverage propagation.
3. `npx tsx --test tests/bound-data.test.ts tests/file-bindings.test.ts`: 10 pass/1 fail, automatic repair overwrote manual sourceKey, mappings and missing assetRef; then preserved reviewed definitions.
4. `node --test integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs`: 50 pass/2 fail (child + parent), incomplete bound union returned 5 instead of null; then added consumer guard.
5. `npx tsx --test tests/bound-data.test.ts`: escaped reader RED `Missing expected rejection`; Drizzle allowed reads after callback completion. Added explicit lifecycle guard.
6. Same command: missing columns in empty table RED `empty` instead of `missing-field`; added source-level schema evidence and scan rejection.
7. Same command: reversed but equal overlapping mappings RED `BOUND_OVERLAP_AMBIGUOUS`; normalized comparison field order while retaining physical column coordinates.
8. Same command: explicit foreign workspace reference RED `available` instead of `unavailable`; added reference workspace validation (all SQL was already workspace-scoped).
9. `npx tsx --test --test-name-pattern='published inline source rows' tests/modeling.test.ts`, with the old current-source line temporarily restored: 0 pass/1 fail, `['changed']` instead of `[0,false,null]`; restored frozen-source fix.
10. `npx tsx --test tests/bound-data.test.ts`: unbound scan RED `Missing expected rejection`; added `BOUND_OBJECT_UNBOUND`.

## GREEN evidence

Full relevant suite:

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npx tsx --test --test-concurrency=1 tests/bound-data.test.ts tests/file-bindings.test.ts tests/modeling.test.ts tests/modeling-repository.test.ts tests/recognition-api.test.ts tests/recognition-data-store.test.ts tests/recognition-local-sources.test.ts tests/data-repository.test.ts tests/recognition-engine-database.test.ts
```

Result: **76 tests passed, 0 failed**, exit 0, about 43 seconds. Includes real DB/API, persisted file aliases/ranges, 105 rows and decimal lexical precision, 2 releases and restart, enabled/disabled/empty/missing/SHA/workspace/range checks, hidden fields/live revocation, original attachment independence, single/composite/unresolved recognition identities, retained text evidence, RLS, CAS and before/after preservation inventories.

After final DTO typing and retaining existing SourcePreview metadata/inline updatedAt:

- `npx tsx --test --test-concurrency=1 tests/bound-data.test.ts tests/modeling.test.ts`: **40 passed**, exit 0.
- `node --test integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs`: **52 passed**, exit 0.
- Backend `npm run typecheck`: passed, exit 0.
- Workbench `npm run typecheck`: passed, exit 0.
- `git diff --check`: passed.
- New real DB regression is in `backend/package.json` test:db; file-bindings regression is now in test.

First broad suite had 68 passes and 3 engine-process startup failures. `npm run check:engine` reproduced ENGINE_FAILED independently of DB/reader. This checkout had no `.local/engine-python-deps`; existing `npm run setup:engine` installed pinned dependencies only into this ignored worktree directory. Subsequent `npm run check:engine` and all three engine DB regressions passed. Pip reported unrelated pre-existing global mcp dependency warnings, but performed the requested --target install successfully; no system package/service/database reset occurred.

## Changed files

- backend/src/ontology/bound-data.ts (new)
- backend/src/ontology/repository.ts
- backend/src/ontology/modeling.ts
- backend/src/ontology/file-bindings.ts
- backend/tests/bound-data.test.ts (new)
- backend/tests/modeling.test.ts
- backend/tests/file-bindings.test.ts
- backend/package.json
- frontend/packages/workbench/src/contracts/ontology-local-sources.ts
- frontend/packages/workbench/src/contracts/ontology-modeling.ts
- integrations/dsh-workbench/src/metaontoos-chart-host.mjs (minimal coverage consumer guard)
- integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs

## Self-review / boundaries

- No original-file parsing in read paths, duplicate persisted rows, public query endpoint, application write API, cloud deployment, push, shared restart, reset, or primary-checkout edit.
- `maxRows` bounds examined source rows before overlap deduplication. Thus a union smaller than the budget can still be rejected if its overlapping input plans exceed the budget; this is intentional bounded work, never a partial “complete” aggregate.
- Scan callbacks may see earlier batches before a later invalid/ambiguous row rejects. Query consumers must return/commit results only after scan success. Future business writes must complete the scan and reject missing/duplicate identities before mutations.
- Legacy inline values preserve existing 0/false/null semantics. Exact original lexical decimals are available for persisted file strings; already-numeric legacy JSON values cannot recover precision lost before persistence.
- Numeric/boolean file values validate and convert; textual/date/enum/reference values retain source strings. Platform-maintained unmapped fields remain absent, with no fabricated defaults.
- Legacy file releases lacking frozen sources are conservatively unavailable; no name/SHA-first/current-source guessing. Inline-only legacy fallback is retained.
- Per-source counts and local file tables are not additive across overlapping ranges. Only successful scan returns the proven union count. Existing adoptions/text descriptors remain evidence, not a second fact array.
- Manual file descriptors without task metadata use the registered source label and neutral table/size metadata; canonical persisted identity/coordinates are authoritative.
- Self-review checked publication pin isolation, full-data authorization before reads, lifecycle closure, alias/range deduplication, zero vs unknown, backwards DTO fields, no mutation of platform properties, and explicit CI script inclusion.

## Review fix round 1 — two Important findings

Fix commit: `29719257dda12fcb08f672de091d1f26c98e5469` — `fix(ontology): separate release pins and verify final preview coverage`. Tracked worktree clean after commit; staged whitespace validation passed.

Reviewed `task-3-review.md` and the ledger ruling. Both findings reproduced on the committed A3 code using the expanded real UUID DB regression. No additional agents, shared resources, primary checkout edits, push or deployment.

### RED

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npx tsx --test --test-concurrency=1 tests/bound-data.test.ts
```

Final RED run: 9 pass / 4 fail (3 failing child assertions plus parent), exit 1:

- Manual publication state: actual `modified`, expected `published`.
- Automatic publication state: actual `modified`, expected `published`.
- Preserved full-range receipt (5 rows) + currently bound partial range (3 rows): the actual registered dsh tool returned 8, expected null.

The tool regression calls the production persistence and preview implementations, then serves those exact production model/preview envelopes over local HTTP to the actual registered `metaontoos_object_instances` tool. Only HTTP transport/session admission are test fixtures; it does not claim full browser/account acceptance. A positive control without the retained receipt returns 3, preventing a false pass from unrelated consumer rejection. Both local and new published production envelopes are tested. Test receipt/task rows belong only to its generated UUID workspace and are cleaned in finally.

An earlier fixture attempt correctly hit historical-source validation when it removed an automatic source after publication. The test reset now retains additional registered source evidence; production validation was not weakened.

### Implementation

1. Completeness now checks the final advertised files after canonical dataset resolution, including preserved receipt files. Every advertised dataset/sheet must be among the bound reader's canonical facts and have original/full scope. Different dataset ranges for the same SHA/sheet make the preview count unknown. Receipts, historical ranges, and text evidence are retained. The original source-only range map was removed. For the reproduction, files still contain `[5,3]`, local/published `boundDataComplete=false`, tool `totalRows=null`, and reader scan `totalRows=3`.
2. Server-owned pins now live in optional `OntologyRelease.boundFilePins`, outside `release.snapshot`. Publication no longer enriches snapshot bindings/source entities, or rewrites shared draft sources. No fields are ignored by `objectPublicationState`/modelDiff; these functions remain unchanged, so real definition edits still compare normally.
3. Published reader prefers the matching `boundFilePins` entry, verifies its binding/source/entity relationship, and resolves it using the same workspace/SHA/sheet/range/enabled/full-data checks. Older releases without the new field continue through frozen snapshot references. Old releases are immutable.

New persisted format:

```ts
interface OntologyFileBindingPin {
  bindingId: string;
  sourceId: string;
  sourceEntity: string;
  assetRef: {
    provider: 'local-file';
    taskId: string; fileId: string; dataSetId: string; sha256: string;
    sheet: string; adoptedAt: string;
    range: {
      sheet: string; headerRow: number; rowStart: number; rowEnd: number;
      columnStart?: number; columnEnd?: number;
    };
  };
}
// OntologyRelease.boundFilePins?: OntologyFileBindingPin[]
```

The exported reader/repository API signatures do not change. Downstream query/write services must continue to use the reader; they should not resolve pins from raw definitions themselves.

### GREEN

- Backend: `npx tsx --test --test-concurrency=1 tests/bound-data.test.ts tests/modeling.test.ts tests/file-bindings.test.ts` — **48 passed**, exit 0.
- Workbench: `node --test tests/object-publication.test.mjs tests/object-publication-ui.test.mjs` — **19 passed**, exit 0.
- Root: `node --test integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs` — **52 passed**, exit 0.
- Backend and workbench `npm run typecheck` — both exit 0.
- The expanded bound-data suite itself has **13 passing tests**, including local/new-published actual tool-consumer coverage and immediate manual/automatic published state.
- Manual and automatic publication leave draft definitions and source metadata unchanged. Automatic publication also verifies prior releases and other objects' drafts are unchanged. Dataset, range, and mapping edits still yield modified.
- Per review instruction, the 76-test broad suite was not repeated.

Fix files: backend/src/ontology/bound-data.ts, backend/src/ontology/repository.ts, backend/tests/bound-data.test.ts, frontend/packages/workbench/src/contracts/ontology.ts. No new public endpoint, application write authority, or weakening of source comparison/authorization.
