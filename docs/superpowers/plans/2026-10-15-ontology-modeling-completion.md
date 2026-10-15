# Ontology Modeling Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete native ontology modeling, semantic/model publication, source-copy preview and real database persistence for every object tab and ontology navigation page.

**Architecture:** Extend the existing versioned JSONB model, transaction/CAS repository and protected same-origin API. Add a typed modeling command service and native React panels; never revive prototype routing or execute enterprise business actions.

**Tech Stack:** Existing React18 host, NestJS/Fastify, Drizzle, Supabase PostgreSQL, Node tests and Playwright. No new framework/runtime dependency.

**Spec:** `docs/superpowers/specs/2026-10-15-ontology-modeling-completion.md`

## Global Constraints

- All new modeling state uses the existing workspace transaction, expected revision, immutable history and forced RLS in Supabase PostgreSQL.
- Official UI never mounts prototypes or provides simulated save/publish/query/execution controls.
- Semantic publication is independent; consumers pin ID/version and never upgrade implicitly. Model publication appends an immutable working snapshot after current review and explicit scope.
- This delivery defines action/flow contracts only; it executes no enterprise write, model prompt, task or arbitrary expression.
- Data preview reads persisted registered-source copies on the server with explicit provenance and availability; no invented rows, browser seed fallback or external-connection claim.
- Preserve existing object/property editing, four-step creation, draft inbox, official single composer, 54px frame boundary, 390px and theme behavior.
- Preserve other worktrees/WIP, normal local-ontology data, Auth/Storage and existing3102/5175/Supabase services. Only owner-verified3103/3104 may be updated for this delivery.
- Main push is already authorized. Use normal commits/merges and exact-final-SHA CI; never force-push or bypass protection.

## Task 1: Shared modeling commands, publication and backend persistence

**Files:** create `frontend/packages/workbench/src/contracts/ontology-modeling.ts`, `frontend/packages/workbench/src/services/modeling-helpers.ts`, `backend/src/ontology/modeling.ts`, focused modeling tests under both packages; modify `contracts/ontology.ts`, `services/ontology-service.ts`, `services/http-ontology-service.ts`, `features/ontology/semantic-options.ts`, `backend/src/ontology/repository.ts`, `backend/src/app.ts`, `integrations/dsh-workbench/src/ontology-api-host.mjs` and its tests, and backend test scripts as necessary.

**Produces:** exact `OntologyModelingService` from spec; command union and fully documented fields for the frontend; `applyModelingCommand(snapshot,command)`/publication checks/preview helpers used under repository transaction. Record all exported field names in task report for Task2.

- [ ] Write focused failing tests covering semantic draft/publish/pinned versions, stale review/revision, immutable publication, reverse dependencies for every definition collection, invalid flows/bindings, and persisted-source preview states. Use actual assertion examples `assert.rejects(service.command(...), /修订|核对/)`, `assert.deepEqual((await fresh.load()).model, saved.model)`, and `assert.equal(previousRef.version,'1.0')` after independent semantic publication.
- [ ] Implement command validation, explicit publication APIs and provider snapshot preview with structured error/warning/impact/diff data. Reuse the existing repository lock/writeModel; ordinary model PUT must continue rejecting published-history mutations and now enforce generic deletion dependencies against prior state. Preserve imported extension fields and existing historical records.
- [ ] Extend HTTP service and API route validation. Requests remain token-bound to configured workspace/operator; no frontend credentials or workspace override. Return typed validated snapshots and reject malformed responses.
- [ ] Run focused tests, backend typecheck/API/database suites in UUID-only scopes, frontend service tests and integration typecheck. Capture RED/GREEN evidence and before/after preservation in the ignored task report. No server restarts, source seeding, role/migration change or normal-workspace mutation.
- [ ] Commit only owned source/tests. Report the commit range, exact command/types contract, coverage and any unresolved spec issue. Controller requests task review before Task2.

## Task 2: Native complete ontology workbench

**Files:** create focused components under `frontend/packages/workbench/src/features/ontology/` for semantic library/editor/detail, definition lists/editors, graph, preview, version/publication and state recovery; modify `OntologyPage.tsx`, `ontology.css`, `integrations/dsh-workbench/src/client.tsx`, and frontend tests as needed.

**Consumes:** Task1 `modeling` service and exact contract. **Produces:** all object tabs and six business-nav pages work against real backend; existing creation/edit/draft flows remain intact.

