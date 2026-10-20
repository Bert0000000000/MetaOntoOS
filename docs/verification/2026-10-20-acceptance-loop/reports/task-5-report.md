# Task 5 / B2 implementation report

Status: DONE

Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`

Branch: `codex/acceptance-loop-fixes`

Base: `552a2493448f02aefa4b3b6130fe60483715e290`

Final implementation SHA: 7d8ba4368564f97aca15e0674556e542e25099f4

Commit subject: `feat(ontology): link recognized files to existing objects`

## Delivered behavior

- Object candidates have an explicit create/link-existing decision. Omission remains create for existing callers. Existing code/name similarity never selects a target.
- Link decisions survive component edits, autosave, sessionStorage dirty buffers, persisted review, fresh HTTP reads, immutable step-4 confirmation, adoption hash, and idempotent result replay.
- UI shows the existing target, source key, source field to actual target property mapping, candidate/target type and required differences, missing properties as unapplied changes, and untouched platform/derived fields. Link mode hides candidate-definition editing.
- Independent B1 registration is required. An actionable message gives the task ID and data-center registration/readback steps. Confirmation refreshes both task and model before accepting a link decision; task/model CAS remains authoritative. No registration transaction is nested inside adoption.
- Link plans only add bindings. Target objects are deeply unchanged, including IDs, business keys, property order, type/origin/required, identifier, discovery, and extensions. Existing releases are unchanged and bindings remain draft.
- A3 `openBoundObjectReader` runs in the already authorized recognition transaction. Full persisted scans finish before saving confirmation and again before any adoption model mutation. Source identity, canonical dataset, SHA, columns, prepared range/count, source/target mappings, target required fields, and row identity are checked. No parsing or row-copy writes occur.
- Step-4 server `confirmationPlan` fingerprints authoritative source metadata, original candidate provenance, range, and resolved bindings. Adoption recomputes the pin and rejects changes. Existing authorization executes before even a committed receipt replay.
- Same canonical binding plus identical mapping is a no-op. Conflicting mappings fail explicitly, including mixed selections and existing duplicate aliases detected by the A3 reader. No-op model plans preserve the current model revision while still recording the adoption receipt/task completion.
- Relations/parents referring to a linked candidate ID are rejected with `LINK_DEPENDENCY_REVIEW`; the UI also excludes that uncreated candidate from resolved endpoint choices. The user is told to deselect and re-review/reanalyze using final target IDs.
- New link receipts freeze only explicitly selected files/sheets/ranges. Original task candidates/evidence/discovery remain intact. Final mappings are immutable in the receipt snapshot and referenced by `adopted[].bindingIds`.
- New link receipt files have `bindingPolicy: 'explicit-only'`. `bindAdoptedFiles` never infers extra mappings from these receipts. Missing explicit bindings yield `EXPLICIT_BINDING_REVIEW_REQUIRED`, with no mutation. Old receipts and create-mode capture/repair behavior are unchanged.

## Exact public DTO / API / exports

The existing endpoints are unchanged:

```text
POST /api/ontology/recognition/tasks/:id/draft
POST /api/ontology/recognition/tasks/:id/adopt
GET  /api/ontology/recognition/tasks/:id
```

They continue through the existing narrow ontology host proxy. Both upload and native-conversation tasks reach the same review UI and server protocol. No official dsh files were changed.

`frontend/packages/workbench/src/contracts/recognition.ts`:

```ts
interface RecognitionLinkSource {
  fileId: string;
  sheet: string;
  sourceKey: string;
  mappings: {
    candidatePropertyId: string;
    targetPropertyId: string;
    sourceField: string;
  }[];
}
type RecognitionDecision =
  | {mode: 'create'}
  | {mode: 'link-existing'; targetObjectId: string; sources: RecognitionLinkSource[]};
type RecognitionAdoptionSelection =
  | {candidateId: string; mode?: 'create'; definition?: RecognitionCandidate['definition']}
  | ({candidateId: string} & Extract<RecognitionDecision, {mode: 'link-existing'}>);
