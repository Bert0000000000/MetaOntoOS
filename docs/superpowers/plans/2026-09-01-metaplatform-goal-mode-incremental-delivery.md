# MetaPlatform Goal-Mode Incremental Delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish machine-verifiable PI/Sprint delivery goals and a fail-closed unified-deployment gate without changing the frozen first-release product scope.

**Architecture:** `delivery-goals.yaml` is an execution projection over the existing Requirement, Interface, Sprint and PI authorities. A dedicated validator derives and checks the 7 PI goals, 21 Sprint goals and 1 unified-deployment goal; it never owns product scope, runtime state or Gate conclusions. State transitions create immutable delivery receipts, while the unified-deploy runner refuses to invoke Docker until all PI goals are `DELIVERABLE` and a final candidate binds the full platform artifacts.

**Tech Stack:** JSON-compatible YAML 1.2, JSON Schema Draft 2020-12, PowerShell 7, SHA-256, Git, Docker Compose, existing release-plan validation.

**Spec:** `docs/superpowers/specs/2026-09-01-metaplatform-goal-mode-incremental-delivery-design.md`

## Global Constraints

- The fixed first-release scope remains all 15 modules, four MVPs, four hosts, three topologies, MCP Apps, executable plugins, commercial marketplace and Disconnected Cell; Goal Board records cannot add, drop or downgrade it.
- `DELIVERABLE` is pre-deployment readiness only. It must never be displayed or persisted as Feature Done, PI Exit, deployed, `PASSED` Gate or `platform-ga=PASSED`.
- Existing `requirements.yaml`, `interface-registry.yaml`, `migration-chain.yaml`, `sprint-board.yaml`, `design-traceability.yaml`, PI/Sprint Markdown and the Employee Runtime remain their current authorities.
- Every goal status is digest-bound. A referenced code, schema, interface, configuration, dependency, test or evidence change invalidates prior `DELIVERABLE` evidence.
- Docker Compose is a single cumulative full-platform verification after all PI goals are `DELIVERABLE`; no per-PI Compose environment, production secret, source-repository runtime or tag-only image is allowed.
- All state-changing commands fail closed and require a program-governance subject, an idempotency key, a target goal ID, an allowed predecessor status and immutable evidence references.
- This is a post-freeze governance change. The existing frozen record remains historical until a new candidate, aggregate Digest and approvals have been validated; no command may overwrite it in place.

---

### Task 1: Define the change-control and delivery-goal schemas

**Files:**
- Create: `acceptance/release/v1/goal-mode-change.yaml`
- Create: `acceptance/release/v1/goal-mode-change.schema.json`
- Create: `acceptance/release/v1/delivery-goals.yaml`
- Create: `acceptance/release/v1/delivery-goals.schema.json`
- Create: `acceptance/release/v1/delivery-receipts.yaml`
- Create: `acceptance/release/v1/delivery-receipts.schema.json`
- Test: `scripts/tests/verify-delivery-goals.tests.ps1`

**Interfaces:**
- Consumes: existing `sprint-board.yaml`, `requirements.yaml`, `interface-registry.yaml`, `migration-chain.yaml` and approved goal-mode spec.
- Produces: `DeliveryGoal`, `GoalBlocker`, `DeliverableReceipt`, `UnifiedDeployCandidate` and `UnifiedDeployReceipt` records, all JSON Schema validated.

- [ ] **Step 1: Write the failing schema and cardinality tests**

Add a fixture containing 7 PI goals, 21 Sprint goals and one `GOAL-UNIFIED-DEPLOY`. Add assertions that reject unknown goal fields, a missing Sprint goal, a duplicate source Sprint, a non-PI parent, a `DELIVERABLE` goal without a receipt, and a unified-deploy goal with a PI/Sprint source reference.

```powershell
Assert-GoalFailure -Name "missing Sprint goal" -Expected "DELIVERY_SPRINT_GOAL_COUNT_INVALID" -Mutate {
    param($root)
    Remove-Goal -Root $root -GoalId "GOAL-SPRINT-6.3"
}
Assert-GoalFailure -Name "deliverable without receipt" -Expected "DELIVERABLE_RECEIPT_MISSING" -Mutate {
    param($root)
    Set-GoalStatus -Root $root -GoalId "GOAL-SPRINT-1.1" -Status "DELIVERABLE"
}
```

