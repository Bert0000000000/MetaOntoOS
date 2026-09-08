# MetaPlatform documentation authority

## Read order

1. [Greenfield repository design](superpowers/specs/2026-09-01-metaplatform-ontology-greenfield-repository-design.md)
2. [Target platform architecture](superpowers/specs/2026-08-31-federated-digital-employee-platform-design.md)
3. [Product module design](superpowers/specs/2026-09-01-metaplatform-product-modules-design.md)
4. [Runtime WorkItem priority and dependency authority ADR](adr/2026-09-08-runtime-work-item-priority-dependency.md)
5. [Intelligent orchestration ADR](adr/2026-09-01-intelligent-orchestration-engine.md)
6. [Tenant transaction context ADR](adr/2026-09-04-tenant-transaction-guc-normalization.md)
7. [Agile delivery operating model](superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md)
8. [Complete agile delivery plan](superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md)
9. [First-release closure plan](superpowers/plans/2026-09-01-metaplatform-first-release-closure.md)
10. [Production convergence Gates](superpowers/plans/2026-09-01-platform-production-convergence-gates.md)

## Engineering plans

- [Runtime WorkItem priority/dependency plan](superpowers/plans/2026-09-08-runtime-work-item-priority-dependency.md) — accepted Sprint 1.2 contract and TDD sequence for the missing WorkItem fields; implementation evidence is recorded in the Sprint 1.2 delivery ledger and does not claim formal Sprint completion.

- [Real SeaweedFS provider probe](superpowers/specs/2026-09-07-seaweedfs-provider-probe-report.md) — pinned 4.34 disposable Docker verification: 6 passed / 2 failed / 0 skipped, independently reproduced. Exact old-version GET and deleted-version HEAD return HTTP 412 with original If-Match although unconditioned version access is correct. The client contract is unchanged; this candidate is not admitted and production Gate status is unchanged.

- [Deployment genesis baseline proposal](superpowers/specs/2026-09-07-deployment-genesis-baseline-design.md) — independently reviewed as a Proposed gap record, not an executable installer. Initial policy content and the first employee/assignment/HostSession/Run/Lease form an unresolved authority dependency. Exact owner operations, migration and machine contracts require an explicit ADR; the order Runtime readiness RED remains visible.

- Policy content validation now works from a built wheel as well as a source
  checkout. `build_support.py` copies the single maintained policy Schema into
  the wheel and source distribution; package-resource loading enforces the same
  SHA256 pin. Distribution tests cover direct wheel and sdist-to-wheel builds,
  exact Schema bytes, missing/tampered resources, and rejection of wheels missing
  internal dependencies without borrowing editable source packages. This does
  not implement the Artifact/Approval owner or its providers.

Artifact content contract round1 fixes the exact M03/M12/Control command Interface
annotations and closed ordered bundle-slot Schema. Schema checks do not implement
the owner; the corrected Proposed/BLOCKED package awaits fresh independent rereview.

- [Artifact content owner prerequisite](superpowers/specs/2026-09-07-artifact-content-owner-contract.md) — Proposed / BLOCKED docs/schema/RED correction: PostgreSQL bindings and lifecycle, SeaweedFS exact policy bytes, null-preserving encoding and unchanged legacy Envelope descriptors; exact planned0003b owner/grants/rollback. The pure null-preserving encoder and validation boundary are implemented and independently reviewed; a new 14-case 0003b migration RED locks the missing owner schema/ACL surface. Implementation acceptance remains pending because the legacy Envelope path still fails the five null-preserving owner RED cases.

- The bounded owner prerequisites now include the reviewed `31b45c9` fenced `mate_clients.seaweedfs` client boundary (43 focused tests), `bd132dc`'s injected-signer/version-pinned S3 transport adapter (50 combined client/transport tests), and `67df86d`'s STORY-6.2-01 SeaweedFS/Artifact Object API admission profiles (36 Helm/schema checks, immutable `NOT_IN_RUNTIME` ConfigMaps only). The adapter tests are HTTP contract doubles, not live provider acceptance. Real SeaweedFS/Object API workloads, Artifact lifecycle authority, recovery/rollback, and production `object-storage` Gate evidence remain `NOT_EXERCISED`; these increments do not close 3B.3b.

