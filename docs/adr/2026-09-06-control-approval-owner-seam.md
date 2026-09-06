# ADR proposal: Control approval, independent Evidence and database-effect Receipt

- Status: Proposed exact owner contract; bounded canonical adapters implemented locally, full owner implementation and independent review pending
- Date: 2026-09-06
- Owners: Runtime/Artifact DRI, Control Plane DRI, database release DRI
- Parent: [Accepted current-authority contract](2026-09-05-control-plane-current-authority-contract.md)
- Baseline inspected: `b346fb8`, following reviewed publication fix `db3472e`
- Canonical compatibility baseline: `16bb239`; additive 0003a source decision on 2026-09-07

This proposal refines the accepted Task 3B.3b composition ruling. It does not
enable protected APIs, rewrite existing migration sources, or declare the owner implemented.
The new producer is a dependency of the existing governed lifecycle, not a new
approval authority in Control Plane. Resolve review findings here before editing
the additive owner revision. The current 34-case disposable PostgreSQL RED probe
demonstrates the app/storage provenance gap, not the complete new contract.

## Additive owner location and blocked producer dependency

Artifact content round1 binds its schema/Digest annotation to exactly M03, M12
and the Control lifecycle command; no new public interface or M01/M04 content
authority. Its closed Envelope descriptor Schema now enforces the single PRIMARY
or sorted archive/POLICY_BUNDLE pair. Owner/DB authorization guards remain intact;
independent rereview and implementation remain pending, Proposed/BLOCKED.

The [Artifact content owner contract](../superpowers/specs/2026-09-07-artifact-content-owner-contract.md)
is a Proposed/BLOCKED correction to the independently confirmed content blocker:
SeaweedFS stores null-preserving policy-content-json-1 bytes, unchanged legacy
Envelope1.0 seals only metadata descriptors, and ArtifactContentBinding1.0 binds
exact generation/bytes to the Envelope without a Digest cycle. PostgreSQL owns
bindings, retention/withdrawal and storage jobs. Its exact0003b functions, grants,
denial guards and populated/empty-maintenance rollback refine this ADR's reader
dependency. No production source, migration or owner acceptance is supplied.

The [2026-09-07 prerequisite contract](../superpowers/specs/2026-09-07-control-policy-producer-contract.md)
now selects an authenticated Artifact owner transport and separate restricted
read pool, signed actor expiry, explicit PolicyVersion2.0 test profile and
attestation snapshot, isolated pinned runner and independent issuer. Its
refusal-based populated downgrade and maintenance-only retained-denial ACL
contract supersede the unresolved rollback sketches below. Its explicit
repository_impact_digest/simulation_impact_digest replace policy_test's ambiguous
impact_digest before implementation; ControlOperationBinding is unchanged.
These are Proposed contract decisions pending fresh independent review, not
implemented interfaces or resolved runtime acceptance. Reader, producer and
0003b remain BLOCKED; the historical absence findings below still describe code.

Review I1 correction: PolicyVersion2.0 has no Evidence/link payload member.
The prerequisite specification defines immutable PolicyTestAttestationLink1.0
under the Runtime/Artifact owner: tested D1 -> issued POLICY_TEST E1 -> owner L1
-> new publication command -> separate operation Evidence/Approval -> actual P1.
No D1/E1 backpatch, Digest exclusion or self-reference is allowed. Publication
validates L1 against exact D1/profile/current source pins and P1's unchanged
payload. The new link wire shape is a schema definition, not an Artifact variant.
Link lifecycle, current replay/revocation, exact owner grants and required
positive/denial vectors remain Proposed/BLOCKED pending scoped rereview.

On 2026-09-07 the controller selected planned
`0003b_control_approval_owner_v1`, down_revision
`0003a_control_seam_canonical_v1`, owner STORY-1.2-01 with Runtime/Artifact and
Control Plane DRIs. The chain is 0003 -> 0003a -> planned 0003b -> planned 0004;
all later revision IDs remain unchanged. No 0003b source exists at this
checkpoint. The existing 0002/0003/0003a sources and legacy kernel bytes remain
unchanged. 0003a retains only its seven pure helpers. All proposed seam tables,
new columns on CP/Runtime tables, owner functions, grants, trigger extensions,
cross-owner FKs and commit constraints in this ADR belong to additive 0003b.
References below to source0002/source0003 identify their existing domain owners
and integration targets; they no longer instruct editing those source files.
This supersedes the earlier source-amendment implementation location, without
moving Approval, consumption, Receipt or CP domain authority.

Implementation is blocked on a concrete independent policy producer seam:

- `services/authorization.py` currently produces only current-source/model/bundle
  authorization bindings. Real pinned FGA/OPA evaluation supplies no server-owned
  `risk`, `risk_basis_digest`, `reviewer_rule` or `policy_test` result. Its ordinary
  allow cannot be issued as the Evidence specified below.
- The policy-test content loader previously described as an existing authorized
  Artifact read contract does not exist in the inspected Runtime owner.
  `ArtifactCoreRepository.put_artifact` persists Run-bound payloads; it exposes no
  authorized read-by-Digest loader. The attestor explicitly has no direct
  `artifacts` content SELECT grant. No caller-supplied content or administrative
  SELECT substitutes for the missing owner path.
- The bounded producer must first define and implement the authorized Artifact
  selector/read interface, exact candidate/schema/bundle/test-set/simulation
  payload schemas, current-policy-authorized nonempty test-set selection and an
  isolated pinned OPA runner. Then its actual results and risk/reviewer evaluation
  can be persisted by the independent evidence issuer. Public test flags,
  ordinary Artifacts and caller risk/allow are insufficient.

The fresh provider-output RED probe demonstrates missing inputs to that producer;
it does not execute an absent POLICY_TEST runner or prove a candidate failed its
tests. Full Evidence issuance and the owner transaction matrix remain unexercised.

Additive downgrade must remain fail closed. Removing 0003b producers must never
restore source0002's generic app INSERT authority or route new variants through
legacy 0003 handlers. A signed downgrade must stop consumers, refuse destructive
removal of committed seam facts, and preserve app denial until a reviewed
compatible owner is installed. The prerequisite specification assigns retained
denial to 0003b during operational rollback, refuses populated schema downgrade,
and permits only empty maintenance downgrade with denial ACLs recorded by the
signed release manifest. That Proposed choice still needs independent review and
real PostgreSQL tests before writing 0003b.
The former source0003-to-source0002 destructive test downgrade prescription
does not define an executable 0003b rollback. No empty migration, grants-only
intermediate release or claimed rollback success is supplied by this checkpoint.

## Requirement and consumer boundary

Existing `REQ-M03-APPROVALREQUEST-{CREATE,READ,UPDATE,RETIRE}`,
`REQ-M03-APPROVALRECORD-USAGE-{CREATE,READ,UPDATE,RETIRE}` and
`REQ-M03-EVIDENCEBUNDLE-{CREATE,READ,UPDATE,RETIRE}` retain
SPRINT-1.3 / STORY-1.3-01. The bounded producer is pulled forward for the current
M01/M12/M13 lifecycle work in SPRINT-1.1, particularly
`REQ-M12-SODRULE-*`, `REQ-M12-ROLEASSIGNMENT-*`,
`REQ-M12-DYNAMICROLE-*` and `REQ-M12-POLICYDEFINITION-VERSION-*`.
The existing consumers are `IF-REST-M03-LIFECYCLE`,
`IF-REST-M12-LIFECYCLE`, `IF-REST-M13-LIFECYCLE`,
`IF-REST-M01-LIFECYCLE` and `IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND`.
These interface IDs register the dependency; no new REST/MCP route is introduced.
The proposed internal producer signatures below are not public authority inputs.