- [ ] **Step 2: Run the test to verify the validator is absent**

Run: `pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1`

Expected: failure because `Test-DeliveryGoals` is not exported and no Goal Board schema/data files exist.

- [ ] **Step 3: Add strict schemas and an initial change record**

Set `additionalProperties: false` on all new objects. Require `goal_id`, `kind`, `status`, `dependency_goal_ids`, `requirement_ids`, `interface_ids`, `evidence_refs`, `input_digest`, `blockers` and `updated_at` for every `DeliveryGoal`. Limit normal goal status to `PLANNED`, `READY`, `ACTIVE`, `BLOCKED`, `DELIVERABLE`, `INVALIDATED`; limit unified deployment to `PLANNED`, `READY`, `ACTIVE`, `BLOCKED`, `PASSED`, `FAILED`.

Create `goal-mode-change.yaml` with ID `CHANGE-2026-09-01-GOAL-MODE`, scope `DELIVERY_GOVERNANCE`, source spec path, explicit declaration `first_release_scope_changed: false`, affected authority paths, candidate status `PROPOSED`, and required approval roles `product`, `architecture`, `security`, `data`, `operations`, `release`.

- [ ] **Step 4: Run the schema/cardinality tests to verify they pass**

Run: `pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1`

Expected: schema fixtures pass; every mutation reports its named stable failure code.

- [ ] **Step 5: Commit the schema contract**

```powershell
git add acceptance/release/v1/goal-mode-change.* acceptance/release/v1/delivery-goals.* acceptance/release/v1/delivery-receipts.* scripts/tests/verify-delivery-goals.tests.ps1
git commit -m "test(delivery): define goal mode contracts"
```

### Task 2: Build the Goal Board validator and canonical generator

**Files:**
- Create: `scripts/lib/DeliveryGoals.Validation.psm1`
- Create: `scripts/new-delivery-goal-board.ps1`
- Create: `scripts/verify-delivery-goals.ps1`
- Modify: `scripts/tests/verify-delivery-goals.tests.ps1`

**Interfaces:**
- Consumes: `Test-DeliveryGoals -ProjectRoot <string> -RequireDeliverable <bool>`.
- Produces: `{ Status, Failures, Metrics, GoalDigests, UnifiedDeployReady }`, where `Metrics` exposes `PIGoals`, `SprintGoals`, `UnifiedDeployGoals` and `DeliverableGoals`.

- [ ] **Step 1: Write failing traceability tests**

Add tests requiring deterministic IDs and parentage: `GOAL-PI-<n>` references exactly the matching PI record; `GOAL-SPRINT-<n.m>` references exactly the matching `sprint-board.yaml` record and parent `GOAL-PI-<n>`; `GOAL-UNIFIED-DEPLOY` depends exactly on all seven PI goals.

```powershell
Assert-GoalFailure -Name "wrong parent" -Expected "DELIVERY_GOAL_PARENT_MISMATCH" -Mutate {
    param($root)
    Set-GoalParent -Root $root -GoalId "GOAL-SPRINT-2.1" -ParentGoalId "GOAL-PI-3"
}
Assert-GoalFailure -Name "unknown interface" -Expected "DELIVERY_GOAL_UNKNOWN_INTERFACE" -Mutate {
    param($root)
    Add-GoalInterface -Root $root -GoalId "GOAL-SPRINT-2.1" -InterfaceId "IF-REST-NOT-REGISTERED"
}
```

- [ ] **Step 2: Run the traceability tests to verify they fail**

Run: `pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1`

Expected: failure because generator and `Test-DeliveryGoals` do not yet implement source/parent/interface checks.

- [ ] **Step 3: Implement `New-DeliveryGoalBoard` and `Test-DeliveryGoals`**