- `c2db980` adds the reviewed pure metadata codec for closed content descriptors/references (64 focused tests); it preserves legacy Envelope bytes and does not implement the general policy-content JCS encoder, Artifact owner, database bindings or storage authority.

- `e767642` adds the reviewed access-review campaign publication prerequisite: declaration completeness, current enabled human reviewers, exact current published assignment pins, and final due-time fencing. It does not implement review outcomes, nonresponse execution, retention/legal-hold deletion, Approval/Evidence/Receipt, or SQL provenance.

- `a40d914` adds the reviewed Runtime/Artifact authorized-reader boundary (63 focused reader tests; 127 with metadata codec). It requires injected verified owner context and content validation, performs exact selector/pin checks and a final owner fence, and never supplies a default authority. Real signature verification, database owner/lifecycle, SeaweedFS, schema/archive validation, recovery and E2E remain `NOT_EXERCISED`.

- `36ee7e7` plus fix `e4eb6d6` adds the reviewed pure `policy-content-json-1` decoder. It validates the nine closed policy document kinds against the repository-pinned schema, preserves explicit nulls, rejects duplicate keys/BOM/invalid UTF-8/surrogates/non-finite or unsafe integers/trailing bytes, and enforces 8 MiB/64-level limits; focused tests are 28 passed and the kernel suite is 151 passed, with Ruff and strict Mypy clean. The codec deliberately does not claim RFC8785/JCS and does not implement Artifact owner, authorization, storage, DB/migration, digest binding, REST or Gate evidence; those remain `NOT_EXERCISED` and 3B.3b remains Proposed/BLOCKED.

- `1c3f123` plus fix `33bbc66` adds the reviewed closed `PolicyVersion2.0`/`PolicyTestProfile1` wire contracts in the authoritative Control Plane payload module. It preserves legacy `PolicyVersionPayload`, requires the five same-tenant Artifact selectors and explicit nullable fields, rejects unknown Evidence/link members, and enforces lowercase UUID and safe-integer reference bounds. Focused tests are 9 passed; the Control Plane suite is 310 passed with 295 existing provider/live skips. This is shape validation only: real source selection, Artifact owner reads, independent FGA/OPA evaluation, Evidence/attestation-link issuance, 0003b persistence, replay/recovery and Gate evidence remain `NOT_EXERCISED`; 3B.3b remains Proposed/BLOCKED.

- `7a45e10` adds the reviewed closed `PolicyAttestationSourceSnapshot1` source-shape contract in the Control Plane authorization module. It preserves the exact fifteen producer pins, enforces same-tenant Artifact selectors, `profile_ref == selection_policy_ref`, future timezone-aware expiry, strict digest/UUID/safe-integer bounds, and rejects unknown Evidence/link members. Focused tests are 14 passed; the Control Plane suite is 324 passed with 295 existing provider/live skips; Ruff and strict Mypy are clean. This is shape validation only: real source-owner selection/fencing, Artifact owner reads, independent evaluator/issuer/runner provenance, Evidence/attestation-link persistence, 0003b, replay/recovery, and Gate evidence remain `NOT_EXERCISED`; 3B.3b remains Proposed/BLOCKED.

- `60b3669` adds the reviewed closed `PolicyAuthorityEvaluation1` value contract and nested OPA/reviewer/policy-test shapes. It enforces strict UUID/Digest bounds, UTC and future expiry capped by authentication expiry, sorted unique pins/reviewer sets/case results, reviewer cardinality, complete case counts, and `POLICY_TEST` purpose coupling, while preserving legacy `ProviderEvaluation`. Focused tests are 15 passed; the Control Plane suite is 339 passed with 295 existing provider/live skips; Ruff and strict Mypy are clean. This is a pure value shape only: no FGA/OPA execution, Artifact reads, independent issuer, Evidence persistence, database/migration, REST or Gate evidence; 3B.3b remains Proposed/BLOCKED.