`approval_records` remains the only Approval fact store and
`side_effect_ledger` remains the only consumption authority. The architecture's
usage-state/consumption semantics map to its existing serialized count and ledger
facts; this proposal adds neither `approval_usage_state` nor
`approval_consumptions`. Request/vote/revocation records cannot themselves
authorize execution. Existing `ActionPlan1.0`, `ApprovalRecord1.0`,
ordinary executor outcome and `ExecutionReceipt1.0` bytes remain unchanged.

## Exact content schemas

All new records reject unknown fields. They are immutable, tenant scoped, and
carry `schema_version`, `kind`, `digest`. UUIDs are lowercase canonical UUID
strings; Digests are lowercase 64-hex SHA-256; integers are nonnegative, bounded
by 2^53-1, excluding booleans; times are aware UTC, serialized by the existing
kernel timestamp convention (six fractional digits when nonzero). Digests use
the explicit `control-seam-json-1` profile described below and exclude
only `schema_version` and `digest` from payload. Legacy DigestBoundContract is
not the new record base. Set-valued arrays are sorted, unique and nonempty where specified. Empty
and absent are different; nullable fields appear explicitly as null. New
SQL-canonicalized payloads contain only fixed ASCII keys, strings, booleans,
bounded integers, nulls and arrays of those fixed objects. Candidate JSON/Rego
and arbitrary Unicode dictionary keys enter these records by verified Digest,
not by using `jsonb::text` as a general RFC 8785 serializer. Python/SQL vectors
must cover timestamps, Unicode string escaping and integer boundaries before use.

`ControlOperationBinding1.0` (`kind=CONTROL_OPERATION`, domain
`control-operation-binding`) fields:

- `tenant_id`, `initiating_human_id`, `employee_subject_id`, `consumer_login`;
- `operation` in create_draft/revise/publish/retire/revoke/archive,
  `resource_type` from the existing 31-resource registry, `resource_id`;
- `predecessor_id`, `predecessor_version`, `predecessor_digest` (all null only for
  create_draft); `candidate_payload_digest`, `natural_values_digest`,
  `command_digest`, `impact_digest` (null only when the operation has no impact step);
- `run_id`, `lease_id`, `lease_epoch`, `host_session_id`, `assignment_digest`,
  `runtime_policy_digest`, `action_version_digest`;
- `source_digest`, `policy_publication_id`, `policy_publication_digest`,
  `policy_watermark`, `relationship_watermark`, `revocation_watermark`;
- `created_at`, `expires_at`.

The existing ActionPlan parameters are exactly
`{"operation":"control-plane-governed","canonical_profile":"control-seam-json-1","binding_json":<canonical public binding JSON string>}`.
`parameter_digest` is still the ActionPlan1.0 action-parameters Digest. A payload
tag does not opt into a SQL authority variant: only a persisted request issued
by the owner against this exact ActionPlan can produce Approval2.0. Additive0003b
validates the binding, ActionPlan and current Run dependencies. Every CP mutation,
including preauthorized R1, requires this binding, current Run/Lease/epoch,
idempotency key and both human/employee subjects. R1 requires no new human
Approval; that does not remove Runtime fencing. R0 is query/analysis/report and
cannot enter either mutation writer. No general non-Run administrative exception
is introduced. R2/R3 additionally require the persisted Approval2.0 path.

`PolicyEvaluationEvidence1.0` (`kind=POLICY_EVALUATION_EVIDENCE`, domain
`policy-evaluation-evidence`) common fields:

- `evidence_id`, `tenant_id`, `producer_id`, `producer_implementation_digest`,
  `consumer_login`, `correlation_id`, `evaluated_at`, `expires_at`;
- `purpose` in OPERATION/APPROVAL_REQUEST/APPROVAL_VOTE/APPROVAL_REVOKE/
  APPROVAL_EXECUTION/POLICY_TEST; `authenticated_human_id`,
  `authenticated_employee_id`, `actor_run_id`, `actor_lease_id`,
  `actor_lease_epoch`, `actor_host_session_id`, `authentication_expires_at`;
- `command_digest`, `binding_digest`, `request_digest` (nullable only before
  request creation or for R1, which has no ApprovalRequest),
  `source_digest`, the three watermark values above,
  `policy_publication_id`, `policy_publication_digest`, `fga_model_digest`,
  `fga_result_digest`, `opa_bundle_pins` as sorted `{name,revision}` pairs,
  `opa_input_digest`, `opa_result_digest`;
- `allow`, `deny`, `risk` in R0/R1/R2/R3/R4,
  `risk_basis_digest` (the actual policy rule evaluation),
  `risk_lowering_evidence_digest` (null unless a previous assessed risk is lowered);
- `reviewer_rule` with `mode` NONE/CONFIRM/INDEPENDENT/DOUBLE,
  `required_approvals` 0/1/2, sorted `eligible_reviewer_ids`,
  `excluded_subject_ids`, `sod_rule_refs` as `{resource_id,version,digest}`,
  `target_subject_ids`, `creator_subject_ids`;
- `reviewer_evaluations`: sorted `{reviewer_id,vote_digest,source_digest,
  fga_result_digest,opa_result_digest,expires_at}` for each selected voter;
- `policy_test`: null except POLICY_TEST, with the exact fields below.

These are producer outputs. The attestor API accepts authenticated identity and
the canonical command or existing request selector, never any of these result,
source-graph, risk or reviewer-set assertions. `consumer_login` comes from the
verified service transport and deployment mapping, not a submitted login string.
`producer_id` and implementation pin come from the constrained producer identity
and deployment configuration. A Digest proves integrity, not that a service ran.
All persisted evidence and mutating request/vote/revocation entrypoints carry
nonnull acting dual-subject and Runtime context. The actor context is distinct
from the target CP binding: for execution it must equal the initiating binding;
for a review it is the reviewer's own authorized human/employee Run/Lease, while
the immutable request still references the initiator's target binding. Evidence
issuance locks and verifies both applicable contexts before persistence. POLICY_TEST
likewise uses its authorized producer Run/Lease and bound candidate operation;
the producer never invents a user Approval. A pure R0 read may return an ephemeral
evaluation without these persisted mutation objects, but that response cannot
authorize a write or be converted into persisted Evidence by the app.

R0/R1 has mode NONE/count0; R0 is rejected by mutation entrypoints, while R1
requires current preauthorization, reversibility and the complete Runtime
execution binding. R2 CONFIRM/count1 allows the current user or business
owner only when the actual policy permits; R3 INDEPENDENT/count1 excludes the
initiator and every additional current policy conflict, or DOUBLE/count2 requires
two distinct currently authorized humans with those exclusions. R4 always denies
even when votes exist. Wrong count/mode, empty eligible set, any deny, reviewer
exclusion, or insufficient reviewers denies; caller metadata cannot lower risk.
An independent execution evidence evaluation rechecks each selected voter's
current identity, approve permission and current SoD. A vote's old allow alone
does not prove current reviewer eligibility at use time.