Implement `New-DeliveryGoalBoard -ProjectRoot <string> -OutputPath <string>` to read the existing Sprint Board and produce exactly 29 goals in `PLANNED` status. Sprint goal Requirement/Interface arrays are copied from their exact source Sprint; PI goal arrays are sorted unique aggregates of their three Sprint children; all initial `evidence_refs` and `blockers` are empty; initial `input_digest` is SHA-256 over canonical source references and values.

Implement `Test-DeliveryGoals` to validate schemas, IDs, counts, parentage, source Requirement/Interface references, dependency DAG, type-specific statuses and receipt references. Return failure codes including `DELIVERY_PI_GOAL_COUNT_INVALID`, `DELIVERY_SPRINT_GOAL_COUNT_INVALID`, `DELIVERY_GOAL_PARENT_MISMATCH`, `DELIVERY_GOAL_SOURCE_MISMATCH`, `DELIVERY_GOAL_UNKNOWN_REQUIREMENT`, `DELIVERY_GOAL_UNKNOWN_INTERFACE`, `DELIVERY_GOAL_DEPENDENCY_CYCLE` and `DELIVERABLE_RECEIPT_MISSING`.

- [ ] **Step 4: Generate the committed initial Goal Board**

Run: `pwsh -NoProfile -File scripts/new-delivery-goal-board.ps1 -ProjectRoot . -OutputPath acceptance/release/v1/delivery-goals.yaml`

Expected: 7 PI goals, 21 Sprint goals and one unified-deploy goal; all status values are `PLANNED`, and no receipt claims a completed delivery.

- [ ] **Step 5: Run the validator and tests to verify they pass**

Run:

```powershell
pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1
pwsh -NoProfile -File scripts/verify-delivery-goals.ps1
```

Expected: 29 valid goals, 0 `DELIVERABLE` goals and `UnifiedDeployReady=false`.

- [ ] **Step 6: Commit canonical goal registration**

```powershell
git add scripts/lib/DeliveryGoals.Validation.psm1 scripts/new-delivery-goal-board.ps1 scripts/verify-delivery-goals.ps1 scripts/tests/verify-delivery-goals.tests.ps1 acceptance/release/v1/delivery-goals.yaml
git commit -m "feat(delivery): register PI and Sprint goals"
```

### Task 3: Enforce state transitions, evidence and invalidation

**Files:**
- Create: `scripts/set-delivery-goal-state.ps1`
- Modify: `scripts/lib/DeliveryGoals.Validation.psm1`
- Modify: `scripts/tests/verify-delivery-goals.tests.ps1`
- Modify: `acceptance/release/v1/delivery-receipts.yaml`

**Interfaces:**
- Consumes: `Set-DeliveryGoalState -ProjectRoot <string> -GoalId <string> -ExpectedStatus <string> -NewStatus <string> -Actor <string> -IdempotencyKey <guid> -EvidenceRefs <string[]>`.
- Produces: one append-only `DeliverableReceipt` or a stable non-zero failure; direct edits of a `DELIVERABLE` status are rejected by the validator.

- [ ] **Step 1: Write failing transition tests**

Cover allowed transitions `PLANNED→READY`, `READY→ACTIVE`, `ACTIVE→BLOCKED`, `BLOCKED→ACTIVE`, `ACTIVE→DELIVERABLE`, `DELIVERABLE→INVALIDATED` and `INVALIDATED→READY`. Reject `PLANNED→DELIVERABLE`, missing governance actor, non-GUID idempotency key, duplicate idempotency key with different payload, a PI transition before all child Sprint goals are deliverable, and a receipt whose digest differs from the goal input digest.

```powershell
Assert-GoalFailure -Name "skip active" -Expected "DELIVERY_GOAL_TRANSITION_INVALID" -Mutate {
    param($root)
    Set-DeliveryGoalState -ProjectRoot $root -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "DELIVERABLE" -Actor "program-governance" -IdempotencyKey ([guid]::NewGuid()) -EvidenceRefs @("evidence/test")
}
```

- [ ] **Step 2: Run transition tests to verify they fail**

Run: `pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1`

Expected: failure because `Set-DeliveryGoalState` does not exist.

- [ ] **Step 3: Implement the fail-closed transition command**

