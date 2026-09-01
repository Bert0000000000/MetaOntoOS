# MetaPlatform First-Release Coverage Freeze Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify the complete PI-0 through PI-6 planning system, close every first-release coverage gap, and freeze the resulting scope with reproducible evidence.

**Architecture:** Machine-readable registries are the planning source of verification, while the product specification remains the product scope authority. Seven PI files, twenty-one Sprint files, and the frontend design track consume stable Requirement and Interface IDs; a PowerShell validation module enforces forward and reverse traceability, greenfield ownership, migration order, coverage, and content digests before a freeze receipt may be marked `FROZEN`.

**Tech Stack:** Markdown, JSON-compatible YAML 1.2, JSON Schema Draft 2020-12, PowerShell 7, SHA-256, Git.

**Spec:** `docs/superpowers/specs/2026-09-01-metaplatform-first-release-coverage-freeze-design.md`

## Global Constraints

- The repository is greenfield; source-repository code, databases, processes, test results, and runtime configuration are not implementation inputs.
- The first release includes all fifteen modules, four business MVPs, four hosts, three deployment topologies, MCP Apps, executable plugins, the commercial marketplace, and Disconnected Cell.
- PI-0 establishes governed prerequisites; every product capability is assigned to an implementation Sprint in PI-1 through PI-6.
- Employee Runtime remains the only authority for Session, WorkItem, Run, Lease, Checkpoint, and SubRun.
- MCP invokes capabilities, A2A dispatches employees, and NATS carries domain events.
- LangGraph performs intelligent decomposition and branching; Temporal performs durable waiting, retry, compensation, scheduling, and idempotency.
- The canonical Alembic chain remains one head from `0001_platform_foundation` through `0014_deployment_operations_v1` unless an Accepted ADR changes it before freeze.
- Frontend design leads user-visible implementation by one Sprint and cannot create product objects, permissions, or lifecycle states.
- Planning freeze does not mean Feature Done, PI Exit, or GA; only current target-environment `platform-ga=PASSED` evidence can establish production release.
- No unresolved marker, silent scope exit, duplicate first owner, broken link, stale digest, or unsigned approval can produce `FROZEN`.

---

### Task 1: Release-planning validation contract

**Files:**
- Create: `scripts/lib/ReleasePlan.Validation.psm1`
- Create: `scripts/verify-release-plan.ps1`
- Create: `scripts/tests/verify-release-plan.tests.ps1`

**Interfaces:**
- Consumes: repository root, JSON-compatible YAML registry files, Markdown iteration/design files, and current Git tree.
- Produces: `Test-ReleasePlan -ProjectRoot <string> -FreezeRequested <bool>` returning an object with `Status`, `Failures`, `Metrics`, `InputDigests`, and `GitCommit`; CLI exit code `0` only when validation passes.

- [x] **Step 1: Write the failing validation tests**

Create a native PowerShell test harness that imports `ReleasePlan.Validation.psm1`, creates isolated fixtures beneath the operating-system temporary directory, and asserts these exact failures:

```powershell
Assert-Failure -Name "missing sprint" -Expected "SPRINT_FILE_MISSING"
Assert-Failure -Name "orphan requirement" -Expected "REQUIREMENT_WITHOUT_SPRINT"
Assert-Failure -Name "unknown interface" -Expected "UNKNOWN_INTERFACE_REFERENCE"
Assert-Failure -Name "duplicate owner" -Expected "DUPLICATE_FIRST_OWNER"
Assert-Failure -Name "modify before create" -Expected "MODIFY_WITHOUT_PREDECESSOR"
Assert-Failure -Name "scope exit" -Expected "FORBIDDEN_SCOPE_EXIT"
Assert-Failure -Name "stale digest" -Expected "FREEZE_DIGEST_MISMATCH"
Assert-Failure -Name "missing approval" -Expected "FREEZE_APPROVAL_MISSING"
```

The positive fixture must contain 7 PI records, 21 Sprint records, 15 module records, 4 MVP records, 4 hosts, 3 topologies, the 4 required extension capabilities, and 12 host/topology evidence slots.

- [x] **Step 2: Run the tests and verify the contract is absent**

Run: `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1`

Expected: non-zero exit with `ReleasePlan.Validation.psm1` or `Test-ReleasePlan` missing.

- [x] **Step 3: Implement deterministic registry loading and validation**