`ApprovalRequest1.0` (`kind=APPROVAL_REQUEST`, domain `approval-request`) fields:
`request_id`, `tenant_id`, `action_plan_digest`, `binding_digest`,
`policy_evidence_digest`, `initiating_human_id`, `employee_subject_id`,
`reviewer_mode`, `required_approvals`, `eligible_reviewer_ids`,
`excluded_subject_ids`, `created_at`, `expires_at`. All policy fields are copied
from the independently persisted request evidence by the owner. Request expiry
is the minimum of binding/ActionPlan/request policy/initiating authentication
deadlines. Request state is derived, never a caller-set APPROVED column.

`ApprovalVote1.0` (`kind=APPROVAL_VOTE`, domain `approval-vote`) fields:
`vote_id`, `tenant_id`, `request_digest`, `reviewer_id`,
`decision` APPROVE/REJECT, `decision_evidence_digest`, `created_at`, `expires_at`.
The human chooses decision; the service produces authority evidence for that
human and decision bound to the request. Exactly one vote per request/human.
Any REJECT before consumption permanently prevents use, including when sufficient
APPROVEs were already aggregated. A reviewer may reject until consumption;
changing an existing vote requires a new request. Expired/withdrawn requests
accept no votes. Idempotent same-body vote returns its original fact.

`ApprovalRevocation1.0` (`kind=APPROVAL_REVOCATION`, domain
`approval-revocation`) fields: `revocation_id`, `tenant_id`, `request_digest`,
`approval_digest` (nullable when withdrawn before aggregation), `revoked_by`,
`reason_digest`, `decision_evidence_digest`, `created_at`. This invalidates only
unused authorization. Used requests return an already-consumed conflict; their
Receipt is never revoked or overwritten. Request/revocation locking also fences
late aggregation; no DELETE or mutable revoked flag is required.

`GovernedApprovalRecord2.0` (`kind=CONTROL_APPROVAL`, domain
`approval-record`, version `2.0`) has `approval_id`, `tenant_id`,
`action_plan_digest`, `parameter_digest`, `evidence_digest`,
`data_snapshot_digest`, `policy_version_digest` (the existing Run model policy),
`request_digest`, `binding_digest`, `policy_evidence_digest`, sorted
`vote_digests`, sorted `reviewer_ids`, `allowed_uses=1`, `created_at`, `expires_at`.
No `approved_by` masquerades as several reviewers. It is built only after the
owner verifies all persisted votes, no rejects/revocation and cardinality.
Expiry is capped by the request, every selected vote/evidence and ActionPlan.
The CP policy publication is bound separately by policy evidence; it does not
overwrite the legacy meaning of `policy_version_digest`.

`ControlDatabaseEffect1.0` (`kind=CONTROL_DATABASE_EFFECT`, domain
`control-database-effect`) fields: `tenant_id`, `reservation_id`,
`reservation_digest`, `binding_digest`, `decision_evidence_digest`,
`resource_type`, `resource_id`, `version_id`, `version`, `resource_digest`,
`request_digest` (CP actor/body idempotency Digest), `audit_event_id`,
`outbox_event_id`, `control_outbox_id`, `pre_watermarks`, `post_watermarks`
(each exactly the three named integer values), `executor_id`,
`executor_implementation_digest`, `occurred_at`. The restricted executor derives
every field from actual owner rows; caller references are selectors only.

The real Receipt remains `ExecutionReceipt1.0`: status SUCCEEDED, exact existing
ActionPlan/key and required Approval2.0 for R2/R3 (approval_digest is null only
for server-derived R1), occurred_at from the effect; effect_reference is
`control-plane-effect:sha256:<ControlDatabaseEffect digest>`. Its only producer
is the same-transaction database executor. It creates a fresh receipt_id per
approved executed effect. An aborted transaction produces no committed Receipt.
No fake external outcome is passed to `runtime_record_executor_outcome`.

## Canonical compatibility decision (bounded source adapter, pending review)

The existing kernel `canonical_json_bytes`, `canonical_content_digest`,
`FrozenJsonDict`, ActionPlan1.0 and ExecutionReceipt1.0 retain object-null
omission and every existing Digest byte. Existing SQL `runtime_canonical_json`,
`runtime_content_digest` and `runtime_execution_receipt_digest` retain their
null-preserving behavior, including historically incompatible null-Approval
vectors. No historical fact is rehashed or accepted under a replacement Digest.

New seam records use profile `control-seam-json-1`: every nullable wire member
is required and explicitly null; object keys are ASCII identifiers; strings
exclude U+0000 and lone surrogates; numbers are nonnegative integers at most
9007199254740991, excluding booleans as integer fields. Arrays preserve order
and null elements. Fractional numbers and Python float/Decimal values are outside
this profile; JSONB has already normalized exponent syntax, so generic helpers
constrain its parsed numeric value and canonical output, not the original token.
Canonical encoding is compact UTF-8, sorted ASCII keys, unescaped Unicode string
content and JSON control-character escaping. The hash preimage is exactly
`UTF8("metaplatform:control-seam-json-1:" + object_type + ":" + schema_version)
|| 0x00 || canonical_payload_bytes`. This is a new profile domain; it is never
interchangeable with the legacy Digest domain. Python `control_seam_canonical`
and SQL `runtime_control_seam_json_v1` / `runtime_control_seam_digest_v1` implement
that restricted representation. Generic canonical helpers establish content
integrity only; each record owner must enforce its exact shape and lifecycle.

For ControlOperationBinding1.0 the adapters validate every declared public field,
reject unknown/missing fields before hashing, require canonical UUID/Digest/time
strings and integer types, and validate operation, the 31-resource allowlist,
predecessor nullability and creation/expiry ordering. No nullable member is
defaulted or reconstructed. Null impact is representable; the operation owner
must separately verify whether the operation actually requires impact. A valid
Digest or valid shape does not establish identity, authorization or provenance.

The ActionPlan1.0 transport above contains the complete public binding as a
canonical JSON **string**. Python `binding_parameters` / `binding_from_parameters`
and SQL `runtime_control_binding_parameters_v1` /
`runtime_control_binding_from_parameters_v1` validate shape, profile, canonical
string equality and binding Digest. Duplicate JSON keys, alternate escaping,
extra whitespace and missing explicit null members are rejected. ActionPlan's
existing parameter and plan Digests cover the exact string using their unchanged
legacy domain. Old object-embedded parameters are not reinterpreted as this
profile; issuing a new seam plan is required. A profile tag selects serialization
only and cannot select Approval2.0 or any privileged execution path.

