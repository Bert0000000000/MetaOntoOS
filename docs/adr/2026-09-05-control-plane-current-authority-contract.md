# ADR: Control Plane current authority and historical projection compatibility

- Status: Accepted for source-only Task 3 implementation
- Date: 2026-09-05
- Owners: Control Plane DRI; Runtime DRI; foundation/database release DRI
- Scope: Control Plane Task 3; REQ-M01/REQ-M12/REQ-M13 and the existing Control Plane bootstrap/lifecycle/event Interface Registry entries

## Context

The reviewed storage baseline provides immutable resource versions and a legacy
`UserContextProjection` 1.0. Its public payload has no connector instance or
authorization/configuration watermarks. The Control Plane plan requires those
bindings; Runtime's current composition must consume the Control Plane contract.
Several storage payloads only describe resources and cannot represent current
governed policy/configuration operations. This decision records the controller's
Task 3 rulings; it does not imply implementation or deployed evidence.

## Decision

1. Add `BoundUserContextProjection` 1.1 with all existing public fields and required
   `host_instance_id`, `policy_watermark`, `relationship_watermark`,
   `config_watermark`, and `revocation_watermark`. All fields participate in the
   canonical public-payload Digest. Keep `UserContextProjection` 1.0 unchanged for
   historical parsing; never rewrite old Digests. Current bootstrap and Runtime
   composition require 1.1, without a permissive legacy union.
2. Bootstrap verifies current Supabase human identity and connector instance proof
   before issuing an audience-bound projection. It does not require an existing
   Run or Lease. Runtime protected actions separately enforce their full context.
   Preferences never become policy inputs or permission overrides.
3. Governed resource references use `{resource_id, version, digest}`. Public role,
   package, assignment and delegation proposals reference existing permissions;
   effective authorization facts are derived server-side through OpenFGA/OPA.
   Published versions remain immutable. Runtime's existing relationship,
   delegation and policy JSON field bindings must retain their exact semantics;
   they are a server-derived payload variant, never a public request schema.
4. Existing foundation `policy_watermarks` is the only watermark store. Effective
   authorization, relationship and revocation changes atomically advance
   `runtime.authorization`, `runtime.relationship`, `runtime.revocation`, and
   effective configuration advances `control_plane.config`. Existing historical
   CP revocation references remain readable. Failed transactions/replays must not
   advance watermarks. Drafts do not activate candidate authorization facts.
5. Event delivery reads committed foundation outbox rows and immutable CP/audit
   references. A typed adapter may construct the public three-event envelope,
   but cannot establish another queue, dispatcher or mutable event authority.
6. The source candidate has no deployed migration evidence. Required owned
   function/grant corrections belong to the existing source revision 0002;
   0004 is reserved for order insight. Verify 0001/0002/0003 upgrade, rollback and
   replay on disposable PostgreSQL. Discovery of an already deployed old Digest
   requires a separate governed migration, not reapplication of modified source.
7. Foundation users/tenants keep their existing owners. Additive lifecycle state
   belongs to `platform_tenants`; no second tenant root is permitted. External
   administrative identity requests use foundation-owned
   `foundation_control_operation_intents` with PENDING, INDETERMINATE, SUCCEEDED,
   FAILED, request Digest, actor/target/version/idempotency references and immutable
   provider observation/result Digest. Never persist provider credentials/raw
   secret responses. An intent is neither Approval nor ExecutionReceipt. Employee
   Run side effects keep Runtime's ledger authority. Reconcile uncertain outcomes
   by stable provider identity before retry; non-reconcilable automatic actions
   fail before side effect. These structures remain work package 3C work.
8. Tenant provisioning starts with an authenticated actor in an existing
   bootstrap/admin tenant. Current OpenFGA and OPA must grant the explicit platform
   provisioning action. A constrained foundation provisioner function revalidates
   its scoped expiring operation intent and generates the new tenant ID server-side;
   it provides no general cross-tenant SELECT/UPDATE. Genesis admin facts are signed
   deployment input, never public self-registration or a client-supplied admin flag.
   Source-only changes to foundation revision 0001 must update its owned-object
   registry and prove existing RLS, rollback and replay boundaries. This does not
   authorize contacting existing users, tenants, Supabase or running services.

## Compatibility and verification

### Task 3B.3b initial publication checkpoint (implementation in progress; subset fix reviewed at `db3472e`)