- [ ] Inspect Task1 contract/report and prototype layouts. Build structured forms for all spec fields, repeatable parameters/steps/mappings and semantic type settings; preserve unknown/hidden imported fields. Keep files focused rather than adding every feature to OntologyPage.
- [ ] Wire object semantic attach/unlink/upgrade through an explicit save; show fixed version details and independent semantic draft/check/publish, source mappings and reference impacts. Global semantic search includes name/synonym/source term; historical versions are read-only.
- [ ] Wire per-object/global relation/action/flow/binding/rule lists, CRUD and reverse-dependency deletion; draw saved relation/hierarchy graph and saved flow nextIds. Route every previously disabled tab to an actual native panel. Avoid execution buttons outside this spec.
- [ ] Add source-copy data preview via backend request, explicit draft/formal version choice and separate unavailability/empty/failure states. Version panels show comparison, current review with required scope/version/note and breaking-change confirmation; restore only to new draft through server validation.
- [ ] Retain unsent form values across failed save/409; stale recovery compares latest and applies only explicit changed fields after confirmation. Abort or ignore outdated reads, keep readonly controls disabled and hide/block official composer during dialogs. Add meaningful focused tests for recovery/diffs where logic is new.
- [ ] Run frontend type/build, integration type/build and all source suites once. Commit owned source/tests and provide task report. Do not restart services, write user database, push or mutate original shared checkout. Controller requests task review before Task3.

## Task 3: Integration acceptance and production delivery

**Files:** create `integrations/dsh-workbench/scripts/test-ontology-modeling-browser.mjs`, update `.github/ci/run-browser.mjs` for the new full modeling suite after persistence fixture initialization, update existing active native browser selectors and documentation/evidence locations. Integrate current main changes in backend app/repository/test scripts, native client and shared proxy; amend focused backend tests for read-POST authorization and isolated shared-scope cleanup.

**Consumes:** real Task1/2 command service and pages. **Produces:** real local Supabase isolated-scope evidence, disposable CI full browser mutation evidence and read-only normal-workspace UI proof.

- [ ] Merge latest `origin/main` normally into this isolated feature branch, retaining SharedPage/shared service/proxy/config/CI changes plus every modeling route/test. Authorize modeling check/preview POSTs as read by resolved handler and in the repository transaction, command as write; test deny/revocation and encoded routes without weakening shared authorization. UUID API tests must clean their own automatically bootstrapped shared rows and preserve both normal ontology/shared snapshots and Auth/Storage counts.
- [ ] Use temporary owned3113/3114 services with a UUID `test-modeling-ui-*` workspace and private ignored config for local real-Supabase browser mutations. Preserve canonical3103/3104 and its external home/config; stop only the temporary owned processes and clean only that UUID scope after restart/readback. CI retains its disposable fixture. After final review/push, controller fast-forwards a clean canonical main checkout and uses `npm run dev:restart` for the final3103 read-only demo; never replace canonical services from the isolated worktree.
- [ ] Add a guarded browser suite (`CI=true` or explicit mutation opt-in) that creates an object/property using existing flow, creates and independently publishes a semantic, pins/unlinks/upgrades it, saves each relation/action/flow/binding/rule type, tests dependency rejection, publishes a real model, reads persisted-source preview with provenance, compares/restores and confirms server readback/SQL after process restart. Include stale revision/review, failure retention and no automatic reference upgrade. No business action execution or LLM calls.
- [ ] Add a read-only mode for the normal local workspace: open all new panels, read persisted definitions/preview states, verify no prototype elements, native dialogs, theme/390px and official editor; do not create or remove normal model data. Isolated auth/model fixtures stay labeled in report.
  Normal-workspace guard: existing object `+ 创建` starts a persisted creation draft immediately; read-only acceptance must not click it. Existing definition/semantic edit forms may be inspected and cancelled only when opening does not save. Do not publish, deprecate, restore or delete normal-workspace definitions during acceptance.
- [ ] Run the full source/type/build checks and focused DB/API tests needed after any fixes. Controller updates only owner-verified3104 and3103, preserving all other services and data, and performs live local read-only verification.
- [ ] Commit source and sanitized acceptance docs, generate whole-branch review package for `7357462..HEAD`, resolve important review findings, then push normally to main and verify exact-SHA CI. Preserve any concurrent main changes via ordinary merge and repeat affected acceptance after integration.
- [ ] Show updated workbench and concise final evidence. Keep running worktree/services needed for demo; preserve ignored ledger/reports as task recovery evidence rather than deleting the active checkout.
