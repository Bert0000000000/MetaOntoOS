# Task 3 / A3 review

Reviewed base `60f8f7a7b3da8c0ee0d56d1535d31c50dbaab0df` → head `44d830fd6c0824fd8d08c267f657a944a40ff9b5` in the designated acceptance-loop worktree. HEAD was verified. Review date: 2026-10-20.

## Verdict

**Changes required.** The canonical reader and most A3 boundaries satisfy the brief, but two current behavior regressions prevent approval. **Critical: 0. Important: 2. Minor: 0.** No future public query or application-write implementation is required by this review.

## Important findings

### 1. Preserved adoption ranges bypass the completeness check and are counted twice

Location: `backend/src/ontology/repository.ts:185-193` (producer); consumer `integrations/dsh-workbench/src/metaontoos-chart-host.mjs:31-35`.

`boundDataComplete` and the SHA/sheet range conflict map are computed exclusively from `reader.sources`. The function then adds those source plans to `object.files`, which already contains retained adoption descriptors. Consequently, an older full-range descriptor is not compared with a currently bound partial-range dataset. `previewStoredData` deduplicates identical dataset IDs, but these two valid ranges have different canonical IDs. The dsh consumer only checks that every binding has a matching file; it then sums *all* file tables, including the older evidence.

Narrow real-DB reproduction used an independent UUID scope and production persistence/repository functions. The current object had one binding to rows 2–4 (3 records). Its preserved adoption receipt referenced the original rows 2–6 (5 records) of the same SHA and sheet. The actual registered `metaontoos_object_instances.execute` was invoked with the resulting production snapshot and preview (only HTTP transport was substituted with these exact results). Output:

```json
{"scope":"test-review-a3-797d60fc-54bb-4e44-b9f3-c2b06e3c07a7","previewStatus":"available","boundDataComplete":true,"previewRows":[[5],[3]],"readerRows":3,"dshRows":8,"publishedStatus":"available","publishedComplete":true,"publishedRows":[[5],[3]]}
```

This violates the same-fact-set/count boundary, and publishing preserves the inconsistent descriptor collection. Keep adoption/text evidence as required. Establish completeness against the final canonical descriptor collection, or explicitly distinguish evidence from countable bound facts. Until the union and binding coverage are proven, return unknown completeness/count rather than summing these files. Do not fix this by dropping unbound/text evidence. Add a regression covering a retained unbound full-range receipt plus a current partial binding, in local and newly published previews, through the actual dsh summary consumer. The bound reader itself correctly returned 3.

### 2. Adding pins only to the release makes a newly published object immediately appear modified

Location: `backend/src/ontology/repository.ts:93-99`; current consumers `frontend/packages/workbench/src/services/object-publication.ts:81-87` and `frontend/packages/workbench/src/features/ontology/ObjectVersions.tsx:10-14`.

The new publication path adds canonical `assetRef`/`range` metadata only to `release.snapshot.bindings` and frozen source entities. The corresponding draft definitions retain their previous references. `objectPublicationState` compares the complete release snapshot with `objectDraftSnapshot` using `modelDiff`, including these metadata fields. Thus a successful publication with no subsequent edit is immediately classified as `modified`, and the existing versions UI displays “有未发布变更”. This affects the normal manual-binding case and automatic bindings whose release gains range metadata.

A second narrow real-DB reproduction published a manually bound one-row canonical dataset, then called the production `objectPublicationState` on the returned saved model:

```json
{"scope":"test-review-a3-43dbf616-24af-4d8a-8f75-2caf7b6f2a11","status":"modified","hasUnpublishedChanges":true,"diffs":["bindings[b].assetRef","sources[source].entities[CSV].assetRef.adoptedAt","sources[source].entities[CSV].assetRef.fileId","sources[source].entities[CSV].assetRef.range","sources[source].entities[CSV].assetRef.taskId"]}
```