The future CONTROL_DATABASE Receipt producer uses the new pure SQL helper
`runtime_control_receipt_digest_v1(public_receipt jsonb)`. It requires the exact
ExecutionReceipt1.0 wire fields, including explicit nullable `approval_digest`,
validates scalar shapes and version/kind/status, and removes only
schema_version/digest and a null approval_digest from the hash projection. It
then uses the unchanged legacy `execution-receipt:1.0` domain, reproducing the
existing Python ExecutionReceipt1.0 Digest for both R1 and approved controls.
Its input digest is a required well-formed placeholder; the returned computed
Digest is compared by consumers. It does not validate provenance or write a
Receipt. Ordinary Receipt producers/validators remain unchanged; the future
CONTROL_DATABASE validator must explicitly use this helper and compare the
result, never accept either hash opportunistically for a legacy row.

These pure invoker helpers have PUBLIC EXECUTE revoked and grant no authority.
They are installed by the additive revision `0003a_control_seam_canonical_v1`,
down_revision `0003_runtime_employee_artifact_core_v1`, owner STORY-1.2-01 with
Runtime/Artifact DRI. The controller selected this explicit intermediate ID
because `0004_order_insight_action_v1` is already assigned. The compatibility
checkpoint inserted 0003a; the later planned owner decision above now places
0003b between 0003a and 0004. All later IDs stay intact.
This supersedes the earlier source-amendment proposal **for these seven pure
helpers only**. Source0003 and its downgrade remain byte-identical. Downgrade
0003a drops only its helpers in reverse dependency order; consumers must stop
using the profile first. Replay upgrades 0003→0003a, downgrades to 0003 and
upgrades again, comparing unchanged legacy helper definitions and vectors.
Cloud/Connected Private/Disconnected evidence slots stay unexercised; disposable
PostgreSQL evidence is local compatibility only. No target environment is
migrated by this source change. The helpers do not install tables or mutate
rows. They are a bounded
compatibility dependency for the existing REQ-M03 approval/evidence and M01/M12/M13
consumers; approval owner, provenance, ledger/finalization and rollout remain
pending. Tests are `services/control-plane/tests/test_control_seam_canonical.py`;
actual disposable PostgreSQL vectors cover null/non-null, ActionPlan roundtrip,
required-field rejection and legacy Receipt hashes. No deployed compatibility,
Feature Done or Gate result is implied.

## SQL owners, roles and restricted function contract

Additive0003b installs new append-only `policy_evaluation_evidence`,
`approval_requests`, `approval_votes`, `approval_revocations`. They use existing
Runtime/Artifact authority; the prerequisite contract additionally adds
`policy_test_attestation_links`, its immutable link/query owner functions and
the exact CP version composite-reference constraint in this same planned0003b.
No PolicyVersion row is backpatched with a link/Evidence digest. Link insertion
requires already-issued POLICY_TEST Evidence; existing link rows prevent
populated downgrade. The four earlier tables use existing
Runtime common UUID/tenant/natural-key/idempotency/audit/outbox columns and exact
typed schema fields above, plus `digest=fact_digest` and JSONB `payload` whose
canonical projection must equal those fields. Every reference is a composite
tenant/Digest FK with RESTRICT. Requests FK ActionPlan/evidence; votes FK
request/evidence; revocations FK request/evidence and optional Approval; all
have unique `(tenant_id,digest)`. Additional uniques are request
`(tenant_id,policy_evidence_digest)`, vote `(tenant_id,request_digest,reviewer_id)`
and one revocation per request. A newly evaluated request may reference the same
still-valid ActionPlan after an earlier request rejection; request issuance
idempotency cannot silently overwrite the old request. Common `id` equals each
payload's evidence_id/request_id/vote_id/revocation_id, respectively.
Evidence may reference a request except in request-creation purpose; no circular
request-creation Digest is permitted. Append guards deny UPDATE/DELETE, including
the owner functions; mutable request/usage replicas are prohibited.

Additive0003b extends existing `approval_records` with `contract_version` (default1.0),
nullable request/binding/policy-evidence Digests, reviewer UUID array and vote
Digest array. Version1 requires nonnull approved_by, null new fields, and all
existing same-human triggers. Version2 requires null approved_by, every new
field present, exact immutable payload and owner-issued provenance. Only the
restricted approval owner may INSERT version2. Legacy put_approval, assembly,
reserve_execution and ordinary completion explicitly require version1; they
cannot choose version2 from parameters. Existing reads parse by stored version,
never by caller payload tags. No old Digest or fact is rewritten.

Additive0003b extends existing `side_effect_ledger` with `execution_kind` default
EXTERNAL_EXECUTOR and nullable `control_binding_digest`,
`decision_evidence_digest`, `control_effect_digest`, `control_effect_payload`,
`control_transaction_id xid8`, `authority_deadline timestamptz`,
`finalized_at timestamptz`. Existing phase shape remains intact for EXTERNAL.
CONTROL_DATABASE authority_deadline is derived at reservation from the bound
authority minimum and cannot be extended; finalized_at is null in RESERVED and
nonnull only in CP_COMMITTED. Finalization revalidates that same minimum and
denies any mismatch rather than replacing an expired deadline.
CONTROL_DATABASE requires complete Runtime execution binding for R1/R2/R3,
requires Approval2.0 for R2/R3, and requires null approval_digest for R1. R0/R4
cannot reserve or execute. It moves RESERVED -> CP_COMMITTED only
through the restricted database executor. RESERVED has no effect/Receipt;
CP_COMMITTED has exact effect and real Receipt, fixed database executor identity,
but no external outcome fields. Count all approval-bound reservations in the
existing approval-use count; an R1 reservation has no Approval use to count.
Unique `(tenant_id,approval_digest)` is a partial unique index for
CONTROL_DATABASE with nonnull approval_digest (allowed_uses is exactly1), in addition to existing
ledger idempotency. No CONTROL_DATABASE reservation can survive its transaction.

Additive0003b extends all 31 existing CP resource version tables and `control_plane_outbox`
with nullable `decision_evidence_digest`, `control_binding_digest`,
`control_reservation_id`. Nulls exist only for immutable historical rows and
explicit privileged storage writes. Every app mutation at R1/R2/R3 requires all
three fields and exact current Runtime execution context; only the requirement
for a human Approval differs. R0/R4 are rejected before reservation/append. The
audit/outbox trigger copies exact table/id/version/Digest/command/evidence/
binding/reservation refs into foundation payloads and CP outbox references.
The CP domain owner retains append/fence semantics. Additive0003b owns the new
columns, cross-owner FKs, validation hooks and commit constraints.

All roles below are NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
NOREPLICATION NOBYPASSRLS. Deployment provisions them; migrations check attributes
and grant exact objects, never runtime CREATE ROLE. Tests provision roles only in
their disposable database. No generic app login has direct or transitive membership
in any owner/attestor/storage role. No role owns a schema with CREATE granted to
apps; all tables retain FORCE RLS. Function owners have only required table
privileges, and are not table owners or superusers. Every new privileged function
has `SET search_path=pg_catalog,public`, `SET row_security=on`, qualified objects,
PUBLIC EXECUTE revoked, no user SQL/identifier interpolation, no SET ROLE inside.

