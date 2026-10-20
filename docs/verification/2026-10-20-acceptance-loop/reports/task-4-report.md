# Task 4 / B1 independent parsed-file registration

Base: `fce79c49af002f352a81de4894edafbccfe35548` (root synchronized committed main UI changes during the task; original dispatch base was `29719257dda12fcb08f672de091d1f26c98e5469`).
Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`.
Final commit: `552a2493448f02aefa4b3b6130fe60483715e290` — `feat(data): register parsed files without creating ontologies`. Tracked worktree clean after commit; this report, browser screenshots and cleanup evidence remain in the existing ignored SDD folder.

## Delivered

- `POST /api/data/registrations`, protected host `POST /metaontoos-platform/data-api/registrations`, and `DataService.register(input, signal)` link already-persisted parsed files to `model.sources/entities` without candidates, object adoption, bindings, or duplicate facts.
- The command uses `OntologyRepository.withRecognitionTransaction(...,'write','write')`: current ontology write + full data read/write authorization happen before prior receipt lookup, inside the existing shared/workspace/task lock sequence. No DataRepository/nested independent transaction writes the ontology.
- Server resolves workspace-scoped task -> canonical dataset aliases -> SHA -> prepared sheet/header/columns/count/range -> enabled asset. Neither caller workspace/dataset/hash/assetRef nor inline records/model definitions are accepted. Saved samples, missing datasets, incorrect counts/ranges, running tasks, disabled assets and wrong sheets fail.
- New entities contain persisted field names and provider references/ranges, with `records=[]`. Source IDs use the same canonical `file-<dataset first 24 hex>` identity as file adoption. Subsequent tasks add provenance to the same source; rows remain in one canonical dataset. Different prepared scopes have different canonical dataset/source identities.
- Registration merges source/entity metadata, preserving manual names, fields, logical status, key selection and extension fields. Object definitions, platform properties, existing manual bindings, relations, and releases remain equal. No A3 `release.boundFilePins` or snapshot publication behavior changed.
- Request ID + canonical payload fingerprint + small result receipt persist on `task.registrations` in the same transaction as snapshot/history/task revision. Same payload replays the exact receipt before CAS; changed payload conflicts. A new no-op registration keeps model revision unchanged. New commands enforce task/model CAS; concurrent stale commands have one winner. Saved confirmation is invalidated rather than silently changed.
- Actual DataPage/client now expose an upload/task registration modal. Upload uses existing `RecognitionService.create(entry='upload')`; range changes use existing `prepare`. Recent 20 tasks and exact task-ID opening include conversation tasks. Native attachment creation remains unchanged. Users choose prepared sheets/text; edits to ranges disable registration until re-prepared.
- UI validates HTTP receipt identity, then reloads ontology and canonical assets before reporting confirmed. Unknown requests keep the same request ID/payload in account-keyed sessionStorage for close/reopen recovery. A successful receipt followed by failed readback is explicitly distinguished from no response. Permission denial, server rejection, busy/parsed/saved states remain separate; account/service changes abort/hide old work and late responses cannot publish success.
- Existing binding choices consume the reloaded registered source/entity/fields without new synthetic choices. Tests invoke production `definitionFields` and `rowFields` against the real saved snapshot.
- Pure text registration returns its document asset and `sourceId:null, entities:[]`, preserving no fabricated tabular ontology fields. The UI states that text is saved for recognition without table-field mapping.

## Exact public DTO / route / exports for Task 5

`frontend/packages/workbench/src/contracts/data.ts`:

```ts
interface RegisterParsedFilesInput {
  requestId: string;
  taskId: string;
  taskRevision: number;
  modelRevision: number;
  files: {fileId: string; sheets: string[]; includeDocument: boolean}[];
}
interface ParsedFilesRegistration {
  requestId: string;
  taskId: string;
  taskRevision: number; // revision after receipt persistence
  modelRevision: number; // unchanged for a metadata no-op
  registered: {
    fileId: string; sourceId: string | null; dataSetId: string;
    assetIds: string[];
    entities: {id: string; sheet: string; fields: string[]}[];
  }[];
}
DataService.register(input: RegisterParsedFilesInput, signal?: AbortSignal): Promise<ParsedFilesRegistration>;
```

`backend/src/data/registration.ts` exports:

```ts
registrationInput(value: unknown): RegisterParsedFilesInput;
new ParsedFileRegistrationRepository(ontology: OntologyRepository)
  .register(value: unknown): Promise<ParsedFilesRegistration>;