Make publication comparison account for equivalent frozen provenance without weakening actual source/range change detection, or normalize the accepted draft and release consistently during publication. Preserve old immutable releases, reviewed mappings, and other objects' drafts. Do not blanket-ignore assetRef fields or globally rewrite shared source definitions to hide this difference. Add a regression asserting `published`/`hasUnpublishedChanges=false` immediately after publishing manual and automatic file bindings, followed by `modified` for a real source/range/mapping change.

## Reviewed requirements and quality

- Manual bindings without their own assetRef and automatic bindings use `openBoundObjectReader`; source/entity/binding references, workspace, canonical alias, SHA, sheet, column/header bounds and stored counts are checked. Stored reads never reparse attachments. Exact column coordinates are used rather than array position guesses.
- Published readers consume frozen sources. The pure inline preview was corrected to read frozen rows. Legacy inline fallback remains, while legacy files without frozen source evidence fail unavailable. Current asset disable state is checked by the canonical store path.
- Canonical same-dataset/sheet plans merge only for equivalent sourceKey/mappings. Distinct datasets are retained; scans deduplicate overlapping SHA/sheet/original-row coordinates only if key, named mappings, physical columns and mapped values agree. Reordered mappings are normalized. Ambiguous mappings, missing fields, sample scope, invalid values and bounded-work limits fail explicitly. The reader's union logic is sound for the reviewed cases; finding 1 is the later preview/evidence integration.
- File numeric/boolean values are validated; property IDs drive mapped values; raw numeric lexical strings survive for future exact arithmetic. Original `001` identifiers remain text. Legacy inline `0`, `false`, `null` and updatedAt remain compatible. Unmapped platform-maintained properties are not fabricated or written.
- `withBoundObjectReader` uses the existing authorized transaction and closes its lifecycle guard in finally. `requireFullDataAccess` reads/locks shared authorization using the same transaction before metadata/row reads. Hidden-field restrictions remain. The default no-op private guard is confined to internal awaited preview/publication calls. Direct exported callers must supply and close their own lifecycle guard as documented.
- Local/published file DTOs remain `localData.files/tables/pagination` with `sources=[]`. Existing adoption/text evidence remains present. Draft fields retain source metadata and add optional counts/completeness.
- The dsh completeness flag is actually consumed by `instanceSummary`, and its guard regression uses the registered tool. However, the producer fails to set the flag for finding 1.
- `backend/package.json` adds the new bound-data suite to `test:db` and file-binding tests to `test`. `.github/workflows/ci.yml` runs both with `METAONTOOS_ACCEPTANCE_MUTATIONS=true`, and runs the integration test glob including the chart-host test. This confirms script inclusion, not a hosted CI run.

## Validation scope and cannot verify

The supplied diff was reviewed once; the initially truncated middle was retrieved separately. Outside-diff inspection was limited to named risks: canonical persistence/preview helpers, permission/lifecycle code, frozen-source publication/comparison, receipt retention, relevant regression cases, and CI consumers. No tracked implementation, index, or HEAD mutation; no subagents; no service restarts, shared data changes, push or deployment.

The implementer's 76-test broad suite, final 40/52 runs and typechecks were inspected as reported evidence and were **not rerun**. Their original command outputs and cloud/hosted CI execution were not independently verified here. Browser rendering was not rerun; finding 2 verifies the actual state function and the existing UI text consumer statically.

Only the two specific unanswered risks above were exercised with narrow UUID DB fixtures. The successful reproductions supplied small explicit parsed-table fixtures to the real canonical persistence writer; they did not claim to retest file parsing. Two earlier temporary parser-based reproduction attempts failed with `PARSE_FAILED` in the stdin/worker execution environment and cleaned their own scopes; they were not treated as product findings. Both successful UUID scopes were also cleaned in finally. No broad covered DB suites were repeated.

Review evidence distinguishes future API obligations from this task: downstream exact aggregation must use rawValues and await a successful complete scan; downstream writes must reject ambiguous/missing identities and finish validation before mutation. Those later query/write features are not blockers for A3 itself.