Implement these exported functions with explicit parameter and return contracts:

```powershell
Read-PlanningDocument -Path <string> -> PSCustomObject
Get-ContentDigest -Path <string> -> lowercase SHA-256 string
Test-ReleasePlan -ProjectRoot <string> -FreezeRequested <bool> -> PSCustomObject
```

`Read-PlanningDocument` uses `Get-Content -Raw | ConvertFrom-Json`, because every `.yaml` file in this plan is valid JSON and therefore valid YAML 1.2. `Test-ReleasePlan` accumulates failures instead of throwing on missing input and checks counts, IDs, references, module object-operation coverage, extension coverage, Sprint/PI consistency, design traceability, interface consumers, ownership predecessors, migration chain, forbidden scope-exit tokens, approvals, and digests.

- [x] **Step 4: Implement the command wrapper**

`scripts/verify-release-plan.ps1` accepts `-FreezeRequested` and `-WriteReceipt`. It calls `Test-ReleasePlan`, optionally writes `acceptance/release/v1/coverage-validation.json`, prints stable failure codes, and exits `1` on any failure. It must never mutate `coverage-freeze.yaml`.

- [x] **Step 5: Run validation tests**

Run: `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1`

Expected: `RELEASE_PLAN_VALIDATION_TESTS_PASS` and exit code `0`.

- [x] **Step 6: Commit**

```powershell
git add scripts/lib/ReleasePlan.Validation.psm1 scripts/verify-release-plan.ps1 scripts/tests/verify-release-plan.tests.ps1
git commit -m "test(planning): enforce release coverage contract"
```

### Task 2: Machine-readable scope and traceability registries

**Files:**
- Create: `acceptance/release/v1/requirements.schema.json`
- Create: `acceptance/release/v1/requirements.yaml`
- Create: `acceptance/release/v1/interface-registry.schema.json`
- Create: `acceptance/release/v1/interface-registry.yaml`
- Create: `acceptance/release/v1/ownership-matrix.schema.json`
- Create: `acceptance/release/v1/ownership-matrix.yaml`
- Create: `acceptance/release/v1/migration-chain.schema.json`
- Create: `acceptance/release/v1/migration-chain.yaml`
- Create: `acceptance/release/v1/sprint-board.schema.json`
- Create: `acceptance/release/v1/sprint-board.yaml`
- Create: `acceptance/release/v1/design-traceability.schema.json`
- Create: `acceptance/release/v1/design-traceability.yaml`
- Create: `acceptance/release/v1/coverage-freeze.schema.json`
- Create: `acceptance/release/v1/coverage-freeze.yaml`

**Interfaces:**
- Consumes: the fifteen module sections and lifecycle matrices in the product specification, the target architecture, Accepted ADR, agile model, engineering plans, MVP plans, and canonical migration chain.
- Produces: stable IDs `REQ-Mxx-<OBJECT>-<OPERATION>`, `REQ-X-<CAPABILITY>`, `REQ-MVP-<N>-<OUTCOME>`, `IF-<SURFACE>-<PROVIDER>-<NAME>`, `PI-n`, `SPRINT-n.n`, and `STORY-n.n-nn`.

- [x] **Step 1: Add failing registry tests**

Extend the test harness with assertions that the real repository initially reports all missing registry files and that a requirement without `module`, `object`, `operation`, `surfaces`, `pi`, `sprint`, `story`, `test_evidence`, `gate`, `recovery`, `rollback`, and `approver_role` is rejected.

- [x] **Step 2: Run tests and capture the expected failure**

Run: `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1`

Expected: failure containing `RELEASE_REGISTRY_MISSING`.

- [x] **Step 3: Create the seven schemas**

Use Draft 2020-12 with `additionalProperties: false` for record types, anchored ID patterns, enums for surfaces and lifecycle operations, and cross-file references expressed as string IDs validated by the PowerShell module. `coverage-freeze.schema.json` permits only `DRAFT`, `FAILED`, or `FROZEN`.

- [x] **Step 4: Populate the requirement universe**

Transcribe every product-module object and every checked lifecycle operation into one requirement record. Add dedicated records for each cross-module capability, each MVP outcome, each host contract, each topology, and each host/topology evidence pair. User-visible records set `frontend_required: true`; service-only enablers set it to `false` with an explicit `surface_reason`.

