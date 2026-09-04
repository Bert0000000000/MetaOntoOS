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
