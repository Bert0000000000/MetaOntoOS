# Task 3 / A3 re-review — fix round 1

Reviewed base `44d830fd6c0824fd8d08c267f657a944a40ff9b5` → head `29719257dda12fcb08f672de091d1f26c98e5469` in `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`. HEAD verified; tracked worktree was clean. Review date: 2026-10-20.

## Verdict

**Approved within the requested two-finding re-review scope.** Spec verdict: **PASS**. Code quality verdict: **PASS**. Both original Important P2 findings are **ADDRESSED**. New fix-caused findings: **Critical 0, Important 0, Minor 0**.

This is a scoped source and regression-evidence review, not new runtime, browser, hosted CI, or deployment acceptance.

## Finding 1 — retained adoption 5 + current binding 3

**ADDRESSED.** `backend/src/ontology/repository.ts:178-203` now collects the canonical available binding dataset/sheet keys, retains receipt descriptors, adds missing bound descriptors, and then checks completeness against the final advertised file collection after alias resolution. Any advertised dataset/sheet outside the binding fact set, different dataset range for the same SHA/sheet, unavailable dataset, or non-original table scope makes `boundDataComplete=false`.

This closes the original producer gap: the preserved 5-row full-range receipt and the 3-row current binding remain visible, but their union cannot be presented as a complete count. The existing repository preview changes the envelope to unavailable, and the actual dsh summary consumer requires completeness before summing. The bound reader still operates on the current binding and can scan 3 rows.

The regression at `backend/tests/bound-data.test.ts:204` exercises real persistence/repository output in local and newly published modes through the registered `metaontoos_object_instances` tool, preserving both file counts `[3,5]` and asserting `totalRows=null`, `boundDataComplete=false`, and a 3-row bound scan. Its no-receipt positive control asserts 3, avoiding a vacuous pass due to unrelated rejection. Only HTTP/session fixtures are substituted. Existing canonical preview deduplication handles repeated aliases of the same dataset.

## Finding 2 — newly published object immediately modified

**ADDRESSED.** `backend/src/ontology/repository.ts:92-96` stores resolved read references in server-owned `release.boundFilePins`; it no longer enriches snapshot bindings or frozen source definitions. `objectPublicationState` and `modelDiff` remain unchanged, so normal user-definition comparisons retain source, range and mapping changes.

Regressions at `backend/tests/bound-data.test.ts:65` and `:186` assert immediate `published` and `hasUnpublishedChanges=false` for manual and automatic binding publication. They also compare draft working definitions and sources before/after publication, preserve prior releases and the other object’s draft, and assert `modified` for dataset, range and mapping edits. The pre-existing later-source-change/new-repository published-read check continues to cover frozen reading and old release preservation.

## Concrete boundary checks

- **Pin relationship:** Pins are produced only after the draft reader resolves a complete available file plan. Each merged plan expands back to every original binding ID; the pin records that binding’s own source ID and entity and clones the canonical reference/range. Published selection at `backend/src/ontology/bound-data.ts:71-81` finds the binding pin and rejects source/entity mismatch. Canonical dataset, workspace, SHA, sheet, enabled-state, range, stored-count and full-scope checks still run. File references without sidecar pins retain the prior frozen-snapshot compatibility path.
- **Immutability and authority:** `applyModelingCommand` clones the input model; only the appended new release receives sidecar pins. `validateTransition` delegates to `checkTransition`, which compares the complete releases array, including extension fields such as `boundFilePins`, and rejects client draft-save changes. Import marks history as imported rather than formal. No new client path to modify formal pins was introduced. Older releases are neither migrated nor rewritten.
- **Reader input nonmutation:** The new reader branch only selects a pin and constructs a local reference array. It does not assign into the binding, frozen source, pin or snapshot. Public plans are cloned. Repository historical local-source enrichment already works on a clone of `release.localSource`; new final-coverage flags and canonical IDs are written into those read DTOs, not the stored release.
- **Scope:** No changes to public endpoints, application write authority, source diff exclusions, authorization gates or transaction lifecycle were introduced. No fix-caused regression was identified in the inspected boundaries.

## Validation and limits

Read the task brief, original review, Fix round 1 report, and complete supplied four-file diff; inspected only the related publication comparison, transition guard, pin reader, preview normalization and dsh count consumer. Fresh `git diff --check 44d830fd6c0824fd8d08c267f657a944a40ff9b5 29719257dda12fcb08f672de091d1f26c98e5469` completed with exit 0.

The reported 48 backend tests, 19 publication/UI tests, 52 host tests and both typechecks were reviewed as implementer-reported evidence, not rerun or independently claimed as fresh passes. Their new assertions directly address the two reproduced failures. No unanswered concrete boundary concern required another DB experiment or broad test run.

No implementation edits, commits, subagents, service actions or shared-data mutations. This review document is the only output written.