- [x] **Step 5: Populate interfaces and ownership**

For every requirement, reference one or more registered REST/OpenAPI, MCP, A2A, CloudEvent/AsyncAPI, UI, or Host surfaces. Every interface record declares provider, consumers, schema/version/digest strategy, authorization, compatibility, deprecation, contract test, E2E, and rollback. Every owned path/table/route/tool/subject declares one first owner and only ordered modifying stories.

- [x] **Step 6: Populate migration chain and Sprint Board**

Record all fourteen revisions with exact `down_revision`, owner story, PI, rollback, replay, compatibility, Cloud evidence slot, Connected Private evidence slot, and Disconnected Cell evidence slot. Record 7 PIs, 21 Sprints, their stories, dependencies, Requirement IDs, Interface IDs, design inputs, target environments, Gates, demos, recovery, rollback, DRI role, and approver role.

- [x] **Step 7: Create draft design traceability and freeze aggregate**

Create one design record for every user-visible requirement and initialize each prototype digest from its referenced Markdown design artifact. Create `coverage-freeze.yaml` with `status: DRAFT`, the exact freeze input list, empty computed digests, six required approval roles, and a reason stating that validation and review are pending.

- [x] **Step 8: Run registry validation**

Run: `pwsh -NoProfile -File scripts/verify-release-plan.ps1`

Expected: registry/schema/reference checks pass; missing PI, Sprint, and design documents remain visible as stable failures.

- [x] **Step 9: Commit**

```powershell
git add acceptance/release/v1
git commit -m "docs(planning): register first release scope"
```

### Task 3: Seven PI plans

**Files:**
- Create: `docs/superpowers/iterations/pi-0-foundation-and-scope.md`
- Create: `docs/superpowers/iterations/pi-1-control-runtime-order.md`
- Create: `docs/superpowers/iterations/pi-2-application-skill-mcp-host.md`
- Create: `docs/superpowers/iterations/pi-3-contract-data-action-orchestration.md`
- Create: `docs/superpowers/iterations/pi-4-ontology-factory-dynamic-employee.md`
- Create: `docs/superpowers/iterations/pi-5-ontology-memory-operations.md`
- Create: `docs/superpowers/iterations/pi-6-hybrid-offline-marketplace-ga.md`

**Interfaces:**
- Consumes: `requirements.yaml`, `interface-registry.yaml`, `migration-chain.yaml`, and `sprint-board.yaml`.
- Produces: human-reviewable PI entry/exit contracts that reference, but do not duplicate, machine records.

- [x] **Step 1: Extend tests for PI document structure**

Require each PI file to contain exact headings for objective, entry conditions, Features, Requirement coverage, three Sprints, interface deliveries, schema revisions, Gates, real demo, recovery and rollback, exit conditions, DRI roles, and approval roles. Require every ID referenced in Markdown to exist in a registry.

- [x] **Step 2: Run tests and verify all seven files fail as missing**

Run: `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1`

Expected: seven `PI_FILE_MISSING` failures.

- [x] **Step 3: Write PI-0 through PI-2**

PI-0 establishes Requirement, Interface, ownership, greenfield scaffold, migration `0001`, Gate schema, design foundation, and 12 host/topology commitments. PI-1 delivers control plane, Runtime, Artifact core, MVP1, and the identity/audit/risk foundations needed by plugins and marketplace. PI-2 delivers applications, output representations, Skill/MCP catalog, MCP Apps first release, four host adapters, package contracts, plugin/marketplace control plane, and trust catalog.

- [x] **Step 4: Write PI-3 through PI-4**

PI-3 delivers MVP2, data/knowledge, Action, Workflow, LangGraph/Temporal orchestration boundaries, plugin sandbox execution, market entitlement/metering, and advanced MCP Apps interaction. PI-4 delivers MVP3, ontology factory/evolution, dynamic employee composition, market-asset composition, plugin revocation, and cross-host continuity.

- [x] **Step 5: Write PI-5 through PI-6**

PI-5 delivers MVP4, memory governance, operations, degradation/recovery, marketplace/plugin incident operations, and Disconnected Cell preproduction closure. PI-6 delivers hybrid/offline packaging, upgrade/rollback/DR, the 4-by-3 host/topology evidence matrix, marketplace/plugin final admission, promotion, observation, and GA gating.

- [x] **Step 6: Run PI validation**