// Existing fields retained:
RecognitionReviewDraft.decisions?: Record<string, RecognitionDecision>;
RecognitionWorkflow.confirmationPlan?: string; // server-computed, not accepted from caller
RecognitionAdoptionInput.selections: RecognitionAdoptionSelection[];
RecognitionAdoptionResult.adopted: {
  candidateId: string;
  kind: RecognitionCandidate['kind'];
  id: string; // targetObjectId for link-existing
  mode?: 'create' | 'link-existing';
  bindingIds?: string[];
}[];
```

Link-existing selections do not accept `definition`, dataSetId, assetRef, identities, or executable content. Draft decisions allow incomplete choices so they can be restored; final business validation rejects incomplete/unresolvable choices.

`contracts/recognition-draft.ts` adds:

```ts
validRecognitionDecision(value: unknown): value is RecognitionDecision;
recognitionReviewSelections(review: RecognitionReviewDraft): RecognitionAdoptionSelection[];
```

`contracts/ontology-local-sources.ts` adds `LocalFileSource.bindingPolicy?: 'explicit-only'`.

`backend/src/ontology/local-sources.ts` keeps old callers compatible and adds optional selection scope:

```ts
captureLocalSources(
  task: RecognitionTask,
  adopted: RecognitionAdoptionResult['adopted'],
  adoptedAt: string,
  selections?: RecognitionAdoptionSelection[],
): CapturedLocalSource[];
```

New backend helpers:

```ts
// Pure; caller supplies a disposable model clone. Does not edit original candidates.
linkExisting(model, task, candidate, linkSelection): string[]; // binding IDs
// Caller must already own the authorized recognition AppTx.
validateLinkedData(tx, scope, task, input, proposedSnapshot, adopted): Promise<string | undefined>;
```

The `validateLinkedData` callback uses the existing `withRecognitionTransaction` ontology-write/full-data-read gate. It does not open a nested transaction or accept transport-supplied actor/workspace.

## RED evidence

Commands were executed in this worktree, with PowerShell `login:false`. DB tests use `METAONTOOS_ACCEPTANCE_MUTATIONS=true`.

1. Backend `npx tsx --test tests/recognition-link-existing.test.ts`: **0 pass / 3 fail**. Existing domain/workflow strict keys rejected `mode`, target/source selections and review decisions with `请求含有不支持的字段。`. Expected before the protocol existed.
2. Backend `npx tsx --test tests/recognition-link-database.test.ts`: invalid persisted fifth-row number returned **200 instead of 422** on confirmation. Expected before full A3 scan integration. The consequent CAS assertion also failed because that erroneous confirmation advanced the task.
3. Root `node --test frontend/packages/workbench/tests/recognition.test.mjs`: **53 pass / 2 fail**. Restored decisions were `undefined`, and HTTP rejected the new link confirmation as `人工确认记录无效`.
4. Added partial-selection/repair regression: **4 pass / 1 fail**. Capture returned `['CSV', 'Unselected']` rather than only `['CSV']`, proving why new link receipts had to narrow their scope.
5. Added reprepare regression: `npx tsx --test --test-name-pattern='reprepared task' tests/recognition-link-existing.test.ts`: **0 pass / 1 fail**, linked the older `bbbb...` dataset rather than the current `aaaa...` dataset when both registrations retained the same task/file provenance. Current canonical dataset now wins; ambiguity fails closed.

Fixture/invocation corrections, not product failures:

- Initial DB fixture used the wrong `values_json` column; corrected to production `values`.
- Initial cleanup referenced wrong schema/table names, then corrected to child-first exact-scope deletion. The single residual scope is recorded below and was explicitly removed.
- The permission fixture initially emitted an empty grant action list, which shared-domain validation correctly rejected. The fixture now omits empty grants.
- A root-cwd cleanup audit could not resolve backend `postgres`; reran it from backend.

## GREEN evidence

One broader relevant backend regression run, before the final receipt-scope self-review fix:

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npx tsx --test --test-concurrency=1 tests/recognition-link-existing.test.ts tests/recognition-link-database.test.ts tests/recognition-domain.test.ts tests/recognition-workflow.test.ts tests/recognition-review-recovery.test.ts tests/recognition-engine-database.test.ts tests/recognition-code-conflict-api.test.ts tests/recognition-local-sources.test.ts tests/file-bindings.test.ts
```

**31 passed / 0 failed**, exit 0. Covers original guarded create/code-conflict behavior, engine discovery, workflow/recovery, existing local-source compatibility and binding repair.

After the receipt-scope/explicit-repair change, a focused backend regression:

