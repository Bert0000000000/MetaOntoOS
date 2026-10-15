# Per-object Ontology Publication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Each ontology object publishes independently; edits are durable drafts until that object's next release.

**Architecture:** Keep the current workspace revision/CAS transaction and immutable JSONB history. Add object-scoped releases and object-owned snapshot extraction, freeze draft semantic references inside the same publication command, and select published previews by object ID plus version. Preserve legacy records as read-only history.

**Tech Stack:** React/TypeScript, NestJS, Drizzle, Supabase PostgreSQL, existing native dsh host.

**Spec:** `docs/development/2026-10-15-ontology-object-publication.md`

## Global Constraints

- Work only in the attached `ontology-object-modeling` worktree; do not change live canonical source during implementation.
- No database reset, normal workspace mutation, credential output, new dependency, action execution or native Team configuration change.
- Runtime and exact remote main CI must be verified before reporting delivery.

## Task 1: Shared publication contract and draft validation

**Files:** contracts/ontology.ts, contracts/ontology-modeling.ts, services/object-publication.ts, services/ontology-service.ts, services/modeling-helpers.ts under `frontend/packages/workbench/src`; matching unit tests.

**Interfaces:** `DRAFT_SEMANTIC_VERSION='__draft__'`; `formalObjectReleases(model,objectId)`; `objectDraftSnapshot(model,objectId)` returning an owned snapshot or null; `objectPublicationState(model,objectId)`; `resolveSemanticDefinition(model,id,version)`; `semanticReferenceLabel(model,id,version)`.

Commands: `publish-object` with `objectId` and current publication input; `restore-object-release` with `objectId`, version, reviewToken, acknowledgement. Targets: `{kind:'object',objectId}` and `{kind:'restore-object',objectId,version}`. Legacy publish commands remain recognizable but are rejected by the backend. `OntologyRelease` adds objectId/objectName/objectKey/deleted; `OntologySemanticVersion` adds objectId/objectVersion.

- [x] Write and run failing helper tests for owned extraction, A/B release/version isolation, current draft semantic resolution and pending deletion.
- [x] Implement helpers and composite release uniqueness. Example invariant: `assert.deepEqual(objectDraftSnapshot(model,'a').objects.map(o=>o.id),['a'])`.
- [x] Validate object snapshots using captured external reference metadata, allow explicit draft semantic pins, and remove history-only draft deletion blockers while retaining live dependencies.
- [x] Run workbench source tests and typecheck; record meaningful red/green results.

## Task 2: Backend atomic object publication

**Files:** backend/src/ontology/modeling.ts, domain.ts and backend/tests/modeling.test.ts, modeling-repository.test.ts, related API tests. Backend worker owns these files only.

**Consumes:** Task 1 targets/helpers and new commands. **Produces:** existing API endpoints serving the new typed commands and owner-scoped previews.

- [x] Add failing tests: publish A v1.0, `previewData(snapshot,{objectId:'b'}).status === 'unpublished'`; publish B v1.0 successfully; reject legacy independent semantic/model publication and cross-object review tokens.
- [x] Freeze draft semantic pins to immutable `ontology:<encoded objectId>:<encoded version>` versions generated only within object publication. Update only A's working pins; retain shared semantic drafts and B's pins. Validate draft semantic content and transitive inputs before freezing.
- [x] Append exactly one owned release, or an explicit deletion release for a missing previously published object. Preserve old history and other objects.
- [x] Restore only owned working collections and object pins; current live dependencies still prevent invalid restores. Formal preview selects matching objectId/version and never uses legacy global releases.
- [x] Run backend tests/typecheck and isolated repository transaction/readback tests.

## Task 3: Object publication UI

**Files:** frontend features/ontology components, services/http-ontology-service.ts and associated UI/HTTP tests. Frontend worker must not edit Task 1 shared validation/helpers or backend files.

- [x] Add failing intent/HTTP tests proving objectId is required and readback matches owner plus version.
- [x] Replace global/semantic publication buttons with an object selector and shared per-object version workflow; display immutable legacy global records separately.
- [x] Offer draft semantic references and label frozen semantic records by owning object/version. Add directory/details draft state; four-step completion says saved object draft.
- [x] Update confirmation, preview and recovery copy to match the spec. Existing retained form buffers and accessibility behavior remain supported.
- [x] Run UI unit tests/typecheck/build and keyboard/responsive checks.

## Task 4: Integrated acceptance, review and delivery

**Files:** integrations/dsh-workbench/scripts/test-ontology-modeling-browser.mjs; new object-publication acceptance cases; development docs and ignored evidence ledger.

- [x] Migrate existing modeling acceptance to per-object publication. Add two-object same-version, draft-vs-formal preview, immutable semantic copies, scoped restore/deletion and SQL assertions.
- [x] Use the existing UUID/3113/3114 owned runner; restart API and use a fresh browser. Compare normal inventories and remove only this run's UUID rows.
- [x] Request an independent code review; fix important findings and rerun relevant tests.
- [ ] Commit explicit task files, push main without force, require exact-main CI and then update/show 3103 while preserving concurrent changes and external runtime data.
