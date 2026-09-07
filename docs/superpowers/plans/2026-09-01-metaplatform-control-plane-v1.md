# MetaPlatform Control Plane V1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the first-release personal, organization/identity/authorization, and tenant/configuration control plane as versioned, tenant-isolated, auditable product APIs and management surfaces.

**Architecture:** `mate-tech-iam` remains the policy and administrative API boundary; Supabase Auth is the connected-deployment human identity authority, Keycloak issues runtime tokens, and OpenFGA/OPA/RLS make the final authorization decision.  The control plane owns user declarations, organization/role/policy facts and tenant configuration, but only emits minimum, TTL-bound projections for the Runtime and approved Host Connector.  It never owns a Run, Lease, Artifact, Approval, or host-private conversation.

**Tech Stack:** Python 3.12, FastAPI, Pydantic 2, SQLAlchemy, PostgreSQL 16, Alembic, Supabase Auth, Keycloak, OpenFGA, OPA, RFC 8785 JSON canonicalization, CloudEvents 1.0, React 18, Vite, TypeScript, Ant Design, Vitest, Playwright, OpenTelemetry.

**Spec:** `docs/superpowers/specs/2026-09-01-metaplatform-product-modules-design.md`; `docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md`; `docs/superpowers/plans/2026-09-01-metaplatform-first-release-closure.md`; `docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md`.

## Global Constraints

- STORY-1.2-01 initialization dependency: the [deployment genesis proposal](../specs/2026-09-07-deployment-genesis-baseline-design.md) records the missing signed baseline contract. Independent review confirms that initial policy content plus the first employee/assignment/HostSession/Run/Lease still require an explicit governed creation order and ADR. It is not an installer or a passed acceptance; do not restore legacy app INSERT grants or suppress the positive order Runtime readiness failure.

- Policy codec distribution prerequisite (STORY-1.2-01): the build-owned
  `mate-platform-backend/build_support.py` copies the sole maintained
  `docs/superpowers/specs/2026-09-07-control-policy-content.schema.json` into
  wheel package resources and the sdist staging tree. The codec uses the same
  SHA256 pin in source and distributed execution; no second Schema authority is
  committed. `mate-platform-backend/tests/architecture/test_policy_distribution.py`
  verifies direct wheel and sdist-to-wheel decoding, exact resource bytes and
  missing/tampered resource rejection. Distribution and codec regression is
  36 passed including the order wheel isolation tests. This is packaging
  readiness only; signed owner, storage, Evidence/Approval and production
  acceptance remain open.

- Artifact content contract round1 corrects exact M03/M12/Control command Interface annotations and machine-enforced ordered bundle pairing. No new interface, owner/DB guard weakening or implementation; Proposed/BLOCKED pending fresh rereview.

- [Artifact content owner contract](../specs/2026-09-07-artifact-content-owner-contract.md) is Proposed / BLOCKED docs/schema/RED only: PostgreSQL metadata/lifecycle + SeaweedFS null-preserving policy bytes, descriptor-only unchanged Envelope1.0, exact bundle binding/authorized reads and storage maintenance. The same Runtime/Artifact owner and planned0003b own bindings/events/state/jobs and narrowly scoped functions/grants; no source0005 or CP duplicate. Populated downgrade refuses including content jobs/blobs and deployment roles; empty maintenance requires storage inventory and retained CP denial ACLs. No migration source, implementation, Sprint/PI/Goal/Gate promotion or deployment is authorized by this note.