- `690165f` plus test fix `6945f9f` adds the reviewed Control Plane policy-attestation owner boundary. The caller may submit only `purpose` and `idempotency_key`; source/evaluation/risk/allow facts must be acquired by the injected owner, and absent owner or owner errors fail closed without fake Evidence or Receipt. Focused tests are 4 passed; the Control Plane suite is 357 passed with 295 existing provider/live skips; Ruff, strict Mypy and diff checks are clean. This is a producer port only: real pinned FGA/OPA evaluation, Evidence persistence, SQL owner, migration and Gate evidence remain `NOT_EXERCISED`.

- `0ff9b26` plus fix `c282f15` adds the reviewed closed `PolicyActorAssertion1` signed-payload shape in the Runtime repository boundary. It reuses the existing Runtime policy reference/purpose types, enforces the fixed Artifact-owner audience, strict UUID/Digest/counter bounds, UTC deadlines, future expiry capped by authentication expiry, and rejects zero identifiers. Focused tests are 17 passed; the Orchestrator suite is 86 passed with 99 existing skips; Ruff and strict Mypy are clean. The review fix specifically closed non-UTC offsets and nested zero UUIDs. This remains shape validation only: signature/key/transport proof, owner authorization, Artifact reads, persistence, migrations and Gate evidence are `NOT_EXERCISED`; 3B.3b remains Proposed/BLOCKED.

- `a2eace0` adds the reviewed pure `PolicyRunnerProfile1` deployment-profile contract: pinned engine/runner/validator/capability Digests, nonempty entrypoint/version, positive safe integer limits, and fixed `DENY` network / `READ_ONLY` filesystem. Focused tests are 14 passed; Control Plane is 353 passed with 295 existing provider/live skips; Ruff and strict Mypy are clean. No runner, capability loader, FGA/OPA, Artifact, issuer, database, migration or Gate behavior is implemented.

- `aa07d56` adds the reviewed closed `PolicyTestAttestationLink1` value contract with all 43 required fields, cross-reference pin equality, strict Digest/UUID/counter/UTC/deadline validation, and no owner or persistence behavior. Focused tests are 110 passed; Kernel is 261 passed; Ruff and strict Mypy are clean. It does not create links, Evidence, Receipts, SQL or migrations.

- `a1f82ba` adds the reviewed Runtime `link_policy_test_attestation` boundary. It accepts only `{evidence_digest, idempotency_key}`, requires an injected owner adapter, and fails closed with `APPROVAL_OWNER_UNAVAILABLE` when the planned owner is absent. Focused tests are 6 passed; Orchestrator is 92 passed with 99 existing skips; Ruff and strict Mypy are clean. No fake link/Receipt, in-memory authority, SQL, REST or persistence was added.

- `4928aa6` adds the reviewed pure `canonical_policy_content_bytes` encoder for `policy-content-json-1`: it preserves explicit JSON nulls, uses UTF-16 JCS key ordering and deterministic UTF-8 output, applies number/size/depth limits, and rejects unsafe or implicit values. Focused tests are 13 passed and the Kernel suite is 274 passed; Ruff, strict Mypy and diff checks are clean. Legacy `canonical_json_bytes`/`ArtifactEnvelope` bytes are unchanged; schema ownership, Artifact persistence, SeaweedFS, authorization, migration, lifecycle, recovery and Gate evidence remain `NOT_EXERCISED`, so 3B.3b remains Proposed/BLOCKED.

- `8391f9f` adds the reviewed pure policy-content validation boundary. It composes the pinned decoder with the null-preserving encoder and rejects non-canonical bytes, duplicate keys, BOM/invalid UTF-8, unsafe values and remote schema references; bundle archives remain opaque bytes with bounded size. Focused validator/reader tests are 73 passed and Kernel is 284 passed; Ruff, strict Mypy and diff checks are clean. It performs no owner, authorization, SQL, SeaweedFS, persistence, issuer or Receipt work; the real Artifact owner and Gate evidence remain `NOT_EXERCISED`, so 3B.3b remains Proposed/BLOCKED.

