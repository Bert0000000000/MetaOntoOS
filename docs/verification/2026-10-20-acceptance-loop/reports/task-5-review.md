# Task 5 / B2 review

## Spec Compliance

- ❌ Issues found. The central explicit link-existing workflow is implemented, but two producer-to-consumer gaps remain: canonical source alias reuse fails confirmation, and multiple explicit receipts for the same target/task/file lose selected-sheet coverage during aggregation.
- Reviewed base `552a2493448f02aefa4b3b6130fe60483715e290` → head `7d8ba4368564f97aca15e0674556e542e25099f4`, using the supplied task brief, implementation report and diff.
- ⚠️ The browser test exercises production React/HTTP/proxy modules against a local DB with synthetic connection authorization and controlled candidates (`backend/tests/ontology-link-browser.test.ts:16`, `:33`, `:48`). This supports B2 component integration, not real GoTrue login or native Agent execution. Those remain Task 9; Task 6 query acceptance is also outside this gate.
- ⚠️ Reported suite counts, RED/GREEN chronology and cleanup audit were evaluated alongside the committed tests; the suites were not rerun. The screenshot was not independently inspected. No claim of full branch or production acceptance is made.

## Strengths

- Explicit discriminated selections are carried through strict nested decision validation, review serialization, durable confirmation and adoption receipts. Link selections reject a replacement definition (`frontend/packages/workbench/src/contracts/recognition-draft.ts:8`, `backend/src/recognition/domain.ts:98`, `backend/src/recognition/workflow.ts:23`).
- Link planning resolves target property IDs and checks source origin, type compatibility, provenance mappings, duplicate targets and required source properties without writing the target definition (`backend/src/recognition/link-existing.ts:31`). The domain test checks deep equality of target objects, releases and original task input (`backend/tests/recognition-link-existing.test.ts:24`).
- Confirmation and adoption both validate persisted data, and adoption compares the server-created plan fingerprint before mutation (`backend/src/recognition/repository.ts:102`, `:172`). The DB test includes invalid fifth-row data, task/model CAS, metadata tampering, receipt replay and permission revocation (`backend/tests/recognition-link-database.test.ts:40`).
- B1 registration is a prerequisite; there is no nested registration transaction or post-confirmation registration. UI confirmation refreshes task/model and returns to review when either revision changed (`frontend/packages/workbench/src/features/ontology/recognition/RecognitionReview.tsx:162`).
- The new receipt marker explicitly prevents name-based binding inference for receipts that reach repair intact (`backend/src/ontology/file-bindings.ts:66`). The single-candidate partial-sheet and missing-binding cases have tests (`backend/tests/recognition-link-existing.test.ts:73`, `backend/tests/recognition-link-database.test.ts:73`).

## Issues

### Critical (Must Fix)

- None found.

### Important (Should Fix)

#### P2 — Canonical alias reuse is rejected by the confirmation validator

- **Location:** `backend/src/recognition/link-validation.ts:19-27`; producer: `backend/src/recognition/link-existing.ts:48-54`.
- `linkExisting` deliberately recognizes an existing binding under another source ID when that binding resolves to the same canonical dataset and sheet. With identical source key and mappings, it returns that binding ID without creating another binding. `validateLinkedData` then finds a registered source and requires the returned binding to have exactly that source ID. A valid reused alias binding consequently produces no `binding`, causing `LINK_SOURCE_CHANGED`.
- **Minimal input:** one registered file source `canonical` with task/file provenance, an existing source `existing-alias` pointing at the same dataset/SHA/CSV table, and one existing `reviewed-binding` from that alias to `orders`. Both its source key and mappings exactly match the requested link selection. The alias source itself need not carry the new task's provenance.
- **Expected:** reuse the reviewed binding, validate its authoritative canonical source/range/mapping through A3, and allow the no-op confirmation/adoption without altering that binding.
- **Actual focused reproduction:** `linkExisting` returned `["reviewed-binding"]`, binding count remained `1`, then `validateLinkedData` threw `LINK_SOURCE_CHANGED` after one dataset metadata lookup, before A3 scanning.
- **Impact:** a valid existing binding blocks B2. The message directs the user to reprepare/register, but registration already exists and does not resolve this source-ID mismatch.
- **Fix direction:** reconcile selected registered sources with adopted binding IDs by verified canonical dataset/sheet/range identity, then pin and validate the actual binding and its source/entity references. Preserve checks against wrong datasets, incompatible ranges and conflicting mappings. Add a focused alias reuse confirmation/adoption regression.

#### P2 — Same-file receipts for multiple linked candidates discard explicit selected sheets