The next [exact approval owner seam proposal](2026-09-06-control-approval-owner-seam.md)
records versioned fields, independent Evidence provenance, R2/R3 reviewer
cardinality, R4 denial, explicit storage/attestor/owner grants and the atomic
CP effect/Usage/Receipt boundary. It is a contract/RED checkpoint awaiting review
and implementation; source0002/0003 remain unchanged. It does not supersede the
accepted legacy1.0 compatibility or the completion limits below.
Its proposed review corrections prohibit R0 mutations, retain Run/Lease/epoch
and dual-subject fencing for R1 without fabricating Approval, and name restricted
foundation/Runtime locking and ledger-consumption query helpers. It defines
advancing expiry at the protected owner finalization transition; structural
deferred constraints do not promise a later COMMIT-time clock check. These
corrections do not change the existing3B.3a source. The 2026-09-07 implementation
checkpoint assigns the new owner increment to planned
`0003b_control_approval_owner_v1` after 0003a; no source exists. Independent
risk/reviewer/POLICY_TEST output, the authorized Artifact read loader and exact
fail-closed additive downgrade remain blocked dependencies in that proposal.

The [producer prerequisite contract](../superpowers/specs/2026-09-07-control-policy-producer-contract.md)
defines Proposed PolicyVersionPayload2.0 and PolicyAttestationSourceSnapshot1.0
beside unchanged ordinary payload/snapshot/provider contracts. It binds
independently governed test/simulation selectors, authenticated Artifact reads,
signed actor expiry and independent risk/reviewer/runner results; it is not
ordinary allow or Artifact persistence. It also selects refusal of populated
0003b downgrade and a maintenance-only retained-denial ACL contract. Independent
review, all new producer/reader implementation and real owner tests remain
BLOCKED; no accepted legacy bytes or delivered authorization behavior changes.

Review I1 resolves the proposed publication cycle through a separate immutable
Runtime-owned PolicyTestAttestationLink1.0. Candidate payloads contain no Evidence
or link field. POLICY_TEST Evidence precedes the link; a later link-bearing
publication command gets its own operation Evidence and current owner validation.
The existing CP publish transition retains the exact tested candidate payload;
its new publication row is not claimed to have been tested before it existed.
This remains a docs/RED correction pending rereview, with no source changes.

The existing repository remains the sole CP transaction owner. Its publication
path asks the subordinate `domain/governance.py` resolver for direct and transitive
permission questions after current operation authorization, version and impact
checks. Permission packages, inherited roles and assignment roles resolve exact
currently PUBLISHED type/version/Digest facts. A candidate role cannot inherit
its own resource identity through a historical effective version. Publication
rejects incomplete PermissionDefinition, RoleAssignment and ServicePrincipal
assertions; ServicePrincipal subject_id must resolve to a currently enabled
same-tenant foundation system subject.

`RoleAssignmentPayload.delegable_permission_refs` is an additive proposal field;
missing historical values mean no delegation permission. A current published
assignment can designate only permissions it actually holds directly or through
current role/package inheritance. Ordinary permission possession never implicitly
permits delegation. For each proposed grant the repository evaluates a distinct
`delegate` question on the exact permission definition through its current source
loader and both pinned OpenFGA/OPA providers. The source graph includes only
explicit delegable edges for this question. Structural traversal may reject but
cannot produce a provider allow. The final deadline is the minimum of publication
and all delegation-question deadlines. No historical payload or Digest is rewritten.

The initial checkpoint was implemented at `384a032`; independent review found
that candidate `delegable_permission_refs` were not being checked against the
candidate's held direct/transitive permission set. Fix `db3472e` performs exact
current owner/version/Digest resolution and subset validation before provider
questions and append. Four actual-PG negative cases (unheld, wrong owner, stale,
terminal) and direct/inherited/package positives now pass in the governance
suite; denied attempts preserve version/audit/outbox/watermark state and a
subsequent valid actor can publish. The fix re-review found no remaining
Critical/Important/Minor findings. Fresh post-fix evidence recorded 22 governance,
463 Control and 105 Runtime checks passed with zero skips; one transient OpenFGA
fixture setup timeout (459 passed plus 4 setup errors) was diagnosed and a
sequential retry passed all 463 without a source or timeout workaround. The
underlying timing cause remains unproven and is not treated as a code failure.