- `f2dda33` plus fix `0c762c2` adds the reviewed Runtime Artifact content boundary. It requires an injected owner, validates every policy slot with the pinned canonical validator, keeps bundle archives opaque, and enforces `POLICY_BUNDLE.blob_digest == BUNDLE_ARCHIVE.content_bytes_digest`; missing owner and cross-pin mismatches fail closed. The boundary tests are 5 passed and the Orchestrator suite is 97 passed with 99 existing skips; the fix was independently re-reviewed C/I/M 0/0/0. It still does not implement SQL ownership, SeaweedFS, lifecycle persistence, issuer or Receipt behavior, so 3B.3b remains Proposed/BLOCKED.

The policy producer contract's I1 correction separates immutable
PolicyTestAttestationLink1.0 from PolicyVersion payload, with create-after-Evidence
and current publication/replay validation. The pure producer prerequisite shapes
and fail-closed owner boundary are now implemented and independently reviewed;
real Artifact reading, pinned evaluation/issuer, persistence and publication
owner behavior remain blocked, so the package stays Proposed/BLOCKED.

- [Policy producer prerequisite contract](superpowers/specs/2026-09-07-control-policy-producer-contract.md) — Proposed / BLOCKED reader, signed actor expiry, governed PolicyVersion2.0 test profile and simulation, independent pinned provider/runner/issuer, and fail-closed 0003b rollback contract. The reviewed pure shapes are implemented at `7a45e10`, `60b3669`, `0ff9b26`/`c282f15`, `a2eace0`, `aa07d56` and `a1f82ba`; real owner/issuer/provider execution and migration remain unimplemented, with no Feature/Gate promotion.

- [Control approval owner seam proposal](adr/2026-09-06-control-approval-owner-seam.md) — proposed Request/Vote/Evidence/Approval2.0 and same-transaction database-effect Receipt contract for Task3B.3b. The bounded canonical compatibility dependency introduces explicit control-seam-json-1, lossless binding string transport and additive 0003a pure SQL adapters while preserving 0003/legacy Digest bytes; its local PostgreSQL compatibility checks do not implement the owner. Full Runtime context, R0 prohibition, restricted locks, owner-finalization expiry and structural commit constraints still apply. Fresh PostgreSQL probes still reproduce all34 provenance RED cases; provider-output probes also lack risk/reviewer/POLICY_TEST facts. The additive `0003b_control_approval_owner_v1` source now exists at `7e62d40`/`fa66034`, but independent review remains Not accepted until signed maintenance rollback attestation, real SeaweedFS read-back and producer/effect/Receipt boundaries close. No Feature or Gate completion is claimed.

- [0003b live PostgreSQL owner RED](../.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/task-3b3b-0003b-live-red-report.md) — commit `9b079b7` adds a disposable, loopback-only PostgreSQL16 runner and catalog/privilege behavioral suite. The real `0001→0003a` chain and constrained login pass; `68 failed / 1 passed / 0 errors / 0 skips` records the absent `0003b` head, owner tables/helpers/guards and retained Control Plane INSERT authority. The runner creates no migration, owner fact, Evidence, Receipt or storage result and cleans only its exact labeled container. This is executable RED evidence, not owner implementation or Feature/Gate completion.