Require exact expected status, actor prefix `program-governance:`, a GUID idempotency key, and evidence references that resolve to committed paths or immutable external Digests. For `DELIVERABLE`, calculate the current goal input digest from the referenced source records and evidence; append a `DELIVERABLE` receipt before atomically updating the Goal Board. For `INVALIDATED`, append an invalidation receipt referencing the prior receipt and change reason. Refuse to mutate `GOAL-UNIFIED-DEPLOY` through this command.

- [ ] **Step 4: Run transition and regression tests to verify they pass**

Run: `pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1`

Expected: valid state progression produces one receipt; all prohibited transitions and stale digests fail closed.

- [ ] **Step 5: Commit goal state control**

```powershell
git add scripts/set-delivery-goal-state.ps1 scripts/lib/DeliveryGoals.Validation.psm1 scripts/tests/verify-delivery-goals.tests.ps1 acceptance/release/v1/delivery-receipts.yaml
git commit -m "feat(delivery): enforce goal evidence transitions"
```

### Task 4: Attach goals to PI/Sprint contracts without duplicating scope

**Files:**
- Modify: `docs/superpowers/iterations/pi-0-foundation-and-scope.md`
- Modify: `docs/superpowers/iterations/pi-1-control-runtime-order.md`
- Modify: `docs/superpowers/iterations/pi-2-application-skill-mcp-host.md`
- Modify: `docs/superpowers/iterations/pi-3-contract-data-action-orchestration.md`
- Modify: `docs/superpowers/iterations/pi-4-ontology-factory-dynamic-employee.md`
- Modify: `docs/superpowers/iterations/pi-5-ontology-memory-operations.md`
- Modify: `docs/superpowers/iterations/pi-6-hybrid-offline-marketplace-ga.md`
- Modify: `docs/superpowers/iterations/sprints/sprint-0.1.md` through `sprint-6.3.md`
- Modify: `docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md`
- Modify: `docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md`
- Modify: `scripts/lib/DeliveryGoals.Validation.psm1`
- Modify: `scripts/tests/verify-delivery-goals.tests.ps1`

**Interfaces:**
- Consumes: the generated Goal Board IDs.
- Produces: one `## Delivery goal` section per PI/Sprint document and cross-document validation with no new Requirement/Interface ownership.

- [ ] **Step 1: Write failing document-reference tests**

Require every PI document to contain `Goal ID: GOAL-PI-n`, every Sprint document to contain `Goal ID: GOAL-SPRINT-n.m`, and all documents to define `DELIVERABLE` as pre-deployment readiness rather than deployment or GA.

```powershell
Assert-GoalFailure -Name "missing PI reference" -Expected "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING" -Mutate {
    param($root)
    Remove-GoalReference -Root $root -Path "docs/superpowers/iterations/pi-4-ontology-factory-dynamic-employee.md"
}
```

- [ ] **Step 2: Run the document-reference test to verify it fails**

Run: `pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1`

Expected: all 28 existing PI/Sprint documents fail with `DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING`.

- [ ] **Step 3: Add focused Delivery goal sections**

Each PI section must name its PI goal, its three child Sprint goals, the PI `DELIVERABLE` aggregation rule, the distinction from PI Exit, and the fact that Docker is deferred to `GOAL-UNIFIED-DEPLOY`. Each Sprint section must name its goal ID, source Requirement/Interface authority, evidence required to request `DELIVERABLE`, invalidation triggers and the prohibition on presenting it as Feature Done. Update the agile model and master plan to state the same governance rule once, referring to Goal Board for IDs.

- [ ] **Step 4: Run document and release-plan validations**

Run:

```powershell
pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1
pwsh -NoProfile -File scripts/verify-delivery-goals.ps1
pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1
pwsh -NoProfile -File scripts/verify-release-plan.ps1
```

Expected: every planned document maps to exactly one goal and existing 745 Requirement / 38 Interface / 7 PI / 21 Sprint coverage remains unchanged.

- [ ] **Step 5: Commit delivery-goal documentation**

```powershell
git add docs/superpowers/iterations docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md scripts/lib/DeliveryGoals.Validation.psm1 scripts/tests/verify-delivery-goals.tests.ps1
git commit -m "docs(delivery): attach goals to PI and Sprint contracts"
```

