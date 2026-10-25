# Task 1 report — source object mapping backend

Owned implementation ready for review; not staged or committed. No migrations executed by this worker; Task3 applied reviewed 0017 only in dedicated test DB. Main DB and existing runtimes untouched.

## Delivered
- Exact shared Mapping DTO and optional public SemanticSourceRef (private keyDigest excluded).
- Strict immutable mapping request, explicit string/number/boolean conversions, whole snapshot validation, deterministic source/type/key IDs, duplicate rejection, safe first issue/row, bounded issues and governance comparison.
- PG source/dataset/run locks and complete frozen checkpoint columns/rows under the same Shared/session authorization lease. Source network is never invoked. Mapping run inputs/actor/fingerprint immutable by PG grants; status/outcome CAS.
- Source-owned object history and public projection; public putObject cannot overwrite source-owned records or accept source payload fields.
- Atomic Graph bulk read/UNWIND append and operation marker. Model/source ownership/expected object revisions/current permissions checked under workspace write lock; preflight revision bracket, N+1 lock-admission check, marker replay first. Receipt materializeObjects is separate from unchanged four public command kinds.
- Replay requires original actor/object/field scope. Generic kernel operation read refuses mapping markers with MAPPING_RECONCILE_REQUIRED; use dedicated mapping run/reconcile paths carrying original immutable scope.
- Explicit reconcile uses Graph write serialization barrier; absent becomes NOT_COMMITTED with persisted not_committed; historical source need not remain current. Ambiguous barrier stays unknown.
- Outer preserveMappingOutcome captures confirmed committed/unknown before PG update, preserving it through callback UPDATE exceptions and lease cleanup failures. No retries.
- Registered fixed account-only HTTP mapping routes; identity/body/query/size guards; normal and DB test scripts include mapping tests.

## RED evidence
1. `node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/data-mapping-validation.test.ts`: 0 pass/2 fail, real assertions `mappingObjectId` and `scanMapping` undefined vs function before implementation.
2. `node node_modules/tsx/dist/cli.mjs --test tests/data-mapping-kernel.test.ts` from backend: expected SOURCE_OBJECT_READ_ONLY rejected, actual ordinary putObject committed revision2. Protection then implemented.
3. `node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json --test backend/tests/data-mapping-kernel.test.ts`: atomic SourceImportService assertion undefined vs function before implementation.
4. `node node_modules/tsx/dist/cli.mjs --test tests/data-mapping-service.test.ts` from backend: 3 pass/2 fail, unauthorized mapping initialized Graph (1 vs 0), generic marker read missed expected rejection. Both corrected.

One intermediate validation launch from repo root lacked backend tsconfig and failed decorators; corrected to backend cwd/explicit tsconfig. One test-file write used backend/backend and wrote nothing; reran correct path. Python app edit initially used GBK default and failed before writes; reran UTF-8.

## GREEN evidence
- `npm --prefix backend run test:data-mapping`: latest 12 tests, 11 pass, 1 explicitly skipped DB test (no opt-in), 0 fail.
- `npm run test:ontology-kernel-platform` from backend: 35/35 pass.
- `npm --prefix backend run typecheck`: tsc --noEmit exit0.
- Real dedicated PG invocation (no secrets): NODE_ENV=test; METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_146ddc8ebf; METAONTOOS_ACCEPTANCE_MUTATIONS=true; METAONTOOS_API_CONFIG=absolute `.local/ontology-mapping-acceptance/config.private.json`; `node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json --test backend/tests/data-mapping-repository.test.ts`: 1/1 pass, 0 skip, ~1.4s execution. New random test-mapping-* workspaces only, no reserved Task3 workspace.

PG assertions: app UPDATE input/actor/fingerprint/id/workspace and DELETE reject SQL42501; other workspace cannot read run; CAS rejects stale revision; 201 internal issues project 200 with explicit truncation and no private key digests; complete 201 rows read with Frozen key checkpoint column despite later dataset fields; row_count202 against201 actual rows rejects SOURCE_INCOMPLETE.

Service fault coverage exercises actual DataMappingService.apply/reconcile plus repository fault and outer authority cleanup fault for committed and unknown, asserting result and one attempted status update. Kernel transaction doubles verify rollback semantics and expected markers; real Neo4j/actual persisted sessions/fault injection belong Task3 independent acceptance.

## Remaining review/acceptance
- Root full suites once stable; Task3 real Neo4j/GoTrue/browser acceptance and response-loss/update-trigger failure evidence pending.
- No production/CI/deployment claims. No source deletion, cross-source merge, relations import or custom transforms.
- Await controller serialized stage/commit grant.

## Actual acceptance defect fixed — fresh account source creation
Task3 real GoTrue/API failure retained in `setup-2026-10-25T11-57-35-504Z`: Shared workspace existed, PG ontology workspace absent; first source creation failed PERSISTENCE_FAILED (FK/RLS requires workspace anchor). This is an existing lifecycle bug, separate from new mapping capabilities. Existing integration tests masked it by calling ontology.load before source creation.

Root cause: OntologyRepository lazily initialized its empty PG workspace/model_history only when a legacy ontology endpoint was visited. Identity/Shared bootstrap does not create that anchor; IntegrationStore assumed it existed.

