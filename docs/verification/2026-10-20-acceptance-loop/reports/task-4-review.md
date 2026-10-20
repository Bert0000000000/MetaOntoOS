# Task 4 / B1 review

## Spec Compliance

- ✅ Spec compliant for Task 4 / B1. Reviewed base `fce79c49af002f352a81de4894edafbccfe35548` to head `552a2493448f02aefa4b3b6130fe60483715e290` using the supplied review package.
- The required server route and transaction-owned registration command are present (`backend/src/data/controller.ts:8`, `backend/src/data/registration.ts:29`), as are the strict host route (`integrations/dsh-workbench/src/data-api-host.mjs:20`), service contract (`frontend/packages/workbench/src/contracts/data.ts:23`), actual data-center entry/panel (`frontend/packages/workbench/src/features/data/DataPage.tsx:83`, `frontend/packages/workbench/src/features/data/DataRegistrationPanel.tsx:12`), client wiring (`integrations/dsh-workbench/src/client.tsx:240`), and DB/proxy/service/component/browser tests.
- Registration links persisted parsed files to source/entity metadata. It does not create candidates, adopt objects, add bindings, copy fact rows, or call a parser (`backend/src/data/registration.ts:43`, `backend/src/data/registration.ts:66`, `backend/src/ontology/file-bindings.ts:17`).
- ⚠️ Cannot independently verify full authenticated GoTrue/native-dsh/cloud acceptance from this diff. The browser fixture explicitly uses a disposable operator transport and a native HTML Modal substitute (`backend/tests/data-registration-browser.test.ts:16`, `backend/tests/data-registration-browser.test.ts:30`, `backend/tests/data-registration-browser.test.ts:38`). The report correctly reserves that integration for Task 9; this is not a B1 blocker.
- ⚠️ Task 5's adoption flow is not implemented here and is not graded. Its controller must require registration first and reload task/model revisions before saving confirmation. This task invalidates an existing confirmation when recording a registration (`backend/src/data/registration.ts:72`).

## Strengths

- Authorization, task lock, revision checks, model history and idempotency receipt share one transaction. Existing permissions are evaluated before a prior receipt is returned; exact retries precede CAS and altered payloads conflict (`backend/src/data/registration.ts:34`, `backend/src/data/registration.ts:37`, `backend/src/data/registration.ts:67`; confirmed transaction implementation at `backend/src/ontology/repository.ts:29`, `backend/src/ontology/repository.ts:69`).
- Dataset identity is resolved from the persisted workspace task, then checked against canonical SHA, complete scope, prepared sheet/header/columns, row counts and selected ranges. Disabled assets are rejected. The DTO does not accept caller dataset references or identities (`backend/src/data/registration.ts:13`, `backend/src/data/registration.ts:44`, `backend/src/data/registration.ts:47`, `backend/src/data/registration.ts:53`).
- Metadata merging preserves existing definitions and manual extensions; new entities contain empty `records` and canonical provider references. Pure document registration avoids fabricated table entities (`backend/src/ontology/file-bindings.ts:17`, `backend/src/data/registration.ts:62`).
- UI success requires receipt validation plus fresh source and asset reads. Unknown requests preserve the original payload/request ID across modal reopening, and service replacement prevents old responses publishing success (`frontend/packages/workbench/src/services/http-data-service.ts:117`, `frontend/packages/workbench/src/features/data/DataRegistrationPanel.tsx:23`, `frontend/packages/workbench/src/features/data/DataRegistrationPanel.tsx:52`).
- Real DB tests assert source-choice availability before adoption, preservation of working definitions and releases, one canonical five-row dataset, concurrency/CAS, prepared-range rejection, permission revocation and restart replay. The browser test exercises production services/proxies and commit-before-response-loss recovery (`backend/tests/data-registration.test.ts:20`, `backend/tests/data-registration-browser.test.ts:15`, `backend/tests/data-registration-browser.test.ts:50`).

## Issues

### Critical (Must Fix)

- None found within the Task 4 scope.

### Important (Should Fix)

- None found within the Task 4 scope.

### Minor (Nice to Have)

- None raised.

## Checks and Evidence Boundaries

- Read requirements first, then implementer report and the supplied diff. The initial tool output omitted the middle of the diff, so those omitted package sections were recovered in bounded reads. No changed source file was separately reread, and no Git command was run.
- Named risk — **receipt replay bypassing current authority or splitting locks**: inspected the unchanged transaction/authorization wrapper in `backend/src/ontology/repository.ts:29` and `backend/src/ontology/repository.ts:69`. Authorization precedes callback execution, workspace locking precedes task locking, and both data read/write checks execute before the registration callback.
- Named risk — **canonical alias or range incompatibility with existing consumers**: inspected `backend/src/data/file-store.ts:40`, `backend/src/data/file-store.ts:56`, `backend/src/data/file-store.ts:126`, and `backend/src/ontology/bound-data.ts:72`. Alias resolution is workspace-bound; canonical identity includes effective prepared scope; the consumer accepts the source-level empty sheet plus entity-level sheet/range, validates SHA/count/range, and reads canonical stored rows. Registration's empty inline records do not become the data source.
- Named risk — **range edits registering a different scope than the displayed prepared task**: inspected the existing helpers at `frontend/packages/workbench/src/features/ontology/recognition/review-state.ts:23`. Saved selections take precedence; the panel disables registration while edited ranges differ and uses the existing prepare command before accepting new ranges (`frontend/packages/workbench/src/features/data/DataRegistrationPanel.tsx:47`).
- Reviewed recorded RED/GREEN evidence in `task-4-report.md`: real DB/API 25 passing tests, final integrity regression 7 passing tests, frontend/proxy 29 passing tests, final component 4 passing tests, browser 1 passing test, three typechecks and diff whitespace check. These are recorded implementer results, not independently rerun results. No warning or noisy final test output was reported; earlier fixture/invocation failures and exact-scope cleanup are explicitly documented.
- No unresolved code doubt warranted a new test. No tests, DB mutations, shared-service operations, index/HEAD changes or primary-checkout writes were performed during review. The only review write is this report.
- Visual screenshots were reported as viewed by the implementer; this review does not independently certify native Modal layout or screenshot fidelity. Those remain within the stated full native acceptance boundary.

## Assessment

**Task quality: Approved.**

The implementation provides a bounded, authenticated, idempotent metadata registration path over the canonical persisted dataset, with meaningful producer-to-consumer and unknown-result recovery coverage. No blocking discrepancy between the Task 4 brief and the reviewed code was found; Task 5 integration and Task 9 authenticated/native acceptance remain explicitly separate.