Task3B.3b canonical compatibility uses the [seam ADR's explicit profile decision](../../adr/2026-09-06-control-approval-owner-seam.md#canonical-compatibility-decision-bounded-source-adapter-pending-review),
REQ-M03 approval/evidence and the existing M01/M12/M13 lifecycle consumers.
`0003a_control_seam_canonical_v1` is the additive pure-helper dependency between
0003 and planned owner revision `0003b_control_approval_owner_v1`, which precedes
the already allocated planned 0004; 0003 source and legacy Digests stay
unchanged. Python/SQL content, required-wire-field, ActionPlan transport and
Receipt1.0 vectors live in `test_control_seam_canonical.py`. Upgrade/down/replay
checks are local compatibility evidence only; complete Approval/Evidence/Receipt
producers and protected lifecycle integration remain Task3B.3b pending work.
The owner revision remains source-free: its independent risk/reviewer/POLICY_TEST
producer, authorized Artifact content loader and fail-closed downgrade contract
are blocked dependencies recorded in the same ADR. No empty migration is allowed.

The [producer prerequisite contract](../specs/2026-09-07-control-policy-producer-contract.md)
is the Proposed contract resolution package for that dependency: explicit
PolicyVersionPayload2.0/profile, PolicyAttestationSourceSnapshot1.0,
independent risk/reviewer output, complete pinned tests/simulation and issuer.
Ordinary ProviderEvaluation stays unchanged. First review this contract and
ignored policy_producer_contract_red.py, then implement under the existing
Requirement/interface mapping; do not treat contract RED as owner acceptance.
0003b remains source-free/BLOCKED. Its populated downgrade refuses atomically;
maintenance-only empty down/replay retains app-denial ACLs and cannot be released.

Review I1 adds the prerequisite contract's acyclic D1/E1/L1 publication chain:
no policy payload Evidence/link member; an immutable owner link is supplied in
the later publication command, with separate operation Evidence and current
source checks. Implement only after scoped rereview and real owner RED/positive
coverage; no candidate backpatch or changed Digest exclusions are authorized.

- `HumanUser` identity facts originate from Supabase Auth in connected deployments; Keycloak is a trust broker/runtime-token issuer, not a second user authority.
- Every REST route, MCP tool/resource, CloudEvent, UI route and host projection listed below is a release Requirement; it must have schema, authorization, audit, contract test, E2E and rollback evidence.
- PostgreSQL with RLS is the authoritative store for control-plane domain facts. OpenFGA relation tuples and OPA bundles are derived authorization inputs with version/watermark evidence; frontend hiding is never authorization.
- All published assets are immutable. Draft changes create a new version; published/referenced assets are retired, revoked or archived rather than physically deleted.
- Every write carries tenant, authenticated human or service principal, correlation ID and idempotency key. Cross-tenant IDs, inferred tenant headers and client-supplied authorization claims are rejected.
- Preference values can change rendering and communication style only. They cannot alter organization, role, policy, approval, quota, retention or data-access decisions.
- The sole host-facing output is a minimum, audience-bound `UserContextProjection`; the projection has a TTL, policy/relationship/config watermarks and a canonical Digest. It never includes secrets, full profile data or private model reasoning.
- Runtime/Host work must consume the interfaces in this plan; this plan must not create `BusinessSession`, `EmployeeRun`, `LeaseToken`, `ArtifactEnvelope`, `ApprovalRecord` or `ExecutionReceipt` tables.
- A production migration is Alembic-only. `Base.metadata.create_all`, runtime DDL, in-memory authorization stores and any Human identity authority outside Supabase Auth are forbidden on production paths.
- Failed dependencies produce a typed `CapabilityAvailabilityProjection` input (`READ_ONLY`, `WAITING_RECOVERY`, `ACTIONS_PAUSED`, or `UNAVAILABLE`) through Runtime; control-plane endpoints do not expose infrastructure internals.

---

## First-Release Surface Matrix

| Product area and lifecycle objects | REST/OpenAPI v1 surface | Event contract | UI surface | Host/MCP surface | Required acceptance |
|---|---|---|---|---|---|
| UserProfile, UserPreferenceSet, PreferenceCandidate, UserConsentRecord, SavedView/Favorite, MyWorkView | `/api/v1/control/me`, `/me/preferences`, `/me/preference-candidates`, `/me/consents`, `/me/views`, `/me/work-view` | `control.user-context.changed.v1` | `/workbench/profile`, `/workbench/my-work` | `platform.bootstrap` returns only effective context | User changes language/output preference; consent withdrawal propagates without rewriting audit facts; another tenant cannot read it; projection digest changes once |
| UserEmployeeRelationship | `/api/v1/control/me/employees` | `employee.release.changed.v1` consumed from Runtime employee assignments | `/workbench/my-employees` | no direct host write | The Runtime employee plan is the sole provider of `employee_assignments`; control plane queries a narrowed, watermark-bound projection and does not duplicate assignment state |
| HumanUser, OrganizationUnit, IdentityLink/Session | `/api/v1/control/users`, `/org-units`, `/identity-links` | `control.identity.changed.v1` | `/admin/identity/users`, `/admin/identity/organizations` | no direct host write | SCIM/Supabase-linked user is disabled and all old projections are rejected; Supabase/IdP sessions remain external |
| Position/Group, DynamicRole, PermissionDefinition, PermissionPackage, RelationshipTuple, PolicyDefinition/Version, RoleAssignment, SoDRule, DelegationGrant, ServicePrincipal, AccessReviewCampaign | `/positions-groups`, `/roles`, `/permissions`, `/permission-packages`, `/relationships`, `/policies`, `/role-assignments`, `/sod-rules`, `/delegations`, `/service-principals`, `/access-reviews` | `control.authorization.changed.v1` | `/admin/access/*` | bootstrap denies stale or over-scoped context | role publish, SoD failure, delegation expiry, assignment revoke and access-review revoke are audited and fail closed |
| Tenant, TenantDomain/Brand, ConfigSchema, ConfigValue/Override, ConfigRelease, FeatureFlag, Quota/Budget, Dictionary/Taxonomy, NotificationChannel/Webhook, NotificationTemplate, Theme/Locale, Retention/DataResidencyPolicy | `/tenants`, `/domains`, `/config-schemas`, `/configs`, `/config-releases`, `/feature-flags`, `/quotas`, `/dictionaries`, `/notification-channels`, `/notification-templates`, `/themes-locales`, `/retention-policies` | `control.tenant-config.changed.v1` | `/admin/tenants/*` | bootstrap includes only effective tenant/config capability watermarks | config release/rollback, quota downgrade, webhook rotation, template/theme revision and retention deletion propagation are verified |

All collection routes support only cursor pagination, explicit `tenant_id` derived from the verified principal, stable filtering/sorting allowlists and `If-Match` for mutable draft/config resources. Every mutable route returns `{id, version, digest, status, audit_id}`. Every retire/revoke/delete request first returns an immutable `ImpactReport`; a changed dependency set invalidates its confirmation.

## File Structure

- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/control_plane/contracts.py` — Pydantic types, lifecycle states, projection and CloudEvent envelopes shared by IAM, Runtime and Connector.
- Create: `mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py` — canonical-Digest, state-machine and projection-minimization conformance vectors.
- Create: `mate-platform-backend/alembic/versions/0002_control_plane_v1.py` — revision 0002_control_plane_v1, down_revision 0001_platform_foundation; RLS-protected control-plane tables, indexes, triggers and reversible migration.
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/domain/user.py`, `domain/role.py`, `domain/permission.py`, `domain/org.py`, `domain/system_config.py` — greenfield versioned domain models.
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/domain/control_plane.py` — repositories/services for profiles, roles, policy, tenant config, impact reports and projection issuance.
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/api/control_plane.py` — typed FastAPI routers for every matrix route.
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/main.py` and `mate-platform-backend/contracts/openapi/services/control-plane.yaml` — router registration and versioned OpenAPI operations/errors.
- Create: `mate-platform-backend/services/control-plane/tests/test_control_plane_api.py`, `tests/test_control_plane_rls.py`, `tests/test_control_plane_events.py` — route/OpenAPI, RLS/SoD, event outbox and rollback tests.
- Create: `mate-platform-backend/contracts/events/control-plane.v1.schema.json` — CloudEvents payload schemas and compatibility rules for the three events in the matrix.
- Create: `metaplatform-frontend/apps/web/src/api/control-plane.ts` — typed client generated from the control-plane OpenAPI operations, without local authorization decisions.
- Create: `metaplatform-frontend/apps/web/src/pages/workbench/ProfilePage.tsx`, `pages/admin/access/AccessControlPage.tsx`, `pages/admin/tenants/TenantControlPage.tsx` — first-release management/view pages.
- Create: `metaplatform-frontend/apps/web/src/pages/control-plane-routes.tsx` and `tests/e2e/control-plane.spec.ts` — route registration and real browser acceptance.
- Create: `scripts/test-control-plane-e2e.ps1` and `acceptance/e2e/control-plane-environment.lock.yaml` — pinned IAM/Keycloak/Supabase-compatible/PostgreSQL/OpenFGA/OPA test environment and teardown-safe runner.

### Task 1: Define versioned control-plane contracts and interface catalog

**Files:**
- Create: `mate-platform-backend/packages/mate-kernel/src/mate_kernel/control_plane/contracts.py`
- Create: `mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py`
- Create: `mate-platform-backend/contracts/events/control-plane.v1.schema.json`
- Create: `mate-platform-backend/contracts/openapi/services/control-plane.yaml`

**Interfaces:**
- Produces: `UserContextProjection.issue(subject: BootstrapSubject, effective: EffectiveContext, expires_at: datetime) -> UserContextProjection`.
- Produces: `ResourceRef(resource_type: str, resource_id: UUID)` and `LifecycleCommand(resource: ResourceRef, expected_version: int, action: Literal["publish", "retire", "revoke", "archive"], impact_digest: str | None, idempotency_key: str)`.
- Produces: `ControlPlaneEvent[T] { id, type, tenant_id, subject_id, aggregate_id, aggregate_version, data_digest, data }` for `control.user-context.changed.v1`, `control.authorization.changed.v1`, and `control.tenant-config.changed.v1`.
- Consumes: verified `BootstrapSubject { tenant_id, human_id, host_instance_id, audience, policy_watermark }`; no caller-provided role or tenant field.

- [ ] **Step 1: Write failing contract tests**

```python
def test_projection_excludes_roles_secrets_and_private_fields() -> None:
    projection = UserContextProjection.issue(
        subject=BootstrapSubject(tenant_id="t-a", human_id="u-a", host_instance_id="h-a", audience="codex"),
        effective=EffectiveContext(display_name="A", preference={"format": "markdown"}, roles=["finance-admin"], secret_refs=["vault://x"]),
        expires_at=datetime(2026, 9, 1, tzinfo=UTC),
    )
    assert projection.model_dump(exclude_none=True) == {
        "tenant_id": "t-a", "human_id": "u-a", "display_name": "A",
        "preferences": {"format": "markdown"}, "audience": "codex",
        "expires_at": "2026-09-01T00:00:00Z", "schema_version": "1.0",
    }
    assert projection.digest == canonical_digest(projection.payload())

def test_publish_requires_matching_impact_digest() -> None:
    with pytest.raises(ImpactReportChanged):
        LifecycleCommand(
            resource=ResourceRef(resource_type="dynamic_roles", resource_id=uuid4()),
            expected_version=3,
            action="publish",
            impact_digest="stale",
            idempotency_key="publish-role-3",
        )
```

- [ ] **Step 2: Run the contract test to verify it fails**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py -q`

Expected: FAIL because `mate_kernel.control_plane.contracts` does not exist.

- [ ] **Step 3: Implement minimum immutable types and event schemas**

```python
class UserContextProjection(BaseModel):
    schema_version: Literal["1.0"] = "1.0"
    tenant_id: str
    human_id: str
    display_name: str
    preferences: dict[str, JsonValue]
    audience: Literal["codex", "claude-code", "deepseek-harness", "hermes"]
    expires_at: datetime
    digest: str

    @classmethod
    def issue(cls, subject: BootstrapSubject, effective: EffectiveContext, expires_at: datetime) -> "UserContextProjection":
        payload = {"tenant_id": subject.tenant_id, "human_id": subject.human_id, "display_name": effective.display_name,
                   "preferences": effective.allowed_preferences(), "audience": subject.audience,
                   "expires_at": expires_at.astimezone(UTC).isoformat().replace("+00:00", "Z"), "schema_version": "1.0"}
        return cls(**payload, digest=canonical_digest(payload))
```

Define JSON Schema `$id` values for each CloudEvent data type and reject unknown schema versions, cross-tenant aggregate IDs and absent causation/correlation IDs at deserialization.

- [ ] **Step 4: Run contracts and OpenAPI normalization tests**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py mate-platform-backend/contracts/tests/test_openapi_ci.py -q`

Expected: PASS; `mate-platform-backend/contracts/openapi/services/control-plane.yaml` contains every matrix operation with `401`, `403`, `404`, `409`, `412`, `422`, and typed `CAPABILITY_UNAVAILABLE` responses where applicable.

- [ ] **Step 5: Commit the contract boundary**

```bash
git add mate-platform-backend/packages/mate-kernel/src/mate_kernel/control_plane/contracts.py mate-platform-backend/packages/mate-kernel/tests/test_control_plane_contracts.py mate-platform-backend/contracts/events/control-plane.v1.schema.json mate-platform-backend/contracts/openapi/services/control-plane.yaml
git commit -m "feat(control): define versioned control-plane contracts"
```

### Task 2: Create RLS-protected lifecycle storage and migration safety

**Files:**
- Create: `mate-platform-backend/alembic/versions/0002_control_plane_v1.py`
- Create: `mate-platform-backend/alembic/env.py`
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/domain/control_plane.py`
- Create: `mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py`
- Create: `mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py`
- Modify: `acceptance/release/v1/migration-chain.yaml`

**Interfaces:**
- Produces: `PrincipalVerifier.verify(...) -> VerifiedPrincipal`, `ControlPlaneRepository.create_draft(resource: DraftResource, actor: VerifiedPrincipal) -> VersionedResource`, `revise(command: RevisionCommand, actor: VerifiedPrincipal) -> VersionedResource`, `publish(command: LifecycleCommand, actor: VerifiedPrincipal) -> VersionedResource`, and `impact(resource: ResourceRef, actor: VerifiedPrincipal) -> ImpactReport`.
- Produces tables `user_profiles`, `user_preferences`, `preference_candidates`, `user_consents`, `projection_revocations`, `saved_views`, `my_work_view_state`, `identity_links`, `organization_units`, `positions_groups`, `dynamic_roles`, `permission_definitions`, `permission_packages`, `relationship_tuples`, `policy_versions`, `role_assignments`, `sod_rules`, `delegation_grants`, `service_principals`, `access_review_campaigns`, `tenant_domains`, `config_schemas`, `tenant_configs`, `config_releases`, `feature_flags`, `quotas`, `dictionaries`, `notification_channels`, `notification_templates`, `themes_locales`, `retention_policies`, `control_plane_outbox`.
- Consumes: `app.tenant_id`, `app.principal_id`, and `app.correlation_id` set with `SET LOCAL` for every transaction.
- Consumes a narrowed, watermark-bound `EmployeeAssignmentProjection` from the Runtime employee plan for `UserEmployeeRelationship`; it must not create an assignment table, a Run table, or a duplicate employee authority.
- Maps combined lifecycle names explicitly: `tenant_domains` owns `TenantDomain/Brand`, `quotas` owns `Quota/Budget`, `dictionaries` owns `Dictionary/Taxonomy`, `notification_channels` owns `NotificationChannel/Webhook`, `policy_versions` owns `PolicyDefinition/Version`, and `themes_locales` owns `Theme/Locale` through a declared resource discriminator and version.

- [ ] **Step 1: Write failing migration/RLS tests**

```python
def test_tenant_b_cannot_select_or_confirm_tenant_a_role(db: Session) -> None:
    tenant_a = UUID("00000000-0000-0000-0000-0000000000a1")
    tenant_b = UUID("00000000-0000-0000-0000-0000000000b1")
    principal_b = UUID("00000000-0000-0000-0000-0000000000b2")
    role = create_dynamic_role(db, tenant_id=tenant_a, name="approver")
    with tenant_transaction(db, tenant_id=tenant_b, principal_id=principal_b):
        assert list_roles(db) == []
        with pytest.raises(NotFound):
            publish_role(db, role.id, expected_version=1, impact_digest="x")

def test_downgrade_preserves_platform_foundation(alembic_runner: AlembicRunner) -> None:
    alembic_runner.upgrade("0002_control_plane_v1")
    alembic_runner.downgrade("0001_platform_foundation")
    assert alembic_runner.table_exists("platform_tenants")
    assert not alembic_runner.table_exists("dynamic_roles")
```

The migration tests must additionally assert the exact thirty-two owned tables, their complete lifecycle columns, natural-key uniqueness, immutable-version references, and RLS policy for every tenant-scoped table. Parameterize missing, malformed, stale and cross-tenant tenant/principal context cases across all of those tables; include a pooled-connection reset test. Assert that `control_plane_outbox` is an immutable resource-to-foundation-`outbox_events` reference only, with no payload, dispatcher status or duplicate delivery authority.

- [ ] **Step 2: Run tests to verify the migration is absent**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q`

Expected: FAIL because revision `0002_control_plane_v1` and repositories are absent.

- [ ] **Step 3: Implement expand-only migration, repositories and RLS**

Create every table with `tenant_id`, `id`, `version`, `status`, `created_at`, `created_by`, `updated_at`, `updated_by`, `digest`, and append-only audit/outbox references. `user_profiles` and `identity_links` bind only to an existing `platform_subjects` human subject; `tenant_domains` binds only to an existing `platform_tenants` tenant. `user_consents` owns consent scope, purpose, term and revocation facts without modifying immutable audit facts; `my_work_view_state` owns only user-local sorting, filters, read markers and cache clearing, never a Run, Approval or Artifact copy. `projection_revocations` records audience/session/all revocations and advances the foundation policy watermark; it is a revocation fact, not a stored projection. `control_plane_outbox` is an immutable one-way resource/version reference to the foundation-owned `outbox_events`; it has no payload, dispatch status, or independent replay authority. Add `UNIQUE (tenant_id, id)`, resource-specific natural-key uniqueness, FKs to immutable version records, and RLS policies using `current_setting('app.tenant_id', true)`. Use an AFTER INSERT/UPDATE trigger only to append audit/outbox facts; never mutate a published version. Use `down_revision = "0001_platform_foundation"` from the canonical migration chain and a bounded downgrade that removes only this revision's objects. Update that revision's `owned_objects` to name every table created by this task; do not claim the foundation-owned tenant root, audit, outbox or shared tenant column.

- [ ] **Step 4: Verify migration, pooling cleanup and no runtime DDL**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q`

Run: `rg -n "create_all\(|metadata\.create_all|InMemory.*Authoriz" mate-platform-backend/services/control-plane mate-platform-backend/services -g '*.py'`

Expected: tests PASS; source scan returns no production runtime DDL or in-memory authorizer.

- [ ] **Step 5: Commit storage authority**

```bash
git add mate-platform-backend/alembic/versions/0002_control_plane_v1.py mate-platform-backend/alembic/env.py mate-platform-backend/services/control-plane/src/mate_control_plane/domain/control_plane.py mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py acceptance/release/v1/migration-chain.yaml
git commit -m "feat(control): add tenant-isolated lifecycle storage"
```

### Task 3: Implement authorization, tenant configuration, projection and event APIs

**3B.3b shared-owner dependency checkpoint (2026-09-06):**
[Exact approval owner seam proposal](../../adr/2026-09-06-control-approval-owner-seam.md)
defines the pending Runtime/Artifact Evidence, Request/Vote/Approval2.0,
existing-ledger usage and same-transaction actual-effect Receipt dependency.
Disposable PostgreSQL reproduced34 missing app/provenance denials; this is RED,
not a passing implementation. Review and implement this contract before changing
source0002/0003 or exposing governed R2/R3 lifecycle operations. R4 stays
prohibited. The private storage factory is not SQL authority. The complete
Task3B.3b lifecycle, integrated review and production acceptance remain open.
The proposed review correction prohibits R0 mutation and requires full Runtime
Run/Lease/epoch/dual-subject binding for R1 without a new human Approval. Implement
the named restricted locking/consumption-read helpers and verify protected
finalization-time expiry independently of structural deferred constraints,
including complete graph -> IMMEDIATE -> expiry -> COMMIT. No COMMIT-time clock
guarantee or new producer test result is inferred from the34 provenance RED cases.

**Execution decomposition (2026-09-05):** Task 3 remains one delivery obligation. Execute the following independently testable work packages sequentially with a fresh implementer and scoped review per package, then review the integrated Task 3 range. A package passing does not complete Task 3, a Sprint or a PI. The source-only authority/compatibility decisions are recorded in `docs/adr/2026-09-05-control-plane-current-authority-contract.md`.

| Package | Owned changes and interfaces | Required evidence before moving on |
| --- | --- | --- |
| 3A: bound context and external identity verification | Kernel `control_plane/contracts.py` provides `BoundUserContextProjection` 1.1; Runtime current composition consumes it. CP `services/security.py` verifies the human authority and connector transport proof. Legacy 1.0 is historical parsing only. OpenAPI and Interface Registry consume the current type. | Digest tampering, same-audience wrong-connector denial, legacy rejection for current composition, provider failure closure, affected kernel/OpenAPI checks. Controlled HTTP transports prove adapter behavior, not deployed identity integration. |
| 3B: governed resource semantics and current policy | CP `domain/control_plane.py` retains the repository owner; focused `domain/payloads.py` owns typed resource payloads; `services/authorization.py` owns OpenFGA/OPA protocol adapters and current fact-bound decisions. Add repository read/list, append-version lifecycle, SoD/delegation/config release semantics and current watermark updates. Source correction stays with migration 0002. | Real PostgreSQL RLS/CAS/impact/idempotency, immutable references, deny-over-allow, expired delegation, role inheritance cycles, configuration activation/rollback, failed transaction and retry watermark behavior. Existing Runtime CP-payload consumers remain compatible. |
| 3C: foundation tenant and human lifecycle | `packages/mate-tech-db/src/mate_tech_db/control_operations.py` owns administrative intent/provisioning persistence; CP `services/identity_lifecycle.py` consumes that owner and the Supabase admin API. Existing foundation tenant/subject tables retain authority. Source revision 0001 owns additive tenant metadata and `foundation_control_operation_intents`; 0004 remains reserved. | Disposable migration upgrade/down/replay; scoped provisioner authority, no generic cross-tenant grants, stable subject/tenant IDs, durable uncertain-result reconciliation, no duplicate external operation on retry, disabled-subject/current-session rejection and preserved audit history. No generated ExecutionReceipt or second identity store. |
| 3D: route, projection and committed-event integration | CP `api/control_plane.py`, `main.py`, `services/deps.py` compose reviewed owner interfaces; `services/events.py` maps committed foundation outbox references to canonical events without a new dispatcher. Implement every matrix route, current bootstrap and typed availability failures. | Complete generated-route/OpenAPI conformance, actual PostgreSQL-backed request lifecycle, cross-tenant/connector/body-claim denial, postcommit-only event visibility, exact replay audit IDs, malformed schema/Digest rejection, recovery/rollback tests and full affected static/type/test checks. |

Current package evidence (2026-09-05): **3A reviewed complete**, source commits `355fb29` and `9bd6002`. Independent review closed both the current-assignment consumer mismatch and malformed-certificate error-boundary findings, with no remaining Critical/Important/Minor issues in this package. Final affected Runtime persistence, identity adapter, kernel, OpenAPI and migration checks passed **240 tests with zero skips** on disposable PostgreSQL 16.15; focused checks include 42 PostgreSQL lifecycle/tenant tests and 36 identity-adapter tests. Real Supabase/Keycloak deployment, trusted TLS integration and current API authorization remain unexercised obligations of 3B–3D/Task 5. No Task 3/Sprint/PI completion is implied.

Current 3B.1 evidence (2026-09-05): **3B.1 reviewed complete** at `ba4768a`, following proposal commit `ca6240e` and provider commit `49d93c8`. Combined disposable PostgreSQL/OpenFGA/OPA checks passed 356 tests with zero skips; existing Runtime compatibility checks passed 105 tests with zero skips. Independent review found one malformed-model error-boundary defect; its TDD fix had four expected failures before implementation and 26 passing authorization tests afterward, with scoped Ruff/Mypy passing and independent re-review reporting no new Critical/Important/Minor issues. This proves the bounded proposal/provider layer only.

Current 3B.2 evidence (2026-09-05): **3B.2 reviewed complete** at `fc54142`, following `89d3259`, `d1a14f6` and `fdb1118`, from original base `31a1b1a`. Actual PostgreSQL Control/migration checks passed **350 tests** and unchanged Runtime compatibility passed **105 tests**, zero skips, including upgrade/down/replay through0003. Established REPEATABLE READ snapshots now fail closed for writes, reads and principal verification; real concurrent dependency and subject-disable regressions cover the boundary. Independent review found one malformed decoded-cursor type defect; five actual-PG RED cases reproduced it, followed by 48 passing repository checks and final 8 passing cursor checks, zero skips, scoped Ruff/Mypy and clean independent re-review (no remaining Critical/Important/Minor findings). The full350/105 runs preceded the isolated cursor fix; they are not a claim of a new full-suite run at the final commit. This proves repository lifecycle/CAS/idempotency/audit/watermark storage mechanics only. Current source graph and transaction authorization, governed domain semantics, trusted issuance/materialization, foundation lifecycle, APIs and deployment remain unfinished in3B.3–3D/Task5. CP tenant locking is not foundation/provider fencing; derived-storage classification is not issuance proof; source0002 edits are not an already-deployed upgrade. No Feature/Sprint/PI/Goal/Gate status advances.

Current 3B.3a evidence (2026-09-06): **3B.3a reviewed complete** at `27b23f6`, following `941a5d6` from original base `6c9883d`. Independent review identified exact-version read authorization, missing final impact/replay expiry checks, deep-graph recursion failure and missing current-source coverage; all four were closed in fix round1 with no new Critical/Important/Minor findings. Fresh actual PostgreSQL/OpenFGA/OPA focused checks passed **66 tests**, full Control/provider/source/migration checks passed **463 tests**, and unchanged Runtime checks passed **105 tests**, zero skips/warnings. Exact isolated test containers were cleaned, scoped Ruff/Mypy passed, and source migration compatibility through0003 remains covered. Historical RED counts were attributed to the lost original worker's reports; missing raw logs were not reconstructed. This closes the bounded current-source/fencing integration only: governed publication/Approval/delegation/review/retention, configuration/OpenBao, issuance, APIs, full integrated review and deployment remain open. No Feature/Sprint/PI/Goal/Gate status advances.

Current 3B.3b initial publication checkpoint (2026-09-06): `384a032` plus reviewed fix `db3472e` add subordinate publication completeness/no-amplification checks, typed delegable direct/transitive role/package/assignment resolution, and exact candidate delegable-subset validation. Independent checkpoint review found one Important subset defect; fix round1 addressed it with no new Critical/Important/Minor findings. Fresh governance checks passed **22**, full Control/provider/source/migration passed **463**, and unchanged Runtime passed **105**, zero skips. A transient OpenFGA fixture `/stores` timeout produced 459 passed plus4 setup errors in one run; read-only provider health/log diagnostics and a sequential retry passed all463 without code/timeout workaround, with root timing cause unproven. Ruff/Mypy/diff and registry checks passed, exact task resources cleaned, unrelated WIP preserved. This remains an initial checkpoint only: Approval/Evidence/Usage/Receipt, SQL role/provenance, SoD/exceptions, delegation lifecycle, access review/nonresponse, retention/consent, policy test/simulation and integrated 3B.3b review remain open. No Feature/Sprint/PI/Goal/Gate status advances.

**3B implementation boundaries (2026-09-05):** execute the following sequentially, with a fresh implementation context and independent review at each boundary. This decomposes implementation and verification, not product scope. All four packages and their integrated review are required to close 3B; none independently completes a protected API or authorizes deployment.

| Package | Owner files and interfaces | Required RED/GREEN evidence |
| --- | --- | --- |
| 3B.1: typed proposals and provider boundary | `domain/payloads.py` owns public proposal validation and immutable `VersionedReference`; retain existing imports from `domain/control_plane.py`. `services/authorization.py` exposes `ProviderPolicyEvaluator.evaluate(snapshot: PolicySourceSnapshot) -> ProviderEvaluation`. Snapshot/results are internal adapter values, not proof of issuance or repository authorization. | Typed proposals and forbidden-authority-field tests; real OpenFGA group/role/inherited-role evaluation with pinned model and decision-namespaced graph; stale stored edges cannot restore access; tuple overflow fails closed; one OPA evaluation binds its decision to actual loaded bundle manifests. Run affected CP PostgreSQL and Runtime consumers. |
| 3B.2: repository lifecycle and persistence mechanics | Existing `domain/control_plane.py` remains repository owner; source-owned `0002_control_plane_v1.py` supplies atomic audit/outbox linkage and foundation watermark updates. Add current/immutable-version reads, allowlisted cursor listing, append-version retire/revoke/archive, CAS, dependency impact and exact-body/actor idempotency, preserving consumed signatures. | Actual PostgreSQL: newer drafts preserve effective publication, terminal transitions fence older publications, stale version/impact fail, replay returns original result/audit/event and changed-body replay conflicts, failed transactions leave no version/event/watermark changes. Upgrade/down/replay through 0003 and affected Runtime tests. Domain-policy integration completes in 3B.3 before exposure. |
| 3B.3: current source graph and governed domain semantics | Repository produces `PolicySourceSnapshot` only from current RLS-bound immutable CP facts and consumes full `ProviderEvaluation` binding under mutation locks/rechecks. Focused source-loading/semantic helpers remain subordinate to the same repository owner. Resolve role/group/inheritance/permission references, SoD, delegation, schema/config release, review and retention semantics. | Real PostgreSQL plus real providers: cross-tenant/stale/orphan references, privilege amplification, role cycles, expired delegation and changed watermarks deny; OPA deny survives FGA allow; config activation and explicit recorded prior-release rollback; access-review retain/revoke and legal-hold denial. Public requests cannot supply source graphs or authority claims. |
| 3B.4: trusted context issuance and Runtime materialization | Existing CP repository owns `materialize_runtime_authority` with server-verified issuance input, explicit idempotency and immutable provenance-bound paired relationship/delegation output. Bind current actor/employee, authenticated connector host/audience, expiry, source grants and watermarks. Preserve existing Runtime 0003 trusted payload keys and SQL consumer. | Real PostgreSQL and Runtime SQL consume repository-produced rows: forged/self-consistent but unissued context denies, scopes/lifetime cannot widen, source changes fence operations, paired writes are atomic, replay returns original pair/audit refs. Derived snapshots do not increment their own base watermarks; actual grant changes/revocation still invalidate downstream authority. |

Covering test owners are `services/control-plane/tests/test_control_plane_lifecycle.py`, `test_control_plane_authorization.py`, `test_control_plane_policy_providers.py` and existing RLS/migration/Runtime tests. Each subpackage brief records exact method signatures and failing test cases before dispatch; missing producers are resolved in their owning package, not replaced by caller-constructed trusted values. Provider fixtures establish engine protocol behavior only, not signed production bundle provenance, deployed TLS or topology Gates.

**3B.3 execution sequence (2026-09-05):** preserve its complete domain scope while reviewing these implementation checkpoints sequentially. All three and their integrated review are required before3B.3 is complete; no intermediate checkpoint exposes the protected APIs.

| Checkpoint | Owned implementation and producer contract | Required evidence |
| --- | --- | --- |
| 3B.3a: current authority integration | Repository requires trusted current-policy composition; `services/policy_sources.py` loads RLS-bound source graphs for reviewed `services/authorization.py`. Typed assignment targets cover human, service principal and group/position. Per-request verified authentication must carry a signed expiry binding; deployment configuration is not session-lifetime evidence. Foundation/CP lock order and current-source rechecks preserve existing owners. | Actual PostgreSQL plus real OpenFGA/OPA: source-derived inheritance/assignment/action/scope graph; malformed/expired authentication; missing/fake policy injection; wrong tenant/action/resource, missing or terminal refs; source/identity/watermark changes during evaluation; unaffected storage/Runtime consumer and migration replay checks. |
| 3B.3b: governed access lifecycle | `domain/governance.py` is subordinate to the existing repository for complete publication checks, privilege amplification, SoD, delegation, review retain/revoke and retention/legal hold. High-risk approval consumes the existing ActionPlan/Approval/Usage authority through a specifically bound operation adapter; no CP Approval store. | Real persisted source and owner-produced approval bindings, rejected widening/cycles/orphans/expired grants, current retain/revoke outcomes, single-use/changed-operation replay denial, legal-hold denial, atomic audit and invalidation. |
| 3B.3c: governed configuration | `domain/configuration.py` implements independently versioned layer/target identities, schema defaults/effective-source rules, prechecked release batches/observation and explicit prior-release rollback. Shared OpenBao adapter remains convergenceTask6's `packages/mate-clients/src/mate_clients/openbao.py`; only its necessary opaque binding validation slice may move forward under an explicit contract. | Real PG layered overrides/default restoration/protected settings, schema validation and compatibility, activation/failed-batch old-value retention/rollback/idempotency, flag/quota/channel/retention semantics; actual isolated OpenBao metadata/version/path-tenant boundary tests. No secret values in CP/evidence. Production OpenBao HA/TLS/rotation/restore Gate remains separate. |

The source-only expiry, assignment, configuration identity and shared-producer contracts are recorded in the current-authority ADR as they are implemented. Historical Digests stay immutable. Exact new methods and foundation fence semantics must be settled in the corresponding task brief before changing the owner; this sequence does not approve arbitrary source schema rewrites or live-service mutations.

Each package follows RED → implementation → GREEN → explicit-path commit → independent review. Files are split only along the responsibilities above; shared contracts are changed with all affected consumers. If a package discovers a missing producer, resolve that specific owner contract rather than shrinking a public operation or substituting an always-unavailable implementation.

Use the following focused test commands for the corresponding package, recording the failing behavior before implementation and passing output afterward:

```powershell
# 3A: contract and identity adapter boundary
mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-kernel/tests/test_bound_user_context.py mate-platform-backend/services/control-plane/tests/test_control_plane_api.py mate-platform-backend/contracts/tests/test_openapi_ci.py -q
# 3B: authoritative semantics and current policy
mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_lifecycle.py mate-platform-backend/services/control-plane/tests/test_control_plane_authorization.py mate-platform-backend/services/control-plane/tests/test_control_plane_rls.py -q
# 3C: foundation operations and provider reconciliation
mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/packages/mate-tech-db/tests/test_control_operations.py mate-platform-backend/services/control-plane/tests/test_identity_lifecycle.py mate-platform-backend/packages/mate-tech-db/tests/test_db_migrations.py -q
# 3D: integrated APIs and committed events
mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/control-plane/tests mate-platform-backend/contracts/tests/test_openapi_ci.py -q
```

PostgreSQL commands must use a task-owned disposable database and the existing transaction-context fixture pattern; a required-live skip cannot satisfy the package's database evidence. Real provider/topology/browser acceptance remains Task 5 and does not become passed through protocol mocks. The original Task 3 interfaces and steps below remain binding across these packages.

**Files:**
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/api/control_plane.py`
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/main.py`
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/services/security.py`
- Create: `mate-platform-backend/services/control-plane/src/mate_control_plane/services/deps.py`
- Create: `mate-platform-backend/services/control-plane/tests/test_control_plane_api.py`
- Create: `mate-platform-backend/services/control-plane/tests/test_control_plane_events.py`

**Interfaces:**
- Produces `GET /api/v1/control/me/context?audience={codex|claude-code|deepseek-harness|hermes}`; it accepts a verified connector credential and returns `UserContextProjection` only. `DSH` is a UI alias and is normalized before validation; stored contracts use `deepseek-harness`.
- Produces create/read/update-draft/impact/publish/retire routes for all matrix resource collections; `POST /{collection}/{id}:impact`, `POST /{collection}/{id}:publish`, `POST /{collection}/{id}:retire` share the lifecycle contract.
- Produces `POST /api/v1/control/access-reviews/{id}:close` and `POST /api/v1/control/config-releases/{id}:activate|rollback` with policy/SoD re-evaluation in the same transaction.
- Emits outbox events after the database commit; consumers receive canonical `data_digest` and never a secret reference.

- [ ] **Step 1: Write failing API/authorization tests**

```python
def test_bootstrap_context_rejects_cross_tenant_and_strips_roles(client: TestClient, connector_token: str) -> None:
    response = client.get("/api/v1/control/me/context?audience=codex", headers={"Authorization": f"Bearer {connector_token}"})
    assert response.status_code == 200
    assert set(response.json()) >= {"tenant_id", "human_id", "preferences", "audience", "expires_at", "digest"}
    assert "roles" not in response.json() and "secret_refs" not in response.json()
    denied = client.get("/api/v1/control/roles?tenant_id=other", headers={"Authorization": f"Bearer {connector_token}"})
    assert denied.status_code == 403

def test_role_publish_rejects_sod_conflict_and_writes_one_audit_event(client: TestClient, admin_token: str) -> None:
    response = client.post("/api/v1/control/roles/r-1:publish", json={"expected_version": 1, "impact_digest": "d" * 64}, headers={"Authorization": f"Bearer {admin_token}", "Idempotency-Key": "role-publish-1"})
    assert response.status_code == 409
    assert response.json()["code"] == "SOD_CONFLICT"
```

- [ ] **Step 2: Run tests to verify the routes fail**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_api.py mate-platform-backend/services/control-plane/tests/test_control_plane_events.py -q`

Expected: FAIL because `control_plane` router is not registered.

- [ ] **Step 3: Implement typed routes and final authorization checks**

For every write, resolve the authenticated principal, load the resource under RLS, ask OpenFGA/OPA for current action permission, perform SoD/delegation/retention checks, append an audit event and enqueue one typed event in a single transaction. Return `412 VERSION_MISMATCH` for stale `If-Match`, `409 IMPACT_REPORT_CHANGED` for stale impact confirmation, `403 POLICY_DENIED` for authorization denial and `503 CAPABILITY_UNAVAILABLE` with an availability code for unavailable external identity/policy dependencies. Never accept `tenant_id`, `human_id`, `role`, `policy_watermark`, or `scope` as authority from the JSON body.

- [ ] **Step 4: Run route/OpenAPI/event compatibility tests**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_api.py mate-platform-backend/services/control-plane/tests/test_control_plane_events.py mate-platform-backend/contracts/tests/test_openapi_ci.py -q`

Expected: PASS; generated app routes, methods, status codes and schemas match `mate-platform-backend/contracts/openapi/services/control-plane.yaml`, duplicate idempotency returns the original audit ID, and event consumers reject wrong schema/tenant/digest.

- [ ] **Step 5: Commit APIs and event publication**

```bash
git add mate-platform-backend/services/control-plane/src/mate_control_plane/api/control_plane.py mate-platform-backend/services/control-plane/src/mate_control_plane/main.py mate-platform-backend/services/control-plane/src/mate_control_plane/services/security.py mate-platform-backend/services/control-plane/src/mate_control_plane/services/deps.py mate-platform-backend/services/control-plane/tests/test_control_plane_api.py mate-platform-backend/services/control-plane/tests/test_control_plane_events.py mate-platform-backend/contracts/openapi/services/control-plane.yaml
git commit -m "feat(control): expose governed control-plane APIs"
```

### Task 4: Deliver management and personal-workbench interfaces

**Files:**
- Create: `metaplatform-frontend/apps/web/src/api/control-plane.ts`
- Create: `metaplatform-frontend/apps/web/src/pages/workbench/ProfilePage.tsx`
- Create: `metaplatform-frontend/apps/web/src/pages/admin/access/AccessControlPage.tsx`
- Create: `metaplatform-frontend/apps/web/src/pages/admin/tenants/TenantControlPage.tsx`
- Create: `metaplatform-frontend/apps/web/src/pages/control-plane-routes.tsx`
- Create: `metaplatform-frontend/apps/web/src/main.tsx`
- Create: `metaplatform-frontend/apps/web/src/pages/workbench/ProfilePage.test.tsx`
- Create: `metaplatform-frontend/apps/web/src/pages/admin/access/AccessControlPage.test.tsx`

**Interfaces:**
- Consumes the generated typed API client; frontend receives `PermissionDecision { allowed, reason_code, policy_watermark }` only for presentation and rechecks server responses.
- Produces profile preference update/reset/candidate-confirm UI, dynamic-role draft/publish/SoD-impact UI, and tenant config release/rollback UI.
- Produces no generic chat page and no direct write to OpenFGA, OPA, Supabase, Keycloak, or PostgreSQL.

- [ ] **Step 1: Write failing component tests**

```tsx
it("shows an impact report before publishing a role and never treats a hidden button as authorization", async () => {
  mockControlPlaneApi.impactRole.mockResolvedValue({ digest: "a".repeat(64), blockers: ["SOD_CONFLICT"] });
  render(<AccessControlPage />);
  await userEvent.click(screen.getByRole("button", { name: "发布角色" }));
  expect(await screen.findByText("职责冲突" )).toBeVisible();
  expect(mockControlPlaneApi.publishRole).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run component tests to verify they fail**

Run: `pnpm --dir metaplatform-frontend --filter @mate/web test -- ProfilePage.test.tsx AccessControlPage.test.tsx`

Expected: FAIL because the pages and typed client do not exist.

- [ ] **Step 3: Implement pages, typed client and routes**

Build forms from OpenAPI request/response types. Show effective preference source and priority; display policy-denied/SoD/impact errors in user language; use `If-Match` and idempotency keys generated per user gesture. Every retire/revoke/delete action first displays the server `ImpactReport.digest`, blockers and recovery implications. Do not cache a successful permission decision after its watermark changes.

- [ ] **Step 4: Verify UI typecheck and accessibility tests**

Run: `pnpm --dir metaplatform-frontend --filter @mate/web run typecheck`

Run: `pnpm --dir metaplatform-frontend --filter @mate/web test -- ProfilePage.test.tsx AccessControlPage.test.tsx`

Expected: PASS; no frontend API call sends tenant or role claims as authority.

- [ ] **Step 5: Commit control-plane UI**

```bash
git add metaplatform-frontend/apps/web/src/api/control-plane.ts metaplatform-frontend/apps/web/src/pages/workbench/ProfilePage.tsx metaplatform-frontend/apps/web/src/pages/admin/access/AccessControlPage.tsx metaplatform-frontend/apps/web/src/pages/admin/tenants/TenantControlPage.tsx metaplatform-frontend/apps/web/src/pages/control-plane-routes.tsx metaplatform-frontend/apps/web/src/main.tsx metaplatform-frontend/apps/web/src/pages/workbench/ProfilePage.test.tsx metaplatform-frontend/apps/web/src/pages/admin/access/AccessControlPage.test.tsx
git commit -m "feat(control): add profile access and tenant workbenches"
```

### Task 5: Prove real identity, authorization, rollback and recovery behavior

**Files:**
- Create: `scripts/test-control-plane-e2e.ps1`
- Create: `acceptance/e2e/control-plane-environment.lock.yaml`
- Create: `metaplatform-frontend/tests/e2e/control-plane.spec.ts`
- Create: `mate-platform-backend/services/control-plane/tests/test_control_plane_recovery.py`
- Create: `mate-platform-backend/contracts/tests/test_openapi_ci.py`

**Interfaces:**
- Consumes pinned image/config Digests for PostgreSQL, Supabase-compatible auth test issuer, Keycloak, IAM, OpenFGA and OPA.
- Produces E2E evidence for profile bootstrap, SoD, delegation expiry, config rollback, projection revocation, independent restore and audit correlation.

- [ ] **Step 1: Write failing E2E/recovery assertions**

```python
def test_restore_reconciles_role_revocation_and_rejects_old_projection(restored_environment: Environment) -> None:
    old = restored_environment.issue_context("u-a", audience="hermes")
    restored_environment.revoke_role("u-a", "approver")
    restored_environment.restore_from_snapshot()
    assert restored_environment.bootstrap_with(old).status_code == 401
    assert restored_environment.audit_has("authorization.revoked", tenant_id="t-a")
```

- [ ] **Step 2: Run the test to verify it fails before runner implementation**

Run: `mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/services/control-plane/tests/test_control_plane_recovery.py -q`

Expected: FAIL because the locked control-plane environment and restore fixture are absent.

- [ ] **Step 3: Implement the live runner and recovery fixture**

The PowerShell runner creates a uniquely named environment, verifies image digests before startup, applies Alembic, initializes test-only Supabase/Keycloak trust, and exports only ephemeral non-secret endpoints. It runs Playwright against Profile, Access and Tenant pages; creates two tenants; proves cross-tenant denial; runs SoD/delegation/config rollback; snapshots PostgreSQL and policy/config state; restores into an independent target; reconciles identity links, authorization watermarks and audit chain; then removes only its named resources in `finally`.

- [ ] **Step 4: Run the complete live evidence suite**

Run: `pwsh -File scripts/test-control-plane-e2e.ps1 -Mode run-all`

Expected: PASS with zero required-live skips; output records source/image/config digests, correlation IDs, restore RPO/RTO, rollback result and browser traces.

- [ ] **Step 5: Commit acceptance evidence tooling**

```bash
git add scripts/test-control-plane-e2e.ps1 acceptance/e2e/control-plane-environment.lock.yaml metaplatform-frontend/tests/e2e/control-plane.spec.ts mate-platform-backend/services/control-plane/tests/test_control_plane_recovery.py mate-platform-backend/contracts/tests/test_openapi_ci.py
git commit -m "test(control): verify identity authorization and recovery evidence"
```

## Self-Review

- Personal center coverage: UserProfile, preferences/candidates, consent, saved views, personal work-view state and minimum context projection are covered by Tasks 1–4. `UserEmployeeRelationship` is read through the Runtime employee assignment projection and is never duplicated as control-plane assignment state.
- Organization/identity/permission coverage: foundation-linked users and identity links, organization units, positions/groups, dynamic roles, permissions/packages, relationship tuples, policy versions, role assignments, SoD, delegations, service principals and access reviews are persisted in Task 2 and exposed/tested in Tasks 3–5.
- Tenant/configuration coverage: foundation-linked tenant/domain/brand, config schema/value/release, flags, quota/budget, dictionary/taxonomy, notification channel/template, theme/locale and retention/data-residency objects are lifecycle resources in Tasks 2–4; Task 5 proves rollback and restore.
- Interface coverage: the matrix enumerates REST/OpenAPI, CloudEvents, UI and host projection surfaces; Tasks 1, 3, 4 and 5 respectively test schemas, routes, UI and live consumers.
- Authority coverage: Runtime/Artifact/Host ownership is explicitly excluded; only TTL-bound user projections leave the control plane.
- Event authority coverage: the foundation owns event payloads and dispatch state in `outbox_events`; Task 2 records only immutable control-plane resource-to-outbox references.
- Placeholder scan: this plan contains no deferred work markers, no generic test instruction, and every implementation task names files, interfaces, tests, commands and commits.

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-09-01-metaplatform-control-plane-v1.md`. Two execution options:

1. **Subagent-Driven (recommended)** — dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** — execute tasks in this session using executing-plans, with checkpoints.

Which approach?