- [0003b owner vertical slice](../.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/task-3b3b-0003b-owner-vertical-slice-report.md) — `7e62d40`/`fa66034` adds the single additive migration with owner tables, FORCE RLS, ACL boundaries, 31 CP INSERT denials, and real PostgreSQL stage→claim CAS evidence (`71 passed`). `88d9f22` removes unverified JSON-driven storage completion: completion now fails closed with `STORAGE_PROVIDER_NOT_WIRED`, and the positive slice proves the job remains `CLAIMED`. `93cf623` adds the deployment-owned canonical attestation verifier/projection, column-aware retained ACL digest, payload-digest mismatch refusal, and restricted migration assertion. The rollback runner now records `6 passed / 0 skipped`: signed canonical attestation through a restricted deployment login permits empty down/replay while unsigned/GUC/environment attempts remain fail-closed. The disposable storage/backup digests are fixtures; production trust-root, SeaweedFS/backup inventory, seal/lifecycle, policy producer/Evidence/Approval, CP effect/Receipt and GA evidence remain open.
- `5c6e7da` adds the first live reader-lifecycle fence on `runtime_get_artifact_content_binding`: the owner function now requires the current tenant GUC, joins the lifecycle projection, permits only non-expired `SEALED`/`RETAINED` state, and returns `ARTIFACT_NOT_AVAILABLE` for withdrawn, expired, or cross-tenant selectors. The disposable owner runner records `72 passed`; rollback remains `6 passed`. This proves only the database reader boundary, not real object-storage read-back, dual-subject reauthorization, seal/lifecycle provider, Approval/Evidence/Receipt, E2E or Gate completion.
- `84f897a` closes the review I1 in that reader slice: all new 0003b RLS/predicate paths now use the accepted canonical `app.tenant_id` GUC with empty-value fail-closed handling; the live test proves a legacy `metaplatform.tenant_id` alias cannot bypass it and covers expired retention. Re-run evidence is `72 passed` owner and `6 passed` rollback; independent re-review accepted it at `C=0 / I=0 / M=0`. This remains a bounded database-reader result, not full 3B.3b completion.
- `fcb0e92` adds the first bounded lifecycle-owner transition: `RETAINED` performs a real append-only event insert, canonical lifecycle digest, projection CAS, tenant/authenticated-context and dual-subject Run/Lease/epoch checks, retention/hold monotonicity, and idempotent replay; unsupported lifecycle events remain fail-closed. The disposable owner runner records `73 passed`, rollback/replay `6 passed`, with Ruff and strict Mypy clean. Approval/Evidence/Receipt, seal and storage providers, full lifecycle event set, real E2E and production Gate evidence remain open; this is not full 3B.3b completion.
- The current bounded continuation extends that owner transition with `WITHDRAWN`: the same fenced tenant, dual-subject, Run/Lease/current-epoch and HostSession checks apply; the command envelope remains canonical and closed; withdrawal appends one immutable event, advances the projection by CAS, preserves the current retention/hold facts, makes content unreadable, rejects a second non-idempotent withdrawal, and returns the exact result on retry. The disposable owner runner records `73 passed`, rollback/replay `6 passed`, Ruff and strict Mypy clean. This remains a bounded 3B.3b slice, not full 3B.3b or Sprint completion.
- `38bebb1` closes the retained-transition review findings: command digests are recomputed over the closed operation/context/descriptor envelope, unknown fields are rejected, and HostSession tenant/subjects/business-session/state/expiry plus Run/Lease/current-epoch checks are enforced. New wrong-digest, envelope, host and expired-SEALED negatives keep the owner runner at `73 passed`; rollback remains `6 passed`. Independent rereview is required before treating this slice as accepted; Approval/Evidence/Receipt, remaining lifecycle events, providers and production Gate evidence remain open.

- [Control Plane current authority and projection compatibility](adr/2026-09-05-control-plane-current-authority-contract.md) — includes reviewed 3B.3a current-source authorization and the in-progress 3B.3b initial exact-permission publication/delegation-question contract at `db3472e` after its subset fix review. Full governed lifecycle, independent Approval/Evidence/Receipt producers, config/OpenBao, issuance/API integration and production acceptance remain open; the initial publication checkpoint is not 3B.3b completion.

- [AssemblyReceipt terminal-evidence contract decision](adr/2026-09-05-assembly-receipt-terminal-evidence.md) — Runtime Task 1/2 contract correction locally verified and independently reviewed at `3259178`; deployment evidence remains pending.