### Task 5: Gate unified deployment and define the cumulative Compose contract

**Files:**
- Create: `acceptance/release/v1/unified-deploy-candidate.schema.json`
- Create: `acceptance/release/v1/unified-deploy-candidate.yaml`
- Create: `acceptance/release/v1/unified-deploy-receipts.schema.json`
- Create: `acceptance/release/v1/unified-deploy-receipts.yaml`
- Create: `infra/compose/unified-deploy.contract.yaml`
- Create: `scripts/verify-unified-deploy.ps1`
- Create: `scripts/run-unified-deploy.ps1`
- Modify: `scripts/lib/DeliveryGoals.Validation.psm1`
- Modify: `scripts/tests/verify-delivery-goals.tests.ps1`

**Interfaces:**
- Consumes: all seven PI goals at `DELIVERABLE`, a signed final candidate and `infra/compose/unified-deploy.contract.yaml`.
- Produces: `UnifiedDeployReadiness`, a fail-closed command result, then only after actual platform services exist an immutable `UnifiedDeployReceipt`.

- [ ] **Step 1: Write failing unified-deploy precondition tests**

Test that `run-unified-deploy.ps1` returns `UNIFIED_DEPLOY_NOT_READY` while any PI goal is `PLANNED`, `READY`, `ACTIVE`, `BLOCKED` or `INVALIDATED`; test that a candidate missing commit, image digest, schema head, interface digest, config digest or compose digest returns `UNIFIED_DEPLOY_CANDIDATE_INVALID`; test that a local Compose pass cannot produce `platform-ga=PASSED`.

```powershell
Assert-UnifiedDeployFailure -Name "PI not deliverable" -Expected "UNIFIED_DEPLOY_NOT_READY" -Mutate {
    param($root)
    Set-GoalStatus -Root $root -GoalId "GOAL-PI-6" -Status "ACTIVE"
}
```

- [ ] **Step 2: Run the unified-deploy test to verify it fails**

Run: `pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1`

Expected: failure because unified candidate schemas and runner do not exist.

- [ ] **Step 3: Implement candidate validation and refusal-first runner**

Define the Compose contract with required named sections `services`, `networks`, `volumes`, `bootstrap`, `migrations`, `seed`, `health`, `mvp_e2e`, `fault_injection`, `recovery` and `rollback`; it is a contract, not a fake partial service stack. `run-unified-deploy.ps1` must first call `verify-delivery-goals.ps1 -RequireDeliverable`, verify a candidate signed by the required roles, then verify all actual referenced Compose service images have immutable Digests. Until the full platform implementation supplies those services, the command must exit non-zero with `UNIFIED_DEPLOY_CANDIDATE_INVALID` and create no success receipt.

- [ ] **Step 4: Run fail-closed unified-deploy tests**

Run:

```powershell
pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1
pwsh -NoProfile -File scripts/verify-unified-deploy.ps1
```

Expected: current planned-only repository reports not-ready/invalid-candidate, never a Docker or GA success; controlled fixtures with all required fields prove the readiness branch.

- [ ] **Step 5: Commit unified-deployment guardrails**

```powershell
git add acceptance/release/v1/unified-deploy-* infra/compose/unified-deploy.contract.yaml scripts/verify-unified-deploy.ps1 scripts/run-unified-deploy.ps1 scripts/lib/DeliveryGoals.Validation.psm1 scripts/tests/verify-delivery-goals.tests.ps1
git commit -m "feat(deployment): gate unified delivery candidate"
```

### Task 6: Integrate goal validation into release governance and re-freeze

**Files:**
- Modify: `scripts/verify-release-plan.ps1`
- Modify: `scripts/lib/ReleasePlan.Validation.psm1`
- Modify: `scripts/tests/verify-release-plan.tests.ps1`
- Modify: `acceptance/release/v1/coverage-freeze.schema.json`
- Modify: `acceptance/release/v1/coverage-freeze.yaml`
- Modify: `acceptance/release/v1/coverage-validation.json`
- Modify: `acceptance/release/v1/goal-mode-change.yaml`
- Modify: `docs/README.md`