```

The repository method opens its own authorized ontology transaction. **Do not call it from inside adoption's transaction.**

`backend/src/ontology/file-bindings.ts` exports:

```ts
fileSourceId(canonicalDataSetId: string): string;
interface RegisteredFileMetadata {
  taskId: string; fileId: string; name: string;
  dataSetId: string; sha256: string; registeredAt: string;
  tables: {
    sheet: string; fields: string[];
    range: {
      sheet: string; headerRow: number; rowStart: number; rowEnd: number;
      columnStart: number; columnEnd: number;
    };
  }[];
}
ensureRegisteredFileSources(model: OntologyModel, files: RegisteredFileMetadata[]): OntologyModel;
```

The last helper is pure metadata merge, not an authorization or database resolver. Its metadata must come from already-verified persisted data, never a client DTO.

Root ruling for Task 5: require independent registration first; reload both model and task before saving confirmation/adopting. Do not register implicitly after confirmation and do not embed a registration transaction in adopt. Source/entity refs and source fields are available after that reload. No extra speculative auto-ensure abstraction was added.

## RED evidence

All mutation tests set `$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'` and generate their own UUID scope. Commands run from backend unless otherwise noted.

1. `npx tsx --test --test-concurrency=1 tests/data-registration.test.ts`: first test returned **404 instead of 200** for registration; 0 pass / 5 fail. Follow-on dependent assertions and an initially protected-admin-role fixture also failed. Replaced that fixture with a generated role/member and production authorization callback, rather than weakening protected roles.
2. Root: `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` and `node --test frontend/packages/workbench/tests/http-data-service.test.mjs`: registration proxy **404**, service **register is not a function**; each suite 8 pass / 1 fail.
3. Component production export was initially absent. With an empty component export to make the harness executable, three UI behavior tests failed because task/registration controls were absent. Root `node --test frontend/packages/workbench/tests/data-page.test.mjs`: **6 pass / 1 fail**, `data center must expose the registration entry`.
4. Extended prepared-range integrity regression: a task selection was changed to exclude original row 3 while its canonical dataset retained rows 3–4. Registration incorrectly returned **200**. Added saved-selection/count agreement checks. Final focused suite now rejects this and altered prepared dataRowCount without committing sources, receipts or history.

Fixture/invocation corrections, not product failures: early cleanup hit `asset_settings_workspace_id_dataset_id_fkey`; fixed child-first cleanup and explicitly cleaned the three exact residual scopes below. PostgreSQL JSON fixture updates were changed to `admin.json(...)` because raw string binding could store a JSON string and cause revision failures. One root-directory `npx tsx` invocation lacked backend decorator config and was rerun from backend. A browser socket-reset experiment was automatically retried by Chromium; a response rewrite experiment stalled. The final deterministic loss fixture first awaits the real committed production HTTP response, then delivers 503 to the browser through Playwright interception; this proves committed-but-unknown recovery without depending on browser retry internals.

## GREEN evidence