Run: `pwsh -NoProfile -File scripts/verify-release-plan.ps1`

Expected: PI document failures are absent; Sprint and detailed design failures remain.

- [x] **Step 7: Commit**

```powershell
git add docs/superpowers/iterations/pi-*.md
git commit -m "docs(iterations): define seven program increments"
```

### Task 4: Twenty-one executable Sprint plans

**Files:**
- Create: `docs/superpowers/iterations/sprints/sprint-0.1.md` through `sprint-6.3.md`

**Interfaces:**
- Consumes: Sprint and Story records in `sprint-board.yaml`, corresponding Requirement and Interface records, predecessor ownership, and frontend design inputs.
- Produces: one implementation and acceptance contract per Sprint.

- [x] **Step 1: Extend tests for Sprint document structure and greenfield semantics**

Require every Sprint file to contain outcome, non-goals, Story table, DRI, Requirements, dependencies, file operations, surfaces, authorization, failing tests, implementation, contract/integration/E2E, fault injection, recovery, rollback, Gate inputs, demo, business sign-off, Done evidence, and carryover. Reject `Modify` unless the ownership matrix names a prior creating Story.

- [x] **Step 2: Run tests and verify 21 missing-file failures**

Run: `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1`

Expected: twenty-one `SPRINT_FILE_MISSING` failures.

- [x] **Step 3: Write PI-0 and PI-1 Sprint files**

Create Sprint 0.1–0.3 and 1.1–1.3 directly from the Board. PI-0 Sprint outcomes are scope/ownership, greenfield schema/interface scaffold, and validated delivery/Gate foundation. PI-1 Sprint outcomes are identity/control, Runtime/Artifact, and MVP1 action closure.

- [x] **Step 4: Write PI-2 and PI-3 Sprint files**

Create Sprint 2.1–2.3 and 3.1–3.3. Preserve the sequence package/application → Skill/MCP/MCP Apps/hosts → plugin/market control plane, then contract/data → Action/workflow/orchestration → sandbox/market entitlement/MVP2 closure.

- [x] **Step 5: Write PI-4 and PI-5 Sprint files**

Create Sprint 4.1–4.3 and 5.1–5.3. Preserve ontology proposal → publish/projection → dynamic employee/cross-host/plugin revocation, then ontology operations → memory/operations → degradation/recovery/offline rehearsal.

- [x] **Step 6: Write PI-6 Sprint files**

Create Sprint 6.1–6.3 for packaging and offline admission, 12-cell host/topology evidence plus disaster recovery, and final promotion/observation/rollback/GA decision. `platform-ga` remains a runtime acceptance target, never a planning-freeze result.

- [x] **Step 7: Run Sprint validation**

Run: `pwsh -NoProfile -File scripts/verify-release-plan.ps1`

Expected: PI/Sprint/Board consistency, file ownership, forward traceability, and reverse traceability pass.

- [x] **Step 8: Commit**

```powershell
git add docs/superpowers/iterations/sprints
git commit -m "docs(iterations): define twenty-one sprint contracts"
```

### Task 5: Parallel frontend experience-design track

**Files:**
- Create: `docs/superpowers/frontend-design/frontend-experience-program.md`
- Create: `docs/superpowers/frontend-design/information-architecture.md`
- Create: `docs/superpowers/frontend-design/design-system.md`
- Create: `docs/superpowers/frontend-design/role-workbenches.md`
- Create: `docs/superpowers/frontend-design/accessibility-localization-responsive.md`
- Create: `docs/superpowers/frontend-design/pi-0/sprint-design.md` through `docs/superpowers/frontend-design/pi-6/sprint-design.md`
- Modify: `acceptance/release/v1/design-traceability.yaml`

**Interfaces:**
- Consumes: approved user-visible Requirements, object state machines, authorization states, Interfaces, and Sprint sequence.
- Produces: IA IDs, journey IDs, surface IDs, component/state contracts, prototype-content digests, approval roles, and implementation test references.

- [x] **Step 1: Extend tests for complete user-visible design coverage**

For each `frontend_required: true` requirement, require role, journey, screen/surface, object states, Interface IDs, authorization states, empty/loading/error/degraded states, responsive checks, WCAG 2.2 AA checks, prototype digest, design approver, and implementation tests. Reject design records that reference unregistered objects, states, permissions, or interfaces.