- [Control plane](superpowers/plans/2026-09-01-metaplatform-control-plane-v1.md) — Task 3 remains in progress: 3A reviewed complete at `9bd6002`; 3B.1 proposal/provider boundary reviewed complete at `ba4768a`; 3B.2 repository lifecycle/persistence reviewed complete at `fc54142` (350 Control/migration and 105 Runtime checks before the final cursor fix; 48 repository checks and final 8 cursor checks cover that fix, zero skips). Current-policy/domain integration, trusted issuance, 3C–3D and deployed-provider acceptance remain open.
- [Runtime, employees and hosts](superpowers/plans/2026-09-01-metaplatform-runtime-employee-host-v1.md)
- [Artifacts, applications and output](superpowers/plans/2026-09-01-metaplatform-artifact-application-output-v1.md)
- [Ontology, skills and MCP](superpowers/plans/2026-09-01-metaplatform-ontology-skill-mcp-v1.md)
- [Action, data, knowledge and memory](superpowers/plans/2026-09-01-metaplatform-action-data-knowledge-memory-v1.md)
- [Tenant, deployment and operations](superpowers/plans/2026-09-01-metaplatform-tenant-deployment-operations-v1.md)
- [Database release and upgrade safety](superpowers/plans/2026-09-01-metaplatform-database-release-and-upgrade-safety.md)
- [GA release and cutover](superpowers/plans/2026-09-01-metaplatform-ga-release-and-cutover.md)

## Business validation plans

- The current order Runtime readiness suite records 10 passed / 0 failed / 0
  skips against the disposable PostgreSQL current migration head. The bounded
  runner now provisions the projection owner and exercises paired 0018/0017
  quiescence-attested rollback/replay. `OrderRuntimeAdapter.prepare()` reuses an
  active Lease on identical replay rather than advancing the Run epoch. This is
  local bounded evidence only; provider authorization, approval/evidence/receipt
  owner integration, real source-system E2E, dual-topology recovery and Gate
  acceptance remain open.

- MVP1 Task 5B now has the PostgreSQL source projection adapter (`fe84f79`).
  The receipt/approval binding and host/package trust corrections are recorded at
  `017e9c5` and `b41ec0a`; Task 8A–8D focused regression is 67 passed.
  Current source/test paths are registered under STORY-1.3-02 in the ownership
  matrix. Provider authorization, real business-source E2E and PI exit remain open.
  The order PostgreSQL runner now executes 14 passing real database tests,
  including 10 source-adapter cases covering restricted-role reads, stale
  selectors, RLS and connection-pool context cleanup. Source data and trusted
  context remain synthetic fixtures; dual-topology acceptance is pending.
  The backend wheel now includes `mate_order_insight`; a distribution test
  builds an isolated wheel and imports its source, repository, Runtime adapter
  and evidence modules from the wheel, closing the source-path-only test gap.
  Equal latest observation timestamps now fail closed as ambiguous, backed by
  two PostgreSQL regressions; source contract tests are 15 passed.

- Backend static checks pass from the backend working directory. Mechanical
  import/UTC cleanup preserves HTTP/Pydantic error behavior. Local lint exceptions
  retain existing inline JSON Schema and invariant shared generic parameters;
  they do not broaden validation or suppress checks globally. Affected package
  regression: 499 passed, 99 existing database skips; service regression: 77
  passed. These checks do not replace required live delivery evidence.
- Migration status is scoped in the database release plan: source revisions
  0001–0018 are present and `0018_runtime_work_item_lifecycle_v1` is the
  registered single head; `validate-migration-chain.ps1` and
  `verify-release-plan.ps1` both pass. This is registry/source-chain validation
  only; it is not PI-1 migration execution or Feature Done evidence, and it does
  not change the requirement for current acceptance evidence.

- [MVP1 order insight and action](superpowers/plans/2026-09-01-mvp-01-order-insight-action.md)
- [MVP2 contract review](superpowers/plans/2026-09-01-mvp-02-contract-review.md)
- [MVP3 ontology factory](superpowers/plans/2026-09-01-mvp-03-ontology-factory.md)
- [MVP4 ontology operations](superpowers/plans/2026-09-01-mvp-04-ontology-operations.md)

## Program increments and Sprints