Relevant real DB/API regression:

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npx tsx --test --test-concurrency=1 tests/data-registration.test.ts tests/data-repository.test.ts tests/file-bindings.test.ts tests/recognition-api.test.ts
```

**25 passed, 0 failed**, exit 0, about 33 seconds. Covers production host -> API -> real DB registration; one source/dataset/five rows; no adoption; source choices; manual metadata, objects/platform fields/bindings/releases unchanged; duplicate replay/content conflict; CAS/concurrency; prepared range/SHA/running/missing/sheet/disabled checks; pure text; live ontology/data revocation; app close/recreate and exact receipt readback; existing recognition/adoption/publication/RLS behavior. After the final additional selection/count integrity guard, reran `npx tsx --test --test-concurrency=1 tests/data-registration.test.ts`: **7 passed, 0 failed**, exit 0.

Root:

```powershell
node --test integrations/dsh-workbench/test/data-api-host.test.mjs frontend/packages/workbench/tests/data-page.test.mjs frontend/packages/workbench/tests/data-registration.test.mjs frontend/packages/workbench/tests/http-data-service.test.mjs
```

**29 passed, 0 failed**, exit 0. Includes bounded POST routing, exact field/identity/origin rejection, HTTP receipt substitution rejection, component handlers/effects, unknown same-request retry, successful receipt with forbidden readback, service/account change isolation and DataPage catalog refresh. Final additional revision-readback check retained **4/4** registration component passes.

Actual browser:

```powershell
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
npm run test:data-registration-browser
```

Final run **1 passed, 0 failed**, exit 0, about 5.5 seconds. Actual production DataPage, registration panel, upload validation/encoding, HTTP services, both production host proxies, Nest API and generated UUID DB scope. The browser uploads CSV, verifies five saved rows, registers without adoption, receives a deterministic 503 only after the real server committed, closes/reopens the panel, recovers account-keyed pending input, replays the same request ID with one receipt, opens a conversation task and registers it. Final DB inventory is one dataset, five rows, one source, empty entity.records and zero objects; no page errors. Evidence: `task-4-browser/desktop.png`, `task-4-browser/mobile.png` (both viewed after generation).

Proof boundary: browser harness uses a native HTML UI-provider/Modal fixture and synthetic connection admission with operator transport; it is **not GoTrue/account/native-dsh-cloud acceptance**. Conversation task creation here uses the real API with `entry='conversation'`; actual native attachment membership code is unchanged and full authenticated native/cloud acceptance remains Task 9.

- Backend `npm run typecheck`: passed, exit 0.
- Workbench `npm run typecheck`: passed, exit 0.
- Integration `npm run typecheck`: passed, exit 0.
- `git diff --check`: passed.
- `backend/package.json` test:db includes the new registration DB suite; `test:data-registration-browser` runs the browser suite. Existing frontend/integration wildcard test scripts include the new/extended tests.

## Exact failed-fixture cleanup

Root authorized exact cleanup only for the three scopes identified during this task. `cleanup-registration-scopes.mjs` revalidated each task's creation minute, entries `upload/conversation`, `orders.csv`, SHA `e5c07a2dc06767ba1bc58376e385bc155ca8b1cef5695e7cdde8081eacb273a0`, and all five literal original data rows before deleting child-first in a transaction. It checked remaining dataset/rows/tasks/settings/history/workspace counts were zero afterward. Evidence is `task-4-cleanup.json`.

- `test-registration-494cb899-146e-4172-b228-f844fdb9e6a8`, tasks created 08:09:33Z/08:09:34Z: 0 remaining.
- `test-registration-76a49a65-1bc0-4b6f-a9b6-8af29e8b416c`, tasks created 08:10:42Z/08:10:43Z: 0 remaining.
- `test-registration-329305b9-43d0-420d-b9bc-3ad5825b184e`, tasks created 08:11:07Z/08:11:08Z: 0 remaining.

No prefix-wide deletion, shared service/container restart, primary-checkout edit, push, deployment, official dsh change, memory update, or subagent spawn occurred.

## Changed files / self-review

- backend/package.json; backend/src/app.ts; backend/src/data/controller.ts; backend/src/data/repository.ts (implements `Omit<DataService,'register'>`, because registration belongs to the ontology transaction); backend/src/data/registration.ts (new); backend/src/ontology/file-bindings.ts.
- backend/tests/data-registration.test.ts (new); backend/tests/data-registration-browser.test.ts (new).
- frontend/packages/workbench/src/contracts/data.ts; features/data/DataPage.tsx; features/data/DataRegistrationPanel.tsx (new); features/data/data.css; services/http-data-service.ts.
- frontend/packages/workbench/tests/data-component-driver.mjs; data-page.test.mjs; data-registration.test.mjs (new); http-data-service.test.mjs.
- integrations/dsh-workbench/src/client.tsx; src/data-api-host.mjs; test/data-api-host.test.mjs.

Self-review checked authorization before receipt replay, workspace/task lock order, source-only model changes, source/dataset canonical identity and prepared-range integrity, no row parsing/copy during registration, source metadata preservation, confirmation invalidation, no-op revision behavior, failed-commit rollback, exact DTO boundaries, asset/readback consistency, account isolation, recoverable unknown outcomes, retained main UI layout, and test script inclusion.

Boundaries: a task has at most 100 registration receipts; documents are catalog assets without synthetic table entities; recent task list is limited to 20 with exact-ID fallback. Scope changes require prepare first. New registrations remain draft source metadata; existing release pins remain immutable. No remaining known blocker to B1; independent review and Task 9 authenticated/cloud acceptance remain separate downstream work.