- **Location:** new per-candidate capture at `backend/src/ontology/local-sources.ts:9-26`, incompatible aggregation at `backend/src/ontology/local-sources.ts:56-57`; affected consumer: `backend/src/ontology/repository.ts:148-160`, especially `:155-158`.
- B2 allows several candidates to link to one existing target. Capture emits one `CapturedLocalSource` per candidate, each containing only its explicitly selected sheets. When two candidates use different sheets of the same task/file, both entries have the same target/task/file and adoption timestamp. `localSourceInformation` deduplicates only by `[taskId,fileId]` and retains the first entry; the second selected sheet and its explicit-only policy coverage disappear from the aggregated result.
- **Minimal input:** one adoption result with two linked candidates, both targeting `target`; both receipt files use `taskId: "task"`, `fileId: "file"`, the same dataset/SHA/timestamp and `bindingPolicy: "explicit-only"`. First receipt selects `January`; second selects `February`. Each has its own reviewed binding.
- **Expected:** the aggregate retains both selected sheets and their exact reviewed metadata. If the February binding later disappears, `bindAdoptedFiles()` must require explicit review, just as the single-candidate test does.
- **Actual focused reproduction:** `localSourceInformation` returned `actual: ["January"]` against `expected: ["January","February"]`; the surviving file retained `explicit-only`.
- **Downstream consequence established by code:** an intact February binding can temporarily contribute a synthesized `plan.file` through `repository.ts:183-184`, but this has no explicit receipt marker. Once that binding is absent, there is no plan to synthesize and no retained February receipt for `ensureFileBindings` to inspect. The repair path silently omits the missing reviewed binding instead of raising `EXPLICIT_BINDING_REVIEW_REQUIRED`. This also weakens source coverage readback after binding removal.
- **Fix direction:** preserve every explicit receipt scope through aggregation, or merge only compatible dataset/range scopes while retaining the union of explicitly selected sheets and the explicit-only policy. Do not merge incompatible ranges or rewrite historical receipts. Test two candidates from different sheets of the same file linked to the same target, then remove only the second binding and verify repair rejects without mutation.

### Minor (Nice to Have)

- No additional blocking or polish requests.

## Checks and review boundaries

- Read requirements before implementation claims and diff. The initial diff tool output was truncated; subsequently read the omitted intervals in bounded chunks. No separate full reread of changed files was performed.
- **Named risk: authorization bypass through no-op reader callbacks.** Focused check of unchanged `backend/src/ontology/repository.ts:69` confirmed `withRecognitionTransaction` applies full-data access inside the authorized model transaction before invoking the new validator. Authorization transport coverage beyond the synthetic/local tests remains Task 9.
- **Named risk: partial or invalid scans authorizing confirmation.** Focused check of unchanged `backend/src/ontology/bound-data.ts:39-48`, `:101-120`, `:152-175` confirmed numeric/boolean rejection, count/range validation, complete-source checks, scan-cap rejection, overlap handling and duplicate/missing identity detection. No suite rerun was needed.
- **Named risk: actual reused binding identity differs from registered source identity.** Inspected the dataset lookup at `backend/src/data/file-store.ts:40-41` to construct a narrowly scoped validator reproduction. The reproduction used a stub for exactly that metadata lookup; it did not contact a DB and does not claim independent A3 scan acceptance.
- **Named risk: explicit-only metadata is lost between capture and repair.** Checked unchanged receipt aggregation and `bindAdoptedFiles` call chain, and the remainder of `ensureFileBindings` whose function was cut off by diff context. Its legacy branch preserves existing bindings but creates missing ones by inference; it relies on explicit receipts surviving aggregation.
- **Cut-off UI function check:** read the `accept`/`persist` context omitted at the beginning of the `RecognitionReview` hunk to check whether the new pre-confirmation refresh loses unsaved decisions. Same-generation review decisions remain in `reviewRef` through `mergeReview`; no finding raised.
- Ran only two new targeted, in-memory `npx tsx` reproductions for the unanswered alias and multi-candidate receipt doubts above. Both exited 0 and printed the concrete failing behavior. No existing tests were rerun; no source, index, HEAD or database was changed.
- The test fixtures use generated workspace UUIDs and scoped cleanup. The implementation report candidly separates its synthetic browser path from later identity/native acceptance. Its statement that canonical reuse is a no-op is contradicted by the alias reproduction above; its single-candidate repair evidence does not cover the second finding.

## Assessment

**Task quality:** Needs fixes.

**Reasoning:** The primary workflow and its persistence, CAS, source-only mutation and authorization boundaries are well covered. The two new path combinations above still break valid linkage or discard explicit source coverage, so both spec and quality gates remain blocked until focused fixes and regressions are reviewed.