| Role | Exact authority |
| --- | --- |
| `metaplatform_control_plane_storage` | SELECT/INSERT on the existing 31 CP resources, SELECT CP outbox; existing tenant/current-principal RLS, immutable/audit/watermark triggers; no Runtime write or producer EXECUTE. The Python private factory does not assume it. |
| `metaplatform_policy_attestor` | SELECT current CP/foundation source views and request/vote/ActionPlan references required to evaluate; EXECUTE only `runtime_issue_policy_evidence(jsonb)` and the common read/context/canonical helpers below; no direct lock-helper grant, table INSERT/UPDATE, CP mutation, Approval or Receipt write. |
| `metaplatform_artifact_policy_reader` | Separate authenticated Artifact owner service pool only; exact SELECT/context-helper/fence grants in the prerequisite contract; FORCE RLS, no runtime_app or attestor membership, no write or Evidence authority. |
| `metaplatform_control_approval_owner` | Definer-only SELECT dependencies; INSERT evidence/request/vote/revocation/Approval2.0 and their existing audit/outbox path; EXECUTE the exact foundation fence, Runtime row-fence and consumed-state helpers below; no CP resource or ledger/Receipt write. No LOGIN and no membership grants. |
| `metaplatform_control_database_executor` | Definer-only SELECT exact source/Runtime dependencies; INSERT CP rows and ledger/Receipt, UPDATE only owned CONTROL_DATABASE ledger transition; EXECUTE the exact foundation/Runtime row-fence and consumed-state helpers below; existing audit/outbox path; no human Approval/evidence issue or general maintenance. No LOGIN or membership grants. |
| `metaplatform_control_fence_owner` | Definer-only owner of the named locking/consumption-read helpers; exact SELECT and immutable-key column UPDATE grants below solely to permit row locking. Functions contain no UPDATE/INSERT/DELETE or arbitrary SQL. No LOGIN, membership, general-purpose function, app table grant or bypass of RLS. |
| CP app | Retains existing RLS reads, loses all 31 direct INSERT grants; EXECUTE only named caller functions below, no privileged storage exemption. |
| Runtime app/external executor | Existing1.0 grants/consumers retained; no new owner memberships, evidence issue or raw version2/CONTROL_DATABASE writes. |

Actual source permission lists must name every SELECT table and audit/outbox
helper in the migration grant registry and test catalogs. The table groups above
do not authorize wildcard grants on public or future tables. Read-only views must
use invoker RLS semantics. Session identity is a constrained deployment login
whose sole member role is the intended app/attestor role; validate pg_roles and
pg_auth_members, including transitive memberships, at owner entry. SQL validates
the attestor-issued consumer_login against session_user; an app-supplied tenant,
principal or GUC never establishes provenance. The attestor authenticates humans
before issuance; a valid DB GUC alone cannot cause it to issue a decision.

The exact dependency-read table allowlist for the attestor, approval owner and
database executor is the 31 CP resource tables already enumerated by
source0002 `RESOURCE_TABLES`, `control_plane_outbox`, `platform_tenants`,
`platform_subjects`, `policy_watermarks`, `action_plans`, `employee_runs`,
`business_sessions`, `employee_assignments`, `employee_policy_bindings`,
`host_sessions`, `execution_leases`, `approval_records`, `approval_requests`,
`approval_votes`, `approval_revocations`, `policy_evaluation_evidence`.
The database executor additionally reads `side_effect_ledger`,
`execution_receipts`, `audit_events`, `outbox_events`. The attestor has no reads
of raw Artifact contents, arbitrary business tables, secrets, or executor
credentials; its policy-test content loader uses the separately authenticated
Artifact reader contract in the prerequisite specification, with exact declared
non-secret input Digests. That interface remains unimplemented/BLOCKED.
App reads of the four new request/vote/revocation/evidence tables are provided by
RLS-preserving owner query projections; app gets no direct table SELECT or write.

The grant registry must list each of those names explicitly, even when generated
from source0002's frozen table list. Common context/canonical helper grants for
those roles are exactly the following legacy list plus the explicitly proposed
0003a matrix below; additional role-specific locking and consumption-query
EXECUTE grants are enumerated in the subsequent subsection:
`control_plane_current_tenant()`, `control_plane_current_principal()`,
`control_plane_current_correlation()`, `control_plane_context_authorized()`,
`runtime_current_tenant()`, `runtime_current_principal()`,
`runtime_current_correlation()`, `runtime_context_authorized()`,
`runtime_canonical_json(jsonb)`, `runtime_canonical_timestamp(timestamptz)`,
`runtime_content_digest(text,text,jsonb)` and the existing Receipt Digest helper
(executor only). Existing trigger-owner functions retain their own grants for
foundation audit/outbox INSERT, CP/runtime_outbox INSERT and mapped watermark
UPDATE; those table privileges are not granted to the attestor or generic app.
The new mutation definer roles receive only their row-table INSERT/UPDATE
allowances above and execute the trigger path normally; no direct audit/outbox
fabrication or broad foundation UPDATE grant is added. They acquire row locks
through the following exact helper boundary, not through SELECT-only grants.

### Exact 0003a pure-helper permissions and future dependencies

The additive migration currently installs all seven signatures below as pure
SECURITY INVOKER functions with PUBLIC EXECUTE revoked. It installs **no** grants
to mutation roles, the CP app, attestor, storage/fence roles or ordinary external
executor. Its constrained test login receives test-only grants; that test is not
evidence that these future mutation-role grants have been provisioned.

For future owner integration, this Proposed matrix is the exact additional
EXECUTE set. `Approval owner` means `metaplatform_control_approval_owner` and
`Database executor` means `metaplatform_control_database_executor`.

| Qualified function signature | Approval owner | Database executor |
| --- | --- | --- |
| `public.runtime_control_seam_json_v1(jsonb)` | proposed EXECUTE | proposed EXECUTE |
| `public.runtime_control_seam_digest_v1(text,text,jsonb)` | proposed EXECUTE | proposed EXECUTE |
| `public.runtime_control_require_shape_v1(jsonb,jsonb)` | proposed EXECUTE | proposed EXECUTE |
| `public.runtime_control_validate_binding_v1(jsonb)` | proposed EXECUTE | proposed EXECUTE |
| `public.runtime_control_binding_parameters_v1(jsonb)` | proposed EXECUTE | proposed EXECUTE |
| `public.runtime_control_binding_from_parameters_v1(jsonb)` | proposed EXECUTE | proposed EXECUTE |
| `public.runtime_control_receipt_digest_v1(jsonb)` | none | proposed EXECUTE |

Binding encode/decode entrypoints call `runtime_control_validate_binding_v1`;
validation calls `runtime_control_require_shape_v1` and
`runtime_control_seam_digest_v1`; both require `runtime_control_seam_json_v1`
(including its self-recursive calls). Shape validation also requires existing
`public.runtime_canonical_timestamp(timestamptz)`. Profile hashing requires
existing pgcrypto `public.digest(bytea,text)` EXECUTE. The database executor's
new Receipt helper calls shape validation and existing
`public.runtime_content_digest(text,text,jsonb)`, which calls existing
`public.runtime_canonical_json(jsonb)` and pgcrypto `public.digest(bytea,text)`.
The existing common-helper grants above and the existing pgcrypto execution
dependency must be present for the same effective invoker roles; granting only
a new top-level entrypoint is insufficient. No SECURITY DEFINER conversion,
PUBLIC grant or privilege inheritance is introduced to hide a missing dependency.