- [x] **Step 2: Run tests and observe design failures**

Run: `pwsh -NoProfile -File scripts/verify-release-plan.ps1`

Expected: failures identify every user-visible requirement without a complete design record.

- [x] **Step 3: Define program, IA, and role workbenches**

Map the 15 modules into product navigation without adding a generic chat module. Define personal, operator, product/ontology, security/approval, tenant administrator, publisher, and release/operations workbenches. Include dynamic navigation derived from authorized capabilities and explicit cross-object links.

- [x] **Step 4: Define the design system and quality contract**

Use Ant Design as the sole general component system and Cytoscape.js only for graph-specialized views. Define semantic tokens, density, forms, tables, graphs, evidence, diff, timeline, status, approval, destructive-action confirmation, responsive breakpoints, Simplified Chinese/English behavior, keyboard navigation, focus, contrast, screen reader, and reduced-motion checks.

- [x] **Step 5: Define seven PI design packets**

Each PI packet covers its three Sprints while design leads user-interface implementation by one Sprint. Collect the four MVP journeys, Run/SubRun and cross-host continuation, degradation states, marketplace and publisher flows, MCP Apps/fallback, plugin security lifecycle, and Disconnected Cell offline/expiry/import/conflict/recovery experiences.

- [x] **Step 6: Complete traceability and compute design digests**

Update each design record with its approved Markdown artifact path and SHA-256 content digest. No visual artifact may introduce an unregistered business state.

- [x] **Step 7: Run design validation**

Run: `pwsh -NoProfile -File scripts/verify-release-plan.ps1`

Expected: `USER_VISIBLE_REQUIREMENT_WITHOUT_DESIGN` and design-reference failures are absent.

- [x] **Step 8: Commit**

```powershell
git add docs/superpowers/frontend-design acceptance/release/v1/design-traceability.yaml
git commit -m "docs(design): plan complete frontend experience track"
```

### Task 6: Canonical-document coverage and greenfield repair

**Files:**
- Modify: `docs/superpowers/specs/2026-09-01-metaplatform-product-modules-design.md`
- Modify: `docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md`
- Modify: `docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md`
- Modify: all eight engineering plans in `docs/superpowers/plans/`
- Modify: all four `docs/superpowers/plans/2026-09-01-mvp-0*.md`
- Modify: `docs/superpowers/plans/2026-09-01-metaplatform-first-release-closure.md`
- Modify: `docs/superpowers/plans/2026-09-01-platform-production-convergence-gates.md`
- Modify: `docs/superpowers/plans/2026-09-01-metaplatform-ga-release-and-cutover.md`
- Modify: `docs/README.md`

**Interfaces:**
- Consumes: validated registries and iteration/design documents.
- Produces: canonical documents with no conditional scope exits, implicit old-code prerequisites, broken ownership, or incomplete topology/extension acceptance.

- [x] **Step 1: Add canonical-corpus audit tests**

Scan canonical documents for `OUT_OF_SCOPE`, `NOT_IN_RUNTIME`, permanent `NOT_EXERCISED`, post-first-release deferral of mandatory capabilities, old source absolute paths, and file-operation tables where `Modify` lacks a current-tree file or an ownership predecessor. Require direct references to the PI/Sprint authority and all four extensions.

- [x] **Step 2: Run the audit and record all stable failure codes**

Run: `pwsh -NoProfile -File scripts/verify-release-plan.ps1 -WriteReceipt`

Expected: `FAILED`; `coverage-validation.json` lists the exact documents and records needing repair.

- [x] **Step 3: Repair product and agile authority**

Remove optional/post-first-release wording for MCP Apps, executable plugins, commercial marketplace, and Disconnected Cell. Point iteration authority to the seven PI files, twenty-one Sprint files, machine Board, and frontend program. Keep planning freeze distinct from implementation completion.

- [x] **Step 4: Repair engineering and MVP plans**

Change each first ownership of a nonexistent greenfield file from `Modify` to `Create`; name predecessor Stories for later modifications. Add missing extension consumers, target topology evidence, failure handling, recovery, rollback, and Requirement/Interface references without changing architectural authorities.

- [x] **Step 5: Repair closure, production Gate, and GA plans**

Require Cloud, Connected Private, and Disconnected Cell evidence independently; require the 12 host/topology cells; include marketplace, plugin, and MCP Apps admission/revocation/recovery evidence; keep `NOT_EXERCISED` from counting as pass.

