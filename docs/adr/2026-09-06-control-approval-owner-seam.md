# ADR proposal: Control approval, independent Evidence and database-effect Receipt

- Status: Proposed exact owner contract; implementation and independent review pending
- Date: 2026-09-06
- Owners: Runtime/Artifact DRI, Control Plane DRI, database release DRI
- Parent: [Accepted current-authority contract](2026-09-05-control-plane-current-authority-contract.md)
- Baseline inspected: `b346fb8`, following reviewed publication fix `db3472e`

This proposal refines the accepted Task 3B.3b composition ruling. It does not
enable protected APIs, change migration sources, or declare the owner implemented.
The new producer is a dependency of the existing governed lifecycle, not a new
approval authority in Control Plane. Resolve review findings here before editing
source revisions 0002/0003. The current 34-case disposable PostgreSQL RED probe
demonstrates the app/storage provenance gap, not the complete new contract.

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
`canonical_content_digest(object_type, schema_version, payload)` and exclude
only `schema_version` and `digest` from payload, as existing DigestBoundContract
does. Set-valued arrays are sorted, unique and nonempty where specified. Empty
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
`{"operation":"control-plane-governed","binding":<binding public payload>}`.
`parameter_digest` is still the ActionPlan1.0 action-parameters Digest. A payload
tag does not opt into a SQL authority variant: only a persisted request issued
by the owner against this exact ActionPlan can produce Approval2.0. Source0003
validates the binding, ActionPlan and current Run dependencies. The bounded CP
R2/R3 variant requires Run/Lease and both subjects. Non-Run R0/R1 writes use the
separate decision-only writer below; they cannot pretend to be approved execution.

`PolicyEvaluationEvidence1.0` (`kind=POLICY_EVALUATION_EVIDENCE`, domain
`policy-evaluation-evidence`) common fields:

- `evidence_id`, `tenant_id`, `producer_id`, `producer_implementation_digest`,
  `consumer_login`, `correlation_id`, `evaluated_at`, `expires_at`;
- `purpose` in OPERATION/APPROVAL_REQUEST/APPROVAL_VOTE/APPROVAL_REVOKE/
  APPROVAL_EXECUTION/POLICY_TEST; `authenticated_human_id`,
  `authenticated_employee_id` (nullable only for a human review or R0/R1 action),
  `authentication_expires_at`;
- `command_digest`, `binding_digest` (nullable only for non-Run OPERATION or
  POLICY_TEST), `request_digest` (nullable only before request creation),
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

R0/R1 has mode NONE/count0; R2 CONFIRM/count1 allows the current user or business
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
ActionPlan/Approval/key, occurred_at from the effect; effect_reference is
`control-plane-effect:sha256:<ControlDatabaseEffect digest>`. Its only producer
is the same-transaction database executor. It creates a fresh receipt_id per
approved executed effect. An aborted transaction produces no committed Receipt.
No fake external outcome is passed to `runtime_record_executor_outcome`.

## SQL owners, roles and restricted function contract

Source0003 owns new append-only `policy_evaluation_evidence`,
`approval_requests`, `approval_votes`, `approval_revocations`. They use existing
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

Source0003 extends `approval_records` with `contract_version` (default1.0),
nullable request/binding/policy-evidence Digests, reviewer UUID array and vote
Digest array. Version1 requires nonnull approved_by, null new fields, and all
existing same-human triggers. Version2 requires null approved_by, every new
field present, exact immutable payload and owner-issued provenance. Only the
restricted approval owner may INSERT version2. Legacy put_approval, assembly,
reserve_execution and ordinary completion explicitly require version1; they
cannot choose version2 from parameters. Existing reads parse by stored version,
never by caller payload tags. No old Digest or fact is rewritten.

Source0003 extends `side_effect_ledger` with `execution_kind` default
EXTERNAL_EXECUTOR and nullable `control_binding_digest`,
`decision_evidence_digest`, `control_effect_digest`, `control_effect_payload`,
`control_transaction_id xid8`. Existing phase shape remains intact for EXTERNAL.
CONTROL_DATABASE requires Approval2.0 and moves RESERVED -> CP_COMMITTED only
through the restricted database executor. RESERVED has no effect/Receipt;
CP_COMMITTED has exact effect and real Receipt, fixed database executor identity,
but no external outcome fields. Count all reservations in the existing
approval-use count. Unique `(tenant_id,approval_digest)` is a partial unique
index for CONTROL_DATABASE (allowed_uses is exactly1), in addition to existing
ledger idempotency. No CONTROL_DATABASE reservation can survive its transaction.