Future integration must provision precisely this matrix and its named legacy
dependencies, then run binding encode/decode, required-field/Digest rejection
and R1/approved Receipt vectors with the real constrained effective owner roles.
It must also demonstrate denial for generic app/attestor/ordinary external
executor and denial of Receipt-helper EXECUTE for the approval owner. Full
producer authorization/provenance tests remain separate requirements. These
future grants confer only pure content-computation capability, never approval,
policy, execution or table-write authority; their deployment and owner integration
remain unimplemented. The existing ordinary executor grants stay unchanged.

### Exact row-lock and consumed-state permissions

PostgreSQL row-locking SELECT requires UPDATE privilege on at least one column,
including FOR SHARE. Granting only SELECT cannot execute the prescribed fence.
([PostgreSQL16 SELECT privileges](https://www.postgresql.org/docs/16/sql-select.html))
Additive0003b retains the accepted source0002 `control_plane_lock_policy_sources()` signature
and tenant -> subjects FOR SHARE -> three watermarks FOR UPDATE order. Its
explicit definer becomes `metaplatform_control_fence_owner`, with
`SELECT ON platform_subjects, policy_watermarks`,
`UPDATE(subject_id) ON platform_subjects` and
`UPDATE(policy_key) ON policy_watermarks`, plus EXECUTE on
`control_plane_current_tenant()` and `control_plane_context_authorized()`.
It retains the READ COMMITTED/current-tenant/current-subject checks and missing
watermark denial, and adds `SET row_security=on` alongside the safe search_path.
EXECUTE is granted to the existing CP app and to
`metaplatform_control_approval_owner` and `metaplatform_control_database_executor`.
There is no direct helper grant to the attestor: its evidence-issuance function
executes as the approval owner and calls this helper before persisting evidence.

Additive0003b adds `runtime_lock_control_authority_rows(evidence_digest text,
request_digest text, approval_digest text, reservation_id uuid) RETURNS jsonb`,
also SECURITY DEFINER owned by the fence owner, safe search_path and row_security
on, PUBLIC revoked, EXECUTE only for approval owner/database executor. Selectors
are nullable only where the named lifecycle stage has no such row; they never
select arbitrary tables or a caller-supplied row-ID list. The helper derives
the acting and target Run contexts from persisted evidence/ActionPlan/request,
checks tenant and current subjects, and locks only the resulting exact rows
in the Runtime order below, sorting both actor/target row sets within each type.
Before evidence exists, `runtime_issue_policy_evidence` uses its validated payload
to call the companion `runtime_lock_control_evidence_context(actor_run_id uuid,
actor_lease_id uuid, target_action_plan_digest text) RETURNS jsonb`; this helper
has identical owner/grants and derives the remaining rows from those tenant-bound
selectors. Neither helper grants authority merely because a row exists. Their
callers must take the foundation fence and CP operation/resource/request/use
advisory locks first; the helper never reacquires foundation locks afterward.

The fence owner's exact additive0003b grants are SELECT plus UPDATE(id) on
`business_sessions`, `employee_assignments`, `employee_policy_bindings`,
`employee_runs`, `host_sessions`, `execution_leases`, `approval_requests`,
`approval_records`, `approval_votes`, `approval_revocations`, `side_effect_ledger`;
SELECT only on `action_plans` and `policy_evaluation_evidence` for immutable
reference resolution. It receives EXECUTE on the existing CP/Runtime
current-tenant/current-principal/current-correlation/context-authorized helpers
already enumerated above. These are column-scoped UPDATE privileges on stable
identity keys, never UPDATE of state, subject enablement, watermark values or
ledger usage. The helper bodies have fixed SELECT ... FOR SHARE/FOR UPDATE only;
they expose no UPDATE statement, SQL fragment or definer-role assumption to
callers. No login or role membership can reach the fence owner's column grants;
apps/attestor/mutation owners receive helper EXECUTE, not those column privileges.
Existing key immutability/FK/append guards remain enforced; no helper can disable
triggers. FORCE RLS and explicit tenant predicates apply to every selected row.

Additive0003b additionally provides
`runtime_control_approval_consumption(request_digest text) RETURNS jsonb`,
fence-owner SECURITY DEFINER with the same safe settings, PUBLIC revoked,
EXECUTE only for approval owner/database executor. It uses the SELECT grants
above to resolve request -> Approval2.0 and count matching rows in the existing
side_effect_ledger, returning exactly `{approval_digest,reserved_uses,
committed_uses}`; null approval_digest and zero counts mean no aggregate exists.
The caller must already hold the shared request/approval-use locks. Any reserved
or terminal row blocks unused-authorization revocation; a committed use is never
erased. No query result is persisted as a second count or accepted from the app.
The approval owner thus has an explicit consumed-state read path without direct
ledger SELECT/UPDATE. The grant catalogue and required SQL tests must enumerate
all three Runtime helper signatures and the foundation helper grants.

Required privilege tests use real constrained logins and every named definer:
fence acquisition succeeds under its declared grants; app/attestor raw UPDATE
of foundation keys/values and Runtime IDs/state fails; cross-tenant helper
selectors fail; no SET ROLE reaches the fence owner; same-request consumed-state
revocation sees the authoritative ledger; immutable keys and tenant RLS remain
enforced. No positive test may run these calls under a superuser substitute.

The planned 0003b downgrade must release only its own Runtime helper grants and
restore the previous legacy function definitions without restoring unsafe app
mutation authority. Existing source0002 foundation-helper ownership and original
grants must be explicitly reconciled with retained denial. Populated downgrade
refuses before releasing any grant; operational rollback retains 0003b ownership,
while empty maintenance downgrade retains manifest-owned denial ACLs as defined
in the prerequisite specification. This is not implemented rollback evidence.
No downgrade may grant app membership, broad foundation UPDATE or
repurpose the deployment-owned NOLOGIN roles. Legacy source0002/source0003
downgrade source files remain unchanged.

Exact proposed SQL signatures, all returning the immutable JSONB owner result:

- `runtime_issue_policy_evidence(evidence_payload jsonb)`: approval-owner definer;
  EXECUTE attestor only. Validate constrained attestor session identity and pin,
  exact persisted source/dependency references, schema, Digest and deadlines.
  This service-only SQL input is not an app endpoint accepting provider claims.
- `runtime_create_control_approval_request(action_plan_digest text,
  request_evidence_digest text, idempotency_key text)`: approval-owner definer;
  EXECUTE CP app; derive request/fields from independent evidence/ActionPlan.
- `runtime_vote_control_approval(request_digest text, vote_evidence_digest text,
  decision text, idempotency_key text)`: approval-owner definer; EXECUTE CP app;
  derive reviewer from evidence, validate decision binding; persist vote and
  aggregate immutable Approval2.0 atomically when complete.
- `runtime_revoke_control_approval(request_digest text,
  revocation_evidence_digest text, reason_digest text, idempotency_key text)`:
  approval-owner definer; EXECUTE CP app; bind reason and current revoke authority.
- `runtime_execute_control_operation(execution_evidence_digest text,
  approval_digest text, command jsonb, idempotency_key text)`: database-executor
  definer; EXECUTE CP app. It alone reserves, invokes CP writer and finalizes
  Receipt in the caller transaction; no exposed reservation or terminal setter.
  The persisted decision requires null approval_digest for R1 and matching
  Approval2.0 for R2/R3; all require the same complete Runtime binding. R0/R4 deny.
- `control_plane_write_attested_operation(operation_evidence_digest text,
  command jsonb, idempotency_key text)`: database-executor definer, additive0003b (CP owner);
  EXECUTE CP app only for server-derived R1. It rejects R0/R2/R3/R4 and delegates
  to `runtime_execute_control_operation` with null approval_digest. It requires
  nonnull employee/Run/Lease/epoch/ActionPlan/binding and uses the same reservation,
  actual effect and Receipt path. It cannot append on evidence alone or accept
  approval/effect claims; missing source0003 producer fails closed.
- `control_plane_append_governed_version(command jsonb,
  decision_evidence_digest text, control_reservation_id uuid)`: database-executor
  definer, additive0003b (CP owner); no app/PUBLIC EXECUTE; called only by the fixed owner
  entrypoints, with SQL-recomputed CAS/impact/body/effect validation.
- `runtime_finalize_control_effect(reservation_id uuid)`: database-executor
  definer, additive0003b (Runtime owner); no app/PUBLIC EXECUTE; derives effect and emits Receipt.
- `runtime_validate_control_decision(evidence_digest text, command jsonb,
  reservation_id uuid)`: database-executor definer, source0003; no app/PUBLIC
  EXECUTE, called by the CP writer. It returns the exact independently
  issued current decision projection after all locked rechecks, never a
  caller-supplied allow. The CP writer resolves this fixed qualified signature
  before calling it and raises SQLSTATE 55000 if absent.

Every internal append entry validates a persisted exact reservation and current
Runtime binding; function EXECUTE is not enough to choose risk. `runtime_execute...`
rejects different transaction IDs, forged evidence, wrong command/actor, R4,
cross-variant approvals and wrong target. Existing trigger names
`validate_approval_dependencies`, `validate_side_effect_ledger` and
`validate_execution_receipt_authority` get explicit additive variant branches;
legacy branches stay semantically unchanged. New invoker guards verify the active
definer owner for typed writes, while underlying RLS checks tenant/principal.
SECURITY DEFINER current_user is not treated as the initiating human.

## Atomicity, locks, downgrade and replay

The composition has a strict barrier: the attestor finishes and commits evidence
before the CP caller transaction begins. First, on its own read connection it
loads committed sources and evaluates real pinned FGA/OPA. Second, its evidence
issuer transaction takes the accepted CP/foundation fences, rechecks the exact
snapshot and persists immutable evidence, then COMMITs and closes that
transaction. Only after receiving this committed reference may the application
begin its CP caller transaction and acquire the same fences. There is no
simultaneous caller transaction holding those locks during attestation; the
composition adapter rejects attempts to invoke attestation with an already
active caller transaction. Provider evaluation is complete before the attestor
takes any fences. A competing transaction between evidence commit and caller
lock acquisition is handled by exact revalidation and rejection, not waiting
for uncommitted data or accepting an updated source under the old decision.
After a stale-snapshot rejection the caller rolls back/ends its transaction
before requesting fresh evidence. Owner request/vote/use/effect persistence then
uses only that caller connection; no attestor re-entry or second executor
connection exists inside its fences. Candidate bodies are proposals bound to
committed predecessor/source pins and require no cross-session draft visibility.

Caller lock order is: tenant advisory fence; foundation subjects ordered UUID
FOR SHARE; the three existing watermark rows ordered key FOR UPDATE; CP
operation/key and typed resources ordered table/UUID; Runtime request advisory
lock; existing `side-effect` idempotency lock and `side-effect-approval-use` lock
using the current owner key serialization; Runtime rows in order business_session,
assignment, policy_binding, run, host_session, lease, request, approval, votes,
revocation, ledger, with each type ordered UUID/Digest. Never acquire foundation
locks after Runtime rows. New vote/revoke/use paths all begin with this order.
Existing legacy entrypoints cannot accept new variants and therefore cannot
enter the new CP write path after their Runtime locks. Actual inverse-edge and
legacy concurrent maintenance tests remain required before claiming this safe.

Under those locks revalidate exact current subjects, session expiry, target,
command, impact, policy pin, graph Digest, watermarks, Run/Lease/epoch/assignment,
the applicable request/votes/current reviewer evidence and no revocation (R2/R3).
R1 rechecks the same Runtime/subject/Lease context and its current reversible
preauthorization, with no fabricated Approval/request/vote. Record
`pg_current_xact_id()` in the reservation; reserve count in existing ledger,
append the CP effect with linked audit/outbox, derive effect, emit Receipt and
finalize CP_COMMITTED. Expected post-watermarks are computed from the actual
source0002 mapping and prior effective state: each applicable key increments by
exactly1 per actual owner append; a draft/replay contributes0. The bounded
executor appends exactly one resource version. Multi-target review effects need
an explicit aggregate plan extension; they cannot reuse this single-effect
Approval to update additional resources. Source/authority rows remain fenced;
no resetting watermark or generic stale-principal exemption is allowed.

The protected deadline is the owner finalization transition, not the later
caller COMMIT. `runtime_finalize_control_effect` derives/validates the actual
effect, creates its Receipt, and samples advancing `clock_timestamp()` for the
terminal ledger CAS while all prescribed locks remain held. Its non-deferrable
function-body check requires that sampled time be strictly before the minimum
current subject authentication, evidence, binding, Run, Lease, reservation and
applicable Approval/vote deadlines. The same CAS stores `finalized_at` equal to
that sample and the derived immutable `authority_deadline`, then CP_COMMITTED.
Failure raises and rolls back effect/use/Receipt together. No app, payload,
GUC, external executor or constraint timing command can set finalized_at,
extend authority_deadline, skip this check or write a terminal row directly.
Finalizing after expiry always denies even if constraint triggers fired earlier.
The timestamp is the protected transition instant; it is not a promise that
all later function-return or transaction-commit work finishes before expiry.

Constraint triggers `runtime_control_effect_commit_guard` on ledger and Receipt
and `{table}_control_effect_commit_guard` on all 31 CP tables are DEFERRABLE
INITIALLY DEFERRED, additive0003b-owned. They re-read current rows (not an earlier
trigger NEW image), require exactly one bound CP version/audit/outbox/terminal
ledger/Receipt for each reservation, compare every effect field and canonical
Digest, enforce the same transaction ID, expected deltas and the owner-produced
`finalized_at < authority_deadline` binding. These constraints enforce structural
atomicity, not a fresh wall-clock COMMIT deadline. Missing reserved half, effect
without use, absent finalization, wrong Receipt or extra effects abort COMMIT.
Explicit SET CONSTRAINTS ALL IMMEDIATE must also reject an incomplete graph.
Forcing constraints IMMEDIATE can run queued checks early; PostgreSQL does not
rerun them at a later COMMIT without a new triggering write.
([PostgreSQL16 SET CONSTRAINTS](https://www.postgresql.org/docs/16/sql-set-constraints.html))
This proposal therefore explicitly replaces its original COMMIT-time expiry
promise with the finalization-time boundary, subject to scoped contract review.
An effect finalized in time may commit after expiry while its locks remain held;
that commit does not authorize another effect or renew any authority.
Full rollback removes CP effect, use,
Receipt, audit/outbox and watermark increments together; pre-issued evidence and
human Approval remain as unconsumed immutable facts.

Owner calls use one existing caller connection; no hidden COMMIT or second
executor connection. Capture/restore prior tenant/principal/correlation GUCs on
success and non-DB failure; SQL errors leave the original failure and poisoned
transaction for caller rollback. A dedicated role is never installed as ambient
app context. Failed writes cannot be retried in the poisoned transaction.

Exact replay first reauthorizes the current actor against the original command
and effective policy and checks advancing expiry. It resolves the original CP
version/audit/outbox and finalized ledger/Receipt without consuming again.
Fresh execution evidence may bind current watermarks for replay but cannot
rebind an old Approval to a new effect. Changed actor/body/key bindings conflict.
Revocation and consumption use the same request/use locks: one winner, no double
consume; revocation after committed execution cannot erase the Receipt.

The unchanged source0002-only state still has the recorded app INSERT provenance
gap. Planned 0003b must revoke that authority and install the attested writer;
its downgrade must preserve denial when the producer is absent, under the
Proposed refusal/maintenance-only ACL contract above. No source0002-only failure closure is
claimed from this additive plan. Storage fixtures will explicitly enter the
storage role with task-owned admin credentials and preserve FORCE RLS.
Destructive source-only downgrade remains confined to disposable tests; no live
migration is authorized. Upgrade/down/replay through 0001/0002/0003/0003a/0003b
must preserve one head and legacy data compatibility. Reapplying changed source
to an already deployed Digest is prohibited. Deployment role/login secret
references and implementation pins come from signed release configuration;
no repository password, provider token, migration-time app membership or
database-executor login exists in this design.

## Independent policy test producer dependency

`mate-platform-backend/services/control-plane/src/mate_control_plane/services/policy_attestation.py`
will own actual policy evaluation, subordinate to existing source/provider owners.
`mate-platform-backend/packages/mate-tech-orchestrator/src/mate_tech_orchestrator/runtime/control_approvals.py`
owns Runtime/Artifact persistence and owner calls;
`mate-platform-backend/packages/mate-kernel/src/mate_kernel/artifact/control_approval_contracts.py`
owns the above content schemas. None currently exists. `ProviderEvaluation`
today returns successful source/model/
bundle bindings, with no risk/reviewer result; extending that pinned OPA output
contract is part of the producer dependency, not inferring risk from payload.

POLICY_TEST evidence requires `policy_test` fields:
`candidate_document_digest`, `input_schema_digest`, `candidate_bundle_digest`,
`test_set_digest`, `engine_image_digest`, `engine_version`,
`entrypoint`, `case_results` sorted `{case_id,input_digest,expected_digest,
actual_digest,passed}`, `case_count`, `passed_count`, `failed_count`,
`simulation_input_set_digest`, `simulation_result_digest`,
`repository_impact_digest`, `simulation_impact_digest`, `profile_digest`,
`attestation_source_digest`, `governing_policy_digest`, `runner_profile_digest`,
`runner_implementation_digest`, `baseline_bundle_digest`,
`simulation_case_count`, `simulation_passed`, `started_at`, `finished_at`.
The prerequisite specification defines the explicit separate impact meanings
and full-corpus invariants; this refines an unimplemented proposal and changes
no legacy bytes. The independent producer fetches
exact immutable candidate/schema/test artifacts, validates input schema, creates
an isolated pinned OPA evaluation, runs a nonempty approved test set and
simulation, and captures actual loaded manifest/input/result Digests. It accepts
artifact selectors, never caller case results or PASSED flags. The test-set
selection itself is current-policy authorized; an empty or caller-weakened set
cannot establish publication safety. Errors create failed evidence or a typed
failure; they never produce passing evidence. Failed/stale/empty/forged evidence,
changed document/schema/impact/bundle/test set and wrong producer deny publication.
POLICY_TEST has no FGA effect approval; applicable FGA authorizes requesting the
test, and its result must not masquerade as OPERATION/APPROVAL_EXECUTION evidence.

Ordinary `put_artifact` persists a Run-bound Artifact, not proof a policy test
ran. No alias to Artifact, ontology_digest, receipt or public evidence boolean
closes this dependency. Signed production engine/bundle provenance, deployment
identity/TLS, HA, both topology recovery and product business E2E remain Gates.

## Execution checkpoint and remaining acceptance

The bounded contract checkpoint must retain reproducible real PostgreSQL RED
cases for raw app INSERT over all31 resources, caller GUC claims and generic-app
private-factory publication. Their expected result is fail-closed; the current
source permits them. Tests live in the task packet as `approval_seam_red.py`
and `run-approval-seam-red.ps1`, deliberately outside default collection until
the owner implementation is ready. They contain no skip/xfail/fake-success path.

Implementation must first prove actual R1 preauthorized reversible execution with
nonnull human/employee Run/Lease/epoch binding, no Approval and exactly one actual
Receipt. R0 mutation, omitted/forged R1 context, revoked employee, replaced Lease,
stale epoch and changed-key replay must deny even with otherwise valid persisted
R1 policy evidence. Then add actual owner-produced positive R2 self/business-owner,
R3 independent and two-distinct approvals before any success claim. Required
negatives: rejected votes, wrong reviewer/exclusion/cardinality, R4, body/impact/
policy/source changes, expired/revoked approval, duplicate/revocation races,
forged attestor/service identity, wrong effect/audit/outbox/Receipt, reserved-only
and effect-without-use commit abort, late expiry, unexpected own watermark
delta, raw terminal INSERT/UPDATE, cross-variant legacy calls, role/GUC restore,
poisoned transaction rollback, source0002-only and downgrade/replay. Verify the
actual restricted app login cannot SET ROLE to storage/attestor/owners, and that
each privileged role still fails tenant RLS. Run actual pinned FGA/OPA, unchanged
Control and Runtime consumers, Ruff/Mypy and migration replay with no required
live skips. A contract plus RED is a handoff checkpoint, not the implemented seam
or full3B.3b completion.

The required timing matrix includes the review's missing complete-graph case:
finish owner finalization before the deadline -> SET CONSTRAINTS ALL IMMEDIATE
on the complete effect/use/Receipt graph -> advance past the deadline without
further writes -> COMMIT. This is a RED counterexample to the old COMMIT-time
expiry promise; under the revised boundary a valid in-time finalization may
commit, and the test must assert its stored finalized_at/deadline and unchanged
single use/Receipt. Separately delay the protected owner transition until after
expiry (including when constraints were already forced IMMEDIATE): finalization
must reject and rollback all effects. An incomplete or merely reserved graph
cannot become valid by forcing constraints early or by supplying a timestamp.
Both real-PostgreSQL cases are required in the producer package; they have not
been executed by this documentation-only revision and are not included in the
existing34 provenance RED results.