This is the initial exact-permission publication slice for
REQ-M12-DYNAMICROLE, REQ-M12-PERMISSIONPACKAGE, REQ-M12-ROLEASSIGNMENT,
REQ-M12-PERMISSIONDEFINITION and REQ-M12-SERVICEPRINCIPAL lifecycle records,
consumed by IF-REST-M12-LIFECYCLE and
IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND. Tests are in
`services/control-plane/tests/test_control_plane_governance.py` plus unchanged
source/provider/Runtime/migration consumers. The private persistence-owner factory
remains storage compatibility, never governed application authority.

Full3B.3b remains open: scope narrowing and complete group/assignment semantics,
SoD at all required lifecycle points and policy-bound exceptions, delegation
lifecycle, review retain/adjust/revoke and nonresponse, retention/consent,
policy test/simulation Evidence and rollback, and actual Approval/Usage/Receipt
producer integration are not established by this initial checkpoint.
The planned additive 0003b extension of existing source0002/0003 domains must explicitly separate app and
RLS-preserving privileged storage roles, use independent pre-transaction provider
attestation with exact locked revalidation, and use a restricted same-transaction
database-executor function to derive a real CP effect Receipt. Cardinality and
distinct reviewers follow current server policy: R2 confirmation, R3 independent
or double approval, R4 prohibited. Exact shared schema/function/grant contracts
must be recorded and reviewed before the new migration is implemented; existing
source0002/source0003 files remain unchanged. No deployment,
Sprint, Feature or Gate completion is implied.

### Task 3B.3a current-source composition

`ControlPlaneRepository(session, *, policy: CurrentPolicyAuthority)` requires a
concrete pinned `ProviderPolicyEvaluator` and immutable `(bundle_name,
VersionedReference)` deployment pins. The explicit private
`_for_persistence_owner(session)` factory retains storage-owner compatibility;
it is not exported by HTTP dependencies and cannot issue current authorization.
Storage tests explicitly use that factory. Existing get/list/create/revise/impact
and lifecycle method signatures remain stable. Governed paths accept neither
caller snapshots nor caller-supplied graph facts. Create requires tenant-scope
`create` permission for the requested type; collection listing requires tenant-scope
`list`. Existing-resource reads and impact require `read`, revision `update`, and
terminal/publication operations their exact action. An authenticated subject is
not a bootstrap administrator. Genesis policy facts remain deployment-owner input.

Current authentication uses signed `AuthenticationAssertionV2` with schema_version
`2.0` and aware `expires_at` in the MAC, propagated through sealed verification.
The expiry must come from trusted identity/session verification, not a deployment
deadline. Legacy assertion MAC bytes remain unchanged for storage compatibility;
legacy principals without expiry cannot enter governed operations. Real identity
adapter-to-V2 composition remains3D. V2 alone is not a Run/Lease or issuance proof.

Source0002 owns `control_plane_lock_policy_sources()`: no caller arguments,
READ COMMITTED and current-context guards, fixed safe search_path, PUBLIC revoked,
EXECUTE only for the CP app role, and no foundation table-write grants. Locks are
CP tenant advisory fence, existing subjects sorted by UUID FOR SHARE, three
existing foundation runtime watermarks sorted by key FOR UPDATE, then repository
operation and typed resource locks. All three watermark keys must already exist;
missing keys fail closed without zero fallback or authorization-time inserts.
Existing subject/watermark UPDATE and DELETE conflict with these row locks. New
subject insertion cannot add a grant without a current CP assignment source under
the tenant fence. Current Runtime consumers read these owners without taking an
inverse foundation write order. Foundation0001 and Runtime0003 stay unchanged.

The subordinate source loader selects the latest non-DRAFT version per resource
and accepts it only when PUBLISHED. New drafts retain effective publication;
terminal rows fence old publication. Typed immutable owner/type/version/Digest
references produce group/position membership, role inheritance, package permission
and assignment edges; OpenFGA determines reachability. Source role/group cycles,
orphan/current-pin mismatch and cross-tenant references fail closed. Public typed
assignment targets distinguish human subject, service subject plus current
ServicePrincipal reference, and group/position reference. ServicePrincipal's
subject_id binds an enabled same-tenant foundation `system` subject. Legacy
subject-only proposals remain parseable but are not current base grants. Derived
Runtime relationship/delegation/policy storage is not recycled as source grants.