- [Goal-mode and unified-deployment design](superpowers/specs/2026-09-01-metaplatform-goal-mode-incremental-delivery-design.md)
- [Goal-mode implementation plan](superpowers/plans/2026-09-01-metaplatform-goal-mode-incremental-delivery.md)
- [PI-0 foundation and scope](superpowers/iterations/pi-0-foundation-and-scope.md)
- [PI-1 control, Runtime and order](superpowers/iterations/pi-1-control-runtime-order.md)
- [PI-2 application, Skill, MCP and hosts](superpowers/iterations/pi-2-application-skill-mcp-host.md)
- [PI-3 contract, data, Action and orchestration](superpowers/iterations/pi-3-contract-data-action-orchestration.md)
- [PI-4 ontology factory and dynamic employee](superpowers/iterations/pi-4-ontology-factory-dynamic-employee.md)
- [PI-5 ontology, memory and operations](superpowers/iterations/pi-5-ontology-memory-operations.md)
- [PI-6 hybrid/offline, marketplace and GA](superpowers/iterations/pi-6-hybrid-offline-marketplace-ga.md)
- Sprint contracts: `superpowers/iterations/sprints/sprint-0.1.md` through `sprint-6.3.md`; the exact 21-file list and Requirement assignment are authoritative in `acceptance/release/v1/sprint-board.yaml`.

## Frontend experience design

- [Frontend experience program](superpowers/frontend-design/frontend-experience-program.md)
- [MetaPortal full Web experience design](superpowers/specs/2026-09-01-metaportal-web-experience-design.md)
- [MetaPortal Web implementation plan](superpowers/plans/2026-09-01-metaportal-web-experience.md)
- [Information architecture](superpowers/frontend-design/information-architecture.md)
- [Design system](superpowers/frontend-design/design-system.md)
- [Role workbenches](superpowers/frontend-design/role-workbenches.md)
- [Accessibility, localization and responsive contract](superpowers/frontend-design/accessibility-localization-responsive.md)
- PI design packets: `superpowers/frontend-design/pi-0/sprint-design.md` through `pi-6/sprint-design.md`.

## Machine-verifiable planning

The JSON-compatible YAML and JSON Schema files under `acceptance/release/v1/` are the exact Requirement, Interface, ownership, migration, Sprint, design, Goal Board, delivery-receipt, unified-deployment-candidate and freeze records. Validate the current planning and goal-mode contracts with:

```powershell
pwsh -NoProfile -File scripts/verify-release-plan.ps1 -WriteReceipt
```

The historical first-release planning freeze is preserved at Git commit `83f982c595f78f8b543c176e6922f9088f801d0e`. The Goal Mode governance change is technically `VALIDATED`, while `coverage-freeze.status=DRAFT` is the explicit candidate that would supersede that historical freeze. It cannot become `FROZEN` until product, architecture, security, data, operations and release approvals bind the same candidate Git commit and aggregate Digest.

`DRAFT`, `VALIDATED`, `FROZEN` and Goal `DELIVERABLE` are planning or delivery-governance states only. None means Feature Done, PI Exit, Docker execution, deployment or GA.

## Repository governance

- [First-release full-coverage audit and freeze design](superpowers/specs/2026-09-01-metaplatform-first-release-coverage-freeze-design.md)
- [First-release full-coverage audit and freeze implementation plan](superpowers/plans/2026-09-01-metaplatform-first-release-coverage-freeze.md)
- [Migration implementation plan](superpowers/plans/2026-09-01-metaplatform-ontology-repository-migration.md)
- [Source migration manifest](migration/2026-09-01-source-manifest.md)

Current runtime and release status is determined by executable acceptance evidence, never by this index.

## Sprint workflow validation

Validate the Sprint Workflow projection, its document links, CI contract and explicit blocked external evidence with:

```powershell
pwsh -NoProfile -File scripts/verify-release-plan.ps1
pwsh -NoProfile -File scripts/verify-sprint-gates.ps1
```

These checks do not create delivery evidence or change any Goal. Sprint 0.2 remains `PLANNED` while its evidence is incomplete and GATE-0 is `NOT_EXERCISED`.