Controller authorized scope extension to `backend/src/data/integration-store.ts` and `backend/src/ontology/repository.ts`. Extracted reusable ensureOntologyWorkspace with the original emptyModel/revision0 initialization, on-conflict-do-nothing and revision0 history only on insertion. OntologyRepository uses the same helper. IntegrationStore invokes it only for write transactions, after current persisted session and data read/write/complete-field authorization. It remains atomic with the operation and final session expiry assertion. No Graph calls, published models, business object facts or existing healthy workspace contents change.

RED command (same dedicated DB env as above):
`node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json --test --test-name-pattern='fresh authenticated' backend/tests/data-mapping-repository.test.ts`
Actual: 0/1 pass; assertion `Fresh authenticated createSource must succeed without ontology visit; actual 42501`.
The test uses real PG and IdentityService with the repository provider fixture (not a claim of GoTrue end-to-end). It initializes Shared/current persisted identity only, never ontology.load, and confirms zero anchor/history/source before creation.

GREEN:
- same repository test file 2/2 pass, including new fresh account regression.
- `npm --prefix backend run test:data-mapping` under explicit dedicated DB opt-in: 13/13 pass, 0 skip.
- `npm --prefix backend run typecheck`: exit0.
Assertions: missing session and logged-out persisted session produce no anchor/history/source; read-only source listing does not initialize; invalid credential rejection rolls back newly created anchor/history; first valid source creates exactly one empty revision0 workspace/history/source; second valid source preserves anchor/history and adds only its source. Task3 reserved workspace untouched; new test-mapping-bootstrap-* workspaces used.

No 0017 changes. No stage/commit. Root/Task3 can restart only newly owned API and retry the original source path directly.


## Serialized Task1 commit
Controller granted exclusive index use. Commit `ca75f20cd70c119346fcc4bf0e3d5daaa155ff96` — `feat(data): materialize governed source snapshots atomically`. 24 owned files only; other frontend/host/tools/docs WIP excluded. Staged diff whitespace and sensitive-token scan passed; index empty after commit. No test rerun for commit-only action; prior covering13/13+35/35+tsc evidence applies. Removed two trailing blank lines found by staged diff-check.

Committed paths:
```text
backend/migrations/0017_data_mapping.sql
backend/package.json
backend/scripts/configure-ci.mjs
backend/scripts/migrate-data.mjs
backend/src/app.ts
backend/src/data-mapping/contracts.ts
backend/src/data-mapping/controller.ts
backend/src/data-mapping/repository.ts
backend/src/data-mapping/service.ts
backend/src/data-mapping/snapshot.ts
backend/src/data-mapping/validation.ts
backend/src/data/integration-store.ts
backend/src/ontology-kernel/contracts.ts
backend/src/ontology-kernel/neo4j/store.ts
backend/src/ontology-kernel/platform-authority.ts
backend/src/ontology-kernel/service.ts
backend/src/ontology-kernel/source-import.ts
backend/src/ontology/repository.ts
backend/tests/data-mapping-kernel.test.ts
backend/tests/data-mapping-repository.test.ts
backend/tests/data-mapping-service.test.ts
backend/tests/data-mapping-validation.test.ts
frontend/packages/workbench/src/contracts/data-mapping.ts
frontend/packages/workbench/src/contracts/semantic-data.ts
```

## Task1 fix round 1 — real Fastify headers and qualified governance type
Read task1-review.md Important I1. Confirmed inherited Fastify headers getter is lost by object spread, so replaced with explicit `{headers:request.headers,url:url.pathname}`. Regression mounts the actual exported mappingPage on a real Fastify route, uses inject, verifies headers is not own enumerable, expects valid pagination200, duplicate/extra query422 and forged identity422.

Controller clarified same governance type means (modelId,typeId), with model version permitted to advance. Added previous input's modelId to existing dataset/type/identity compatibility check. Regression invokes real DataMappingService.check with bounded transaction/store doubles: unrelated modelId with same type rejects PREVIOUS_RUN_MISMATCH; same modelId version1→2 remains ready and produces comparison.

RED command:
`node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json --test --test-name-pattern='real Fastify|governance recheck' backend/tests/data-mapping-service.test.ts`
Actual2 tests/0pass/2fail: HTTP500 versus expected200; unrelated-model attempt missed expected rejection.

After scoped fixes, same command2/2GREEN. `npm --prefix backend run test:data-mapping`:15total/13pass/2explicitDBopt-in skips/0fail. `npm --prefix backend run typecheck`:exit0. `git diff --check -- backend/src/data-mapping/controller.ts backend/src/data-mapping/service.ts backend/tests/data-mapping-service.test.ts`:exit0. No SQL or other product paths changed; no full suite rerun. Task3 notified to restart only owned API for actual runs listing. No staging/commit pending controllergrant.

Fixround1 committed with serialized grant: `5f98b56ebc6b33069280812bb53895053d626fe6` — `fix(data): preserve mapping request headers and model scope`. Exactly three owned paths: backend/src/data-mapping/controller.ts, backend/src/data-mapping/service.ts, backend/tests/data-mapping-service.test.ts. Staged scope, secret-pattern scan and whitespace check passed; index empty after commit. Root spec clarification and all other WIP excluded. Prior covering2/2 new regressions,13 focused pass/2 DB gated skips,tsc exit0 retained; no product changes after verification.