**Interfaces:**
- Consumes: release-plan validation plus `Test-DeliveryGoals` and the Goal Mode change record.
- Produces: a new planning-freeze candidate that explicitly supersedes the historical freeze only after all technical validation and required role approvals bind the same Git commit and aggregate Digest.

- [ ] **Step 1: Write failing release-governance tests**

Add tests that reject a missing Goal Board schema/data pair, a release validator that skips Goal Board validation, a frozen change record with absent role approval, an aggregate missing a Goal Board input Digest, and any attempt to mark a planned PI `DELIVERABLE` without evidence.

```powershell
Assert-HasFailure -Name "goal mode omitted from freeze" -Expected "FREEZE_INPUT_MISSING" -FreezeRequested -Mutate {
    param($root)
    Remove-FreezeInput -Root $root -Path "acceptance/release/v1/delivery-goals.yaml"
}
```

- [ ] **Step 2: Run the release-governance tests to verify they fail**

Run: `pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1`

Expected: failure because the existing release validator does not consume Goal Board artifacts.

- [ ] **Step 3: Implement validation composition and freeze supersession**

Call `Test-DeliveryGoals` from `Test-ReleasePlan`; copy its stable failures into the release result with `DELIVERY_` codes intact. Extend the release CLI schema loop to validate Goal Board, receipt, unified candidate and unified receipt schemas. Extend the freeze record with `supersedes_freeze_commit`, `change_control_id` and the expanded canonical Git-blob digest input list. Set the change record to `VALIDATED` only after all non-freeze tests pass; set it to `APPROVED` and produce a new `FROZEN` aggregate only after explicit product, architecture, security, data, operations and release approvals are present for the same candidate.

- [ ] **Step 4: Run the complete validation matrix**

Run:

```powershell
pwsh -NoProfile -File scripts/tests/verify-delivery-goals.tests.ps1
pwsh -NoProfile -File scripts/tests/verify-release-schemas.tests.ps1
pwsh -NoProfile -File scripts/tests/verify-release-plan.tests.ps1
pwsh -NoProfile -File scripts/tests/verify-repository-baseline.tests.ps1
pwsh -NoProfile -File scripts/verify-delivery-goals.ps1
pwsh -NoProfile -File scripts/verify-unified-deploy.ps1
pwsh -NoProfile -File scripts/verify-release-plan.ps1
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
git diff --check
```

Expected: Goal Board is structurally valid but all goals remain `PLANNED`; unified deployment is explicitly not ready; existing scope coverage is unchanged; no false Feature Done, deployment or GA result is produced.

- [ ] **Step 5: Obtain approvals and create the new freeze candidate**

Request or record the six named role decisions only when the project owner explicitly delegates the roles or named reviewers provide them. Compute all freeze input digests from the candidate Git blobs, calculate the sorted aggregate Digest, bind all approval records to that same candidate/Digest, and preserve the prior freeze commit in `supersedes_freeze_commit`.

- [ ] **Step 6: Run frozen-state verification and commit**

Run:

```powershell
pwsh -NoProfile -File scripts/verify-release-plan.ps1 -FreezeRequested -WriteReceipt
pwsh -NoProfile -File scripts/verify-repository-baseline.ps1
git diff --check
git status --short
```

Expected: only expected freeze/receipt changes exist before commit, all validators pass, and the new aggregate is `FROZEN` without claiming implementation or GA.

```powershell
git add acceptance/release/v1 docs scripts infra
git commit -m "docs(release): freeze goal mode delivery governance"
```

## Execution sequence after this plan

Execute the existing PI-0 through PI-6 implementation plans through their corresponding Sprint goals. Move a Sprint goal only through the fail-closed state command; aggregate it into its PI goal only when all three child goals have validated receipts. Do not invoke `run-unified-deploy.ps1` until the validator reports all PI goals deliverable. When it is ready, the existing platform engineering plans must supply the real service images, final candidate, local Compose implementation, MVP E2Es, fault injection, recovery and target-topology promotion evidence; the guardrail introduced here intentionally rejects missing components rather than simulating success.