Permission edges bind the requested resource type/action. Resource scope pins the
exact target version/Digest; self scope checks the target's authoritative subject
or owner column; tenant scope rejects extra target pins. Preferences/candidates
and Runtime materializations do not produce permission edges. The selected policy
publication pins the actual loaded bundle revision. Repository checks every
ProviderEvaluation field, source/model Digests, loaded bundle pins and earliest
assignment/session expiry, reacquires current sources, and checks advancing UTC
wall time before writes and protected returns, including public impact and exact
replay. No Python `can_act` allow substitutes for either engine. Exact replay
reauthorizes the current actor and checks the final deadline before returning
original references without producing another version, audit entry or event.

`get` selects its actual latest/history/effective immutable row under the tenant
fence, then binds both source acquisition and reacquisition to that exact row's
version, Digest and owner. Permission for a newer version cannot authorize an
older version; a newer DRAFT cannot redirect an effective-publication read's
authorization target. Missing and cross-tenant targets remain indistinguishable.
Group/role cycle detection is iterative. Oversized source facts fail closed using
the same 100-tuple ceiling as the provider, never by truncating into an allow.
Expired assignments contribute no active edges; an independent valid assignment
may still authorize within its own current scope and expiry.

Bounded 3B.3a review closed at `27b23f6` on 2026-09-06 after fixing exact-version
binding, impact/replay expiry and deep-graph failure handling and adding the
missing current-source test matrix. Fresh actual PG/OpenFGA/OPA focused checks
passed66, full Control/migration checks passed463 and unchanged Runtime checks
passed105, zero skips/warnings. Independent scoped re-review found no remaining
Critical/Important/Minor issues. Historical fix-round RED counts were recovered
from the original worker's report, not raw logs; fresh GREEN does not reconstruct
that missing historical evidence. These tests do not prove deployed durability,
real external identity composition or production acceptance.

Row locks order a waiting revocation after the current transaction; they do not
claim that a later revocation cancels an earlier committed operation. Provider
evaluation is read-only and has no lock on external engine deployment. Model and
bundle identities bind the evaluated response; production signed-bundle/TLS and
cross-provider deployment freshness remain deployment-Gate obligations. SQL
transaction rollback and immutable events remain the existing foundation owner.

This source slice does not finish full3B.3. Governed grant publication/no-amplification,
SoD, delegation and access-review semantics and a CP-operation binding to the
independent Runtime Approval owner remain3B.3b. Configuration identity/defaults,
release/rollback and shared `mate_clients.openbao.OpenBaoClient` metadata-only
binding remain3B.3c. Mandatory current action authorization does not substitute
for these domain checks; protected HTTP exposure remains3D.

### Task 3B.2 persistence and lifecycle contract

`domain/control_plane.py` remains the repository owner and retains caller-owned
transactions. The added `get(ResourceRef, actor, *, version=None, effective=False)`
returns immutable history, latest, or latest non-DRAFT PUBLISHED content. A newer
draft preserves publication; a later terminal fact fences fallback. `list_resources`
returns frozen `ResourcePage(items, next_cursor)`, latest versions ordered by UUID,
with fixed status filters and a query/type/tenant/limit-bound data cursor. Every
request rechecks the enabled principal and applies RLS. Cursors confer no authority.
`VersionedResource` adds persisted audit/outbox references and typed public payload
access; trusted Runtime payloads retain their separate consumer schema.

`publish` accepts latest DRAFT only; `revise` appends DRAFT from DRAFT/PUBLISHED;
`retire` and `revoke` accept DRAFT/PUBLISHED; `archive` also accepts RETIRED/REVOKED.
All terminal operations require current impact confirmation. Version mismatches
are typed `VERSION_MISMATCH`, and operation/key reuse with different resource,
canonical body or authenticated actor is `IDEMPOTENCY_CONFLICT`. Exact replay
returns the original immutable version/audit/outbox even after later progress.
Correlation changes on transport retry do not alter command identity.