```powershell
npx tsx --test --test-concurrency=1 tests/recognition-link-existing.test.ts tests/recognition-link-database.test.ts tests/recognition-local-sources.test.ts tests/file-bindings.test.ts
```

**21 passed / 0 failed**, exit 0. Tests include actual `OntologyRepository.bindAdoptedFiles()` no-op and explicit rejection after deleting the reviewed binding in the disposable fixture.

Final amended-code backend/browser run:

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npx tsx --test --test-concurrency=1 tests/recognition-link-existing.test.ts tests/recognition-link-database.test.ts tests/ontology-link-browser.test.ts
npm run typecheck
```

**10 passed / 0 failed**, exit 0; backend typecheck exit 0. Real DB/API assertions cover five unchanged persisted rows, lexical decimal `120000.10`, absent platform field values, target deep equality, no second object, original task provenance, registered-source prerequisite, task/model CAS, metadata pins, incomplete/invalid rows, replay after fresh app construction, and revoked ontology/data-read/field access.

Frontend:

```powershell
node --test frontend/packages/workbench/tests/recognition.test.mjs frontend/packages/workbench/tests/recognition-monitor.test.mjs
npm run typecheck --prefix frontend/packages/workbench
```

**64 passed / 0 failed**; typecheck exit 0. After stronger file/target/binding receipt readback checks and human-readable confirmation labels, reran recognition tests: **55 passed / 0 failed**, frontend typecheck exit 0. `git diff --check` is clean.

Browser:

- Production React components, production HTTP services, both production host proxy modules, isolated Nest app and real local DB.
- Both upload and conversation task review paths: explicit target/mappings, close/reopen durable recovery, confirmation, commit, existing object unchanged.
- Intercepted the first actual committed adoption response and returned 503 to the browser. Retry preserved the identical full input/requestId and returned the original receipt. Two tasks produced one binding, one canonical dataset and five rows.
- Browser page errors: none.
- Screenshot inspected: `.superpowers/sdd/2026-10-20-acceptance-loop/task-5-browser/completed.png`.
- This is a synthetic local connection-cookie harness with controlled submitted candidates, not real GoTrue login/native Agent execution or a fully styled product shell. Real account/native acceptance remains Task 9.

The browser test is deliberately named `tests/ontology-link-browser.test.ts`, outside default backend `recognition*.test.ts`. Run explicitly with `npm run test:recognition-link-browser` (plus mutation opt-in). Task 9 should add that script to the browser-enabled CI job after its Chromium/browser-runtime installation, not the source-only backend job.

## Changed files

- `backend/package.json`
- `backend/src/recognition/{domain,workflow,repository,link-existing,link-validation}.ts`
- `backend/src/ontology/{file-bindings,local-sources}.ts`
- `backend/tests/{recognition-link-existing,recognition-link-database,ontology-link-browser}.test.ts`
- `frontend/packages/workbench/src/contracts/{recognition,recognition-draft,ontology-local-sources}.ts`
- `frontend/packages/workbench/src/features/ontology/recognition/{RecognitionCandidates,RecognitionLinkFields,RecognitionReview}.tsx`
- `frontend/packages/workbench/src/features/ontology/recognition/review-state.ts`
- `frontend/packages/workbench/src/services/http-recognition-service.ts`
- `frontend/packages/workbench/tests/recognition.test.mjs`

## Self-review, boundaries and cleanup

- Self-review found and fixed the partial-evidence repair expansion, old-range source selection, malformed-null selection handling, and weaker HTTP source/target binding receipt matching. Each material behavior has focused coverage.
- Target/source type compatibility is intentionally strict. Explicit link mappings accept only `string`, `number`, and `boolean`, and original candidate type must equal target type. **All explicitly mapped `date`, `enum`, or `reference` target properties are rejected**, even when candidate type matches, because this task supplies no validated date normalization, enum domain resolver or object-reference resolver. UI says the named type is not supported for file-link conversion and directs the user to review model differences. Unmapped existing optional date/enum/reference properties and all platform/derived fields are untouched. Required source fields must all be mapped. Old create and unrelated manual/inline paths retain their previous behavior.
- No new target schema attributes are silently added. Candidate/target required differences are shown but target required remains authoritative. Type mismatches and unsupported conversions are rejected; dates/enums/references can be addressed by a future explicitly reviewed conversion capability.
- Full A3 scan includes the target's existing sources. Any incomplete/conflicting existing source conservatively blocks the new link; the error identifies target, source name, sheet, binding IDs and source error/missing fields. Identity duplicates/missing keys also reject. Scan ceiling is 1,000,000 rows; no partial scan may authorize mutation.
- Dependent relation/parent candidates require re-review/reanalysis with actual target IDs. No phantom endpoint or immutable discovery rewrite is allowed.
- The original candidate evidence is preserved in the task. New receipt scope is only the explicit selection, with final mapping in its immutable snapshot. No historical receipt is rewritten and no unselected evidence is advertised as newly bound.
- Existing account-keyed page remount and HTTP signal behavior were preserved; analysis-monitor disposal/revocation regressions passed. Real identity switch acceptance is reserved for Task 9.
- All new write tests use generated UUID workspaces and exact child-first cleanup; no shared services were restarted.
- The initial failed cleanup left only own scope `test-recognition-link-58b61347-1b7a-4bca-9594-05cc69e8d98f`; it was explicitly deleted child-first. Final read-only audit of `test-recognition-link-%` and `test-link-browser-%` returned `[]`.
- No cloud deployment, main push, primary-checkout edits, parser-on-read changes, broad cleanup, official dsh changes or new independent source-of-truth row tables.

## Fix round 1 / independent review P2 findings

Fix base: `7d8ba4368564f97aca15e0674556e542e25099f4`

Fix commit: b948b6f2c244f3477a809bb9601bbbc5dad9c97f

Status: both Important/P2 findings fixed and covered.

### Canonical alias reuse

- Added transaction-private `resolveLinkDataSets(tx, scope, task, model): Promise<Map<string,string>>`. It resolves actual dataset IDs and historical alias IDs through `storedDataSet` under existing authorization. Nothing from this map is accepted from caller DTOs and no reviewed model reference is rewritten.
- Pure `linkExisting`, `adoptRecognitionCandidates`, and `recognitionDraft` now accept an optional private `ReadonlyMap<string,string>` argument. Old pure callers remain compatible. The repository supplies the map only for explicit link confirmation/adoption.
- Planner equality compares resolved canonical dataset IDs, preserving existing binding IDs, source IDs, mappings and extension fields. Old raw dataset alias IDs can refer to the same canonical dataset without creating another binding.
- Confirmation validation uses the actual A3 source plan and its binding IDs to associate selected file/sheet with the reused binding. It pins the actual alias source/entity/binding references, validates exact referenced ranges, and still consumes the complete A3 scan before persistence. It does not compare SHA alone and does not bypass the reader for a no-op.
- Real DB cases cover a different source ID without new-task provenance, and a legacy dataset alias ID stored in both source/entity refs. Both confirm and adopt as no-ops with the original `reviewed-binding` and unchanged ontology snapshot/revision.
- Negative cases replace the alias entity dataset reference with an unavailable dataset, change its range to exclude the saved row, and blank its persisted identity value. All fail before confirmation/model mutation; restored valid data subsequently succeeds.

### Same-file multi-candidate receipt scopes

- `localSourceInformation` now retains each explicit receipt scope using file/task, dataset/SHA, selected sheets/ranges and reviewed-binding metadata. It does not merge incompatible scopes. Equivalent scope dedup retains the existing latest-timestamp behavior.
- Legacy/create-only receipts still use their original file/task dedup semantics. Historical receipts are not rewritten. Existing explicit-only receipts without the new resolved metadata remain readable.
- Two real candidates from January and February of one XLSX file now both retain their exact explicit receipt scopes when linked to one target. No synthesized unmarked file is needed to recover February's coverage.
- After deleting only February's binding, the aggregate still advertises both immutable evidence scopes. `bindAdoptedFiles` rejects with `EXPLICIT_BINDING_REVIEW_REQUIRED` and leaves the model unchanged. Equivalent tests cover deleting the reused alias binding.
- A pure regression retains two incompatible same-file ranges, both with and without different dataset IDs, and verifies that input adoption history is untouched.

### Final additive DTO/export changes

`RecognitionAdoptionInput` and its strict nested selections are unchanged; callers cannot send canonical refs, `sourceBindings` or `reviewedBindings`.

New server-generated output shape in `contracts/recognition.ts`:

```ts
interface RecognitionResolvedSource {
  fileId: string;
  sheet: string;
  dataSetId: string; // resolved canonical ID
  sha256: string;
  range: Omit<RecognitionSelection, 'fileId'>;
  bindings: {
    id: string;
    sourceId: string; // actual reviewed alias source ID when reused
    sourceEntity: string;
    sourceKey: string;
    mappings: {propertyId: string; sourceField: string}[];
  }[];
}
RecognitionAdoptionResult.adopted[number].sourceBindings?: RecognitionResolvedSource[];
LocalFileSource.reviewedBindings?: RecognitionResolvedSource[];
```

`validateLinkedData` still returns the confirmation fingerprint but also populates the disposable adopted plan's `sourceBindings` from A3-resolved bindings. Only a completely successful scan lets that plan become a persisted receipt. `captureLocalSources` stores only corresponding file/sheet scopes as `reviewedBindings`.

The HTTP receipt consumer validates resolved file/sheet, canonical dataset/SHA, registered provenance/range, exact binding IDs/source IDs/entity/key/mappings and request selections. Real DB receipts are fed through the actual `createHttpRecognitionService` consumer. Tampered canonical IDs, source IDs and ranges reject. Old receipts without `sourceBindings` retain their prior validation path.

Explicit repair uses exact frozen reviewed binding IDs/source IDs/entities/keys/mappings, avoiding a second source-ID or name-based alias inference. Missing or modified reviewed bindings require review. Earlier explicit receipts lacking `reviewedBindings` retain the previous conservative fallback.

### RED evidence

Backend:

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npx tsx --test --test-name-pattern='link receipt consumer regression' tests/recognition-link-database.test.ts
```

