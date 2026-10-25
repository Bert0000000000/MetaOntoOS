# Task 1 report: model workspace backend and strict host

Status: DONE. Branch: `codex/ontology-model-workspace`; implementation base: `92486bcd`.

## Implemented

- Added model directory contracts and optional `KernelTransaction.listModels({offset,limit}) -> {items:ModelRecord[],total}` without requiring older kernel adapters to implement browsing.
- Neo4j directory selects current model revision records, includes both drafts and published versions, sorts by modelId/version, bounds offset/limit, counts matching current records, and hydrates full immutable revision records with existing reads. All supplied bounds and workspace/namespace values remain query parameters. The public response exposes summaries only.
- `PlatformKernelService.models(identity,query)` validates runtime page/query input (including explicit nulls), uses model:read before Graph initialization, checks each model resource and authorization revision, checks final authorization/lease, and rejects requested or changed Graph revision with `SEMANTIC_REVISION_CHANGED`. Empty directories have one page; out-of-range pages reject. Active markers require a published current record with matching active version/digest.
- `checkModel(identity,modelId,version,expectedRevision)` reads the saved record, checks model revision, uses the existing `validateModel(definition,true)`, and returns only allowlisted semantic validation errors as `{valid:false,issues:[{code}]}`. Storage, authorization and other failures propagate. Both reads use read transactions only, no command or operation markers, Graph revision guarding, and final lease expiry checks.
- Controller adds GET models and POST version/check with exact bounded queries and `{expectedRevision}` body, public identifier checks, identity-header rejection, and 404/409 mappings for missing/conflicting versions. Existing command/detail/operation routes remain.
- Strict host adds the exact two routes, canonical directory query validation, same-origin/account-cookie/server-token forwarding, bounded JSON check body, and final admission recheck. Checks are reads and never synthesize unknown command receipts on lost/malformed responses.
- New backend test is wired into both default backend test and `test:ontology-kernel-platform`. Existing host `test/*.test.mjs` automatically selects its new test file.

## TDD evidence

Initial command from brief, at repository root:

`node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/ontology-kernel-model-workspace.test.ts`

This first failed before test execution because root discovery did not enable the backend's experimental parameter decorators. No production code was written before correcting the test invocation.

Corrected RED command:

`node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json --test backend/tests/ontology-kernel-model-workspace.test.ts`

Observed: tests 8, pass 0, fail 8. Relevant failures: `f.api.models is not a function`, `f.api.checkModel is not a function`, `tx.listModels is not a function`, and unsupported models query rejected as INVALID_REQUEST. These were expected missing-feature failures.

Host RED command:

`node --test integrations/dsh-workbench/test/ontology-model-host.test.mjs`

Observed: tests 3, pass 0, fail 3. Unsupported routes returned 400 where tests expected successful forwarding, recognized-route 405 or read-transport 503. This established missing host route behavior.

Initial GREEN: corrected backend command passed 8/8; host command passed 3/3; backend `tsc --noEmit` exited 0.

Self-review follow-up RED: added runtime invalid/null query coverage and empty/noncanonical controller directory query coverage. Corrected backend command then reported tests 10, pass 8, fail 2 (`Missing expected rejection` / `Missing expected exception`). Replaced nullish page defaults with undefined-only defaults and rejected noncanonical/empty explicit model queries. Follow-up GREEN: tests 10, pass 10, fail 0.

## Final verification

All commands executed in explicit PowerShell shells. Relevant regression suite only; no live databases or shared services were changed.

1. Workdir `backend`: `npm.cmd run test:ontology-kernel-platform`

   Script: `tsx --test --test-concurrency=1 tests/ontology-kernel-platform*.test.ts tests/ontology-kernel-model-workspace.test.ts tests/ontology-kernel-domain.test.ts tests/ontology-kernel-client.test.ts tests/ontology-kernel-service.test.ts`

   Output: tests 45; suites 0; pass 45; fail 0; cancelled 0; skipped 0; todo 0. Exit 0. Includes new 10-test workspace suite and existing platform authority, platform HTTP, platform read service, kernel domain, Neo4j client, and kernel command/service coverage.

2. Repository root: `node --test integrations/dsh-workbench/test/semantic-api-host.test.mjs integrations/dsh-workbench/test/ontology-model-host.test.mjs`

   Output: tests 13; suites 0; pass 13; fail 0; cancelled 0; skipped 0; todo 0. Exit 0. Includes the new 3-test model host suite plus existing semantic/mapping/command strict host regression.

3. Workdir `backend`: `npm.cmd run typecheck`

   Output: `tsc --noEmit`; exit 0, no errors.

4. Repository root: `git diff --check`

   Exit 0, no whitespace defects. Git reports existing repository LF-to-CRLF conversion notices when inspecting touched text files; test output is pristine.

## Files changed

- `backend/package.json`
- `backend/src/ontology-kernel/contracts.ts`
- `backend/src/ontology-kernel/controller.ts`
- `backend/src/ontology-kernel/platform-service.ts`
- `backend/src/ontology-kernel/neo4j/store.ts`
- `backend/tests/ontology-kernel-model-workspace.test.ts`
- `integrations/dsh-workbench/src/semantic-api-host.mjs`
- `integrations/dsh-workbench/test/ontology-model-host.test.mjs`

## Self-review and boundaries

Reviewed the full production diff and focused tests. Confirmed model summaries omit definitions, only published matching current records are active, old adapter model reads still work, hidden-field Shared grants fail complete structural model reads before Graph access, storage errors do not become validation results, Graph revision changes and late lease expiry reject, query limits hold for controller and direct service entry, and check never enters write transactions.

No unresolved correctness concerns. This is backend/host unit and adapter-contract evidence; live Neo4j/browser/full mapping acceptance remains assigned to later tasks. No runtime configuration, database state, main checkout, shared container or service was changed. No subagents dispatched.

Commit: `1e9c6a5c feat(ontology): expose model workspace lifecycle reads`. Post-commit `git status --short` was empty.