Every repository write locks, in order, the tenant, operation/key, and typed
resource using `pg_advisory_xact_lock(hashtextextended(key, 0))`; keys are respectively
`control-plane:tenant:{tenant}`, `control-plane:operation:{tenant}:{operation}:{key}`,
and `control-plane:resource:{tenant}:{table}:{resource_id}`. Source0002's BEFORE INSERT
audit trigger also takes the identical tenant lock for direct owner SQL. Impact
confirmation thus sees a stable CP dependency set under READ COMMITTED. The repository
checks `transaction_isolation` at the shared enabled-principal resolution boundary
(PrincipalVerifier, every repository operation including get/list/history, and
post-lock rechecks) and raises typed
`TransactionIsolationError` (`UNSUPPORTED_TRANSACTION_ISOLATION`) for every other
isolation level. The source0002 BEFORE INSERT owner guard independently rejects
unsupported isolation with SQLSTATE25000 before locking or allocating events.
It never changes the caller's isolation level. Historical/current reads still
require a current enabled actor and cannot use a stale identity snapshot. PostgreSQL16
[isolation semantics](https://www.postgresql.org/docs/16/transaction-iso.html)
retain an established REPEATABLE READ snapshot after an advisory lock, so merely
documenting the assumption cannot secure impact confirmation. Actual PostgreSQL
tests establish such a snapshot, commit a competing dependency change and verify
both repository and direct SQL paths reject it; another actualPG case establishes
a snapshot before a committed foundation subject disable and proves get, history,
list and verification all reject it. Fresh READ COMMITTED confirmation
remains supported. Same-tenant
write throughput is intentionally serialized for this bounded first release.
This fence does not lock foundation subjects or external policy sources; 3B.3 must
lock and recheck those owners separately before exposure.

Impact includes typed target version/state/Digest, schema-declared immutable
reference pins plus their current/effective state, and actual latest/effective
reverse dependents under RLS. Missing or ambiguous untyped pins fail closed.
Deterministic sorting feeds the dependency Digest; semantic SoD/legal-hold and
permission-reference kind rules remain 3B.3.

Source0002 retains32 tables and forced RLS/NOLOGIN roles. The BEFORE INSERT trigger
allocates actual foundation audit/outbox facts and sets NEW's references, without
updating an immutable version or establishing a dispatcher. All resource versions
are append-only. Nullable `request_digest` preserves prior direct-owner SQL; null
never permits successful replay.31 resource tables retain tenant/resource/version
uniqueness. The CP reference table instead has unique tenant/event_key (table and
source-version row ID); it cannot impose cross-type UUID uniqueness. Existing
tenant/operation/key and natural constraints remain. Upgrade/down/replay must pass
through0003;0004 remains reserved. These are source amendments, not deployed upgrades.

Foundation `policy_watermarks` remains the sole owner. Drafts never advance it;
publication and terminal removal of a prior effective publication advance once:

| Resource tables | Watermark keys |
| --- | --- |
| identity_links, organization_units, positions_groups, dynamic_roles, permission_definitions, permission_packages, relationship_tuples, policy_versions, role_assignments, sod_rules, delegation_grants, service_principals, access_review_campaigns | runtime.authorization |
| organization_units, positions_groups, relationship_tuples, role_assignments, delegation_grants | runtime.relationship (in addition to authorization) |
| tenant_domains, config_schemas, tenant_configs, config_releases, feature_flags, quotas, dictionaries, notification_channels, notification_templates, themes_locales, retention_policies | control_plane.config |
| projection_revocations | runtime.revocation and historical control_plane.projection_revocations |
| terminal removal of effective authorization rows above, or user_consents | runtime.revocation (in addition to other mapped keys) |
| other M01 facts; draft writes; repeated terminal state without prior effective publication | none |

Rollback and exact replay advance nothing. A narrow dependency of3B.4 is pulled
forward: `control_plane_is_derived_storage_variant` classifies the existing Runtime
relationship/delegation/policy storage variants so projecting already-effective
grants does not invalidate its own watermarks. It validates exact existing key/type
sets, enabled same-tenant human/employee, current matching foundation watermarks,
lowercase SHA256 Digest formats, finite unexpired timezone-bound lifetime and
nonempty typed scopes. Grant/policy variants must reference one actual current
published relationship with matching bound fields and sufficient expiry. Reserved
fields in malformed/partial shapes reject insertion; null request_digest and raw
SQL do not exempt ordinary facts. Append-only terminal transitions still advance
mapped watermarks and may revoke expired snapshots.

This classifier is storage compatibility, not issuance or permission proof.
Authorization/projection/policy Digests refer to external owners; SQL does not
pretend to recompute them. Existing Runtime cryptographic checks and3B.4's trusted
producer must bind provenance, actual grants, connector/session and current policy.
Public proposal schemas reject the reserved variants; no route or materialization
API is added by3B.2. The later producer must consume this classification without
introducing a second watermark increment or its own Runtime authority store.

The bounded3B.2 repository package is independently reviewed clean at `fc54142`
(original base `31a1b1a`; preceding source commits `89d3259`, `d1a14f6`, `fdb1118`).
Actual PostgreSQL Control/migration350 and unchanged Runtime105 checks passed with
zero skips before the final cursor correction. That isolated correction reproduced
five malformed-type failures, then passed48 repository checks and final8 cursor
checks, zero skips, with scoped Ruff/Mypy and independent re-review finding no new
Critical/Important/Minor defects. Current authentication stays before cursor parsing;
invalid decoded values normalize before pagination SQL. This is bounded source
evidence, not current-policy/issuance integration, provider deployment, durability,
dual-topology recovery or Feature/Sprint/PI acceptance.

### Task 3B provider evaluation contract

The `domain.payloads` owner retains the existing `domain.control_plane` imports.
Its optional typed fields describe drafts/proposals; they do not establish an
effective grant. The existing storage schema tag remains `1.0` for compatible
draft parsing, and `RoleProposalPayload` remains the public pinned-reference
proposal `1.1`. Referenced historical rows and their stored Digests are never
rewritten. Complete publication checks and trusted effective variants are separate
repository obligations.

OpenFGA must evaluate the actual current role/group/inheritance graph. The pinned
model has `principal`, `group.member`, `role.member`, `permission.grantee`, and
`control_resource.can_act` types/relations. Group membership accepts principals or
group membership usersets; role membership accepts principals, group membership
and inherited role membership usersets; permission grantees accept those three
subjects; resource actions accept permission grantee usersets. All edges originate
from current, tenant-bound immutable CP source facts. Python validates references,
expiry, revocation and proposal narrowing, but does not replace graph reachability
with a precomputed `can_act` boolean.

Each evaluation replaces every object, subject and userset node identifier with a
fresh decision UUID namespace. The adapter verifies the immutable provider model
against the pinned model content before Check, so its traversal cannot escape to
unnamespaced/global edges. More than 100 contextual tuples fails closed before
Check; no truncation is permitted. `HIGHER_CONSISTENCY` is requested but does not
establish a CP source watermark. A stale persisted edge cannot satisfy a different
decision namespace. Missing/revoked source anchors, tenant mismatch, stale source
watermarks and lifecycle blockers cannot be repaired by provider `allowed=true`.

OPA is queried through one read-only `/v1/query` evaluation which binds both
`data.control_plane.decision` and engine-maintained `data.system.bundles`. The
decision's actual loaded bundle manifest revision(s) must match the locked CP
policy content Digest(s). Expected bundle revisions are not supplied as decision
input. A separate status request cannot establish this binding because activation
can race it. The production bundle's policy must use the declared bundle roots;
real-engine tests must exercise the pinned model and actual loaded manifest
metadata. Protocol simulations alone do not satisfy the provider Gate.

Authoritative snapshot acquisition and the final recheck occur inside the mutation
transaction under the same tenant/principal and source locks. Low-level provider
evaluation is not an authority issuer; public requests cannot supply source tuples,
watermarks, grants, model pins or bundle pins.

The existing repository also owns the server-only
`materialize_runtime_authority` operation (implementation pending). Its inputs
include an idempotency key, verified actor/employee, immutable source permission
references and a trusted authenticated connector/issuance context. A caller-parsed
`BoundUserContextProjection` with a correct Digest is insufficient proof of
issuance. Materialization revalidates host/audience, expiry, source grant references
and current watermarks in the same transaction, narrows requested scopes through
the current source policy and caps expiry by all source/connector/session limits.
It atomically writes the Runtime-compatible relationship/delegation pair with
immutable source provenance; public payload registries reject these trusted
variants and their authority fields. It creates neither Runtime state nor a
receipt.

Materialization projects already-effective grants. It must not advance the
underlying authorization/relationship watermarks and thereby invalidate its own
bound context. Actual grant/relationship lifecycle changes and explicit
invalidation/revocation do advance the appropriate watermarks and fence downstream
assignments. A newer DRAFT does not displace a still-effective published version;
a later REVOKED/RETIRED/ARCHIVED transition prevents falling back to that published
version. Configuration rollback explicitly selects its recorded prior release.
These source/lifecycle rules require PostgreSQL and Runtime consumer tests using
rows produced by the repository, not hand-seeded effective variants. The route and
actual issuance/transport composition remain package 3D.

References: [OpenFGA contextual tuples](https://openfga.dev/docs/interacting/contextual-tuples),
[OpenFGA custom roles](https://openfga.dev/docs/modeling/custom-roles),
[OPA REST API](https://www.openpolicyagent.org/docs/rest-api),
[OPA bundle manifests](https://www.openpolicyagent.org/docs/management-bundles).

The bounded 3A contract/identity-adapter implementation is independently reviewed
clean at source `9bd6002` (initial implementation `355fb29`). The final affected
suite passed 240 tests with zero skips using disposable PostgreSQL 16.15, including
the real employee-assignment consumer of the bound projection. Malformed
certificate confirmations and historical-projection rejection have regression
coverage. These results do not verify the later owner/API/provider obligations.

The bounded 3B.1 proposal/provider implementation is independently reviewed clean
at `ba4768a`, after `ca6240e` and `49d93c8`. Reported disposable PostgreSQL and real
OpenFGA/OPA boundary checks passed 356 tests; existing Runtime compatibility checks
passed 105 tests, both with zero skips. Review's malformed-model canonicalization
finding was fixed with four raw-HTTP RED cases and a 26-test GREEN authorization
run, followed by clean independent scoped re-review. These counts cover the
adapter/proposal boundary and existing consumer compatibility, not the unfinished
repository producer. Later source integration must recheck current facts and the
earliest source/connector/session expiry before using any evaluation; its snapshot
expiry alone is not the complete authorization lifetime. Signed production bundle
provenance, deployed TLS and topology Gates remain separate obligations.

The current Control Plane and Runtime OpenAPI references point to 1.1. Legacy
schema and type names stay present, but are not advertised as current successful
bootstrap output. Kernel tests exercise Digest tampering and legacy rejection;
Runtime fixtures use the provider type. API integration must additionally prove
same-audience/wrong-instance rejection, current watermark/revocation checks,
transaction rollback/idempotency and real PostgreSQL RLS. Source contract tests
alone do not prove those API or live-provider Gates.

Rollback restores a compatible consumer/provider pair. It cannot enable legacy
unbound projections for current protected actions. No production service,
database, identity or tenant is changed by this ADR.

### Task 3B.3b access-review campaign publication prerequisite (2026-09-07)

The existing `AccessReviewCampaignPayload1.0` declaration now has subordinate
repository publication validation. Drafts retain their existing incomplete shape.
Publishing requires nonempty, distinct reviewer subject IDs, nonempty immutable
assignment references and a future `due_at`. Reviewers must resolve to currently
enabled human subjects in the same tenant; assignment references must resolve in
the `role_assignments` owner to their exact currently PUBLISHED version/Digest.
A newer draft does not displace that publication. Expired assignment access may
still be reviewed; checking its reference does not revive or extend its authority.

The helper uses the existing tenant/subject/watermark fences and requires the
ordinary repository OpenFGA/OPA action authorization. The campaign due time also
bounds the final pre-append authorization check. A successful publication appends
one immutable version/audit/outbox and the existing authorization watermark
increment; it does not mutate assignments or issue a review outcome. Exact replay
reauthorizes the actor and returns the original publication without new effects.
It does not republish an overdue campaign. Existing schema/Digest bytes and source
migrations remain unchanged.

This prerequisite contributes to `REQ-M12-ACCESSREVIEWCAMPAIGN-CREATE/UPDATE` under
STORY-1.1-02 and the existing `IF-REST-M12-LIFECYCLE` and
`IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND` consumers. It does not establish reviewer
eligibility or SoD, retain/adjust/revoke outcomes, nonresponse scheduling/escalation,
or a protected API. Those require the independent policy/Approval/Evidence/Receipt
seam. Ordinary ProviderEvaluation has no reviewer/risk output. SQL provenance
hardening remains part of planned 0003b, not this Python repository check.

Retention/legal-hold remains separate unfinished scope: `minimum_days` is currently
only a typed proposal value, `legal_hold_refs` has no implemented authoritative
hold lifecycle/content reader, and CP archive is an immutable lifecycle version,
not physical deletion. Implementing retention by refusing authorized revocation
would preserve unsafe access and is prohibited. Actual immutable evidence retention
and deletion propagation must compose the M03 Artifact/Retention/LegalHold owner
with the M13 future-policy authority; no second hold store or caller flag is added.