Before fixes: **0 passed / 3 failed**, exit 1:

- `source-alias`: `LINK_SOURCE_CHANGED` during confirmation.
- `dataset-alias`: expected unchanged snapshot; actual snapshot contained an extra `binding-file-*` and revision advanced 3 → 4.
- `two-sheets`: `files.every(f => f.bindingPolicy === 'explicit-only')` was false because the second explicit receipt had been dropped and A3 supplied an unmarked synthetic file.

These are real persisted fixtures using their own generated `test-link-fix-<UUID>` workspaces.

### GREEN evidence

After implementation, the same focused three-case command returned **3 passed / 0 failed**, exit 0. Added negative scope/identity/HTTP cases then ran the amended-code regression once:

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npx tsx --test --test-concurrency=1 tests/recognition-link-existing.test.ts tests/recognition-link-database.test.ts tests/recognition-local-sources.test.ts tests/file-bindings.test.ts tests/bound-data.test.ts tests/ontology-link-browser.test.ts
npm run typecheck
```

Actual result: **40 passed / 0 failed**, exit 0, about 26.5 seconds; backend typecheck exit 0.

This includes A3 canonical-alias dedup, distinct overlapping ranges, immutable release/source evidence, and specifically `preserved full-range adoption evidence cannot inflate a partial binding in local or published tool summaries`. The browser was rerun once because the HTTP receipt consumer changed; the existing upload/conversation, close/reopen and committed-unknown-response flow passed.

Root:

```powershell
node --test frontend/packages/workbench/tests/recognition.test.mjs
npm run typecheck --prefix frontend/packages/workbench
git diff --check
```

Actual result: **55 passed / 0 failed**, frontend typecheck exit 0, diff check clean. Git only printed expected Windows LF/CRLF normalization notices.

### Fix self-review and cleanup

- Checked planner → confirmation/A3 → immutable receipt → actual HTTP consumer → local evidence aggregate → binding repair. Both alias kinds and the missing-second-sheet case now reach every relevant consumer.
- Old create behavior, original task candidates/evidence, reviewed manual binding identity/mapping/extensions, existing releases, whole-success scanning, authorization and receipt replay ordering remain intact.
- New tests use exact generated UUID scopes with child-first cleanup. Final read-only audit of `test-link-fix-%`, `test-recognition-link-%`, and `test-link-browser-%` returned `[]`; no residual scopes or shared-service changes.
- Changed implementation files are the recognition domain/planner/validator/repository/workflow, local-source capture/aggregate and file-binding repair, output contracts, and HTTP recognition receipt validator. Covering tests are additions to `recognition-link-database.test.ts` and `recognition-link-existing.test.ts`; existing local-source/binding/A3/browser suites were retained unchanged.