Source0002 extends all 31 resource version tables and `control_plane_outbox`
with nullable `decision_evidence_digest`, `control_binding_digest`,
`control_reservation_id`. Nulls exist only for immutable historical rows and
explicit privileged storage writes. App writes require owner-issued decision
evidence; R2/R3 require all three, and R0/R1 forbid reservation/binding. The
audit/outbox trigger copies exact table/id/version/Digest/command/evidence/
binding/reservation refs into foundation payloads and CP outbox references.
Source0002 owns these columns and CP append/fence semantics; source0003 installs
their cross-owner FKs, validation hooks and commit constraints.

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
| `metaplatform_policy_attestor` | SELECT current CP/foundation source views and request/vote/ActionPlan references required to evaluate; EXECUTE only `runtime_issue_policy_evidence(jsonb)`; no table INSERT/UPDATE, CP mutation, Approval or Receipt write. |
| `metaplatform_control_approval_owner` | Definer-only SELECT dependencies; INSERT evidence/request/vote/revocation/Approval2.0 and their existing audit/outbox path; no CP resource or ledger/Receipt write. No LOGIN and no membership grants. |
| `metaplatform_control_database_executor` | Definer-only SELECT exact source/Runtime dependencies; INSERT CP rows and ledger/Receipt, UPDATE only owned CONTROL_DATABASE ledger transition; existing audit/outbox path; no human Approval/evidence issue or general maintenance. No LOGIN or membership grants. |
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
credentials; its policy-test content loader is the existing authorized Artifact
read contract, with exact declared non-secret input Digests.
App reads of the four new request/vote/revocation/evidence tables are provided by
RLS-preserving owner query projections; app gets no direct table SELECT or write.

The grant registry must list each of those names explicitly, even when generated
from source0002's frozen table list. Helpers granted to those roles are exactly
`control_plane_current_tenant()`, `control_plane_current_principal()`,
`control_plane_current_correlation()`, `control_plane_context_authorized()`,
`runtime_current_tenant()`, `runtime_current_principal()`,
`runtime_current_correlation()`, `runtime_context_authorized()`,
`runtime_canonical_json(jsonb)`, `runtime_canonical_timestamp(timestamptz)`,
`runtime_content_digest(text,text,jsonb)` and the existing Receipt Digest helper
(executor only). Existing trigger-owner functions retain their own grants for
foundation audit/outbox INSERT, CP/runtime_outbox INSERT and mapped watermark
UPDATE; those table privileges are not granted to the attestor or generic app.
The new definer roles receive only their row-table INSERT/UPDATE allowances
above and execute the trigger path normally; no direct audit/outbox fabrication
or broad foundation UPDATE grant is added.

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
- `control_plane_write_attested_operation(operation_evidence_digest text,
  command jsonb, idempotency_key text)`: database-executor definer, source0002;
  EXECUTE CP app only for server-derived R0/R1. It rejects R2/R3/R4, delegates
  source0003 evidence validation, and cannot accept approval/effect claims.
- `control_plane_append_governed_version(command jsonb,
  decision_evidence_digest text, control_reservation_id uuid)`: database-executor
  definer, source0002; no app/PUBLIC EXECUTE; called only by the fixed owner
  entrypoints, with SQL-recomputed CAS/impact/body/effect validation.
- `runtime_finalize_control_effect(reservation_id uuid)`: database-executor
  definer, source0003; no app/PUBLIC EXECUTE; derives effect and emits Receipt.
- `runtime_validate_control_decision(evidence_digest text, command jsonb,
  reservation_id uuid)`: database-executor definer, source0003; no app/PUBLIC
  EXECUTE, called by source0002 writer. It returns the exact independently
  issued current decision projection after all locked rechecks, never a
  caller-supplied allow. Source0002 resolves this fixed qualified signature
  before calling it and raises SQLSTATE 55000 if absent.

Every internal append entry validates a persisted exact reservation or R0/R1
decision; function EXECUTE is not enough to choose risk. `runtime_execute...`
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
request/votes/current reviewer evidence and no revocation. Record
`pg_current_xact_id()` in the reservation; reserve count in existing ledger,
append the CP effect with linked audit/outbox, derive effect, emit Receipt and
finalize CP_COMMITTED. Expected post-watermarks are computed from the actual
source0002 mapping and prior effective state: each applicable key increments by
exactly1 per actual owner append; a draft/replay contributes0. The bounded
executor appends exactly one resource version. Multi-target review effects need
an explicit aggregate plan extension; they cannot reuse this single-effect
Approval to update additional resources. Source/authority rows remain fenced;
no resetting watermark or generic stale-principal exemption is allowed.

Constraint triggers `runtime_control_effect_commit_guard` on ledger and Receipt
and `{table}_control_effect_commit_guard` on all 31 CP tables are DEFERRABLE
INITIALLY DEFERRED, source0003-owned. They re-read current rows (not an earlier
trigger NEW image), require exactly one bound CP version/audit/outbox/terminal
ledger/Receipt for each reservation, compare every effect field and canonical
Digest, enforce the same transaction ID, expected deltas and final advancing
`clock_timestamp()` expiry. Missing reserved half, effect without use, wrong
Receipt or extra effects abort COMMIT. Explicit SET CONSTRAINTS ALL IMMEDIATE
must also reject an incomplete graph. Full rollback removes CP effect, use,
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

Source0002-only installs app INSERT revocation and writer guards that reject when
the exact source0003 validator is absent. That fail-closed migration state is
not a delivered always-deny feature. Storage fixtures explicitly enter the
storage role with task-owned admin credentials and preserve FORCE RLS. Source0003
downgrade first removes app EXECUTE entrypoints, cross-owner triggers/FKs, then
its owned tables/functions; source0002 guards remain and never restore app raw
INSERT. Existing source-only downgrade remains destructive only in disposable
tests; no live migration is authorized. Upgrade/down/replay through 0001/0002/0003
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
`impact_digest`, `started_at`, `finished_at`. The independent producer fetches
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

Implementation must add actual owner-produced positive R2 self/business-owner,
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