- [x] **Step 6: Update documentation index**

Add direct sections for the implementation plan, seven PI plans, twenty-one Sprint plans, frontend design program, machine registries, validation command, and freeze-status interpretation.

- [x] **Step 7: Re-run complete planning validation**

Run: `pwsh -NoProfile -File scripts/verify-release-plan.ps1 -WriteReceipt`

Expected: all scope, reference, ownership, migration, interface, design, and canonical-corpus checks pass while freeze remains `DRAFT`.

- [x] **Step 8: Commit**

```powershell
git add docs acceptance/release/v1/coverage-validation.json
git commit -m "docs(planning): close first release coverage gaps"
```

### Task 7: Freeze evidence, independent review roles, and final verification

**Files:**
- Modify: `acceptance/release/v1/coverage-freeze.yaml`
- Create: `acceptance/release/v1/coverage-validation.json`
- Modify: `acceptance/repository-baseline.json`
- Modify: `scripts/verify-repository-baseline.ps1`

**Interfaces:**
- Consumes: a clean, fully validated Git tree and explicit approvals by product, architecture, security, data, operations, and release roles.
- Produces: a reproducible `FROZEN` aggregate whose input digests bind the complete planning corpus to one Git commit.

- [x] **Step 1: Add freeze-transition tests**

Require `-FreezeRequested` to fail when any approval is absent, any digest differs, the Git tree is dirty, the aggregate references a different commit, or any normal validation failure exists. Require the repository-baseline validator to guard all reads and produce a stable `FAILED` receipt rather than terminate early.

- [x] **Step 2: Run tests and verify DRAFT cannot freeze**

Run: `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1`

Expected: positive non-freeze fixture passes; freeze fixture without approvals fails with `FREEZE_APPROVAL_MISSING`.

- [x] **Step 3: Fix baseline validation robustness and index semantics**

Guard `Get-Content` behind required-file checks, compute the imported-document digest from `git show :<path>` for tracked inputs, and report a dedicated failure when index content cannot be read. Keep writing `acceptance/repository-baseline.json` for both pass and fail outcomes.

- [x] **Step 4: Record review decisions**

Populate approval records for product, architecture, security, data, operations, and release with role, decision `APPROVED`, reviewed Git commit, reviewed aggregate digest, and date. An executing agent may only record an approval when the project owner has explicitly delegated that role or a named reviewer has supplied the decision; otherwise the aggregate remains `DRAFT` and validation reports the missing approvals.

- [x] **Step 5: Compute freeze inputs and set status**

From the clean candidate tree, compute every listed input digest, the aggregate digest, and the candidate Git commit. Set `status: FROZEN` only if all six approval records are valid for the same aggregate. If approvals are not authorized, set `status: DRAFT` and preserve the complete passing technical validation evidence without claiming freeze.

- [x] **Step 6: Run all verification commands**

Run:

```powershell
pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1
pwsh -NoProfile -File scripts/verify-release-plan.ps1 -FreezeRequested -WriteReceipt
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
git diff --check
git status --short
```

Expected: both validator suites pass, both receipts report pass, `git diff --check` emits nothing, and the only pre-commit changes are the expected freeze and receipt files.

- [ ] **Step 7: Commit the freeze candidate**

```powershell
git add scripts acceptance docs
git commit -m "docs(release): freeze first release planning scope"
```

- [ ] **Step 8: Verify the committed state and publish status**

Run:

```powershell
pwsh -NoProfile -File scripts/verify-release-plan.ps1 -FreezeRequested
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
git diff --check HEAD^ HEAD
git status --short --branch
```

Expected: all checks pass and the worktree is clean. Report planning coverage and freeze status separately from implementation and GA status.

## Self-review result

- Every section of the approved coverage-freeze design maps to Tasks 1–7.
- The plan covers 15 modules, object-operation Requirements, four MVPs, four hosts, three topologies, four mandatory extension capabilities, 7 PI files, 21 Sprint files, the frontend track, greenfield ownership, `0001`–`0014`, forward/reverse traceability, canonical repairs, freeze state, digests, approvals, and non-GA semantics.
- No deferred-work marker or unspecified implementation step is present.
- Registry IDs and validator function names are introduced once and consumed consistently.
